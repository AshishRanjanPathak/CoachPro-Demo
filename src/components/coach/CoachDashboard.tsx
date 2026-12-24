"use client";

import React, { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/domains/auth/AuthContext";
import { AthleteProfile } from "@/types";
import { CoachTriageQueue } from "@/components/coach/stitch/CoachTriageQueue";
import { CoachSleepTable } from "@/components/coach/stitch/CoachSleepTable";
import { CoachActivityFeed } from "@/components/coach/stitch/CoachActivityFeed";
import { SundayRpeComplianceCard } from "@/components/coach/SundayRpeComplianceCard";
import { CountUp, SpotlightCard } from "@/components/reactbits/ReactBitsPrimitives";

const CoachTelemetryCharts = dynamic(
  () => import("@/components/coach/CoachTelemetryCharts").then((m) => m.CoachTelemetryCharts),
  {
    ssr: false,
    loading: () => <div className="h-[260px] rounded-2xl border border-border bg-card animate-pulse" aria-busy="true" />,
  }
);
const DailyCoachSummaryDialog = dynamic(
  () =>
    import("@/components/coach/DailyCoachSummaryDialog").then((m) => m.DailyCoachSummaryDialog),
  { ssr: false }
);
import { Badge } from "@/components/ui/badge";
import {
  ArrowDown,
  PlusCircle,
  Megaphone,
  Bell,
  CalendarCheck,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import {
  getMadridTodayIsoDate,
  getAthletesLoggedOrCompletedToday,
  hasSeenCoachSummaryToday,
} from "@/lib/coachSchedule";
import { getAthleteUrgency } from "@/lib/coachUrgency";

interface CoachDashboardProps {
  onSelectAthlete: (athlete: AthleteProfile) => void;
  onOpenMessages: (athleteId: string) => void;
  onNavigateToBuilder: () => void;
  onOpenQueue?: () => void;
}

export function CoachDashboard({
  onSelectAthlete,
  onOpenMessages,
  onNavigateToBuilder,
  onOpenQueue,
}: CoachDashboardProps) {
  const { state } = useAuth();
  const { tx } = useLanguage();
  const [broadcastNotice, setBroadcastNotice] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState<boolean>(false);

  const todayIso = useMemo(() => getMadridTodayIsoDate(), []);

  useEffect(() => {
    if (hasSeenCoachSummaryToday(todayIso)) return;
    const timer = window.setTimeout(() => {
      setSummaryOpen(true);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [todayIso]);

  const athletes = state.athletes;
  const urgencyList = athletes.map((a) => ({ athlete: a, urgency: getAthleteUrgency(a) }));
  const flaggedCount = urgencyList.filter((u) => u.urgency.isFlagged).length;
  const injuredCount = urgencyList.filter((u) => u.urgency.tier === "urgent").length;
  const highFatigueCount = urgencyList.filter((u) => u.urgency.tier === "high").length;
  const leadAttention =
    urgencyList.find((u) => u.urgency.tier === "urgent")?.athlete ||
    urgencyList.find((u) => u.urgency.tier === "high")?.athlete;
  const sleepCheckIns = athletes.filter((a) => (a.sleepHours ?? 0) > 0);
  const readinessCheckIns = athletes.filter((a) => (a.readinessScore ?? 0) > 0);
  const avgSleep = sleepCheckIns.length > 0
    ? (sleepCheckIns.reduce((sum, a) => sum + (a.sleepHours ?? 0), 0) / sleepCheckIns.length).toFixed(1)
    : "—";
  const avgReadiness = readinessCheckIns.length > 0
    ? (readinessCheckIns.reduce((sum, a) => sum + a.readinessScore, 0) / readinessCheckIns.length).toFixed(1)
    : "—";
  const lowSleepPct = sleepCheckIns.length > 0
    ? Math.round((sleepCheckIns.filter((a) => (a.sleepHours ?? 0) < 6.5).length / sleepCheckIns.length) * 100)
    : 0;
  const midSleepPct = sleepCheckIns.length > 0
    ? Math.round((sleepCheckIns.filter((a) => (a.sleepHours ?? 0) >= 6.5 && (a.sleepHours ?? 0) < 7.5).length / sleepCheckIns.length) * 100)
    : 0;
  const goodSleepPct = sleepCheckIns.length > 0 ? Math.max(0, 100 - lowSleepPct - midSleepPct) : 0;

  const completedTodayCount = useMemo(
    () =>
      getAthletesLoggedOrCompletedToday(
        state.athletes,
        state.programs,
        state.activeSession,
        todayIso
      ).length,
    [state.athletes, state.programs, state.activeSession, todayIso]
  );

  const showNotice = (msg: string) => {
    setBroadcastNotice(msg);
    setTimeout(() => {
      setBroadcastNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const handleBroadcast = () => {
    showNotice(`Team Broadcast dispatched to all ${athletes.length} athletes: 'Hydration & mobility check before tomorrow\'s squat session.'`);
  };

  return (
    <div className="w-full max-w-7xl mx-auto space-y-6 pb-12">
      {/* Coach Status Sub-Bar & Tactical Quick-Nav (Stitch Design) */}
      <section className="flex flex-col space-y-4">
        <div className="bg-card rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4 border border-border shadow-xs">
          <div className="flex items-center gap-3.5">
            <div className="relative">
              <div className="w-12 h-12 rounded-xl bg-secondary flex items-center justify-center text-brand text-base font-bold font-mono border border-border">
                EP
              </div>
              <span className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-success ring-2 ring-card"></span>
            </div>
            <div className="flex flex-col">
              <span className="text-base sm:text-lg font-bold text-foreground tracking-tight">
                Emilio Pazos
              </span>
              <div className="flex items-center gap-2 text-muted-foreground text-xs mt-0.5">
                <span className="font-mono">{athletes.length} {tx("Athletes", "Atletas")}</span>
                <span>•</span>
                <span className="font-mono">RcTraining / Verin FC</span>
              </div>
            </div>
          </div>

          {/* Quick Action Utility Rail */}
          <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto">
            <button
              type="button"
              onClick={() => setSummaryOpen(true)}
              className="h-10 px-3.5 sm:px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-semibold text-xs flex items-center gap-2 border border-border transition-colors shrink-0 cursor-pointer min-h-[44px]"
            >
              <CalendarCheck className="w-4 h-4 text-brand shrink-0" aria-hidden="true" />
              <span>{tx("Today's Summary", "Resumen de Hoy")}</span>
              <Badge
                variant="outline"
                className="h-5 px-1.5 font-mono text-[10px] border-brand/30 bg-brand/15 text-brand tabular-nums"
              >
                {completedTodayCount}
              </Badge>
            </button>
            <button
              type="button"
              onClick={onNavigateToBuilder}
              className="h-10 px-3.5 sm:px-4 rounded-xl bg-primary text-primary-foreground font-semibold text-xs flex items-center gap-1.5 shadow-xs hover:opacity-90 active:scale-[0.98] transition-colors shrink-0 cursor-pointer min-h-[44px]"
            >
              <PlusCircle className="w-4 h-4" aria-hidden="true" />
              <span>{tx("New Program", "Nuevo Programa")}</span>
            </button>
            <button
              type="button"
              onClick={handleBroadcast}
              className="h-10 px-3.5 sm:px-4 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-semibold text-xs flex items-center gap-1.5 border border-border transition-colors shrink-0 cursor-pointer min-h-[44px]"
            >
              <Megaphone className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <span>{tx("Broadcast", "Aviso Global")}</span>
            </button>
            <button
              type="button"
              aria-label={`View ${injuredCount + highFatigueCount} alerts in attention queue`}
              onClick={onOpenQueue}
              className="h-10 w-10 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground flex items-center justify-center relative border border-border transition-colors shrink-0 cursor-pointer min-h-[44px] min-w-[44px]"
            >
              <Bell className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-destructive text-destructive-foreground font-mono text-[9px] flex items-center justify-center font-bold tabular-nums">
                {injuredCount + highFatigueCount}
              </span>
            </button>
          </div>
        </div>

        {/* Broadcast Toast Banner */}
        {broadcastNotice && (
          <div role="status" aria-live="polite" className="p-3 rounded-xl bg-brand/15 border border-brand/20 text-brand text-xs font-medium flex items-center gap-2">
            <Megaphone className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{broadcastNotice}</span>
          </div>
        )}
      </section>

      {/* Section: Top Telemetry KPI Cards (4 Cards) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* KPI 1: Active Roster Load */}
        <SpotlightCard
          className="bg-card rounded-xl p-4 sm:p-5 border border-border"
          innerClassName="flex flex-col justify-between space-y-3"
        >
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
            {tx("Active Roster", "Plantilla Activa")}
          </span>
          <div className="text-2xl sm:text-3xl font-bold font-mono text-foreground tracking-tight tabular-nums flex items-baseline gap-1.5">
            <CountUp to={athletes.length} />
            <span className="text-sm font-normal text-muted-foreground">{tx("Athletes", "Atletas")}</span>
          </div>
          <div className="flex -space-x-2 pt-1">
            {athletes.slice(0, 3).map(ath => (
              <div key={ath.id} className="w-7 h-7 rounded-full bg-secondary text-foreground text-[10px] font-mono font-bold flex items-center justify-center ring-2 ring-card shrink-0" title={ath.name}>
                {(ath.name || "A").split(" ").map(n => n[0]).join("")}
              </div>
            ))}
            {athletes.length > 3 && (
              <div className="w-7 h-7 rounded-full bg-secondary text-muted-foreground text-[10px] font-mono font-bold flex items-center justify-center ring-2 ring-card shrink-0">
                +{athletes.length - 3}
              </div>
            )}
          </div>
        </SpotlightCard>

        {/* KPI 2: Attention */}
        <SpotlightCard
          spotlightColor="rgba(239, 68, 68, 0.14)"
          className="bg-card rounded-xl p-4 sm:p-5 border border-border border-l-2 border-l-destructive"
          innerClassName="flex flex-col justify-between space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
              {tx("Attention", "Atención")}
            </span>
            <span className="w-2 h-2 rounded-full bg-destructive" aria-hidden="true" />
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold font-mono text-destructive tracking-tight flex items-baseline gap-2 tabular-nums">
              <span>
                <CountUp to={flaggedCount} /> {tx("Urgent", "Urgentes")}
              </span>
              <span className="text-sm font-normal text-muted-foreground">
                ({injuredCount} {tx("Inj", "Les")} / {highFatigueCount} {tx("Fatigue", "Fatiga")})
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {leadAttention
                ? `${leadAttention.name} • ${leadAttention.injuryStatus?.hasInjury ? leadAttention.injuryStatus.injuryLocation : tx("High Fatigue / Low Readiness", "Fatiga Alta / Baja Prep.")}`
                : tx("No urgent injury or fatigue alerts", "Sin alertas urgentes de lesión o fatiga")}
            </p>
          </div>
        </SpotlightCard>

        {/* KPI 3: Sleep */}
        <SpotlightCard
          spotlightColor="rgba(245, 158, 11, 0.14)"
          className="bg-card rounded-xl p-4 sm:p-5 border border-border"
          innerClassName="flex flex-col justify-between space-y-3"
        >
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
            {tx("Avg Sleep", "Sueño Medio")}
          </span>
          <div>
            <div className="text-2xl sm:text-3xl font-bold font-mono text-foreground tracking-tight tabular-nums flex items-baseline gap-1">
              {sleepCheckIns.length > 0 ? (
                <CountUp to={Number(avgSleep)} decimals={1} />
              ) : (
                <span>{avgSleep}</span>
              )}
              <span className="text-sm font-normal text-muted-foreground">hrs</span>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1 tabular-nums">
              <ArrowDown className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
              {tx("Target: 7.5h club baseline", "Objetivo: 7.5h media club")}
            </p>
          </div>
          <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden flex">
            <div className="bg-destructive h-full" style={{ width: `${lowSleepPct}%` }}></div>
            <div className="bg-warning h-full" style={{ width: `${midSleepPct}%` }}></div>
            <div className="bg-success h-full" style={{ width: `${goodSleepPct}%` }}></div>
          </div>
        </SpotlightCard>

        {/* KPI 4: Readiness */}
        <SpotlightCard
          className="bg-card rounded-xl p-4 sm:p-5 border border-border"
          innerClassName="flex flex-col justify-between space-y-3"
        >
          <span className="text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
            {tx("Readiness", "Energía")}
          </span>
          <div className="text-2xl sm:text-3xl font-bold font-mono text-foreground tracking-tight flex items-baseline gap-1 tabular-nums">
            {readinessCheckIns.length > 0 ? (
              <CountUp to={Number(avgReadiness)} decimals={1} />
            ) : (
              <span>{avgReadiness}</span>
            )}
            <span className="text-sm text-muted-foreground">/ 10</span>
          </div>
          <div className="grid grid-cols-5 gap-1 h-1.5">
            <div className="bg-destructive rounded-full"></div>
            <div className="bg-warning rounded-full"></div>
            <div className="bg-warning/70 rounded-full"></div>
            <div className="bg-success rounded-full"></div>
            <div className="bg-secondary rounded-full"></div>
          </div>
        </SpotlightCard>
      </section>

      {/* Coach Overview Sections */}
      <div className="space-y-6">
        <CoachTelemetryCharts />
        <SundayRpeComplianceCard />
        <CoachTriageQueue
          onSelectAthlete={onSelectAthlete}
          onOpenMessages={onOpenMessages}
        />
        <CoachSleepTable
          onSelectAthlete={(athId) => {
            const ath = athletes.find((a) => a.id === athId);
            if (ath) onSelectAthlete(ath);
          }}
          onOpenMessages={onOpenMessages}
        />
        <CoachActivityFeed />
      </div>

      {summaryOpen && (
        <DailyCoachSummaryDialog
          open={summaryOpen}
          onOpenChange={setSummaryOpen}
          onSelectAthlete={onSelectAthlete}
          onNudgeSent={showNotice}
        />
      )}
    </div>
  );
}
