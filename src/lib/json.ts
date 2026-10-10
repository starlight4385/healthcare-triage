/**
 * JSON column helpers.
 *
 * Structured payloads are stored in `String` columns (see the portability note
 * in prisma/schema.prisma). Every read goes through `parseJson` so a malformed
 * or legacy value can never crash a page render — it degrades to the fallback.
 */

export function stringifyJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return 'null';
  }
}

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (value === null || value === undefined || value === '') return fallback;
  try {
    const parsed = JSON.parse(value);
    return (parsed ?? fallback) as T;
  } catch {
    return fallback;
  }
}

/** Parse an array-shaped JSON column, guaranteeing an array back. */
export function parseJsonArray<T>(value: string | null | undefined): T[] {
  const parsed = parseJson<unknown>(value, []);
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

/** Parse an object-shaped JSON column, guaranteeing an object back. */
export function parseJsonObject<T extends Record<string, unknown>>(
  value: string | null | undefined,
  fallback: T = {} as T,
): T {
  const parsed = parseJson<unknown>(value, fallback);
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : fallback;
}
