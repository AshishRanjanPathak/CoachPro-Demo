"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import {
  resolveExerciseThumbnail,
  resolveExerciseMeta,
  exerciseUsesLoad,
  parseHoldSecondsFromTarget,
  formatPrescriptionTarget,
} from "@/lib/exercises";
import {
  PROGRAM_SECTION_META,
  doesSetMatchPrescription,
  getMainSetPrescriptions,
  getPrescriptionSection,
  getProgramFocusMeta,
  isPlannedModeSet,
  isXpEligibleSet,
} from "@/lib/programSections";
import { computeSetXpForDailyIndex, computeBatchSetXp } from "@/lib/companionCurve";
import {
  addCompanionXp,
  recordGrantedXpForSets,
  loadCompanionState,
  resolveDisplayStage,
} from "@/lib/companion";
import { soundController } from "@/lib/audio";
import { triggerOptimizedConfetti } from "@/lib/performance";
import { useScreenWakeLock } from "@/lib/wakeLock";
import { useVisualViewportModalBox } from "@/lib/useVisualViewportModalBox";
import { useLanguage } from "@/lib/i18n";
import { BonoboAvatar } from "@/components/companion/BonoboAvatar";
import { ExerciseDetailModal } from "@/components/exercise/ExerciseDetailModal";
import { NumericField } from "@/components/shared/NumericField";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Dumbbell,
  Eye,
  Flame,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  X,
  Zap,
} from "lucide-react";

interface CompactMetricStepperProps {
  label: string;
  value: number;
  onChange: (next: number) => void;
  step: number;
  min: number;
  allowDecimal?: boolean;
  emptyFallbackValue?: number;
  minusLabel: string;
  plusLabel: string;
  minusText?: string;
  plusText?: string;
  quickChip?: { label: string; onClick: () => void };
  hint?: string;
  className?: string;
  onEnter?: () => void;
}

/**
 * Compact mobile-first stepper + 16px tap-to-edit NumericField designed to fit
 * two-across cleanly on 375px-390px phone screens without zoom or horizontal bleed.
 */
