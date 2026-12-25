"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { hasAthleteCheckedInToday, resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import { buildAthleteDailyQuests, buildWeeklyBossChallenge } from "@/lib/athleteQuests";
import {
  COSMETIC_COSTS,
  MAX_STREAK_FREEZE_SHIELDS,
  STAGE_MASTERY_REQUIREMENTS,
  getQuestTierForLevel,
  getStreakFreezeCost,
  type MasteryMetrics,
} from "@/lib/companionCurve";
import { isXpEligibleSet } from "@/lib/programSections";
import { getCurrentWeekDates, getMadridTodayIsoDate } from "@/lib/coachSchedule";
import {
  addCompanionXp,
  buyStreakFreezeWithBananas,
  CompanionHeadwear,
  CompanionProp,
  CompanionTheme,
  EVOLUTION_STAGES,
  EvolutionStageNumber,
  feedBananaToCompanion,
  getEvolutionStage,
  getNextEvolutionStage,
  loadCompanionState,
  notifyServerCompanionReward,
  resolveDisplayStage,
  saveCompanionState,
  unlockCosmeticWithBananas,
} from "@/lib/companion";
import { soundController } from "@/lib/audio";
import { triggerOptimizedConfetti } from "@/lib/performance";
import { useLanguage } from "@/lib/i18n";
import { AthleteStatusBar } from "@/components/athlete/AthleteStatusBar";
import { BonoboAvatar } from "@/components/companion/BonoboAvatar";
import { BonoboAssistantSheet } from "@/components/companion/BonoboAssistantSheet";
import { FlyingSnackOverlay } from "@/components/companion/FlyingSnackOverlay";
import {
  AnimatedContent,
  CountUp,
  ShinyText,
  StarBorder,
} from "@/components/reactbits/ReactBitsPrimitives";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Droplets,
  Dumbbell,
  Shield,
  Sparkles,
} from "lucide-react";

interface DailyQuestsViewProps {
  onNavigateTab: (tab: "path" | "quests" | "coach" | "profile") => void;
}

type ClosetTab = "headwear" | "props" | "themes";

const BARNABY_QUOTES_EN = [
  "Dial in your warmup sets. Consistency beats intensity today.",
  "Hydration fuels your CNS. Grab a glass of water!",
  "Small sets today turn into new evolution stages tomorrow.",
  "Post-workout pump + logged sets = fastest road to Super Bonobo!",
];

const BARNABY_QUOTES_ES = [
  "Ajusta bien tus series de calentamiento. La constancia gana hoy.",
  "¡El agua impulsa tu sistema nervioso! Toma un buen vaso.",
  "Series constantes hoy = nuevas evoluciones mañana.",
  "Congestión post-entreno + series guardadas = ruta a Súper Bonobo.",
];

const STAGE_NAMES_ES: Record<EvolutionStageNumber, string> = {
  1: "Bebé Bonobo",
  2: "Simio de Hierro",
  3: "Súper Bonobo",
  4: "Bonobo Apex",
};

const MOOD_LABELS: Record<string, { en: string; es: string }> = {
  happy: { en: "Happy", es: "Feliz" },
  focused: { en: "Focused", es: "Enfocado" },
  caring: { en: "Caring", es: "Atento" },
  celebrating: { en: "Celebrating", es: "Celebrando" },
  pumped: { en: "Pumped", es: "Motivado" },
  content: { en: "Content", es: "Tranquilo" },
  sleepy: { en: "Rested", es: "Descansado" },
  hungry: { en: "Hungry", es: "Con hambre" },
};

const HEADWEAR_CATALOG: Array<{
  id: CompanionHeadwear;
  nameEn: string;
  nameEs: string;
  descEn: string;
  descEs: string;
  cost: number;
}> = [
  {
    id: "red_headband",
    nameEn: "Red Headband",
    nameEs: "Cinta Roja",
    descEn: "Classic gym focus",
    descEs: "Enfoque clásico de gym",
    cost: 0,
  },
  {
    id: "beanie",
    nameEn: "Beanie",
    nameEs: "Gorro Knit",
    descEn: "Cold-weather grind",
    descEs: "Entreno sin frío",
    cost: COSMETIC_COSTS.headwear.beanie,
  },
  {
    id: "scouter",
    nameEn: "Scouter",
    nameEs: "Radar Ki",
    descEn: "Power level tracker",
    descEs: "Detector de fuerza",
    cost: COSMETIC_COSTS.headwear.scouter,
  },
  {
    id: "gold_crown",
    nameEn: "Gold Crown",
    nameEs: "Corona Oro",
    descEn: "Apex streak royalty",
    descEs: "Realeza de racha",
    cost: COSMETIC_COSTS.headwear.gold_crown,
  },
];

