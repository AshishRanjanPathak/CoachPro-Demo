"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveSessionContext } from "@/lib/store";
import {
  doesSetMatchPrescription,
  getPrescriptionSection,
  isXpEligibleSet,
} from "@/lib/programSections";
import { WorkoutLoggerModal } from "@/components/athlete/WorkoutLoggerModal";
import { ExerciseDetailModal } from "@/components/exercise/ExerciseDetailModal";
import {
  resolveExerciseThumbnail,
  resolveExerciseMeta,
  formatPrescriptionTarget,
} from "@/lib/exercises";
import { useLanguage } from "@/lib/i18n";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Dumbbell,
  Play,
  CheckCircle2,
  RotateCcw,
  Calendar,
  Plus,
  Eye
} from "lucide-react";

export function TrainingWorkspaceView() {
  const { state, resetWorkoutSession, completeWorkoutAsPrescribed } = useAuth();
  const { locale, tx } = useLanguage();
  const [quickDoneBanner, setQuickDoneBanner] = useState<string | null>(null);
  const [loggerOpen, setLoggerOpen] = useState(false);
  const [selectedExerciseId, setSelectedExerciseId] = useState<string | undefined>(undefined);
  const [detailModalExercise, setDetailModalExercise] = useState<{ id: string; name: string } | null>(null);
  const [loggerMode, setLoggerMode] = useState<"quick_set" | "batch">("quick_set");
  const [currentDateStr, setCurrentDateStr] = useState("Tuesday, Oct 27");

  useEffect(() => {
    setCurrentDateStr(
      new Date().toLocaleDateString(locale === "es" ? "es-ES" : "en-US", {
        weekday: "long",
        month: "short",
        day: "numeric"
      })
    );
  }, [locale]);

  const { session, program, prescriptions, plannedSets: totalPrescribedSets, isRestDay } = resolveActiveSessionContext(state);

  const completedSetsCount = session.sets.filter(isXpEligibleSet).length;
  const isCompleted = !isRestDay && (session.status === "completed" || (completedSetsCount >= totalPrescribedSets && totalPrescribedSets > 0));
  const progressPercent = totalPrescribedSets > 0 ? Math.min(100, Math.round((completedSetsCount / totalPrescribedSets) * 100)) : 0;

  // Entry Point A: Log set from individual exercise card
  const handleLogExerciseCard = (exerciseId: string) => {
    setSelectedExerciseId(exerciseId);
    setLoggerMode("quick_set");
    setLoggerOpen(true);
  };

  // Entry Point B: General Quick Log action
  const handleOpenGeneralQuickLog = () => {
    setSelectedExerciseId(undefined);
    setLoggerMode("batch");
    setLoggerOpen(true);
  };

  const nextUnfinishedRx = prescriptions.find(rx => {
    const count = session.sets.filter(s => doesSetMatchPrescription(s, rx)).length;
    return count < rx.sets;
  }) || prescriptions[0];

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* 1. & 2. Training Header: Clean Matte Surface */}
      <div className="bg-card border border-border rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-brand font-semibold">
              {tx("Today's Training", "Entreno de Hoy")}
            </span>
            <span className="text-border">•</span>
            <span className="text-xs text-muted-foreground flex items-center gap-1 font-mono">
              <Calendar className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" /> {currentDateStr}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleOpenGeneralQuickLog}
              className="text-xs font-semibold h-9 px-3 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
              <span>{tx("Quick Log", "Registro Rápido")}</span>
            </Button>

            {isCompleted ? (
              <Badge variant="outline" className="text-[11px] font-medium border-success/30 bg-success/10 text-success">
                <CheckCircle2 className="w-3 h-3 mr-1" aria-hidden="true" /> {tx("Completed", "Completado")}
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[11px] font-medium">
                {tx("In Progress", "En Curso")}
              </Badge>
            )}
          </div>
        </div>

        <h2 className="text-xl sm:text-2xl font-bold heading-tight text-foreground">
          {session.dayName || tx("Strength & Conditioning Session", "Sesión de Fuerza y Acondicionamiento")}
        </h2>
        <p className="text-muted-foreground text-xs sm:text-sm mt-1">
          {session.programTitle || program?.title || tx("Strength Program", "Programa de Fuerza")}
        </p>

        {/* Session Progress Indicator */}
        <div className="mt-4 pt-3.5 border-t border-border">
          <div className="flex justify-between items-center text-xs font-medium text-muted-foreground mb-1.5">
            <span>{tx("Progress", "Progreso")}</span>
            <span className="font-semibold text-foreground tabular-nums">
              {completedSetsCount} / {totalPrescribedSets} {tx("sets", "series")}
            </span>
          </div>
          <Progress value={progressPercent} className="h-1.5" />
        </div>
      </div>

      {/* Prescribed Movement Lineup & Individual Exercise Cards */}
      <Card className="border-border overflow-hidden rounded-2xl bg-card">
        <CardContent className="p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {tx("Exercises", "Ejercicios")}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {prescriptions.length} {tx("total", "en total")}
            </span>
          </div>

          {/* Individual Exercise Cards */}
          <div className="divide-y divide-border border border-border rounded-xl overflow-hidden bg-card">
            {prescriptions.length === 0 ? (
              <div className="p-5 text-center text-xs text-muted-foreground">
                {tx("No exercises prescribed in this block yet. Tap Quick Log above to log any exercise.", "Aún no hay ejercicios prescritos. Toca Registro Rápido arriba para añadir cualquier ejercicio.")}
              </div>
            ) : prescriptions.map((rx, idx) => {
              const loggedSets = session.sets.filter(s => doesSetMatchPrescription(s, rx));
              const isRxComplete = loggedSets.length >= rx.sets;
              const isSkippedOptional =
                isCompleted &&
                loggedSets.length === 0 &&
                getPrescriptionSection(rx) !== "main";
              const thumbUrl = resolveExerciseThumbnail(rx.exerciseId, rx.exerciseName);

              return (
                <div
                  key={rx.id}
                  className={`p-3.5 sm:p-4 transition-colors duration-150 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    isRxComplete ? "bg-success/5" : "bg-card"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Visual Thumbnail & Movement Pose Preview Button */}
                    <button
                      type="button"
                      onClick={() => setDetailModalExercise({ id: rx.exerciseId, name: rx.exerciseName })}
                      className="relative w-12 h-12 rounded-xl bg-secondary border border-border overflow-hidden shrink-0 focus-visible:ring-2 focus-visible:ring-brand cursor-pointer hover:border-brand/60 transition-colors duration-150 active:scale-[0.97] p-0.5"
                      title={`Inspect movement demonstration for ${rx.exerciseName}`}
                      aria-label={`Inspect technique and poses for ${rx.exerciseName}`}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={rx.exerciseName}
                          loading="lazy"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                          <Dumbbell className="w-5 h-5" aria-hidden="true" />
                        </div>
                      )}
                      <div className="absolute bottom-0 right-0 bg-background/90 text-[10px] font-bold px-1 rounded-tl border-t border-l border-border tabular-nums">
                        {idx + 1}
                      </div>
                    </button>

                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-base font-bold text-foreground leading-snug text-pretty">
                          {rx.exerciseName}
                        </h4>
                        <button
                          type="button"
                          onClick={() => setDetailModalExercise({ id: rx.exerciseId, name: rx.exerciseName })}
                          className="text-[11px] font-medium text-muted-foreground hover:text-foreground inline-flex items-center gap-1 cursor-pointer px-1.5 py-0.5 rounded-md hover:bg-secondary"
                          title="View 2-pose demonstration and coaching tips"
                          aria-label={`View 2-pose demonstration for ${rx.exerciseName}`}
                        >
                          <Eye className="w-3 h-3" aria-hidden="true" />
                          <span>{tx("Guide", "Guía")}</span>
                        </button>
                      </div>

                      <div className="text-xs sm:text-sm text-muted-foreground mt-1 flex flex-wrap items-center gap-2 tabular-nums">
                        <span className="font-medium text-foreground">
                          {formatPrescriptionTarget(
                            rx,
                            resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName),
                            locale
                          )}
                        </span>
                        {rx.targetRpe && (
                          <>
                            <span>•</span>
                            <span className="text-muted-foreground">RPE {rx.targetRpe}</span>
                          </>
                        )}
                      </div>
                      {rx.notes && (
                        <p className="text-xs text-muted-foreground mt-1 text-pretty">
                          {rx.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Exercise Actions: Progress Badge & Direct "Log Set" Entry Point A Button */}
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 self-stretch sm:self-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-border/50">
                    <Badge
                      variant={isRxComplete ? "outline" : "secondary"}
                      className={isRxComplete ? "tabular-nums text-xs px-2.5 py-1 font-semibold border-success/30 bg-success/10 text-success" : "tabular-nums text-xs px-2.5 py-1 font-semibold"}
                    >
                      {isSkippedOptional
                        ? tx("Optional • Skipped", "Opcional • Omitido")
                        : `${loggedSets.length}\u00A0/\u00A0${rx.sets}\u00A0${tx("sets", "series")}`}
                    </Badge>

                    <Button
                      type="button"
                      variant={isRxComplete ? "outline" : "default"}
                      size="sm"
                      onClick={() => handleLogExerciseCard(rx.exerciseId)}
                      className="font-bold text-xs h-10 px-4 rounded-xl min-h-[44px] cursor-pointer shadow-xs focus-visible:ring-2 focus-visible:ring-ring flex items-center gap-1.5"
                      aria-label={tx(`Log set for ${rx.exerciseName}`, `Registrar serie de ${rx.exerciseName}`)}
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isRxComplete ? tx("Log Extra Set", "Serie Extra") : tx("Log Set", "Registrar Serie")}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>

        {/* Workout Completion Summary & Primary Controls */}
        <CardFooter className="p-4 sm:p-5 bg-card border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex-1 text-left">
            {quickDoneBanner && (
              <span className="text-xs font-semibold text-success flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                {quickDoneBanner}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
            {session.sets.length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (
                    typeof window !== "undefined" &&
                    !window.confirm(
                      tx(
                        `Delete today's ${session.sets.length} logged sets and reset?`,
                        `¿Borrar las ${session.sets.length} series de hoy y reiniciar?`
                      )
                    )
                  ) {
                    return;
                  }
                  setQuickDoneBanner(null);
                  resetWorkoutSession();
                }}
                className="text-xs min-h-[48px] px-4 rounded-xl focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <RotateCcw className="w-4 h-4 mr-1.5" aria-hidden="true" /> {tx("Reset", "Reiniciar")}
              </Button>
            )}

            {!isCompleted && prescriptions.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const filled = completeWorkoutAsPrescribed();
                  setQuickDoneBanner(
                    locale === "es"
                      ? `¡Completado! ${filled > 0 ? filled : totalPrescribedSets} series registradas según tu plan (+50 XP).`
                      : `Logged! ${filled > 0 ? filled : totalPrescribedSets} prescribed sets saved (+50 XP).`
                  );
                }}
                className="w-full sm:w-auto font-semibold text-xs sm:text-sm min-h-[48px] px-4 rounded-xl cursor-pointer gap-1.5"
                title={tx("Finish whole workout using Coach's target weights and reps", "Terminar todo el entreno usando los objetivos del coach")}
              >
                <CheckCircle2 className="w-4 h-4 text-success" aria-hidden="true" />
                <span>{tx("Done as Planned (1 Tap)", "Hecho Según Plan (1 Toque)")}</span>
              </Button>
            )}

            <Button
              type="button"
              variant="default"
              onClick={() => {
                if (nextUnfinishedRx) {
                  handleLogExerciseCard(nextUnfinishedRx.exerciseId);
                } else {
                  handleOpenGeneralQuickLog();
                }
              }}
              className="w-full sm:w-auto font-bold text-sm shadow-xs min-h-[48px] px-6 rounded-xl focus-visible:ring-2 focus-visible:ring-brand cursor-pointer"
            >
              <Play className="w-4 h-4 mr-2 fill-current" aria-hidden="true" />
              {completedSetsCount === 0
                ? tx("Start Today's Workout", "Empezar Entreno de Hoy")
                : tx("Continue Logging Sets", "Seguir Registrando Series")}
            </Button>
          </div>
        </CardFooter>
      </Card>

      {/* Accessible Workout Logger Modal */}
      <WorkoutLoggerModal
        open={loggerOpen}
        onOpenChange={setLoggerOpen}
        initialExerciseId={selectedExerciseId}
        initialMode={loggerMode}
      />

      {/* Movement Technique & 2-Pose Demonstration Guide */}
      <ExerciseDetailModal
        exerciseId={detailModalExercise?.id || null}
        exerciseName={detailModalExercise?.name}
        open={Boolean(detailModalExercise)}
        onOpenChange={(isOpen) => !isOpen && setDetailModalExercise(null)}
        onLogExercise={(id) => {
          setDetailModalExercise(null);
          handleLogExerciseCard(id);
        }}
      />
    </div>
  );
}
