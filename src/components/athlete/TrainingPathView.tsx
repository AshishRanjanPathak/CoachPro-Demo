"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/domains/auth/AuthContext";
import { hasAthleteCheckedInToday, resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import {
  addCompanionXp,
  claimBonusPathChest,
  loadCompanionState,
  notifyServerCompanionReward,
  recordProtectedRecoveryDate,
  resolveDisplayStage,
  saveCompanionState,
} from "@/lib/companion";
import {
  CoachNudgeRecord,
  dismissCoachNudgeForAthlete,
  getCurrentWeekDates,
  getMadridTodayIsoDate,
  getMadridWeekdayKey,
  getWeekdayLabel,
  loadCoachNudges,
} from "@/lib/coachSchedule";
import { buildTrainingPathNodes } from "@/lib/athleteQuests";
import { formatPrescriptionTarget, resolveExerciseMeta } from "@/lib/exercises";
import {
  PROGRAM_SECTIONS,
  PROGRAM_SECTION_META,
  doesSetMatchPrescription,
  getPrescriptionSection,
  getProgramFocusMeta,
  groupPrescriptionsBySection,
  isXpEligibleSet,
} from "@/lib/programSections";
import { soundController } from "@/lib/audio";
import { triggerOptimizedConfetti } from "@/lib/performance";
import { useLanguage } from "@/lib/i18n";
import { AthleteStatusBar } from "@/components/athlete/AthleteStatusBar";
import { AthleteHomeDashboard } from "@/components/athlete/AthleteHomeDashboard";
import { SundayRpeGateCard } from "@/components/athlete/SundayRpeGateCard";

const WorkoutLessonRunner = dynamic(
  () => import("@/components/athlete/WorkoutLessonRunner").then((m) => m.WorkoutLessonRunner),
  { ssr: false }
);
const WorkoutLoggerModal = dynamic(
  () => import("@/components/athlete/WorkoutLoggerModal").then((m) => m.WorkoutLoggerModal),
  { ssr: false }
);
const RecoveryInjuryCard = dynamic(
  () => import("@/components/athlete/RecoveryInjuryCard").then((m) => m.RecoveryInjuryCard),
  {
    loading: () => <div className="h-64 rounded-xl bg-secondary/40 animate-pulse" aria-busy="true" />,
  }
);
const ExerciseDetailModal = dynamic(
  () => import("@/components/exercise/ExerciseDetailModal").then((m) => m.ExerciseDetailModal),
  { ssr: false }
);
import { BonoboAvatar } from "@/components/companion/BonoboAvatar";
import { FlyingSnackOverlay } from "@/components/companion/FlyingSnackOverlay";
import { Button } from "@/components/ui/button";
import { NumericField } from "@/components/shared/NumericField";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Droplets,
  Dumbbell,
  Footprints,
  Gift,
  HeartPulse,
  Play,
  Scale,
  Star,
  Trophy,
  X,
  Zap,
} from "lucide-react";

interface TrainingPathViewProps {
  onNavigateTab: (tab: "path" | "quests" | "coach" | "profile") => void;
}