const PROPS_CATALOG: Array<{
  id: CompanionProp;
  nameEn: string;
  nameEs: string;
  descEn: string;
  descEs: string;
  cost: number;
}> = [
  {
    id: "tiny_dumbbell",
    nameEn: "Tiny Dumbbell",
    nameEs: "Mancuerna Mini",
    descEn: "Iron Ape signature",
    descEs: "Clásico de Simio de Hierro",
    cost: 0,
  },
  {
    id: "banana",
    nameEn: "Banana",
    nameEs: "Plátano",
    descEn: "Pre-workout potassium",
    descEs: "Potasio pre-entreno",
    cost: COSMETIC_COSTS.prop.banana,
  },
  {
    id: "iced_coffee",
    nameEn: "Iced Coffee",
    nameEs: "Café Frío",
    descEn: "Morning PR fuel",
    descEs: "Energía de mañana",
    cost: COSMETIC_COSTS.prop.iced_coffee,
  },
  {
    id: "golden_banana",
    nameEn: "Golden Banana",
    nameEs: "Plátano Dorado",
    descEn: "Legendary snack",
    descEs: "Premio legendario",
    cost: COSMETIC_COSTS.prop.golden_banana,
  },
];

const THEMES_CATALOG: Array<{
  id: CompanionTheme;
  nameEn: string;
  nameEs: string;
  descEn: string;
  descEs: string;
  cost: number;
}> = [
  {
    id: "obsidian",
    nameEn: "Obsidian",
    nameEs: "Obsidiana",
    descEn: "Matte dark discipline",
    descEs: "Disciplina mate",
    cost: 0,
  },
  {
    id: "jungle",
    nameEn: "Jungle",
    nameEs: "Selva",
    descEn: "Canopy emerald glow",
    descEs: "Toque esmeralda",
    cost: 0,
  },
  {
    id: "cyber",
    nameEn: "Cyber",
    nameEs: "Ciber",
    descEn: "Neon grid pulse",
    descEs: "Pulso ámbar",
    cost: COSMETIC_COSTS.theme.cyber,
  },
  {
    id: "cafe",
    nameEn: "Cafe",
    nameEs: "Café",
    descEn: "Warm espresso tones",
    descEs: "Tonos cálidos",
    cost: COSMETIC_COSTS.theme.cafe,
  },
];

