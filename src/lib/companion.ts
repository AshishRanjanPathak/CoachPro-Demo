/**
 * Bonobo Companion State & Progression Engine.
 * Manages XP, leveling, moods, unlocked cosmetics, streak freezes, and sound triggers.
 * Persists state in localStorage and dispatches reactive events.
 */

import { getTodayIsoDate } from "@/lib/coachSchedule";
import {
  CURVE_VERSION,
  MAX_STREAK_FREEZE_SHIELDS,
  STAGE_MASTERY_REQUIREMENTS,
  computeEligibleEvolutionStage,
  computeMinimumTotalXpForLevelShared,
  deriveLevelFromTotalXpShared,
  getMilestoneCosmeticsForLevel,
  getStreakFreezeCost,
  legacyMaxStageForLevel,
  type MasteryMetrics,
} from "@/lib/companionCurve";

export type CompanionMood =
  | "happy"
  | "focused"
  | "caring"
  | "celebrating"
  | "pumped"
  | "content"
  | "sleepy"
  | "hungry";

export type CompanionMode = "gamified" | "pro_minimalist";
export type CompanionTheme = "jungle" | "cyber" | "cafe" | "obsidian";
export type CompanionHeadwear = "none" | "red_headband" | "beanie" | "scouter" | "gold_crown";
export type CompanionProp = "none" | "tiny_dumbbell" | "banana" | "iced_coffee" | "golden_banana";
export type EvolutionStageNumber = 1 | 2 | 3 | 4;

export interface EvolutionStageInfo {
  stage: EvolutionStageNumber;
  id: "baby_bonobo" | "iron_ape" | "super_bonobo" | "apex_bonobo";
  name: string;
  badgeTitle: string;
  tagline: string;
  minLevel: number;
  auraLabel: string;
  auraHex: string;
}

export const EVOLUTION_STAGES: EvolutionStageInfo[] = [
  {
    stage: 1,
    id: "baby_bonobo",
    name: "Baby Bonobo",
    badgeTitle: "Stage 1 • Rookie",
    tagline: "Fresh in the squat rack. Powered by bananas and rookie gains.",
    minLevel: STAGE_MASTERY_REQUIREMENTS[0].minLevel,
    auraLabel: "None",
    auraHex: "#A1A1AA",
  },
  {
    stage: 2,
    id: "iron_ape",
    name: "Iron Ape",
    badgeTitle: "Stage 2 • Iron Form",
    tagline: "Broader traps, taped wrists, zero skipped leg days.",
    minLevel: STAGE_MASTERY_REQUIREMENTS[1].minLevel,
    auraLabel: "Ember Aura",
    auraHex: "#F97316",
  },
  {
    stage: 3,
    id: "super_bonobo",
    name: "Super Bonobo",
    badgeTitle: "Stage 3 • Super Form",
    tagline: "Spiked golden fur triggered strictly by strict-form PRs.",
    minLevel: STAGE_MASTERY_REQUIREMENTS[2].minLevel,
    auraLabel: "Golden Ki",
    auraHex: "#FACC15",
  },
  {
    stage: 4,
    id: "apex_bonobo",
    name: "Apex Bonobo",
    badgeTitle: "Stage 4 • Final Form",
    tagline: "Calm silver-white mastery. Gravity respects your deadlift.",
    minLevel: STAGE_MASTERY_REQUIREMENTS[3].minLevel,
    auraLabel: "Ultra Aura",
    auraHex: "#E2E8F0",
  },
];

export function getEvolutionStage(
  level: number,
  metrics?: Partial<MasteryMetrics>,
  grandfatheredStage?: number
): EvolutionStageInfo {
  const stageNum = computeEligibleEvolutionStage(level, metrics, grandfatheredStage);
  return EVOLUTION_STAGES.find((s) => s.stage === stageNum) ?? EVOLUTION_STAGES[0];
}

export function getNextEvolutionStage(
  level: number,
  metrics?: Partial<MasteryMetrics>,
  grandfatheredStage?: number
): EvolutionStageInfo | null {
  const current = computeEligibleEvolutionStage(level, metrics, grandfatheredStage);
  return EVOLUTION_STAGES.find((s) => s.stage > current) ?? null;
}

