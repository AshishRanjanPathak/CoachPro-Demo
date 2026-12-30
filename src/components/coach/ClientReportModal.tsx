"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AthleteProfile, Program, SundayComplianceSummary } from "@/types";
import {
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveHistorySets } from "@/lib/store";
import { getWeekdayLabel } from "@/lib/coachSchedule";
import { isVerinFcSquad } from "@/lib/sundayRpe";
import {
  buildAthleteReportBundle,
  ReportSundayRpeSummary,
  ReportWindowKey,
} from "@/lib/reportAnalytics";
import { downloadAthleteReportPdf } from "@/lib/pdfExport";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  Download,
  FileText,
  HeartPulse,
  Lock,
  Printer,
  TrendingUp,
} from "lucide-react";

interface ClientReportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  athlete: AthleteProfile;
  program?: Program;
}

const WINDOW_OPTIONS: Array<{ key: ReportWindowKey; label: string }> = [
  { key: "4W", label: "4W" },
  { key: "8W", label: "8W" },
  { key: "ALL", label: "ALL" },
];

const HEATMAP_DAY_HEADERS = ["M", "T", "W", "T", "F", "S", "S"];

const MUSCLE_BAR_COLORS = [
  "bg-emerald-600 dark:bg-emerald-500",
  "bg-blue-600 dark:bg-blue-500",
  "bg-violet-600 dark:bg-violet-500",
  "bg-amber-500 dark:bg-amber-400",
  "bg-teal-600 dark:bg-teal-500",
  "bg-rose-600 dark:bg-rose-500",
];

