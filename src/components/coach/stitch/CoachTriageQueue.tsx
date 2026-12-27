"use client";

import React, { useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { AthleteProfile } from "@/types";
import {
  HeartPulse,
  AlertTriangle,
  Zap,
  CheckCircle2,
  MessageSquare,
  Eye,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { compareAthletesByUrgency, getAthleteUrgency } from "@/lib/coachUrgency";

interface CoachTriageQueueProps {
  onSelectAthlete: (athlete: AthleteProfile) => void;
  onOpenMessages: (athleteId: string) => void;
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");
}

export function CoachTriageQueue({ onSelectAthlete, onOpenMessages }: CoachTriageQueueProps) {
  const { state, adjustPrescription } = useAuth();
  const { tx } = useLanguage();
  const [fastDeloadOpen, setFastDeloadOpen] = useState(false);
  const [deloadApplied, setDeloadApplied] = useState(false);

  const activeProgram = state.programs[0];
  const sorted = [...(state.athletes || [])].sort(compareAthletesByUrgency);
  const flaggedAthletes = sorted.filter((a) => getAthleteUrgency(a).isFlagged);
  const p1Athlete = flaggedAthletes[0];
  const p2Athlete = flaggedAthletes[1];
  const p3Athlete = sorted.find((a) => a.id !== p1Athlete?.id && a.id !== p2Athlete?.id);

  if (sorted.length === 0) {
    return null;
  }

  const handleApplyDeload = () => {
    if (activeProgram && activeProgram.days[0]?.prescriptions[0]) {
      const day = activeProgram.days[0];
      const rx = day.prescriptions[0];
      adjustPrescription(activeProgram.id, day.id, rx.id, {
        targetLoadKg: 70,
        repTarget: "4 sets × 45s hold",
        exerciseName: "Spanish Squats (Belt Isometric)",
        notes: "Deload preset: Quad & hamstring offloading block.",
      });
    }
    setDeloadApplied(true);
    setTimeout(() => {
      setFastDeloadOpen(false);
      setDeloadApplied(false);
    }, 1800);
  };

  return (
    <section className="flex flex-col space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <HeartPulse className="w-5 h-5 text-destructive" />
          <h2 className="text-base sm:text-lg font-bold text-foreground tracking-tight">
            {tx("Attention Queue", "Cola de Atención")}
          </h2>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold tabular-nums border ${
              flaggedAthletes.length > 0
                ? "bg-destructive/15 text-destructive border-destructive/25"
                : "bg-secondary text-muted-foreground border-border"
            }`}
          >
            {flaggedAthletes.length} {tx("Urgent", "Urgentes")}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {/* Priority 1 (Only when flagged) */}
        {p1Athlete && (
        <div className="bg-card rounded-xl p-4 sm:p-5 relative overflow-hidden border border-border border-l-2 border-l-destructive">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3 sm:gap-4">
              <div className="relative shrink-0">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-destructive/15 text-destructive flex items-center justify-center font-bold text-base sm:text-lg border border-destructive/30">
                  {initialsOf(p1Athlete.name)}
                </div>
                <span className="absolute -top-1 -right-1 flex h-3 w-3">
                  <span className="inline-flex rounded-full h-3 w-3 bg-destructive border-2 border-card"></span>
                </span>
              </div>
              <div className="flex flex-col">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-foreground">{p1Athlete.name}</span>
                  <span className="px-2 py-0.5 rounded bg-destructive/15 text-destructive text-[11px] font-mono font-bold uppercase border border-destructive/25">
                    {tx("P1: Urgent Override", "P1: Ajuste Urgente")}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-secondary text-muted-foreground text-[11px] font-mono">
                    {p1Athlete.squad || "Cohort"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-destructive mt-1 font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {p1Athlete.injuryStatus?.injuryLocation || tx("High Fatigue Monitoring", "Control de Fatiga Alta")}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-muted-foreground mt-2 tabular-nums">
                  <span>
                    {tx("Sleep:", "Sueño:")}{" "}
                    <strong className="text-destructive">
                      {(p1Athlete.sleepHours ?? 0) > 0 ? `${p1Athlete.sleepHours} hrs` : "—"}
                    </strong>
                  </span>
                  <span>
                    {tx("Readiness:", "Preparación:")}{" "}
                    <strong className="text-destructive">
                      {p1Athlete.readinessScore > 0 ? `${p1Athlete.readinessScore}.0 / 10` : "—"}
                    </strong>
                  </span>
                  <span>
                    {tx("Fatigue:", "Fatiga:")}{" "}
                    <strong className="text-destructive capitalize">{p1Athlete.fatigueLevel}</strong>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
              <button
                type="button"
                onClick={() => setFastDeloadOpen(!fastDeloadOpen)}
                className="h-10 px-3 sm:px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] duration-150 ease-[var(--ease-out)] cursor-pointer min-h-[40px]"
              >
                <Zap className="w-4 h-4" />
                <span>{tx("1-Click Deload Program", "Descarga en 1 Clic")}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenMessages(p1Athlete.id)}
                className="h-10 px-3 sm:px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 transition-[background-color,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] cursor-pointer min-h-[40px]"
              >
                <MessageSquare className="w-4 h-4 text-muted-foreground" />
                <span>{tx(`Message ${p1Athlete.name.split(" ")[0]}`, `Mensaje a ${p1Athlete.name.split(" ")[0]}`)}</span>
              </button>
            </div>
          </div>

          {fastDeloadOpen && (
            <div className="mt-4 pt-4 bg-background/80 rounded-xl p-4 border border-border flex flex-col space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-brand" />
                  <span className="text-xs font-bold text-foreground uppercase tracking-wide font-mono">
                    {tx(
                      `Fast Prescription Override: ${p1Athlete.name}`,
                      `Ajuste Rápido de Plan: ${p1Athlete.name}`
                    )}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-secondary text-brand text-[10px] font-mono">
                  {tx("Preset: Preventive Offloading", "Protocolo: Descarga Preventiva")}
                </span>
              </div>

              <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
                <p className="text-xs text-muted-foreground">
                  {tx(
                    "Updated training targets will sync to athlete app immediately.",
                    "Los nuevos objetivos se sincronizarán de inmediato en la app."
                  )}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFastDeloadOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-secondary text-muted-foreground hover:text-foreground text-xs font-semibold transition-colors"
                  >
                    {tx("Cancel", "Cancelar")}
                  </button>
                  <button
                    type="button"
                    disabled={deloadApplied}
                    onClick={handleApplyDeload}
                    className="px-4 py-1.5 rounded-lg bg-success text-success-foreground text-xs font-bold flex items-center gap-1.5 hover:opacity-90 active:scale-[0.97] transition-[opacity,transform] duration-150 ease-[var(--ease-out)] cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {deloadApplied
                        ? tx("Deload Applied & Pushed!", "¡Descarga Aplicada y Enviada!")
                        : tx("Apply Deload to Block", "Aplicar Descarga al Bloque")}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {p2Athlete && (
          <div className="bg-card rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-warning/30 shadow-xs">
            <div className="flex items-start gap-3 sm:gap-4">
              <div className="w-12 h-12 rounded-xl bg-warning/15 text-warning flex items-center justify-center font-bold text-base shrink-0 border border-warning/30">
                {initialsOf(p2Athlete.name)}
              </div>
              <div className="flex flex-col">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-foreground">{p2Athlete.name}</span>
                  <span className="px-2 py-0.5 rounded bg-warning/15 text-warning text-[11px] font-mono font-bold uppercase border border-warning/30">
                    {tx("P2: Caution", "P2: Precaución")}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-secondary text-muted-foreground text-[11px] font-mono">
                    {p2Athlete.squad || "Cohort"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-warning mt-1 font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {p2Athlete.injuryStatus?.injuryLocation || p2Athlete.trainingGoal}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-muted-foreground mt-1.5">
                  <span>
                    {tx("Sleep:", "Sueño:")}{" "}
                    <strong className="text-warning">
                      {(p2Athlete.sleepHours ?? 0) > 0 ? `${p2Athlete.sleepHours} hrs` : "—"}
                    </strong>
                  </span>
                  <span>
                    {tx("Readiness:", "Preparación:")}{" "}
                    <strong className="text-warning">
                      {p2Athlete.readinessScore > 0 ? `${p2Athlete.readinessScore}.0 / 10` : "—"}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
              <button
                type="button"
                onClick={() => onSelectAthlete(p2Athlete)}
                className="h-10 px-3.5 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer min-h-[44px]"
              >
                <span>{tx("Adjust Prescription", "Ajustar Plan")}</span>
              </button>
              <button
                type="button"
                aria-label={`Message ${p2Athlete.name}`}
                onClick={() => onOpenMessages(p2Athlete.id)}
                className="h-10 w-10 rounded-xl bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer min-h-[44px] min-w-[44px]"
                title={`Message ${p2Athlete.name}`}
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {p3Athlete && (
          <div className="bg-card rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-border shadow-xs">
            <div className="flex items-start gap-3 sm:gap-4">
              <div className="w-12 h-12 rounded-xl bg-success/15 text-success flex items-center justify-center font-bold text-base shrink-0 border border-success/30">
                {initialsOf(p3Athlete.name)}
              </div>
              <div className="flex flex-col">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-foreground">{p3Athlete.name}</span>
                  <span className="px-2 py-0.5 rounded bg-success/15 text-success text-[11px] font-mono font-bold uppercase border border-success/30">
                    {tx("P3: Optimal & Primed", "P3: Óptimo y Listo")}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-secondary text-muted-foreground text-[11px] font-mono">
                    {p3Athlete.squad || "Cohort"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-success mt-1 font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {p3Athlete.readinessScore > 0
                    ? tx(
                        `High Readiness (${p3Athlete.readinessScore}.0/10) • ${p3Athlete.totalWorkoutsCompleted} Sessions Logged`,
                        `Preparación Óptima (${p3Athlete.readinessScore}.0/10) • ${p3Athlete.totalWorkoutsCompleted} Sesiones`
                      )
                    : tx(
                        `Cleared for training • ${p3Athlete.totalWorkoutsCompleted} Sessions Logged`,
                        `Apto para entrenar • ${p3Athlete.totalWorkoutsCompleted} Sesiones registradas`
                      )}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
              <button
                type="button"
                onClick={() => onSelectAthlete(p3Athlete)}
                className="h-10 px-3.5 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer min-h-[44px]"
              >
                <Eye className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
                <span>{tx("Review Log", "Revisar Registro")}</span>
              </button>
              <button
                type="button"
                aria-label={`Message ${p3Athlete.name}`}
                onClick={() => onOpenMessages(p3Athlete.id)}
                className="h-10 w-10 rounded-xl bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer min-h-[44px] min-w-[44px]"
                title={`Message ${p3Athlete.name}`}
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
