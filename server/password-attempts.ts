import { createHash } from 'node:crypto';

// Limit repeated password guesses on this instance. Email links remain available.
const attempts = new Map<string, { count: number; until: number }>();

export function beginPasswordAttempt(email: string, now = Date.now()) {
  const key = createHash('sha256').update(email).digest('hex');
  for (const [id, entry] of attempts) {
    if (entry.until <= now) attempts.delete(id);
  }
  const entry = attempts.get(key);
  if (!entry && attempts.size >= 1000) return null;
  if (entry && entry.count >= 6) return null;
  attempts.set(key, { count: (entry?.count ?? 0) + 1, until: entry?.until ?? now + 60_000 });
  return () => attempts.delete(key);
}
