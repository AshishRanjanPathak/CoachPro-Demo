"use client";

import React, { useState } from "react";
import { triggerOptimizedConfetti } from "@/lib/performance";
import { Droplets, Moon, CheckCircle2, Zap, Sparkles } from "lucide-react";
import { soundController } from "@/lib/audio";
import { addCompanionXp, loadCompanionState, recordGrantedXpForSets, saveCompanionState } from "@/lib/companion";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveSessionContext } from "@/lib/store";
import { getMainSetPrescriptions } from "@/lib/programSections";
import { computeBatchSetXp } from "@/lib/companionCurve";
import { useLanguage } from "@/lib/i18n";

export function DailyMicroWin() {
  const { state, addWorkoutSets, addCheckIn } = useAuth();
  const { tx } = useLanguage();
  const [companion, setCompanion] = useState(loadCompanionState);
  const [workoutLogged, setWorkoutLogged] = useState(false);
  const [restDayConfirmed, setRestDayConfirmed] = useState(false);

  // Today's prescribed Main Set workout (Done as Planned / 1-tap excludes warm-up & activation)
  const { currentDay, prescriptions } = resolveActiveSessionContext(state);
  const mainPrescriptions = getMainSetPrescriptions(prescriptions);
  const prescriptionCount = mainPrescriptions.length;

  // 1. Hydration micro win
  const handleHydrate = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (companion.hasHydratedToday) return;

    soundController.playChime();
    const rect = e.currentTarget.getBoundingClientRect();
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("coachpro_fly_snack", {
          detail: { startX: rect.x + rect.width / 2, startY: rect.y, emoji: "💧" }
        })
      );
    }
    triggerOptimizedConfetti({ particleCount: 20, spread: 40, origin: { y: 0.8 } });

    const updated = {
      ...companion,
      hasHydratedToday: true,
      waterStreakDays: companion.waterStreakDays + 1
    };
    setCompanion(updated);
    saveCompanionState(updated);
    addCompanionXp(15, "Hydration Complete");
  };

  // 2. Rest Day 1-tap confirmation
  const handleRestDay = () => {
    soundController.playChime();
    setRestDayConfirmed(true);

    addCheckIn({
      readinessScore: 9,
      sorenessScore: 2,
      sleepHours: 8,
      fatigueLevel: "low",
      hasInjury: false,
      notes: "Dedicated active recovery day"
    });

    const updated = { ...companion, mood: "sleepy" as const };
    setCompanion(updated);
    saveCompanionState(updated);
    addCompanionXp(20, "Rest Day Recovery");
  };

  // 3. 1-Tap "Crushed Prescribed Workout"
  const handleOneTapWorkout = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!currentDay || prescriptionCount === 0) return;

    soundController.playLevelUp();
    const rect = e.currentTarget.getBoundingClientRect();
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("coachpro_fly_snack", {
          detail: { startX: rect.x + rect.width / 2, startY: rect.y, emoji: "🍌" }
        })
      );
    }
    triggerOptimizedConfetti({ particleCount: 30, spread: 60, origin: { y: 0.6 } });

    // Prepare sets from coach Main Set prescriptions (skip entries without an explicit positive rep target)
    const setsToLog = mainPrescriptions
      .map((rx, idx) => {
        const parsedReps = parseInt(String(rx.repTarget ?? "").split("-")[0], 10);
        if (!Number.isFinite(parsedReps) || parsedReps <= 0) return null;
        return {
          exerciseId: rx.exerciseId,
          exerciseName: rx.exerciseName,
          setNumber: idx + 1,
          prescribedWeightKg: rx.targetLoadKg || 40,
          prescribedReps: String(rx.repTarget),
          completedWeightKg: rx.targetLoadKg || 40,
          completedReps: parsedReps,
          rpe: rx.targetRpe || 8,
          section: "main" as const,
          notes: "1-Tap Quick Log",
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    if (setsToLog.length === 0) return;

    const createdIds = addWorkoutSets(setsToLog);
    setWorkoutLogged(true);
    const totalXp = computeBatchSetXp(0, setsToLog.length);
    addCompanionXp(totalXp, "1-Tap Workout Completed");
    recordGrantedXpForSets(createdIds, totalXp);
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-3.5 sm:p-4">
      <div className="flex items-center justify-between mb-2.5">
        <h4 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span>{tx("Quick Check-Ins", "Acciones Rápidas")}</span>
        </h4>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {/* 1. Hydrate */}
        <button
          type="button"
          onClick={handleHydrate}
          disabled={companion.hasHydratedToday}
          className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-[border-color,background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-h-[44px] ${
            companion.hasHydratedToday
              ? "border-success/30 bg-success/10 text-success cursor-default"
              : "border-border bg-secondary/40 hover:bg-secondary text-foreground cursor-pointer"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Droplets className={`h-4 w-4 shrink-0 ${companion.hasHydratedToday ? "text-success" : "text-brand"}`} />
            <span className="text-xs font-semibold truncate">
              {companion.hasHydratedToday
                ? tx(`Hydrated (${companion.waterStreakDays}d)`, `Hidratado (${companion.waterStreakDays}d)`)
                : tx("Hydrate", "Hidratarse")}
            </span>
          </div>
          {companion.hasHydratedToday ? (
            <CheckCircle2 className="h-4 w-4 text-success shrink-0 ml-2" />
          ) : (
            <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0 ml-2">
              +15 XP
            </span>
          )}
        </button>

        {/* 2. Rest Day Confirmation */}
        <button
          type="button"
          onClick={handleRestDay}
          disabled={restDayConfirmed}
          className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-[border-color,background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-h-[44px] ${
            restDayConfirmed
              ? "border-brand/30 bg-brand/10 text-brand cursor-default"
              : "border-border bg-secondary/40 hover:bg-secondary text-foreground cursor-pointer"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Moon className={`h-4 w-4 shrink-0 ${restDayConfirmed ? "text-brand" : "text-muted-foreground"}`} />
            <span className="text-xs font-semibold truncate">
              {restDayConfirmed ? tx("Resting", "Descansando") : tx("Rest Day", "Día Libre")}
            </span>
          </div>
          {restDayConfirmed ? (
            <CheckCircle2 className="h-4 w-4 text-brand shrink-0 ml-2" />
          ) : (
            <span className="text-[11px] font-mono text-muted-foreground tabular-nums shrink-0 ml-2">
              +20 XP
            </span>
          )}
        </button>

        {/* 3. 1-Tap Prescribed Workout */}
        <button
          type="button"
          onClick={handleOneTapWorkout}
          disabled={workoutLogged}
          className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-left transition-[border-color,background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.98] min-h-[44px] ${
            workoutLogged
              ? "border-success/30 bg-success/10 text-success cursor-default"
              : "border-border bg-secondary/40 hover:bg-secondary text-foreground cursor-pointer"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Zap className="h-4 w-4 text-success shrink-0" />
            <span className="text-xs font-semibold truncate">
              {workoutLogged
                ? tx("Logged", "Registrado")
                : tx(`Complete ${prescriptionCount} Lifts`, `Completar ${prescriptionCount} Ej.`)}
            </span>
          </div>
          {workoutLogged ? (
            <CheckCircle2 className="h-4 w-4 text-success shrink-0 ml-2" />
          ) : (
            <span className="text-[11px] font-mono text-success tabular-nums shrink-0 ml-2">
              +{computeBatchSetXp(0, prescriptionCount)} XP
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
