import type { SessionPayload } from "@/lib/server/authCrypto";
import { hasCoachEmilioAuthority } from "@/lib/server/authCrypto";

/**
 * Verifies ownership/role authorization for athlete health, check-in, and workout endpoints.
 * - Head Coach Emilio can access all club athletes.
 * - Athletes can strictly access ONLY their own records (blocks cross-athlete IDOR).
 * - Billing/platform admins cannot read clinical check-ins or injury telemetry (GDPR Art. 9).
 */
export function canAccessAthleteData(
  session: SessionPayload,
  requestedAthleteId?: string | null
): boolean {
  if (hasCoachEmilioAuthority(session)) {
    return true;
  }

  if (session.role === "athlete") {
    if (!requestedAthleteId || requestedAthleteId.trim().length === 0) {
      return true;
    }
    const reqId = requestedAthleteId.trim();
    return reqId === session.userId || (Boolean(session.athleteId) && reqId === session.athleteId);
  }

  return false;
}

/**
 * Resolves the effective athlete identifier for a request after ownership has been verified.
 */
export function resolveScopedAthleteId(
  session: SessionPayload,
  requestedAthleteId?: string | null
): string {
  if (session.role === "athlete") {
    return session.athleteId || session.userId;
  }
  if (requestedAthleteId && requestedAthleteId.trim().length > 0) {
    return requestedAthleteId.trim();
  }
  return session.athleteId || session.userId;
}
