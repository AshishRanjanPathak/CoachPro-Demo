/**
 * Shared Bonobo Companion Progression Curve, Mastery Gates & Economy Rules.
 * Single source of truth imported by BOTH client (`companion.ts`) and server (`companionPolicy.ts`,
 * `postgresDataRepository.ts`) so XP, level, evolution stage, and costs can never drift.
 */

export const CURVE_VERSION = 2;

export const MAX_COMPANION_LEVEL = 99;
export const PRESTIGE_LEVEL = 20;

export const MAX_DAILY_SET_REWARDS = 12;
export const MAX_DAILY_NON_PR_XP = 360;
export const BASE_WORKOUT_SET_XP = 25;
export const DIMINISHED_WORKOUT_SET_XP = 10;
export const WORKOUT_COMPLETE_BASE_XP = 50;
export const VERIFIED_PR_XP = 40;
export const FEED_BANANA_XP = 5;

export const MAX_STREAK_FREEZE_SHIELDS = 2;
export const STREAK_FREEZE_COST_TIERS = [3, 5] as const;

export const COSMETIC_COSTS = {
  headwear: {
    none: 0,
    red_headband: 0,
    beanie: 4,
    scouter: 8,
    gold_crown: 18,
  },
  prop: {
    none: 0,
    tiny_dumbbell: 0,
    banana: 2,
    iced_coffee: 6,
    golden_banana: 15,
  },
  theme: {
    obsidian: 0,
    jungle: 0,
    cafe: 6,
    cyber: 10,
  },
} as const;

export type EvolutionStageNum = 1 | 2 | 3 | 4;

export interface MasteryMetrics {
  workoutsCompleted: number;
  verifiedPrs: number;
  scheduledStreakDays: number;
  checkInsCompleted: number;
}

export interface StageMasteryRequirement {
  stage: EvolutionStageNum;
  name: string;
  minLevel: number;
  minWorkouts: number;
  minPrs: number;
  minStreakDays: number;
  minCheckIns: number;
}

export const STAGE_MASTERY_REQUIREMENTS: readonly StageMasteryRequirement[] = [
  {
    stage: 1,
    name: "Baby Bonobo",
    minLevel: 1,
    minWorkouts: 0,
    minPrs: 0,
    minStreakDays: 0,
    minCheckIns: 0,
  },
  {
    stage: 2,
    name: "Iron Ape",
    minLevel: 5,
    minWorkouts: 5,
    minPrs: 0,
    minStreakDays: 3,
    minCheckIns: 0,
  },
  {
    stage: 3,
    name: "Super Bonobo",
    minLevel: 10,
    minWorkouts: 20,
    minPrs: 1,
    minStreakDays: 7,
    minCheckIns: 0,
  },
  {
    stage: 4,
    name: "Apex Bonobo",
    minLevel: 15,
    minWorkouts: 50,
    minPrs: 5,
    minStreakDays: 14,
    minCheckIns: 10,
  },
] as const;

export const PRESTIGE_MASTERY_REQUIREMENT = {
  minLevel: PRESTIGE_LEVEL,
  minWorkouts: 100,
  minPrs: 10,
  minStreakDays: 21,
} as const;

/**
 * Steeper polynomial XP curve rounded to the nearest 25 XP:
 * - Lv 1 -> 2: 150 XP (fast Day-1 hook)
 * - Lv 5 (Iron Ape): 1,275 XP total (~1.5 weeks)
 * - Lv 10 (Super Bonobo): 8,450 XP total (~2 months)
 * - Lv 15 (Apex Bonobo): 26,350 XP total (~6 months)
 * - Lv 20 (Prestige): 58,750 XP total (~9-12 months)
 */
export function xpRequiredForLevel(level: number): number {
  const safeLv = Math.max(1, Math.min(MAX_COMPANION_LEVEL, Math.round(Number.isFinite(level) ? level : 1)));
  return Math.round((150 + 65 * Math.pow(safeLv - 1, 1.65)) / 25) * 25;
}

export function computeMinimumTotalXpForLevelShared(level: number, currentXpInLevel = 0): number {
  const safeLevel = Math.max(1, Math.min(MAX_COMPANION_LEVEL, Math.round(Number.isFinite(level) ? level : 1)));
  let total = Math.max(0, Math.round(Number.isFinite(currentXpInLevel) ? currentXpInLevel : 0));
  for (let lv = 1; lv < safeLevel; lv++) {
    total += xpRequiredForLevel(lv);
  }
  return total;
}

export function legacyMaxStageForLevel(level: number): EvolutionStageNum {
  if (level >= 7) return 4;
  if (level >= 5) return 3;
  if (level >= 3) return 2;
  return 1;
}

export function computeStageNameForStage(stage: EvolutionStageNum): string {
  return STAGE_MASTERY_REQUIREMENTS.find((s) => s.stage === stage)?.name || "Baby Bonobo";
}

