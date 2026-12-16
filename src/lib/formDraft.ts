const DRAFT_DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface StoredDraftEnvelope<T> {
  updatedAt: number;
  data: T;
}

/**
 * Persists non-sensitive form/wizard progress in localStorage so mobile OS app switching
 * never discards partially completed athlete check-ins, workouts, or onboarding steps.
 */
export function readFormDraft<T>(
  key: string,
  maxAgeMs = DRAFT_DEFAULT_MAX_AGE_MS
): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraftEnvelope<T>;
    if (!parsed || typeof parsed.updatedAt !== "number" || !("data" in parsed)) {
      localStorage.removeItem(key);
      return null;
    }
    if (Date.now() - parsed.updatedAt > maxAgeMs) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeFormDraft<T>(key: string, data: T): void {
  if (typeof window === "undefined") return;
  try {
    const envelope: StoredDraftEnvelope<T> = {
      updatedAt: Date.now(),
      data,
    };
    localStorage.setItem(key, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export function clearFormDraft(key: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage failures
  }
}
