"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { NumericField } from "@/components/shared/NumericField";
import {
  Edit3,
  ArrowRight,
  Plus,
  Sparkles,
  Sliders,
  BellRing,
  X,
  CheckCircle2,
} from "lucide-react";
import { WorkoutLoggerModal } from "@/components/athlete/WorkoutLoggerModal";
import { BonoboCompanionCard } from "@/components/companion/BonoboCompanionCard";
import { DailyMicroWin } from "@/components/companion/DailyMicroWin";
import { FlyingSnackOverlay } from "@/components/companion/FlyingSnackOverlay";
import { BonoboAssistantSheet } from "@/components/companion/BonoboAssistantSheet";
import {
  loadCompanionState,
  saveCompanionState,
  CompanionState,
  CompanionMode,
} from "@/lib/companion";
import {
  loadDismissedReminderIds,
  dismissReminderForToday,
  AthleteReminderId,
} from "@/lib/athleteReminders";
import {
  loadCoachNudges,
  dismissCoachNudgeForAthlete,
  getMadridTodayIsoDate,
  CoachNudgeRecord,
} from "@/lib/coachSchedule";
import { triggerOptimizedConfetti } from "@/lib/performance";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import { isXpEligibleSet } from "@/lib/programSections";
import { useLanguage } from "@/lib/i18n";
import { useWeightUnit } from "@/lib/useWeightUnit";
import { convertWeight } from "@/lib/utils";

interface AthleteHomeDashboardProps {
  onGoToTraining: () => void;
  onOpenMessages?: () => void;
}

