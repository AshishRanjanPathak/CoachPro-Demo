"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import { resolveExerciseThumbnail } from "@/lib/exercises";
import {
  addCompanionXp,
  loadCompanionState,
  resolveDisplayStage,
} from "@/lib/companion";
import { soundController } from "@/lib/audio";
import { triggerOptimizedConfetti } from "@/lib/performance";
import { useLanguage } from "@/lib/i18n";
import { BonoboAvatar } from "@/components/companion/BonoboAvatar";
import { ExerciseDetailModal } from "@/components/exercise/ExerciseDetailModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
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
  Trophy,
  X,
} from "lucide-react";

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

  const { session, prescriptions, plannedSets } = resolveActiveSessionContext(state);
  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const [companion, setCompanion] = useState(loadCompanionState);

  // Determine current unfinished exercise index
  const defaultIdx = useMemo(() => {
    const idx = prescriptions.findIndex((rx) => {
      const done = session.sets.filter((s) => s.exerciseId === rx.exerciseId).length;
      return done < rx.sets;
    });
    return idx >= 0 ? idx : 0;
  }, [prescriptions, session.sets]);

  const [exerciseIdx, setExerciseIdx] = useState<number>(defaultIdx);
  const [weightKg, setWeightKg] = useState<number>(100);
  const [reps, setReps] = useState<number>(5);
  const [minutes, setMinutes] = useState<number>(20);
  const [distanceKm, setDistanceKm] = useState<number>(2.0);
  const [rpe, setRpe] = useState<number>(8);
  const [restSeconds, setRestSeconds] = useState<number>(0);

  const [lastLoggedIds, setLastLoggedIds] = useState<string[] | null>(null);
  const [praiseMessage, setPraiseMessage] = useState<string | null>(null);
  const [sessionXpEarned, setSessionXpEarned] = useState<number>(0);
  const [showVictory, setShowVictory] = useState<boolean>(startInVictory);
  const [effortSent, setEffortSent] = useState<"easy" | "solid" | "brutal" | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const currentRx = prescriptions[exerciseIdx] || prescriptions[0];
  const currentExercise = useMemo(() => {
    if (!currentRx) return undefined;
    return state.exercises.find(
      (e) =>
        e.id === currentRx.exerciseId ||
        e.name.toLowerCase() === currentRx.exerciseName.toLowerCase()
    );
  }, [state.exercises, currentRx]);

  const trackingMethod = currentExercise?.trackingMethod || "weight_reps";
  const loggedSetsForCurrent = currentRx
    ? session.sets.filter((s) => s.exerciseId === currentRx.exerciseId).length
    : 0;
  const totalSetsDone = session.sets.length;
  const progressPct =
    plannedSets > 0 ? Math.min(100, Math.round((totalSetsDone / plannedSets) * 100)) : 0;

  // Sync companion state & reset view on open
  useEffect(() => {
    if (!open) return;
    setCompanion(loadCompanionState());
    setExerciseIdx(defaultIdx);
    setPraiseMessage(null);
    setLastLoggedIds(null);
    setRestSeconds(0);
    setEffortSent(null);
    setShowVictory(
      startInVictory ||
        (plannedSets > 0 &&
          (session.status === "completed" || session.sets.length >= plannedSets))
    );
  }, [open, startInVictory]);

  // Pre-fill steppers cleanly whenever exercise changes
  useEffect(() => {
    if (!currentRx) return;
    const parsedReps = parseInt(String(currentRx.repTarget || "8"), 10);
    setWeightKg(currentRx.targetLoadKg ?? 0);
    setReps(Number.isFinite(parsedReps) && parsedReps > 0 ? parsedReps : 8);
    setRpe(currentRx.targetRpe || 8);
    setMinutes(currentRx.targetDurationMinutes || 20);
    setDistanceKm(2.0);
  }, [currentRx?.id]);

  // Subtle 1s rest countdown timer between sets
  useEffect(() => {
    if (!open || restSeconds <= 0) return;
    const id = window.setInterval(() => {
      setRestSeconds((prev) => {
        if (prev <= 1) {
          soundController.playPop();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, restSeconds]);

  if (!open) return null;

  const displayedStage = resolveDisplayStage(companion);
  const thumbUrl = currentRx
    ? resolveExerciseThumbnail(currentRx.exerciseId, currentRx.exerciseName)
    : undefined;

  const handleLogCurrentSet = () => {
    if (!currentRx) return;
    const isCardio = trackingMethod === "distance_duration";
    const isIso = trackingMethod === "isometric";
    const isBw = trackingMethod === "bodyweight_reps" || isIso;

    const nextSetNum = loggedSetsForCurrent + 1;
    const created = addWorkoutSets([
      {
        exerciseId: currentRx.exerciseId,
        exerciseName: currentRx.exerciseName,
        setNumber: nextSetNum,
        prescribedWeightKg: currentRx.targetLoadKg,
        prescribedReps: currentRx.repTarget,
        completedWeightKg: isCardio ? distanceKm : isBw && weightKg === 0 ? 0 : weightKg,
        completedReps: isCardio || isIso ? minutes : reps,
        rpe,
        isBodyweightOnly: isBw && weightKg === 0,
        weightUnit: "kg",
      },
    ]);

    soundController.playChime();
    const xpGain = 15;
    addCompanionXp(xpGain, `Logged set: ${currentRx.exerciseName}`);
    setSessionXpEarned((p) => p + xpGain);
    setCompanion(loadCompanionState());
    setLastLoggedIds(created);
    setRestSeconds(isCardio ? 0 : 90);

    const newTotalDone = totalSetsDone + 1;
    const isExerciseFinishedNow = nextSetNum >= currentRx.sets;
    const isWorkoutFinishedNow = plannedSets > 0 && newTotalDone >= plannedSets;

    if (isWorkoutFinishedNow) {
      completeWorkoutSession();
      setCompanion(loadCompanionState());
      soundController.playLevelUp();
      triggerOptimizedConfetti({ particleCount: 45, spread: 70, origin: { y: 0.65 } });
      setShowVictory(true);
      setPraiseMessage(null);
      return;
    }

    setPraiseMessage(
      isExerciseFinishedNow
        ? isEs
          ? `¡${currentRx.exerciseName} completado! +${xpGain} XP`
          : `${currentRx.exerciseName} complete! +${xpGain} XP`
        : isEs
          ? `¡Serie ${nextSetNum}/${currentRx.sets} guardada! +${xpGain} XP`
          : `Clean set ${nextSetNum}/${currentRx.sets} locked! +${xpGain} XP`
    );
  };

  const handleContinueAfterPraise = () => {
    setPraiseMessage(null);
    setLastLoggedIds(null);
    if (!currentRx) return;
    if (loggedSetsForCurrent >= currentRx.sets) {
      const nextIdx = prescriptions.findIndex((rx, i) => {
        if (i === exerciseIdx) return false;
        const done = session.sets.filter((s) => s.exerciseId === rx.exerciseId).length;
        return done < rx.sets;
      });
      if (nextIdx >= 0) {
        setExerciseIdx(nextIdx);
      } else {
        completeWorkoutSession();
        setCompanion(loadCompanionState());
        soundController.playLevelUp();
        triggerOptimizedConfetti({ particleCount: 40, spread: 65, origin: { y: 0.65 } });
        setShowVictory(true);
      }
    }
  };

  const handleUndoLast = () => {
    if (!lastLoggedIds || lastLoggedIds.length === 0) return;
    removeWorkoutSets(lastLoggedIds);
    setLastLoggedIds(null);
    setPraiseMessage(null);
    setRestSeconds(0);
    soundController.playPop();
  };

  const handleCompleteExercisePlanned = () => {
    if (!currentRx) return;
    const remaining = Math.max(0, currentRx.sets - loggedSetsForCurrent);
    if (remaining === 0) {
      handleContinueAfterPraise();
      return;
    }
    const parsedReps = parseInt(String(currentRx.repTarget || "8"), 10);
    const targetReps = Number.isFinite(parsedReps) && parsedReps > 0 ? parsedReps : 8;
    const batch = Array.from({ length: remaining }, (_, idx) => ({
      exerciseId: currentRx.exerciseId,
      exerciseName: currentRx.exerciseName,
      setNumber: loggedSetsForCurrent + idx + 1,
      prescribedWeightKg: currentRx.targetLoadKg,
      prescribedReps: currentRx.repTarget,
      completedWeightKg: currentRx.targetLoadKg ?? 0,
      completedReps: targetReps,
      rpe: currentRx.targetRpe || 8,
      isBodyweightOnly: !currentRx.targetLoadKg,
      weightUnit: "kg" as const,
    }));

    const created = addWorkoutSets(batch);
    const xpGain = remaining * 12;
    addCompanionXp(xpGain, `Completed ${currentRx.exerciseName} as planned`);
    setSessionXpEarned((p) => p + xpGain);
    setCompanion(loadCompanionState());
    setLastLoggedIds(created);
    soundController.playChime();

    if (plannedSets > 0 && totalSetsDone + remaining >= plannedSets) {
      completeWorkoutSession();
      setCompanion(loadCompanionState());
      soundController.playLevelUp();
      triggerOptimizedConfetti({ particleCount: 45, spread: 70, origin: { y: 0.65 } });
      setShowVictory(true);
      return;
    }

    setPraiseMessage(
      isEs
        ? `¡${currentRx.exerciseName} completado según plan! +${xpGain} XP`
        : `${currentRx.exerciseName} logged as planned! +${xpGain} XP`
    );
  };

  const handleDoneWholeSessionPlanned = () => {
    const filled = completeWorkoutAsPrescribed();
    setSessionXpEarned((p) => p + 50);
    setCompanion(loadCompanionState());
    soundController.playLevelUp();
    triggerOptimizedConfetti({ particleCount: 50, spread: 75, origin: { y: 0.65 } });
    if (filled >= 0) {
      setShowVictory(true);
    }
  };

  const handleSendEffortFeedback = (feeling: "easy" | "solid" | "brutal") => {
    setEffortSent(feeling);
    addCheckIn({
      readinessScore: feeling === "easy" ? 9 : feeling === "solid" ? 7 : 5,
      sorenessScore: feeling === "brutal" ? 4 : feeling === "solid" ? 2 : 1,
      fatigueLevel: feeling === "brutal" ? "high" : feeling === "solid" ? "moderate" : "low",
      sleepHours: athlete?.sleepHours || 7.5,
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
        className="w-full max-w-lg max-h-[94dvh] overflow-y-auto bg-background border-border p-0 rounded-2xl shadow-2xl gap-0"
      >
        {showVictory ? (
          /* SCREEN C: DUOLINGO WORKOUT VICTORY CELEBRATION SCREEN */
          <div className="p-5 sm:p-6 flex flex-col items-center text-center space-y-5">
            <div className="w-full flex items-center justify-end">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={tx("Close", "Cerrar")}
                className="w-9 h-9 rounded-full bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <BonoboAvatar
                size={128}
                stage={displayedStage}
                level={companion.level}
                mood="celebrating"
                headwear={companion.equippedHeadwear}
                prop={companion.equippedProp}
                evolveBurst
              />
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-[#00b954] text-[#002109] font-extrabold text-[11px] uppercase tracking-wider shadow-sm whitespace-nowrap">
                {tx("Level", "Nivel")} {companion.level}
              </span>
            </div>

            <div className="space-y-1">
              <h2 className="text-2xl font-extrabold text-foreground tracking-tight flex items-center justify-center gap-2">
                <Trophy className="w-6 h-6 text-warning" aria-hidden="true" />
                <span>{tx("Workout Complete!", "¡Entreno Completado!")}</span>
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {session.dayName || tx("Today's Strength Session", "Sesión de Hoy")}
              </p>
            </div>

            {/* 3 Duolingo Summary Stat Cards */}
            <div className="grid grid-cols-3 gap-2.5 w-full">
              <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 space-y-0.5">
                <p className="text-[10px] font-bold uppercase text-warning">
                  {tx("Total XP", "XP Ganado")}
                </p>
                <p className="text-lg sm:text-xl font-extrabold font-mono text-foreground tabular-nums">
                  +{displayedVictoryXp}
                </p>
              </div>
              <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 space-y-0.5">
                <p className="text-[10px] font-bold uppercase text-warning">
                  {tx("Bananas", "Plátanos")}
                </p>
                <p className="text-lg sm:text-xl font-extrabold font-mono text-foreground tabular-nums">
                  +{displayedVictoryBananas} 🍌
                </p>
              </div>
              <div className="rounded-xl border border-[#00b954]/40 bg-[#00b954]/10 p-3 space-y-0.5">
                <p className="text-[10px] font-bold uppercase text-emerald-400">
                  {tx("Streak", "Racha")}
                </p>
                <p className="text-lg sm:text-xl font-extrabold font-mono text-foreground tabular-nums flex items-center justify-center gap-1">
                  <span>{athlete?.currentStreakDays || 1}d</span>
                  <Flame className="w-4 h-4 text-warning fill-warning" aria-hidden="true" />
                </p>
              </div>
            </div>

            {/* 1-Tap Coach Effort Rating */}
            <div className="w-full rounded-xl border border-border bg-card p-3.5 space-y-2.5 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-foreground">
                  {tx("How tough was today's session?", "¿Qué tan duro fue hoy?")}
                </span>
                <span className="text-[10px] font-mono text-muted-foreground">
                  {tx("Sent to Coach Sarah", "Para Sarah")}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "easy", emoji: "😌", en: "Easy", es: "Fácil" },
                    { id: "solid", emoji: "💪", en: "Solid", es: "Sólido" },
                    { id: "brutal", emoji: "🔥", en: "Brutal", es: "Duro" },
                  ] as const
                ).map((item) => {
                  const selected = effortSent === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSendEffortFeedback(item.id)}
                      className={`min-h-[48px] rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        selected
                          ? "bg-[#00b954] text-[#002109] border-[#005321]"
                          : "bg-secondary/70 border-border text-foreground hover:bg-secondary"
                      }`}
                    >
                      <span>{item.emoji}</span>
                      <span>{tx(item.en, item.es)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="w-full flex flex-col sm:flex-row gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  resetWorkoutSession();
                  setShowVictory(false);
                }}
                className="min-h-[48px] sm:w-auto px-4 rounded-xl text-xs font-semibold gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tx("Reset Session", "Reiniciar")}</span>
              </Button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>{tx("Finish & Collect Rewards", "Terminar y Cobrar")}</span>
              </button>
            </div>
          </div>
        ) : (
          /* SCREEN B: GUIDED DUOLINGO WORKOUT LESSON PLAYER */
          <div className="flex flex-col">
            {/* Top Progress Header */}
            <div className="px-4 py-3.5 border-b border-border bg-card flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={tx("Exit workout player", "Salir de sesión")}
                className="w-9 h-9 rounded-full flex items-center justify-center text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex-1 space-y-1 min-w-0">
                <div className="h-3 w-full rounded-full bg-secondary overflow-hidden border border-border">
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
                    {totalSetsDone}/{plannedSets} {tx("total", "total")}
                  </span>
                </div>
              </div>

              {restSeconds > 0 ? (
                <button
                  type="button"
                  onClick={() => setRestSeconds(0)}
                  className="px-2.5 py-1.5 rounded-full bg-warning/15 border border-warning/40 text-warning text-xs font-mono font-bold flex items-center gap-1 shrink-0 cursor-pointer"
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
                    className="px-2.5 py-1.5 rounded-full bg-secondary border border-border text-foreground hover:bg-secondary/80 text-xs font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tx("Guide", "Guía")}</span>
                  </button>
                )
              )}
            </div>

            {/* Center Exercise Focus Area */}
            {currentRx && (
              <div className="p-4 sm:p-5 space-y-4">
                {/* Exercise Pill Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {prescriptions.map((rx, idx) => {
                    const rxDone =
                      session.sets.filter((s) => s.exerciseId === rx.exerciseId).length >= rx.sets;
                    const active = idx === exerciseIdx;
                    return (
                      <button
                        key={rx.id}
                        type="button"
                        onClick={() => {
                          setExerciseIdx(idx);
                          setPraiseMessage(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap border flex items-center gap-1 cursor-pointer shrink-0 transition-colors ${
                          active
                            ? "bg-primary text-primary-foreground border-primary"
                            : rxDone
                              ? "bg-[#00b954]/15 text-emerald-400 border-[#00b954]/40"
                              : "bg-secondary text-muted-foreground border-border hover:text-foreground"
                        }`}
                      >
                        {rxDone && <Check className="w-3 h-3" aria-hidden="true" />}
                        <span>{idx + 1}. {rx.exerciseName}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Illustration + Barnaby Cue Card */}
                <div className="rounded-2xl border border-border bg-card p-3.5 flex items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => setDetailOpen(true)}
                    className="w-20 h-20 rounded-xl bg-secondary border border-border overflow-hidden shrink-0 flex items-center justify-center p-1 cursor-pointer hover:border-warning/60"
                    title={tx("View 2-pose guide", "Ver guía de 2 poses")}
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={currentRx.exerciseName}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <Dumbbell className="w-7 h-7 text-muted-foreground" aria-hidden="true" />
                    )}
                  </button>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="text-[10px] font-mono text-warning border-warning/40 bg-warning/10">
                        {tx("Target", "Objetivo")}: {currentRx.sets}×{currentRx.repTarget}
                        {currentRx.targetLoadKg ? ` @ ${currentRx.targetLoadKg}kg` : ""}
                      </Badge>
                      {currentRx.targetRpe && (
                        <Badge variant="secondary" className="text-[10px] font-mono">
                          RPE {currentRx.targetRpe}
                        </Badge>
                      )}
                    </div>
                    <h3 className="text-base sm:text-lg font-extrabold text-foreground leading-tight">
                      {currentRx.exerciseName}
                    </h3>
                    {currentRx.notes && (
                      <p className="text-xs text-muted-foreground line-clamp-2">{currentRx.notes}</p>
                    )}
                  </div>
                </div>

                {/* Barnaby Encouragement */}
                <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-secondary/50 border border-border">
                  <BonoboAvatar
                    size={36}
                    stage={displayedStage}
                    mood="focused"
                    headwear={companion.equippedHeadwear}
                    prop={companion.equippedProp}
                  />
                  <p className="text-xs text-foreground leading-snug">
                    {isEs
                      ? `Ajusta con + / - o toca Registrar Serie. Llevas ${loggedSetsForCurrent} de ${currentRx.sets} series.`
                      : `Adjust with +/- steppers or tap Log Set. You're on set ${loggedSetsForCurrent + 1} of ${currentRx.sets}.`}
                  </p>
                </div>

                {/* Tactile Zero-Typing Steppers (Senior & Tired-Hand Friendly!) */}
                {trackingMethod === "distance_duration" ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-border bg-card p-3 space-y-2 text-center">
                      <span className="text-[11px] font-bold uppercase text-muted-foreground">
                        {tx("Distance (km)", "Distancia (km)")}
                      </span>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setDistanceKm((d) => Math.max(0.2, Math.round((d - 0.5) * 10) / 10))}
                          className="w-11 h-11 rounded-xl bg-secondary border border-border flex items-center justify-center font-bold cursor-pointer active:translate-y-0.5"
                          aria-label="Decrease distance"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-xl font-extrabold font-mono tabular-nums">{distanceKm}</span>
                        <button
                          type="button"
                          onClick={() => setDistanceKm((d) => Math.round((d + 0.5) * 10) / 10)}
                          className="w-11 h-11 rounded-xl bg-secondary border border-border flex items-center justify-center font-bold cursor-pointer active:translate-y-0.5"
                          aria-label="Increase distance"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="rounded-xl border border-border bg-card p-3 space-y-2 text-center">
                      <span className="text-[11px] font-bold uppercase text-muted-foreground">
                        {tx("Minutes", "Minutos")}
                      </span>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setMinutes((m) => Math.max(1, m - 5))}
                          className="w-11 h-11 rounded-xl bg-secondary border border-border flex items-center justify-center font-bold cursor-pointer active:translate-y-0.5"
                          aria-label="Decrease minutes"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-xl font-extrabold font-mono tabular-nums">{minutes}</span>
                        <button
                          type="button"
                          onClick={() => setMinutes((m) => m + 5)}
                          className="w-11 h-11 rounded-xl bg-secondary border border-border flex items-center justify-center font-bold cursor-pointer active:translate-y-0.5"
                          aria-label="Increase minutes"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {trackingMethod !== "isometric" && (
                      <div className="rounded-xl border border-border bg-card p-3.5 space-y-2 text-center">
                        <span className="text-[11px] font-bold uppercase text-muted-foreground block">
                          {tx("Load (kg)", "Carga (kg)")}
                        </span>
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setWeightKg((w) => Math.max(0, Math.round((w - 2.5) * 10) / 10))}
                            className="min-w-[52px] min-h-[48px] px-2.5 rounded-xl bg-secondary border border-border hover:bg-secondary/80 text-xs font-bold cursor-pointer active:translate-y-0.5"
                          >
                            -2.5
                          </button>
                          <span className="text-2xl font-extrabold font-mono text-foreground tabular-nums">
                            {weightKg === 0 ? tx("BW", "PC") : weightKg}
                          </span>
                          <button
                            type="button"
                            onClick={() => setWeightKg((w) => Math.round((w + 2.5) * 10) / 10)}
                            className="min-w-[52px] min-h-[48px] px-2.5 rounded-xl bg-secondary border border-border hover:bg-secondary/80 text-xs font-bold cursor-pointer active:translate-y-0.5"
                          >
                            +2.5
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="rounded-xl border border-border bg-card p-3.5 space-y-2 text-center">
                      <span className="text-[11px] font-bold uppercase text-muted-foreground block">
                        {trackingMethod === "isometric" ? tx("Hold (sec/min)", "Tiempo") : tx("Reps", "Repeticiones")}
                      </span>
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setReps((r) => Math.max(1, r - 1))}
                          className="min-w-[52px] min-h-[48px] rounded-xl bg-secondary border border-border hover:bg-secondary/80 flex items-center justify-center font-bold cursor-pointer active:translate-y-0.5"
                          aria-label="Decrease reps"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <span className="text-2xl font-extrabold font-mono text-foreground tabular-nums">
                          {reps}
                        </span>
                        <button
                          type="button"
                          onClick={() => setReps((r) => r + 1)}
                          className="min-w-[52px] min-h-[48px] rounded-xl bg-secondary border border-border hover:bg-secondary/80 flex items-center justify-center font-bold cursor-pointer active:translate-y-0.5"
                          aria-label="Increase reps"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Quick Utility Links */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
                  <button
                    type="button"
                    onClick={handleCompleteExercisePlanned}
                    className="font-semibold text-emerald-500 dark:text-[#4ae176] hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tx("Complete exercise as planned", "Completar ejercicio según plan")}</span>
                  </button>
                  {onOpenFullLogger && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        onOpenFullLogger(currentRx.exerciseId);
                      }}
                      className="text-muted-foreground hover:text-foreground hover:underline cursor-pointer"
                    >
                      {tx("Swap / Search 708 exercises", "Cambiar / Buscar 708 ejercicios")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Bottom Duolingo Feedback / CTA Tray */}
            <div
              className={`p-4 border-t transition-colors ${
                praiseMessage
                  ? "bg-[#00b954]/15 border-[#00b954]/40"
                  : "bg-card border-border"
              }`}
            >
              {praiseMessage ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-emerald-500 dark:text-[#4ae176] font-bold text-sm">
                      <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{praiseMessage}</span>
                    </div>
                    {lastLoggedIds && (
                      <button
                        type="button"
                        onClick={handleUndoLast}
                        className="text-xs font-semibold text-muted-foreground hover:text-foreground underline cursor-pointer shrink-0"
                      >
                        {tx("Undo", "Deshacer")}
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleContinueAfterPraise}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer"
                  >
                    {tx("CONTINUE", "CONTINUAR")}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleLogCurrentSet}
                    className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#00b954] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                    <span>{tx("LOG SET", "REGISTRAR SERIE")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDoneWholeSessionPlanned}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-semibold text-xs border border-border transition-colors cursor-pointer"
                  >
                    {tx("Too tired? Mark Whole Session Done as Planned", "¿Cansado? Marcar Toda la Sesión Según Plan")}
                  </button>
                </div>
              )}
            </div>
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