export interface CompanionState {
  name: string;
  level: number;
  xp: number;
  xpToNextLevel: number;
  totalXp: number;
  mood: CompanionMood;
  mode: CompanionMode;
  theme: CompanionTheme;
  equippedHeadwear: CompanionHeadwear;
  equippedProp: CompanionProp;
  unlockedHeadwear: CompanionHeadwear[];
  unlockedProps: CompanionProp[];
  unlockedThemes?: CompanionTheme[];
  selectedForm?: EvolutionStageNumber | "auto";
  bananaInventory: number;
  totalBananasEarned: number;
  snacksFedToday: number;
  lastFedDate: string;
  waterStreakDays: number;
  hasHydratedToday: boolean;
  dailyXpToday?: number;
  dailyXpGoal?: number;
  streakFreezeCount?: number;
  claimedBonusChestWeek?: string;
  completedWorkoutDates?: string[];
  protectedRecoveryDates?: string[];
  curveVersion?: number;
  grandfatheredStage?: EvolutionStageNumber;
  season1Og?: boolean;
}

export function resolveDisplayStage(
  state: Pick<CompanionState, "level" | "selectedForm" | "grandfatheredStage">,
  metrics?: Partial<MasteryMetrics>
): EvolutionStageNumber {
  const maxStage = getEvolutionStage(state.level, metrics, state.grandfatheredStage).stage;
  if (!state.selectedForm || state.selectedForm === "auto") return maxStage;
  return state.selectedForm <= maxStage ? state.selectedForm : maxStage;
}

const DEFAULT_COMPANION_STATE: CompanionState = {
  name: "Barnaby",
  level: 1,
  xp: 0,
  xpToNextLevel: 150,
  totalXp: 0,
  mood: "happy",
  mode: "gamified",
  theme: "jungle",
  equippedHeadwear: "red_headband",
  equippedProp: "tiny_dumbbell",
  unlockedHeadwear: ["none", "red_headband"],
  unlockedProps: ["none", "banana", "tiny_dumbbell"],
  unlockedThemes: ["obsidian", "jungle"],
  selectedForm: "auto",
  bananaInventory: 0,
  totalBananasEarned: 0,
  snacksFedToday: 0,
  lastFedDate: getTodayIsoDate(),
  waterStreakDays: 0,
  hasHydratedToday: false,
  dailyXpToday: 0,
  dailyXpGoal: 120,
  streakFreezeCount: 0,
  completedWorkoutDates: [],
  protectedRecoveryDates: [],
  curveVersion: CURVE_VERSION,
};

const STORAGE_KEY = "coachpro_bonobo_state";

let inMemoryCompanionState: CompanionState | null = null;
let companionServerSyncHandler:
  | ((state: CompanionState, options?: { immediate?: boolean }) => void)
  | null = null;
let companionSyncCancelHandler: (() => void) | null = null;
let companionRewardHandler: ((rewardKey: string) => void) | null = null;
let companionActionHandler:
  | ((
      action:
        | { action: "feed_banana" }
        | { action: "buy_streak_freeze" }
        | { action: "unlock_cosmetic"; kind: "headwear" | "prop" | "theme"; itemId: string }
    ) => void)
  | null = null;

function computeMinimumTotalXp(level: number, currentXpInLevel = 0): number {
  return computeMinimumTotalXpForLevelShared(level, currentXpInLevel);
}

function deriveLevelFromTotalXp(rawTotalXp: number): {
  level: number;
  xp: number;
  xpToNextLevel: number;
  totalXp: number;
} {
  return deriveLevelFromTotalXpShared(rawTotalXp);
}

export function registerCompanionSyncHandler(
  handler: ((state: CompanionState, options?: { immediate?: boolean }) => void) | null,
  cancelHandler?: (() => void) | null
): void {
  companionServerSyncHandler = handler;
  companionSyncCancelHandler = cancelHandler ?? null;
}

export function cancelPendingCompanionSync(): void {
  if (companionSyncCancelHandler) {
    companionSyncCancelHandler();
  }
}