export function ClientReportModal({
  open,
  onOpenChange,
  athlete,
  program,
}: ClientReportModalProps) {
  const { state } = useAuth();
  const reportRef = useRef<HTMLDivElement>(null);
  const [windowKey, setWindowKey] = useState<ReportWindowKey>("8W");
  const [includePrivateNotes, setIncludePrivateNotes] = useState(false);
  const [sundayRpeResult, setSundayRpeResult] = useState<{
    athleteId: string;
    data: ReportSundayRpeSummary | null;
  }>({ athleteId: "", data: null });

  const isVerinAthlete = isVerinFcSquad(athlete.squad);

  // Best-effort fetch of latest Verin FC Sunday RPE compliance for modal & PDF parity
  useEffect(() => {
    if (!open || !isVerinAthlete) return;
    let cancelled = false;
    const targetAthleteId = athlete.id;

    fetch("/api/sunday-rpe", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (cancelled) return;
        const summary: SundayComplianceSummary | undefined = payload?.data?.summary;
        if (!summary) {
          setSundayRpeResult({ athleteId: targetAthleteId, data: null });
          return;
        }
        const completed = summary.completedPlayers?.find(
          (p) => p.athleteId === targetAthleteId
        );
        if (completed) {
          setSundayRpeResult({
            athleteId: targetAthleteId,
            data: {
              sundayDate: summary.sundayDate,
              submitted: true,
              rpeScore: completed.rpeScore,
              sessionType: completed.sessionType,
            },
          });
          return;
        }
        const missing = summary.missingPlayers?.find(
          (p) => p.athleteId === targetAthleteId
        );
        if (missing) {
          setSundayRpeResult({
            athleteId: targetAthleteId,
            data: {
              sundayDate: summary.sundayDate,
              submitted: false,
            },
          });
          return;
        }
        setSundayRpeResult({ athleteId: targetAthleteId, data: null });
      })
      .catch(() => {
        if (!cancelled) {
          setSundayRpeResult({ athleteId: targetAthleteId, data: null });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, isVerinAthlete, athlete.id]);

  const sundayRpe =
    isVerinAthlete && sundayRpeResult.athleteId === athlete.id
      ? sundayRpeResult.data
      : null;

  const historySets = resolveHistorySets(state);
  const athleteSets = useMemo(
    () =>
      historySets.filter(
        (s) =>
          s.athleteId === athlete.id ||
          (!s.athleteId && state.activeSession?.athleteId === athlete.id)
      ),
    [historySets, athlete.id, state.activeSession?.athleteId]
  );

  const bundle = useMemo(
    () =>
      buildAthleteReportBundle({
        athlete,
        sets: athleteSets,
        checkIns: state.checkIns,
        notes: state.notes,
        exercises: state.exercises,
        windowKey,
        includePrivateNotes,
      }),
    [athlete, athleteSets, state.checkIns, state.notes, state.exercises, windowKey, includePrivateNotes]
  );

  const activeProgram =
    program ||
    state.programs.find((p) => p.id === athlete.assignedProgramId) ||
    state.programs[0];
  const periodLabel = activeProgram?.targetWeeks
    ? `${activeProgram.targetWeeks} Weeks`
    : "Active Block";

  const activeInjuries = useMemo(() => {
    if (athlete.activeInjuries && athlete.activeInjuries.length > 0) {
      return athlete.activeInjuries.map((inj) => ({
        location: inj.location,
        severity: inj.severity,
        flaggedAt: inj.flaggedAt ? inj.flaggedAt.slice(0, 10) : undefined,
        details: inj.details,
      }));
    }
    if (athlete.injuryStatus?.hasInjury) {
      return [
        {
          location: athlete.injuryStatus.injuryLocation || "Active injury flagged",
          severity: athlete.injuryStatus.severity,
          flaggedAt: athlete.injuryStatus.flaggedAt
            ? athlete.injuryStatus.flaggedAt.slice(0, 10)
            : undefined,
          details: athlete.injuryStatus.details,
        },
      ];
    }
    return [];
  }, [athlete.activeInjuries, athlete.injuryStatus]);

  const activeInjurySummary =
    activeInjuries.length > 0
      ? activeInjuries[0].location || "Active injury flagged"
      : "No active injuries";

  const biometricsLine = useMemo(() => {
    const parts: string[] = [];
    if (athlete.age) parts.push(`${athlete.age}y`);
    if (athlete.heightCm) parts.push(`${athlete.heightCm}cm`);
    if (athlete.weightKg) parts.push(`${athlete.weightKg}kg`);
    if (parts.length > 0) return parts.join(" • ");
    return athlete.squad ? `Squad: ${athlete.squad}` : undefined;
  }, [athlete.age, athlete.heightCm, athlete.weightKg, athlete.squad]);

  const scheduledDaysLabel = useMemo(() => {
    if (!athlete.scheduledWeekdays || athlete.scheduledWeekdays.length === 0) {
      return undefined;
    }
    return athlete.scheduledWeekdays
      .map((d) => getWeekdayLabel(d, "en", "short"))
      .join("/");
  }, [athlete.scheduledWeekdays]);

  const weeklyAvgTonnage = useMemo(() => {
    if (bundle.weeklyVolume.length === 0) return 0;
    return Math.round(
      bundle.weeklyVolume.reduce((acc, w) => acc + w.tonnageKg, 0) /
        bundle.weeklyVolume.length
    );
  }, [bundle.weeklyVolume]);

  const assessmentLines = useMemo(() => {
    const lines: string[] = [];
    if (athlete.totalWorkoutsCompleted > 0 || bundle.distinctSessionDays > 0) {
      lines.push(
        `${athlete.name} completed ${bundle.distinctSessionDays} session day(s) in the ${bundle.windowLabel.toLowerCase()} window (${athlete.totalWorkoutsCompleted} total logged) with ${athlete.adherencePercentage}% 7-day compliance under ${activeProgram?.title || athlete.assignedProgramTitle || "the current program"}.`
      );
    } else {
      lines.push(
        `${athlete.name} has not yet completed logged sessions in the ${bundle.windowLabel.toLowerCase()} tracking window.`
      );
    }

    if (bundle.prs.length > 0) {
      const best = bundle.prs[0];
      const bestStr =
        best.weight > 0
          ? `${best.exercise} (${best.weight} kg x ${best.reps} reps, est. 1RM ${best.est1Rm} kg)`
          : `${best.exercise} (${best.reps} reps)`;
      const deltaNote =
        bundle.topLiftName && bundle.topLiftDeltaKg !== null && bundle.topLiftDeltaPct !== null
          ? ` Top tracked lift (${bundle.topLiftName}) shifted ${bundle.topLiftDeltaKg >= 0 ? "+" : ""}${bundle.topLiftDeltaKg} kg (${bundle.topLiftDeltaPct >= 0 ? "+" : ""}${bundle.topLiftDeltaPct}%).`
          : "";
      lines.push(`Highest verified peak performance: ${bestStr}.${deltaNote}`);
    }

    if (bundle.avgReadiness !== null || bundle.avgSleepHours !== null) {
      const wellnessParts: string[] = [];
      if (bundle.avgReadiness !== null) wellnessParts.push(`readiness ${bundle.avgReadiness}/10`);
      if (bundle.avgSleepHours !== null) wellnessParts.push(`sleep ${bundle.avgSleepHours}h`);
      if (bundle.avgSoreness !== null) wellnessParts.push(`soreness ${bundle.avgSoreness}/5`);
      wellnessParts.push(`latest fatigue ${bundle.latestFatigue}`);
      const srpeBit = sundayRpe?.submitted && sundayRpe.rpeScore
        ? ` Sunday RPE: ${sundayRpe.rpeScore}/10 (${sundayRpe.sessionType || "session"}).`
        : sundayRpe
          ? ` Sunday RPE (${sundayRpe.sundayDate}) is currently missing.`
          : "";
      lines.push(`Recovery & wellness average: ${wellnessParts.join(", ")}.${srpeBit}`);
    } else if (athlete.readinessScore > 0) {
      lines.push(
        `Latest check-in readiness: ${athlete.readinessScore}/10 with ${athlete.fatigueLevel} fatigue.`
      );
    } else {
      lines.push(
        "No recent wellness check-in submitted in this window; request a check-in before increasing peak loads."
      );
    }

    if (activeInjuries.length > 0) {
      lines.push(
        `Medical flag: ${activeInjurySummary} (${activeInjuries[0].severity}). Maintain load modification until cleared.`
      );
    }

    return lines;
  }, [athlete, activeProgram, activeInjuries, activeInjurySummary, bundle, sundayRpe]);

  const reportDateStr = useMemo(
    () =>
      open
        ? new Date().toLocaleDateString(undefined, {
            year: "numeric",
            month: "long",
            day: "numeric",
          })
        : "",
    [open]
  );

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = () => {
    downloadAthleteReportPdf({
      athleteName: athlete.name,
      athleteEmail: athlete.email,
      coachName: athlete.assignedCoachName || "Head Coach",
      squad: athlete.squad || "Club Squad",
      programTitle: activeProgram?.title || athlete.assignedProgramTitle || "Active Program",
      periodLabel,
      generatedDate: reportDateStr || new Date().toISOString().slice(0, 10),
      adherencePct: athlete.adherencePercentage,
      workoutsCompleted: athlete.totalWorkoutsCompleted,
      activeInjurySummary,
      prs: bundle.prs,
      assessmentLines,
      biometricsLine,
      goalLine: athlete.trainingGoal?.trim() || undefined,
      scheduledDaysLabel,
      streakDays: athlete.currentStreakDays ?? 0,
      windowLabel: bundle.windowLabel,
      activeInjuries,
      sundayRpe,
      bundle,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto p-4 sm:p-6 rounded-2xl">
        <DialogHeader className="no-print">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="secondary">3-Page Executive Report</Badge>
              <span className="text-xs text-muted-foreground">Vector PDF 1.4 Engine</span>
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-border bg-secondary/40 p-1">
              {WINDOW_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setWindowKey(opt.key)}
                  className={`min-h-[44px] min-w-[44px] px-3 rounded-md text-xs font-semibold transition-colors ${
                    windowKey === opt.key
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <DialogTitle className="mt-1">
            Athlete Performance, Recovery & RPE Report
          </DialogTitle>
          <DialogDescription>
            Live preview matching the downloaded 3-page PDF across strength, sleep, readiness,
            soreness, set RPE, Sunday RPE, and consistency.
          </DialogDescription>
          <label className="mt-2 inline-flex items-center gap-2.5 text-xs text-muted-foreground cursor-pointer select-none min-h-[44px] w-fit">
            <input
              type="checkbox"
              checked={includePrivateNotes}
              onChange={(e) => setIncludePrivateNotes(e.target.checked)}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <Lock className="w-3.5 h-3.5" />
            <span>Include private coach notes (excluded by default)</span>
          </label>
        </DialogHeader>

        {/* Printable Formal Report Body */}
        <div
          ref={reportRef}
          className="p-4 sm:p-6 bg-card border border-border rounded-xl space-y-6 text-foreground print:border-none print:p-0"
        >
          {/* ════════ PAGE 1 — OVERVIEW & PERFORMANCE CHARTS ════════ */}
          <div className="space-y-4">
            <div className="flex flex-wrap justify-between items-start gap-3 border-b border-border pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <div className="h-7 w-7 rounded bg-primary text-primary-foreground flex items-center justify-center font-bold text-xs">
                    CP
                  </div>
                  <span className="font-bold text-lg tracking-tight">CoachPRO • BONOBO</span>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Athlete Performance, Recovery & RPE Report
                </p>
              </div>
              <div className="text-right">
                <Badge variant="outline" className="font-mono text-[11px]">
                  CONFIDENTIAL • {bundle.windowLabel.toUpperCase()}
                </Badge>
                <div className="text-xs text-muted-foreground mt-1">
                  Generated: {reportDateStr}
                </div>
              </div>
            </div>

            {/* Athlete Profile & Program Snapshot */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-lg bg-secondary/40 border border-border text-xs">
              <div className="space-y-0.5">
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider block font-semibold">
                  Athlete Profile
                </span>
                <span className="font-bold text-foreground text-base block">{athlete.name}</span>
                <span className="text-muted-foreground block">{athlete.email}</span>
                {biometricsLine && (
                  <span className="text-foreground/80 block pt-0.5">{biometricsLine}</span>
                )}
              </div>
              <div className="space-y-0.5 sm:border-l sm:border-border sm:pl-4">
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider block font-semibold">
                  Coach & Active Program
                </span>
                <span className="font-bold text-foreground text-sm block">
                  {activeProgram?.title || athlete.assignedProgramTitle || "Active Program"}
                </span>
                <span className="text-muted-foreground block">
                  {athlete.assignedCoachName || "Head Coach"} • {athlete.squad || "Club Squad"} •{" "}
                  {periodLabel}
                </span>
                <span className="text-foreground/80 block pt-0.5">
                  {scheduledDaysLabel ? `Schedule: ${scheduledDaysLabel}` : "Flexible schedule"}
                  {athlete.trainingGoal ? ` • ${athlete.trainingGoal}` : ""}
                </span>
              </div>
            </div>

            {/* 5 Performance KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  7D Compliance
                </span>
                <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {athlete.adherencePercentage}%
                </span>
                <span className="text-[10px] text-muted-foreground block">
                  {athlete.totalWorkoutsCompleted} sessions total
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-secondary/30">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Active Streak
                </span>
                <span className="text-lg font-bold tabular-nums">
                  {athlete.currentStreakDays ?? 0}d
                </span>
                <span className="text-[10px] text-muted-foreground block">
                  Consecutive sched.
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-secondary/30">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Total Tonnage
                </span>
                <span className="text-lg font-bold tabular-nums">
                  {(bundle.totalTonnageKg / 1000).toFixed(1)}t
                </span>
                <span className="text-[10px] text-muted-foreground block">
                  {bundle.totalMainSets} Main Sets
                </span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-secondary/30">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Avg Set RPE
                </span>
                <span className="text-lg font-bold tabular-nums">
                  {bundle.avgSetRpe !== null ? bundle.avgSetRpe : "-"}
                </span>
                <span className="text-[10px] text-muted-foreground block">
                  Scale 1–10 effort
                </span>
              </div>
              <div
                className={`p-3 rounded-lg border col-span-2 sm:col-span-1 ${
                  activeInjuries.length > 0
                    ? "border-destructive/40 bg-destructive/5"
                    : "border-emerald-500/30 bg-emerald-500/5"
                }`}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Injury Status
                </span>
                <span
                  className={`text-lg font-bold ${
                    activeInjuries.length > 0
                      ? "text-destructive"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {activeInjuries.length > 0 ? "Flagged" : "Cleared"}
                </span>
                <span className="text-[10px] text-muted-foreground block truncate">
                  {activeInjurySummary}
                </span>
              </div>
            </div>

            {/* Chart 1: Weekly Training Volume */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-brand" /> Weekly Training Volume (Main Set kg)
                </h4>
                {bundle.weeklyVolume.length > 0 && (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    Avg: {weeklyAvgTonnage.toLocaleString()} kg/wk
                  </span>
                )}
              </div>
              {bundle.weeklyVolume.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center border border-dashed border-border rounded-md">
                  No completed Main Set volume logged in this window yet.
                </p>
              ) : (
                <div className="h-[180px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={bundle.weeklyVolume} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} width={48} />
                      <Tooltip formatter={(val) => [`${Number(val ?? 0).toLocaleString()} kg`, "Tonnage"]} />
                      {weeklyAvgTonnage > 0 && (
                        <ReferenceLine y={weeklyAvgTonnage} stroke="#64748b" strokeDasharray="4 4" />
                      )}
                      <Bar dataKey="tonnageKg" fill="#1d9e54" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Chart 2: Top Lift Est. 1RM Curve */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-brand" /> Top Lift Est. 1RM Trend
                  {bundle.topLiftName ? ` — ${bundle.topLiftName}` : ""}
                </h4>
                {bundle.topLiftDeltaKg !== null && bundle.topLiftDeltaPct !== null && (
                  <Badge variant="outline" className="text-[11px] tabular-nums">
                    {bundle.topLiftDeltaKg >= 0 ? "+" : ""}
                    {bundle.topLiftDeltaKg} kg ({bundle.topLiftDeltaPct >= 0 ? "+" : ""}
                    {bundle.topLiftDeltaPct}%)
                  </Badge>
                )}
              </div>
              {bundle.topLiftSeries.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center border border-dashed border-border rounded-md">
                  No loaded Main Set strength curve available yet.
                </p>
              ) : (
                <div className="h-[180px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={bundle.topLiftSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                      <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={42} />
                      <Tooltip formatter={(val) => [`${val} kg`, "Est. 1RM"]} />
                      <Area
                        type="monotone"
                        dataKey="est1rm"
                        stroke="#2563eb"
                        fill="#2563eb"
                        fillOpacity={0.15}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Chart 3: Muscle Group Split */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Muscle Group Volume Split (Main Sets)
                </h4>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {bundle.totalMainSets} sets total
                </span>
              </div>
              {bundle.muscleSplit.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center border border-dashed border-border rounded-md">
                  No muscle distribution recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {bundle.muscleSplit.map((m, idx) => (
                    <div key={m.muscle} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">{m.label}</span>
                        <span className="text-muted-foreground tabular-nums">
                          {m.sets} sets ({m.pct}%) • {m.tonnageKg.toLocaleString()} kg
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                        <div
                          className={`h-full rounded-full ${MUSCLE_BAR_COLORS[idx % MUSCLE_BAR_COLORS.length]}`}
                          style={{ width: `${Math.max(4, Math.min(100, m.pct))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ════════ PAGE 2 — RECOVERY, SLEEP, SORENESS, RPE & CONSISTENCY ════════ */}
          <div className="space-y-4 border-t border-border pt-6 print:break-before-page">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <HeartPulse className="w-4 h-4 text-emerald-500" /> Page 2 — Recovery, Sleep,
                Soreness, RPE & Consistency
              </h3>
            </div>

            {/* 5 Wellness KPI Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Avg Readiness
                </span>
                <span className="text-lg font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {bundle.avgReadiness !== null ? `${bundle.avgReadiness}/10` : "-"}
                </span>
                <span className="text-[10px] text-muted-foreground block">Check-in average</span>
              </div>
              <div className="p-3 rounded-lg border border-blue-500/30 bg-blue-500/5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Avg Sleep
                </span>
                <span className="text-lg font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                  {bundle.avgSleepHours !== null ? `${bundle.avgSleepHours}h` : "-"}
                </span>
                <span className="text-[10px] text-muted-foreground block">Target 7.5–9h</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-secondary/30">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Avg Soreness
                </span>
                <span className="text-lg font-bold tabular-nums">
                  {bundle.avgSoreness !== null ? `${bundle.avgSoreness}/5` : "-"}
                </span>
                <span className="text-[10px] text-muted-foreground block">1 fresh – 5 sore</span>
              </div>
              <div className="p-3 rounded-lg border border-border bg-secondary/30">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Latest Fatigue
                </span>
                <span className="text-sm font-bold uppercase block mt-1 truncate">
                  {bundle.latestFatigue}
                </span>
                <span className="text-[10px] text-muted-foreground block">Self-reported</span>
              </div>
              <div
                className={`p-3 rounded-lg border col-span-2 sm:col-span-1 ${
                  sundayRpe?.submitted
                    ? "border-emerald-500/30 bg-emerald-500/5"
                    : "border-border bg-secondary/30"
                }`}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                  Sunday RPE
                </span>
                <span
                  className={`text-lg font-bold tabular-nums ${
                    sundayRpe?.submitted ? "text-emerald-600 dark:text-emerald-400" : ""
                  }`}
                >
                  {sundayRpe?.submitted && sundayRpe.rpeScore
                    ? `${sundayRpe.rpeScore}/10`
                    : sundayRpe
                      ? "Missing"
                      : "N/A"}
                </span>
                <span className="text-[10px] text-muted-foreground block truncate">
                  {sundayRpe?.submitted
                    ? `${sundayRpe.sessionType || "session"} (${sundayRpe.sundayDate.slice(5)})`
                    : sundayRpe
                      ? `Due ${sundayRpe.sundayDate.slice(5)}`
                      : "Verin FC only"}
                </span>
              </div>
            </div>

            {/* Chart 4: Readiness & Sleep Trend */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Readiness (1–10 Line) & Sleep Hours (Bars) — Last 14 Check-Ins
                </h4>
              </div>
              {bundle.wellnessTrend.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center border border-dashed border-border rounded-md">
                  No daily readiness / sleep check-ins logged in this window yet.
                </p>
              ) : (
                <div className="h-[190px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={bundle.wellnessTrend}
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                      <YAxis domain={[0, 10]} tick={{ fontSize: 10 }} width={28} />
                      <Tooltip />
                      <Bar dataKey="sleepHours" name="Sleep (h)" fill="#60a5fa" radius={[3, 3, 0, 0]} />
                      <Line
                        type="monotone"
                        dataKey="readiness"
                        name="Readiness (/10)"
                        stroke="#16a34a"
                        strokeWidth={2}
                        dot={{ r: 3 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* Side-by-side: Weekly Avg Set RPE + 28-Day Heatmap */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-border bg-card space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Weekly Avg Set RPE (Target 8.0)
                </h4>
                {bundle.weeklyVolume.filter((w) => w.avgRpe !== null).length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center border border-dashed border-border rounded-md">
                    No set RPE values logged yet.
                  </p>
                ) : (
                  <div className="h-[150px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={bundle.weeklyVolume.filter((w) => w.avgRpe !== null)}
                        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                        <YAxis domain={[0, 10]} tick={{ fontSize: 10 }} width={26} />
                        <Tooltip formatter={(val) => [`${val}/10`, "Avg RPE"]} />
                        <ReferenceLine y={8} stroke="#d97706" strokeDasharray="4 4" />
                        <Bar dataKey="avgRpe" fill="#7c3aed" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="p-4 rounded-lg border border-border bg-card space-y-2.5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-brand" /> 28-Day Consistency (Mon–Sun)
                </h4>
                <div className="grid grid-cols-7 gap-1.5 text-center">
                  {HEATMAP_DAY_HEADERS.map((d, idx) => (
                    <span
                      key={idx}
                      className="text-[10px] font-semibold text-muted-foreground"
                    >
                      {d}
                    </span>
                  ))}
                  {bundle.heatmap28.map((cell) => {
                    const cls =
                      cell.status === "completed"
                        ? "bg-emerald-500"
                        : cell.status === "partial"
                          ? "bg-amber-400"
                          : cell.status === "missed"
                            ? "bg-rose-200 dark:bg-rose-900/50"
                            : "bg-secondary";
                    return (
                      <div
                        key={cell.isoDate}
                        title={`${cell.isoDate}: ${cell.status} (${cell.setsCount} sets)`}
                        className={`h-6 rounded-sm ${cls}`}
                      />
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-3 text-[10px] text-muted-foreground pt-1">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Done
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Partial
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-200 dark:bg-rose-900/50" /> Missed
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-secondary" /> Rest
                  </span>
                </div>
              </div>
            </div>

            {/* Recent Wellness Check-Ins Table */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Recent Wellness & Recovery Check-Ins
                </h4>
                <span className="text-[11px] text-muted-foreground">
                  {bundle.recentCheckIns.length} entries
                </span>
              </div>
              {bundle.recentCheckIns.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3 border border-dashed border-border rounded-md text-center">
                  No daily readiness / sleep check-ins logged in this period yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[11px] text-muted-foreground border-b border-border">
                        <th className="py-1.5 pr-3">Date</th>
                        <th className="py-1.5 pr-3">Ready</th>
                        <th className="py-1.5 pr-3">Sleep</th>
                        <th className="py-1.5 pr-3">Sore</th>
                        <th className="py-1.5 pr-3">Fatigue</th>
                        <th className="py-1.5">Injury / Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {bundle.recentCheckIns.slice(0, 7).map((row) => (
                        <tr key={`${row.isoDate}-${row.readiness}`}>
                          <td className="py-1.5 pr-3 font-medium whitespace-nowrap">{row.label}</td>
                          <td
                            className={`py-1.5 pr-3 tabular-nums font-medium ${
                              row.readiness <= 5
                                ? "text-destructive"
                                : "text-emerald-600 dark:text-emerald-400"
                            }`}
                          >
                            {row.readiness}/10
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums">{row.sleepHours}h</td>
                          <td className="py-1.5 pr-3 tabular-nums">{row.soreness}/5</td>
                          <td className="py-1.5 pr-3 capitalize">{row.fatigue}</td>
                          <td
                            className={`py-1.5 max-w-[260px] break-words ${
                              row.hasInjury ? "text-destructive font-medium" : "text-muted-foreground"
                            }`}
                          >
                            {row.hasInjury
                              ? `[PAIN: ${row.injuryLocation || "Flagged"}] ${row.notes || ""}`
                              : row.notes || "-"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Active Injuries Card */}
            <div
              className={`p-4 rounded-lg border space-y-2 ${
                activeInjuries.length > 0
                  ? "border-destructive/40 bg-destructive/5"
                  : "border-emerald-500/30 bg-emerald-500/5"
              }`}
            >
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                {activeInjuries.length > 0 ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-destructive" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                )}
                Active Injuries & Medical Flags
              </h4>
              {activeInjuries.length === 0 ? (
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  No active injuries reported. Athlete is cleared for full prescribed loading.
                </p>
              ) : (
                <ul className="space-y-1 text-xs text-destructive">
                  {activeInjuries.map((inj, idx) => (
                    <li key={`${inj.location}-${idx}`} className="font-medium">
                      {inj.location} ({inj.severity.toUpperCase()})
                      {inj.flaggedAt ? ` — ${inj.flaggedAt}` : ""}
                      {inj.details ? `: ${inj.details}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* ════════ PAGE 3 — PRs, SESSION LOG & COACH ASSESSMENT ════════ */}
          <div className="space-y-4 border-t border-border pt-6 print:break-before-page">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-brand" /> Page 3 — Peak Performances, Session Log &
              Coach Assessment
            </h3>

            {/* Top 8 Verified PRs */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Award className="w-4 h-4 text-brand" /> Verified Peak Performances (Main Set Only)
                </h4>
                <span className="text-[11px] text-muted-foreground">
                  Top {Math.min(8, bundle.prs.length)} PRs
                </span>
              </div>
              {bundle.prs.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3 border border-dashed border-border rounded-md text-center">
                  No verified workout sets or personal records have been logged for {athlete.name} yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[11px] text-muted-foreground border-b border-border">
                        <th className="py-1.5 pr-3">Exercise</th>
                        <th className="py-1.5 pr-3">Top Set</th>
                        <th className="py-1.5 pr-3">Est. 1RM</th>
                        <th className="py-1.5 pr-3">RPE</th>
                        <th className="py-1.5">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {bundle.prs.slice(0, 8).map((pr) => (
                        <tr key={pr.exercise}>
                          <td className="py-1.5 pr-3 font-medium">{pr.exercise}</td>
                          <td className="py-1.5 pr-3 tabular-nums whitespace-nowrap">
                            {pr.weight > 0 ? `${pr.weight} kg × ${pr.reps}` : `${pr.reps} reps`}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                            {pr.weight > 0 ? `${pr.est1Rm} kg` : "-"}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums">{pr.rpe ?? "-"}</td>
                          <td className="py-1.5 text-muted-foreground whitespace-nowrap">{pr.date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Recent 8 Sessions Log */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Recent Training Sessions Log
                </h4>
                <span className="text-[11px] text-muted-foreground">
                  Last {Math.min(8, bundle.recentSessions.length)} sessions
                </span>
              </div>
              {bundle.recentSessions.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3 border border-dashed border-border rounded-md text-center">
                  No completed workout sessions logged in this window yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[11px] text-muted-foreground border-b border-border">
                        <th className="py-1.5 pr-3">Date</th>
                        <th className="py-1.5 pr-3">Key Lifts</th>
                        <th className="py-1.5 pr-3">Main Sets</th>
                        <th className="py-1.5 pr-3">Tonnage</th>
                        <th className="py-1.5">Avg RPE</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {bundle.recentSessions.slice(0, 8).map((sess) => (
                        <tr key={sess.isoDate}>
                          <td className="py-1.5 pr-3 font-medium whitespace-nowrap">{sess.label}</td>
                          <td className="py-1.5 pr-3 max-w-[260px] break-words">
                            {sess.topExercises}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums">{sess.mainSets}</td>
                          <td className="py-1.5 pr-3 tabular-nums">
                            {sess.tonnageKg.toLocaleString()} kg
                          </td>
                          <td className="py-1.5 tabular-nums">{sess.avgRpe ?? "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Coach Assessment & Notes */}
            <div className="p-4 rounded-lg border border-border bg-card space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Coach Assessment & Periodization Notes
              </h4>
              <div className="space-y-1.5 text-xs text-foreground leading-relaxed">
                {assessmentLines.map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
              {bundle.sharedNotes.length > 0 && (
                <div className="pt-2 border-t border-border space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                    Coach Notes {includePrivateNotes ? "(Shared + Private)" : "(Shared Only)"}
                  </span>
                  {bundle.sharedNotes.map((note, idx) => (
                    <p key={idx} className="text-xs text-foreground/90 break-words">
                      <span className="font-semibold">
                        {note.date} ({note.isPrivate ? "Private" : "Shared"}):
                      </span>{" "}
                      {note.content}
                    </p>
                  ))}
                </div>
              )}
              <div className="pt-2 text-[11px] text-muted-foreground flex justify-between items-center border-t border-border/60">
                <span>Evaluated by: {athlete.assignedCoachName || "Head Coach"}</span>
                <span className="font-mono">{athlete.squad || "Club Telemetry"}</span>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="no-print mx-0 mb-0 rounded-none bg-transparent border-t border-border pt-3 px-0 pb-0 sm:justify-between">
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="min-h-[44px]">
            Close
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handlePrint} className="gap-1.5 min-h-[44px]">
              <Printer className="w-4 h-4" /> Print
            </Button>
            <Button variant="default" onClick={handleDownloadPdf} className="gap-1.5 min-h-[44px]">
              <Download className="w-4 h-4" /> Save 3-Page PDF
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
