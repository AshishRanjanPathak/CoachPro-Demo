"use client";

import React, { useState, useMemo, useRef } from "react";
import { AthleteProfile } from "@/types";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveHistorySets } from "@/lib/store";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Trophy, TrendingUp, Calendar, Filter, Dumbbell, Award, ArrowUpRight, Search, X } from "lucide-react";
import { buildExerciseHistoryFromSets } from "@/lib/workoutAnalytics";
import { getExerciseIndex, resolveExerciseMeta } from "@/lib/exercises";

interface IndividualProgressAnalyticsProps {
  athlete: AthleteProfile;
}

export function IndividualProgressAnalytics({ athlete }: IndividualProgressAnalyticsProps) {
  const { state } = useAuth();
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>("ex-1"); // Default: Barbell Back Squat
  const [selectedMetric, setSelectedMetric] = useState<"est1rm" | "maxWeight" | "volume" | "reps">("est1rm");
  const [dateRange, setDateRange] = useState<"1M" | "3M" | "6M" | "ALL">("3M");
  const [exerciseSearch, setExerciseSearch] = useState("");

  const historySets = resolveHistorySets(state);
  const allKnownExercises = useMemo(() => {
    const repDb = getExerciseIndex();
    const base = [
      ...state.exercises,
      ...repDb.filter(
        (r) => !state.exercises.some((e) => e.id === r.id || e.name === r.name)
      ),
    ];
    const seen = new Set(base.map((e) => e.name.toLowerCase()));
    const customFromLogs = historySets
      .filter((s) => !seen.has(s.exerciseName.trim().toLowerCase()))
      .reduce<Array<{ id: string; name: string; category: string; trackingMethod: "weight_reps" }>>(
        (acc, s) => {
          const key = s.exerciseName.trim().toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            acc.push({
              id: s.exerciseId || `custom-${key}`,
              name: s.exerciseName,
              category: "custom",
              trackingMethod: "weight_reps",
            });
          }
          return acc;
        },
        []
      );
    return [...base, ...customFromLogs];
  }, [state.exercises, historySets]);

  const filteredExerciseList = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    if (!q) return allKnownExercises;
    return allKnownExercises.filter(
      (e) => e.name.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)
    );
  }, [allKnownExercises, exerciseSearch]);

  const selectedExercise = useMemo(() => {
    return (
      resolveExerciseMeta(selectedExerciseId, state.exercises) || state.exercises[0]
    );
  }, [state.exercises, selectedExerciseId]);

  // KPI card animation refs
  const peak1RmRef = useRef<HTMLSpanElement | null>(null);
  const peakWeightRef = useRef<HTMLSpanElement | null>(null);
  const deltaKgRef = useRef<HTMLSpanElement | null>(null);
  const volumeRef = useRef<HTMLSpanElement | null>(null);

  // Derive progression telemetry strictly from logged workout sets for this athlete
  const analyticsData = useMemo(() => {
    const setsForAthlete = historySets.filter(
      (s) => s.athleteId === athlete.id || (!s.athleteId && state.activeSession?.athleteId === athlete.id)
    );
    let runningBest = 0;
    const fullDataset = buildExerciseHistoryFromSets(
      setsForAthlete,
      selectedExercise?.id || "ex-1",
      selectedExercise?.trackingMethod,
      selectedExercise?.name
    ).map((pt) => {
      const score = pt.est1rm > 0 ? pt.est1rm : pt.reps;
      const isTruePr = score > runningBest;
      if (isTruePr) runningBest = score;
      return {
        date: pt.date,
        weight: pt.weight,
        reps: pt.reps,
        est1rm: pt.est1rm,
        volume: pt.tonnage,
        isTruePr,
      };
    });

    if (dateRange === "1M") return fullDataset.slice(-4);
    if (dateRange === "3M") return fullDataset.slice(-8);
    if (dateRange === "6M") return fullDataset.slice(-14);
    return fullDataset;
  }, [historySets, state.activeSession?.athleteId, athlete.id, selectedExercise, dateRange]);

  const peakWeight = useMemo(
    () => (analyticsData.length > 0 ? Math.max(...analyticsData.map((d) => d.weight)) : 0),
    [analyticsData]
  );
  const peak1RM = useMemo(
    () => (analyticsData.length > 0 ? Math.max(...analyticsData.map((d) => d.est1rm)) : 0),
    [analyticsData]
  );
  const totalVolume = useMemo(() => analyticsData.reduce((acc, d) => acc + d.volume, 0), [analyticsData]);
  const firstPoint = analyticsData[0]?.weight || 0;
  const lastPoint = analyticsData[analyticsData.length - 1]?.weight || 0;
  const progressDeltaKg = analyticsData.length >= 2 ? Math.round((lastPoint - firstPoint) * 10) / 10 : 0;
  const progressPct = analyticsData.length >= 2 && firstPoint > 0 ? Math.round((progressDeltaKg / firstPoint) * 1000) / 10 : 0;

  // Compute metric-specific Y-axis domain to prevent Recharts flat lines or clipping
  const yDomain = useMemo(() => {
    if (analyticsData.length === 0) return [0, 100];
    const values = analyticsData.map((d) => {
      if (selectedMetric === "volume") return d.volume;
      if (selectedMetric === "reps") return d.reps;
      if (selectedMetric === "maxWeight") return d.weight;
      return d.est1rm;
    });
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const pad = selectedMetric === "reps" ? 1 : Math.max((maxVal - minVal) * 0.15, 2);
    return [Math.max(0, Math.floor(minVal - pad)), Math.ceil(maxVal + pad)];
  }, [analyticsData, selectedMetric]);

  const chartKey = `${selectedExercise.id}-${selectedMetric}-${dateRange}`;

  return (
    <div className="space-y-6">
      {/* Controls Bar: Exercise Explorer & Date Filters */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between bg-card p-3.5 sm:p-4 rounded-xl border border-border shadow-xs min-w-0">
        {/* Exercise Explorer Selector with Quick Search Button */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 lg:max-w-lg min-w-0">
          <div className="relative flex-1 min-w-0 flex items-center gap-2">
            <Dumbbell className="w-4 h-4 text-brand shrink-0" aria-hidden="true" />
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input
                type="text"
                placeholder="Search exercise..."
                value={exerciseSearch}
                onChange={(e) => {
                  const val = e.target.value;
                  setExerciseSearch(val);
                  const match = allKnownExercises.find((ex) =>
                    ex.name.toLowerCase().includes(val.toLowerCase())
                  );
                  if (match) setSelectedExerciseId(match.id);
                }}
                className="w-full text-base sm:text-xs bg-secondary border border-border rounded-lg pl-8 pr-8 py-2 text-foreground font-semibold min-h-[44px] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
                aria-label="Search exercise to analyze"
              />
              {exerciseSearch && (
                <button
                  type="button"
                  onClick={() => setExerciseSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                  aria-label="Clear exercise search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
          <select
            aria-label="Select exercise to analyze"
            value={selectedExerciseId}
            onChange={(e) => setSelectedExerciseId(e.target.value)}
            className="text-base sm:text-xs bg-secondary border border-border rounded-lg px-3 py-2 text-foreground font-semibold min-h-[44px] w-full sm:w-auto sm:max-w-[190px] cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none truncate"
          >
            {filteredExerciseList.length === 0 ? (
              <option disabled>No match</option>
            ) : (
              filteredExerciseList.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Metric Selector Pills */}
        <div className="flex items-center gap-1 bg-secondary p-1 rounded-lg border border-border w-full lg:w-auto max-w-full overflow-x-auto overflow-y-hidden touch-pan-x overscroll-x-contain no-scrollbar min-w-0" role="tablist" aria-label="Metric selector">
          {[
            { id: "est1rm", label: "Est. 1RM" },
            { id: "maxWeight", label: "Working Load" },
            { id: "volume", label: "Volume (kg)" },
            { id: "reps", label: "Reps Count" },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={selectedMetric === m.id}
              onClick={() => setSelectedMetric(m.id as any)}
              className={`px-3 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[40px] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none cursor-pointer ${
                selectedMetric === m.id
                  ? "bg-card text-brand shadow-xs font-bold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Date Range Selector Pills */}
        <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-secondary p-1 rounded-lg border border-border shrink-0" role="tablist" aria-label="Time range filter">
          {(["1M", "3M", "6M", "ALL"] as const).map((range) => (
            <button
              key={range}
              type="button"
              role="tab"
              aria-selected={dateRange === range}
              onClick={() => setDateRange(range)}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors min-h-[40px] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none cursor-pointer ${
                dateRange === range
                  ? "bg-card text-foreground shadow-xs font-bold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {range}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-4 border-border shadow-xs bg-card">
          <div className="text-xs text-muted-foreground uppercase font-medium">Estimated 1RM Peak</div>
          <div className="text-2xl font-bold text-brand tabular-nums mt-1 flex items-baseline gap-1">
            <span ref={peak1RmRef}>{peak1RM}</span>
            <span className="text-sm font-normal text-muted-foreground">kg</span>
          </div>
          <div className="text-[11px] text-success font-medium mt-0.5">Calculated by Epley / Brzycki</div>
        </Card>

        <Card className="p-4 border-border shadow-xs bg-card">
          <div className="text-xs text-muted-foreground uppercase font-medium">Max Working Set</div>
          <div className="text-2xl font-bold text-foreground tabular-nums mt-1 flex items-baseline gap-1">
            <span ref={peakWeightRef}>{peakWeight}</span>
            <span className="text-sm font-normal text-muted-foreground">kg</span>
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">Verified logged performance</div>
        </Card>

        <Card className="p-4 border-border shadow-xs bg-card">
          <div className="text-xs text-muted-foreground uppercase font-medium">Period Net Progress</div>
          <div
            className={`text-2xl font-bold tabular-nums mt-1 flex items-baseline gap-1 ${
              analyticsData.length < 2 || progressDeltaKg === 0
                ? "text-foreground"
                : progressDeltaKg > 0
                  ? "text-success"
                  : "text-destructive"
            }`}
          >
            <span ref={deltaKgRef}>
              {analyticsData.length < 2
                ? "—"
                : progressDeltaKg > 0
                  ? `+${progressDeltaKg}`
                  : `${progressDeltaKg}`}
            </span>
            {analyticsData.length >= 2 && (
              <span className="text-sm font-normal text-muted-foreground">kg</span>
            )}
          </div>
          <div
            className={`text-[11px] font-medium mt-0.5 ${
              analyticsData.length < 2 || progressDeltaKg === 0
                ? "text-muted-foreground"
                : progressDeltaKg > 0
                  ? "text-success"
                  : "text-destructive"
            }`}
          >
            {analyticsData.length < 2
              ? "Need 2+ sessions"
              : progressPct > 0
                ? `+${progressPct}% Overload gain`
                : progressPct < 0
                  ? `${progressPct}% Change`
                  : "0% Flat"}
          </div>
        </Card>

        <Card className="p-4 border-border shadow-xs bg-card">
          <div className="text-xs text-muted-foreground uppercase font-medium">Total Volume Tonnage</div>
          <div className="text-2xl font-bold text-foreground tabular-nums mt-1 flex items-baseline gap-1">
            <span ref={volumeRef}>{(totalVolume / 1000).toFixed(1)}</span>
            <span className="text-sm font-normal text-muted-foreground">k kg</span>
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">{analyticsData.length} sessions completed</div>
        </Card>
      </div>

      {/* Primary Trend Chart (Recharts Interactive Visual with Dynamic Key) */}
      <Card className="border-border shadow-xs bg-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base font-bold flex items-center gap-2">
                <span>{selectedExercise.name}</span>
                <span className="text-muted-foreground font-normal text-xs">
                  — {selectedMetric === "volume" ? "Volume Tonnage" : selectedMetric === "reps" ? "Repetitions" : selectedMetric === "maxWeight" ? "Working Weight" : "Progression Curve (Est. 1RM)"}
                </span>
              </CardTitle>
              <CardDescription className="text-xs">
                Performance across {analyticsData.length} verified sessions for {athlete.name} ({dateRange} window)
              </CardDescription>
            </div>
            <Badge variant="secondary" className="font-mono text-xs">
              {dateRange} Window • {analyticsData.length} pts
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {analyticsData.length > 0 ? (
            <div className="h-64 w-full pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  key={chartKey}
                  data={analyticsData}
                  margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="metricGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--foreground)" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="var(--foreground)" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.7} />
                  <XAxis dataKey="date" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} />
                  <YAxis
                    stroke="var(--muted-foreground)"
                    fontSize={11}
                    tickLine={false}
                    domain={yDomain}
                    tickFormatter={(val) => (selectedMetric === "volume" && val >= 1000 ? `${(val / 1000).toFixed(1)}k` : `${val}`)}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0].payload;
                        return (
                          <div className="bg-card border border-border p-3 rounded-lg shadow-lg text-xs space-y-1">
                            <p className="font-bold text-foreground font-mono">{data.date}</p>
                            <p className="text-brand font-semibold tabular-nums">Load: {data.weight}&nbsp;kg × {data.reps}&nbsp;reps</p>
                            <p className="text-foreground tabular-nums">Est. 1RM: {data.est1rm}&nbsp;kg</p>
                            <p className="text-muted-foreground tabular-nums">Volume: {data.volume}&nbsp;kg</p>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey={
                      selectedMetric === "volume"
                        ? "volume"
                        : selectedMetric === "reps"
                        ? "reps"
                        : selectedMetric === "maxWeight"
                        ? "weight"
                        : "est1rm"
                    }
                    stroke="var(--foreground)"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#metricGrad)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-44 rounded-xl border border-dashed border-border bg-secondary/20 flex flex-col items-center justify-center text-center px-4">
              <Dumbbell className="w-5 h-5 text-muted-foreground mb-1.5" aria-hidden="true" />
              <p className="text-xs font-semibold text-foreground">No logged sets yet</p>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {athlete.name} has not recorded any sets for {selectedExercise.name} yet.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Volume Distribution Bar Chart */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-bold">Session Tonnage Distribution (kg)</CardTitle>
          <CardDescription className="text-xs">
            Volume density per training session for progressive overload tracking ({dateRange} window)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {analyticsData.length > 0 ? (
            <div className="h-44 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  key={`volume-bar-${selectedExercise.id}-${dateRange}`}
                  data={analyticsData}
                  margin={{ top: 10, right: 10, left: -10, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" opacity={0.7} />
                  <XAxis dataKey="date" stroke="var(--muted-foreground)" fontSize={11} tickLine={false} />
                  <YAxis
                    stroke="var(--muted-foreground)"
                    fontSize={11}
                    tickLine={false}
                    tickFormatter={(val) => (val >= 1000 ? `${(val / 1000).toFixed(1)}k` : `${val}`)}
                  />
                  <Tooltip
                    formatter={(value: any) => [`${value} kg`, "Session Tonnage"]}
                    contentStyle={{ backgroundColor: "var(--card)", borderColor: "var(--border)", borderRadius: "8px", fontSize: "12px", color: "var(--foreground)" }}
                  />
                  <Bar
                    dataKey="volume"
                    fill="var(--foreground)"
                    radius={[4, 4, 0, 0]}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-28 rounded-xl border border-dashed border-border bg-secondary/20 flex items-center justify-center text-xs text-muted-foreground">
              Session tonnage bars will appear once sets are logged.
            </div>
          )}
        </CardContent>
      </Card>

      {/* Data Table */}
      <Card className="border-border shadow-xs bg-card">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-base font-bold">Verified Workout Attempts</CardTitle>
              <CardDescription className="text-xs">
                Individual session records for {selectedExercise.name} ({analyticsData.length} entries)
              </CardDescription>
            </div>
            <Badge variant="outline" className="text-xs font-mono">
              {analyticsData.length} Logs
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Top Load</TableHead>
                <TableHead>Completed Reps</TableHead>
                <TableHead>Est. 1RM</TableHead>
                <TableHead>Session Tonnage</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {analyticsData.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-6 text-xs text-muted-foreground">
                    No workout entries recorded for this exercise yet.
                  </TableCell>
                </TableRow>
              ) : (
                analyticsData.map((row, i) => (
                  <TableRow key={`${row.date}-${row.weight}-${i}`}>
                    <TableCell className="font-mono text-xs text-foreground font-semibold">{row.date}</TableCell>
                    <TableCell className="font-bold tabular-nums text-foreground">{row.weight} kg</TableCell>
                    <TableCell className="tabular-nums text-foreground">{row.reps} reps</TableCell>
                    <TableCell className="font-semibold text-brand tabular-nums">{row.est1rm} kg</TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">{row.volume} kg</TableCell>
                    <TableCell>
                      {row.isTruePr ? (
                        <Badge variant="default" className="text-[10px] py-0">PR</Badge>
                      ) : i === analyticsData.length - 1 ? (
                        <Badge variant="outline" className="text-[10px] py-0">Latest</Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px] py-0">Verified</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