export function registerCompanionEconomyHandlers(handlers: {
  claimReward: ((rewardKey: string) => void) | null;
  performAction: typeof companionActionHandler;
}): void {
  companionRewardHandler = handlers.claimReward;
  companionActionHandler = handlers.performAction;
}

export function notifyServerCompanionReward(rewardKey: string): void {
  if (companionRewardHandler) {
    companionRewardHandler(rewardKey);
  }
}

export function notifyServerCompanionAction(
  action:
    | { action: "feed_banana" }
    | { action: "buy_streak_freeze" }
    | { action: "unlock_cosmetic"; kind: "headwear" | "prop" | "theme"; itemId: string }
): void {
  if (companionActionHandler) {
    companionActionHandler(action);
  }
}

export function clearCompanionState(): void {
  inMemoryCompanionState = null;
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage restriction
  }
}

export function loadCompanionState(): CompanionState {
  if (typeof window === "undefined") return inMemoryCompanionState || DEFAULT_COMPANION_STATE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return inMemoryCompanionState || DEFAULT_COMPANION_STATE;
    const parsed = JSON.parse(raw);
    const today = getTodayIsoDate();

    // Reset daily counters if date changed
    if (parsed.lastFedDate !== today) {
      parsed.snacksFedToday = 0;
      parsed.hasHydratedToday = false;
      parsed.dailyXpToday = 0;
      parsed.lastFedDate = today;
    }
    return { ...DEFAULT_COMPANION_STATE, ...parsed };
  } catch {
    return inMemoryCompanionState || DEFAULT_COMPANION_STATE;
  }
}

export function saveCompanionState(
  state: CompanionState,
  options?: { skipServerSync?: boolean; immediate?: boolean }
): void {
  inMemoryCompanionState = state;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      window.dispatchEvent(new CustomEvent("coachpro_bonobo_updated", { detail: state }));
    } catch {
      // Ignore storage quota
    }
  }
  if (!options?.skipServerSync && companionServerSyncHandler) {
    companionServerSyncHandler(state, { immediate: options?.immediate });
  }
}

export function hydrateCompanionFromSeed(seed?: {
  level: number;
  xp: number;
  bananas: number;
  streakShields: number;
  hydratedDate: string | null;
  extraState?: Record<string, unknown> | null;
  completedWorkoutDates?: string[];
}): CompanionState {
  const current = loadCompanionState();
  if (!seed) return current;

  const extra = seed.extraState && typeof seed.extraState === "object" ? seed.extraState : {};
  const extraDates = Array.isArray(extra.completedWorkoutDates)
    ? (extra.completedWorkoutDates as string[])
    : [];
  const mergedWorkoutDates = Array.from(
    new Set([
      ...(current.completedWorkoutDates || []),
      ...extraDates,
      ...(seed.completedWorkoutDates || []),
    ])
  )
    .sort()
    .slice(-60);

  const hasMeaningfulServerSeed =
    seed.xp > 0 ||
    seed.level > 1 ||
    seed.bananas > 0 ||
    Object.keys(extra).length > 0 ||
    mergedWorkoutDates.length > (current.completedWorkoutDates?.length || 0);

  if (!hasMeaningfulServerSeed) {
    return current;
  }

  const today = getTodayIsoDate();
  const extraFedDate = typeof extra.lastFedDate === "string" ? extra.lastFedDate : today;
  const isSameDay = extraFedDate === today;

  // Derive level, xp, and xpToNextLevel strictly from one canonical totalXp (with Season 1 grandfathering)
  const isLegacyRow = extra.curveVersion !== CURVE_VERSION && (seed.level > 1 || seed.xp > 0);
  const grandfatheredStage = Math.max(
    isLegacyRow ? legacyMaxStageForLevel(seed.level || 1) : 1,
    typeof extra.grandfatheredStage === "number" ? extra.grandfatheredStage : 1
  ) as EvolutionStageNumber;
  const seedTotalFloor = computeMinimumTotalXp(seed.level || 1, seed.xp || 0);
  const seedTotalXp =
    !isLegacyRow && typeof extra.totalXp === "number" && Number.isFinite(extra.totalXp)
      ? Math.max(seedTotalFloor, Math.round(extra.totalXp))
      : seedTotalFloor;
  const currentTotalFloor = computeMinimumTotalXp(current.level || 1, current.xp || 0);
  const currentTotalXp = Math.max(currentTotalFloor, Math.round(current.totalXp || 0));
  const useSeedProgression =
    seedTotalXp > 0 || seed.level > 1 || seed.xp > 0 || Object.keys(extra).length > 0;
  const derived = deriveLevelFromTotalXp(useSeedProgression ? seedTotalXp : currentTotalXp);

  const hydrated: CompanionState = {
    ...current,
    ...(extra as Partial<CompanionState>),
    level: derived.level,
    xp: derived.xp,
    xpToNextLevel: derived.xpToNextLevel,
    totalXp: derived.totalXp,
    curveVersion: CURVE_VERSION,
    grandfatheredStage,
    season1Og: Boolean(extra.season1Og || isLegacyRow),
    bananaInventory:
      current.xp === 0 && current.level === 1 && current.bananaInventory === 0
        ? seed.bananas
        : typeof extra.totalBananasEarned === "number"
          ? seed.bananas
          : current.bananaInventory,
    streakFreezeCount:
      typeof seed.streakShields === "number" ? seed.streakShields : current.streakFreezeCount,
    hasHydratedToday: seed.hydratedDate === today || (isSameDay && Boolean(extra.hasHydratedToday)),
    snacksFedToday: isSameDay ? Number(extra.snacksFedToday ?? current.snacksFedToday ?? 0) : 0,
    dailyXpToday: isSameDay ? Number(extra.dailyXpToday ?? current.dailyXpToday ?? 0) : 0,
    lastFedDate: today,
    completedWorkoutDates: mergedWorkoutDates,
  };

  saveCompanionState(hydrated, { skipServerSync: true });
  return hydrated;
}

