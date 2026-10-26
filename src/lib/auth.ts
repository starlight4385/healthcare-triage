import 'server-only';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import bcrypt from 'bcryptjs';
import { prisma } from './prisma';
import { ROLES, type RoleKey } from './constants';
import { DEFAULT_ROLE_CAPABILITIES, type Capability } from './permissions';
import { parseJsonArray } from './json';

/**
 * AUTHENTICATION AND AUTHORIZATION
 * --------------------------------
 *  - Passwords are hashed with bcrypt (cost 12). Plaintext is never stored or
 *    logged.
 *  - Sessions are stateless JWTs (HS256) held in an httpOnly, SameSite=Lax
 *    cookie, so no token is reachable from JavaScript and CSRF risk is bounded.
 *  - The JWT carries identity only. Permissions are ALWAYS read from the
 *    database on each request, so revoking a role or disabling a user takes
 *    effect immediately instead of when the token expires.
 *  - `secure` is enabled automatically in production for HTTPS-ready deploys.
 */

const SESSION_COOKIE = 'hct_session';
const SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.length >= 32) {
    return new TextEncoder().encode(secret);
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL: JWT_SECRET must be configured with at least 32 characters in production environments.',
    );
  }
  return new TextEncoder().encode(
    'dev-only-secret-do-not-use-in-production-please-replace-me-32chars+',
  );
}

export interface SessionPayload {
  sub: string;
  email: string;
  role: RoleKey;
  name: string;
  facilityId: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roleKey: RoleKey;
  facilityId: string | null;
  facilityName: string | null;
  designation: string | null;
  preferredLanguage: string;
  capabilities: Capability[];
  isDemoUser: boolean;
}

// ------------------------------------------------------------- passwords --

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- tokens --

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({
    email: payload.email,
    role: payload.role,
    name: payload.name,
    facilityId: payload.facilityId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setIssuer('healthcare-triage')
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getSecret());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret(), { issuer: 'healthcare-triage' });
    if (!payload.sub || typeof payload.role !== 'string') return null;
    return {
      sub: payload.sub,
      email: String(payload.email ?? ''),
      role: payload.role as RoleKey,
      name: String(payload.name ?? ''),
      facilityId: (payload.facilityId as string | null) ?? null,
    };
  } catch {
    return null;
  }
}

// -------------------------------------------------------------- session --

export async function setSessionCookie(payload: SessionPayload): Promise<void> {
  const token = await createSessionToken(payload);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export const getSessionPayload = cache(async (): Promise<SessionPayload | null> => {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return verifySessionToken(token);
});

/**
 * Load the signed-in user with fresh permissions from the database.
 * Returns null when the user was deleted or disabled after the token was issued.
 * Wrapped in React.cache() so multiple calls in layout, page, and subcomponents
 * within the same request execute exactly once.
 */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  try {
    const payload = await getSessionPayload();
    if (!payload) return null;

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { facility: true, role: true },
    });

    if (!user || !user.isActive) return null;

    const stored = parseJsonArray<string>(user.role?.permissionsJson);
    let capabilities = (
      stored.length > 0 ? stored : DEFAULT_ROLE_CAPABILITIES[user.roleKey as RoleKey] ?? []
    ) as Capability[];

    // Health workers are never permitted to change the triage category
    if (user.roleKey === 'HEALTH_WORKER') {
      capabilities = capabilities.filter((c) => c !== 'case:change-triage');
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      roleKey: user.roleKey as RoleKey,
      facilityId: user.facilityId,
      facilityName: user.facility?.name ?? null,
      designation: user.designation,
      preferredLanguage: user.preferredLanguage,
      capabilities,
      isDemoUser: user.isDemoUser,
    };
  } catch (error) {
    console.warn('Unable to query current user session from database:', error);
    return null;
  }
});

export class AuthenticationError extends Error {
  readonly status = 401;
  constructor(message = 'You must sign in to continue.') {
    super(message);
    this.name = 'AuthenticationError';
  }
}

export class AuthorizationError extends Error {
  readonly status = 403;
  readonly capability?: string;
  constructor(message = 'Your role does not permit this action.', capability?: string) {
    super(message);
    this.name = 'AuthorizationError';
    this.capability = capability;
  }
}

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) throw new AuthenticationError();
  return user;
}

export async function requireCapability(capability: Capability): Promise<AuthUser> {
  const user = await requireUser();
  if (!user.capabilities.includes(capability)) {
    throw new AuthorizationError(
      'Your role does not permit this action.',
      capability,
    );
  }
  return user;
}

/**
 * Patient-owned resource check: a patient may only reach their own case.
 * Staff reach the same route through their facility/oversight capabilities.
 */
export function canAccessCase(
  user: AuthUser,
  caseRecord: { facilityId: string; patientUserId?: string | null },
): boolean {
  if (user.capabilities.includes('case:read:all')) return true;

  if (user.roleKey === ROLES.PATIENT) {
    return Boolean(caseRecord.patientUserId) && caseRecord.patientUserId === user.id;
  }

  if (user.capabilities.includes('case:read:facility')) {
    if (user.isDemoUser || process.env.DEMO_MODE === 'true') {
      return true;
    }
    return caseRecord.facilityId === user.facilityId;
  }

  return false;
}

/** True when the user may only act on cases within their own facility. */
export function isFacilityScoped(user: AuthUser): boolean {
  return !user.capabilities.includes('case:read:all');
}