export function computeEligibleEvolutionStage(
  level: number,
  metrics?: Partial<MasteryMetrics>,
  grandfatheredStage: number = 1
): EvolutionStageNum {
  const safeFloor = Math.max(1, Math.min(4, Math.round(grandfatheredStage || 1))) as EvolutionStageNum;
  let eligible: EvolutionStageNum = safeFloor;

  for (const req of STAGE_MASTERY_REQUIREMENTS) {
    if (level < req.minLevel) continue;
    if (!metrics) {
      if (req.stage > eligible) eligible = req.stage;
      continue;
    }
    const workoutsOk = (metrics.workoutsCompleted ?? 0) >= req.minWorkouts;
    const prsOk = (metrics.verifiedPrs ?? 0) >= req.minPrs;
    const streakOk = (metrics.scheduledStreakDays ?? 0) >= req.minStreakDays;
    const checkInsOk = (metrics.checkInsCompleted ?? 0) >= req.minCheckIns;
    if (workoutsOk && prsOk && streakOk && checkInsOk && req.stage > eligible) {
      eligible = req.stage;
    }
  }

  return eligible;
}

export function isPrestigeUnlocked(level: number, metrics?: Partial<MasteryMetrics>): boolean {
  if (level < PRESTIGE_MASTERY_REQUIREMENT.minLevel) return false;
  if (!metrics) return true;
  return (
    (metrics.workoutsCompleted ?? 0) >= PRESTIGE_MASTERY_REQUIREMENT.minWorkouts &&
    (metrics.verifiedPrs ?? 0) >= PRESTIGE_MASTERY_REQUIREMENT.minPrs &&
    (metrics.scheduledStreakDays ?? 0) >= PRESTIGE_MASTERY_REQUIREMENT.minStreakDays
  );
}

export function deriveLevelFromTotalXpShared(rawTotalXp: number): {
  level: number;
  xp: number;
  xpToNextLevel: number;
  totalXp: number;
} {
  const totalXp = Math.max(0, Math.round(Number.isFinite(rawTotalXp) ? rawTotalXp : 0));
  let remaining = totalXp;
  let level = 1;
  let xpToNextLevel = xpRequiredForLevel(level);

  while (remaining >= xpToNextLevel && level < MAX_COMPANION_LEVEL) {
    remaining -= xpToNextLevel;
    level += 1;
    xpToNextLevel = xpRequiredForLevel(level);
  }

  return { level, xp: remaining, xpToNextLevel, totalXp };
}

/**
 * Diminishing XP per manually logged Main Set on the same calendar day:
 * - Sets 1-8: 25 XP each (200 XP)
 * - Sets 9-12: 10 XP each (40 XP)
 * - Sets 13+: 0 XP (prevents junk-volume farming)
 */
export function computeSetXpForDailyIndex(dailyIndexZeroBased: number): number {
  if (dailyIndexZeroBased < 0) return 0;
  if (dailyIndexZeroBased < 8) return BASE_WORKOUT_SET_XP;
  if (dailyIndexZeroBased < MAX_DAILY_SET_REWARDS) return DIMINISHED_WORKOUT_SET_XP;
  return 0;
}

export function computeBatchSetXp(existingRewardedSetsToday: number, newManualMainSets: number): number {
  const start = Math.max(0, Math.floor(existingRewardedSetsToday));
  const count = Math.max(0, Math.floor(newManualMainSets));
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += computeSetXpForDailyIndex(start + i);
  }
  return total;
}

/**
 * Scheduled-day streak multiplier applied strictly to workout completion bonus XP.
 */
export function computeStreakMultiplier(scheduledStreakDays: number): number {
  const days = Math.max(0, Math.floor(scheduledStreakDays));
  if (days >= 14) return 1.5;
  if (days >= 7) return 1.25;
  if (days >= 3) return 1.1;
  return 1.0;
}

export function computeWorkoutCompleteXp(scheduledStreakDays: number): number {
  return Math.round(WORKOUT_COMPLETE_BASE_XP * computeStreakMultiplier(scheduledStreakDays));
}

/**
 * Escalating Streak Freeze shield cost; returns null when already at shield cap (max 2).
 */
export function getStreakFreezeCost(currentShieldsHeld: number): number | null {
  const held = Math.max(0, Math.floor(currentShieldsHeld));
  if (held >= MAX_STREAK_FREEZE_SHIELDS) return null;
  return STREAK_FREEZE_COST_TIERS[held] ?? STREAK_FREEZE_COST_TIERS[STREAK_FREEZE_COST_TIERS.length - 1];
}

export type QuestTier = "rookie" | "challenger" | "veteran" | "apex";

export function getQuestTierForLevel(level: number): QuestTier {
  if (level >= 15) return "apex";
  if (level >= 10) return "veteran";
  if (level >= 5) return "challenger";
  return "rookie";
}

export function getWeeklyChestRequiredDays(level: number, scheduledDaysPerWeek: number = 3): number {
  const tier = getQuestTierForLevel(level);
  const safeSched = Math.max(3, Math.min(7, Math.round(scheduledDaysPerWeek || 3)));
  if (tier === "rookie") return 3;
  if (tier === "challenger") return 4;
  return Math.max(4, safeSched);
}

/**
 * Free milestone cosmetic unlocks pushed onto the harder progression ladder.
 */
export function getMilestoneCosmeticsForLevel(level: number): {
  headwear: string[];
  props: string[];
} {
  const headwear: string[] = [];
  const props: string[] = [];
  if (level >= 4) headwear.push("beanie");
  if (level >= 6) props.push("iced_coffee");
  if (level >= 8) headwear.push("scouter");
  if (level >= 12) headwear.push("gold_crown");
  if (level >= 15) props.push("golden_banana");
  return { headwear, props };
}
