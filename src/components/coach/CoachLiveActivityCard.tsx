"use client";

import React from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import {
  PROGRAM_SECTION_META,
  isMainSetPrescription,
  isXpEligibleSet,
  resolveSetSection,
} from "@/lib/programSections";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Activity, Dumbbell, CheckCircle2, TrendingUp, Clock, Flame } from "lucide-react";

export function CoachLiveActivityCard() {
  const { state } = useAuth();
  const session = state.activeSession;
  const auditLogs = state.auditLogs;
  const athletes = state.athletes || [];

  // Calculate live volume and adherence metrics strictly from logged Main Set / Quick Log telemetry
  const totalCompletedSets = session.sets.length;
  const recentSets = [...session.sets].reverse().slice(0, 4);
  const avgAdherence =
    athletes.length > 0
      ? Math.round(athletes.reduce((sum, a) => sum + (a.adherencePercentage || 0), 0) / athletes.length)
      : 0;
  const loggedTonnageKg = Math.round(
    session.sets
      .filter(isXpEligibleSet)
      .reduce((sum, s) => sum + (s.completedWeightKg || 0) * Math.max(0, s.completedReps || 0), 0)
  );
  const prescribedVolumeKg = Math.max(
    1,
    Math.round(
      (state.programs[0]?.days || [])
        .flatMap((d) => d.prescriptions)
        .filter(isMainSetPrescription)
        .reduce((sum, rx) => {
          const repsNum = parseInt(String(rx.repTarget ?? "").split("-")[0], 10) || 0;
          return sum + (rx.targetLoadKg || 0) * rx.sets * repsNum;
        }, 0)
    )
  );
  const volumePct = loggedTonnageKg > 0 ? Math.min(100, Math.round((loggedTonnageKg / prescribedVolumeKg) * 100)) : 0;

  return (
    <Card className="border-border shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="inline-flex rounded-full h-2 w-2 bg-success"></span>
              </span>
              <Badge variant="outline" className="text-[10px] font-mono tracking-wider uppercase">
                Live Feed
              </Badge>
              <span className="text-xs text-muted-foreground">Workout Logs ({totalCompletedSets})</span>
            </div>
            <CardTitle className="text-base sm:text-lg">Recent Activity & Live Training Logs</CardTitle>
            <CardDescription className="text-xs">
              Live athlete session updates, set execution data, and training adherence progress.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Progress Bars for Coach Overview */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 bg-secondary/40 border border-border rounded-xl">
          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-brand" /> Weekly Roster Adherence
              </span>
              <span className="font-bold text-foreground tabular-nums">{avgAdherence}%</span>
            </div>
            <Progress value={avgAdherence} className="h-2 bg-secondary" />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>Current: {avgAdherence}%</span>
              <span className="text-brand font-medium">Target: 85%+</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Flame className="w-3.5 h-3.5 text-warning" /> Logged Training Tonnage
              </span>
              <span className="font-bold text-foreground tabular-nums">
                {loggedTonnageKg.toLocaleString()} kg ({volumePct}%)
              </span>
            </div>
            <Progress value={volumePct} className="h-2 bg-secondary" />
            <div className="flex justify-between text-[10px] text-muted-foreground">
              <span>Tonnage Lifted</span>
              <span className={loggedTonnageKg > 0 ? "text-success font-medium" : "text-muted-foreground"}>
                {loggedTonnageKg > 0 ? "Active" : "Awaiting logs"}
              </span>
            </div>
          </div>
        </div>

        {/* Live Set & Workout Feed */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" /> Recent Completed Sets & Logs
          </div>

          <div className="space-y-2">
            {recentSets.length > 0 ? (
              recentSets.map((s, idx) => (
                <div
                  key={s.id || idx}
                  className="flex items-center justify-between p-2.5 rounded-lg border border-border bg-card hover:bg-secondary/20 transition-colors text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded bg-brand/10 text-brand flex items-center justify-center font-bold text-[11px]">
                      S{s.setNumber}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground">{s.exerciseName}</span>
                        {(() => {
                          const sec = resolveSetSection(s);
                          if (sec !== "warmup" && sec !== "activation") return null;
                          const secMeta = PROGRAM_SECTION_META[sec];
                          return (
                            <span
                              className={`px-1.5 py-0 rounded border text-[9px] font-bold uppercase tracking-wider ${secMeta.badgeClass}`}
                            >
                              {secMeta.shortEn}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Prescribed: {s.prescribedWeightKg ? `${s.prescribedWeightKg}kg` : "BW"} × {s.prescribedReps || "reps"}
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-bold text-foreground tabular-nums">
                      {s.completedWeightKg} kg × {s.completedReps} reps
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      @ RPE {s.rpe} • Est 1RM: {Math.round(s.completedWeightKg * (1 + s.completedReps / 30))}kg
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="p-4 text-center text-xs text-muted-foreground border border-dashed border-border rounded-lg">
                No sets logged in current active buffer. Athlete logs will stream here live.
              </div>
            )}
          </div>
        </div>

        {/* Audit Log / Event Feed */}
        {auditLogs.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-border">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              System Audit Stream
            </div>
            <div className="space-y-1.5">
              {auditLogs.slice(0, 3).map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between text-xs py-1.5 px-2.5 rounded bg-secondary/40 text-muted-foreground"
                >
                  <span className="font-medium text-foreground">{log.action}</span>
                  <span className="text-[10px] tabular-nums">{log.timestamp}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
