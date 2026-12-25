/**
 * Server-authoritative Bonobo Companion economy policy.
 * Single source of truth for reward grants, cosmetic costs, level progression,
 * and XP reversal so browser payloads can never mint XP, bananas, or unlocks.
 */

import {
  BASE_WORKOUT_SET_XP,
  COSMETIC_COSTS,
  MAX_DAILY_SET_REWARDS,
  MAX_STREAK_FREEZE_SHIELDS,
  STREAK_FREEZE_COST_TIERS,
  VERIFIED_PR_XP,
  WORKOUT_COMPLETE_BASE_XP,
  FEED_BANANA_XP as SHARED_FEED_BANANA_XP,
  computeEligibleEvolutionStage,
  computeMinimumTotalXpForLevelShared,
  computeStageNameForStage,
  computeWorkoutCompleteXp,
  deriveLevelFromTotalXpShared,
  getMilestoneCosmeticsForLevel,
  getStreakFreezeCost,
  getWeeklyChestRequiredDays,
  type MasteryMetrics,
} from "@/lib/companionCurve";

export {
  MAX_DAILY_SET_REWARDS,
  MAX_STREAK_FREEZE_SHIELDS,
  VERIFIED_PR_XP,
  computeWorkoutCompleteXp,
  getStreakFreezeCost,
  getWeeklyChestRequiredDays,
  type MasteryMetrics,
};

export const WORKOUT_SET_XP = BASE_WORKOUT_SET_XP;
export const FEED_BANANA_XP = SHARED_FEED_BANANA_XP;
export const STREAK_FREEZE_COST = STREAK_FREEZE_COST_TIERS[0];
export const BONUS_CHEST_MIN_WORKOUT_DAYS = 3;

export const DEFAULT_UNLOCKED_HEADWEAR = ["none", "red_headband"] as const;
export const DEFAULT_UNLOCKED_PROPS = ["none", "tiny_dumbbell"] as const;
export const DEFAULT_UNLOCKED_THEMES = ["obsidian", "jungle"] as const;

export const COSMETIC_CATALOG_COSTS = COSMETIC_COSTS;

export type CosmeticKind = keyof typeof COSMETIC_CATALOG_COSTS;

export function getCosmeticCost(kind: CosmeticKind, itemId: string): number | null {
  const table = COSMETIC_CATALOG_COSTS[kind] as Record<string, number>;
  return Object.prototype.hasOwnProperty.call(table, itemId) ? table[itemId] : null;
}

export type ServerRewardPolicy =
  | {
      type: "workout_complete";
      rewardKey: string;
      date: string;
      xp: number;
      bananas: 2;
      reason: "Completed Prescribed Workout";
    }
  | {
      type: "daily_checkin";
      rewardKey: string;
      date: string;
      xp: 25;
      bananas: 1;
      reason: "Daily Recovery Check-In";
    }
  | {
      type: "hydration";
      rewardKey: string;
      date: string;
      xp: 15;
      bananas: 0;
      reason: "Hydration Complete";
    }
  | {
      type: "bonus_chest";
      rewardKey: string;
      date: string;
      xp: 25;
      bananas: 2;
      reason: "Weekly Bonus Path Chest";
    }
  | {
      type: "onboarding_bonus";
      rewardKey: "onboarding_bonus";
      xp: 25;
      bananas: 0;
      reason: "Athlete Onboarding Bonus";
    };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return false;
  return new Date(parsed).toISOString().slice(0, 10) === dateStr;
}

/**
 * Resolves a client-supplied `rewardKey` against the strict server allowlist.
 * Returns null for unrecognized keys, internal keys (`workout_set:*`), or malformed dates.
 */
