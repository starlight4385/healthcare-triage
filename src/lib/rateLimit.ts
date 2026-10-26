import 'server-only';
import { ApiError, ERROR_CODES, getClientIp } from './api';

/**
 * SLIDING WINDOW RATE LIMITER
 * ----------------------------
 * Protects public-facing endpoints (authentication and unauthenticated AI intake)
 * against brute-force password guessing, automated scraping, and LLM API budget depletion.
 *
 * Uses an in-memory sliding window counter per client IP. Automatically prunes
 * stale timestamps to prevent memory growth over long server runtimes.
 */

interface RateLimitRecord {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitRecord>();

// Periodic garbage collection for old entries every 5 minutes
const GC_INTERVAL_MS = 5 * 60 * 1000;
let lastGc = Date.now();

function pruneStaleEntries(windowMs: number): void {
  const now = Date.now();
  if (now - lastGc < GC_INTERVAL_MS) return;
  lastGc = now;

  for (const [key, record] of rateLimitStore.entries()) {
    record.timestamps = record.timestamps.filter((ts) => now - ts < windowMs);
    if (record.timestamps.length === 0) {
      rateLimitStore.delete(key);
    }
  }
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  bucketName: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetInSeconds: number;
}

export function checkRateLimit(
  clientKey: string,
  options: RateLimitOptions,
): RateLimitResult {
  const now = Date.now();
  pruneStaleEntries(options.windowMs);

  const fullKey = `${options.bucketName}:${clientKey}`;
  let record = rateLimitStore.get(fullKey);

  if (!record) {
    record = { timestamps: [] };
    rateLimitStore.set(fullKey, record);
  }

  // Remove timestamps outside the sliding window
  record.timestamps = record.timestamps.filter((ts) => now - ts < options.windowMs);

  if (record.timestamps.length >= options.maxRequests) {
    const oldest = record.timestamps[0] ?? now;
    const resetInSeconds = Math.ceil((oldest + options.windowMs - now) / 1000);
    return {
      allowed: false,
      remaining: 0,
      resetInSeconds: Math.max(1, resetInSeconds),
    };
  }

  record.timestamps.push(now);
  return {
    allowed: true,
    remaining: options.maxRequests - record.timestamps.length,
    resetInSeconds: Math.ceil(options.windowMs / 1000),
  };
}

/**
 * Convenience helper that checks rate limit for the incoming request IP
 * and throws a typed ApiError(429) if the threshold is exceeded.
 */
export function enforceRateLimit(
  request: Request,
  options: RateLimitOptions,
  customMessage?: string,
): void {
  const ip = getClientIp(request) ?? 'anonymous';
  const result = checkRateLimit(ip, options);

  if (!result.allowed) {
    throw new ApiError(
      429,
      ERROR_CODES.RATE_LIMITED,
      customMessage ??
        `Too many requests. Please wait ${result.resetInSeconds} seconds before trying again.`,
      { details: { resetInSeconds: result.resetInSeconds } },
    );
  }
}