export function TrainingPathView({ onNavigateTab }: TrainingPathViewProps) {
  const {
    state,
    currentUser,
    addCheckIn,
    completeWorkoutAsPrescribed,
    updateAthleteProfile,
  } = useAuth();
  const { locale, isEs, tx } = useLanguage();

  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, program, currentDay, prescriptions, plannedSets, isRestDay } = resolveActiveSessionContext(state);

  const [companion, setCompanion] = useState(loadCompanionState);
  const [coachNudge, setCoachNudge] = useState<CoachNudgeRecord | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [lessonOpen, setLessonOpen] = useState(false);
  const [lessonVictoryMode, setLessonVictoryMode] = useState(false);
  const [loggerOpen, setLoggerOpen] = useState(false);
  const [loggerExerciseId, setLoggerExerciseId] = useState<string | undefined>(undefined);
  const [guidebookOpen, setGuidebookOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [measureOpen, setMeasureOpen] = useState(false);
  const [detailExercise, setDetailExercise] = useState<{ id: string; name: string } | null>(null);
  const [restDayConfirmed, setRestDayConfirmed] = useState(false);
  const [isCompletingPlanned, setIsCompletingPlanned] = useState(false);

  const [tempWeight, setTempWeight] = useState<number>(athlete?.weightKg ?? 75);
  const [tempHeight, setTempHeight] = useState<number>(athlete?.heightCm ?? 178);
  const [measureSaved, setMeasureSaved] = useState(false);

  const sessionCardRef = useRef<HTMLElement | null>(null);

  const todayIso = useMemo(() => getMadridTodayIsoDate(), []);
  const todayWeekday = useMemo(() => getMadridWeekdayKey(), []);
  const weekDates = useMemo(() => getCurrentWeekDates(new Date(), locale), [locale]);

  useEffect(() => {
    const syncCompanion = () => setCompanion(loadCompanionState());
    const syncNudge = () => {
      const today = getMadridTodayIsoDate();
      const athId = athlete?.id || currentUser?.id || "usr-athlete-1";
      const match = loadCoachNudges().find(
        (n) => (n.athleteId === athId || n.athleteId === "usr-athlete-1") && n.date === today && !n.dismissed
      );
      setCoachNudge(match || null);
    };

    syncCompanion();
    syncNudge();
    window.addEventListener("coachpro_bonobo_updated", syncCompanion);
    window.addEventListener("coachpro_nudge_updated", syncNudge);
    return () => {
      window.removeEventListener("coachpro_bonobo_updated", syncCompanion);
      window.removeEventListener("coachpro_nudge_updated", syncNudge);
    };
  }, [athlete?.id, currentUser?.id]);

  const completedSets = session.sets.filter(isXpEligibleSet).length;
  const hasCheckedInToday = hasAthleteCheckedInToday(
    state.checkIns,
    currentUser?.id,
    athlete?.id,
    todayIso
  );
  const isCompleted = isRestDay
    ? restDayConfirmed || hasCheckedInToday || completedSets > 0
    : session.status === "completed" || (plannedSets > 0 && completedSets >= plannedSets);

  const pathNodes = useMemo(
    () =>
      buildTrainingPathNodes({
        athlete,
        program,
        session,
        plannedSets,
        isRestDay,
        hasCheckedInToday,
        companion,
        weekDates,
        todayWeekday,
        locale,
      }),
    [athlete, program, session, plannedSets, isRestDay, hasCheckedInToday, companion, weekDates, todayWeekday, locale]
  );

  const flashBanner = (msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  const handleToggleViewMode = () => {
    const current = loadCompanionState();
    const nextMode = current.mode === "gamified" ? "pro_minimalist" : "gamified";
    const updated = { ...current, mode: nextMode as "gamified" | "pro_minimalist" };
    saveCompanionState(updated);
    setCompanion(updated);
    soundController.playPop();
  };

  const handleDoneAsPlanned = () => {
    if (isCompletingPlanned) return;
    setIsCompletingPlanned(true);
    try {
      completeWorkoutAsPrescribed();
      setCompanion(loadCompanionState());
      setCoachNudge(null);
      soundController.playLevelUp();
      triggerOptimizedConfetti({ particleCount: 45, spread: 70, origin: { y: 0.65 } });
      setLessonVictoryMode(true);
      setLessonOpen(true);
    } finally {
      window.setTimeout(() => setIsCompletingPlanned(false), 600);
    }
  };

  const handleClaimChest = (e: React.MouseEvent<HTMLButtonElement>) => {
    const weekKey = weekDates.mon.isoDate;
    if (companion.claimedBonusChestWeek === weekKey) {
      flashBanner(tx("Bonus chest already claimed for this week!", "¡Cofre semanal ya reclamado!"));
      return;
    }
    const res = claimBonusPathChest(weekKey, 25, 2);
    if (!res.claimed) {
      setCompanion(res.state);
      flashBanner(tx("Bonus chest already claimed for this week!", "¡Cofre semanal ya reclamado!"));
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    window.dispatchEvent(
      new CustomEvent("coachpro_fly_snack", {
        detail: { startX: rect.x + rect.width / 2, startY: rect.y, emoji: "🍌" },
      })
    );
    soundController.playLevelUp();
    triggerOptimizedConfetti({ particleCount: 35, spread: 60, origin: { y: 0.65 } });
    setCompanion(res.state);
    flashBanner(tx("Bonus Chest opened! +25 XP and +2 Bananas collected.", "¡Cofre abierto! +25 XP y +2 Plátanos."));
  };

  const handleHydrate = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (companion.hasHydratedToday) return;
    soundController.playChime();
    const rect = e.currentTarget.getBoundingClientRect();
    window.dispatchEvent(
      new CustomEvent("coachpro_fly_snack", {
        detail: { startX: rect.x + rect.width / 2, startY: rect.y, emoji: "💧" },
      })
    );
    triggerOptimizedConfetti({ particleCount: 20, spread: 45, origin: { y: 0.8 } });
    const updated = {
      ...companion,
      hasHydratedToday: true,
      waterStreakDays: (companion.waterStreakDays || 0) + 1,
    };
    saveCompanionState(updated, { skipServerSync: true });
    setCompanion(updated);
    addCompanionXp(15, "Hydration Complete");
    notifyServerCompanionReward(`hydration:${todayIso}`);
    setCompanion(loadCompanionState());
  };

  const handleRestDay = () => {
    if (restDayConfirmed) return;
    soundController.playChime();
    setRestDayConfirmed(true);
    recordProtectedRecoveryDate(todayIso);
    addCheckIn({
      readinessScore: 9,
      sorenessScore: 2,
      sleepHours: 8,
      fatigueLevel: "low",
      hasInjury: false,
      notes: "Active rest day logged from Training Path",
    });
    const updated = { ...loadCompanionState(), mood: "sleepy" as const };
    saveCompanionState(updated);
    setCompanion(updated);
    flashBanner(tx("Active Rest Day saved & streak protected! (+25 XP)", "¡Día de descanso guardado y racha protegida!"));
  };

  const handleSaveMeasurements = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!athlete) return;
    const ok = await updateAthleteProfile(athlete.id, {
      weightKg: tempWeight,
      heightCm: tempHeight,
      age: athlete.age,
    });
    if (!ok) return;
    setMeasureSaved(true);
    window.setTimeout(() => {
      setMeasureSaved(false);
      setMeasureOpen(false);
    }, 650);
  };

  const blockShortTitle = program?.title
    ? program.title.split(" ").slice(0, 3).join(" ")
    : tx("Block A • Week 2", "Bloque A • Sem 2");

  // Clean fallback when athlete explicitly toggles Pro View
  if (companion.mode === "pro_minimalist") {
    return (
      <div className="space-y-4 max-w-4xl mx-auto">
        <AthleteStatusBar
          blockTitle={blockShortTitle}
          streakDays={athlete?.currentStreakDays ?? 0}
          companion={companion}
          todayCompleted={isCompleted}
          onOpenGuidebook={() => setGuidebookOpen(true)}
          onGoToQuests={() => onNavigateTab("quests")}
          onGoToProfile={() => onNavigateTab("profile")}
          onToggleViewMode={handleToggleViewMode}
        />
        <SundayRpeGateCard />
        <AthleteHomeDashboard
          onGoToTraining={() => {
            setLessonVictoryMode(false);
            setLessonOpen(true);
          }}
          onOpenMessages={() => onNavigateTab("coach")}
        />
      </div>
    );
  }

  const displayedStage = resolveDisplayStage(companion);
  const weekRangeText = `${weekDates.mon.shortDateLabel} – ${weekDates.sun.shortDateLabel}`;
  const estMinutes = Math.max(25, Math.min(75, (plannedSets || 12) * 3));

  return (
    <div className="mx-auto max-w-[460px] space-y-4 pb-6">
      <FlyingSnackOverlay />

      {/* Duolingo-Style Slim Status Strip */}
      <AthleteStatusBar
        blockTitle={blockShortTitle}
        streakDays={athlete?.currentStreakDays ?? 0}
        companion={companion}
        todayCompleted={isCompleted}
        onOpenGuidebook={() => setGuidebookOpen(true)}
        onGoToQuests={() => onNavigateTab("quests")}
        onGoToProfile={() => onNavigateTab("profile")}
        onToggleViewMode={handleToggleViewMode}
      />

      <SundayRpeGateCard />

      {statusBanner && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-3 rounded-xl bg-[#00b954]/15 border border-[#00b954]/40 text-emerald-500 dark:text-[#4ae176] text-xs font-bold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusBanner}</span>
        </div>
      )}

      {/* Coach Emilio Pazos Friendly Nudge Card */}
      {!isCompleted && coachNudge && (
        <section className="relative bg-card rounded-2xl border border-border border-l-4 border-l-warning p-4 shadow-xs">
          <button
            type="button"
            aria-label={tx("Dismiss nudge", "Ocultar aviso")}
            onClick={() => dismissCoachNudgeForAthlete(coachNudge.athleteId)}
            className="absolute top-1.5 right-1.5 w-11 h-11 min-h-[44px] min-w-[44px] rounded-full flex items-center justify-center text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-start gap-3 pr-8">
            <div className="shrink-0">
              <BonoboAvatar
                size={46}
                stage={displayedStage}
                mood="caring"
                headwear={companion.equippedHeadwear}
                prop={companion.equippedProp}
              />
            </div>
            <div className="space-y-2.5 flex-1 min-w-0">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wide text-warning">
                  {tx(`${coachNudge.coachName} via Barnaby`, `${coachNudge.coachName} con Barnaby`)}
                </p>
                <p className="text-xs sm:text-sm text-foreground mt-0.5 leading-snug">
                  &ldquo;{isEs ? coachNudge.messageEs : coachNudge.messageEn}&rdquo;
                </p>
              </div>
              <button
                type="button"
                disabled={isCompletingPlanned}
                onClick={handleDoneAsPlanned}
                className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{tx("Done as Planned", "Hecho Según Plan")}</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Unit Header Banner (Non-sticky so top status bar never gets covered while scrolling) */}
      <section className="bg-card/95 border border-border rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-xs">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold text-muted-foreground">
            {tx("Week", "Sem.")} {weekRangeText}
          </p>
          <h1 className="text-sm sm:text-base font-extrabold text-foreground leading-snug">
            {program?.title || tx("Verin FC & RcTraining — Fuerza", "Verin FC & RcTraining — Fuerza")}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => setGuidebookOpen(true)}
          className="shrink-0 min-h-[44px] px-3.5 py-2 rounded-xl bg-secondary border border-border text-foreground hover:bg-secondary/80 active:translate-y-0.5 transition-all flex items-center gap-1.5 cursor-pointer"
        >
          <BookOpen className="w-4 h-4" aria-hidden="true" />
          <span className="text-xs font-semibold">{tx("Guidebook", "Guía")}</span>
        </button>
      </section>

      {/* Centered Vertical Duolingo Training Path (Aligned cleanly along spine) */}
      <section
        aria-label={tx("Training Path", "Ruta de Entrenamiento")}
        className="relative py-4 px-1 flex flex-col items-center space-y-7"
      >
        <div
          aria-hidden="true"
          className="absolute top-12 bottom-12 left-1/2 -translate-x-1/2 w-0.5 bg-border/60 rounded-full pointer-events-none"
        />

        {pathNodes.map((node) => {
          if (node.kind === "completed") {
            return (
              <div key={node.id} className="relative z-10 flex flex-col items-center gap-2">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      flashBanner(
                        node.completed
                          ? tx(
                              `${node.title}: Completed (${node.subtitle})`,
                              `${node.title}: Completado (${node.subtitle})`
                            )
                          : tx(
                              `${node.title}: No sets logged yet (${node.subtitle})`,
                              `${node.title}: Sin series registradas (${node.subtitle})`
                            )
                      )
                    }
                    aria-label={`${node.title} ${node.eyebrow}`}
                    className={`w-[62px] h-[62px] rounded-full border-b-4 active:translate-y-1 active:border-b-0 transition-all flex items-center justify-center cursor-pointer shadow-sm ${
                      node.completed
                        ? "bg-[#00b954] text-[#002109] border-[#005321]"
                        : "bg-secondary text-muted-foreground border-border"
                    }`}
                  >
                    {node.completed ? (
                      <Check className="w-7 h-7 stroke-[3]" aria-hidden="true" />
                    ) : (
                      <Calendar className="w-6 h-6" aria-hidden="true" />
                    )}
                  </button>
                  {node.completed && (
                    <div className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-warning text-[#2a1700] border-2 border-background flex items-center justify-center">
                      <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="bg-card border border-border rounded-xl px-3 py-1.5 text-center shadow-2xs">
                  <p
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      node.completed
                        ? "text-emerald-700 dark:text-[#4ae176]"
                        : "text-muted-foreground"
                    }`}
                  >
                    {node.eyebrow}
                  </p>
                  <p className="text-xs font-bold text-foreground">{node.title}</p>
                </div>
              </div>
            );
          }

          if (node.kind === "active") {
            return (
              <div key={node.id} className="relative z-10 w-full flex flex-col items-center my-1">
                {/* START Callout pointing dead center onto the Dumbbell circle */}
                <div className="mb-3 px-3.5 py-1 rounded-xl bg-warning text-[#2a1700] font-extrabold text-xs tracking-wider uppercase shadow-sm relative">
                  {isCompleted ? tx("DONE ✓", "LISTO ✓") : tx("START", "EMPEZAR")}
                  <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-warning rotate-45" />
                </div>

                {/* Centered Active Node with Circular 3D Barnaby floating beside without offsetting center */}
                <div className="relative flex items-center justify-center w-full">
                  <button
                    type="button"
                    onClick={() => {
                      if (isCompleted) {
                        setLessonVictoryMode(true);
                        setLessonOpen(true);
                      } else {
                        sessionCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }
                    }}
                    aria-label={`${node.eyebrow}: ${node.title}`}
                    className={`relative w-[76px] h-[76px] rounded-full border-b-4 active:translate-y-1 active:border-b-0 transition-all flex items-center justify-center cursor-pointer ${
                      isCompleted
                        ? "bg-[#00b954] text-[#002109] border-[#005321]"
                        : "bg-warning text-[#2a1700] border-[#8d5900] ring-4 ring-warning/20"
                    }`}
                  >
                    {isCompleted ? (
                      <Check className="w-9 h-9 stroke-[3]" aria-hidden="true" />
                    ) : (
                      <Dumbbell className="w-8 h-8" aria-hidden="true" />
                    )}
                  </button>

                  {/* Circular 3D Studio Barnaby Anchored Cleanly to the Right */}
                  <button
                    type="button"
                    onClick={() => onNavigateTab("quests")}
                    title={tx("Open Bonobo & Quests", "Ver Bonobo y Misiones")}
                    className="absolute left-[calc(50%+54px)] top-1/2 -translate-y-1/2 rounded-full transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                  >
                    <BonoboAvatar
                      size={64}
                      priority
                      stage={displayedStage}
                      level={companion.level}
                      mood={isCompleted ? "celebrating" : companion.mood}
                      headwear={companion.equippedHeadwear}
                      prop={companion.equippedProp}
                    />
                  </button>
                </div>

                <div className="mt-3 text-center bg-card border border-border rounded-xl px-4 py-2 shadow-2xs max-w-[310px]">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-warning">
                    {node.eyebrow}
                  </p>
                  <p className="text-sm font-bold text-foreground leading-snug">{node.title}</p>
                </div>
              </div>
            );
          }

          if (node.kind === "chest") {
            return (
              <div key={node.id} className="relative z-10 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={handleClaimChest}
                  disabled={node.locked || node.completed}
                  aria-label={
                    node.completed
                      ? tx("Bonus chest already claimed for this week", "Cofre semanal ya reclamado")
                      : node.title
                  }
                  className={`w-[62px] h-[62px] rounded-full border-b-4 transition-all flex items-center justify-center ${
                    node.completed
                      ? "bg-[#00b954]/20 text-emerald-400 border-[#00b954]/50 cursor-default"
                      : node.locked
                        ? "bg-secondary text-muted-foreground border-border opacity-85 cursor-not-allowed"
                        : "bg-warning text-[#2a1700] border-[#8d5900] cursor-pointer ring-4 ring-warning/20 active:translate-y-1 active:border-b-0"
                  }`}
                >
                  {node.completed ? (
                    <Check className="w-7 h-7 stroke-[3]" aria-hidden="true" />
                  ) : (
                    <Gift className="w-7 h-7" aria-hidden="true" />
                  )}
                </button>
                <div className="bg-card border border-border rounded-xl px-3 py-1.5 text-center shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-warning">
                    {node.eyebrow}
                  </p>
                  <p className="text-xs font-medium text-muted-foreground">{node.title}</p>
                </div>
              </div>
            );
          }

          if (node.kind === "recovery") {
            return (
              <div key={node.id} className="relative z-10 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRecoveryOpen(true)}
                  aria-label={node.title}
                  className={`w-[62px] h-[62px] rounded-full border-b-4 active:translate-y-1 active:border-b-0 transition-all flex items-center justify-center cursor-pointer ${
                    node.completed
                      ? "bg-[#00b954] text-[#002109] border-[#005321]"
                      : athlete?.injuryStatus?.hasInjury
                        ? "bg-destructive/20 text-destructive border-destructive/50"
                        : "bg-secondary text-foreground border-border hover:bg-secondary/80"
                  }`}
                >
                  <HeartPulse className="w-7 h-7" aria-hidden="true" />
                </button>
                <div className="bg-card border border-border rounded-xl px-3 py-1.5 text-center shadow-2xs">
                  <p
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      node.completed ? "text-emerald-700 dark:text-[#4ae176]" : "text-muted-foreground"
                    }`}
                  >
                    {node.eyebrow}
                  </p>
                  <p className="text-xs font-bold text-foreground">{node.title}</p>
                </div>
              </div>
            );
          }

          // Benchmark Trophy Node
          return (
            <div key={node.id} className="relative z-10 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  flashBanner(
                    tx(
                      `${node.title} scheduled for ${node.eyebrow}. Complete today's node first!`,
                      `${node.title} programado para ${node.eyebrow}.`
                    )
                  )
                }
                aria-label={node.title}
                className="w-[62px] h-[62px] rounded-full bg-secondary text-muted-foreground border border-border border-b-4 border-b-background active:translate-y-1 active:border-b-0 transition-all flex items-center justify-center cursor-pointer"
              >
                <Trophy className="w-7 h-7 text-warning/80" aria-hidden="true" />
              </button>
              <div className="bg-card border border-border rounded-xl px-3.5 py-1.5 text-center shadow-2xs">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {node.eyebrow}
                </p>
                <p className="text-xs font-bold text-foreground">{node.title}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Today's Session Launch Card (Stitch Exact Structure + Full RepDB Details) */}
      <section
        ref={sessionCardRef}
        className="bg-card border border-border rounded-2xl p-4 space-y-4 shadow-xs"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-warning">
              {isRestDay
                ? tx("RECOVERY DAY", "DÍA DE DESCANSO")
                : tx("TODAY'S SESSION", "SESIÓN DE HOY")}
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-foreground mt-0.5 leading-snug">
              {isRestDay
                ? tx("Rest & Recovery Day", "Día de Descanso y Recuperación")
                : session.dayName || tx("Lower Body Strength: Squat Focus", "Fuerza Tren Inferior")}
            </h2>
            {!isRestDay && (() => {
              const fMeta = getProgramFocusMeta(currentDay?.focus);
              if (!fMeta) return null;
              return (
                <span
                  className={`mt-1.5 inline-flex px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wider ${fMeta.badgeClass}`}
                >
                  {tx(fMeta.labelEn, fMeta.labelEs)}
                </span>
              );
            })()}
          </div>
          {!isRestDay && (
            <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary border border-border shrink-0">
              <Clock className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="text-xs font-mono text-foreground tabular-nums">~{estMinutes}m</span>
            </div>
          )}
        </div>

        {/* Reward Strip */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-secondary/50 border border-border">
          <div className="flex items-center gap-1.5">
            <Zap className="w-4 h-4 text-warning fill-warning" aria-hidden="true" />
            <span className="text-xs font-bold text-foreground tabular-nums">
              {isRestDay
                ? tx("+25 XP • Streak Protection", "+25 XP • Protege tu Racha")
                : `+50 XP • +2 ${tx("Bananas", "Plátanos")} 🍌`}
            </span>
          </div>
          <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
            {isRestDay
              ? completedSets > 0
                ? `${completedSets} ${tx("bonus sets", "series extra")}`
                : isCompleted
                  ? tx("Protected ✓", "Protegido ✓")
                  : tx("Recovery", "Recuperación")
              : `${completedSets}/${plannedSets} ${tx("sets", "series")}`}
          </span>
        </div>

        {/* Prescribed Exercises Preview or Rest Day Explanation */}
        <div className="divide-y divide-border bg-secondary/30 rounded-xl border border-border overflow-hidden">
          {prescriptions.length === 0 ? (
            <div className="p-4 text-center text-xs text-muted-foreground leading-relaxed">
              {isRestDay
                ? tx(
                    "No lifting session scheduled today. Confirm Active Rest below to protect your streak, or log any optional extra sets.",
                    "Hoy no tienes entreno pautado. Confirma Descanso Activo abajo para proteger tu racha o registra cualquier ejercicio extra."
                  )
                : tx(
                    "No exercises configured for today's block yet. Tap Log Another Exercise to record any lifts.",
                    "No hay ejercicios configurados en este día aún. Toca Registrar Otro Ejercicio para anotar tus series."
                  )}
            </div>
          ) : (() => {
            const hasSections = prescriptions.some(
              (rx) => getPrescriptionSection(rx) !== "main"
            );
            const grouped = groupPrescriptionsBySection(prescriptions);
            return PROGRAM_SECTIONS.map((sec) => {
              const items = grouped[sec];
              if (items.length === 0) return null;
              const secMeta = PROGRAM_SECTION_META[sec];
              return (
                <div key={sec} className="divide-y divide-border/70">
                  {hasSections && (
                    <div className="px-3 py-1.5 bg-secondary/60 flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider ${secMeta.badgeClass}`}
                      >
                        {tx(secMeta.labelEn, secMeta.labelEs)}
                      </span>
                      {sec !== "main" && (
                        <span className="text-[10px] text-muted-foreground">
                          {tx("Optional • No XP / PR", "Opcional • Sin XP / PR")}
                        </span>
                      )}
                    </div>
                  )}
                  {items.map(({ rx, sectionIndex }) => {
                    const doneCount = session.sets.filter((s) => doesSetMatchPrescription(s, rx)).length;
                    const rxDone = doneCount >= rx.sets;
                    const isSkippedOptional = isCompleted && sec !== "main" && doneCount === 0;
                    return (
                      <button
                        key={rx.id}
                        type="button"
                        onClick={() => setDetailExercise({ id: rx.exerciseId, name: rx.exerciseName })}
                        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 min-h-[48px] text-left hover:bg-secondary/60 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {rxDone ? (
                            <CheckCircle2 className="w-4 h-4 text-[#00b954] shrink-0" aria-hidden="true" />
                          ) : (
                            <span className="text-xs font-mono text-muted-foreground w-4 text-center shrink-0">
                              {sectionIndex + 1}.
                            </span>
                          )}
                          <span
                            className={`text-xs sm:text-sm font-medium truncate ${
                              rxDone
                                ? "text-emerald-400"
                                : isSkippedOptional
                                  ? "text-muted-foreground"
                                  : "text-foreground"
                            }`}
                          >
                            {rx.exerciseName}
                          </span>
                        </div>
                        <span className="text-xs font-mono text-muted-foreground tabular-nums shrink-0">
                          {isSkippedOptional
                            ? tx("Optional • Skipped", "Opcional • Omitido")
                            : formatPrescriptionTarget(
                                rx,
                                resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName),
                                locale
                              )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            });
          })()}
        </div>

        {/* Action CTAs */}
        <div className="space-y-2.5">
          {isRestDay && prescriptions.length === 0 ? (
            <button
              type="button"
              onClick={handleRestDay}
              disabled={restDayConfirmed || hasCheckedInToday}
              className={`w-full min-h-[48px] px-4 py-3 rounded-xl font-extrabold text-sm border-b-4 active:translate-y-0.5 active:border-b-0 transition-all flex items-center justify-center gap-2 ${
                restDayConfirmed || hasCheckedInToday
                  ? "bg-[#00b954]/20 text-emerald-400 border-[#005321] cursor-default"
                  : "bg-primary text-primary-foreground border-neutral-400 dark:border-neutral-300 cursor-pointer"
              }`}
            >
              <Footprints className="w-4 h-4" aria-hidden="true" />
              <span>
                {restDayConfirmed || hasCheckedInToday
                  ? tx("Active Rest Confirmed ✓", "Descanso Activo Confirmado ✓")
                  : tx("Confirm Active Rest (+25 XP)", "Confirmar Descanso Activo (+25 XP)")}
              </span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setLessonVictoryMode(isCompleted);
                  setLessonOpen(true);
                }}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-primary text-primary-foreground font-extrabold text-sm border-b-4 border-neutral-400 dark:border-neutral-300 active:translate-y-0.5 active:border-b-0 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>
                  {isCompleted
                    ? tx("Review Completed Workout", "Ver Entreno Completado")
                    : completedSets > 0
                      ? tx("Continue Guided Workout", "Seguir Entreno Guiado")
                      : tx("Start Guided Workout", "Empezar Entreno Guiado")}
                </span>
              </button>

              {!isCompleted && plannedSets > 0 && (
                <button
                  type="button"
                  onClick={handleDoneAsPlanned}
                  className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{tx("Done as Planned", "Hecho Según Plan")}</span>
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setLoggerExerciseId(undefined);
              setLoggerOpen(true);
            }}
            className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-secondary border border-border text-foreground font-semibold text-xs hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer"
          >
            {tx("Log Another Exercise", "Registrar Otro Ejercicio")}
          </button>
        </div>
      </section>

      {/* Compact Daily Micro-Wins Strip */}
      <section className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
          {tx("Daily Micro-Wins", "Micro-Logros Diarios")}
        </h3>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleHydrate}
            disabled={companion.hasHydratedToday}
            className={`min-h-[68px] p-2.5 rounded-xl border transition-all flex flex-col items-center justify-center text-center gap-1 ${
              companion.hasHydratedToday
                ? "bg-[#00b954]/15 border-[#00b954]/40 cursor-default"
                : "bg-card border-border hover:bg-secondary cursor-pointer active:translate-y-0.5"
            }`}
          >
            <Droplets className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span className="text-[11px] font-semibold text-foreground">{tx("Hydrate", "Hidratar")}</span>
            <span className="text-[10px] font-mono text-emerald-400 tabular-nums">
              {companion.hasHydratedToday ? tx("Claimed", "Listo ✓") : "+15 XP"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleRestDay}
            disabled={restDayConfirmed}
            className={`min-h-[68px] p-2.5 rounded-xl border transition-all flex flex-col items-center justify-center text-center gap-1 ${
              restDayConfirmed
                ? "bg-warning/15 border-warning/40 cursor-default"
                : "bg-card border-border hover:bg-secondary cursor-pointer active:translate-y-0.5"
            }`}
          >
            <Footprints className="w-4 h-4 text-warning" aria-hidden="true" />
            <span className="text-[11px] font-semibold text-foreground">{tx("Active Rest", "Descanso")}</span>
            <span className="text-[10px] font-mono text-warning tabular-nums">
              {restDayConfirmed ? tx("Protected ✓", "Protegido ✓") : "+25 XP"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTempWeight(athlete?.weightKg ?? 75);
              setTempHeight(athlete?.heightCm ?? 178);
              setMeasureOpen(true);
            }}
            className="min-h-[68px] p-2.5 rounded-xl bg-card border border-border hover:bg-secondary active:translate-y-0.5 transition-all flex flex-col items-center justify-center text-center gap-1 cursor-pointer"
          >
            <Scale className="w-4 h-4 text-foreground" aria-hidden="true" />
            <span className="text-[11px] font-semibold text-foreground">{tx("Body Weight", "Peso")}</span>
            <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
              {athlete?.weightKg ?? 75} kg
            </span>
          </button>
        </div>
      </section>

      {/* Modals & Lesson Player (lazy-mounted on first open to keep initial mobile JS minimal) */}
      {lessonOpen && (
        <WorkoutLessonRunner
          open={lessonOpen}
          onOpenChange={setLessonOpen}
          startInVictory={lessonVictoryMode}
          onOpenFullLogger={(exId) => {
            setLoggerExerciseId(exId);
            setLoggerOpen(true);
          }}
        />
      )}

      {loggerOpen && (
        <WorkoutLoggerModal
          open={loggerOpen}
          onOpenChange={setLoggerOpen}
          initialExerciseId={loggerExerciseId}
          initialMode={loggerExerciseId ? "quick_set" : "batch"}
        />
      )}

      {Boolean(detailExercise) && (
        <ExerciseDetailModal
          exerciseId={detailExercise?.id || null}
          exerciseName={detailExercise?.name}
          open={Boolean(detailExercise)}
          onOpenChange={(open) => !open && setDetailExercise(null)}
          onLogExercise={(id) => {
            setDetailExercise(null);
            setLoggerExerciseId(id);
            setLoggerOpen(true);
          }}
        />
      )}

      {/* Block Guidebook Dialog */}
      <Dialog open={guidebookOpen} onOpenChange={setGuidebookOpen}>
        <DialogContent className="sm:max-w-md max-h-[85dvh] overflow-y-auto bg-card border-border rounded-2xl p-5 space-y-3">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-extrabold">
              <BookOpen className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>{tx("Block Guidebook", "Guía del Bloque")}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {program?.description ||
                tx(
                  "Follow your coach's prescribed sets and RPE. Too tired after training? Tap Done as Planned to keep your streak alive.",
                  "Sigue las series y RPE del coach. Si terminas cansado, usa Hecho Según Plan para cuidar tu racha."
                )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(program?.days || []).map((day) => {
              const fMeta = getProgramFocusMeta(day.focus);
              const hasSections = day.prescriptions.some(
                (p) => getPrescriptionSection(p) !== "main"
              );
              const grouped = groupPrescriptionsBySection(day.prescriptions);
              return (
                <div key={day.id} className="rounded-xl border border-border bg-secondary/40 p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-bold text-foreground">{day.name}</p>
                    {fMeta && (
                      <span
                        className={`px-1.5 py-0 rounded border text-[9px] font-bold uppercase ${fMeta.badgeClass}`}
                      >
                        {tx(fMeta.labelEn, fMeta.labelEs)}
                      </span>
                    )}
                  </div>
                  {hasSections ? (
                    <div className="space-y-1">
                      {PROGRAM_SECTIONS.map((sec) => {
                        const items = grouped[sec];
                        if (items.length === 0) return null;
                        const secMeta = PROGRAM_SECTION_META[sec];
                        return (
                          <p key={sec} className="text-[11px] text-muted-foreground">
                            <span className="font-semibold text-foreground">
                              {tx(secMeta.labelEn, secMeta.labelEs)}:{" "}
                            </span>
                            {items.map(({ rx }) => `${rx.exerciseName} (${rx.sets}×${rx.repTarget})`).join(" • ")}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      {day.prescriptions.map((p) => `${p.exerciseName} (${p.sets}×${p.repTarget})`).join(" • ")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => setGuidebookOpen(false)} className="w-full sm:w-auto">
              {tx("Got It", "Entendido")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Recovery & Injury Check-In Dialog */}
      <Dialog open={recoveryOpen} onOpenChange={setRecoveryOpen}>
        <DialogContent className="sm:max-w-lg max-h-[88dvh] overflow-y-auto bg-card border-border rounded-2xl p-4 sm:p-5">
          <DialogHeader>
            <DialogTitle className="text-base font-extrabold flex items-center gap-2">
              <HeartPulse className="w-4 h-4 text-warning" aria-hidden="true" />
              <span>{tx("Recovery Checkpoint", "Chequeo de Recuperación")}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {tx(
                "Reporting pain or soreness automatically protects your streak and alerts Emilio Pazos.",
                "Reportar dolor protege tu racha y avisa a Emilio Pazos al instante."
              )}
            </DialogDescription>
          </DialogHeader>
          {recoveryOpen && <RecoveryInjuryCard />}
        </DialogContent>
      </Dialog>

      {/* Body Measurements Dialog */}
      <Dialog open={measureOpen} onOpenChange={setMeasureOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl p-5 bg-card border-border">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">
              {tx("Update Body Measurements", "Actualizar Medidas")}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {tx("Keep your current weight and height synced with your coach.", "Mantén tu peso y altura al día con tu entrenador.")}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveMeasurements} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="path-weight-input" className="text-xs font-bold uppercase text-muted-foreground flex justify-between">
                <span>{tx("Body Weight (kg)", "Peso Corporal (kg)")}</span>
                <span className="font-mono text-foreground tabular-nums">
                  ~{Math.round(tempWeight * 2.20462)} lbs
                </span>
              </label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTempWeight((w) => Math.max(30, Math.round((w - 0.5) * 10) / 10))}
                  className="h-11 px-3 font-bold"
                >
                  -0.5
                </Button>
                <NumericField
                  id="path-weight-input"
                  allowDecimal
                  min={20}
                  max={300}
                  clearOnZero={false}
                  value={tempWeight}
                  onValueChange={(val) => setTempWeight(val)}
                  className="text-center font-bold text-lg h-11 tabular-nums"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTempWeight((w) => Math.round((w + 0.5) * 10) / 10)}
                  className="h-11 px-3 font-bold"
                >
                  +0.5
                </Button>
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="path-height-input" className="text-xs font-bold uppercase text-muted-foreground block">
                {tx("Height (cm)", "Altura (cm)")}
              </label>
              <NumericField
                id="path-height-input"
                min={100}
                max={250}
                clearOnZero={false}
                value={tempHeight}
                onValueChange={(val) => setTempHeight(val)}
                className="text-center font-bold text-lg h-11 tabular-nums"
              />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" onClick={() => setMeasureOpen(false)}>
                {tx("Cancel", "Cancelar")}
              </Button>
              <Button type="submit">
                {measureSaved ? tx("Saved!", "¡Guardado!") : tx("Save Measurements", "Guardar")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
