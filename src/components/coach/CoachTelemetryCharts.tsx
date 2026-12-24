"use client";

import React, { useMemo } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Activity, BarChart3, ShieldCheck } from "lucide-react";
import { useAuth } from "@/domains/auth/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { resolveHistorySets } from "@/lib/store";
import {
  ALL_WEEKDAYS,
  getMadridTodayIsoDate,
  getWeekdayKeyForIsoDate,
  getWeekdayLabel,
  getWeeklyScheduleCounts,
  toCalendarDateIso,
} from "@/lib/coachSchedule";
import {
  AnimatedContent,
  CountUp,
  SpotlightCard,
} from "@/components/reactbits/ReactBitsPrimitives";

export function CoachTelemetryCharts() {
  const { state } = useAuth();
  const { locale, tx } = useLanguage();

  const todayIso = useMemo(() => getMadridTodayIsoDate(), []);
  const athletes = state.athletes;
  const historySets = resolveHistorySets(state);

  // 1. Club Mon–Sun Scheduled Sessions vs Sets Logged (Zero fake data)
  const weeklyChartData = useMemo(() => {
    const scheduleCounts = getWeeklyScheduleCounts(
      athletes,
      state.programs,
      state.activeSession,
      todayIso
    );

    const setsByWeekday = new Map<string, number>();
    ALL_WEEKDAYS.forEach((wd) => setsByWeekday.set(wd, 0));
    historySets.forEach((s) => {
      if (!s.completedAt) return;
      const iso = toCalendarDateIso(s.completedAt);
      if (!iso) return;
      const wd = getWeekdayKeyForIsoDate(iso);
      setsByWeekday.set(wd, (setsByWeekday.get(wd) || 0) + 1);
    });

    return scheduleCounts.map((entry) => ({
      day: getWeekdayLabel(entry.weekday, locale, "short"),
      scheduled: entry.count,
      loggedSets: setsByWeekday.get(entry.weekday) || 0,
    }));
  }, [athletes, state.programs, state.activeSession, todayIso, historySets, locale]);

  // 2. Squad Fatigue & Readiness Breakdown (exclude non-checked-in athletes from "Low Fatigue")
  const fatigueStats = useMemo(() => {
    const total = athletes.length;
    const checkedInOrInjured = athletes.filter(
      (a) => (a.readinessScore ?? 0) > 0 || (a.sleepHours ?? 0) > 0 || Boolean(a.injuryStatus?.hasInjury)
    );
    const highOrSevere = checkedInOrInjured.filter(
      (a) =>
        Boolean(a.injuryStatus?.hasInjury) ||
        a.fatigueLevel === "high" ||
        a.fatigueLevel === "severe"
    ).length;
    const moderate = checkedInOrInjured.filter(
      (a) =>
        !a.injuryStatus?.hasInjury &&
        a.fatigueLevel === "moderate"
    ).length;
    const low = checkedInOrInjured.filter(
      (a) =>
        !a.injuryStatus?.hasInjury &&
        a.fatigueLevel === "low"
    ).length;
    const noCheckIn = Math.max(0, total - checkedInOrInjured.length);

    const checkedIn = athletes.filter((a) => (a.readinessScore ?? 0) > 0);
    const avgReadiness =
      checkedIn.length > 0
        ? checkedIn.reduce((acc, a) => acc + (a.readinessScore || 0), 0) / checkedIn.length
        : 0;

    return {
      total,
      low,
      moderate,
      highOrSevere,
      noCheckIn,
      checkedInCount: checkedIn.length,
      avgReadiness: Math.round(avgReadiness * 10) / 10,
      lowPct: total > 0 ? Math.round((low / total) * 100) : 0,
      modPct: total > 0 ? Math.round((moderate / total) * 100) : 0,
      highPct: total > 0 ? Math.round((highOrSevere / total) * 100) : 0,
    };
  }, [athletes]);

  // Multi-segment SVG Donut Ring geometry
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const lowLen = (fatigueStats.lowPct / 100) * circumference;
  const modLen = (fatigueStats.modPct / 100) * circumference;
  const highLen = (fatigueStats.highPct / 100) * circumference;

  const totalSetsLogged = historySets.length;

  return (
    <AnimatedContent delayMs={40}>
      <section
        aria-label={tx("Club Training & Readiness Graphs", "Gráficas del Club")}
        className="grid grid-cols-1 lg:grid-cols-3 gap-4"
      >
        {/* Graph 1: Mon-Sun Scheduled Athletes vs Logged Sets */}
        <SpotlightCard className="lg:col-span-2 bg-card rounded-2xl border border-border p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#4ae176] shrink-0" aria-hidden="true" />
                <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                  {tx("Weekly Schedule & Logged Sets", "Sesiones Semanales y Series")}
                </h3>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {tx(
                  "Planned athletes vs. logged sets per weekday across roster",
                  "Atletas programados frente a series registradas por día"
                )}
              </p>
            </div>

            <div className="flex items-center gap-3 text-[11px] font-mono shrink-0">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span className="w-2.5 h-2.5 rounded-xs bg-foreground/75" aria-hidden="true" />
                {tx("Planned", "Planificados")}
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-[#4ae176] font-semibold">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#4ae176]" aria-hidden="true" />
                {tx("Sets", "Series")} (<CountUp to={totalSetsLogged} />)
              </span>
            </div>
          </div>

          <div className="w-full h-44 min-w-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={160}>
              <BarChart data={weeklyChartData} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: "var(--secondary)", opacity: 0.45 }}
                  contentStyle={{
                    backgroundColor: "var(--card)",
                    borderColor: "var(--border)",
                    borderRadius: "12px",
                    fontSize: "12px",
                    color: "var(--foreground)",
                  }}
                />
                <Bar
                  dataKey="scheduled"
                  name={tx("Athletes Planned", "Atletas Planificados")}
                  fill="var(--foreground)"
                  fillOpacity={0.75}
                  radius={[4, 4, 0, 0]}
                  barSize={12}
                />
                <Bar
                  dataKey="loggedSets"
                  name={tx("Logged Sets", "Series Registradas")}
                  fill="#4ae176"
                  radius={[4, 4, 0, 0]}
                  barSize={12}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SpotlightCard>

        {/* Graph 2: Live Squad Fatigue & Readiness Ring */}
        <SpotlightCard
          spotlightColor="rgba(245, 158, 11, 0.14)"
          className="bg-card rounded-2xl border border-border p-4 sm:p-5"
          innerClassName="flex flex-col justify-between gap-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                <h3 className="text-sm sm:text-base font-bold text-foreground truncate">
                  {tx("Squad Readiness", "Estado del Grupo")}
                </h3>
              </div>
              <p className="text-[11px] text-muted-foreground mt-0.5 tabular-nums">
                {fatigueStats.checkedInCount} / {fatigueStats.total}{" "}
                {tx("checked in", "con chequeo")}
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
          </div>

          <div className="flex items-center justify-between gap-4">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
                <circle
                  cx="48"
                  cy="48"
                  r={radius}
                  fill="none"
                  stroke="var(--secondary)"
                  strokeWidth="10"
                />
                {fatigueStats.total > 0 && lowLen > 0 && (
                  <circle
                    cx="48"
                    cy="48"
                    r={radius}
                    fill="none"
                    stroke="#4ae176"
                    strokeWidth="10"
                    strokeDasharray={`${lowLen} ${circumference}`}
                    strokeDashoffset={0}
                    strokeLinecap="round"
                  />
                )}
                {fatigueStats.total > 0 && modLen > 0 && (
                  <circle
                    cx="48"
                    cy="48"
                    r={radius}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="10"
                    strokeDasharray={`${modLen} ${circumference}`}
                    strokeDashoffset={-lowLen}
                    strokeLinecap="round"
                  />
                )}
                {fatigueStats.total > 0 && highLen > 0 && (
                  <circle
                    cx="48"
                    cy="48"
                    r={radius}
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth="10"
                    strokeDasharray={`${highLen} ${circumference}`}
                    strokeDashoffset={-(lowLen + modLen)}
                    strokeLinecap="round"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-lg font-extrabold text-foreground leading-none tabular-nums">
                  {fatigueStats.checkedInCount > 0 ? (
                    <CountUp to={fatigueStats.avgReadiness} decimals={1} />
                  ) : (
                    "—"
                  )}
                </span>
                <span className="text-[9px] font-mono uppercase text-muted-foreground mt-0.5">
                  / 10
                </span>
              </div>
            </div>

            <div className="flex-1 space-y-2 min-w-0 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground truncate">
                  <span className="w-2 h-2 rounded-full bg-[#4ae176] shrink-0" />
                  {tx("Low Fatigue", "Fatiga Baja")}
                </span>
                <span className="font-mono font-bold text-foreground tabular-nums">
                  <CountUp to={fatigueStats.low} />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground truncate">
                  <span className="w-2 h-2 rounded-full bg-warning shrink-0" />
                  {tx("Moderate", "Moderada")}
                </span>
                <span className="font-mono font-bold text-foreground tabular-nums">
                  <CountUp to={fatigueStats.moderate} />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground truncate">
                  <span className="w-2 h-2 rounded-full bg-destructive shrink-0" />
                  {tx("High / Injury", "Alta / Lesión")}
                </span>
                <span className="font-mono font-bold text-destructive tabular-nums">
                  <CountUp to={fatigueStats.highOrSevere} />
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-muted-foreground truncate">
                  <span className="w-2 h-2 rounded-full bg-muted-foreground/40 shrink-0" />
                  {tx("No check-in", "Sin chequeo")}
                </span>
                <span className="font-mono font-bold text-muted-foreground tabular-nums">
                  <CountUp to={fatigueStats.noCheckIn} />
                </span>
              </div>
            </div>
          </div>
        </SpotlightCard>
      </section>
    </AnimatedContent>
  );
}
