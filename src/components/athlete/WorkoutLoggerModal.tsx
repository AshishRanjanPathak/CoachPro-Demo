"use client";

import React, { useState, useEffect, useId, useRef } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveSessionContext } from "@/lib/store";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumericField } from "@/components/shared/NumericField";
import { Badge } from "@/components/ui/badge";
import {
  Plus,
  Minus,
  CheckCircle2,
  Sparkles,
  Trophy,
  ArrowRight,
  ArrowLeft,
  Dumbbell,
  Timer,
  Zap,
  RotateCcw,
  Search,
  Check,
  Flame,
  Info,
  Clock,
  Activity,
  Layers,
  ChevronRight,
  X,
  Eye
} from "lucide-react";
import { triggerOptimizedConfetti } from "@/lib/performance";
import { Exercise, ExercisePrescription, WorkoutSet } from "@/types";
import {
  getExerciseIndex,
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
  isXpEligibleSet,
} from "@/lib/programSections";
import { ExerciseDetailModal } from "@/components/exercise/ExerciseDetailModal";
import { addCompanionXp, recordGrantedXpForSets } from "@/lib/companion";
import { clearFormDraft, readFormDraft, writeFormDraft } from "@/lib/formDraft";
import { useScreenWakeLock } from "@/lib/wakeLock";
import { useVisualViewportModalBox } from "@/lib/useVisualViewportModalBox";
import { useLanguage } from "@/lib/i18n";
import { useWeightUnit } from "@/lib/useWeightUnit";

const WORKOUT_LOGGER_DRAFT_KEY = "coachpro_draft_workout_logger_v1";

interface WorkoutLoggerDraft {
  mode: "quick_set" | "batch";
  step: 1 | 2 | 3 | 4 | 5 | 6;
  selectedExId: string;
  isCustomMode: boolean;
  customExerciseName: string;
  weight: number;
  weightUnit: "kg" | "lbs";
  isWeightSkipped: boolean;
  reps: number;
  minutes: number;
  seconds: number;
  distanceKm: number;
  setsCount: number;
  rpe: number;
  isCustomizingSets: boolean;
  customSets: SetCustomization[];
}

export interface WorkoutLoggerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialExerciseId?: string;
  initialMode?: "quick_set" | "batch";
}

interface SetCustomization {
  setNumber: number;
  weight: number;
  reps: number;
  minutes?: number;
  distanceKm?: number;
}

