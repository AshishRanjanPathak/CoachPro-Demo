"use client";

import React from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Moon, Zap, HeartPulse, AlertCircle, ArrowUpRight } from "lucide-react";

interface RosterSleepRecoveryCardProps {
  onSelectAthlete?: (athleteId: string) => void;
  onOpenMessage?: (athleteId: string) => void;
}

export function RosterSleepRecoveryCard({ onSelectAthlete, onOpenMessage }: RosterSleepRecoveryCardProps) {
  const { state } = useAuth();
  const athletes = state.athletes;
  const checkIns = state.checkIns;

  const sleepEntries = athletes.filter((a) => (a.sleepHours ?? 0) > 0);
  const readinessEntries = athletes.filter((a) => (a.readinessScore ?? 0) > 0);
  const avgSleepDisplay =
    sleepEntries.length > 0
      ? `${(sleepEntries.reduce((s, a) => s + (a.sleepHours ?? 0), 0) / sleepEntries.length).toFixed(1)} hrs`
      : "—";
  const avgReadinessDisplay =
    readinessEntries.length > 0
      ? `${(readinessEntries.reduce((s, a) => s + a.readinessScore, 0) / readinessEntries.length).toFixed(1)} / 10`
      : "—";

  return (
    <Card className="border-border shadow-xs">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-[10px] font-mono tracking-wider uppercase">
                Daily Recovery
              </Badge>
              <span className="text-xs text-muted-foreground">Morning Check-Ins</span>
            </div>
            <CardTitle className="text-base sm:text-lg">Roster Sleep & Recovery</CardTitle>
            <CardDescription className="text-xs">
              Daily readiness, sleep duration, and recovery status across all athletes.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Metric summary grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 rounded-lg bg-secondary/50 border border-border">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
              <span>Avg Sleep</span>
              <Moon className="w-3.5 h-3.5 text-brand" />
            </div>
            <div className="text-xl font-bold text-foreground tabular-nums mt-1">{avgSleepDisplay}</div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              {sleepEntries.length > 0
                ? `Based on ${sleepEntries.length} of ${athletes.length} check-ins`
                : "No sleep check-ins yet"}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-secondary/50 border border-border">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
              <span>Avg Readiness</span>
              <Zap className="w-3.5 h-3.5 text-warning" />
            </div>
            <div className="text-xl font-bold text-foreground tabular-nums mt-1">{avgReadinessDisplay}</div>
            <div className="text-[10px] text-muted-foreground mt-0.5">
              {readinessEntries.length > 0
                ? `Based on ${readinessEntries.length} of ${athletes.length} check-ins`
                : "No readiness check-ins yet"}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-secondary/50 border border-border">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
              <span>High Fatigue</span>
              <HeartPulse className="w-3.5 h-3.5 text-destructive" />
            </div>
            <div className="text-xl font-bold text-destructive tabular-nums mt-1">
              {athletes.filter(a => a.fatigueLevel === "high" || a.fatigueLevel === "severe").length} Athletes
            </div>
            <div className="text-[10px] text-destructive/80 mt-0.5">Requires deload</div>
          </div>

          <div className="p-3 rounded-lg bg-secondary/50 border border-border">
            <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
              <span>Active Injuries</span>
              <AlertCircle className="w-3.5 h-3.5 text-destructive" />
            </div>
            <div className="text-xl font-bold text-destructive tabular-nums mt-1">
              {athletes.filter(a => a.injuryStatus?.hasInjury).length} Flagged
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5">Priority 1 triage</div>
          </div>
        </div>

        {/* Detailed Athlete Recovery Table */}
        <div className="border border-border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-secondary/70 text-muted-foreground uppercase text-[10px] tracking-wider border-b border-border">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Athlete</th>
                  <th className="px-3 py-2.5 font-semibold">Sleep Duration</th>
                  <th className="px-3 py-2.5 font-semibold">Readiness Score</th>
                  <th className="px-3 py-2.5 font-semibold">Fatigue / Soreness</th>
                  <th className="px-3 py-2.5 font-semibold">Injury Flag</th>
                  <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {athletes.map((ath) => {
                  const checkIn = checkIns.find(c => c.athleteId === ath.id);
                  const sleepHours = checkIn ? checkIn.sleepHours : (ath.sleepHours ?? 0);
                  const readiness = checkIn ? checkIn.readinessScore : (ath.readinessScore ?? 0);
                  const hasCheckIn = Boolean(checkIn) || sleepHours > 0 || readiness > 0;
                  const hasInjury = ath.injuryStatus?.hasInjury;
                  const sleepPct = sleepHours > 0 ? Math.min(100, (sleepHours / 9) * 100) : 0;

                  return (
                    <tr key={ath.id} className="hover:bg-secondary/30 transition-colors">
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={ath.avatarUrl || "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120"}
                            alt={ath.name}
                            className="w-7 h-7 rounded-full object-cover border border-border"
                          />
                          <div>
                            <div className="font-semibold text-foreground">{ath.name}</div>
                            <div className="text-[10px] text-muted-foreground truncate max-w-[130px]">{ath.trainingGoal}</div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3 min-w-[140px]">
                        {sleepHours > 0 ? (
                          <div className="space-y-1">
                            <div className="flex justify-between items-center text-[11px]">
                              <span className="font-medium tabular-nums">{sleepHours} hrs</span>
                              <span className={`text-[10px] font-semibold ${sleepHours < 6.5 ? "text-destructive" : sleepHours < 7.5 ? "text-warning" : "text-success"}`}>
                                {sleepHours < 6.5 ? "Deficit" : sleepHours < 7.5 ? "Suboptimal" : "Optimal"}
                              </span>
                            </div>
                            <Progress value={sleepPct} className="h-1.5" />
                          </div>
                        ) : (
                          <span className="text-xs font-mono text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3 min-w-[110px]">
                        {hasCheckIn && readiness > 0 ? (
                          <div className="space-y-1">
                            <div className="flex justify-between items-center text-[11px]">
                              <span className="font-semibold tabular-nums">{readiness} / 10</span>
                            </div>
                            <div className="w-full bg-secondary rounded-full h-1.5 overflow-hidden">
                              <div
                                className={`h-full ${readiness <= 4 ? "bg-destructive" : readiness <= 6 ? "bg-warning" : "bg-success"}`}
                                style={{ width: `${readiness * 10}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs font-mono text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {hasCheckIn ? (
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant={
                                ath.fatigueLevel === "high" || ath.fatigueLevel === "severe"
                                  ? "destructive"
                                  : "outline"
                              }
                              className={
                                ath.fatigueLevel === "moderate"
                                  ? "capitalize text-[10px] px-1.5 py-0 border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                                  : "capitalize text-[10px] px-1.5 py-0"
                              }
                            >
                              {ath.fatigueLevel}
                            </Badge>
                            {checkIn && (
                              <span className="text-[10px] text-muted-foreground">
                                Soreness: {checkIn.sorenessScore}/5
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs font-mono text-muted-foreground">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3">
                        {hasInjury ? (
                          <div className="flex items-center gap-1 text-destructive font-medium text-[11px]">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[120px]">{ath.injuryStatus?.injuryLocation}</span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">Cleared</span>
                        )}
                      </td>

                      <td className="px-3 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {onOpenMessage && (
                            <button
                              type="button"
                              onClick={() => onOpenMessage(ath.id)}
                              className="text-[11px] font-medium text-brand hover:underline px-1.5 py-1"
                            >
                              Chat
                            </button>
                          )}
                          {onSelectAthlete && (
                            <button
                              type="button"
                              onClick={() => onSelectAthlete(ath.id)}
                              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-foreground hover:text-brand bg-secondary px-2 py-1 rounded"
                            >
                              <span>View</span>
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