export function resolveServerRewardPolicy(rawKey: string): ServerRewardPolicy | null {
  const key = rawKey.trim();
  if (key === "onboarding_bonus") {
    return {
      type: "onboarding_bonus",
      rewardKey: "onboarding_bonus",
      xp: 25,
      bananas: 0,
      reason: "Athlete Onboarding Bonus",
    };
  }

  const colonIdx = key.indexOf(":");
  if (colonIdx <= 0) return null;
  const prefix = key.slice(0, colonIdx);
  const datePart = key.slice(colonIdx + 1);
  if (!isValidIsoDate(datePart)) return null;

  switch (prefix) {
    case "workout_complete":
      return {
        type: "workout_complete",
        rewardKey: `workout_complete:${datePart}`,
        date: datePart,
        xp: WORKOUT_COMPLETE_BASE_XP,
        bananas: 2,
        reason: "Completed Prescribed Workout",
      };
    case "daily_checkin":
      return {
        type: "daily_checkin",
        rewardKey: `daily_checkin:${datePart}`,
        date: datePart,
        xp: 25,
        bananas: 1,
        reason: "Daily Recovery Check-In",
      };
    case "hydration":
      return {
        type: "hydration",
        rewardKey: `hydration:${datePart}`,
        date: datePart,
        xp: 15,
        bananas: 0,
        reason: "Hydration Complete",
      };
    case "bonus_chest":
      return {
        type: "bonus_chest",
        rewardKey: `bonus_chest:${datePart}`,
        date: datePart,
        xp: 25,
        bananas: 2,
        reason: "Weekly Bonus Path Chest",
      };
    default:
      return null;
  }
}

export function computeStageName(
  level: number,
  metrics?: Partial<MasteryMetrics>,
  grandfatheredStage?: number
): string {
  return computeStageNameForStage(
    computeEligibleEvolutionStage(level, metrics, grandfatheredStage)
  );
}

export function maxEvolutionStageForLevel(
  level: number,
  metrics?: Partial<MasteryMetrics>,
  grandfatheredStage?: number
): 1 | 2 | 3 | 4 {
  return computeEligibleEvolutionStage(level, metrics, grandfatheredStage);
}

/**
 * Computes the cumulative total XP floor implied by a stored (level, xp-in-level) pair
 * using the shared steeper polynomial curve.
 */
export function computeMinimumTotalXpForLevel(level: number, currentXpInLevel = 0): number {
  return computeMinimumTotalXpForLevelShared(level, currentXpInLevel);
}

/**
 * Deterministic level curve shared identically with client `companion.ts`.
 * Works symmetrically for XP gains and XP reversals (undoing sets cleanly demotes across level boundaries).
 */
export function computeLevelFromTotalXp(rawTotalXp: number): {
  level: number;
  xp: number;
  xpToNextLevel: number;
  totalXp: number;
  stage: string;
} {
  const derived = deriveLevelFromTotalXpShared(rawTotalXp);
  return {
    ...derived,
    stage: computeStageName(derived.level),
  };
}

export function mergeLevelUnlockedCosmetics(
  level: number,
  currentHeadwear: string[],
  currentProps: string[],
  currentThemes: string[]
): {
  unlockedHeadwear: string[];
  unlockedProps: string[];
  unlockedThemes: string[];
} {
  const headwear = new Set<string>([...DEFAULT_UNLOCKED_HEADWEAR, ...currentHeadwear]);
  const props = new Set<string>([...DEFAULT_UNLOCKED_PROPS, ...currentProps]);
  const themes = new Set<string>([...DEFAULT_UNLOCKED_THEMES, ...currentThemes]);

  const unlocked = getMilestoneCosmeticsForLevel(level);
  for (const h of unlocked.headwear) headwear.add(h);
  for (const p of unlocked.props) props.add(p);

  return {
    unlockedHeadwear: Array.from(headwear).filter(
      (id) => getCosmeticCost("headwear", id) !== null
    ),
    unlockedProps: Array.from(props).filter((id) => getCosmeticCost("prop", id) !== null),
    unlockedThemes: Array.from(themes).filter((id) => getCosmeticCost("theme", id) !== null),
  };
}

export function sanitizeCosmeticEquip<T extends string>(
  requested: string | undefined,
  allowed: string[],
  fallback: T
): T {
  if (requested && allowed.includes(requested)) {
    return requested as T;
  }
  return allowed.includes(fallback) ? fallback : (allowed[0] as T);
}