function CompactMetricStepper({
  label,
  value,
  onChange,
  step,
  min,
  allowDecimal = false,
  emptyFallbackValue,
  minusLabel,
  plusLabel,
  minusText,
  plusText,
  quickChip,
  hint,
  className = "",
  onEnter,
}: CompactMetricStepperProps) {
  const stepRound = (val: number) =>
    allowDecimal ? Math.round(val * 100) / 100 : Math.round(val);

  return (
    <div
      className={`rounded-xl border border-border bg-card p-2.5 space-y-1.5 min-w-0 ${className}`}
    >
      <div className="flex items-center justify-between gap-1 min-w-0">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground truncate">
          {label}
        </span>
        {quickChip ? (
          <button
            type="button"
            onClick={quickChip.onClick}
            className="px-1.5 py-0.5 rounded-md bg-secondary border border-border text-[10px] font-mono font-bold text-foreground hover:bg-secondary/80 shrink-0 cursor-pointer touch-manipulation select-none"
          >
            {quickChip.label}
          </button>
        ) : hint ? (
          <span className="text-[10px] font-mono text-muted-foreground shrink-0 truncate">
            {hint}
          </span>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-1 min-w-0">
        <button
          type="button"
          onClick={() => onChange(Math.max(min, stepRound(value - step)))}
          aria-label={minusLabel}
          className="w-10 h-11 rounded-lg bg-secondary border border-border hover:bg-secondary/80 flex items-center justify-center text-xs font-bold text-foreground shrink-0 cursor-pointer active:translate-y-0.5 transition-transform touch-manipulation select-none"
        >
          {minusText ?? <Minus className="w-4 h-4" aria-hidden="true" />}
        </button>

        <NumericField
          value={value}
          onValueChange={onChange}
          allowDecimal={allowDecimal}
          min={min}
          emptyFallbackValue={emptyFallbackValue ?? min}
          onEnter={onEnter}
          aria-label={label}
          className="h-11 px-1 text-center text-base font-extrabold font-mono bg-secondary/40 border-border/70 text-foreground tabular-nums rounded-lg min-w-0 flex-1"
        />

        <button
          type="button"
          onClick={() => onChange(stepRound(value + step))}
          aria-label={plusLabel}
          className="w-10 h-11 rounded-lg bg-secondary border border-border hover:bg-secondary/80 flex items-center justify-center text-xs font-bold text-foreground shrink-0 cursor-pointer active:translate-y-0.5 transition-transform touch-manipulation select-none"
        >
          {plusText ?? <Plus className="w-4 h-4" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

interface WorkoutLessonRunnerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  startInVictory?: boolean;
  victoryRewards?: { xp: number; bananas: number };
  onOpenFullLogger?: (exerciseId?: string) => void;
}

export function WorkoutLessonRunner({
  open,
  onOpenChange,
  startInVictory = false,
  victoryRewards,
  onOpenFullLogger,
}: WorkoutLessonRunnerProps) {
  const {
    state,
    currentUser,
    addWorkoutSets,
    removeWorkoutSets,
    completeWorkoutSession,
    completeWorkoutAsPrescribed,
    resetWorkoutSession,
    addCheckIn,
  } = useAuth();
  const { locale, isEs, tx } = useLanguage();
  const viewportBox = useVisualViewportModalBox(open);

  const { session, currentDay, prescriptions, plannedSets } = resolveActiveSessionContext(state);
  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const [companion, setCompanion] = useState(loadCompanionState);

  // Determine current unfinished exercise index
  const defaultIdx = useMemo(() => {
    const idx = prescriptions.findIndex((rx) => {
      const done = session.sets.filter((s) => doesSetMatchPrescription(s, rx)).length;
      return done < rx.sets;
    });
    return idx >= 0 ? idx : 0;
  }, [prescriptions, session.sets]);

  const [exerciseIdx, setExerciseIdx] = useState<number>(defaultIdx);
  const [weightKg, setWeightKg] = useState<number>(100);
  const [reps, setReps] = useState<number>(5);
  const [holdSeconds, setHoldSeconds] = useState<number>(45);
  const [minutes, setMinutes] = useState<number>(15);
  const [distanceKm, setDistanceKm] = useState<number>(2.0);
  const [showBwExtraLoad, setShowBwExtraLoad] = useState<boolean>(false);
  const [rpe, setRpe] = useState<number>(8);
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [restSeconds, setRestSeconds] = useState<number>(0);

  const startRestTimer = (durationSec: number) => {
    if (durationSec <= 0) {
      setRestEndsAt(null);
      setRestSeconds(0);
      return;
    }
    setRestEndsAt(Date.now() + durationSec * 1000);
    setRestSeconds(durationSec);
  };

  const clearRestTimer = () => {
    setRestEndsAt(null);
    setRestSeconds(0);
  };

  const [lastLoggedIds, setLastLoggedIds] = useState<string[] | null>(null);
  const [praiseMessage, setPraiseMessage] = useState<string | null>(null);
  const [sessionXpEarned, setSessionXpEarned] = useState<number>(0);
  const [showVictory, setShowVictory] = useState<boolean>(startInVictory);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [effortSent, setEffortSent] = useState<"easy" | "solid" | "brutal" | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const currentRx = prescriptions[exerciseIdx] || prescriptions[0];
  const currentExercise = useMemo(() => {
    if (!currentRx) return undefined;
    return resolveExerciseMeta(
      currentRx.exerciseId,
      state.exercises,
      currentRx.exerciseName
    );
  }, [state.exercises, currentRx]);

  const currentSection = getPrescriptionSection(currentRx);
  const currentSectionMeta = PROGRAM_SECTION_META[currentSection];
  const isOptionalSection = currentSection !== "main";
  const dayFocusMeta = getProgramFocusMeta(currentDay?.focus);

  const trackingMethod = currentExercise?.trackingMethod || "weight_reps";
  const usesLoad = exerciseUsesLoad(currentExercise);
  const currentExerciseSets = useMemo(
    () => (currentRx ? session.sets.filter((s) => doesSetMatchPrescription(s, currentRx)) : []),
    [currentRx, session.sets]
  );
  const loggedSetsForCurrent = currentExerciseSets.length;
  const totalSetsDone = session.sets.length;
  const mainSetsDone = session.sets.filter(isXpEligibleSet).length;
  const progressPct =
    plannedSets > 0 ? Math.min(100, Math.round((mainSetsDone / plannedSets) * 100)) : 0;

  const nextUnfinishedIdx = useMemo(() => {
    return prescriptions.findIndex((rx, i) => {
      if (i === exerciseIdx) return false;
      const done = session.sets.filter((s) => doesSetMatchPrescription(s, rx)).length;
      return done < rx.sets;
    });
  }, [prescriptions, session.sets, exerciseIdx]);

  const nextUnfinishedMainIdx = prescriptions.findIndex((rx, i) => {
    if (i === exerciseIdx) return false;
    if (getPrescriptionSection(rx) !== "main") return false;
    const done = session.sets.filter(
      (s) => doesSetMatchPrescription(s, rx) && isXpEligibleSet(s)
    ).length;
    return done < rx.sets;
  });

  const mainRxList = getMainSetPrescriptions(prescriptions);
  const allMainComplete =
    mainRxList.length > 0 &&
    mainRxList.every((rx) => {
      const done = session.sets.filter(
        (s) => doesSetMatchPrescription(s, rx) && isXpEligibleSet(s)
      ).length;
      return done >= rx.sets;
    });

  // Keep screen awake during active guided workout sets/timers
  useScreenWakeLock(open && !showVictory);

  // Sync companion state & reset view on open
  useEffect(() => {
    if (!open) return;
    setCompanion(loadCompanionState());
    setExerciseIdx(defaultIdx);
    setPraiseMessage(null);
    setLastLoggedIds(null);
    clearRestTimer();
    setEffortSent(null);
    setShowVictory(
      startInVictory ||
        (plannedSets > 0 &&
          (session.status === "completed" || mainSetsDone >= plannedSets))
    );
  }, [open, startInVictory]);

  // Pre-fill steppers cleanly from last logged set today or coach target whenever exercise changes
  useEffect(() => {
    if (!currentRx) return;
    const parsedReps = parseInt(String(currentRx.repTarget || "8"), 10);
    const defaultReps = Number.isFinite(parsedReps) && parsedReps > 0 ? parsedReps : 8;
    const latestSet = session.sets
      .filter((s) => doesSetMatchPrescription(s, currentRx))
      .slice(-1)[0];

    const initialLoad = usesLoad
      ? latestSet
        ? latestSet.completedWeightKg
        : currentRx.targetLoadKg ?? 0
      : trackingMethod === "bodyweight_reps"
        ? latestSet
          ? latestSet.completedWeightKg
          : currentRx.targetLoadKg ?? 0
        : 0;

    setWeightKg(initialLoad);
    setShowBwExtraLoad(trackingMethod === "bodyweight_reps" && initialLoad > 0);
    setReps(
      latestSet && trackingMethod !== "distance_duration" && trackingMethod !== "isometric"
        ? Math.max(1, latestSet.completedReps)
        : defaultReps
    );
    setHoldSeconds(
      latestSet && trackingMethod === "isometric"
        ? Math.max(
            5,
            latestSet.completedReps ||
              Math.round((latestSet.completedMinutes || 0.75) * 60)
          )
        : parseHoldSecondsFromTarget(currentRx.repTarget, currentRx.targetDurationMinutes)
    );
    setRpe(latestSet?.rpe || currentRx.targetRpe || 8);
    setMinutes(
      latestSet && trackingMethod === "distance_duration"
        ? Math.max(1, latestSet.completedMinutes || latestSet.completedReps || 15)
        : currentRx.targetDurationMinutes ||
            Math.max(1, Math.round(parseHoldSecondsFromTarget(currentRx.repTarget, 15) / 60))
    );
    setDistanceKm(
      latestSet && trackingMethod === "distance_duration"
        ? latestSet.completedDistanceKm ?? latestSet.completedWeightKg ?? 2.0
        : 2.0
    );
  }, [currentRx?.id, trackingMethod, usesLoad]);

  // Timestamp-based rest countdown so phone lock / app switching never drifts
  useEffect(() => {
    if (!open || !restEndsAt) return;

    const syncRemaining = () => {
      const remaining = Math.max(0, Math.ceil((restEndsAt - Date.now()) / 1000));
      setRestSeconds(remaining);
      if (remaining <= 0) {
        setRestEndsAt(null);
        soundController.playRestComplete();
      }
    };

    syncRemaining();
    const id = window.setInterval(syncRemaining, 250);
    document.addEventListener("visibilitychange", syncRemaining);
    window.addEventListener("focus", syncRemaining);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", syncRemaining);
      window.removeEventListener("focus", syncRemaining);
    };
  }, [open, restEndsAt]);

  if (!open) return null;

  const displayedStage = resolveDisplayStage(companion);
  const thumbUrl = currentRx
    ? resolveExerciseThumbnail(currentRx.exerciseId, currentRx.exerciseName)
    : undefined;

  const isCardio = trackingMethod === "distance_duration";
  const isIso = trackingMethod === "isometric";
  const isBw = trackingMethod === "bodyweight_reps";

  const buildSetRecord = (setNumber: number) => ({
    exerciseId: currentRx!.exerciseId,
    exerciseName: currentRx!.exerciseName,
    setNumber,
    prescribedWeightKg: usesLoad ? currentRx!.targetLoadKg : undefined,
    prescribedReps: currentRx!.repTarget,
    prescribedMinutes: isCardio ? currentRx!.targetDurationMinutes : isIso ? Math.round((holdSeconds / 60) * 100) / 100 : undefined,
    completedWeightKg: isCardio ? 0 : usesLoad || (isBw && showBwExtraLoad) ? weightKg : 0,
    completedReps: isIso ? holdSeconds : isCardio ? minutes : reps,
    completedMinutes: isCardio ? minutes : isIso ? Math.round((holdSeconds / 60) * 100) / 100 : undefined,
    completedDistanceKm: isCardio ? distanceKm : undefined,
    rpe,
    section: getPrescriptionSection(currentRx),
    isBodyweightOnly: !usesLoad && !(isBw && weightKg > 0),
    weightUnit: "kg" as const,
  });

  const formatLiveSummary = () => {
    if (isCardio) return distanceKm > 0 ? `${distanceKm}km · ${minutes}m` : `${minutes} min`;
    if (isIso) return usesLoad && weightKg > 0 ? `${weightKg}kg · ${holdSeconds}s` : `${holdSeconds}s`;
    if (isBw && weightKg === 0) return `${reps} reps`;
    return `${weightKg > 0 ? `${weightKg}kg` : tx("BW", "PC")} × ${reps}`;
  };

  const handleLogCurrentSet = () => {
    if (!currentRx || actionBusy) return;
    const nextSetNum = loggedSetsForCurrent + 1;
    setActionBusy(true);
    try {
      const created = addWorkoutSets([buildSetRecord(nextSetNum)]);

      soundController.playChime();
      const manualMainToday = session.sets.filter(
        (s) => isXpEligibleSet(s) && !isPlannedModeSet(s)
      ).length;
      const xpGain = isOptionalSection ? 0 : computeSetXpForDailyIndex(manualMainToday);
      if (xpGain > 0) {
        addCompanionXp(xpGain, `Logged set: ${currentRx.exerciseName}`);
        recordGrantedXpForSets(created, xpGain);
        setSessionXpEarned((p) => p + xpGain);
        setCompanion(loadCompanionState());
      }
      setLastLoggedIds(created);
      startRestTimer(isCardio ? 0 : isOptionalSection ? 30 : 90);

      const newMainDone = isOptionalSection ? mainSetsDone : mainSetsDone + 1;
      const isExerciseFinishedNow = nextSetNum >= currentRx.sets;
      const isWorkoutFinishedNow =
        !isOptionalSection && plannedSets > 0 && newMainDone >= plannedSets;

      if (isWorkoutFinishedNow) {
        completeWorkoutSession();
        setCompanion(loadCompanionState());
        soundController.playLevelUp();
        triggerOptimizedConfetti({ particleCount: 45, spread: 70, origin: { y: 0.65 } });
        setShowVictory(true);
        setPraiseMessage(null);
        return;
      }

      const summary = formatLiveSummary();

      setPraiseMessage(
        isOptionalSection
          ? isEs
            ? `Serie ${nextSetNum}/${currentRx.sets} guardada (Opcional • Sin XP / PR)`
            : `Set ${nextSetNum}/${currentRx.sets} saved (Optional • No XP / PR)`
          : isExerciseFinishedNow
            ? isEs
              ? `¡${currentRx.exerciseName} listo! +${xpGain} XP`
              : `${currentRx.exerciseName} complete! +${xpGain} XP`
            : isEs
              ? `Serie ${nextSetNum}/${currentRx.sets} (${summary}) • +${xpGain} XP`
              : `Set ${nextSetNum}/${currentRx.sets} (${summary}) • +${xpGain} XP`
      );
    } finally {
      window.setTimeout(() => setActionBusy(false), 260);
    }
  };

  const handleContinueAfterPraise = () => {
    setPraiseMessage(null);
    setLastLoggedIds(null);
    if (!currentRx) return;
    if (nextUnfinishedIdx >= 0) {
      setExerciseIdx(nextUnfinishedIdx);
    } else if (allMainComplete) {
      completeWorkoutSession();
      setCompanion(loadCompanionState());
      soundController.playLevelUp();
      triggerOptimizedConfetti({ particleCount: 40, spread: 65, origin: { y: 0.65 } });
      setShowVictory(true);
    } else if (nextUnfinishedMainIdx >= 0) {
      setExerciseIdx(nextUnfinishedMainIdx);
    }
  };

  const handleSkipOptionalSection = () => {
    if (!currentRx || !isOptionalSection) return;
    soundController.playPop();
    setPraiseMessage(null);
    setLastLoggedIds(null);
    const nextAfterIdx = prescriptions.findIndex((rx, i) => {
      if (i <= exerciseIdx) return false;
      const done = session.sets.filter((s) => doesSetMatchPrescription(s, rx)).length;
      return done < rx.sets;
    });
    if (nextAfterIdx >= 0) {
      setExerciseIdx(nextAfterIdx);
    } else if (nextUnfinishedMainIdx >= 0) {
      setExerciseIdx(nextUnfinishedMainIdx);
    } else if (nextUnfinishedIdx >= 0) {
      setExerciseIdx(nextUnfinishedIdx);
    }
  };

  const handleUndoLast = () => {
    if (!lastLoggedIds || lastLoggedIds.length === 0) return;
    removeWorkoutSets(lastLoggedIds);
    setLastLoggedIds(null);
    setPraiseMessage(null);
    clearRestTimer();
    soundController.playPop();
  };

  const handleCompleteExercisePlanned = () => {
    if (!currentRx || actionBusy) return;
    setActionBusy(true);
    try {
      const remaining = Math.max(0, currentRx.sets - loggedSetsForCurrent);
      if (remaining === 0) {
        handleContinueAfterPraise();
        return;
      }

      const batch = Array.from({ length: remaining }, (_, idx) =>
        buildSetRecord(loggedSetsForCurrent + idx + 1)
      );

      const created = addWorkoutSets(batch);
      const manualMainToday = session.sets.filter(
        (s) => isXpEligibleSet(s) && !isPlannedModeSet(s)
      ).length;
      const xpGain = isOptionalSection ? 0 : computeBatchSetXp(manualMainToday, remaining);
      if (xpGain > 0) {
        addCompanionXp(xpGain, `Logged ${remaining} sets for ${currentRx.exerciseName}`);
        recordGrantedXpForSets(created, xpGain);
        setSessionXpEarned((p) => p + xpGain);
        setCompanion(loadCompanionState());
      }
      setLastLoggedIds(created);
      soundController.playChime();

      if (!isOptionalSection && plannedSets > 0 && mainSetsDone + remaining >= plannedSets) {
        completeWorkoutSession();
        setCompanion(loadCompanionState());
        soundController.playLevelUp();
        triggerOptimizedConfetti({ particleCount: 45, spread: 70, origin: { y: 0.65 } });
        setShowVictory(true);
        return;
      }

      setPraiseMessage(
        isOptionalSection
          ? isEs
            ? `${currentRx.exerciseName} (${remaining} series) guardado (Opcional • Sin XP / PR)`
            : `${currentRx.exerciseName} (${remaining} sets) saved (Optional • No XP / PR)`
          : isEs
            ? `¡${currentRx.exerciseName} (${remaining} series) guardado! +${xpGain} XP`
            : `${currentRx.exerciseName} (${remaining} sets) locked! +${xpGain} XP`
      );
    } finally {
      window.setTimeout(() => setActionBusy(false), 260);
    }
  };

  const handleDoneWholeSessionPlanned = () => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const filled = completeWorkoutAsPrescribed();
      setSessionXpEarned((p) => p + 50);
      setCompanion(loadCompanionState());
      soundController.playLevelUp();
      triggerOptimizedConfetti({ particleCount: 50, spread: 75, origin: { y: 0.65 } });
      if (filled >= 0) {
        setShowVictory(true);
      }
    } finally {
      window.setTimeout(() => setActionBusy(false), 600);
    }
  };

  const handleSendEffortFeedback = (feeling: "easy" | "solid" | "brutal") => {
    setEffortSent(feeling);
    addCheckIn({
      readinessScore: feeling === "easy" ? 9 : feeling === "solid" ? 7 : 5,
      sorenessScore: feeling === "brutal" ? 4 : feeling === "solid" ? 2 : 1,
      fatigueLevel: feeling === "brutal" ? "high" : feeling === "solid" ? "moderate" : "low",
      sleepHours: athlete?.sleepHours && athlete.sleepHours > 0 ? athlete.sleepHours : 7.5,
      hasInjury: Boolean(athlete?.injuryStatus?.hasInjury),
      notes: `Post-workout rating: ${feeling.toUpperCase()} (${session.dayName})`,
    });
    soundController.playPop();
  };

  const displayedVictoryXp = victoryRewards?.xp ?? Math.max(50, sessionXpEarned + 50);
  const displayedVictoryBananas = victoryRewards?.bananas ?? 2;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        style={
          viewportBox.maxHeightPx
            ? viewportBox.keyboardOpen
              ? {
                  maxHeight: `${viewportBox.maxHeightPx}px`,
                  top: `${viewportBox.topOffsetPx}px`,
                }
              : { maxHeight: `${viewportBox.maxHeightPx}px` }
            : undefined
        }
        className={`w-[calc(100vw-0.75rem)] sm:w-full sm:max-w-lg max-h-[92dvh] !flex flex-col min-w-0 overflow-hidden bg-background border-border p-0 rounded-2xl shadow-2xl gap-0 ${
          viewportBox.keyboardOpen ? "translate-y-0 sm:-translate-y-1/2" : ""
        }`}
      >
        {showVictory ? (
          /* SCREEN C: STITCH DUOLINGO WORKOUT VICTORY CELEBRATION SCREEN */
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain p-4 sm:p-6 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-center text-center relative">
            {/* Subtle Confetti Spark Accents */}
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-56 pointer-events-none overflow-hidden">
              <span className="absolute top-6 left-10 w-2 h-2 rounded-full bg-[#4ae176] opacity-80" />
              <span className="absolute top-12 right-12 w-2.5 h-2.5 rounded-sm bg-warning rotate-45 opacity-85" />
              <span className="absolute top-24 left-6 w-1.5 h-3 rounded-full bg-warning -rotate-12 opacity-75" />
              <span className="absolute top-8 right-24 w-2 h-2 rounded-full bg-primary opacity-60" />
              <span className="absolute top-32 right-8 w-2 h-2 rounded-sm bg-[#4ae176] rotate-12 opacity-80" />
            </div>

            <div className="w-full flex items-center justify-end relative z-10">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={tx("Close", "Cerrar")}
                className="w-9 h-9 rounded-full bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Celebratory Floating Barnaby + Golden Energy Aura */}
            <div className="relative w-44 h-44 flex items-center justify-center mb-3 z-10">
              <div className="absolute inset-2 rounded-full bg-warning/25 blur-2xl animate-aura pointer-events-none" />
              <div className="relative w-38 h-38 rounded-full border border-warning/40 bg-card/80 p-1.5 overflow-hidden animate-float flex items-center justify-center">
                <BonoboAvatar
                  size={134}
                  stage={displayedStage}
                  level={companion.level}
                  mood="celebrating"
                  headwear={companion.equippedHeadwear}
                  prop={companion.equippedProp}
                  evolveBurst
                />
              </div>
              <div className="absolute -bottom-1 px-3 py-1 rounded-full bg-secondary border border-border flex items-center gap-1.5 shadow-sm">
                <Award className="w-3.5 h-3.5 text-warning" aria-hidden="true" />
                <span className="text-[10px] font-extrabold text-foreground tracking-wide uppercase whitespace-nowrap">
                  {tx(`${companion.name} BOOSTED`, `${companion.name} POTENCIADO`)}
                </span>
              </div>
            </div>

            {/* Headline & Subtitle */}
            <div className="space-y-1 relative z-10 mt-1">
              <h2 className="text-2xl sm:text-3xl font-extrabold text-foreground tracking-tight">
                {tx("Workout Complete!", "¡Entreno Completado!")}
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {session.dayName || tx("Lower Body Strength: Squat Focus", "Sesión de Hoy")}
              </p>
            </div>

            {/* 3 Bold Duolingo Summary Stat Pills */}
            <div
              aria-label={tx("Workout Summary Stats", "Resumen del entreno")}
              className="grid grid-cols-3 gap-2.5 w-full my-5 relative z-10"
            >
              <div className="bg-card/80 border border-[#4ae176]/40 rounded-xl p-3 flex flex-col items-center justify-center text-center">
                <div className="w-8 h-8 rounded-full bg-[#4ae176]/15 flex items-center justify-center mb-1.5">
                  <Zap className="w-4 h-4 text-[#4ae176] fill-[#4ae176]" aria-hidden="true" />
                </div>
                <span className="text-lg font-extrabold text-[#4ae176] tabular-nums leading-tight">
                  +{displayedVictoryXp}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground mt-0.5">
                  {tx("XP Earned", "XP Ganado")}
                </span>
              </div>

              <div className="bg-card/80 border border-warning/40 rounded-xl p-3 flex flex-col items-center justify-center text-center">
                <div className="w-8 h-8 rounded-full bg-warning/15 flex items-center justify-center mb-1.5 text-sm">
                  🍌
                </div>
                <span className="text-lg font-extrabold text-warning tabular-nums leading-tight">
                  +{displayedVictoryBananas}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground mt-0.5">
                  {tx("Bananas", "Plátanos")}
                </span>
              </div>

              <div className="bg-card/80 border border-warning/40 rounded-xl p-3 flex flex-col items-center justify-center text-center">
                <div className="w-8 h-8 rounded-full bg-warning/15 flex items-center justify-center mb-1.5">
                  <Flame className="w-4 h-4 text-warning fill-warning" aria-hidden="true" />
                </div>
                <span className="text-lg font-extrabold text-warning tabular-nums leading-tight">
                  {Math.max(1, athlete?.currentStreakDays || 0)}{tx("-Day", "d")}
                </span>
                <span className="text-[11px] font-semibold text-muted-foreground mt-0.5">
                  {tx("Streak 🔥", "Racha 🔥")}
                </span>
              </div>
            </div>

            {/* Quick 1-Tap Session Effort Feedback Card for Coach Emilio Pazos */}
            <div className="w-full rounded-xl border border-border bg-card/80 p-4 mb-5 text-left space-y-3 relative z-10">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-warning">
                    {tx("COACH EMILIO PAZOS", "ENTRENADOR EMILIO PAZOS")}
                  </p>
                  <h3 className="text-sm font-bold text-foreground mt-0.5">
                    {tx("How tough was today?", "¿Qué tan duro fue hoy?")}
                  </h3>
                </div>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {effortSent ? tx("Sent ✓", "Enviado ✓") : tx("1-tap note", "1 toque")}
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label={tx("Session Effort Feedback", "Valoración de esfuerzo")}
                className="grid grid-cols-3 gap-2"
              >
                {(
                  [
                    { id: "easy", emoji: "😊", en: "Easy", es: "Fácil" },
                    { id: "solid", emoji: "💪", en: "Solid", es: "Sólido" },
                    { id: "brutal", emoji: "🔥", en: "Brutal", es: "Duro" },
                  ] as const
                ).map((item) => {
                  const selected = effortSent === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => handleSendEffortFeedback(item.id)}
                      className={`min-h-[48px] px-2 py-2 rounded-xl border border-b-4 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer ${
                        selected
                          ? "bg-[#00b954] border-[#4ae176] border-b-[#005321] text-[#002109]"
                          : "bg-secondary border-border border-b-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span>{tx(item.en, item.es)}</span>
                      <span>{item.emoji}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom Action Cluster */}
            <div className="w-full flex flex-col items-center gap-2.5 relative z-10">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="w-full min-h-[48px] py-3.5 px-6 rounded-xl bg-primary text-primary-foreground font-extrabold text-sm tracking-wide border-b-4 border-neutral-400 active:translate-y-0.5 active:border-b-0 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{tx("FINISH & COLLECT BANANAS", "TERMINAR Y COBRAR PLÁTANOS")}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>

              <div className="flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={() => setShowVictory(false)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
                >
                  {tx("Review Sets", "Revisar Series")}
                </button>
                {confirmReset ? (
                  <span className="inline-flex items-center gap-2 text-xs">
                    <span className="text-destructive font-semibold">
                      {tx(
                        `Delete ${totalSetsDone} logged sets?`,
                        `¿Borrar ${totalSetsDone} series de hoy?`
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        resetWorkoutSession();
                        setConfirmReset(false);
                        setShowVictory(false);
                      }}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg bg-destructive text-destructive-foreground font-bold cursor-pointer"
                    >
                      {tx("Delete & Reset", "Borrar")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="min-h-[36px] px-2 py-1 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {tx("Cancel", "No")}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>{tx("Reset Session", "Reiniciar Sesión")}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* SCREEN B: GUIDED DUOLINGO WORKOUT LESSON PLAYER */
          <div className="flex flex-col flex-1 min-h-0 min-w-0 w-full overflow-hidden">
            {/* Pinned Top Progress Header */}
            <div className="px-3.5 py-2.5 border-b border-border bg-card flex items-center gap-2.5 shrink-0 min-w-0">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={tx("Exit workout player", "Salir de sesión")}
                className="w-10 h-10 rounded-full flex items-center justify-center text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer shrink-0 touch-manipulation select-none"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex-1 space-y-1 min-w-0">
                <div className="h-2.5 w-full rounded-full bg-secondary overflow-hidden border border-border">
                  <div
                    className="h-full bg-[#00b954] transition-[width] duration-300 ease-out rounded-full"
                    style={{ width: `${Math.max(8, progressPct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground tabular-nums">
                  <span>
                    {tx("Ex.", "Ej.")} {exerciseIdx + 1}/{Math.max(1, prescriptions.length)} ·{" "}
                    {tx("Set", "Serie")} {Math.min(loggedSetsForCurrent + 1, currentRx?.sets || 1)}/
                    {currentRx?.sets || 1}
                  </span>
                  <span>
                    {mainSetsDone}/{plannedSets} {tx("done", "listas")}
                  </span>
                </div>
              </div>

              {restSeconds > 0 ? (
                <button
                  type="button"
                  onClick={clearRestTimer}
                  className="min-h-[38px] px-2.5 py-1 rounded-full bg-warning/15 border border-warning/40 text-warning text-xs font-mono font-bold flex items-center gap-1 shrink-0 cursor-pointer touch-manipulation select-none"
                  title={tx("Tap to skip rest", "Toca para saltar descanso")}
                >
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="tabular-nums">{restSeconds}s</span>
                </button>
              ) : (
                currentRx && (
                  <button
                    type="button"
                    onClick={() => setDetailOpen(true)}
                    className="min-h-[38px] px-2.5 py-1 rounded-full bg-secondary border border-border text-foreground hover:bg-secondary/80 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer touch-manipulation select-none"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tx("Guide", "Guía")}</span>
                  </button>
                )
              )}
            </div>

            {/* Scrollable Compact Focus Area (Fits clean on mobile with zero bleed) */}
            {currentRx && (
              <div className="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain p-3 sm:p-4 space-y-2.5">
                {/* Bounded Exercise Pill Strip */}
                <div className="flex items-center gap-1.5 w-full min-w-0 overflow-x-auto no-scrollbar pb-0.5">
                  {prescriptions.map((rx, idx) => {
                    const rxLogged = session.sets.filter((s) => doesSetMatchPrescription(s, rx)).length;
                    const rxDone = rxLogged >= rx.sets;
                    const rxSec = getPrescriptionSection(rx);
                    const rxSkippedOpt = allMainComplete && rxSec !== "main" && rxLogged === 0;
                    const active = idx === exerciseIdx;
                    return (
                      <button
                        key={rx.id}
                        type="button"
                        onClick={() => {
                          setExerciseIdx(idx);
                          setPraiseMessage(null);
                        }}
                        className={`max-w-[180px] px-2.5 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap border flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors touch-manipulation select-none ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : rxDone
                              ? "bg-[#00b954]/15 text-emerald-500 border-[#00b954]/40"
                              : rxSkippedOpt
                                ? "bg-secondary/50 text-muted-foreground/80 border-border/60"
                                : "bg-secondary text-muted-foreground border-border hover:text-foreground"
                        }`}
                      >
                        {rxDone && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                        {rxSec !== "main" && (
                          <span
                            className={`text-[9px] font-mono uppercase px-1 rounded ${
                              active ? "bg-primary-foreground/20" : "bg-background/70"
                            }`}
                          >
                            {rxSec === "warmup" ? "W" : "A"}
                          </span>
                        )}
                        <span className="truncate">
                          {idx + 1}. {rx.exerciseName}
                        </span>
                        <span className="text-[10px] font-mono opacity-75 shrink-0 tabular-nums">
                          {rxSkippedOpt
                            ? tx("Opt", "Opc")
                            : `${Math.min(rxLogged, rx.sets)}/${rx.sets}`}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Compact Exercise Header + Set Dots */}
                <div className="rounded-2xl border border-border bg-card p-3 space-y-2.5 min-w-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setDetailOpen(true)}
                      className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl bg-secondary border border-border overflow-hidden shrink-0 flex items-center justify-center p-1 cursor-pointer hover:border-warning/60 touch-manipulation"
                      title={tx("View 2-pose guide", "Ver guía de 2 poses")}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={currentRx.exerciseName}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <Dumbbell className="w-6 h-6 text-muted-foreground" aria-hidden="true" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={`text-[10px] font-bold uppercase tracking-wider ${currentSectionMeta.badgeClass}`}
                        >
                          {tx(currentSectionMeta.labelEn, currentSectionMeta.labelEs)}
                        </Badge>
                        {dayFocusMeta && (
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-semibold ${dayFocusMeta.badgeClass}`}
                          >
                            {tx(dayFocusMeta.labelEn, dayFocusMeta.labelEs)}
                          </Badge>
                        )}
                        <Badge
                          variant="outline"
                          className="text-[10px] font-mono text-warning border-warning/40 bg-warning/10"
                        >
                          {tx("Target", "Plan")}:{" "}
                          {formatPrescriptionTarget(currentRx, currentExercise, locale)}
                        </Badge>
                        {currentRx.targetRpe && (
                          <Badge variant="secondary" className="text-[10px] font-mono">
                            RPE {currentRx.targetRpe}
                          </Badge>
                        )}
                      </div>
                      {isOptionalSection && (
                        <p className="text-[10px] font-semibold text-muted-foreground">
                          {tx("Optional • No XP / PR (saved to history)", "Opcional • Sin XP / PR (se guarda en historial)")}
                        </p>
                      )}
                      <h3 className="text-sm sm:text-base font-extrabold text-foreground leading-snug line-clamp-2">
                        {currentRx.exerciseName}
                      </h3>
                      {currentRx.notes && (
                        <p className="text-[11px] text-muted-foreground line-clamp-1">
                          {currentRx.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Visual Set Progress Dots + Swap Trigger */}
                  <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      {Array.from({ length: currentRx.sets }, (_, i) => {
                        const loggedSet = currentExerciseSets[i];
                        const isDone = Boolean(loggedSet);
                        const isCurrent = !isDone && i === loggedSetsForCurrent;
                        return (
                          <span
                            key={i}
                            className={`h-6 min-w-[26px] px-1.5 rounded-full text-[10px] font-mono font-bold inline-flex items-center justify-center gap-1 border tabular-nums ${
                              isDone
                                ? "bg-[#00b954]/20 border-[#4ae176]/50 text-emerald-700 dark:text-[#4ae176]"
                                : isCurrent
                                  ? "bg-warning/15 border-warning text-warning"
                                  : "bg-secondary/60 border-border text-muted-foreground"
                            }`}
                          >
                            {isDone ? (
                              <>
                                <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />
                                <span>
                                  {isCardio
                                    ? `${loggedSet.completedMinutes || loggedSet.completedReps}m`
                                    : isIso
                                      ? `${loggedSet.completedReps}s`
                                      : loggedSet.completedWeightKg > 0
                                        ? `${loggedSet.completedWeightKg}×${loggedSet.completedReps}`
                                        : `${loggedSet.completedReps}`}
                                </span>
                              </>
                            ) : (
                              i + 1
                            )}
                          </span>
                        );
                      })}
                    </div>

                    {onOpenFullLogger && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onOpenFullLogger(currentRx.exerciseId);
                        }}
                        className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline shrink-0 cursor-pointer py-1 touch-manipulation"
                      >
                        {tx("Swap / 708 Lib", "Cambiar")}
                      </button>
                    )}
                  </div>
                </div>

                {/* Compact Adaptive Steppers with Tap-to-Type 16px Inputs */}
                {isCardio ? (
                  <div className="grid grid-cols-2 gap-2.5 min-w-0">
                    <CompactMetricStepper
                      label={tx("Distance (km)", "Distancia (km)")}
                      value={distanceKm}
                      onChange={setDistanceKm}
                      step={0.5}
                      min={0}
                      allowDecimal
                      emptyFallbackValue={0}
                      minusLabel={tx("Decrease distance", "Reducir distancia")}
                      plusLabel={tx("Increase distance", "Aumentar distancia")}
                      onEnter={handleLogCurrentSet}
                    />
                    <CompactMetricStepper
                      label={tx("Minutes", "Minutos")}
                      value={minutes}
                      onChange={setMinutes}
                      step={5}
                      min={1}
                      emptyFallbackValue={1}
                      minusLabel={tx("Decrease minutes", "Reducir minutos")}
                      plusLabel={tx("Increase minutes", "Aumentar minutos")}
                      onEnter={handleLogCurrentSet}
                    />
                  </div>
                ) : isIso ? (
                  <div className="grid grid-cols-2 gap-2.5 min-w-0">
                    {usesLoad && (
                      <CompactMetricStepper
                        label={tx("Load (kg)", "Carga (kg)")}
                        value={weightKg}
                        onChange={setWeightKg}
                        step={2.5}
                        min={0}
                        allowDecimal
                        emptyFallbackValue={0}
                        minusText="-2.5"
                        plusText="+2.5"
                        minusLabel={tx("Decrease weight by 2.5 kg", "Restar 2.5 kg")}
                        plusLabel={tx("Increase weight by 2.5 kg", "Sumar 2.5 kg")}
                        onEnter={handleLogCurrentSet}
                      />
                    )}
                    <CompactMetricStepper
                      label={tx("Hold (sec)", "Tiempo (seg)")}
                      value={holdSeconds}
                      onChange={setHoldSeconds}
                      step={5}
                      min={5}
                      emptyFallbackValue={30}
                      minusText="-5s"
                      plusText="+5s"
                      minusLabel={tx("Decrease hold seconds", "Reducir segundos")}
                      plusLabel={tx("Increase hold seconds", "Aumentar segundos")}
                      hint={currentRx.repTarget || "45s"}
                      quickChip={
                        holdSeconds !== 45
                          ? { label: "45s", onClick: () => setHoldSeconds(45) }
                          : { label: "60s", onClick: () => setHoldSeconds(60) }
                      }
                      className={usesLoad ? "" : "col-span-2"}
                      onEnter={handleLogCurrentSet}
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 min-w-0">
                    {(!isBw || showBwExtraLoad) && (
                      <CompactMetricStepper
                        label={isBw ? tx("Extra (kg)", "Extra (kg)") : tx("Load (kg)", "Carga (kg)")}
                        value={weightKg}
                        onChange={setWeightKg}
                        step={2.5}
                        min={0}
                        allowDecimal
                        emptyFallbackValue={0}
                        minusText="-2.5"
                        plusText="+2.5"
                        minusLabel={tx("Decrease weight by 2.5 kg", "Restar 2.5 kg")}
                        plusLabel={tx("Increase weight by 2.5 kg", "Sumar 2.5 kg")}
                        quickChip={
                          isBw
                            ? {
                                label: tx("No Weight", "Sin Peso"),
                                onClick: () => {
                                  setWeightKg(0);
                                  setShowBwExtraLoad(false);
                                },
                              }
                            : currentRx.targetLoadKg && weightKg !== currentRx.targetLoadKg
                              ? {
                                  label: `${currentRx.targetLoadKg}kg`,
                                  onClick: () => setWeightKg(currentRx.targetLoadKg!),
                                }
                              : undefined
                        }
                        onEnter={handleLogCurrentSet}
                      />
                    )}

                    <CompactMetricStepper
                      label={tx("Reps", "Reps")}
                      value={reps}
                      onChange={setReps}
                      step={1}
                      min={1}
                      emptyFallbackValue={1}
                      minusLabel={tx("Decrease reps", "Reducir reps")}
                      plusLabel={tx("Increase reps", "Aumentar reps")}
                      hint={isBw ? undefined : `${currentRx.repTarget}`}
                      quickChip={
                        isBw && !showBwExtraLoad
                          ? {
                              label: tx("+ Add Weight", "+ Añadir Peso"),
                              onClick: () => setShowBwExtraLoad(true),
                            }
                          : undefined
                      }
                      className={isBw && !showBwExtraLoad ? "col-span-2" : ""}
                      onEnter={handleLogCurrentSet}
                    />
                  </div>
                )}

                {/* Inline 1-Tap Effort RPE Selector */}
                <div className="px-3 py-2 rounded-xl bg-card border border-border flex items-center justify-between gap-2 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground shrink-0">
                    RPE
                  </span>
                  <div className="flex items-center gap-1.5" role="radiogroup" aria-label="RPE">
                    {[6, 7, 8, 9, 10].map((val) => {
                      const active = rpe === val;
                      return (
                        <button
                          key={val}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setRpe(val)}
                          className={`w-9 h-8 rounded-lg font-mono text-xs font-bold border transition-colors cursor-pointer touch-manipulation select-none ${
                            active
                              ? "bg-[#00b954] border-[#4ae176] text-[#002109]"
                              : "bg-secondary border-border text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Pinned Frictionless Action Tray (1-Tap Continuous Logging + Quick Shortcuts) */}
            {currentRx && (
              <div className="p-3 border-t border-border bg-card/95 backdrop-blur-sm shrink-0 space-y-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {praiseMessage && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#00b954]/15 border border-[#00b954]/40">
                    <div className="flex items-center gap-1.5 text-emerald-700 dark:text-[#4ae176] font-bold text-xs min-w-0">
                      <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{praiseMessage}</span>
                    </div>
                    {lastLoggedIds && (
                      <button
                        type="button"
                        onClick={handleUndoLast}
                        className="px-2 py-1 rounded-lg bg-background/60 text-xs font-bold text-foreground hover:bg-background underline cursor-pointer shrink-0 touch-manipulation select-none"
                      >
                        {tx("Undo", "Deshacer")}
                      </button>
                    )}
                  </div>
                )}

                {loggedSetsForCurrent < currentRx.sets ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleLogCurrentSet}
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60 touch-manipulation select-none"
                    >
                      <Check className="w-4 h-4 stroke-[3] shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        {tx("LOG SET", "SERIE")} {loggedSetsForCurrent + 1}/{currentRx.sets} ·{" "}
                        {formatLiveSummary()}
                      </span>
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      {isOptionalSection ? (
                        <button
                          type="button"
                          onClick={handleSkipOptionalSection}
                          className="min-h-[40px] px-2.5 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-bold text-xs border border-border transition-colors cursor-pointer flex items-center justify-center gap-1 touch-manipulation select-none"
                        >
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {tx(
                              `Skip ${currentSectionMeta.shortEn}`,
                              `Saltar ${currentSectionMeta.shortEs}`
                            )}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleCompleteExercisePlanned}
                          title={tx(
                            "Log all remaining sets of this exercise with current weight and reps",
                            "Guardar las series restantes con el peso y reps actuales"
                          )}
                          className="min-h-[40px] px-2.5 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-emerald-700 dark:text-[#4ae176] font-bold text-xs border border-border transition-colors cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60 touch-manipulation select-none"
                        >
                          <Zap className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {tx(
                              `Finish Ex. (${currentRx.sets - loggedSetsForCurrent})`,
                              `Completar (${currentRx.sets - loggedSetsForCurrent})`
                            )}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleDoneWholeSessionPlanned}
                        title={tx(
                          "Mark Main Set exercises completed as planned (skips optional warm-up & activation)",
                          "Marcar bloque principal según plan (omite calentamiento y activación)"
                        )}
                        className="min-h-[40px] px-2.5 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-semibold text-xs border border-border transition-colors cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60 touch-manipulation select-none"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{tx("Done Main Set", "Fin Principal")}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {nextUnfinishedIdx >= 0 ? (
                      <button
                        type="button"
                        onClick={handleContinueAfterPraise}
                        className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer flex items-center justify-center gap-2 touch-manipulation select-none"
                      >
                        <span className="truncate">
                          {tx("Next:", "Siguiente:")} {nextUnfinishedIdx + 1}.{" "}
                          {prescriptions[nextUnfinishedIdx].exerciseName}
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleContinueAfterPraise}
                        className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer flex items-center justify-center gap-2 touch-manipulation select-none"
                      >
                        <Award className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{tx("Finish Workout & Collect XP", "Finalizar Entreno")}</span>
                      </button>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleLogCurrentSet}
                        className="min-h-[40px] px-2.5 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-bold text-xs border border-border transition-colors cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60 touch-manipulation select-none"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{tx("Bonus Set", "Serie Extra")}</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleDoneWholeSessionPlanned}
                        className="min-h-[40px] px-2.5 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-semibold text-xs border border-border transition-colors cursor-pointer flex items-center justify-center gap-1 disabled:opacity-60 touch-manipulation select-none"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{tx("Done Session", "Fin Sesión")}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </DialogContent>

      {currentRx && (
        <ExerciseDetailModal
          exerciseId={currentRx.exerciseId}
          exerciseName={currentRx.exerciseName}
          open={detailOpen}
          onOpenChange={setDetailOpen}
        />
      )}
    </Dialog>
  );
}
