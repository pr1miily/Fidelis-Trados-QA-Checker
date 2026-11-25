/**
 * Tiny localStorage wrapper for the mock services. Every access is guarded:
 * storage can be unavailable (private mode, blocked site data) and the app
 * must keep working in memory.
 */
const PREFIX = 'tqa.v1.';

export const storage = {
  read<T>(key: string, fallback: T): T {
    try {
      const raw = window.localStorage.getItem(PREFIX + key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  write(key: string, value: unknown): void {
    try {
      window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      // Quota exceeded or storage unavailable: data stays in memory for this session.
    }
  },
  clearAll(): void {
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i);
        if (key?.startsWith(PREFIX)) keys.push(key);
      }
      keys.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // ignore
    }
  },
};

/** Simulated backend latency so loading states are exercised. */
export function latency(min = 60, max = 160): Promise<void> {
  const ms = min + Math.random() * (max - min);
  return new Promise((resolve) => setTimeout(resolve, ms));
}