export interface FeedResult {
  state: CompanionState;
  leveledUp: boolean;
  newLevel: number;
  xpAdded: number;
  evolved?: boolean;
  previousStage?: EvolutionStageNumber;
  newStage?: EvolutionStageNumber;
}

export function awardEarnedBananas(count: number, _reason: string): CompanionState {
  const current = loadCompanionState();
  if (count <= 0) return current;

  const updated: CompanionState = {
    ...current,
    bananaInventory: (current.bananaInventory || 0) + count,
    totalBananasEarned: (current.totalBananasEarned || 0) + count,
  };

  saveCompanionState(updated);
  return updated;
}

export interface FeedBananaResult {
  success: boolean;
  error?: string;
  state: CompanionState;
  leveledUp: boolean;
  newLevel: number;
}

export function feedBananaToCompanion(): FeedBananaResult {
  const current = loadCompanionState();

  // Enforce finite inventory: cannot feed if inventory is zero
  if (!current.bananaInventory || current.bananaInventory <= 0) {
    return {
      success: false,
      error: "No bananas in stash! Complete today's workout or morning check-in to earn more 🍌",
      state: current,
      leveledUp: false,
      newLevel: current.level
    };
  }

  // Deduct 1 banana from inventory and add +5 bond XP
  const newInventory = current.bananaInventory - 1;
  const feedResult = addCompanionXp(5, "Ate Stored Banana 🍌");

  const finalState: CompanionState = {
    ...feedResult.state,
    bananaInventory: newInventory,
    snacksFedToday: (current.snacksFedToday || 0) + 1,
    lastFedDate: getTodayIsoDate(),
  };

  saveCompanionState(finalState, { skipServerSync: true });
  notifyServerCompanionAction({ action: "feed_banana" });

  return {
    success: true,
    state: finalState,
    leveledUp: feedResult.leveledUp,
    newLevel: feedResult.newLevel
  };
}