export function DailyQuestsView({ onNavigateTab }: DailyQuestsViewProps) {
  const { state, currentUser } = useAuth();
  const { locale, isEs, tx } = useLanguage();
  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, program, plannedSets, isRestDay } = resolveActiveSessionContext(state);

  const [companion, setCompanion] = useState(loadCompanionState);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [sfxMuted, setSfxMuted] = useState(() => soundController.getMuted());
  const [isEating, setIsEating] = useState(false);
  const [closetTab, setClosetTab] = useState<ClosetTab>("headwear");
  const [evolutionOpen, setEvolutionOpen] = useState(false);
  const [bonoboOpen, setBonoboOpen] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const todayIso = useMemo(() => getMadridTodayIsoDate(), []);

  useEffect(() => {
    const sync = () => setCompanion(loadCompanionState());
    sync();
    window.addEventListener("coachpro_bonobo_updated", sync);
    return () => window.removeEventListener("coachpro_bonobo_updated", sync);
  }, []);

  const hasCheckedInToday = hasAthleteCheckedInToday(
    state.checkIns,
    currentUser?.id,
    athlete?.id,
    todayIso
  );

  const mainSetsDone = session.sets.filter(isXpEligibleSet).length;

  const quests = useMemo(
    () =>
      buildAthleteDailyQuests({
        completedSets: mainSetsDone,
        plannedSets,
        sessionStatus: session.status,
        isRestDay,
        hasCheckedInToday,
        hasHydratedToday: companion.hasHydratedToday,
        level: companion.level,
        locale,
      }),
    [mainSetsDone, plannedSets, session.status, isRestDay, hasCheckedInToday, companion.hasHydratedToday, companion.level, locale]
  );

  const questTier = getQuestTierForLevel(companion.level);
  const weekKey = getCurrentWeekDates(new Date(), locale).mon.isoDate;
  const sessionsThisWeek = (companion.completedWorkoutDates || []).filter(
    (d) => d >= weekKey
  ).length;
  const weeklyBoss = buildWeeklyBossChallenge({
    weekKey,
    level: companion.level,
    sessionsThisWeek,
    scheduledDaysPerWeek: athlete?.scheduledWeekdays?.length || 3,
    weeklyPrCount: athlete?.recentPrCount || 0,
    locale,
  });

  const masteryMetrics: MasteryMetrics = {
    workoutsCompleted: athlete?.totalWorkoutsCompleted || 0,
    verifiedPrs: athlete?.recentPrCount || 0,
    scheduledStreakDays: athlete?.currentStreakDays || 0,
    checkInsCompleted: state.checkIns.filter(
      (c) => !athlete || c.athleteId === athlete.id || c.athleteId === currentUser?.id
    ).length,
  };

  const completedQuestsCount = quests.filter((q) => q.completed).length;

  const showToast = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 3800);
  };

  const handleCompleteHydration = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (companion.hasHydratedToday) return;
    soundController.playChime();
    const rect = e.currentTarget.getBoundingClientRect();
    window.dispatchEvent(
      new CustomEvent("coachpro_fly_snack", {
        detail: { startX: rect.x + rect.width / 2, startY: rect.y, emoji: "💧" },
      })
    );
    triggerOptimizedConfetti({ particleCount: 22, spread: 45, origin: { y: 0.75 } });

    const updated = {
      ...companion,
      hasHydratedToday: true,
      waterStreakDays: (companion.waterStreakDays || 0) + 1,
    };
    saveCompanionState(updated, { skipServerSync: true });
    addCompanionXp(15, "Hydration Complete");
    notifyServerCompanionReward(`hydration:${todayIso}`);
    setCompanion(loadCompanionState());
  };

  const handleFeedBarnaby = (e: React.MouseEvent<HTMLButtonElement>) => {
    if ((companion.bananaInventory || 0) <= 0 || isEating) {
      showToast(
        tx(
          "No bananas in stash yet! Finish a workout or check-in to earn bananas.",
          "¡Sin plátanos aún! Completa un entreno o chequeo para ganarlos."
        )
      );
      return;
    }
    setIsEating(true);
    soundController.playChime();
    const rect = e.currentTarget.getBoundingClientRect();
    window.dispatchEvent(
      new CustomEvent("coachpro_fly_snack", {
        detail: { startX: rect.x + rect.width / 2, startY: rect.y, emoji: "🍌" },
      })
    );
    const res = feedBananaToCompanion();
    if (res.success) {
      setCompanion(res.state);
      if (res.leveledUp) {
        soundController.playLevelUp();
        triggerOptimizedConfetti({ particleCount: 35, spread: 60, origin: { y: 0.6 } });
      }
    }
    window.setTimeout(() => setIsEating(false), 1200);
  };

  const handleToggleSfx = () => {
    const nextMuted = soundController.toggleMute();
    setSfxMuted(nextMuted);
    if (!nextMuted) soundController.playPop();
  };

  const handleBuyOrEquipItem = (kind: "headwear" | "prop" | "theme", id: string, cost: number) => {
    const res = unlockCosmeticWithBananas(kind, id, cost);
    if (!res.success) {
      showToast(
        tx(
          `Need ${cost} bananas to unlock! Complete workouts or daily check-ins to earn more.`,
          `Necesitas ${cost} plátanos para desbloquearlo.`
        )
      );
      return;
    }
    soundController.playPop();
    setCompanion(res.state);
  };

  const handleBuyFreeze = () => {
    const nextCost = getStreakFreezeCost(companion.streakFreezeCount || 0);
    if (nextCost === null) {
      showToast(
        tx(
          `Shield stash full (${MAX_STREAK_FREEZE_SHIELDS}/${MAX_STREAK_FREEZE_SHIELDS}).`,
          `Ya tienes el máximo de escudos (${MAX_STREAK_FREEZE_SHIELDS}/${MAX_STREAK_FREEZE_SHIELDS}).`
        )
      );
      return;
    }
    const res = buyStreakFreezeWithBananas(nextCost);
    if (!res.success) {
      showToast(
        tx(
          `You need ${nextCost} bananas to equip another Streak Freeze shield.`,
          `Necesitas ${nextCost} plátanos para equipar otro Escudo de Racha.`
        )
      );
    } else {
      soundController.playChime();
      setCompanion(res.state);
      showToast(
        tx(
          "Streak Freeze equipped! Covers 1 missed scheduled day.",
          "¡Escudo equipado! Protege 1 día programado automáticamente."
        )
      );
    }
  };

  const handleSelectStagePreview = (stageNum: EvolutionStageNumber) => {
    const maxUnlocked = getEvolutionStage(
      companion.level,
      masteryMetrics,
      companion.grandfatheredStage
    ).stage;
    if (stageNum > maxUnlocked) return;
    const updated = { ...companion, selectedForm: stageNum };
    saveCompanionState(updated);
    setCompanion(updated);
    soundController.playPop();
  };

  const handleToggleViewMode = () => {
    const current = loadCompanionState();
    const nextMode = current.mode === "gamified" ? "pro_minimalist" : "gamified";
    const updated = { ...current, mode: nextMode as "gamified" | "pro_minimalist" };
    saveCompanionState(updated);
    setCompanion(updated);
    onNavigateTab("path");
  };

  const currentStage = getEvolutionStage(
    companion.level,
    masteryMetrics,
    companion.grandfatheredStage
  );
  const nextStage = getNextEvolutionStage(
    companion.level,
    masteryMetrics,
    companion.grandfatheredStage
  );
  const displayedStage = resolveDisplayStage(companion, masteryMetrics);
  const nextFreezeCost = getStreakFreezeCost(companion.streakFreezeCount || 0);
  const stageObj = EVOLUTION_STAGES.find((s) => s.stage === displayedStage) || currentStage;
  const stageName = isEs ? STAGE_NAMES_ES[displayedStage] || stageObj.name : stageObj.name;
  const nextStageName = nextStage
    ? isEs
      ? STAGE_NAMES_ES[nextStage.stage] || nextStage.name
      : nextStage.name
    : null;
  const xpPct = Math.min(100, Math.round((companion.xp / Math.max(1, companion.xpToNextLevel)) * 100));

  const quotes = isEs ? BARNABY_QUOTES_ES : BARNABY_QUOTES_EN;
  const currentQuote = quotes[quoteIndex % quotes.length];
  const moodLabel = MOOD_LABELS[companion.mood]
    ? isEs
      ? MOOD_LABELS[companion.mood].es
      : MOOD_LABELS[companion.mood].en
    : companion.mood;

  const unlockedThemes = companion.unlockedThemes || ["obsidian", "jungle"];
  const bananas = companion.bananaInventory || 0;
  const freezeCount = companion.streakFreezeCount ?? 0;
  const blockShortTitle = program?.title
    ? program.title.split(" ").slice(0, 3).join(" ")
    : tx("Block A • Week 2", "Bloque A • Sem 2");
  const isWorkoutDone =
    !isRestDay &&
    (session.status === "completed" || (plannedSets > 0 && mainSetsDone >= plannedSets));

  const heroThemeBorder =
    companion.theme === "jungle"
      ? "border-l-4 border-l-[#00b954]"
      : companion.theme === "cyber"
        ? "border-l-4 border-l-warning"
        : companion.theme === "cafe"
          ? "border-l-4 border-l-amber-600"
          : "border-border";

  return (
    <div className="mx-auto max-w-[460px] space-y-4 pb-6">
      <FlyingSnackOverlay />

      <AthleteStatusBar
        blockTitle={blockShortTitle}
        streakDays={athlete?.currentStreakDays ?? 0}
        companion={companion}
        todayCompleted={isWorkoutDone}
        onOpenGuidebook={() => onNavigateTab("path")}
        onGoToQuests={() => {}}
        onGoToProfile={() => onNavigateTab("profile")}
        onToggleViewMode={handleToggleViewMode}
      />

      {statusNotice && (
        <div
          role="status"
          aria-live="polite"
          className="px-3.5 py-2.5 rounded-xl bg-warning/15 border border-warning/40 text-warning text-xs font-bold"
        >
          {statusNotice}
        </div>
      )}

      {/* 1. Daily Quests Card (Exact Stitch Layout) */}
      <AnimatedContent>
        <section
          aria-labelledby="daily-quests-heading"
          className="bg-card/80 border border-border rounded-2xl p-4 space-y-3"
        >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 id="daily-quests-heading" className="text-base sm:text-lg font-extrabold text-foreground tracking-tight">
              {tx("Daily Quests", "Misiones Diarias")}
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-secondary border border-border text-[10px] font-bold uppercase tracking-wider text-warning shrink-0">
              {questTier}
            </span>
          </div>
          <span className="text-xs font-mono font-semibold text-muted-foreground tabular-nums shrink-0">
            {completedQuestsCount}/{quests.length} {tx("Complete", "Listas")}
          </span>
        </div>

        <div className="space-y-2.5">
          {quests.map((q) => {
            const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
            const barWidth = q.completed ? 100 : q.id === "daily_workout" ? Math.max(12, pct) : pct;

            return (
              <div
                key={q.id}
                className={`rounded-xl p-3 border space-y-2 transition-colors ${
                  q.completed
                    ? "bg-secondary/60 border-[#4ae176]/35"
                    : "bg-secondary/40 border-border"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                        q.completed
                          ? "bg-[#4ae176] text-[#003915]"
                          : q.id === "daily_workout"
                            ? "bg-secondary border border-border text-warning"
                            : "bg-secondary border border-border text-muted-foreground"
                      }`}
                    >
                      {q.completed ? (
                        <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                      ) : q.id === "daily_workout" ? (
                        <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Droplets className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground leading-tight truncate">
                        {q.title}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {q.subtitle}
                      </p>
                    </div>
                  </div>

                  {q.id === "hydrate_micro" && !q.completed ? (
                    <button
                      type="button"
                      onClick={handleCompleteHydration}
                      className="px-3.5 py-2 min-h-[44px] rounded-xl bg-primary text-primary-foreground font-extrabold text-xs border-b-2 border-neutral-400 active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer shrink-0"
                    >
                      {tx("1-Tap Log", "1 Toque")}
                    </button>
                  ) : !q.completed && q.actionTab !== "quests" ? (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(q.actionTab)}
                      className="min-h-[44px] px-3 py-2 rounded-lg bg-secondary border border-border text-warning font-mono text-[11px] font-bold flex items-center gap-0.5 shrink-0 cursor-pointer hover:bg-secondary/80"
                    >
                      <span>
                        0/1 • +{q.xpReward} XP{q.bananaReward > 0 ? ` + ${q.bananaReward} 🍌` : ""}
                      </span>
                      <ChevronRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  ) : (
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-mono font-bold tabular-nums shrink-0 ${
                        q.completed
                          ? "bg-[#4ae176]/15 text-emerald-700 dark:text-[#4ae176]"
                          : "bg-secondary text-warning"
                      }`}
                    >
                      {q.completed ? `1/1 • +${q.xpReward} XP` : `${q.progress}/${q.target} • +${q.xpReward} XP`}
                    </span>
                  )}
                </div>

                <div className="w-full h-2 rounded-full bg-background overflow-hidden border border-border/50">
                  <div
                    className={`h-full w-full rounded-full rb-scale-bar-x ${
                      q.completed ? "bg-[#4ae176]" : "bg-warning"
                    }`}
                    style={{ transform: `scaleX(${Math.max(0, barWidth / 100)})` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Rotating Weekly Boss Challenge */}
        <div
          className={`rounded-xl p-3 border space-y-1.5 ${
            weeklyBoss.completed
              ? "bg-[#4ae176]/10 border-[#4ae176]/40"
              : "bg-warning/10 border-warning/35"
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-foreground truncate">
                {weeklyBoss.title}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {weeklyBoss.subtitle}
              </p>
            </div>
            <span className="text-[10px] font-mono font-bold text-warning shrink-0 tabular-nums">
              {weeklyBoss.progress}/{weeklyBoss.target} • {weeklyBoss.rewardLabel}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-background overflow-hidden border border-border/50">
            <div
              className={`h-full w-full rounded-full rb-scale-bar-x ${
                weeklyBoss.completed ? "bg-[#4ae176]" : "bg-warning"
              }`}
              style={{
                transform: `scaleX(${Math.max(0, Math.min(1, weeklyBoss.progress / Math.max(1, weeklyBoss.target)))})`,
              }}
            />
          </div>
        </div>
        </section>
      </AnimatedContent>

      {/* 2. Hero Companion Card featuring Barnaby the Bonobo */}
      <AnimatedContent delayMs={60}>
        <StarBorder>
          <section
            aria-labelledby="barnaby-heading"
            className={`bg-card/80 rounded-[15px] p-4 space-y-4 ${heroThemeBorder}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 id="barnaby-heading" className="text-base sm:text-lg font-extrabold text-foreground leading-tight">
                  {companion.name} {tx("the Bonobo", "el Bonobo")}
                </h2>
                <p className="text-[11px] font-bold text-warning">
                  {tx("Level", "Nivel")} <CountUp to={companion.level} /> •{" "}
                  <ShinyText>{stageName}</ShinyText> — {tx("Stage", "Etapa")} {displayedStage}{" "}
                  {tx("of", "de")} 4
                </p>
              </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary border border-border">
            <span className="w-2 h-2 rounded-full bg-[#4ae176]" />
            <span className="text-[11px] font-semibold text-foreground">{moodLabel}</span>
          </div>
        </div>

        {/* Circular Pulse Avatar + Quote Bubble + Sound Toggle */}
        <div className="bg-secondary/40 rounded-xl p-3.5 border border-border flex items-center gap-3.5">
          <div className="relative shrink-0">
            <div className="w-24 h-24 rounded-full p-1 bg-secondary border-2 border-warning flex items-center justify-center overflow-hidden">
              <BonoboAvatar
                size={84}
                stage={displayedStage}
                level={companion.level}
                mood={companion.mood}
                headwear={companion.equippedHeadwear}
                prop={companion.equippedProp}
                isEating={isEating}
                onClick={() => setQuoteIndex((i) => i + 1)}
              />
            </div>
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-warning text-[#2a1700] text-[10px] font-extrabold font-mono tabular-nums whitespace-nowrap shadow-xs">
              LVL {companion.level}
            </span>
          </div>

          <div className="flex-1 space-y-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setQuoteIndex((i) => i + 1);
                soundController.playPop();
              }}
              className="w-full text-left bg-secondary hover:bg-secondary/80 rounded-xl p-2.5 border border-border transition-colors cursor-pointer"
            >
              <p className="text-xs sm:text-sm text-foreground leading-snug">
                &ldquo;{currentQuote}&rdquo;
              </p>
              <span className="block mt-1 text-[10px] font-semibold text-muted-foreground">
                {tx("Tap for next quote", "Toca para otro consejo")}
              </span>
            </button>

            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {tx("Sound Effects", "Efectos de Sonido")}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={!sfxMuted}
                aria-label={tx("Toggle sound effects", "Activar o silenciar sonido")}
                onClick={handleToggleSfx}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                  !sfxMuted
                    ? "bg-[#4ae176] justify-end"
                    : "bg-secondary border border-border justify-start"
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-[#003915] shadow-xs" />
              </button>
            </div>
          </div>
        </div>

        {/* Evolution Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold">
            <span className="text-muted-foreground">
              {nextStage
                ? `${tx("Next", "Siguiente")}: ${tx("Stage", "Etapa")} ${nextStage.stage} • ${nextStageName}`
                : tx(
                    `Max Evolution • Level ${companion.level}`,
                    `Evolución Máxima • Nivel ${companion.level}`
                  )}
            </span>
            <span className="font-mono text-foreground tabular-nums">
              <CountUp to={companion.xp} /> / {companion.xpToNextLevel}{" "}
              {tx(`XP to Lv.${companion.level + 1}`, `XP a Nv.${companion.level + 1}`)}
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-background overflow-hidden border border-border">
            <div
              className="h-full w-full bg-warning rounded-full rb-scale-bar-x"
              style={{ transform: `scaleX(${Math.max(0.02, xpPct / 100)})` }}
            />
          </div>
        </div>

        {/* Dual Tactile 3D CTAs */}
        <div className="grid grid-cols-1 gap-2.5">
          <button
            type="button"
            onClick={() => setBonoboOpen(true)}
            className="w-full min-h-[48px] rounded-xl bg-primary text-primary-foreground font-extrabold text-sm flex items-center justify-center gap-2 border-b-4 border-neutral-400 active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer"
          >
            <Sparkles className="w-4 h-4" aria-hidden="true" />
            <span>{tx("Ask Bonobo AI", "Hablar con Bonobo IA")}</span>
          </button>

          <button
            type="button"
            onClick={handleFeedBarnaby}
            className={`w-full min-h-[48px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 border border-b-4 active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer ${
              bananas > 0
                ? "bg-secondary text-warning border-border border-b-background hover:bg-secondary/80"
                : "bg-secondary/50 text-muted-foreground border-border border-b-background"
            }`}
          >
            <span>
              {bananas > 0
                ? tx(
                    `🍌 Give Banana Treat (Feed ${companion.name})`,
                    `🍌 Dar Plátano a ${companion.name} (${bananas})`
                  )
                : tx("Need More Bananas 🍌 (Log Workout)", "Sin Plátanos 🍌 (Completa Entreno)")}
            </span>
          </button>
        </div>
      </section>

      {/* 3. Inline Banana & Gear Closet + Streak Freeze + Evolution Track */}
      <section
        aria-labelledby="closet-heading"
        className="bg-card/80 border border-border rounded-2xl p-4 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 id="closet-heading" className="text-base sm:text-lg font-extrabold text-foreground">
            {tx("Banana & Gear Closet", "Armario de Plátanos")}
          </h2>
          <span className="text-xs font-mono font-bold text-warning tabular-nums">
            {bananas} 🍌 {tx("Available", "Disp.")}
          </span>
        </div>

        {/* Closet Category Tabs */}
        <div className="grid grid-cols-3 gap-1.5 bg-secondary/50 p-1 rounded-xl border border-border" role="tablist">
          {(
            [
              { id: "headwear", en: "Headwear", es: "Gorros" },
              { id: "props", en: "Props", es: "Objetos" },
              { id: "themes", en: "Card Themes", es: "Temas" },
            ] as const
          ).map((t) => {
            const active = closetTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setClosetTab(t.id)}
                className={`py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {tx(t.en, t.es)}
              </button>
            );
          })}
        </div>

        {/* 2-Column Interactive Closet Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          {closetTab === "headwear" &&
            HEADWEAR_CATALOG.map((item) => {
              const unlocked = companion.unlockedHeadwear.includes(item.id);
              const equipped = companion.equippedHeadwear === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleBuyOrEquipItem("headwear", item.id, item.cost)}
                  className={`text-left rounded-xl p-3 border flex flex-col justify-between gap-2 transition-colors cursor-pointer min-h-[76px] ${
                    equipped
                      ? "bg-secondary/70 border-[#4ae176]/60"
                      : unlocked
                        ? "bg-secondary/40 border-border hover:bg-secondary/70"
                        : "bg-secondary/20 border-border/70 hover:border-warning/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="text-xs sm:text-sm font-bold text-foreground leading-tight">
                      {tx(item.nameEn, item.nameEs)}
                    </span>
                    {equipped ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#4ae176]/20 text-[#4ae176] text-[10px] font-bold shrink-0">
                        {tx("Equipped", "Puesto")}
                      </span>
                    ) : unlocked ? (
                      <span className="text-[10px] font-semibold text-muted-foreground shrink-0">
                        {tx("Equip", "Usar")}
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono font-bold text-warning tabular-nums shrink-0">
                        {item.cost} 🍌
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground leading-tight">
                    {tx(item.descEn, item.descEs)}
                  </span>
                </button>
              );
            })}

          {closetTab === "props" &&
            PROPS_CATALOG.map((item) => {
              const unlocked = companion.unlockedProps.includes(item.id);
              const equipped = companion.equippedProp === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleBuyOrEquipItem("prop", item.id, item.cost)}
                  className={`text-left rounded-xl p-3 border flex flex-col justify-between gap-2 transition-colors cursor-pointer min-h-[76px] ${
                    equipped
                      ? "bg-secondary/70 border-[#4ae176]/60"
                      : unlocked
                        ? "bg-secondary/40 border-border hover:bg-secondary/70"
                        : "bg-secondary/20 border-border/70 hover:border-warning/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="text-xs sm:text-sm font-bold text-foreground leading-tight">
                      {tx(item.nameEn, item.nameEs)}
                    </span>
                    {equipped ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#4ae176]/20 text-[#4ae176] text-[10px] font-bold shrink-0">
                        {tx("Equipped", "Puesto")}
                      </span>
                    ) : unlocked ? (
                      <span className="text-[10px] font-semibold text-muted-foreground shrink-0">
                        {tx("Equip", "Usar")}
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono font-bold text-warning tabular-nums shrink-0">
                        {item.cost} 🍌
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground leading-tight">
                    {tx(item.descEn, item.descEs)}
                  </span>
                </button>
              );
            })}

          {closetTab === "themes" &&
            THEMES_CATALOG.map((item) => {
              const unlocked = unlockedThemes.includes(item.id);
              const equipped = companion.theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleBuyOrEquipItem("theme", item.id, item.cost)}
                  className={`text-left rounded-xl p-3 border flex flex-col justify-between gap-2 transition-colors cursor-pointer min-h-[76px] ${
                    equipped
                      ? "bg-secondary/70 border-[#4ae176]/60"
                      : unlocked
                        ? "bg-secondary/40 border-border hover:bg-secondary/70"
                        : "bg-secondary/20 border-border/70 hover:border-warning/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="text-xs sm:text-sm font-bold text-foreground leading-tight">
                      {tx(item.nameEn, item.nameEs)}
                    </span>
                    {equipped ? (
                      <span className="px-1.5 py-0.5 rounded bg-[#4ae176]/20 text-[#4ae176] text-[10px] font-bold shrink-0">
                        {tx("Equipped", "Puesto")}
                      </span>
                    ) : unlocked ? (
                      <span className="text-[10px] font-semibold text-muted-foreground shrink-0">
                        {tx("Equip", "Usar")}
                      </span>
                    ) : (
                      <span className="text-[11px] font-mono font-bold text-warning tabular-nums shrink-0">
                        {item.cost} 🍌
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground leading-tight">
                    {tx(item.descEn, item.descEs)}
                  </span>
                </button>
              );
            })}
        </div>

        {/* Inline Streak Freeze Shield Row */}
        <div className="bg-secondary/50 rounded-xl p-3 border border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-secondary border border-border flex items-center justify-center text-warning shrink-0">
              <Shield className="w-4 h-4 text-sky-400 fill-sky-400/20" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-foreground truncate">
                {tx("Streak Freeze Shield", "Escudo Protector de Racha")} ({freezeCount}/{MAX_STREAK_FREEZE_SHIELDS})
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                {tx("Protects 1 missed scheduled day", "Protege 1 día programado")}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={nextFreezeCost === null}
            onClick={handleBuyFreeze}
            className="px-3 py-2 min-h-[44px] rounded-xl bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 text-warning font-mono font-bold text-xs tabular-nums shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {nextFreezeCost === null
              ? tx("MAX", "MÁX")
              : tx(`Cost: ${nextFreezeCost} 🍌`, `Coste: ${nextFreezeCost} 🍌`)}
          </button>
        </div>

        {/* Expandable 4-Stage Evolution Track Accordion */}
        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setEvolutionOpen((o) => !o)}
            aria-expanded={evolutionOpen}
            className="w-full min-h-[44px] rounded-xl bg-secondary/50 hover:bg-secondary text-foreground font-bold text-xs sm:text-sm flex items-center justify-between px-3.5 border border-border cursor-pointer transition-colors"
          >
            <span>{tx("View 4-Stage Evolution Track", "Ver Evoluciones (4 Etapas)")}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${
                evolutionOpen ? "rotate-180" : ""
              }`}
              aria-hidden="true"
            />
          </button>

          {evolutionOpen && (
            <div className="mt-3 space-y-2 pl-2.5 border-l-2 border-border ml-3">
              {EVOLUTION_STAGES.map((st) => {
                const maxUnlockedStage = currentStage.stage;
                const isUnlocked = st.stage <= maxUnlockedStage;
                const isCurrent = st.stage === displayedStage;
                const stName = isEs ? STAGE_NAMES_ES[st.stage] || st.name : st.name;

                const req = STAGE_MASTERY_REQUIREMENTS.find((r) => r.stage === st.stage);
                const reqParts: string[] = [];
                if (req && req.minLevel > 1) reqParts.push(`${tx("Lv.", "Nv.")} ${req.minLevel}`);
                if (req && req.minWorkouts > 0) reqParts.push(`${masteryMetrics.workoutsCompleted}/${req.minWorkouts} ${tx("wo", "ent.")}`);
                if (req && req.minPrs > 0) reqParts.push(`${masteryMetrics.verifiedPrs}/${req.minPrs} PR`);
                if (req && req.minStreakDays > 0) reqParts.push(`${masteryMetrics.scheduledStreakDays}/${req.minStreakDays}d`);
                if (req && req.minCheckIns > 0) reqParts.push(`${masteryMetrics.checkInsCompleted}/${req.minCheckIns} ${tx("chk", "chq")}`);

                return (
                  <button
                    key={st.stage}
                    type="button"
                    disabled={!isUnlocked}
                    onClick={() => handleSelectStagePreview(st.stage)}
                    className={`w-full flex flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      isCurrent
                        ? "bg-secondary border border-warning/60 cursor-pointer"
                        : isUnlocked
                          ? "bg-secondary/50 border border-[#4ae176]/30 hover:bg-secondary cursor-pointer"
                          : "bg-secondary/20 border border-border/50 opacity-75 cursor-not-allowed"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-bold ${
                          isCurrent
                            ? "text-warning"
                            : isUnlocked
                              ? "text-[#4ae176]"
                              : "text-muted-foreground"
                        }`}
                      >
                        {tx("Stage", "Etapa")} {st.stage} • {stName}
                      </span>
                      <span
                        className={`text-[11px] font-mono font-semibold ${
                          isCurrent
                            ? "text-warning"
                            : isUnlocked
                              ? "text-[#4ae176]"
                              : "text-muted-foreground"
                        }`}
                      >
                        {isCurrent
                          ? tx("Active Form", "Activa")
                          : isUnlocked
                            ? tx("Unlocked", "Listo")
                            : `${tx("Lv.", "Nv.")} ${st.minLevel}`}
                      </span>
                    </div>
                    {!isUnlocked && reqParts.length > 0 && (
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {reqParts.join(" • ")}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
          </section>
        </StarBorder>
      </AnimatedContent>

      <Dialog open={bonoboOpen} onOpenChange={setBonoboOpen}>
        <DialogContent showCloseButton={false} className="p-0 border-0 bg-transparent sm:max-w-xl ring-0">
          <BonoboAssistantSheet onClose={() => setBonoboOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