export function WorkoutLoggerModal({
  open,
  onOpenChange,
  initialExerciseId,
  initialMode = "batch"
}: WorkoutLoggerModalProps) {
  const { state, currentUser, addWorkoutSets, removeWorkoutSets, completeWorkoutSession } = useAuth();
  const { locale, isEs, tx } = useLanguage();
  const { session, prescriptions } = resolveActiveSessionContext(state);
  const exercises = state.exercises || [];
  const repDbIndex = React.useMemo(() => getExerciseIndex(), []);

  // Active Mode: 'quick_set' (fast single-set logging for individual card) or 'batch' (guided wizard)
  const [mode, setMode] = useState<"quick_set" | "batch">(initialMode);

  // Wizard Steps in batch mode:
  // 1 = Select Exercise
  // 2 = Weight
  // 3 = Repetitions / Duration / Distance
  // 4 = Number of Sets
  // 5 = Review and Confirm
  // 6 = Success Confirmation
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);

  // Selected exercise state
  const [selectedExId, setSelectedExId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [customExerciseName, setCustomExerciseName] = useState("");
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [showTechniqueGuide, setShowTechniqueGuide] = useState(false);
  const viewportBox = useVisualViewportModalBox(open);

  // Logging values
  const [weight, setWeight] = useState<number>(0);
  const [weightUnit, setWeightUnit] = useWeightUnit(currentUser?.id);
  const [isWeightSkipped, setIsWeightSkipped] = useState<boolean>(false);
  const [reps, setReps] = useState<number>(10);
  const [minutes, setMinutes] = useState<number>(1);
  const [seconds, setSeconds] = useState<number>(0);
  const [distanceKm, setDistanceKm] = useState<number>(1.0);
  const [setsCount, setSetsCount] = useState<number>(3);
  const [rpe, setRpe] = useState<number>(8);

  // Advanced set customization
  const [isCustomizingSets, setIsCustomizingSets] = useState(false);
  const [customSets, setCustomSets] = useState<SetCustomization[]>([]);

  // Submission & feedback state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [lastLoggedSetIds, setLastLoggedSetIds] = useState<string[]>([]);
  const [lastLoggedSummary, setLastLoggedSummary] = useState<{
    exerciseName: string;
    weight: number;
    reps: number;
    sets: number;
    minutes?: number;
    isBodyweight?: boolean;
    isTimed?: boolean;
  } | null>(null);
  const [isPrAchieved, setIsPrAchieved] = useState(false);
  const [undoStatusMessage, setUndoStatusMessage] = useState<string | null>(null);

  // Accessible unique IDs
  const searchInputId = useId();
  const weightInputId = useId();
  const repsInputId = useId();
  const setsInputId = useId();
  const durationInputId = useId();

  // Find active prescription and exercise object (across seed + 708 RepDB exercises)
  const activeRx: ExercisePrescription | undefined = prescriptions.find(p => p.exerciseId === selectedExId);
  // General Quick Log (no initialExerciseId) retains full XP & PR behavior.
  // Launching directly from a prescribed Warm-up / Activation card stays optional (no XP / PR).
  const isPrescribedOptional = Boolean(
    initialExerciseId && activeRx && getPrescriptionSection(activeRx) !== "main"
  );
  const effectiveSetSection = isPrescribedOptional && activeRx
    ? getPrescriptionSection(activeRx)
    : undefined;
  const resolvedMeta = resolveExerciseMeta(
    selectedExId,
    exercises,
    activeRx?.exerciseName || customExerciseName
  );
  const activeExercise =
    exercises.find(e => e.id === selectedExId) ||
    repDbIndex.find(e => e.id === selectedExId);

  // Determine exercise characteristics
  const exerciseName = activeRx?.exerciseName || resolvedMeta?.name || activeExercise?.name || customExerciseName || "Exercise";
  const category = resolvedMeta?.category || activeExercise?.category || "barbell";
  const trackingMethod = resolvedMeta?.trackingMethod || activeExercise?.trackingMethod || "weight_reps";
  const usesLoad = exerciseUsesLoad(resolvedMeta || activeExercise);
  const currentExerciseThumb = resolvedMeta?.thumbUrl || resolveExerciseThumbnail(selectedExId, exerciseName);

  const isCardio = Boolean(
    trackingMethod === "distance_duration" ||
    category === "cardio" ||
    exerciseName.toLowerCase().includes("treadmill") ||
    exerciseName.toLowerCase().includes("cycling") ||
    exerciseName.toLowerCase().includes("air bike") ||
    exerciseName.toLowerCase().includes("walking")
  );

  const isTimedExercise = Boolean(
    isCardio ||
    trackingMethod === "isometric" ||
    exerciseName.toLowerCase().includes("plank") ||
    exerciseName.toLowerCase().includes("wall sit") ||
    (activeRx?.repTarget && activeRx.repTarget.toLowerCase().includes("min"))
  );

  const isIsoHold = isTimedExercise && !isCardio;

  const isPureBodyweight = Boolean(
    !usesLoad ||
    (trackingMethod === "bodyweight_reps" && !activeRx?.targetLoadKg)
  );

  const isWeightedBodyweight =
    category === "bodyweight" &&
    trackingMethod === "weight_reps";

  const isDumbbell = category === "dumbbell" || exerciseName.toLowerCase().includes("dumbbell");

  // Determine completed sets for this exercise
  const loggedSetsForExercise = session.sets.filter(s => s.exerciseId === selectedExId);
  const nextSetNumber = loggedSetsForExercise.length + 1;

  // Total session progress (Main Set only)
  const totalPrescribedSets = getMainSetPrescriptions(prescriptions).reduce((acc, rx) => acc + rx.sets, 0);
  const totalCompletedSets = session.sets.filter(isXpEligibleSet).length;
  const progressPercent = totalPrescribedSets > 0 ? Math.min(100, Math.round((totalCompletedSets / totalPrescribedSets) * 100)) : 0;
  const draftReadyRef = useRef(false);

  // Initialize or reset wizard when modal opens (restoring active app-switch draft when applicable)
  useEffect(() => {
    if (!open) {
      draftReadyRef.current = false;
      setUndoStatusMessage(null);
      setIsSubmitting(false);
      setSearchFocused(false);
      return;
    }

    const savedDraft = readFormDraft<WorkoutLoggerDraft>(WORKOUT_LOGGER_DRAFT_KEY);
    if (
      savedDraft &&
      savedDraft.step < 6 &&
      (!initialExerciseId || savedDraft.selectedExId === initialExerciseId)
    ) {
      setMode(savedDraft.mode);
      setStep(savedDraft.step);
      setSelectedExId(savedDraft.selectedExId);
      setIsCustomMode(Boolean(savedDraft.isCustomMode));
      setCustomExerciseName(savedDraft.customExerciseName || "");
      setWeight(savedDraft.weight);
      setWeightUnit(savedDraft.weightUnit || "kg");
      setIsWeightSkipped(Boolean(savedDraft.isWeightSkipped));
      setReps(savedDraft.reps);
      setMinutes(savedDraft.minutes);
      setSeconds(savedDraft.seconds);
      setDistanceKm(savedDraft.distanceKm);
      setSetsCount(savedDraft.setsCount);
      setRpe(savedDraft.rpe);
      setIsCustomizingSets(Boolean(savedDraft.isCustomizingSets));
      if (Array.isArray(savedDraft.customSets)) {
        setCustomSets(savedDraft.customSets);
      }
      setSearchQuery("");
      setSearchFocused(false);
      setUndoStatusMessage(null);
      draftReadyRef.current = true;
      return;
    }

    const targetExId = initialExerciseId || (prescriptions[0]?.exerciseId ?? exercises[0]?.id ?? "");
    setSelectedExId(targetExId);
    setSearchQuery("");
    setSearchFocused(false);
    setIsCustomMode(false);
    setCustomExerciseName("");
    setUndoStatusMessage(null);
    setIsCustomizingSets(false);

    if (initialExerciseId) {
      // Entry Point A: From an individual exercise card
      setMode(initialMode || "quick_set");
      loadSmartDefaults(targetExId);
      // If batch mode was explicitly asked, jump to Step 2 (or 3 for bodyweight)
      if (initialMode === "batch") {
        const meta = resolveExerciseMeta(targetExId, exercises);
        const skipWeight = !exerciseUsesLoad(meta);
        setStep(skipWeight ? 3 : 2);
      } else {
        setStep(1);
      }
    } else {
      // Entry Point B: General Quick Log
      setMode("batch");
      setStep(1);
      loadSmartDefaults(targetExId);
    }
    draftReadyRef.current = true;
  }, [open, initialExerciseId, initialMode]);

  useEffect(() => {
    if (!open || !draftReadyRef.current || step >= 6) return;
    writeFormDraft<WorkoutLoggerDraft>(WORKOUT_LOGGER_DRAFT_KEY, {
      mode,
      step,
      selectedExId,
      isCustomMode,
      customExerciseName,
      weight,
      weightUnit,
      isWeightSkipped,
      reps,
      minutes,
      seconds,
      distanceKm,
      setsCount,
      rpe,
      isCustomizingSets,
      customSets,
    });
  }, [
    open,
    mode,
    step,
    selectedExId,
    isCustomMode,
    customExerciseName,
    weight,
    weightUnit,
    isWeightSkipped,
    reps,
    minutes,
    seconds,
    distanceKm,
    setsCount,
    rpe,
    isCustomizingSets,
    customSets,
  ]);

  // Keep screen awake while actively logging workout sets
  useScreenWakeLock(open);

  // Smart defaults and memory resolver
  const loadSmartDefaults = (exerciseId: string) => {
    const rx = prescriptions.find(p => p.exerciseId === exerciseId);
    const meta = resolveExerciseMeta(exerciseId, exercises, rx?.exerciseName);
    const ex = exercises.find(e => e.id === exerciseId) || repDbIndex.find(e => e.id === exerciseId);
    const tm = meta?.trackingMethod || ex?.trackingMethod || "weight_reps";
    const usesExLoad = exerciseUsesLoad(meta || ex);
    const exerciseLogs = session.sets.filter(s => s.exerciseId === exerciseId);
    const lastLog = exerciseLogs[exerciseLogs.length - 1];

    // Priority 1: Current workout prescription
    // Priority 2: Most recent valid performance for that exercise
    // Priority 3: Sensible empty / standard defaults
    let defWeight = 0;
    let defReps = 10;
    let defSets = 3;
    let defMins = 15;
    let defSecs = 0;
    let defDist = 1.0;
    let defRpe = rx?.targetRpe || 8;

    // Retrieve local storage fallback memory if exists
    let memoryData: any = null;
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(`coachpro_mem_${exerciseId}`);
        if (raw) memoryData = JSON.parse(raw);
      } catch {
        // ignore
      }
    }

    if (tm === "isometric") {
      const holdSec =
        lastLog && (lastLog.completedReps > 0 || lastLog.completedMinutes)
          ? lastLog.completedReps > 0
            ? lastLog.completedReps
            : Math.round((lastLog.completedMinutes || 0.75) * 60)
          : parseHoldSecondsFromTarget(rx?.repTarget, rx?.targetDurationMinutes);
      defMins = Math.floor(holdSec / 60);
      defSecs = holdSec % 60;
      defReps = holdSec;
      defWeight = usesExLoad ? (rx?.targetLoadKg ?? lastLog?.completedWeightKg ?? 20) : 0;
      defSets = rx ? Math.max(1, rx.sets - exerciseLogs.length) : 3;
    } else if (tm === "distance_duration") {
      defWeight = 0;
      defMins =
        rx?.targetDurationMinutes ||
        lastLog?.completedMinutes ||
        memoryData?.minutes ||
        15;
      defDist = lastLog?.completedDistanceKm || memoryData?.distanceKm || 2.0;
      defSets = rx ? Math.max(1, rx.sets - exerciseLogs.length) : 1;
      defReps = defMins;
    } else if (rx) {
      defWeight = usesExLoad || rx.targetLoadKg ? rx.targetLoadKg ?? 0 : 0;
      const parsedReps = parseInt(String(rx.repTarget).split("-")[0]);
      defReps = isNaN(parsedReps) ? 10 : parsedReps;
      defSets = Math.max(1, rx.sets - exerciseLogs.length);
      defMins = rx.targetDurationMinutes || 10;
    } else if (lastLog) {
      defWeight = usesExLoad ? lastLog.completedWeightKg || 0 : 0;
      defReps = lastLog.completedReps || 10;
      defSets = 3;
      defMins = lastLog.completedMinutes || 10;
      defDist = lastLog.completedDistanceKm || 1.0;
      defRpe = lastLog.rpe || 8;
    } else if (memoryData) {
      defWeight = usesExLoad ? memoryData.weight || 0 : 0;
      defReps = memoryData.reps || 10;
      defSets = memoryData.sets || 3;
      defMins = memoryData.minutes || 10;
      defDist = memoryData.distanceKm || 1.0;
    } else {
      // Sensible default by category
      if (!usesExLoad) defWeight = 0;
      else if (ex?.category === "barbell") defWeight = 40;
      else if (ex?.category === "dumbbell") defWeight = 12;
      else if (ex?.category === "machine") defWeight = 30;
      else defWeight = 0;
    }

    setWeight(defWeight);
    setReps(defReps);
    setSetsCount(defSets);
    setMinutes(defMins);
    setSeconds(defSecs);
    setDistanceKm(defDist);
    setRpe(defRpe);
    setIsWeightSkipped(!usesExLoad && defWeight === 0);
  };

  // When setsCount changes, sync the customSets preview
  useEffect(() => {
    setCustomSets(
      Array.from({ length: setsCount }, (_, i) => ({
        setNumber: nextSetNumber + i,
        weight: weight,
        reps: reps,
        minutes: minutes,
        distanceKm: distanceKm
      }))
    );
  }, [setsCount, weight, reps, minutes, distanceKm, nextSetNumber]);

  // Handle selecting an exercise in Step 1
  const handleSelectExercise = (exId: string) => {
    setSelectedExId(exId);
    setIsCustomMode(false);
    loadSmartDefaults(exId);

    const meta = resolveExerciseMeta(exId, exercises);
    const skipWeight = !exerciseUsesLoad(meta);

    // Skip Weight step automatically for bodyweight, isometric planks/holds, and cardio
    setStep(skipWeight ? 3 : 2);
  };

  const totalHoldSeconds = Math.max(0, minutes * 60 + seconds);
  const setHoldSecondsTotal = (totalSec: number) => {
    const safeSec = Math.max(0, Math.round(totalSec));
    setMinutes(Math.floor(safeSec / 60));
    setSeconds(safeSec % 60);
  };

  const handleSelectCustomExercise = () => {
    if (!customExerciseName.trim()) return;
    setIsCustomMode(true);
    setSelectedExId("custom-" + Date.now());
    setStep(2);
  };

  // Convert kg to display unit if needed
  const displayWeight = weightUnit === "lbs" ? Math.round(weight * 2.20462 * 10) / 10 : weight;

  const handleWeightChange = (newValKg: number) => {
    const safeVal = Math.max(0, Math.round(newValKg * 10) / 10);
    setWeight(safeVal);
    setIsWeightSkipped(false);
  };

  const handleDisplayWeightInput = (valStr: string) => {
    const num = parseFloat(valStr);
    if (isNaN(num)) {
      setWeight(0);
      return;
    }
    if (weightUnit === "lbs") {
      setWeight(Math.max(0, Math.round((num / 2.20462) * 10) / 10));
    } else {
      setWeight(Math.max(0, Math.round(num * 10) / 10));
    }
  };

  // Save / Commit execution (works for both Single-Set Quick Mode and Batch Mode)
  const handleCommitLogs = (countToLog: number) => {
    if (isSubmitting) return; // Prevent duplicate submission
    if (!isTimedExercise && !isCardio) {
      const invalidCustom =
        isCustomizingSets &&
        customSets.length > 0 &&
        customSets.some((cSet) => !Number.isFinite(cSet.reps) || cSet.reps < 1);
      if (invalidCustom || (!isCustomizingSets && (!Number.isFinite(reps) || reps < 1))) {
        return;
      }
    }
    setIsSubmitting(true);

    try {
      const setsToRecord: Omit<WorkoutSet, "id" | "completedAt">[] = [];
      const currentNextSet = loggedSetsForExercise.length + 1;

      // PR detection logic: beat prior logged weight on this exercise or prescribed target load
      const bestPreviousWeight = loggedSetsForExercise.reduce(
        (max, s) => Math.max(max, s.completedWeightKg || 0),
        0
      );
      const isPr: boolean = Boolean(
        !isPrescribedOptional &&
          !isWeightSkipped &&
          !isPureBodyweight &&
          weight > 0 &&
          ((bestPreviousWeight > 0 && weight > bestPreviousWeight) ||
            (activeRx?.targetLoadKg !== undefined && weight > activeRx.targetLoadKg))
      );
      setIsPrAchieved(isPr);

      if (isCustomizingSets && customSets.length > 0) {
        // Individualized sets
        customSets.forEach((cSet, idx) => {
          setsToRecord.push({
            exerciseId: selectedExId,
            exerciseName: exerciseName,
            setNumber: currentNextSet + idx,
            prescribedWeightKg: activeRx?.targetLoadKg,
            prescribedReps: activeRx?.repTarget,
            prescribedMinutes: activeRx?.targetDurationMinutes,
            completedWeightKg: isWeightSkipped ? 0 : Math.max(0, cSet.weight),
            completedReps: Math.max(0, cSet.reps),
            completedMinutes: isTimedExercise ? cSet.minutes : undefined,
            completedDistanceKm: isCardio ? cSet.distanceKm : undefined,
            isBodyweightOnly: isWeightSkipped || isPureBodyweight,
            section: effectiveSetSection,
            rpe,
            isPr: idx === customSets.length - 1 ? isPr : false
          });
        });
      } else {
        // Standard uniform batch or single set
        const resolvedCompletedReps = isIsoHold
          ? totalHoldSeconds
          : isCardio
            ? Math.max(1, Math.round(minutes))
            : Math.max(0, reps);
        for (let i = 0; i < countToLog; i++) {
          setsToRecord.push({
            exerciseId: selectedExId,
            exerciseName: exerciseName,
            setNumber: currentNextSet + i,
            prescribedWeightKg: usesLoad ? activeRx?.targetLoadKg : undefined,
            prescribedReps: activeRx?.repTarget,
            prescribedMinutes: activeRx?.targetDurationMinutes,
            completedWeightKg: isWeightSkipped || !usesLoad ? 0 : Math.max(0, weight),
            completedReps: resolvedCompletedReps,
            completedMinutes: isTimedExercise ? Math.round((minutes + seconds / 60) * 100) / 100 : undefined,
            completedDistanceKm: isCardio ? distanceKm : undefined,
            isBodyweightOnly: isWeightSkipped || isPureBodyweight,
            section: effectiveSetSection,
            rpe,
            isPr: i === countToLog - 1 ? isPr : false
          });
        }
      }

      // Persist memory for smart defaults in future sessions
      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(
            `coachpro_mem_${selectedExId}`,
            JSON.stringify({
              weight: isWeightSkipped ? 0 : weight,
              reps,
              sets: countToLog,
              minutes,
              distanceKm
            })
          );
        } catch {
          // ignore storage error
        }
      }

      // Save to store via AuthContext
      const createdIds = addWorkoutSets(setsToRecord);
      setLastLoggedSetIds(createdIds);
      if (!isPrescribedOptional) {
        const totalXpGain = 25 * countToLog;
        addCompanionXp(totalXpGain, `Logged ${countToLog} set(s)`);
        recordGrantedXpForSets(createdIds, totalXpGain);
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("coachpro_fly_snack", { detail: { emoji: "🍌" } }));
        }
      }
      setLastLoggedSummary({
        exerciseName,
        weight: isWeightSkipped || !usesLoad ? 0 : weight,
        reps: isIsoHold ? totalHoldSeconds : reps,
        sets: countToLog,
        minutes: isTimedExercise ? Math.round((minutes + seconds / 60) * 100) / 100 : undefined,
        isBodyweight: isWeightSkipped || isPureBodyweight,
        isTimed: isTimedExercise
      });

      if (isPr) {
        triggerOptimizedConfetti({ particleCount: 35, spread: 55, origin: { y: 0.65 } });
      }

      // Move to Step 6: Success Confirmation
      clearFormDraft(WORKOUT_LOGGER_DRAFT_KEY);
      setStep(6);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Undo functionality
  const handleUndoLogging = () => {
    if (lastLoggedSetIds.length === 0) return;
    removeWorkoutSets(lastLoggedSetIds);
    setLastLoggedSetIds([]);
    setUndoStatusMessage(`Reversed logging for ${lastLoggedSummary?.sets || 1} set(s) of ${lastLoggedSummary?.exerciseName}.`);
  };

  // Filter exercises for Step 1 across 708 RepDB exercises and CoachPRO library
  const filteredExercises = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return repDbIndex.slice(0, 18);
    }
    return repDbIndex
      .filter(
        e =>
          e.name.toLowerCase().includes(q) ||
          (e.nameDe && e.nameDe.toLowerCase().includes(q)) ||
          (e.nameEs && e.nameEs.toLowerCase().includes(q)) ||
          e.category.toLowerCase().includes(q) ||
          e.equipment.toLowerCase().includes(q) ||
          e.primaryMuscle.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [searchQuery, repDbIndex]);

  const isCompactKeyboardHeader =
    viewportBox.keyboardOpen ||
    (mode === "batch" && step === 1 && (searchFocused || searchQuery.trim().length > 0));

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      clearFormDraft(WORKOUT_LOGGER_DRAFT_KEY);
    }
    onOpenChange(nextOpen);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent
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
        className={`w-[calc(100%-1.25rem)] sm:max-w-lg max-h-[90dvh] !flex flex-col gap-0 p-0 overflow-hidden rounded-2xl ${
          viewportBox.keyboardOpen ? "translate-y-0 sm:-translate-y-1/2" : ""
        }`}
      >
      <DialogHeader
        className={`border-b border-border/80 pr-12 shrink-0 ${
          isCompactKeyboardHeader
            ? "px-4 pt-2.5 pb-2 sm:px-6 sm:pt-4 sm:pb-3"
            : "px-4 sm:px-6 pt-4 pb-2.5"
        }`}
      >
        <div className="flex items-center justify-start gap-2 flex-wrap">
          <Badge variant="secondary" className="text-[11px] font-semibold px-2 py-0.5 shrink-0">
            {mode === "quick_set"
              ? tx("Quick Set", "Serie Rápida")
              : step < 6
                ? isEs
                  ? `Paso ${step}/5`
                  : `Step ${step}/5`
                : tx("Logged", "Guardado")}
          </Badge>

          {/* Mode Switcher — kept inline left of close button so it never overlaps ✕ */}
          {step < 6 && (
            <button
              type="button"
              onClick={() => {
                if (mode === "quick_set") {
                  setMode("batch");
                  setStep(2);
                } else {
                  setMode("quick_set");
                }
              }}
              className="text-[11px] text-brand bg-secondary/70 hover:bg-secondary border border-border/70 rounded-full font-semibold cursor-pointer px-2.5 py-1 shrink-0 transition-colors"
            >
              {mode === "quick_set"
                ? tx("Multi-Set Wizard", "Asistente Multi-Serie")
                : tx("Quick Single-Set", "Serie Única")}
            </button>
          )}
        </div>

        <DialogTitle
          className={`mt-1.5 font-bold tracking-tight text-foreground text-left leading-tight ${
            isCompactKeyboardHeader ? "text-base sm:text-xl" : "text-lg sm:text-2xl"
          }`}
        >
          {mode === "quick_set" &&
            (step === 6
              ? tx("Set Recorded Successfully!", "¡Serie Registrada con Éxito!")
              : isEs
                ? `Registrar Serie ${nextSetNumber} de ${activeRx?.sets || 4}`
                : `Log Set ${nextSetNumber} of ${activeRx?.sets || 4}`)}
          {mode === "batch" && (
            <>
              {step === 1 && tx("What exercise did you do?", "¿Qué ejercicio hiciste?")}
              {step === 2 && tx("How much weight did you use?", "¿Cuánto peso usaste?")}
              {step === 3 &&
                (isTimedExercise
                  ? tx("How long did you perform this?", "¿Cuánto tiempo lo realizaste?")
                  : isCardio
                    ? tx("What distance and time did you complete?", "¿Qué distancia y tiempo completaste?")
                    : tx("How many reps did you complete?", "¿Cuántas repeticiones hiciste?"))}
              {step === 4 && tx("How many sets did you complete?", "¿Cuántas series completaste?")}
              {step === 5 && tx("Review and Confirm", "Revisar y Confirmar")}
              {step === 6 && tx("Exercise Logged Successfully!", "¡Ejercicio Registrado con Éxito!")}
            </>
          )}
        </DialogTitle>

        <DialogDescription
          className={`text-xs sm:text-sm text-muted-foreground text-left ${
            isCompactKeyboardHeader ? "hidden sm:block" : ""
          }`}
        >
          {mode === "quick_set" &&
            (step === 6
              ? tx("Your set has been saved to your training ledger.", "Tu serie se guardó en tu registro.")
              : isEs
                ? `Confirma o ajusta la carga para ${exerciseName}. Objetivo: ${activeRx?.targetLoadKg || 0}kg × ${activeRx?.repTarget || "5"} reps.`
                : `Confirm or adjust load for ${exerciseName}. Prescribed: ${activeRx?.targetLoadKg || 0}kg × ${activeRx?.repTarget || "5"} reps.`)}
          {mode === "batch" && (
            <>
              {step === 1 && tx("Select the movement from your prescribed list or library below.", "Elige el movimiento de tu rutina o de la biblioteca.")}
              {step === 2 &&
                (isDumbbell
                  ? tx("Enter the weight per dumbbell in each hand.", "Ingresa el peso por cada mancuerna.")
                  : isWeightedBodyweight
                    ? tx("Enter any added external weight (vest/belt).", "Ingresa el peso extra agregado (chaleco/cinturón).")
                    : tx("Enter the total load lifted.", "Ingresa la carga total levantada."))}
              {step === 3 &&
                (isTimedExercise
                  ? tx("Enter duration in minutes and seconds.", "Ingresa la duración en minutos y segundos.")
                  : isCardio
                    ? tx("Enter completed duration and distance.", "Ingresa la duración y distancia completadas.")
                    : tx("Count only completed, full-range repetitions.", "Cuenta solo repeticiones completas."))}
              {step === 4 && tx("Enter the number of completed sets. Default uses the same weight and reps.", "Ingresa el número de series completadas.")}
              {step === 5 && tx("Check the summary below before saving to your training ledger.", "Revisa el resumen antes de guardar tu registro.")}
              {step === 6 && tx("Your training ledger and session progress have been updated.", "Tu registro y progreso de la sesión se han actualizado.")}
            </>
          )}
        </DialogDescription>

        {/* 5-Step Visual Progress Bar */}
        {mode === "batch" && step < 6 && (
          <div
            className={`flex items-center gap-1.5 ${isCompactKeyboardHeader ? "mt-1.5" : "mt-2 pt-0.5"}`}
            role="progressbar"
            aria-valuenow={step}
            aria-valuemin={1}
            aria-valuemax={5}
            aria-label={isEs ? `Paso ${step} de 5` : `Step ${step} of 5`}
          >
            {[
              { s: 1, label: tx("Exercise", "Ejercicio") },
              { s: 2, label: tx("Weight", "Peso") },
              { s: 3, label: "Reps" },
              { s: 4, label: tx("Sets", "Series") },
              { s: 5, label: tx("Confirm", "Confirmar") }
            ].map(({ s, label }) => {
              const isPassed = step > s;
              const isCurrent = step === s;
              return (
                <div key={s} className="flex-1 space-y-1">
                  <div
                    className={`h-1.5 rounded-full transition-[background-color,box-shadow] duration-150 ease-[var(--ease-out)] ${
                      isCurrent
                        ? "bg-brand ring-2 ring-brand/30"
                        : isPassed
                        ? "bg-success"
                        : "bg-secondary"
                    }`}
                  />
                  <span
                    className={`text-[10px] hidden sm:block truncate ${
                      isCurrent
                        ? "font-bold text-brand"
                        : isPassed
                        ? "text-emerald-400 font-medium"
                        : "text-muted-foreground/60"
                    }`}
                  >
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </DialogHeader>

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain px-3.5 sm:px-6 pt-2.5 pb-4 sm:py-4">
        {/* ========================================================================= */}
        {/* SUCCESS CONFIRMATION & UNDO (STEP 6) */}
        {/* ========================================================================= */}
        {step === 6 ? (
          <div className="py-6 space-y-6 text-center" aria-live="polite">
            <div className="w-16 h-16 bg-success/15 text-success rounded-full flex items-center justify-center mx-auto animate-in fade-in zoom-in-95 duration-200 ease-[var(--ease-out)]">
              <CheckCircle2 className="w-9 h-9" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-bold text-foreground">
                {lastLoggedSummary?.sets && lastLoggedSummary.sets > 1
                  ? isEs
                    ? `¡${lastLoggedSummary.sets} Series Registradas!`
                    : `${lastLoggedSummary.sets} Sets Logged Successfully!`
                  : tx("Set Logged Successfully!", "¡Serie Registrada con Éxito!")}
              </h3>
              <p className="text-sm font-semibold text-brand">
                {lastLoggedSummary?.exerciseName}
              </p>

              <div className="inline-flex flex-wrap items-center justify-center gap-2 p-3 rounded-xl bg-secondary/50 border border-border text-sm font-mono mt-1">
                {lastLoggedSummary?.isBodyweight ? (
                  <Badge variant="outline" className="text-xs">{tx("Bodyweight", "Peso Corporal")}</Badge>
                ) : (
                  <span className="font-bold text-foreground">
                    {lastLoggedSummary?.weight} kg
                  </span>
                )}
                <span>×</span>
                {lastLoggedSummary?.isTimed ? (
                  <span className="font-bold text-foreground">
                    {lastLoggedSummary?.minutes && lastLoggedSummary.minutes >= 2
                      ? `${lastLoggedSummary.minutes} min`
                      : `${lastLoggedSummary?.reps || Math.round((lastLoggedSummary?.minutes || 0.75) * 60)}s`}
                  </span>
                ) : (
                  <span className="font-bold text-foreground">
                    {lastLoggedSummary?.reps} reps
                  </span>
                )}
                <span>•</span>
                <span className="text-brand font-bold">
                  {lastLoggedSummary?.sets}{" "}
                  {isEs
                    ? lastLoggedSummary && lastLoggedSummary.sets > 1 ? "series" : "serie"
                    : `set${lastLoggedSummary && lastLoggedSummary.sets > 1 ? "s" : ""}`}
                </span>
              </div>

              {/* Bonobo Snack Reward / Optional Section Notice */}
              <div className="pt-1">
                {isPrescribedOptional ? (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-secondary border border-border text-muted-foreground text-xs font-semibold">
                    <span>
                      {tx(
                        "Saved to workout history • Optional (No XP / PR)",
                        "Guardado en historial • Opcional (Sin XP / PR)"
                      )}
                    </span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs font-semibold">
                    <span>🍌</span>
                    <span>
                      {isEs
                        ? `¡Bonobo disfrutó un snack y ganó +${(lastLoggedSummary?.sets || 1) * 25} XP!`
                        : `Bonobo enjoyed a snack & gained +${(lastLoggedSummary?.sets || 1) * 25} XP!`}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Session Progress Update Banner */}
            <div className="p-4 rounded-xl bg-card border border-border text-left space-y-2 max-w-md mx-auto">
              <div className="flex justify-between items-center text-xs text-muted-foreground font-medium">
                <span>{tx("Updated Session Progress", "Progreso Actualizado de la Sesión")}</span>
                <span className="font-bold text-foreground tabular-nums">
                  {totalCompletedSets} / {totalPrescribedSets} {tx("sets", "series")} ({progressPercent}%)
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={totalCompletedSets}
                aria-valuemin={0}
                aria-valuemax={totalPrescribedSets}
                aria-label="Updated workout progress"
                className="w-full h-3 bg-secondary rounded-full overflow-hidden"
              >
                <div
                  className="h-full bg-brand rounded-full transition-[width] duration-200 ease-[var(--ease-out)]"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>

            {/* Undo notice if triggered */}
            {undoStatusMessage && (
              <div className="p-3 rounded-xl bg-warning/10 border border-warning/30 text-warning text-xs font-medium max-w-md mx-auto">
                {undoStatusMessage}
              </div>
            )}

            {/* Primary Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2 max-w-md mx-auto">
              <Button
                type="button"
                variant="default"
                onClick={() => {
                  setStep(mode === "quick_set" ? 1 : 1);
                  onOpenChange(false);
                }}
                className="font-bold text-sm min-h-[52px] rounded-xl cursor-pointer shadow-xs flex-1"
              >
                {tx("Continue Workout", "Continuar Entreno")}
              </Button>

              {lastLoggedSetIds.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleUndoLogging}
                  className="font-semibold text-xs min-h-[52px] rounded-xl cursor-pointer border-border hover:bg-destructive/10 hover:text-destructive flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  {tx("Undo Logging", "Deshacer Registro")}
                </Button>
              )}
            </div>
          </div>
        ) : mode === "quick_set" ? (
          /* ========================================================================= */
          /* QUICK SET LOGGING MODE (ENTRY POINT A — 1-CLICK RAPID SET LOGGING) */
          /* ========================================================================= */
          <div className="space-y-6 py-2">
            {/* Quick Context Pill with Exercise Photo & Poses trigger */}
            <div className="p-3.5 rounded-xl bg-secondary/50 border border-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowTechniqueGuide(true)}
                  className="w-12 h-12 rounded-xl bg-card border border-border overflow-hidden shrink-0 group relative p-0.5 cursor-pointer hover:border-brand/60 focus-visible:ring-2 focus-visible:ring-brand"
                  title="View 2-pose movement demonstration & form guide"
                  aria-label={`Inspect technique and 2-pose demonstration for ${exerciseName}`}
                >
                  {currentExerciseThumb ? (
                    <img
                      src={currentExerciseThumb}
                      alt={exerciseName}
                      loading="lazy"
                      className="w-full h-full object-contain group-hover:scale-105 transition-transform"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                      <Dumbbell className="w-5 h-5" aria-hidden="true" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-brand/15 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                    <Eye className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
                  </div>
                </button>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-foreground truncate">
                      {exerciseName}
                    </span>
                    {isPrescribedOptional && effectiveSetSection && (
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-bold uppercase ${PROGRAM_SECTION_META[effectiveSetSection].badgeClass}`}
                      >
                        {tx(
                          PROGRAM_SECTION_META[effectiveSetSection].labelEn,
                          PROGRAM_SECTION_META[effectiveSetSection].labelEs
                        )} · {tx("No XP/PR", "Sin XP/PR")}
                      </Badge>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowTechniqueGuide(true)}
                      className="text-[11px] font-medium text-brand hover:underline inline-flex items-center gap-1 cursor-pointer bg-brand/5 hover:bg-brand/10 border border-brand/20 px-2 py-0.5 rounded-md"
                      title="Inspect start and peak poses"
                    >
                      <Eye className="w-3 h-3 text-brand" aria-hidden="true" />
                      <span>{tx("Poses & Guide", "Fases y Guía")}</span>
                    </button>
                  </div>
                  <span className="text-xs text-muted-foreground block mt-0.5 capitalize truncate">
                    {category} • {activeExercise?.primaryMuscle || "core"}
                  </span>
                </div>
              </div>

              <Badge variant="outline" className="font-mono text-xs px-2.5 py-1 shrink-0">
                {isEs ? `Serie ${nextSetNumber} de ${activeRx?.sets || 4}` : `Set ${nextSetNumber} of ${activeRx?.sets || 4}`}
              </Badge>
            </div>

            {/* Quick Weight Stepper (if applicable) */}
            {!isPureBodyweight && !isTimedExercise && (
              <div className="space-y-2 text-center">
                <div className="flex justify-between items-center text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <span>{tx("Weight", "Peso")} ({weightUnit.toUpperCase()})</span>
                  <button
                    type="button"
                    onClick={() => setWeightUnit(u => (u === "kg" ? "lbs" : "kg"))}
                    className="text-brand hover:underline font-semibold cursor-pointer"
                  >
                    {tx("Switch to", "Cambiar a")} {weightUnit === "kg" ? "LBS" : "KG"}
                  </button>
                </div>

                <div className="flex items-center justify-center gap-1.5 sm:gap-2 w-full">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Decrease weight by 5"
                    onClick={() => handleWeightChange(weight - 5)}
                    className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs sm:text-sm rounded-xl min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] shrink-0 px-0"
                  >
                    -5
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Decrease weight by 2.5"
                    onClick={() => handleWeightChange(weight - 2.5)}
                    className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs sm:text-sm rounded-xl min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] shrink-0 px-0"
                  >
                    -2.5
                  </Button>

                  <div className="relative flex-1 max-w-[136px] sm:max-w-[168px] min-w-[88px]">
                    <NumericField
                      id={weightInputId}
                      allowDecimal
                      value={displayWeight}
                      onValueChange={(val) => handleDisplayWeightInput(String(val))}
                      className="w-full pr-9 text-center font-extrabold text-2xl sm:text-3xl tabular-nums h-14 sm:h-16 bg-card rounded-xl border-border"
                      aria-label={`Weight in ${weightUnit}`}
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted-foreground pointer-events-none">
                      {weightUnit.toUpperCase()}
                    </span>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Increase weight by 2.5"
                    onClick={() => handleWeightChange(weight + 2.5)}
                    className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs sm:text-sm rounded-xl min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] shrink-0 px-0"
                  >
                    +2.5
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Increase weight by 5"
                    onClick={() => handleWeightChange(weight + 5)}
                    className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs sm:text-sm rounded-xl min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] shrink-0 px-0"
                  >
                    +5
                  </Button>
                </div>
              </div>
            )}

            {/* Quick Reps Stepper */}
            {!isTimedExercise && (
              <div className="space-y-2 text-center">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                  Repetitions Completed:
                </span>
                <div className="flex items-center justify-center gap-2 sm:gap-3 w-full">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Decrease reps by 1"
                    onClick={() => setReps(r => Math.max(0, r - 1))}
                    className="h-12 w-12 sm:h-13 sm:w-13 font-bold text-lg rounded-xl min-h-[48px] min-w-[48px] sm:min-h-[52px] sm:min-w-[52px] shrink-0"
                  >
                    <Minus className="w-5 h-5" aria-hidden="true" />
                  </Button>

                  <div className="relative flex-1 max-w-[144px] sm:max-w-[160px] min-w-[96px]">
                    <NumericField
                      id={repsInputId}
                      min={1}
                      enterKeyHint="done"
                      value={reps}
                      onValueChange={(val) => setReps(Math.max(0, val))}
                      className="w-full pr-11 text-center font-extrabold text-2xl sm:text-3xl tabular-nums h-14 sm:h-16 bg-card rounded-xl border-border"
                      aria-label="Repetitions completed"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted-foreground pointer-events-none">
                      REPS
                    </span>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label="Increase reps by 1"
                    onClick={() => setReps(r => r + 1)}
                    className="h-12 w-12 sm:h-13 sm:w-13 font-bold text-lg rounded-xl min-h-[48px] min-w-[48px] sm:min-h-[52px] sm:min-w-[52px] shrink-0"
                  >
                    <Plus className="w-5 h-5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}

            {/* Duration / Hold Stepper if timed */}
            {isTimedExercise && (
              isIsoHold ? (
                <div className="space-y-2 text-center">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {tx("Hold Duration (Seconds):", "Tiempo de Retención (Segundos):")}
                  </span>
                  <div className="flex items-center justify-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setHoldSecondsTotal(Math.max(5, totalHoldSeconds - 5))}
                      className="h-13 w-13 font-bold text-xs rounded-xl min-h-[52px] min-w-[52px]"
                    >
                      -5s
                    </Button>
                    <NumericField
                      id={durationInputId}
                      min={5}
                      emptyFallbackValue={30}
                      value={totalHoldSeconds}
                      onValueChange={(val) => setHoldSecondsTotal(val)}
                      className="text-center font-extrabold text-3xl tabular-nums h-16 w-32 bg-card rounded-xl border-border"
                      aria-label={tx("Hold seconds", "Segundos")}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setHoldSecondsTotal(totalHoldSeconds + 5)}
                      className="h-13 w-13 font-bold text-xs rounded-xl min-h-[52px] min-w-[52px]"
                    >
                      +5s
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 text-center">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {tx("Duration (Minutes):", "Duración (Minutos):")}
                  </span>
                  <div className="flex items-center justify-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setMinutes(m => Math.max(0.5, m - 0.5))}
                      className="h-13 w-13 font-bold text-sm rounded-xl min-h-[52px] min-w-[52px]"
                    >
                      -0.5
                    </Button>
                    <NumericField
                      id={durationInputId}
                      allowDecimal
                      value={minutes}
                      onValueChange={(val) => setMinutes(Math.max(0, val))}
                      className="text-center font-extrabold text-3xl tabular-nums h-16 w-32 bg-card rounded-xl border-border"
                      aria-label="Minutes"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setMinutes(m => m + 0.5)}
                      className="h-13 w-13 font-bold text-sm rounded-xl min-h-[52px] min-w-[52px]"
                    >
                      +0.5
                    </Button>
                  </div>
                </div>
              )
            )}

            {/* Giant Instant Confirm Button */}
            <div className="pt-3 space-y-2">
              {!isTimedExercise && !isCardio && reps < 1 && (
                <p role="alert" className="text-xs font-semibold text-destructive text-center">
                  {tx("Enter at least 1 rep to log this set.", "Ingresa al menos 1 repetición para guardar.")}
                </p>
              )}
              <Button
                type="button"
                variant="default"
                disabled={isSubmitting || (!isTimedExercise && !isCardio && reps < 1)}
                onClick={() => handleCommitLogs(1)}
                className="w-full font-bold text-base min-h-[56px] rounded-2xl shadow-md cursor-pointer flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Check className="w-5 h-5" aria-hidden="true" />
                <span>{isEs ? `Confirmar y Registrar Serie ${nextSetNumber}` : `Confirm & Log Set ${nextSetNumber}`}</span>
              </Button>
            </div>
          </div>
        ) : (
          /* ========================================================================= */
          /* GUIDED BATCH WIZARD (STEPS 1 TO 5) */
          /* ========================================================================= */
          <div className="space-y-6">
            {/* --------------------------------------------------------------------- */}
            {/* STEP 1: WHAT EXERCISE DID YOU DO? */}
            {/* --------------------------------------------------------------------- */}
            {step === 1 && (
              <div className="space-y-3">
                {/* Sticky Search Filter Input */}
                <div className="sticky top-0 z-10 bg-popover/95 backdrop-blur-md pt-0.5 pb-2 border-b border-border/50">
                  <div className="flex gap-2 items-center">
                    <div className="relative flex-1 min-w-0">
                      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
                      <Input
                        id={searchInputId}
                        type="search"
                        enterKeyHint="search"
                        placeholder={tx("Search 700+ exercises...", "Buscar 700+ ejercicios...")}
                        value={searchQuery}
                        onFocus={() => setSearchFocused(true)}
                        onBlur={() => setSearchFocused(false)}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-9 pr-9 h-11 text-base sm:text-sm rounded-xl bg-card border-border"
                        aria-label={tx("Search exercise options", "Buscar ejercicios")}
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setSearchQuery("")}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                          aria-label="Clear search input"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="default"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        const el = document.getElementById(searchInputId);
                        if (el) {
                          el.blur();
                          setSearchFocused(false);
                        }
                      }}
                      className="h-11 px-3 sm:px-4 rounded-xl font-bold gap-1.5 shrink-0 cursor-pointer shadow-xs"
                    >
                      <Search className="w-4 h-4" />
                      <span>{searchQuery ? tx("Done", "Listo") : tx("Search", "Buscar")}</span>
                    </Button>
                  </div>
                </div>

                {/* Section A: Today's Prescribed Lineup */}
                {prescriptions.length > 0 && !searchQuery && (
                  <div className="space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                      {tx("Today's Workout Program:", "Rutina de Hoy:")}
                    </span>
                    <div className="space-y-2" role="group" aria-label={tx("Prescribed movements", "Movimientos prescritos")}>
                      {prescriptions.map((rx) => {
                        const count = session.sets.filter(s => doesSetMatchPrescription(s, rx)).length;
                        const isDone = count >= rx.sets;
                        const isSelected = selectedExId === rx.exerciseId;

                        return (
                          <button
                            key={rx.id}
                            type="button"
                            onClick={() => handleSelectExercise(rx.exerciseId)}
                            className={`w-full text-left p-3.5 sm:p-4 rounded-xl border transition-[border-color,background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] cursor-pointer flex items-center justify-between gap-2 min-h-[56px] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none ${
                              isSelected
                                ? "border-brand bg-brand/10"
                                : "border-border bg-card hover:bg-secondary/60"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h4 className="font-bold text-sm sm:text-base text-foreground truncate">{rx.exerciseName}</h4>
                                <Badge variant="outline" className="text-[10px] uppercase shrink-0">{tx("Prescribed", "Prescrito")}</Badge>
                              </div>
                              <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                                {tx("Goal:", "Objetivo:")}{" "}
                                {formatPrescriptionTarget(
                                  rx,
                                  resolveExerciseMeta(rx.exerciseId, exercises, rx.exerciseName),
                                  locale
                                )}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <Badge
                                variant="outline"
                                className={
                                  isDone
                                    ? "tabular-nums text-xs border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                    : "tabular-nums text-xs"
                                }
                              >
                                {count} / {rx.sets} {tx("sets", "series")}
                              </Badge>
                              <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Section B: General Exercise Library */}
                <div className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    {searchQuery ? tx("Search Results:", "Resultados:") : tx("Exercise Library:", "Biblioteca de Ejercicios:")}
                  </span>
                  <div className="space-y-2" role="group" aria-label="Exercise library list">
                    {filteredExercises.length === 0 && searchQuery.trim().length > 0 && (
                      <div className="p-3.5 rounded-xl border border-dashed border-border bg-secondary/30 text-center space-y-2">
                        <p className="text-xs text-muted-foreground">
                          {tx(
                            `No library match for "${searchQuery.trim()}".`,
                            `Sin coincidencias para "${searchQuery.trim()}".`
                          )}
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const clean = searchQuery.trim();
                            setCustomExerciseName(clean);
                            setSelectedExId(`custom-${Date.now()}`);
                            setIsCustomMode(true);
                            setWeight(0);
                            setReps(10);
                            setSetsCount(3);
                            setIsWeightSkipped(false);
                            setStep(2);
                          }}
                          className="h-9 rounded-lg text-xs font-semibold gap-1.5"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {tx(
                              `Log "${searchQuery.trim()}" as Custom Exercise`,
                              `Registrar "${searchQuery.trim()}" personalizado`
                            )}
                          </span>
                        </Button>
                      </div>
                    )}
                    {filteredExercises.map((ex) => {
                      const isSelected = selectedExId === ex.id;
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => handleSelectExercise(ex.id)}
                          className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 min-h-[56px] focus-visible:ring-2 focus-visible:ring-brand ${
                            isSelected
                              ? "border-brand bg-brand/15"
                              : "border-border bg-card hover:bg-secondary/70"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {ex.thumbUrl ? (
                              <div className="w-11 h-11 rounded-lg bg-secondary/60 border border-border overflow-hidden shrink-0 p-0.5">
                                <img
                                  src={ex.thumbUrl}
                                  alt=""
                                  loading="lazy"
                                  className="w-full h-full object-contain"
                                />
                              </div>
                            ) : (
                              <div className="w-11 h-11 rounded-lg bg-secondary/60 border border-border flex items-center justify-center shrink-0 text-muted-foreground">
                                <Dumbbell className="w-5 h-5" aria-hidden="true" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <h4 className="font-semibold text-sm text-foreground truncate">{ex.name}</h4>
                              <span className="text-[11px] text-muted-foreground capitalize block truncate">
                                {ex.category} • {ex.primaryMuscle} • {ex.equipment}
                              </span>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Section C: Other / Custom Exercise Fallback */}
                <div className="pt-2 border-t border-border">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block mb-2">
                    Other / Custom Exercise:
                  </span>
                  <div className="flex items-center gap-2">
                    <Input
                      type="text"
                      placeholder="e.g. Incline Landmine Press"
                      value={customExerciseName}
                      onChange={(e) => setCustomExerciseName(e.target.value)}
                      className="h-12 text-base sm:text-sm rounded-xl bg-card border-border min-w-0 flex-1"
                      aria-label="Custom exercise name"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!customExerciseName.trim()}
                      onClick={handleSelectCustomExercise}
                      className="h-12 px-4 rounded-xl font-bold text-xs shrink-0 cursor-pointer"
                    >
                      Use Custom
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* STEP 2: HOW MUCH WEIGHT DID YOU USE? */}
            {/* --------------------------------------------------------------------- */}
            {step === 2 && (
              <div className="space-y-5 text-center">
                {/* Movement banner with photo & technique button */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-secondary/60 border border-border flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 text-left min-w-0">
                    <button
                      type="button"
                      onClick={() => setShowTechniqueGuide(true)}
                      className="w-10 h-10 rounded-lg bg-card border border-border overflow-hidden shrink-0 group relative p-0.5 cursor-pointer hover:border-brand/60"
                      title="View 2-pose demonstration"
                      aria-label={`View poses for ${exerciseName}`}
                    >
                      {currentExerciseThumb ? (
                        <img
                          src={currentExerciseThumb}
                          alt={exerciseName}
                          loading="lazy"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                          <Dumbbell className="w-4 h-4" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-brand/15 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Eye className="w-3 h-3 text-brand" />
                      </div>
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-foreground truncate">{exerciseName}</span>
                        <button
                          type="button"
                          onClick={() => setShowTechniqueGuide(true)}
                          className="text-[11px] font-medium text-brand hover:underline inline-flex items-center gap-0.5 cursor-pointer bg-brand/5 px-1.5 py-0.5 rounded border border-brand/20"
                        >
                          <Eye className="w-3 h-3 text-brand" />
                          <span>Poses</span>
                        </button>
                      </div>
                      <span className="text-[11px] text-muted-foreground capitalize block truncate">
                        {category} movement
                      </span>
                    </div>
                  </div>
                  <Badge variant="outline" className="capitalize text-[11px] shrink-0 font-mono">
                    {category}
                  </Badge>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap justify-between items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="font-semibold uppercase tracking-wider text-left">
                      {isDumbbell
                        ? "Weight per dumbbell:"
                        : isWeightedBodyweight
                        ? "Additional weight added (vest/belt):"
                        : "Weight Lifted:"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setWeightUnit(u => (u === "kg" ? "lbs" : "kg"))}
                      className="text-brand font-semibold hover:underline cursor-pointer shrink-0"
                    >
                      Unit: {weightUnit.toUpperCase()} (Switch to {weightUnit === "kg" ? "lbs" : "kg"})
                    </button>
                  </div>

                  {/* Big numerical input with large steppers (fits 320px-430px without clipping) */}
                  <div className="flex items-center justify-center gap-1.5 sm:gap-2 w-full">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Decrease weight by 10"
                      onClick={() => handleWeightChange(weight - 10)}
                      className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                    >
                      -10
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Decrease weight by 2.5"
                      onClick={() => handleWeightChange(weight - 2.5)}
                      className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                    >
                      -2.5
                    </Button>

                    <div className="relative flex-1 max-w-[136px] sm:max-w-[176px] min-w-[84px]">
                      <NumericField
                        id={weightInputId}
                        allowDecimal
                        enterKeyHint="next"
                        value={isWeightSkipped ? 0 : displayWeight}
                        onValueChange={(val) => handleDisplayWeightInput(String(val))}
                        onEnter={() => setStep(3)}
                        className="w-full pr-9 text-center font-extrabold text-2xl sm:text-4xl tabular-nums h-14 sm:h-18 bg-card rounded-xl border-border"
                        aria-label={`Weight in ${weightUnit}`}
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted-foreground pointer-events-none">
                        {weightUnit.toUpperCase()}
                      </span>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Increase weight by 2.5"
                      onClick={() => handleWeightChange(weight + 2.5)}
                      className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                    >
                      +2.5
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Increase weight by 10"
                      onClick={() => handleWeightChange(weight + 10)}
                      className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                    >
                      +10
                    </Button>
                  </div>

                  {/* Preset quick selection chips */}
                  <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2" role="group" aria-label="Common weight presets">
                    {(category === "dumbbell"
                      ? [8, 12, 16, 20, 24, 30]
                      : [20, 40, 60, 80, 100, 120, 140]
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => handleWeightChange(preset)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-medium transition-colors cursor-pointer min-h-[44px] ${
                          weight === preset && !isWeightSkipped
                            ? "border-primary bg-primary text-primary-foreground font-bold"
                            : "border-border bg-card text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        {preset} kg
                      </button>
                    ))}
                  </div>

                  {/* Smart suggestion chips: prescription & previous set */}
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5">
                    {activeRx?.targetLoadKg !== undefined && (
                      <button
                        type="button"
                        onClick={() => handleWeightChange(activeRx.targetLoadKg || 0)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand/10 border border-brand/30 text-xs text-brand font-medium hover:bg-brand/20 transition-colors cursor-pointer min-h-[44px]"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Coach Prescribed: <strong>{activeRx.targetLoadKg} kg</strong> ({Math.round(activeRx.targetLoadKg * 2.20462)} lbs)</span>
                      </button>
                    )}
                    {loggedSetsForExercise.length > 0 && (
                      <button
                        type="button"
                        onClick={() => handleWeightChange(loggedSetsForExercise[loggedSetsForExercise.length - 1].completedWeightKg)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-secondary/80 border border-border text-xs text-foreground font-medium hover:bg-secondary transition-colors cursor-pointer min-h-[44px]"
                      >
                        <Clock className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                        <span>Previous Set: <strong>{loggedSetsForExercise[loggedSetsForExercise.length - 1].completedWeightKg} kg</strong></span>
                      </button>
                    )}
                  </div>

                  {/* Skip option for bodyweight / unweighted */}
                  <div className="pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => {
                          setIsWeightSkipped(true);
                          setWeight(0);
                          setStep(3);
                        }}
                        className="text-xs text-muted-foreground hover:text-foreground cursor-pointer min-h-[44px]"
                      >
                        {tx("Skip — This exercise doesn't use additional weight", "Saltar — Este ejercicio no usa peso adicional")}
                      </Button>
                    </div>
                  </div>
              </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* STEP 3: REPETITIONS / DURATION / DISTANCE */}
            {/* --------------------------------------------------------------------- */}
            {step === 3 && (
              <div className="space-y-5 text-center">
                {/* Movement banner with photo & technique button */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-secondary/60 border border-border flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 text-left min-w-0">
                    <button
                      type="button"
                      onClick={() => setShowTechniqueGuide(true)}
                      className="w-10 h-10 rounded-lg bg-card border border-border overflow-hidden shrink-0 group relative p-0.5 cursor-pointer hover:border-brand/60"
                      title="View 2-pose demonstration"
                      aria-label={`View poses for ${exerciseName}`}
                    >
                      {currentExerciseThumb ? (
                        <img
                          src={currentExerciseThumb}
                          alt={exerciseName}
                          loading="lazy"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                          <Dumbbell className="w-4 h-4" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-brand/15 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Eye className="w-3 h-3 text-brand" />
                      </div>
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-foreground truncate">{exerciseName}</span>
                        <button
                          type="button"
                          onClick={() => setShowTechniqueGuide(true)}
                          className="text-[11px] font-medium text-brand hover:underline inline-flex items-center gap-0.5 cursor-pointer bg-brand/5 px-1.5 py-0.5 rounded border border-brand/20"
                        >
                          <Eye className="w-3 h-3 text-brand" />
                          <span>Poses</span>
                        </button>
                      </div>
                      <span className="text-[11px] text-muted-foreground capitalize block truncate">
                        {category} movement
                      </span>
                    </div>
                  </div>
                  <span className="text-brand font-mono font-bold text-sm shrink-0">
                    {isWeightSkipped ? "Bodyweight" : `${weight} kg`}
                  </span>
                </div>

                {/* Case 1: Standard Reps */}
                {!isTimedExercise && !isCardio && (
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                      Repetitions Completed:
                    </span>

                    <div className="flex items-center justify-center gap-1.5 sm:gap-2.5 w-full">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Decrease reps by 5"
                        onClick={() => setReps(r => Math.max(0, r - 5))}
                        className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                      >
                        -5
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Decrease reps by 1"
                        onClick={() => setReps(r => Math.max(0, r - 1))}
                        className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-lg min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                      >
                        <Minus className="w-4 h-4 sm:w-5 sm:h-5" />
                      </Button>

                      <div className="relative flex-1 max-w-[136px] sm:max-w-[160px] min-w-[84px]">
                        <NumericField
                          id={repsInputId}
                          min={1}
                          enterKeyHint="next"
                          value={reps}
                          onValueChange={(val) => setReps(Math.max(0, val))}
                          onEnter={() => {
                            if (reps >= 1) setStep(4);
                          }}
                          className={`w-full pr-11 text-center font-extrabold text-2xl sm:text-4xl tabular-nums h-14 sm:h-18 bg-card rounded-xl ${
                            reps < 1 ? "border-destructive" : "border-border"
                          }`}
                          aria-label="Repetitions completed"
                        />
                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-muted-foreground pointer-events-none">
                          REPS
                        </span>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Increase reps by 1"
                        onClick={() => setReps(r => r + 1)}
                        className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-lg min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                      >
                        <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Increase reps by 5"
                        onClick={() => setReps(r => r + 5)}
                        className="h-11 w-11 sm:h-13 sm:w-13 font-bold text-xs min-h-[44px] min-w-[44px] sm:min-h-[52px] sm:min-w-[52px] rounded-xl shrink-0 px-0"
                      >
                        +5
                      </Button>
                    </div>
                    {reps < 1 && (
                      <p role="alert" className="text-xs font-semibold text-destructive text-center pt-1">
                        {tx("Enter at least 1 rep to continue.", "Ingresa al menos 1 repetición para continuar.")}
                      </p>
                    )}

                    {/* Quick Rep Preset Chips */}
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2" role="group" aria-label="Common rep targets">
                      {[5, 8, 10, 12, 15, 20].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setReps(preset)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-medium transition-colors cursor-pointer min-h-[44px] ${
                            reps === preset
                              ? "border-primary bg-primary text-primary-foreground font-bold"
                              : "border-border bg-card text-muted-foreground hover:bg-secondary"
                          }`}
                        >
                          {preset} reps
                        </button>
                      ))}
                    </div>

                    {/* Smart suggestion chip for reps */}
                    {activeRx?.repTarget && (
                      <div className="flex justify-center pt-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const pReps = parseInt(String(activeRx.repTarget).split("-")[0]);
                            if (!isNaN(pReps)) setReps(pReps);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand/10 border border-brand/30 text-xs text-brand font-medium hover:bg-brand/20 transition-colors cursor-pointer min-h-[44px]"
                        >
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Coach Prescribed Target: <strong>{activeRx.repTarget} reps</strong></span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Case 2: Duration-based (Plank, Isometric) */}
                {isTimedExercise && !isCardio && (
                  <div className="space-y-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                      {tx("Hold Duration (Seconds):", "Tiempo de Retención (Segundos):")}
                    </span>

                    <div className="flex items-center justify-center gap-3">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setHoldSecondsTotal(Math.max(5, totalHoldSeconds - 15))}
                        className="h-13 w-13 font-bold text-xs min-h-[52px] min-w-[52px] rounded-xl"
                      >
                        -15s
                      </Button>
                      <div className="relative">
                        <NumericField
                          min={5}
                          emptyFallbackValue={30}
                          value={totalHoldSeconds}
                          onValueChange={(totalSec) => setHoldSecondsTotal(totalSec)}
                          onEnter={() => setStep(4)}
                          className="text-center font-extrabold text-3xl sm:text-4xl tabular-nums h-18 w-36 sm:w-40 bg-card rounded-xl border-border"
                          aria-label="Hold duration in seconds"
                        />
                        <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground pointer-events-none">
                          SEC
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setHoldSecondsTotal(totalHoldSeconds + 15)}
                        className="h-13 w-13 font-bold text-xs min-h-[52px] min-w-[52px] rounded-xl"
                      >
                        +15s
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                      {[30, 45, 60, 90, 120].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setHoldSecondsTotal(sec)}
                          className={`px-3 py-1.5 rounded-lg border text-xs font-mono min-h-[44px] cursor-pointer ${
                            totalHoldSeconds === sec
                              ? "border-primary bg-primary text-primary-foreground font-bold"
                              : "border-border bg-card text-muted-foreground hover:bg-secondary"
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Case 3: Cardio / Distance-Duration */}
                {isCardio && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="p-3 rounded-xl bg-card border border-border space-y-2">
                        <span className="text-xs font-bold uppercase text-muted-foreground">Duration (Minutes):</span>
                        <div className="flex items-center justify-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setMinutes(m => Math.max(1, m - 1))}
                            className="h-11 w-11 font-bold text-sm min-h-[44px] min-w-[44px]"
                          >
                            -1
                          </Button>
                          <NumericField
                            min={1}
                            clearOnZero={false}
                            value={minutes}
                            onValueChange={(val) => setMinutes(Math.max(1, val))}
                            onEnter={() => setStep(4)}
                            className="text-center font-bold text-xl h-11 w-24 bg-card"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setMinutes(m => m + 1)}
                            className="h-11 w-11 font-bold text-sm min-h-[44px] min-w-[44px]"
                          >
                            +1
                          </Button>
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-card border border-border space-y-2">
                        <span className="text-xs font-bold uppercase text-muted-foreground">Distance (KM):</span>
                        <div className="flex items-center justify-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setDistanceKm(d => Math.max(0.1, Math.round((d - 0.5) * 10) / 10))}
                            className="h-11 w-11 font-bold text-xs min-h-[44px] min-w-[44px]"
                          >
                            -0.5
                          </Button>
                          <NumericField
                            allowDecimal
                            value={distanceKm}
                            onValueChange={(val) => setDistanceKm(Math.max(0, val))}
                            onEnter={() => setStep(4)}
                            className="text-center font-bold text-xl h-11 w-24 bg-card"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setDistanceKm(d => Math.round((d + 0.5) * 10) / 10)}
                            className="h-11 w-11 font-bold text-xs min-h-[44px] min-w-[44px]"
                          >
                            +0.5
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* STEP 4: NUMBER OF SETS */}
            {/* --------------------------------------------------------------------- */}
            {step === 4 && (
              <div className="space-y-5 text-center">
                {/* Movement banner with photo & technique button */}
                <div className="p-2.5 sm:p-3 rounded-xl bg-secondary/60 border border-border flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 text-left min-w-0">
                    <button
                      type="button"
                      onClick={() => setShowTechniqueGuide(true)}
                      className="w-10 h-10 rounded-lg bg-card border border-border overflow-hidden shrink-0 group relative p-0.5 cursor-pointer hover:border-brand/60"
                      title="View 2-pose demonstration"
                      aria-label={`View poses for ${exerciseName}`}
                    >
                      {currentExerciseThumb ? (
                        <img
                          src={currentExerciseThumb}
                          alt={exerciseName}
                          loading="lazy"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                          <Dumbbell className="w-4 h-4" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-brand/15 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                        <Eye className="w-3 h-3 text-brand" />
                      </div>
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-foreground truncate">{exerciseName}</span>
                        <button
                          type="button"
                          onClick={() => setShowTechniqueGuide(true)}
                          className="text-[11px] font-medium text-brand hover:underline inline-flex items-center gap-0.5 cursor-pointer bg-brand/5 px-1.5 py-0.5 rounded border border-brand/20"
                        >
                          <Eye className="w-3 h-3 text-brand" />
                          <span>Poses</span>
                        </button>
                      </div>
                      <span className="text-[11px] text-muted-foreground capitalize block truncate">
                        {category} movement
                      </span>
                    </div>
                  </div>
                  <span className="text-brand font-mono font-bold text-sm shrink-0">
                    {isWeightSkipped ? "Bodyweight" : `${weight} kg`} × {reps} reps
                  </span>
                </div>

                <div className="space-y-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground block">
                    How many sets did you complete?
                  </span>

                  <div className="flex items-center justify-center gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Decrease sets by 1"
                      onClick={() => setSetsCount(s => Math.max(1, s - 1))}
                      className="h-13 w-13 font-bold text-lg min-h-[52px] min-w-[52px] rounded-xl"
                    >
                      <Minus className="w-5 h-5" />
                    </Button>

                    <div className="relative">
                      <NumericField
                        id={setsInputId}
                        min={1}
                        max={20}
                        clearOnZero={false}
                        emptyFallbackValue={1}
                        enterKeyHint="done"
                        value={setsCount}
                        onValueChange={(val) => setSetsCount(Math.max(1, val))}
                        onEnter={() => setStep(5)}
                        className="text-center font-extrabold text-3xl sm:text-4xl tabular-nums h-18 w-36 sm:w-40 bg-card rounded-xl border-border"
                        aria-label="Total sets completed"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground pointer-events-none">
                        SETS
                      </span>
                    </div>

                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Increase sets by 1"
                      onClick={() => setSetsCount(s => Math.min(20, s + 1))}
                      className="h-13 w-13 font-bold text-lg min-h-[52px] min-w-[52px] rounded-xl"
                    >
                      <Plus className="w-5 h-5" />
                    </Button>
                  </div>

                  {/* Preset quick selection chips */}
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2" role="group" aria-label="Common set counts">
                    {[1, 2, 3, 4, 5].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSetsCount(preset)}
                        className={`px-3.5 py-1.5 rounded-lg border text-xs font-mono font-medium transition-colors cursor-pointer min-h-[44px] ${
                          setsCount === preset
                            ? "border-primary bg-primary text-primary-foreground font-bold"
                            : "border-border bg-card text-muted-foreground hover:bg-secondary"
                        }`}
                      >
                        {preset} {preset === 1 ? "set" : "sets"}
                      </button>
                    ))}
                  </div>

                  {/* Default uniform sets assumption */}
                  <div className="p-3.5 rounded-xl bg-secondary/50 border border-border flex items-center justify-center gap-2 text-xs text-muted-foreground max-w-sm mx-auto">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>All <strong>{setsCount} sets</strong> will be recorded with the same weight and reps by default.</span>
                  </div>

                  {activeRx && (
                    <p className="text-xs text-muted-foreground pt-1">
                      Prescribed program calls for <strong className="text-foreground">{activeRx.sets} sets</strong> (You may log fewer or more).
                    </p>
                  )}

                  {/* Optional Customization Accordion */}
                  <div className="pt-3 border-t border-border/70 text-left">
                    <button
                      type="button"
                      onClick={() => setIsCustomizingSets(prev => !prev)}
                      className="text-xs font-semibold text-brand hover:underline flex items-center gap-1 cursor-pointer min-h-[44px]"
                    >
                      <span>{isCustomizingSets ? "Hide individual set customization" : "Customize weight & reps for individual sets"}</span>
                    </button>

                    {isCustomizingSets && (
                      <div className="space-y-2 mt-2 p-3 rounded-xl bg-card border border-border">
                        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Fine-tune individual sets:
                        </span>
                        {customSets.map((cSet, idx) => (
                          <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-xs py-1.5 border-b border-border/40 last:border-b-0">
                            <span className="font-bold text-foreground w-12 shrink-0">Set {cSet.setNumber}:</span>
                            <div className="flex items-center gap-1.5">
                              <NumericField
                                allowDecimal
                                value={cSet.weight}
                                onValueChange={(val) => {
                                  setCustomSets(cs => cs.map((item, i) => (i === idx ? { ...item, weight: val } : item)));
                                }}
                                className="h-9 w-18 text-center font-mono text-base sm:text-xs bg-secondary"
                                aria-label={`Weight for set ${cSet.setNumber}`}
                              />
                              <span className="text-muted-foreground">kg ×</span>
                              <NumericField
                                value={cSet.reps}
                                onValueChange={(val) => {
                                  setCustomSets(cs => cs.map((item, i) => (i === idx ? { ...item, reps: val } : item)));
                                }}
                                className="h-9 w-16 text-center font-mono text-base sm:text-xs bg-secondary"
                                aria-label={`Reps for set ${cSet.setNumber}`}
                              />
                              <span className="text-muted-foreground">reps</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* --------------------------------------------------------------------- */}
            {/* STEP 5: REVIEW AND CONFIRM */}
            {/* --------------------------------------------------------------------- */}
            {step === 5 && (
              <div className="space-y-5">
                {/* Summary Card */}
                <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border space-y-3.5 shadow-sm">
                  <div className="flex items-center justify-between border-b border-border/80 pb-3">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {tx("Exercise Summary", "Resumen del Ejercicio")}
                    </span>
                    <Badge variant="secondary" className="font-mono text-xs px-2.5 py-0.5">
                      {setsCount} {setsCount === 1 ? tx("Set Planned", "Serie Planeada") : tx("Sets Planned", "Series Planeadas")}
                    </Badge>
                  </div>

                  <div className="space-y-2 text-sm">
                    <div className="flex justify-between items-center py-1 border-b border-border/40">
                      <span className="text-muted-foreground">{tx("Exercise:", "Ejercicio:")}</span>
                      <div className="flex items-center gap-2">
                        {currentExerciseThumb && (
                          <img
                            src={currentExerciseThumb}
                            alt=""
                            className="w-7 h-7 object-contain rounded-md bg-secondary/80 p-0.5 border border-border shrink-0"
                          />
                        )}
                        <strong className="text-foreground text-base">{exerciseName}</strong>
                        <button
                          type="button"
                          onClick={() => setShowTechniqueGuide(true)}
                          className="text-[11px] font-medium text-brand hover:underline inline-flex items-center gap-0.5 cursor-pointer ml-1 bg-brand/5 px-1.5 py-0.5 rounded border border-brand/20"
                          title={tx("Inspect 2-pose demonstration", "Ver demostración en 2 fases")}
                        >
                          <Eye className="w-3 h-3 text-brand" />
                          <span>{tx("Poses", "Fases")}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-border/40">
                      <span className="text-muted-foreground">
                        {isCardio ? tx("Mode:", "Modo:") : tx("Weight:", "Peso:")}
                      </span>
                      <strong className="text-foreground">
                        {isCardio
                          ? tx("Cardio / Timed (No Load)", "Cardio / Tiempo (Sin Carga)")
                          : isIsoHold && !usesLoad
                            ? tx("Timed Hold (No Load)", "Retención por Tiempo (Sin Carga)")
                            : isWeightSkipped || (isPureBodyweight && weight === 0)
                              ? tx("Bodyweight (No added weight)", "Peso Corporal (Sin carga extra)")
                              : `${weight} kg (${Math.round(weight * 2.20462)} lbs)`}
                      </strong>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-border/40">
                      <span className="text-muted-foreground">
                        {isIsoHold ? tx("Hold Duration:", "Tiempo:") : isCardio ? tx("Distance & Time:", "Distancia y Tiempo:") : tx("Reps per Set:", "Reps por Serie:")}
                      </span>
                      <strong className="text-foreground">
                        {isIsoHold
                          ? totalHoldSeconds >= 120
                            ? `${minutes} min ${seconds > 0 ? `${seconds}s` : ""}`
                            : `${totalHoldSeconds}s`
                          : isCardio
                            ? `${distanceKm} km / ${minutes} min`
                            : `${reps} reps`}
                      </strong>
                    </div>

                    <div className="flex justify-between items-center py-1 border-b border-border/40">
                      <span className="text-muted-foreground">{tx("Sets to Log:", "Series a Registrar:")}</span>
                      <strong className="text-brand font-mono font-bold text-base">{setsCount}</strong>
                    </div>

                    {!isWeightSkipped && reps > 0 && !isTimedExercise && (
                      <div className="flex justify-between items-center py-1 text-xs text-muted-foreground">
                        <span>{tx("Total Estimated Volume:", "Volumen Total Estimado:")}</span>
                        <span className="font-mono font-semibold text-foreground">
                          {(weight * reps * setsCount).toLocaleString()} kg
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Confirm Buttons */}
                <div className="space-y-2.5 pt-2">
                  <Button
                    type="button"
                    variant="default"
                    disabled={isSubmitting}
                    onClick={() => handleCommitLogs(setsCount)}
                    className="w-full font-bold text-base min-h-[56px] rounded-2xl shadow-md cursor-pointer flex items-center justify-center gap-2"
                    aria-label={tx("Save Exercise", "Guardar Ejercicio")}
                  >
                    <Check className="w-5 h-5" aria-hidden="true" />
                    <span>{isSubmitting ? tx("Saving...", "Guardando...") : tx("Save Exercise", "Guardar Ejercicio")}</span>
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setStep(4)}
                    className="w-full font-semibold text-xs min-h-[48px] rounded-xl border-border cursor-pointer"
                  >
                    {tx("Go Back and Edit", "Volver y Editar")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <DialogFooter
        className={`mx-0 mb-0 rounded-none bg-transparent border-t border-border/80 px-4 sm:px-6 py-2.5 sm:py-3 shrink-0 flex-row items-center justify-between sm:justify-between ${
          mode === "batch" && step === 1 && isCompactKeyboardHeader ? "hidden sm:flex" : "flex"
        }`}
      >
        {mode === "batch" && step >= 2 && step <= 4 ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (step === 2) setStep(1);
                else if (step === 3) setStep(isPureBodyweight ? 1 : 2);
                else setStep(3);
              }}
              className="gap-1.5 text-xs text-muted-foreground hover:text-foreground min-h-[44px] rounded-xl"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{tx("Back", "Atrás")}</span>
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={step === 3 && !isTimedExercise && !isCardio && reps < 1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (step === 2) setStep(3);
                else if (step === 3) {
                  if (!isTimedExercise && !isCardio && reps < 1) return;
                  setStep(4);
                } else setStep(5);
              }}
              className="gap-1.5 font-bold text-xs sm:text-sm min-h-[44px] px-4 sm:px-5 rounded-xl cursor-pointer disabled:opacity-50"
            >
              <span>
                {step === 2
                  ? isTimedExercise
                    ? tx("Next: Duration", "Siguiente: Duración")
                    : isCardio
                      ? tx("Next: Distance & Time", "Siguiente: Distancia")
                      : tx("Next: Repetitions", "Siguiente: Repeticiones")
                  : step === 3
                    ? tx("Next: Sets", "Siguiente: Series")
                    : tx("Review & Confirm", "Revisar y Confirmar")}
              </span>
              <ArrowRight className="w-4 h-4" />
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="text-xs text-muted-foreground hover:text-foreground min-h-[44px]"
            >
              {tx("Cancel", "Cancelar")}
            </Button>

            {session.sets.length > 0 && step !== 6 && (
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => {
                  completeWorkoutSession();
                  triggerOptimizedConfetti({ particleCount: 40, spread: 60 });
                  onOpenChange(false);
                }}
                className="text-xs font-semibold min-h-[44px] px-4 rounded-xl"
              >
                {tx("Complete Workout Session", "Completar Sesión de Entreno")}
              </Button>
            )}
          </>
        )}
      </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Form & Technique Guide Modal with 2-Pose Demonstration */}
    <ExerciseDetailModal
      exerciseId={selectedExId || null}
      exerciseName={exerciseName}
      open={showTechniqueGuide}
      onOpenChange={setShowTechniqueGuide}
    />
  </>
  );
}