export function addCompanionXp(amount: number, reason: string): FeedResult {
  const current = loadCompanionState();

  // Safety rule: Never award XP or game incentives for reporting pain, injury, or triage
  const lowerReason = reason.toLowerCase();
  if (lowerReason.includes("injury") || lowerReason.includes("pain") || lowerReason.includes("triage")) {
    return {
      state: current,
      leveledUp: false,
      newLevel: current.level,
      xpAdded: 0
    };
  }

  // If in Pro Minimalist mode, do not process gamified leveling
  if (current.mode === "pro_minimalist") {
    return {
      state: current,
      leveledUp: false,
      newLevel: current.level,
      xpAdded: 0
    };
  }

  const currentTotal = Math.max(
    computeMinimumTotalXp(current.level, current.xp),
    Math.round(Number.isFinite(current.totalXp) ? current.totalXp : 0)
  );
  const derived = deriveLevelFromTotalXp(currentTotal + amount);
  const { level, xp, xpToNextLevel: xpToNext, totalXp } = derived;
  const leveledUp = level > current.level;
  const previousStage = getEvolutionStage(current.level).stage;

  const newStageInfo = getEvolutionStage(level);
  const newStage = newStageInfo.stage;
  const evolved = newStage > previousStage;

  // Auto-unlock cosmetics based on pushed-out level milestones
  const unlockedHeadwear = [...current.unlockedHeadwear];
  const unlockedProps = [...current.unlockedProps];
  const milestoneUnlocks = getMilestoneCosmeticsForLevel(level);
  for (const h of milestoneUnlocks.headwear) {
    if (!unlockedHeadwear.includes(h as CompanionHeadwear)) {
      unlockedHeadwear.push(h as CompanionHeadwear);
    }
  }
  for (const p of milestoneUnlocks.props) {
    if (!unlockedProps.includes(p as CompanionProp)) {
      unlockedProps.push(p as CompanionProp);
    }
  }

  const updated: CompanionState = {
    ...current,
    level,
    xp,
    xpToNextLevel: xpToNext,
    totalXp,
    dailyXpToday: (current.dailyXpToday || 0) + amount,
    mood: evolved ? "celebrating" : "pumped",
    unlockedHeadwear,
    unlockedProps,
  };

  saveCompanionState(updated);

  // Dispatch feed & evolution animation event
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("coachpro_bonobo_feed_animation", {
        detail: {
          reason,
          amount,
          leveledUp,
          level,
          evolved,
          previousStage,
          newStage,
          stageName: newStageInfo.name,
        },
      })
    );
  }

  return {
    state: updated,
    leveledUp,
    newLevel: level,
    xpAdded: amount,
    evolved,
    previousStage,
    newStage,
  };
}

export function buyStreakFreezeWithBananas(explicitCost?: number): {
  success: boolean;
  error?: string;
  state: CompanionState;
} {
  const current = loadCompanionState();
  const held = Math.max(0, current.streakFreezeCount || 0);
  const dynamicCost = getStreakFreezeCost(held);
  if (dynamicCost === null || held >= MAX_STREAK_FREEZE_SHIELDS) {
    return {
      success: false,
      error: `Max ${MAX_STREAK_FREEZE_SHIELDS} Streak Freeze shields stored.`,
      state: current,
    };
  }
  const cost = typeof explicitCost === "number" ? explicitCost : dynamicCost;
  if ((current.bananaInventory || 0) < cost) {
    return {
      success: false,
      error: `Need ${cost} bananas for a Streak Freeze shield.`,
      state: current,
    };
  }
  const updated: CompanionState = {
    ...current,
    bananaInventory: current.bananaInventory - cost,
    streakFreezeCount: held + 1,
    mood: "happy",
  };
  saveCompanionState(updated, { skipServerSync: true });
  notifyServerCompanionAction({ action: "buy_streak_freeze" });
  return { success: true, state: updated };
}

export function recordCompletedWorkoutDate(isoDate: string = getTodayIsoDate()): CompanionState {
  const current = loadCompanionState();
  const prev = current.completedWorkoutDates || [];
  if (prev.includes(isoDate)) return current;
  const updated: CompanionState = {
    ...current,
    completedWorkoutDates: [...prev, isoDate].slice(-60),
  };
  saveCompanionState(updated);
  return updated;
}

