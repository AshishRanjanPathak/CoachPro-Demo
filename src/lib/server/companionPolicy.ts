/**
 * Server-authoritative Bonobo Companion economy policy.
 * Single source of truth for reward grants, cosmetic costs, level progression,
 * and XP reversal so browser payloads can never mint XP, bananas, or unlocks.
 */

export const WORKOUT_SET_XP = 25;
export const MAX_DAILY_SET_REWARDS = 12;
export const FEED_BANANA_XP = 5;
export const STREAK_FREEZE_COST = 3;
export const BONUS_CHEST_MIN_WORKOUT_DAYS = 3;

export const DEFAULT_UNLOCKED_HEADWEAR = ["none", "red_headband"] as const;
export const DEFAULT_UNLOCKED_PROPS = ["none", "tiny_dumbbell"] as const;
export const DEFAULT_UNLOCKED_THEMES = ["obsidian", "jungle"] as const;

export const COSMETIC_CATALOG_COSTS = {
  headwear: {
    none: 0,
    red_headband: 0,
    beanie: 2,
    scouter: 4,
    gold_crown: 8,
  },
  prop: {
    none: 0,
    tiny_dumbbell: 0,
    banana: 1,
    iced_coffee: 3,
    golden_banana: 6,
  },
  theme: {
    obsidian: 0,
    jungle: 0,
    cafe: 4,
    cyber: 5,
  },
} as const;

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
      xp: 50;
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
        xp: 50,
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

export function computeStageName(level: number): string {
  if (level >= 7) return "Apex Bonobo";
  if (level >= 5) return "Super Bonobo";
  if (level >= 3) return "Iron Ape";
  return "Rookie";
}

export function maxEvolutionStageForLevel(level: number): 1 | 2 | 3 | 4 {
  if (level >= 7) return 4;
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  return 1;
}

/**
 * Computes the cumulative total XP floor implied by a stored (level, xp-in-level) pair.
 * Prevents older rows created before `extraState.totalXp` was tracked from collapsing to Level 1 on undo.
 */
export function computeMinimumTotalXpForLevel(level: number, currentXpInLevel = 0): number {
  const safeLevel = Math.max(1, Math.min(99, Math.round(Number.isFinite(level) ? level : 1)));
  let total = Math.max(0, Math.round(Number.isFinite(currentXpInLevel) ? currentXpInLevel : 0));
  let threshold = 100;
  for (let lv = 1; lv < safeLevel; lv++) {
    total += threshold;
    threshold = Math.round(threshold * 1.25);
  }
  return total;
}

/**
 * Deterministic level curve matching client `companion.ts`:
 * Level 1 needs 100 XP; each subsequent level threshold scales by `Math.round(prev * 1.25)`.
 * Works symmetrically for XP gains and XP reversals (undoing sets cleanly demotes across level boundaries).
 */
export function computeLevelFromTotalXp(rawTotalXp: number): {
  level: number;
  xp: number;
  xpToNextLevel: number;
  totalXp: number;
  stage: string;
} {
  const totalXp = Math.max(0, Math.round(Number.isFinite(rawTotalXp) ? rawTotalXp : 0));
  let remaining = totalXp;
  let level = 1;
  let xpToNextLevel = 100;

  while (remaining >= xpToNextLevel && level < 99) {
    remaining -= xpToNextLevel;
    level += 1;
    xpToNextLevel = Math.round(xpToNextLevel * 1.25);
  }

  return {
    level,
    xp: remaining,
    xpToNextLevel,
    totalXp,
    stage: computeStageName(level),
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

  if (level >= 2) headwear.add("beanie");
  if (level >= 3) props.add("iced_coffee");
  if (level >= 4) headwear.add("scouter");
  if (level >= 5) headwear.add("gold_crown");
  if (level >= 7) props.add("golden_banana");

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