export function AthleteHomeDashboard({
  onGoToTraining,
}: AthleteHomeDashboardProps) {
  const { state, currentUser, updateAthleteProfile, completeWorkoutAsPrescribed } = useAuth();
  const { locale, tx } = useLanguage();
  const [weightUnit] = useWeightUnit(currentUser?.id);

  // Resolve active athlete and session/program safely
  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, program, prescriptions, plannedSets, isRestDay } = resolveActiveSessionContext(state);

  // Workout set calculations (Main Set sets only; warm-up & activation stay optional)
  const completedSets = session.sets.filter(isXpEligibleSet).length;
  const remainingSets = Math.max(0, plannedSets - completedSets);
  const isCompleted = !isRestDay && (session.status === "completed" || (plannedSets > 0 && completedSets >= plannedSets));
  const isInProgress = completedSets > 0 && !isCompleted;

  // Modals & companion state
  const [editOpen, setEditOpen] = useState(false);
  const [loggerOpen, setLoggerOpen] = useState(false);
  const [bonoboSheetOpen, setBonoboSheetOpen] = useState(false);
  const [companion, setCompanion] = useState<CompanionState>(loadCompanionState);
  const [dismissedReminders, setDismissedReminders] = useState<AthleteReminderId[]>([]);
  const [coachNudge, setCoachNudge] = useState<CoachNudgeRecord | null>(null);
  const [quickCompleteMsg, setQuickCompleteMsg] = useState<string | null>(null);
  const [tempWeight, setTempWeight] = useState<number>(athlete?.weightKg || 75);
  const [tempHeight, setTempHeight] = useState<number>(athlete?.heightCm || 178);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    setDismissedReminders(loadDismissedReminderIds());
    const syncNudge = () => {
      const todayIso = getMadridTodayIsoDate();
      const match = loadCoachNudges().find(
        (n) =>
          (n.athleteId === (athlete?.id || currentUser?.id || "usr-athlete-1") ||
            n.athleteId === "usr-athlete-1") &&
          n.date === todayIso &&
          !n.dismissed
      );
      setCoachNudge(match || null);
    };
    syncNudge();
    const handleUpdated = (e: Event) => {
      const custom = e as CustomEvent<CompanionState>;
      if (custom.detail) setCompanion(custom.detail);
    };
    const handleDismissSync = (e: Event) => {
      const custom = e as CustomEvent<AthleteReminderId[]>;
      if (Array.isArray(custom.detail)) setDismissedReminders(custom.detail);
    };
    window.addEventListener("coachpro_bonobo_updated", handleUpdated);
    window.addEventListener("coachpro_reminders_updated", handleDismissSync);
    window.addEventListener("coachpro_nudge_updated", syncNudge);
    return () => {
      window.removeEventListener("coachpro_bonobo_updated", handleUpdated);
      window.removeEventListener("coachpro_reminders_updated", handleDismissSync);
      window.removeEventListener("coachpro_nudge_updated", syncNudge);
    };
  }, [athlete?.id, currentUser?.id]);

  const handleQuickCompleteAsPlanned = () => {
    const filled = completeWorkoutAsPrescribed();
    triggerOptimizedConfetti({ particleCount: 40, spread: 60 });
    setQuickCompleteMsg(
      locale === "es"
        ? `¡Listo! Se registraron ${filled > 0 ? filled : plannedSets} series según tu plan (+50 XP y +2 🍌).`
        : `Done! Logged ${filled > 0 ? filled : plannedSets} sets as planned (+50 XP & +2 🍌).`
    );
    setTimeout(() => setQuickCompleteMsg(null), 4500);
  };

  const weightKg = athlete?.weightKg || 0;
  const weightLbs = weightKg > 0 ? Math.round(weightKg * 2.20462) : 0;
  const adherence = athlete?.adherencePercentage ?? 0;
  const streak = athlete?.currentStreakDays ?? 0;
  const totalWorkouts = athlete?.totalWorkoutsCompleted ?? 0;
  const readiness = athlete?.readinessScore ?? 0;

  const toggleCompanionMode = () => {
    const nextMode: CompanionMode =
      companion.mode === "gamified" ? "pro_minimalist" : "gamified";
    const updated = { ...companion, mode: nextMode };
    setCompanion(updated);
    saveCompanionState(updated);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!athlete) return;
    const ok = await updateAthleteProfile(athlete.id, {
      weightKg: tempWeight,
      heightCm: tempHeight,
      age: athlete.age,
    });
    if (!ok) return;
    setSavedSuccess(true);
    setTimeout(() => {
      setSavedSuccess(false);
      setEditOpen(false);
    }, 650);
  };

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* Global Interactive Flying Snack Physics Layer */}
      <FlyingSnackOverlay />

      {/* 1. Calm Editorial Header */}
      <header className="flex flex-wrap items-center justify-between gap-3 pb-1">
        <div className="min-w-0">
          <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
            {new Date().toLocaleDateString(locale === "es" ? "es-ES" : "en-US", {
              weekday: "long",
              month: "short",
              day: "numeric",
            })}
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground heading-tight mt-0.5 truncate">
            {tx("Hey", "Hola")}, {(athlete?.name || currentUser?.name || tx("Athlete", "Atleta")).split(" ")[0]}
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleCompanionMode}
            className="h-9 px-3 rounded-lg text-xs text-muted-foreground hover:text-foreground gap-1.5"
            title={tx("Switch between Companion and Pro Minimalist layout", "Cambiar entre Vista Compañero y Vista Pro")}
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{companion.mode === "gamified" ? tx("Pro View", "Vista Pro") : tx("Companion", "Compañero")}</span>
          </Button>

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => setBonoboSheetOpen(true)}
            className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tx("Ask Bonobo", "Pregunta a Bonobo")}</span>
          </Button>
        </div>
      </header>

      {/* Friendly Coach Nudge Strip + 1-Tap Done-as-Planned for tired post-workout clients */}
      {!isCompleted && coachNudge && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border border-brand/35 bg-brand/10 text-xs">
          <div className="flex items-start gap-2.5 min-w-0">
            <Sparkles className="w-4 h-4 text-brand shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-foreground font-medium leading-snug">
              {locale === "es" ? coachNudge.messageEs : coachNudge.messageEn}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={handleQuickCompleteAsPlanned}
              className="h-9 px-3.5 text-xs font-semibold rounded-xl gap-1.5 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tx("Done as Planned", "Hecho Según Plan")}</span>
            </Button>
            <button
              type="button"
              aria-label={tx("Dismiss nudge", "Ocultar aviso")}
              onClick={() => dismissCoachNudgeForAthlete(coachNudge.athleteId)}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {quickCompleteMsg && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 px-4 py-3 rounded-2xl border border-success/35 bg-success/10 text-success text-xs font-semibold"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{quickCompleteMsg}</span>
        </div>
      )}

      {/* Post-Workout Unlogged Reminder Strip (dismissible, zero clutter) */}
      {!isCompleted &&
        ((completedSets === 0 && !dismissedReminders.includes("workout_unlogged")) ||
          (isInProgress && !dismissedReminders.includes("workout_unfinished"))) && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border border-warning/35 bg-warning/10 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <BellRing className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
              <p className="text-foreground font-medium leading-snug">
                {completedSets === 0
                  ? tx(
                      "You haven't logged today's workout yet — log your sets right after your session!",
                      "Aún no registraste el entreno de hoy — ¡anota tus series justo al terminar!"
                    )
                  : tx(
                      `${remainingSets} set${remainingSets === 1 ? "" : "s"} still unlogged — finish logging after your last rep so your streak counts.`,
                      `Faltan ${remainingSets} ${remainingSets === 1 ? "serie" : "series"} por registrar — termínalas después de entrenar para mantener la racha.`
                    )}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => setLoggerOpen(true)}
                className="h-8 px-3 text-[11px] font-semibold rounded-lg"
              >
                {tx("Log After Workout", "Registrar Entreno")}
              </Button>
              <button
                type="button"
                aria-label={tx("Remind me later", "Recordar más tarde")}
                onClick={() =>
                  setDismissedReminders(
                    dismissReminderForToday(
                      completedSets === 0 ? "workout_unlogged" : "workout_unfinished"
                    )
                  )
                }
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* 2. Today's Session (Consolidated Mission + Progress + Launch) */}
      <Card className="border-border bg-card">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[11px] font-mono uppercase tracking-wider text-brand font-semibold">
                {tx("Today's Session", "Sesión de Hoy")}
              </span>
              <span className="text-border">•</span>
              <span className="text-xs text-muted-foreground truncate">
                {program?.title || session.programTitle || tx("Strength Program", "Programa de Fuerza")}
              </span>
            </div>

            <Badge
              variant="outline"
              className={
                isCompleted
                  ? "text-[11px] font-medium shrink-0 border-success/30 bg-success/10 text-success"
                  : "text-[11px] font-medium shrink-0"
              }
            >
              {isCompleted
                ? tx("Completed", "Completado")
                : isInProgress
                ? tx(`${remainingSets} sets left`, `Faltan ${remainingSets} series`)
                : tx("Ready to Train", "Listo para Entrenar")}
            </Badge>
          </div>

          <div className="space-y-0.5">
            <h2 className="text-lg sm:text-xl font-bold text-foreground heading-tight">
              {session.dayName || tx("Strength & Power Session", "Sesión de Fuerza y Potencia")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {prescriptions.length > 0
                ? tx(`${prescriptions.length} exercises`, `${prescriptions.length} ejercicios`)
                : tx("Open session", "Sesión libre")}
            </p>
          </div>

          {plannedSets > 0 && (
            <div className="space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-muted-foreground font-medium">
                  {tx("Session Progress", "Progreso de Sesión")}
                </span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {completedSets} / {plannedSets} {tx("sets", "series")}
                </span>
              </div>
              <Progress
                value={Math.min(100, Math.round((completedSets / plannedSets) * 100))}
                className="h-1.5"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button
              type="button"
              variant="default"
              onClick={onGoToTraining}
              className="flex-1 h-11 rounded-xl text-xs sm:text-sm font-semibold gap-2 min-w-[140px]"
            >
              <span>
                {isCompleted
                  ? tx("Review Session", "Revisar Sesión")
                  : isInProgress
                  ? tx("Continue Workout", "Seguir Entreno")
                  : tx("Start Workout", "Empezar Entreno")}
              </span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Button>

            {!isCompleted && prescriptions.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                onClick={handleQuickCompleteAsPlanned}
                className="h-11 px-3.5 rounded-xl text-xs font-semibold gap-1.5 shrink-0 cursor-pointer"
                title={tx("Finish today's session using Coach targets in 1 tap", "Registrar todo según el plan en 1 toque")}
              >
                <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" />
                <span>{tx("Done as Planned", "Hecho Según Plan")}</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => setLoggerOpen(true)}
              className="h-11 px-4 rounded-xl text-xs font-semibold gap-1.5 shrink-0"
              aria-label={tx("Quick log workout set", "Registro rápido de serie")}
            >
              <Plus className="w-4 h-4 text-brand" aria-hidden="true" />
              <span>{tx("Quick Log", "Registro Rápido")}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* 3. Consolidated 4-Metric Strip (Zero Duplicated Stats, Instant Tabular Numerals) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3.5 rounded-2xl border border-border bg-card flex flex-col justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {tx("Readiness", "Energía")}
          </span>
          <div className="text-xl font-bold text-foreground tabular-nums mt-1">
            {readiness > 0 ? (
              <>
                {readiness}
                <span className="text-xs font-normal text-muted-foreground">/10</span>
              </>
            ) : (
              "—"
            )}
          </div>
          <span className="text-[11px] text-success font-medium mt-0.5 truncate tabular-nums">
            {athlete?.sleepHours ? `${athlete.sleepHours}h ${tx("sleep", "sueño")}` : tx("No check-in yet", "Sin chequeo aún")}
          </span>
        </div>

        <div className="p-3.5 rounded-2xl border border-border bg-card flex flex-col justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {tx("Streak", "Racha")}
          </span>
          <div className="text-xl font-bold text-foreground tabular-nums mt-1">
            {streak}
            <span className="text-xs font-normal text-muted-foreground ml-1">{tx("days", "días")}</span>
          </div>
          <span className="text-[11px] text-muted-foreground mt-0.5 truncate tabular-nums">
            {totalWorkouts} {tx("sessions", "sesiones")}
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setTempWeight(athlete?.weightKg ?? 75);
            setTempHeight(athlete?.heightCm ?? 178);
            setEditOpen(true);
          }}
          className="p-3.5 rounded-2xl border border-border bg-card hover:bg-secondary/40 text-left flex flex-col justify-between transition-colors duration-150 active:scale-[0.98] cursor-pointer"
          aria-label={tx("Update body measurements", "Actualizar medidas corporales")}
        >
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground flex items-center justify-between w-full">
            <span>{tx("Weight", "Peso")}</span>
            <Edit3 className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
          </span>
          <div className="text-xl font-bold text-foreground tabular-nums mt-1">
            {weightKg > 0 ? (
              <>
                {convertWeight(weightKg, weightUnit)}
                <span className="text-xs font-normal text-muted-foreground ml-1">{weightUnit}</span>
              </>
            ) : (
              "—"
            )}
          </div>
          <span className="text-[11px] text-muted-foreground mt-0.5 truncate tabular-nums">
            {weightKg > 0
              ? weightUnit === "lbs"
                ? `~${weightKg} kg`
                : `~${weightLbs} lbs`
              : tx("Tap to set", "Toca para editar")}
          </span>
        </button>

        <div className="p-3.5 rounded-2xl border border-border bg-card flex flex-col justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            {tx("Adherence", "Constancia")}
          </span>
          <div className="text-xl font-bold text-foreground tabular-nums mt-1">
            {adherence}
            <span className="text-xs font-normal text-muted-foreground">%</span>
          </div>
          <span className="text-[11px] text-muted-foreground font-medium mt-0.5 truncate tabular-nums">
            {athlete?.recentPrCount ?? 0} PRs
          </span>
        </div>
      </div>

      {/* 4. Companion Zone (Compact Pro View bar vs Full Bonobo card) */}
      {companion.mode === "gamified" ? (
        <div className="space-y-3">
          <BonoboCompanionCard onOpenAssistant={() => setBonoboSheetOpen(true)} />
          <DailyMicroWin />
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card px-4 py-3 flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground">
            {tx("Pro View", "Vista Pro")}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setBonoboSheetOpen(true)}
            className="h-9 px-3 text-xs shrink-0 gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-brand" />
            <span>{tx("Ask Bonobo", "Pregunta a Bonobo")}</span>
          </Button>
        </div>
      )}

      {/* Measurements Edit Modal */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-lg rounded-2xl p-5 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold heading-tight">
              {tx("Update Body Measurements", "Actualizar Medidas")}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {tx("Keep your current weight and height synchronized with your coach.", "Mantén tu peso y altura actualizados con tu entrenador.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-2">
              <label
                htmlFor="weight-input"
                className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex justify-between"
              >
                <span>{tx("Body Weight (kg)", "Peso Corporal (kg)")}</span>
                <span className="font-mono text-foreground tabular-nums">
                  {Math.round(tempWeight * 2.20462)} lbs
                </span>
              </label>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setTempWeight((w) =>
                      Math.max(30, Math.round((w - 0.5) * 10) / 10)
                    )
                  }
                  className="h-11 w-12 text-sm font-bold min-h-[44px]"
                >
                  -0.5
                </Button>
                <NumericField
                  id="weight-input"
                  allowDecimal
                  min={20}
                  max={300}
                  clearOnZero={false}
                  value={tempWeight}
                  onValueChange={(val) => setTempWeight(val)}
                  className="text-center font-bold text-lg h-11 bg-card tabular-nums"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setTempWeight((w) => Math.round((w + 0.5) * 10) / 10)
                  }
                  className="h-11 w-12 text-sm font-bold min-h-[44px]"
                >
                  +0.5
                </Button>
              </div>
            </div>

            <div className="space-y-2">
                <label
                  htmlFor="height-input"
                  className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                >
                  {tx("Height (cm)", "Altura (cm)")}
                </label>
                <NumericField
                  id="height-input"
                  min={100}
                  max={250}
                  clearOnZero={false}
                  value={tempHeight}
                  onValueChange={(val) => setTempHeight(val)}
                  className="text-center font-bold text-lg h-11 bg-card tabular-nums"
                />
              </div>

              <DialogFooter className="mx-0 mb-0 rounded-none bg-transparent border-t border-border pt-3 px-0 pb-0">
                <div className="flex items-center justify-end gap-2 w-full">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditOpen(false)}
                    className="h-10 text-xs"
                  >
                    {tx("Cancel", "Cancelar")}
                  </Button>
                  <Button
                    type="submit"
                    variant="default"
                    size="sm"
                    className="h-10 text-xs font-semibold px-5"
                  >
                    {savedSuccess ? tx("Saved!", "¡Guardado!") : tx("Save Measurements", "Guardar Medidas")}
                  </Button>
                </div>
              </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Accessible Quick Workout Logger Modal */}
      <WorkoutLoggerModal open={loggerOpen} onOpenChange={setLoggerOpen} />

      {/* Interactive Bonobo AI Assistant Bottom Sheet */}
      <Dialog open={bonoboSheetOpen} onOpenChange={setBonoboSheetOpen}>
        <DialogContent showCloseButton={false} className="p-0 border-0 bg-transparent sm:max-w-xl ring-0">
          <BonoboAssistantSheet onClose={() => setBonoboSheetOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