export interface ServerCompanionSnapshot {
  xp?: number;
  xpToNextLevel?: number;
  totalXp?: number;
  bananaInventory?: number;
  level?: number;
  streakFreezeCount?: number;
  snacksFedToday?: number;
  dailyXpToday?: number;
  hasHydratedToday?: boolean;
  claimedBonusChestWeek?: string;
  unlockedHeadwear?: CompanionHeadwear[];
  unlockedProps?: CompanionProp[];
  unlockedThemes?: CompanionTheme[];
  equippedHeadwear?: CompanionHeadwear;
  equippedProp?: CompanionProp;
  theme?: CompanionTheme;
  grandfatheredStage?: EvolutionStageNumber;
  curveVersion?: number;
  season1Og?: boolean;
}

export function subtractCompanionXp(amount: number, _reason?: string): FeedResult {
  void _reason;
  const current = loadCompanionState();
  const safeAmount = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0));
  if (safeAmount <= 0 || current.mode === "pro_minimalist") {
    return {
      state: current,
      leveledUp: false,
      newLevel: current.level,
      xpAdded: 0,
    };
  }

  const currentTotal = Math.max(
    computeMinimumTotalXp(current.level, current.xp),
    Math.round(Number.isFinite(current.totalXp) ? current.totalXp : 0)
  );
  const { level, xp: remaining, xpToNextLevel, totalXp: nextTotalXp } = deriveLevelFromTotalXp(
    currentTotal - safeAmount
  );

  const nextDailyXp = Math.max(0, (current.dailyXpToday || 0) - safeAmount);
  const previousStage = getEvolutionStage(current.level).stage;
  const newStage = getEvolutionStage(level).stage;

  const updated: CompanionState = {
    ...current,
    level,
    xp: remaining,
    xpToNextLevel,
    totalXp: nextTotalXp,
    dailyXpToday: nextDailyXp,
    selectedForm:
      current.selectedForm && current.selectedForm !== "auto" && current.selectedForm > newStage
        ? newStage
        : current.selectedForm,
  };

  saveCompanionState(updated, { skipServerSync: true });
  return {
    state: updated,
    leveledUp: false,
    newLevel: level,
    xpAdded: -Math.min(safeAmount, current.totalXp || current.xp || 0),
    evolved: newStage !== previousStage,
    previousStage,
    newStage,
  };
}

/**
 * Reconciles canonical Postgres ledger XP and banana balances into client companion state
 * after atomic server reward/spend/undo calls without looping a duplicate state sync.
 */
