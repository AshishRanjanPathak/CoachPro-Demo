import type { AthleteProfile } from "@/types";

export type AthleteUrgencyTier =
  | "urgent"
  | "high"
  | "monitor"
  | "ok"
  | "no_checkin";

export interface AthleteUrgencyResult {
  tier: AthleteUrgencyTier;
  priorityRank: number;
  isFlagged: boolean;
  hasCheckIn: boolean;
}

/**
 * Single source of truth for coach triage urgency across Hub KPIs, Triage Queue,
 * Attention Queue, and bootstrap sorting so every screen agrees on who is P1/P2/no check-in.
 */
export function getAthleteUrgency(
  ath: Pick<
    AthleteProfile,
    "injuryStatus" | "fatigueLevel" | "readinessScore" | "sleepHours" | "adherencePercentage"
  >
): AthleteUrgencyResult {
  const hasInjury = Boolean(ath.injuryStatus?.hasInjury);
  const readiness = ath.readinessScore ?? 0;
  const sleep = ath.sleepHours ?? 0;
  const hasCheckIn = readiness > 0 || sleep > 0;
  const isHighFatigue = ath.fatigueLevel === "high" || ath.fatigueLevel === "severe";

  if (hasInjury) {
    return { tier: "urgent", priorityRank: 1, isFlagged: true, hasCheckIn };
  }
  if (isHighFatigue || (readiness > 0 && readiness <= 5)) {
    return { tier: "high", priorityRank: 2, isFlagged: true, hasCheckIn };
  }
  if (hasCheckIn && (ath.fatigueLevel === "moderate" || readiness <= 6)) {
    return { tier: "monitor", priorityRank: 3, isFlagged: false, hasCheckIn };
  }
  if (hasCheckIn) {
    return { tier: "ok", priorityRank: 4, isFlagged: false, hasCheckIn };
  }
  return { tier: "no_checkin", priorityRank: 5, isFlagged: false, hasCheckIn: false };
}

export function compareAthletesByUrgency(a: AthleteProfile, b: AthleteProfile): number {
  const ua = getAthleteUrgency(a);
  const ub = getAthleteUrgency(b);
  if (ua.priorityRank !== ub.priorityRank) {
    return ua.priorityRank - ub.priorityRank;
  }
  // Within checked-in tiers, lower readiness comes first
  if (ua.hasCheckIn && ub.hasCheckIn && a.readinessScore !== b.readinessScore) {
    return a.readinessScore - b.readinessScore;
  }
  return a.name.localeCompare(b.name);
}

/**
 * Deduplicates roster entries that share the same normalized email (or exact name when email is absent),
 * preserving the entry with richer workout/check-in telemetry and merging active injuries so no alert is lost.
 */
export function deduplicateAthletesByIdentity(athletes: AthleteProfile[]): AthleteProfile[] {
  const byKey = new Map<string, AthleteProfile>();
  for (const ath of athletes) {
    const emailKey = ath.email?.trim().toLowerCase();
    const nameKey = ath.name.trim().toLowerCase().replace(/\s+/g, " ");
    const key = emailKey ? `email:${emailKey}` : `name:${nameKey}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, ath);
      continue;
    }
    const existingScore =
      (existing.totalWorkoutsCompleted || 0) * 10 +
      (existing.readinessScore > 0 ? 5 : 0) +
      (existing.injuryStatus?.hasInjury ? 3 : 0);
    const currentScore =
      (ath.totalWorkoutsCompleted || 0) * 10 +
      (ath.readinessScore > 0 ? 5 : 0) +
      (ath.injuryStatus?.hasInjury ? 3 : 0);
    const winner = currentScore > existingScore ? ath : existing;
    const loser = currentScore > existingScore ? existing : ath;

    if (loser.injuryStatus?.hasInjury && !winner.injuryStatus?.hasInjury) {
      byKey.set(key, {
        ...winner,
        status: "needs_attention",
        injuryStatus: loser.injuryStatus,
        activeInjuries: loser.activeInjuries || winner.activeInjuries,
      });
    } else {
      byKey.set(key, winner);
    }
  }
  return Array.from(byKey.values());
}
