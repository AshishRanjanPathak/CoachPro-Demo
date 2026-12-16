/**
 * Daily rate limiter and usage tracker for Gemini AI Voice & Chat.
 * Prevents API cost overruns by enforcing a strict daily quota (15 requests/day per athlete).
 */
import { getMadridTodayIsoDate } from "@/lib/coachSchedule";

export const DAILY_AI_REQUEST_LIMIT = 15;

export interface DailyAiUsage {
  athleteId: string;
  date: string; // YYYY-MM-DD
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
  canMakeRequest: boolean;
}

function getTodayKey(): string {
  return getMadridTodayIsoDate();
}

function getStorageKey(athleteId: string): string {
  return `coachpro_ai_quota_${athleteId}_${getTodayKey()}`;
}

const LEGACY_CUSTOM_API_KEY_STORAGE = "coachpro_gemini_custom_api_key";

/**
 * Purges any legacy browser-stored Gemini API keys so secret credentials live strictly server-side.
 */
export function purgeLegacyClientApiKey(): void {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(LEGACY_CUSTOM_API_KEY_STORAGE);
    } catch {
      // Ignore storage access errors
    }
  }
}

/**
 * Retrieves the current local UI quota preview for an athlete (server Redis quota is authoritative).
 */
export function getDailyAiUsage(athleteId: string = "default-athlete"): DailyAiUsage {
  purgeLegacyClientApiKey();
  const date = getTodayKey();
  let used = 0;

  if (typeof window !== "undefined") {
    try {
      const stored = localStorage.getItem(getStorageKey(athleteId));
      if (stored) {
        const parsed = parseInt(stored, 10);
        if (!isNaN(parsed) && parsed >= 0) {
          used = parsed;
        }
      }
    } catch {
      // Storage access may fail in restricted sandboxes
    }
  }

  const remaining = Math.max(0, DAILY_AI_REQUEST_LIMIT - used);
  const resetDate = new Date();
  resetDate.setHours(23, 59, 59, 999);

  return {
    athleteId,
    date,
    used,
    limit: DAILY_AI_REQUEST_LIMIT,
    remaining,
    resetAt: resetDate.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    canMakeRequest: remaining > 0
  };
}

/**
 * Increments the daily usage counter for an athlete.
 */
export function incrementDailyAiUsage(athleteId: string = "default-athlete"): DailyAiUsage {
  const current = getDailyAiUsage(athleteId);
  if (!current.canMakeRequest) {
    return current;
  }

  const nextUsed = current.used + 1;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(getStorageKey(athleteId), String(nextUsed));
    } catch {
      // fallback
    }
  }

  return {
    ...current,
    used: nextUsed,
    remaining: Math.max(0, DAILY_AI_REQUEST_LIMIT - nextUsed),
    canMakeRequest: nextUsed < DAILY_AI_REQUEST_LIMIT
  };
}

/**
 * Synchronizes local quota preview with the server's authoritative remaining count.
 */
export function syncDailyAiUsageRemaining(
  athleteId: string = "default-athlete",
  serverRemaining: number
): DailyAiUsage {
  const safeRemaining = Math.max(0, Math.min(DAILY_AI_REQUEST_LIMIT, Math.round(serverRemaining)));
  const used = Math.max(0, DAILY_AI_REQUEST_LIMIT - safeRemaining);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(getStorageKey(athleteId), String(used));
    } catch {
      // Ignore storage quota errors
    }
  }
  const current = getDailyAiUsage(athleteId);
  return {
    ...current,
    used,
    remaining: safeRemaining,
    canMakeRequest: safeRemaining > 0,
  };
}

/**
 * Server-enforced quota mode: browser localStorage key storage is permanently disabled
 * so GEMINI_API_KEY cannot be exfiltrated via XSS or third-party browser extensions.
 */
export function clearCustomGeminiApiKey(): void {
  purgeLegacyClientApiKey();
}