export function applyServerCompanionRewardSnapshot(
  snapshot: ServerCompanionSnapshot
): CompanionState {
  // Authoritative server response cancels any queued stale state sync so old data cannot overwrite it
  cancelPendingCompanionSync();
  const current = loadCompanionState();
  const nextBananas =
    typeof snapshot.bananaInventory === "number" && Number.isFinite(snapshot.bananaInventory)
      ? Math.max(0, Math.round(snapshot.bananaInventory))
      : current.bananaInventory;
  const hasSnapshotProgression =
    typeof snapshot.totalXp === "number" ||
    typeof snapshot.level === "number" ||
    typeof snapshot.xp === "number";
  const snapshotTotalFloor = computeMinimumTotalXp(
    typeof snapshot.level === "number" ? snapshot.level : current.level,
    typeof snapshot.xp === "number" ? snapshot.xp : current.xp
  );
  const snapshotTotalXp =
    typeof snapshot.totalXp === "number" && Number.isFinite(snapshot.totalXp)
      ? Math.max(snapshotTotalFloor, Math.round(snapshot.totalXp))
      : snapshotTotalFloor;
  const derived = hasSnapshotProgression
    ? deriveLevelFromTotalXp(snapshotTotalXp)
    : deriveLevelFromTotalXp(
        Math.max(computeMinimumTotalXp(current.level, current.xp), current.totalXp || 0)
      );
  const nextXp = derived.xp;
  const nextLevel = derived.level;
  const nextXpToNext = derived.xpToNextLevel;
  const nextTotalXp = derived.totalXp;
  const nextFreezeCount =
    typeof snapshot.streakFreezeCount === "number" && Number.isFinite(snapshot.streakFreezeCount)
      ? Math.max(0, Math.round(snapshot.streakFreezeCount))
      : current.streakFreezeCount;
  const nextSnacksFed =
    typeof snapshot.snacksFedToday === "number" && Number.isFinite(snapshot.snacksFedToday)
      ? Math.max(0, Math.round(snapshot.snacksFedToday))
      : current.snacksFedToday;
  const nextDailyXp =
    typeof snapshot.dailyXpToday === "number" && Number.isFinite(snapshot.dailyXpToday)
      ? Math.max(0, Math.round(snapshot.dailyXpToday))
      : current.dailyXpToday;

  const updated: CompanionState = {
    ...current,
    xp: nextXp,
    xpToNextLevel: nextXpToNext,
    totalXp: nextTotalXp,
    bananaInventory: nextBananas,
    level: nextLevel,
    streakFreezeCount: nextFreezeCount,
    snacksFedToday: nextSnacksFed,
    dailyXpToday: nextDailyXp,
    ...(typeof snapshot.hasHydratedToday === "boolean"
      ? { hasHydratedToday: snapshot.hasHydratedToday }
      : {}),
    ...(typeof snapshot.claimedBonusChestWeek === "string"
      ? { claimedBonusChestWeek: snapshot.claimedBonusChestWeek }
      : {}),
    ...(Array.isArray(snapshot.unlockedHeadwear)
      ? { unlockedHeadwear: snapshot.unlockedHeadwear }
      : {}),
    ...(Array.isArray(snapshot.unlockedProps) ? { unlockedProps: snapshot.unlockedProps } : {}),
    ...(Array.isArray(snapshot.unlockedThemes)
      ? { unlockedThemes: snapshot.unlockedThemes }
      : {}),
    ...(snapshot.equippedHeadwear ? { equippedHeadwear: snapshot.equippedHeadwear } : {}),
    ...(snapshot.equippedProp ? { equippedProp: snapshot.equippedProp } : {}),
    ...(snapshot.theme ? { theme: snapshot.theme } : {}),
    ...(typeof snapshot.grandfatheredStage === "number"
      ? { grandfatheredStage: snapshot.grandfatheredStage }
      : {}),
    ...(typeof snapshot.curveVersion === "number" ? { curveVersion: snapshot.curveVersion } : {}),
    ...(typeof snapshot.season1Og === "boolean" ? { season1Og: snapshot.season1Og } : {}),
  };

  saveCompanionState(updated, { skipServerSync: true });
  return updated;
}

export function recordProtectedRecoveryDate(isoDate: string = getTodayIsoDate()): CompanionState {
  const current = loadCompanionState();
  const prev = current.protectedRecoveryDates || [];
  if (prev.includes(isoDate)) return current;
  const updated: CompanionState = {
    ...current,
    protectedRecoveryDates: [...prev, isoDate].slice(-60),
  };
  saveCompanionState(updated);
  return updated;
}

export function claimBonusPathChest(
  weekKey: string,
  xpReward: number = 25,
  bananaReward: number = 2
): { claimed: boolean; state: CompanionState } {
  const current = loadCompanionState();
  if (current.claimedBonusChestWeek === weekKey) {
    return { claimed: false, state: current };
  }
  const safeXp = Math.max(0, Math.round(Number.isFinite(xpReward) ? xpReward : 0));
  const safeBananas = Math.max(0, Math.round(Number.isFinite(bananaReward) ? bananaReward : 0));
  const baseTotalXp = Math.max(
    computeMinimumTotalXp(current.level, current.xp),
    Math.round(Number.isFinite(current.totalXp) ? current.totalXp : 0)
  );
  const derived = deriveLevelFromTotalXp(baseTotalXp + safeXp);
  const unlockedHeadwear = [...current.unlockedHeadwear];
  const unlockedProps = [...current.unlockedProps];
  const milestoneUnlocks = getMilestoneCosmeticsForLevel(derived.level);
  for (const h of milestoneUnlocks.headwear) {
    if (!unlockedHeadwear.includes(h as CompanionHeadwear)) {
      unlockedHeadwear.push(h as CompanionHeadwear);
    }
  }
  for (const p of milestoneUnlocks.props) {
    if (!unlockedProps.includes(p as CompanionProp)) {
      unlockedProps.push(p as CompanionProp);
    }
  }

  // Persist claimedBonusChestWeek atomically BEFORE calling reward API (no premature state sync race)
  const updated: CompanionState = {
    ...current,
    level: derived.level,
    xp: derived.xp,
    xpToNextLevel: derived.xpToNextLevel,
    totalXp: derived.totalXp,
    dailyXpToday: (current.dailyXpToday || 0) + safeXp,
    bananaInventory: (current.bananaInventory || 0) + safeBananas,
    totalBananasEarned: (current.totalBananasEarned || 0) + safeBananas,
    unlockedHeadwear,
    unlockedProps,
    claimedBonusChestWeek: weekKey,
  };
  saveCompanionState(updated, { skipServerSync: true });
  notifyServerCompanionReward(`bonus_chest:${weekKey}`);
  return { claimed: true, state: updated };
}

