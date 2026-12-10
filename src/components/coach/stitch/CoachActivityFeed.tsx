"use client";

import React from "react";
import { Dumbbell, Check, AlertCircle, History } from "lucide-react";
import { useAuth } from "@/domains/auth/AuthContext";
import { useLanguage } from "@/lib/i18n";

export function CoachActivityFeed() {
  const { state } = useAuth();
  const { tx } = useLanguage();

  const athletes = state.athletes || [];
  const checkIns = state.checkIns || [];
  const auditLogs = state.auditLogs || [];
  const topAdherence = [...athletes]
    .sort((a, b) => (b.adherencePercentage || 0) - (a.adherencePercentage || 0))
    .slice(0, 3);

  const avgAdherence =
    athletes.length > 0
      ? Math.round(
          athletes.reduce((sum, a) => sum + (a.adherencePercentage ?? 0), 0) / athletes.length
        )
      : 0;
  const totalSessionsLogged = athletes.reduce((sum, a) => sum + (a.totalWorkoutsCompleted || 0), 0);
  const completedSetsTarget = Math.max(1, athletes.length * 3);
  const sessionsCompletionPct =
    totalSessionsLogged > 0
      ? Math.min(100, Math.round((totalSessionsLogged / completedSetsTarget) * 100))
      : 0;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Left Column: Adherence & Volume Progress */}
      <div className="flex flex-col space-y-4">
        <div className="bg-card rounded-xl p-4 sm:p-5 space-y-3 border border-border shadow-xs">
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
            {tx("Weekly Adherence", "Adherencia Semanal")}
          </span>
          <div>
            <div className="flex items-baseline justify-between mb-1.5">
              <span className="text-2xl font-bold font-mono tabular-nums text-foreground">
                {avgAdherence}%
              </span>
              <span className="text-xs text-muted-foreground font-medium tabular-nums">
                {athletes.length} {tx("athletes", "atletas")}
              </span>
            </div>
            <div className="w-full bg-secondary h-2 rounded-full overflow-hidden flex">
              <div
                className="bg-brand h-full rounded-full transition-[width] duration-500 ease-out"
                style={{ width: `${avgAdherence}%` }}
              ></div>
            </div>
          </div>
        </div>

        <div className="bg-card rounded-xl p-4 sm:p-5 space-y-3 border border-border shadow-xs">
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
            {tx("Total Completed Sessions", "Sesiones Completadas")}
          </span>
          <div>
            <div className="flex items-baseline justify-between mb-1.5">
              <span className="text-2xl font-bold font-mono tabular-nums text-success">
                {totalSessionsLogged}
              </span>
              <span className="text-xs text-muted-foreground font-medium tabular-nums">
                {state.programs[0]?.title || tx("Active Cycle", "Ciclo Activo")}
              </span>
            </div>
            <div className="w-full bg-secondary h-2 rounded-full overflow-hidden flex">
              <div className="bg-success h-full rounded-full" style={{ width: `${sessionsCompletionPct}%` }}></div>
            </div>
          </div>
        </div>

        <div className="bg-card rounded-xl p-4 sm:p-5 flex flex-col space-y-2.5 border border-border shadow-xs">
          <span className="text-[11px] font-mono text-muted-foreground uppercase tracking-wider">
            {tx("Microcycle Adherence Index", "Índice de Adherencia del Ciclo")}
          </span>
          {topAdherence.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {tx("Loading club adherence data…", "Cargando datos de adherencia…")}
            </p>
          ) : (
            topAdherence.map((ath) => {
              const pct = ath.adherencePercentage ?? 0;
              return (
                <div key={ath.id} className="flex items-center justify-between text-xs gap-2">
                  <span className="text-foreground font-medium truncate">{ath.name}</span>
                  <span
                    className={`font-mono font-semibold shrink-0 ${
                      pct >= 90 ? "text-success" : pct >= 80 ? "text-warning" : "text-destructive"
                    }`}
                  >
                    {pct}% ({ath.totalWorkoutsCompleted} {tx("sessions", "sesiones")})
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Column: Live Training Activity Stream */}
      <div className="lg:col-span-2 bg-card rounded-xl p-4 sm:p-5 flex flex-col space-y-4 border border-border shadow-xs">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
              <span className="inline-flex rounded-full h-2.5 w-2.5 bg-success"></span>
            </span>
            <h2 className="text-base sm:text-lg font-bold text-foreground tracking-tight text-balance">
              {tx("Live Training Activity Feed", "Actividad de Entrenamiento en Vivo")}
            </h2>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-brand bg-brand/10 border border-brand/20 px-2 py-0.5 rounded">
            {checkIns.length + auditLogs.length} {tx("events", "eventos")}
          </span>
        </div>

        <div className="flex flex-col space-y-4 relative before:absolute before:inset-0 before:left-3.5 before:w-0.5 before:bg-border">
          {checkIns.slice(0, 3).map((chk) => (
            <div key={chk.id} className="flex items-start gap-3 sm:gap-4 relative">
              <div
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center shrink-0 z-10 shadow-xs ${
                  chk.hasInjury
                    ? "bg-destructive text-destructive-foreground"
                    : "bg-success text-success-foreground"
                }`}
                aria-hidden="true"
              >
                {chk.hasInjury ? (
                  <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </div>
              <div
                className={`flex-1 rounded-xl p-3 sm:p-4 flex flex-col space-y-1 transition-colors border ${
                  chk.hasInjury
                    ? "bg-destructive/10 border-destructive/20"
                    : "bg-secondary/50 border-border"
                }`}
              >
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs sm:text-sm font-bold text-foreground">
                      {chk.athleteName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                        chk.hasInjury
                          ? "bg-destructive/20 text-destructive"
                          : "bg-success/20 text-success"
                      }`}
                    >
                      {chk.hasInjury
                        ? tx("FLAGGED CHECK-IN", "CHECK-IN CON ALERTA")
                        : tx("CHECK-IN LOGGED", "CHECK-IN COMPLETADO")}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                    {chk.date}
                  </span>
                </div>
                <p className="text-xs text-foreground">
                  {tx("Sleep:", "Sueño:")} <strong>{chk.sleepHours} hrs</strong> •{" "}
                  {tx("Readiness", "Preparación")} {chk.readinessScore}/10
                  {chk.injuryLocation ? ` • ${chk.injuryLocation}` : ""}
                </p>
              </div>
            </div>
          ))}

          {auditLogs.slice(0, 3).map((ev) => (
            <div key={ev.id} className="flex items-start gap-3 sm:gap-4 relative">
              <div
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-secondary text-foreground flex items-center justify-center shrink-0 z-10 shadow-xs border border-border"
                aria-hidden="true"
              >
                {ev.action.toLowerCase().includes("set") ? (
                  <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <History className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </div>
              <div className="flex-1 bg-secondary/50 border border-border rounded-xl p-3 sm:p-4 flex flex-col space-y-1">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <span className="text-xs sm:text-sm font-bold text-foreground">
                    {ev.actorName}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                    {ev.timestamp}
                  </span>
                </div>
                <p className="text-xs text-foreground">
                  {ev.action} — <strong className="text-brand">{ev.target}</strong>
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
