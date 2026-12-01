"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { AthleteProfile, WeekdayKey } from "@/types";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { AthleteProfileView } from "@/components/coach/AthleteProfileView";
import {
  Search,
  ChevronRight,
  ChevronLeft,
  AlertCircle,
  CheckCircle2,
  LayoutList,
  LayoutGrid,
  Zap,
  Activity,
  MessageSquare,
  Sliders,
  CheckSquare,
  Square,
  Calendar,
  CalendarCheck,
  Send,
  Clock,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import {
  getTodayWeekdayKey,
  getTodayIsoDate,
  getWeekdayLabel,
  getWeeklyScheduleCounts,
  getScheduledSessionsForWeekday,
  getAthletesLoggedOrCompletedToday,
  resolveAthleteSessionForWeekday,
  hasSeenCoachSummaryToday,
  markCoachSummarySeenToday,
  loadCoachNudges,
} from "@/lib/coachSchedule";

export function AthleteRoster() {
  const { state, sendFriendlyNudge, sendBulkFriendlyNudge } = useAuth();
  const { locale, isEs, tx } = useLanguage();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [squadFilter, setSquadFilter] = useState<string>("all");
  const [weekdayFilter, setWeekdayFilter] = useState<WeekdayKey | "all">("all");
  const [sortBy, setSortBy] = useState<"priority" | "cns" | "adherence" | "name">("priority");
  const [viewMode, setViewMode] = useState<"compact" | "cards">("compact");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [selectedAthlete, setSelectedAthlete] = useState<AthleteProfile | null>(null);

  // Daily Check-in Popup (auto-opens once on first visit per day; reopenable via subtle button)
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [summaryTab, setSummaryTab] = useState<"completed" | "scheduled">("completed");
  const [selectedScheduleDay, setSelectedScheduleDay] = useState<WeekdayKey>(() => getTodayWeekdayKey());
  const [schedulePanelOpen, setSchedulePanelOpen] = useState(false);
  const [nudgedTodayIds, setNudgedTodayIds] = useState<string[]>([]);

  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const todayWeekday = useMemo(() => getTodayWeekdayKey(), []);

  useEffect(() => {
    const syncNudges = () => {
      const todayNudges = loadCoachNudges()
        .filter((n) => n.date === getTodayIsoDate())
        .map((n) => n.athleteId);
      setNudgedTodayIds(todayNudges);
    };
    syncNudges();
    window.addEventListener("coachpro_nudge_updated", syncNudges);

    // Delay auto-opening slightly so mobile tap/click events on tab switch finish cleanly
    // before Radix Dialog's outside-pointer listener mounts. Mark seen on actual dismiss.
    let timerId: number | undefined;
    if (!hasSeenCoachSummaryToday()) {
      timerId = window.setTimeout(() => {
        setSummaryOpen(true);
      }, 150);
    }

    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
      window.removeEventListener("coachpro_nudge_updated", syncNudges);
    };
  }, []);

  const weeklyCounts = useMemo(
    () => getWeeklyScheduleCounts(state.athletes, state.programs, state.activeSession, todayIso),
    [state.athletes, state.programs, state.activeSession, todayIso]
  );

  const completedOrLoggedToday = useMemo(
    () => getAthletesLoggedOrCompletedToday(state.athletes, state.programs, state.activeSession, todayIso),
    [state.athletes, state.programs, state.activeSession, todayIso]
  );

  const todayScheduledSessions = useMemo(
    () =>
      getScheduledSessionsForWeekday(
        state.athletes,
        state.programs,
        state.activeSession,
        todayWeekday,
        todayIso
      ),
    [state.athletes, state.programs, state.activeSession, todayWeekday, todayIso]
  );

  const selectedDaySessions = useMemo(
    () =>
      getScheduledSessionsForWeekday(
        state.athletes,
        state.programs,
        state.activeSession,
        selectedScheduleDay,
        todayIso
      ),
    [state.athletes, state.programs, state.activeSession, selectedScheduleDay, todayIso]
  );

  const pendingTodayIds = useMemo(
    () =>
      todayScheduledSessions
        .filter((s) => s.logStatus === "pending" && !nudgedTodayIds.includes(s.athlete.id))
        .map((s) => s.athlete.id),
    [todayScheduledSessions, nudgedTodayIds]
  );

  const handleNudgeOne = (athlete: AthleteProfile) => {
    sendFriendlyNudge(athlete.id);
    setBulkNotice(
      isEs
        ? `Aviso amable enviado a ${athlete.name} (chat + campana).`
        : `Friendly nudge sent to ${athlete.name} (Chat + Bell reminder).`
    );
    setTimeout(() => setBulkNotice(null), 3500);
  };

  const handleNudgeAllPending = () => {
    if (pendingTodayIds.length === 0) return;
    const count = sendBulkFriendlyNudge(pendingTodayIds);
    setBulkNotice(
      isEs
        ? `Aviso amable enviado a ${count} atletas pendientes hoy.`
        : `Friendly nudge sent to ${count} pending athlete${count === 1 ? "" : "s"} today.`
    );
    setTimeout(() => setBulkNotice(null), 3500);
  };

  // Macro Health Metrics across entire roster (scale proof)
  const totalCount = state.athletes.length;
  const urgentCount = state.athletes.filter(a => a.status === "needs_attention" || a.injuryStatus?.hasInjury).length;
  const optimalCount = totalCount - urgentCount;
  const optimalPct = Math.round((optimalCount / totalCount) * 100);
  const urgentPct = Math.round((urgentCount / totalCount) * 100);

  // Distinct squads
  const squads = useMemo(() => {
    const set = new Set<string>();
    state.athletes.forEach(a => { if (a.squad) set.add(a.squad); });
    return Array.from(set);
  }, [state.athletes]);

  // Filtering & Sorting
  const filteredAthletes = useMemo(() => {
    let list = state.athletes.filter((ath) => {
      const q = search.toLowerCase();
      const matchesSearch =
        ath.name.toLowerCase().includes(q) ||
        ath.email.toLowerCase().includes(q) ||
        ath.trainingGoal.toLowerCase().includes(q) ||
        (ath.squad && ath.squad.toLowerCase().includes(q));
      const matchesStatus = statusFilter === "all" || ath.status === statusFilter;
      const matchesSquad = squadFilter === "all" || ath.squad === squadFilter;
      const matchesDay =
        weekdayFilter === "all" ||
        Boolean(resolveAthleteSessionForWeekday(ath, state.programs, weekdayFilter));
      return matchesSearch && matchesStatus && matchesSquad && matchesDay;
    });

    list.sort((a, b) => {
      if (sortBy === "priority") return a.priorityRank - b.priorityRank;
      if (sortBy === "cns") return a.readinessScore - b.readinessScore;
      if (sortBy === "adherence") return a.adherencePercentage - b.adherencePercentage;
      if (sortBy === "name") return a.name.localeCompare(b.name);
      return 0;
    });

    return list;
  }, [state.athletes, state.programs, search, statusFilter, squadFilter, weekdayFilter, sortBy]);

  // Pagination slice
  const totalPages = Math.max(1, Math.ceil(filteredAthletes.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginatedAthletes = filteredAthletes.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  // Bulk actions handlers
  const handleToggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllOnPage = () => {
    const pageIds = paginatedAthletes.map(a => a.id);
    const allSelected = pageIds.every(id => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds(prev => prev.filter(id => !pageIds.includes(id)));
    } else {
      setSelectedIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleBatchDeload = () => {
    setBulkNotice(`Dispatched -10% volume deload protocol to ${selectedIds.length} selected athletes.`);
    setTimeout(() => setBulkNotice(null), 3500);
    setSelectedIds([]);
  };

  const handleBatchBroadcast = () => {
    setBulkNotice(`Dispatched targeted recovery broadcast message to ${selectedIds.length} selected athletes.`);
    setTimeout(() => setBulkNotice(null), 3500);
    setSelectedIds([]);
  };

  if (selectedAthlete) {
    const currentAth = state.athletes.find(a => a.id === selectedAthlete.id) || selectedAthlete;
    return <AthleteProfileView athlete={currentAth} onBack={() => setSelectedAthlete(null)} />;
  }

  return (
    <div className="space-y-6">
      {/* 1. Macro Roster Pulse Bar (High-Level Overview at Scale) */}
      <div className="bg-card rounded-xl p-4 sm:p-5 border border-border shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-brand" aria-hidden="true" />
              <h3 className="text-sm sm:text-base font-bold text-foreground tracking-tight">
                {tx("Roster Status Distribution", "Distribución del Estado del Plantel")}
              </h3>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {isEs
                ? `Preparación y estado de entrenamiento en vivo para tus ${totalCount} atletas asignados`
                : `Live readiness and training status across all ${totalCount} assigned athletes`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono">
            <span className="flex items-center gap-1.5 text-success">
              <span className="w-2 h-2 rounded-full bg-success"></span>
              {tx("Optimal", "Óptimo")}: {optimalCount} ({optimalPct}%)
            </span>
            <span className="flex items-center gap-1.5 text-destructive font-semibold">
              <span className="w-2 h-2 rounded-full bg-destructive"></span>
              {tx("Needs Attention", "Requiere Atención")}: {urgentCount} ({urgentPct}%)
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setSummaryOpen(true)}
              className="h-9 sm:h-8 px-3 sm:px-2.5 rounded-lg text-xs font-sans font-semibold gap-1.5 w-full sm:w-auto justify-center sm:ml-1"
            >
              <CalendarCheck className="w-3.5 h-3.5 text-foreground" aria-hidden="true" />
              <span>{tx("Today's Summary", "Resumen de Hoy")}</span>
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-mono tabular-nums">
                {completedOrLoggedToday.length}
              </Badge>
            </Button>
          </div>
        </div>

        {/* Visual Ratio Bar */}
        <div className="w-full bg-secondary h-2 rounded-full overflow-hidden flex">
          <div
            className="bg-success h-full transition-[width] duration-200 ease-[var(--ease-out)]"
            style={{ width: `${optimalPct}%` }}
            title={`Optimal: ${optimalCount}`}
          ></div>
          <div
            className="bg-destructive h-full transition-[width] duration-200 ease-[var(--ease-out)]"
            style={{ width: `${urgentPct}%` }}
            title={`Needs Attention: ${urgentCount}`}
          ></div>
        </div>
      </div>

      {/* 1B. Monday - Sunday Daily Scheduled Sessions Strip (Zero clutter) */}
      <div className="bg-card rounded-xl p-3.5 sm:p-4 border border-border shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <span className="text-xs sm:text-sm font-bold text-foreground tracking-tight">
              {tx("Weekly Training Schedule", "Calendario Semanal")}
            </span>
            <Badge variant="outline" className="text-[11px] font-mono">
              {getWeekdayLabel(todayWeekday, locale, "full")}: {todayScheduledSessions.length}{" "}
              {tx("scheduled", "programados")}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            {weekdayFilter !== "all" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setWeekdayFilter("all");
                  setPage(1);
                }}
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              >
                {tx("Show all days", "Ver todos los días")}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSchedulePanelOpen((prev) => !prev)}
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground gap-1"
            >
              <span>
                {schedulePanelOpen
                  ? tx("Hide day list", "Ocultar lista")
                  : tx("View exercises", "Ver ejercicios")}
              </span>
              {schedulePanelOpen ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </Button>
          </div>
        </div>

        {/* 7-day pill bar showing headcount per day */}
        <div className="grid grid-cols-7 gap-1.5">
          {weeklyCounts.map(({ weekday, count }) => {
            const isSelected = selectedScheduleDay === weekday && schedulePanelOpen;
            const isFiltered = weekdayFilter === weekday;
            const isToday = weekday === todayWeekday;
            return (
              <button
                key={weekday}
                type="button"
                onClick={() => {
                  if (selectedScheduleDay === weekday && schedulePanelOpen) {
                    setSchedulePanelOpen(false);
                  } else {
                    setSelectedScheduleDay(weekday);
                    setSchedulePanelOpen(true);
                  }
                }}
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-xl border text-center transition-colors cursor-pointer min-h-[54px] ${
                  isSelected || isFiltered
                    ? "bg-primary text-primary-foreground border-primary shadow-xs"
                    : isToday
                    ? "bg-secondary/70 border-foreground/30 text-foreground hover:bg-secondary"
                    : "bg-secondary/30 border-border text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                }`}
              >
                <span className="text-[11px] font-semibold leading-none">
                  {getWeekdayLabel(weekday, locale, "short")}
                </span>
                <span className="text-sm font-bold font-mono tabular-nums mt-1 leading-none">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Expandable Selected Day List: Exact athletes & exercises for Monday/Tuesday/etc. */}
        {schedulePanelOpen && (
          <div className="pt-2 border-t border-border space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-muted-foreground">
                <strong className="text-foreground">
                  {getWeekdayLabel(selectedScheduleDay, locale, "full")}
                </strong>{" "}
                — {selectedDaySessions.length}{" "}
                {tx("athletes have workouts scheduled", "atletas tienen sesión este día")}
              </div>
              <Button
                type="button"
                variant={weekdayFilter === selectedScheduleDay ? "secondary" : "outline"}
                size="sm"
                onClick={() => {
                  setWeekdayFilter((prev) =>
                    prev === selectedScheduleDay ? "all" : selectedScheduleDay
                  );
                  setPage(1);
                }}
                className="h-7 px-2.5 text-xs rounded-lg"
              >
                {weekdayFilter === selectedScheduleDay
                  ? tx("Clear roster filter", "Quitar filtro")
                  : isEs
                    ? `Filtrar tabla (${getWeekdayLabel(selectedScheduleDay, "es", "short")})`
                    : `Filter table (${getWeekdayLabel(selectedScheduleDay, "en", "short")})`}
              </Button>
            </div>

            {selectedDaySessions.length === 0 ? (
              <p className="text-xs text-muted-foreground py-3 text-center">
                {tx("No athletes scheduled for exercises on this day.", "Sin atletas programados para este día.")}
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                {selectedDaySessions.map((item) => {
                  const isNudged = nudgedTodayIds.includes(item.athlete.id);
                  const isCompleted = item.logStatus === "completed";
                  const isPartial = item.logStatus === "logged_partial";
                  return (
                    <div
                      key={item.athlete.id}
                      className="p-2.5 rounded-xl border border-border bg-secondary/25 flex items-center justify-between gap-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedAthlete(item.athlete)}
                        className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                      >
                        <img
                          src={item.athlete.avatarUrl}
                          alt=""
                          className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-foreground truncate hover:underline">
                              {item.athlete.name}
                            </span>
                            {isCompleted ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] py-0 px-1.5 border-success/30 bg-success/10 text-success shrink-0"
                              >
                                {tx("Done", "Listo")}
                              </Badge>
                            ) : isPartial ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px] py-0 px-1.5 shrink-0"
                              >
                                {item.loggedSetsCount}/{item.plannedSetsCount}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {item.prescriptions.length > 0
                              ? item.prescriptions
                                  .map((rx) => `${rx.exerciseName} (${rx.sets}×${rx.repTarget})`)
                                  .join(" · ")
                              : item.programDay?.name || tx("Scheduled workout", "Entreno programado")}
                          </p>
                        </div>
                      </button>

                      {selectedScheduleDay === todayWeekday && !isCompleted && (
                        <Button
                          type="button"
                          variant={isNudged ? "ghost" : "outline"}
                          size="sm"
                          disabled={isNudged}
                          onClick={() => handleNudgeOne(item.athlete)}
                          className="h-8 px-2.5 text-[11px] font-semibold gap-1 shrink-0 rounded-lg"
                          title={tx("Send friendly nudge to log after training", "Enviar aviso amable para registrar")}
                        >
                          <Send className="w-3 h-3" aria-hidden="true" />
                          <span>{isNudged ? tx("Nudged", "Enviado") : tx("Nudge", "Avisar")}</span>
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Squad / Cohort Selection Strip */}
      <div className="flex flex-col space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Squad selector">
          <button
            type="button"
            role="tab"
            aria-selected={squadFilter === "all"}
            onClick={() => { setSquadFilter("all"); setPage(1); }}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold shrink-0 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none min-h-[36px] ${
              squadFilter === "all"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-secondary text-muted-foreground hover:text-foreground border border-border"
            }`}
          >
            {tx("All Squads", "Todos los Grupos")} ({totalCount})
          </button>
          {squads.map((sq) => {
            const count = state.athletes.filter(a => a.squad === sq).length;
            const isSelected = squadFilter === sq;
            return (
              <button
                key={sq}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => { setSquadFilter(sq); setPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold shrink-0 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none min-h-[36px] ${
                  isSelected
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "bg-secondary text-muted-foreground hover:text-foreground border border-border"
                }`}
              >
                {sq} ({count})
              </button>
            );
          })}
        </div>

        {/* Search & Status Triage Filters */}
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="text"
              name="athleteSearch"
              autoComplete="off"
              aria-label={tx("Search athletes by name, email, or goal", "Buscar atletas por nombre, correo u objetivo")}
              placeholder={tx("Search athletes by name, email, or goal…", "Buscar atletas por nombre, correo u objetivo…")}
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="pl-9 h-11 text-xs"
            />
          </div>

          <div className="flex items-center gap-1.5 bg-secondary p-1 rounded-lg border border-border overflow-x-auto" role="group" aria-label="Status filter">
            {[
              { id: "all", label: `${tx("All", "Todos")} (${totalCount})` },
              { id: "active", label: `${tx("Active", "Activos")} (${optimalCount})` },
              { id: "needs_attention", label: `${tx("Needs Review", "Por Revisar")} (${urgentCount})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={statusFilter === f.id}
                onClick={() => { setStatusFilter(f.id); setPage(1); }}
                className={`px-3 py-1.5 rounded-md text-xs font-mono font-medium transition-colors shrink-0 cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none min-h-[36px] ${
                  statusFilter === f.id
                    ? "bg-card text-foreground shadow-xs font-semibold"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 3. View Density & Sorting Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2 text-xs">
          <Sliders className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="text-muted-foreground font-mono">{tx("Sort:", "Ordenar:")}</span>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            aria-label={tx("Sort athletes list", "Ordenar lista de atletas")}
            className="text-xs bg-secondary border border-border rounded-lg px-2.5 py-1.5 text-foreground font-semibold h-9 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none cursor-pointer"
          >
            <option value="priority">{tx("Attention Priority (Urgent First)", "Prioridad de Atención (Urgente Primero)")}</option>
            <option value="cns">{tx("Readiness (Lowest First)", "Preparación (Menor Primero)")}</option>
            <option value="adherence">{tx("Program Adherence (Lowest First)", "Adherencia al Programa (Menor Primero)")}</option>
            <option value="name">{tx("Athlete Name (A–Z)", "Nombre del Atleta (A–Z)")}</option>
          </select>
        </div>

        {/* Density Toggle (Compact Table vs Cards) */}
        <div className="flex items-center gap-1 bg-secondary p-1 rounded-lg border border-border self-start sm:self-auto" role="tablist" aria-label={tx("View density toggle", "Cambiar densidad de vista")}>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "compact"}
            onClick={() => setViewMode("compact")}
            className={`px-2.5 py-1 rounded text-xs font-mono font-medium flex items-center gap-1.5 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none min-h-[32px] ${
              viewMode === "compact"
                ? "bg-card text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutList className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tx("Compact Table", "Tabla Compacta")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "cards"}
            onClick={() => setViewMode("cards")}
            className={`px-2.5 py-1 rounded text-xs font-mono font-medium flex items-center gap-1.5 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none min-h-[32px] ${
              viewMode === "cards"
                ? "bg-card text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tx("Cards", "Tarjetas")}</span>
          </button>
        </div>
      </div>

      {/* 4. Roster Athletes Display */}
      {viewMode === "compact" ? (
        /* High-Density Compact Table View */
        <div className="bg-card rounded-xl border border-border overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-secondary/60 text-muted-foreground font-mono uppercase text-[10px] tracking-wider border-b border-border">
                  <th className="py-2.5 px-3 w-8 text-center">
                    <button
                      type="button"
                      aria-label={tx("Select all athletes on this page", "Seleccionar todos los atletas de esta página")}
                      onClick={handleSelectAllOnPage}
                      className="cursor-pointer text-muted-foreground hover:text-foreground flex items-center justify-center"
                    >
                      {paginatedAthletes.every(a => selectedIds.includes(a.id)) ? (
                        <CheckSquare className="w-4 h-4 text-brand" aria-hidden="true" />
                      ) : (
                        <Square className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </th>
                  <th className="py-2.5 px-3">{tx("Athlete", "Atleta")}</th>
                  <th className="py-2.5 px-3">{tx("Squad", "Grupo")}</th>
                  <th className="py-2.5 px-3">{tx("Readiness", "Preparación")}</th>
                  <th className="py-2.5 px-3">{tx("Sleep", "Sueño")}</th>
                  <th className="py-2.5 px-3">{tx("Adherence", "Adherencia")}</th>
                  <th className="py-2.5 px-3">{tx("Status", "Estado")}</th>
                  <th className="py-2.5 px-3 text-right">{tx("Action", "Acción")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-foreground">
                {paginatedAthletes.map((athlete) => {
                  const isSelected = selectedIds.includes(athlete.id);
                  const isAttention = athlete.status === "needs_attention";

                  return (
                    <tr
                      key={athlete.id}
                      onClick={() => setSelectedAthlete(athlete)}
                      className={`hover:bg-secondary/40 transition-colors cursor-pointer ${
                        isSelected ? "bg-brand/10" : ""
                      }`}
                    >
                      <td className="py-2 px-3 text-center" onClick={(e) => handleToggleSelect(athlete.id, e)}>
                        <button
                          type="button"
                          aria-label={`Select ${athlete.name}`}
                          className="cursor-pointer text-muted-foreground hover:text-foreground"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-brand" aria-hidden="true" />
                          ) : (
                            <Square className="w-4 h-4" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <img
                            src={athlete.avatarUrl}
                            alt=""
                            width={28}
                            height={28}
                            loading="lazy"
                            className="w-7 h-7 rounded-full object-cover border border-border"
                          />
                          <div>
                            <span className="font-semibold text-foreground block">{athlete.name}</span>
                            <span className="text-[10px] text-muted-foreground block truncate max-w-[130px]">{athlete.email}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-3 font-mono text-muted-foreground text-[11px]">
                        {athlete.squad || "General Cohort"}
                      </td>
                      <td className="py-2 px-3">
                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold ${
                          athlete.readinessScore <= 5
                            ? "bg-destructive/15 text-destructive border border-destructive/20"
                            : athlete.readinessScore <= 7
                            ? "bg-warning/15 text-warning border border-warning/20"
                            : "bg-success/15 text-success border border-success/20"
                        }`}>
                          <Zap className="w-3 h-3" aria-hidden="true" /> {athlete.readinessScore}&nbsp;/&nbsp;10
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-muted-foreground">
                        {athlete.sleepHours || 7.5}h
                      </td>
                      <td className="py-2 px-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs tabular-nums font-semibold w-8">
                            {athlete.adherencePercentage}%
                          </span>
                          <div className="w-16 bg-secondary h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full ${athlete.adherencePercentage >= 85 ? "bg-success" : "bg-warning"}`}
                              style={{ width: `${athlete.adherencePercentage}%` }}
                            ></div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        {isAttention ? (
                          <Badge variant="destructive" className="text-[10px] py-0 px-1.5 font-mono">
                            {athlete.injuryStatus?.injuryLocation || tx("Attention", "Atención")}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] py-0 px-1.5 font-mono border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                            {tx("Optimal", "Óptimo")}
                          </Badge>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <span className="text-xs text-brand hover:underline font-semibold flex items-center justify-end gap-0.5">
                          {tx("Inspect", "Ver")} <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Comfortable Cards View */
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {paginatedAthletes.map((athlete) => {
            const isAttention = athlete.status === "needs_attention";

            return (
              <div
                key={athlete.id}
                onClick={() => setSelectedAthlete(athlete)}
                className="p-4 rounded-xl border border-border bg-card hover:border-brand/50 transition-colors cursor-pointer shadow-xs flex flex-col justify-between space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={athlete.avatarUrl}
                      alt=""
                      width={44}
                      height={44}
                      loading="lazy"
                      className="w-11 h-11 rounded-full object-cover border border-border"
                    />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h4 className="font-semibold text-foreground text-sm">{athlete.name}</h4>
                        <Badge variant={isAttention ? "destructive" : "outline"} className={isAttention ? "text-[10px] py-0" : "text-[10px] py-0 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"}>
                          {isAttention ? tx("Review", "Revisar") : tx("Optimal", "Óptimo")}
                        </Badge>
                      </div>
                      <span className="text-xs text-muted-foreground block">{athlete.squad || tx("General Cohort", "Grupo General")}</span>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-brand tabular-nums">
                    {athlete.readinessScore}&nbsp;/&nbsp;10
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-foreground border-t border-border pt-2 font-mono tabular-nums">
                  <span>{tx("Adherence:", "Adherencia:")} <strong className="text-foreground">{athlete.adherencePercentage}%</strong></span>
                  <span>{tx("Streak:", "Racha:")} <strong className="text-warning">{athlete.currentStreakDays}d</strong></span>
                  <span>PRs: <strong className="text-brand">{athlete.recentPrCount}</strong></span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {filteredAthletes.length === 0 && (
        <div className="bg-card rounded-xl border border-border p-8 text-center space-y-3">
          <AlertCircle className="w-8 h-8 text-muted-foreground mx-auto" aria-hidden="true" />
          <h4 className="text-sm font-semibold text-foreground">{tx("No athletes match your filters", "Ningún atleta coincide con tus filtros")}</h4>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto">
            {tx("Try adjusting your search terms, squad selection, or triage status filters.", "Prueba ajustando la búsqueda, grupo o filtros de estado.")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => { setSearch(""); setStatusFilter("all"); setSquadFilter("all"); setWeekdayFilter("all"); setPage(1); }}
            className="text-xs min-h-[36px]"
          >
            {tx("Reset All Filters", "Restablecer Filtros")}
          </Button>
        </div>
      )}

      {/* 5. Pagination Bar */}
      {filteredAthletes.length > 0 && (
        <div className="bg-card rounded-xl p-3 sm:p-4 border border-border flex flex-col sm:flex-row items-center justify-between gap-3 text-xs shadow-xs">
          <div className="text-muted-foreground font-mono tabular-nums">
            {tx("Showing", "Mostrando")} <strong className="text-foreground">{(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filteredAthletes.length)}</strong> {tx("of", "de")} <strong className="text-foreground">{filteredAthletes.length}</strong> {tx("athletes", "atletas")}
            {filteredAthletes.length < totalCount && (
              <span className="text-muted-foreground/80 ml-1">({totalCount}&nbsp;{tx("total", "en total")})</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1">
              <span className="text-muted-foreground font-mono mr-1">{tx("Per page:", "Por pág.:")}</span>
              {[8, 16, 24].map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => { setPageSize(size); setPage(1); }}
                  className={`px-2 py-1 rounded text-xs font-mono font-semibold transition-colors min-h-[32px] cursor-pointer ${
                    pageSize === size
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "bg-secondary text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 border-l border-border pl-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Previous page"
                disabled={currentPage <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="h-8 w-8 p-0 min-h-[36px] min-w-[36px]"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </Button>
              <span className="px-2 font-mono text-xs text-foreground font-bold tabular-nums">
                {currentPage}&nbsp;/&nbsp;{totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Next page"
                disabled={currentPage >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className="h-8 w-8 p-0 min-h-[36px] min-w-[36px]"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Bulk Action Notification Toast */}
      {bulkNotice && (
        <div role="status" aria-live="polite" className="p-3 rounded-xl bg-brand/15 border border-brand/20 text-brand text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-brand" aria-hidden="true" />
          <span>{bulkNotice}</span>
        </div>
      )}

      {/* 7. Floating Bulk Action Toolbar (When 1+ Athletes Selected) */}
      {selectedIds.length > 0 && (
        <div className="sticky bottom-4 z-40 bg-card border border-brand/40 shadow-lg rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row items-center justify-between gap-3 animate-in fade-in slide-in-from-bottom-2 duration-150 ease-[var(--ease-out)]">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-brand text-brand-foreground font-mono text-xs font-bold flex items-center justify-center tabular-nums">
              {selectedIds.length}
            </span>
            <span className="text-xs font-semibold text-foreground">
              {selectedIds.length === 1 ? "1 athlete selected" : `${selectedIds.length} athletes selected`}
            </span>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleBatchDeload}
              className="text-xs gap-1.5 min-h-[38px] flex-1 sm:flex-initial"
            >
              <Zap className="w-3.5 h-3.5 text-warning" aria-hidden="true" />
              <span>Batch Deload (-10%)</span>
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleBatchBroadcast}
              className="text-xs gap-1.5 min-h-[38px] flex-1 sm:flex-initial"
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Broadcast Message</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSelectedIds([])}
              className="text-xs text-muted-foreground hover:text-foreground min-h-[38px]"
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* 8. Once-Per-Day Coach Summary Popup (Reopenable via "Today's Summary" button) */}
      <Dialog
        open={summaryOpen}
        onOpenChange={(open) => {
          setSummaryOpen(open);
          if (!open) markCoachSummarySeenToday();
        }}
      >
        <DialogContent className="w-[calc(100%-1.5rem)] max-w-xl max-h-[88dvh] overflow-y-auto bg-card border-border ring-1 ring-foreground/15 text-foreground rounded-2xl p-4 sm:p-6 shadow-2xl">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
              <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
                <CalendarCheck className="w-5 h-5 text-brand shrink-0" aria-hidden="true" />
                <span>
                  {tx("Today's Training Summary", "Resumen de Entrenos de Hoy")} —{" "}
                  {getWeekdayLabel(todayWeekday, locale, "full")}
                </span>
              </DialogTitle>
              <Badge variant="outline" className="text-[11px] font-mono tabular-nums">
                {completedOrLoggedToday.length} {tx("active/done", "activos/listos")} · {todayScheduledSessions.length}{" "}
                {tx("scheduled", "programados")}
              </Badge>
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              {tx(
                "Clients who completed or logged sets today, plus everyone scheduled for today's workouts.",
                "Atletas que completaron o registraron series hoy y quienes tienen sesión programada hoy."
              )}
            </DialogDescription>
          </DialogHeader>

          <Tabs
            value={summaryTab}
            onValueChange={(v) => setSummaryTab(v as "completed" | "scheduled")}
            className="mt-1"
          >
            <TabsList className="grid grid-cols-2 w-full h-10">
              <TabsTrigger value="completed" className="text-xs sm:text-sm font-semibold">
                {tx("Logged Today", "Registrados Hoy")} ({completedOrLoggedToday.length})
              </TabsTrigger>
              <TabsTrigger value="scheduled" className="text-xs sm:text-sm font-semibold">
                {getWeekdayLabel(todayWeekday, locale, "short")} ({todayScheduledSessions.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="completed" className="pt-3">
              {completedOrLoggedToday.length === 0 ? (
                <div className="p-6 text-center rounded-xl border border-dashed border-border text-xs text-muted-foreground space-y-1">
                  <p className="font-semibold text-foreground">
                    {tx("No workouts logged yet today.", "Aún no hay entrenos registrados hoy.")}
                  </p>
                  <p>
                    {isEs
                      ? `${todayScheduledSessions.length} atletas tienen sesión programada hoy.`
                      : `${todayScheduledSessions.length} athletes have sessions scheduled today.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {completedOrLoggedToday.map((entry) => {
                    const isDone = entry.logStatus === "completed";
                    return (
                      <div
                        key={entry.athlete.id}
                        className="p-3 rounded-xl border border-border bg-secondary/30 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={entry.athlete.avatarUrl}
                            alt=""
                            className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-sm font-semibold text-foreground truncate">
                                {entry.athlete.name}
                              </span>
                              <Badge
                                variant={isDone ? "outline" : "secondary"}
                                className={
                                  isDone
                                    ? "text-[10px] py-0 px-1.5 border-success/30 bg-success/10 text-success"
                                    : "text-[10px] py-0 px-1.5"
                                }
                              >
                                {isDone
                                  ? tx("Completed", "Completado")
                                  : isEs
                                    ? `${entry.loggedSetsCount}/${entry.plannedSetsCount} series`
                                    : `${entry.loggedSetsCount}/${entry.plannedSetsCount} sets`}
                              </Badge>
                            </div>
                            <p className="text-xs text-muted-foreground truncate mt-0.5">
                              {entry.programDay?.name || entry.program?.title || tx("Strength Session", "Sesión de Fuerza")}
                              {entry.lastExerciseName ? ` • ${entry.lastExerciseName}` : ""}
                            </p>
                          </div>
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            markCoachSummarySeenToday();
                            setSummaryOpen(false);
                            setSelectedAthlete(entry.athlete);
                          }}
                          className="h-8 px-3 text-xs font-semibold shrink-0 rounded-lg"
                        >
                          {tx("Inspect", "Ver")}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            <TabsContent value="scheduled" className="pt-3 space-y-2.5">
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {todayScheduledSessions.map((entry) => {
                  const isDone = entry.logStatus === "completed";
                  const isPartial = entry.logStatus === "logged_partial";
                  const isNudged = nudgedTodayIds.includes(entry.athlete.id);
                  return (
                    <div
                      key={entry.athlete.id}
                      className="p-3 rounded-xl border border-border bg-secondary/25 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={entry.athlete.avatarUrl}
                          alt=""
                          className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs sm:text-sm font-semibold text-foreground truncate">
                              {entry.athlete.name}
                            </span>
                            {isDone ? (
                              <Badge
                                variant="outline"
                                className="text-[10px] py-0 px-1.5 border-success/30 bg-success/10 text-success"
                              >
                                {tx("Done", "Listo")}
                              </Badge>
                            ) : isPartial ? (
                              <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                                {entry.loggedSetsCount}/{entry.plannedSetsCount}
                              </Badge>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground font-mono">
                                <Clock className="w-3 h-3" aria-hidden="true" />
                                {tx("Pending", "Pendiente")}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {entry.prescriptions.length > 0
                              ? entry.prescriptions.map((r) => r.exerciseName).join(" · ")
                              : entry.programDay?.name || tx("Scheduled workout", "Entreno del día")}
                          </p>
                        </div>
                      </div>

                      {!isDone && (
                        <Button
                          type="button"
                          variant={isNudged ? "ghost" : "outline"}
                          size="sm"
                          disabled={isNudged}
                          onClick={() => handleNudgeOne(entry.athlete)}
                          className="h-8 px-2.5 text-xs font-semibold gap-1 shrink-0 rounded-lg"
                        >
                          <Send className="w-3 h-3" aria-hidden="true" />
                          <span>{isNudged ? tx("Nudged", "Enviado") : tx("Nudge", "Avisar")}</span>
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>

              {pendingTodayIds.length > 0 && (
                <div className="flex items-center justify-between pt-2 border-t border-border">
                  <span className="text-xs text-muted-foreground">
                    {isEs
                      ? `${pendingTodayIds.length} atletas aún no han registrado hoy`
                      : `${pendingTodayIds.length} athlete${pendingTodayIds.length === 1 ? "" : "s"} haven't logged yet`}
                  </span>
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={handleNudgeAllPending}
                    className="h-9 px-3.5 text-xs font-semibold rounded-xl gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isEs
                        ? `Enviar Aviso (${pendingTodayIds.length})`
                        : `Nudge All Pending (${pendingTodayIds.length})`}
                    </span>
                  </Button>
                </div>
              )}
            </TabsContent>
          </Tabs>

          <DialogFooter className="mx-0 mb-0 rounded-none bg-transparent border-t border-border pt-3 px-0 pb-0 sm:justify-between">
            <span className="text-[11px] text-muted-foreground hidden sm:inline">
              {tx(
                "Shows once daily — reopen anytime from Today's Summary.",
                "Se muestra 1 vez al día — ábrelo cuando quieras en Resumen de Hoy."
              )}
            </span>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                markCoachSummarySeenToday();
                setSummaryOpen(false);
              }}
              className="h-9 px-4 text-xs font-semibold rounded-xl"
            >
              {tx("Got It", "Entendido")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