export function unlockCosmeticWithBananas(
  kind: "headwear" | "prop" | "theme",
  itemId: string,
  cost: number
): { success: boolean; error?: string; state: CompanionState } {
  const current = loadCompanionState();
  const safeThemes = current.unlockedThemes || ["obsidian", "jungle"];

  const alreadyUnlocked =
    kind === "headwear"
      ? current.unlockedHeadwear.includes(itemId as CompanionHeadwear)
      : kind === "prop"
        ? current.unlockedProps.includes(itemId as CompanionProp)
        : safeThemes.includes(itemId as CompanionTheme);

  if (!alreadyUnlocked && (current.bananaInventory || 0) < cost) {
    return {
      success: false,
      error: `Need ${cost} bananas to unlock! Complete workouts or daily check-ins to earn more.`,
      state: current,
    };
  }

  const nextBananas = alreadyUnlocked
    ? current.bananaInventory || 0
    : (current.bananaInventory || 0) - cost;

  const updated: CompanionState = {
    ...current,
    bananaInventory: nextBananas,
    equippedHeadwear:
      kind === "headwear" ? (itemId as CompanionHeadwear) : current.equippedHeadwear,
    equippedProp: kind === "prop" ? (itemId as CompanionProp) : current.equippedProp,
    theme: kind === "theme" ? (itemId as CompanionTheme) : current.theme,
    unlockedHeadwear:
      kind === "headwear" && !alreadyUnlocked
        ? [...current.unlockedHeadwear, itemId as CompanionHeadwear]
        : current.unlockedHeadwear,
    unlockedProps:
      kind === "prop" && !alreadyUnlocked
        ? [...current.unlockedProps, itemId as CompanionProp]
        : current.unlockedProps,
    unlockedThemes:
      kind === "theme" && !alreadyUnlocked
        ? [...safeThemes, itemId as CompanionTheme]
        : safeThemes,
    mood: alreadyUnlocked ? current.mood : "happy",
  };

  cancelPendingCompanionSync();
  saveCompanionState(updated, { skipServerSync: true });
  notifyServerCompanionAction({ action: "unlock_cosmetic", kind, itemId });
  return { success: true, state: updated };
}

const localGrantedSetXpById = new Map<string, number>();

/**
 * Tracks the exact local XP awarded for specific set IDs so undoing a set
 * reverses only what was actually granted (never over-subtracting across LessonRunner/AI/Logger).
 */
export function recordGrantedXpForSets(setIds: string[], totalXpAwarded: number): void {
  const safeTotal = Math.max(0, Math.round(Number.isFinite(totalXpAwarded) ? totalXpAwarded : 0));
  if (setIds.length === 0 || safeTotal <= 0) return;
  const base = Math.floor(safeTotal / setIds.length);
  let remainder = safeTotal - base * setIds.length;
  for (const id of setIds) {
    if (!id) continue;
    const share = base + (remainder > 0 ? 1 : 0);
    if (remainder > 0) remainder -= 1;
    localGrantedSetXpById.set(id, share);
  }
}

export function consumeGrantedXpForSets(setIds: string[]): number {
  let total = 0;
  for (const id of setIds) {
    const awarded = localGrantedSetXpById.get(id);
    if (awarded !== undefined) {
      total += awarded;
      localGrantedSetXpById.delete(id);
    }
  }
  return total;
}

export function clearGrantedSetXpMap(): void {
  localGrantedSetXpById.clear();
}
