"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveHistorySets } from "@/lib/store";
import { AthleteProfile, Exercise, WorkoutSet } from "@/types";
import { buildExerciseHistoryFromSets } from "@/lib/workoutAnalytics";
import {
  CatalogExercise,
  mergeExerciseCatalog,
  searchExerciseCatalog,
} from "@/lib/exercises";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { TrendingUp, ChevronDown, Dumbbell, Search, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";

export interface TelemetryPoint {
  date: string;
  weight: number;
  reps: number;
  rpe: number;
  est1rm: number;
  tonnage: number;
  source: "baseline" | "live";
  isPr?: boolean;
  isTruePr?: boolean;
}

type MetricKey = "est1rm" | "weight" | "tonnage" | "reps";
type TimeRange = "1M" | "3M" | "6M" | "ALL";

function buildClientExerciseHistory(
  exercise: Exercise,
  liveSets: WorkoutSet[],
  range: TimeRange
): TelemetryPoint[] {
  let runningBest = 0;
  const realPoints: TelemetryPoint[] = buildExerciseHistoryFromSets(
    liveSets,
    exercise.id,
    exercise.trackingMethod,
    exercise.name
  ).map((pt) => {
    const score = pt.est1rm > 0 ? pt.est1rm : pt.reps;
    const isTruePr = score > runningBest;
    if (isTruePr) runningBest = score;
    return {
      date: pt.date,
      weight: pt.weight,
      reps: pt.reps,
      rpe: pt.rpe,
      est1rm: pt.est1rm,
      tonnage: pt.tonnage,
      source: "live",
      isPr: pt.isPr,
      isTruePr,
    };
  });

  if (range === "1M") return realPoints.slice(-4);
  if (range === "3M") return realPoints.slice(-8);
  if (range === "6M") return realPoints.slice(-14);
  return realPoints;
}

export function CoachProgressionCurve() {
  const { state } = useAuth();
  const { locale, tx } = useLanguage();
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    () => state.athletes[0]?.id || "usr-athlete-1"
  );
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>("ex-1");
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>("est1rm");
  const [selectedRange, setSelectedRange] = useState<TimeRange>("3M");
  const [exerciseSearch, setExerciseSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!searchOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [searchOpen]);

  const currentAthlete = useMemo(
    () => state.athletes.find((a) => a.id === selectedAthleteId) || state.athletes[0],
    [state.athletes, selectedAthleteId]
  );

  const squads = useMemo(() => {
    const map = new Map<string, AthleteProfile[]>();
    state.athletes.forEach((ath) => {
      const sq = ath.squad || "General Cohort";
      if (!map.has(sq)) map.set(sq, []);
      map.get(sq)!.push(ath);
    });
    return Array.from(map.entries());
  }, [state.athletes]);

  const athleteProgram = useMemo(
    () => state.programs.find((p) => p.id === currentAthlete?.assignedProgramId),
    [state.programs, currentAthlete?.assignedProgramId]
  );

  const historySets = resolveHistorySets(state);
  const athleteLiveSets = useMemo(() => {
    if (!currentAthlete) return [];
    return historySets.filter(
      (s) =>
        s.athleteId === currentAthlete.id ||
        (!s.athleteId && state.activeSession?.athleteId === currentAthlete.id)
    );
  }, [historySets, state.activeSession?.athleteId, currentAthlete]);

  const fullCatalog = useMemo(() => {
    const base = mergeExerciseCatalog(state.exercises);
    const seenIds = new Set(base.map((e) => e.id));
    const seenNames = new Set(base.map((e) => e.name.toLowerCase()));
    const customExtras: CatalogExercise[] = [];
    for (const s of athleteLiveSets) {
      const nameLower = s.exerciseName.trim().toLowerCase();
      if (!nameLower || seenIds.has(s.exerciseId) || seenNames.has(nameLower)) continue;
      const customId = s.exerciseId || `custom-${nameLower}`;
      seenIds.add(customId);
      seenNames.add(nameLower);
      customExtras.push({
        id: customId,
        name: s.exerciseName,
        category: s.isBodyweightOnly ? "bodyweight" : "barbell",
        primaryMuscle: "core",
        secondaryMuscles: [],
        equipment: "Custom",
        movementPattern: "Custom Logged Movement",
        instructions: "Custom exercise recorded in athlete training logs.",
        trackingMethod: s.isBodyweightOnly ? "bodyweight_reps" : "weight_reps",
      });
    }
    return [...base, ...customExtras];
  }, [state.exercises, athleteLiveSets]);

  // Exercises this client has done (live logged + prescribed program + foundational compounds)
  const clientTrainedExercises = useMemo(() => {
    const seen = new Set<string>();
    const list: CatalogExercise[] = [];

    const addIfFound = (id?: string, name?: string) => {
      const match = fullCatalog.find(
        (ex) => (id && ex.id === id) || (name && ex.name.toLowerCase() === name.toLowerCase())
      );
      if (match && !seen.has(match.id)) {
        seen.add(match.id);
        list.push(match);
      }
    };

    athleteLiveSets.forEach((s) => addIfFound(s.exerciseId, s.exerciseName));
    athleteProgram?.days.forEach((d) =>
      d.prescriptions.forEach((rx) => addIfFound(rx.exerciseId, rx.exerciseName))
    );
    state.exercises.slice(0, 8).forEach((ex) => addIfFound(ex.id, ex.name));

    return list;
  }, [fullCatalog, state.exercises, athleteLiveSets, athleteProgram]);

  const clientTrainedIds = useMemo(
    () => new Set(clientTrainedExercises.map((e) => e.id)),
    [clientTrainedExercises]
  );

  const searchMatches = useMemo(
    () => searchExerciseCatalog(fullCatalog, exerciseSearch, clientTrainedIds, 25),
    [fullCatalog, exerciseSearch, clientTrainedIds]
  );

  const selectedExercise = useMemo(
    () =>
      fullCatalog.find((e) => e.id === selectedExerciseId) ||
      clientTrainedExercises[0] ||
      fullCatalog[0],
    [fullCatalog, selectedExerciseId, clientTrainedExercises]
  );

  const selectDropdownOptions = useMemo(() => {
    const libraryCandidates = exerciseSearch.trim() ? searchMatches : fullCatalog.slice(0, 60);
    const hasSelectedInLists =
      clientTrainedExercises.some((e) => e.id === selectedExercise?.id) ||
      libraryCandidates.some((e) => e.id === selectedExercise?.id);
    const libraryOnly = libraryCandidates.filter((e) => !clientTrainedIds.has(e.id));
    if (selectedExercise && !hasSelectedInLists) {
      libraryOnly.unshift(selectedExercise);
    }
    return { libraryOnly };
  }, [
    exerciseSearch,
    searchMatches,
    fullCatalog,
    clientTrainedExercises,
    clientTrainedIds,
    selectedExercise,
  ]);

  const handleSelectSearchedExercise = (ex: CatalogExercise) => {
    setSelectedExerciseId(ex.id);
    setExerciseSearch("");
    setSearchOpen(false);
  };

  const historyPoints = useMemo(() => {
    if (!currentAthlete || !selectedExercise) return [];
    return buildClientExerciseHistory(
      selectedExercise,
      athleteLiveSets,
      selectedRange
    );
  }, [currentAthlete, selectedExercise, athleteLiveSets, selectedRange]);

  const isIsometric = selectedExercise?.trackingMethod === "isometric";
  const isCardio = selectedExercise?.trackingMethod === "distance_duration";
  const isBodyweightOnly =
    selectedExercise?.trackingMethod === "bodyweight_reps" || isIsometric;

  const activeMetricKey: MetricKey =
    (isBodyweightOnly || isCardio) && selectedMetric === "est1rm" ? (isCardio ? "weight" : "reps") : selectedMetric;

  const peakEst1rm = useMemo(
    () => (historyPoints.length > 0 ? Math.max(...historyPoints.map((p) => p.est1rm)) : 0),
    [historyPoints]
  );
  const peakWorkingWeight = useMemo(
    () => (historyPoints.length > 0 ? Math.max(...historyPoints.map((p) => p.weight)) : 0),
    [historyPoints]
  );
  const totalTonnage = useMemo(
    () => historyPoints.reduce((acc, p) => acc + p.tonnage, 0),
    [historyPoints]
  );

  const firstVal = historyPoints[0]?.est1rm || 0;
  const latestVal = historyPoints[historyPoints.length - 1]?.est1rm || 0;
  const deltaVal = Math.round((latestVal - firstVal) * 10) / 10;
  const deltaPct = firstVal > 0 ? Math.round((deltaVal / firstVal) * 1000) / 10 : 0;

  const yDomain = useMemo((): [number, number] => {
    if (historyPoints.length === 0) return [0, 100];
    const values = historyPoints.map((p) => p[activeMetricKey]);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = activeMetricKey === "reps" || isCardio ? 2 : Math.max((max - min) * 0.18, 4);
    return [Math.max(0, Math.floor(min - pad)), Math.ceil(max + pad)];
  }, [historyPoints, activeMetricKey, isCardio]);

  const unitSuffix = isCardio
    ? activeMetricKey === "tonnage" || activeMetricKey === "reps"
      ? "min"
      : "km"
    : isIsometric
      ? "s"
      : activeMetricKey === "reps"
        ? "reps"
        : activeMetricKey === "tonnage"
          ? "kg"
          : isBodyweightOnly
            ? "reps"
            : "kg";

  const handleSelectAthlete = (athId: string) => {
    setSelectedAthleteId(athId);
  };

  if (!currentAthlete || !selectedExercise) return null;

  return (
    <div className="space-y-5 max-w-6xl mx-auto w-full min-w-0">
      {/* Header & Client Switcher */}
      <Card className="border-border bg-card overflow-visible">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <TrendingUp className="w-5 h-5 text-foreground shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-foreground tracking-tight">
                  {tx("Strength & Progress", "Fuerza y Progreso")}
                </h1>
                <p className="text-xs text-muted-foreground break-words">
                  {currentAthlete.name} • {athleteProgram?.title || tx("Strength Block", "Bloque de Fuerza")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full md:w-auto min-w-0">
              <div className="relative w-full md:w-64 min-w-0">
                <select
                  value={currentAthlete.id}
                  onChange={(e) => handleSelectAthlete(e.target.value)}
                  aria-label={tx("Select athlete", "Seleccionar atleta")}
                  className="w-full max-w-full text-base sm:text-xs bg-secondary border border-border rounded-xl pl-3 pr-9 py-2 text-foreground font-semibold min-h-[44px] sm:h-10 appearance-none truncate cursor-pointer focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {squads.map(([squadName, squadAthletes]) => (
                    <optgroup key={squadName} label={`${squadName} (${squadAthletes.length})`}>
                      {squadAthletes.map((ath) => (
                        <option key={ath.id} value={ath.id}>
                          {ath.name} ({ath.squad || "Cohort"})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-muted-foreground absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              <div className="hidden lg:flex items-center gap-1 bg-secondary/70 p-1 rounded-xl border border-border">
                {state.athletes.slice(0, 4).map((ath) => (
                  <button
                    key={ath.id}
                    type="button"
                    onClick={() => handleSelectAthlete(ath.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono transition-colors cursor-pointer min-h-[30px] ${
                      currentAthlete.id === ath.id
                        ? "bg-primary text-primary-foreground font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {ath.name.split(" ")[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Client Exercise Selector (Every trained/prescribed exercise + full 708 RepDB search) */}
          <div className="pt-3 border-t border-border space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:flex-1 min-w-0">
                <div ref={searchBoxRef} className="relative w-full sm:flex-1 sm:max-w-sm min-w-0">
                  <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input
                    type="search"
                    enterKeyHint="search"
                    placeholder={tx("Find any exercise…", "Buscar cualquier ejercicio…")}
                    value={exerciseSearch}
                    onFocus={() => {
                      if (exerciseSearch.trim().length > 0) setSearchOpen(true);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setExerciseSearch(val);
                      setSearchOpen(val.trim().length > 0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && searchMatches.length > 0) {
                        e.preventDefault();
                        handleSelectSearchedExercise(searchMatches[0]);
                      } else if (e.key === "Escape") {
                        setSearchOpen(false);
                      }
                    }}
                    className="w-full pl-9 pr-9 h-11 sm:h-9 text-base sm:text-xs bg-secondary/50 border-border"
                    aria-label={tx("Search exercise", "Buscar ejercicio")}
                    aria-expanded={searchOpen && exerciseSearch.trim().length > 0}
                  />
                  {exerciseSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setExerciseSearch("");
                        setSearchOpen(false);
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1.5 cursor-pointer"
                      aria-label={tx("Clear search", "Limpiar búsqueda")}
                    >
                      <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                  )}

                  {searchOpen && exerciseSearch.trim().length > 0 && (
                    <div
                      role="listbox"
                      aria-label={tx("Matching exercises", "Ejercicios encontrados")}
                      className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-xl border border-border bg-card shadow-2xl max-h-64 overflow-y-auto divide-y divide-border/60"
                    >
                      {searchMatches.length === 0 ? (
                        <div className="px-3.5 py-3 text-xs text-muted-foreground text-center">
                          {tx(
                            `No exercises found for "${exerciseSearch.trim()}"`,
                            `No se encontraron ejercicios para "${exerciseSearch.trim()}"`
                          )}
                        </div>
                      ) : (
                        searchMatches.map((ex) => {
                          const isActive = ex.id === selectedExercise.id;
                          const isTrained = clientTrainedIds.has(ex.id);
                          return (
                            <button
                              key={ex.id}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              onClick={() => handleSelectSearchedExercise(ex)}
                              className={`w-full text-left px-3.5 py-2.5 min-h-[44px] flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isActive
                                  ? "bg-brand/15 text-foreground"
                                  : "hover:bg-secondary/70 text-foreground"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate">
                                  {locale === "es" && ex.nameEs ? ex.nameEs : ex.name}
                                </div>
                                <div className="text-[10px] text-muted-foreground capitalize truncate">
                                  {ex.primaryMuscle.replace("_", " ")} · {ex.equipment}
                                </div>
                              </div>
                              {isTrained && (
                                <Badge variant="outline" className="text-[10px] shrink-0 border-brand/30 text-brand">
                                  {tx("Active", "Activo")}
                                </Badge>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>

                <div className="relative w-full sm:w-56 md:w-64 shrink-0 min-w-0">
                  <select
                    aria-label={tx("Choose exercise", "Elegir ejercicio")}
                    value={selectedExercise.id}
                    onChange={(e) => {
                      setSelectedExerciseId(e.target.value);
                      setSearchOpen(false);
                    }}
                    className="w-full max-w-full text-base sm:text-xs bg-secondary border border-border rounded-xl sm:rounded-lg pl-3 pr-8 min-h-[44px] sm:h-9 text-foreground font-semibold appearance-none truncate cursor-pointer focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <optgroup label={tx("Client Program & Logged", "Programa y Registro")}>
                      {clientTrainedExercises.map((ex) => (
                        <option key={ex.id} value={ex.id}>
                          {locale === "es" && ex.nameEs ? ex.nameEs : ex.name}
                        </option>
                      ))}
                    </optgroup>
                    {selectDropdownOptions.libraryOnly.length > 0 && (
                      <optgroup label={tx("Full Catalog", "Catálogo Completo")}>
                        {selectDropdownOptions.libraryOnly.map((ex) => (
                          <option key={ex.id} value={ex.id}>
                            {locale === "es" && ex.nameEs ? ex.nameEs : ex.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  <ChevronDown className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-muted-foreground absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>

              {/* Time Range Tabs */}
              <div className="grid grid-cols-4 sm:flex items-center gap-1 bg-secondary p-1 rounded-lg border border-border w-full lg:w-auto shrink-0">
                {(["1M", "3M", "6M", "ALL"] as const).map((rng) => (
                  <button
                    key={rng}
                    type="button"
                    onClick={() => setSelectedRange(rng)}
                    className={`px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-mono cursor-pointer transition-colors min-h-[36px] sm:min-h-0 ${
                      selectedRange === rng
                        ? "bg-primary text-primary-foreground font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {rng}
                  </button>
                ))}
              </div>
            </div>

            {/* Client's Trained & Prescribed Exercise Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {clientTrainedExercises.map((ex) => {
                const isSelected = selectedExercise.id === ex.id;
                const hasLive = athleteLiveSets.some((s) => s.exerciseId === ex.id);
                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => setSelectedExerciseId(ex.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary font-semibold"
                        : "bg-secondary/60 text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    <span>{ex.name}</span>
                    {hasLive && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? "bg-primary-foreground" : "bg-success"
                        }`}
                        title="Logged in active session"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card className="p-4 border-border bg-card">
          <div className="text-[11px] font-mono uppercase text-muted-foreground">
            {isCardio
              ? tx("Peak Distance", "Distancia Máx.")
              : isIsometric
                ? tx("Peak Hold", "Retención Máx.")
                : isBodyweightOnly
                  ? tx("Peak Reps", "Reps Máx.")
                  : tx("Peak Est. 1RM", "1RM Est. Máx.")}
          </div>
          <div className="text-2xl font-bold tabular-nums text-foreground mt-1">
            {peakEst1rm}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              {isCardio ? "km" : isIsometric ? "s" : isBodyweightOnly ? "reps" : "kg"}
            </span>
          </div>
        </Card>

        <Card className="p-4 border-border bg-card">
          <div className="text-[11px] font-mono uppercase text-muted-foreground">
            {isCardio ? tx("Best Run", "Mejor Carrera") : isIsometric ? tx("Hold Time", "Tiempo") : tx("Best Load", "Mejor Carga")}
          </div>
          <div className="text-2xl font-bold tabular-nums text-foreground mt-1">
            {isCardio ? `${peakWorkingWeight}` : peakWorkingWeight > 0 ? `${peakWorkingWeight}` : "BW"}{" "}
            {peakWorkingWeight > 0 && (
              <span className="text-xs font-normal text-muted-foreground">{isCardio ? "km" : "kg"}</span>
            )}
          </div>
        </Card>

        <Card className="p-4 border-border bg-card">
          <div className="text-[11px] font-mono uppercase text-muted-foreground">{tx("Window Gain", "Progreso del Periodo")}</div>
          <div className="text-2xl font-bold tabular-nums text-success mt-1">
            {deltaVal >= 0 ? `+${deltaVal}` : deltaVal}{" "}
            <span className="text-xs font-normal text-muted-foreground">({deltaPct >= 0 ? `+${deltaPct}` : deltaPct}%)</span>
          </div>
        </Card>

        <Card className="p-4 border-border bg-card">
          <div className="text-[11px] font-mono uppercase text-muted-foreground">
            {isCardio ? tx("Total Time", "Tiempo Total") : tx("Period Volume", "Volumen Total")}
          </div>
          <div className="text-2xl font-bold tabular-nums text-foreground mt-1">
            {isCardio || isBodyweightOnly ? totalTonnage : `${(totalTonnage / 1000).toFixed(1)}k`}{" "}
            <span className="text-xs font-normal text-muted-foreground">
              {isCardio ? "min" : isIsometric ? "s" : isBodyweightOnly ? "reps" : "kg"}
            </span>
          </div>
        </Card>
      </div>

      {/* Main Progression Chart (Clean Recharts Canvas, Unobstructed) */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2 min-w-0">
            <Dumbbell className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <CardTitle className="text-sm sm:text-base font-bold break-words">
              {(locale === "es" && selectedExercise.nameEs ? selectedExercise.nameEs : selectedExercise.name)} — {currentAthlete.name}
            </CardTitle>
          </div>

          {/* Metric Selector */}
          <div className="flex flex-wrap items-center gap-1 bg-secondary p-1 rounded-lg border border-border w-full sm:w-auto">
            {(isCardio
              ? [
                  { id: "weight" as MetricKey, label: tx("Distance (km)", "Distancia (km)") },
                  { id: "reps" as MetricKey, label: tx("Duration (min)", "Duración (min)") },
                ]
              : isBodyweightOnly
                ? [
                    { id: "reps" as MetricKey, label: isIsometric ? tx("Hold (s)", "Retención (s)") : "Reps" },
                    { id: "tonnage" as MetricKey, label: isIsometric ? tx("Total Hold", "Retención Total") : tx("Total Reps", "Reps Totales") },
                  ]
                : [
                    { id: "est1rm" as MetricKey, label: tx("Est. 1RM", "1RM Est.") },
                    { id: "weight" as MetricKey, label: tx("Weight", "Peso") },
                    { id: "tonnage" as MetricKey, label: tx("Volume", "Volumen") },
                    { id: "reps" as MetricKey, label: "Reps" },
                  ]
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedMetric(m.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer transition-colors ${
                  activeMetricKey === m.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="pt-2">
          {historyPoints.length > 0 ? (
            <div className="h-72 sm:h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  key={`${currentAthlete.id}-${selectedExercise.id}-${activeMetricKey}-${selectedRange}`}
                  data={historyPoints}
                  margin={{ top: 14, right: 16, left: 0, bottom: 4 }}
                >
                  <defs>
                    <linearGradient id="coachTelemetryFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--foreground)" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="var(--foreground)" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    axisLine={{ stroke: "var(--border)" }}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={24}
                  />
                  <YAxis
                    domain={yDomain}
                    tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={48}
                    tickFormatter={(val) => `${val} ${unitSuffix}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--card)",
                      borderColor: "var(--border)",
                      borderRadius: "10px",
                      fontSize: "12px",
                      color: "var(--foreground)",
                    }}
                    formatter={(value: unknown) => [`${value} ${unitSuffix}`, activeMetricKey === "est1rm" ? "Est. 1RM" : activeMetricKey === "weight" ? "Weight" : activeMetricKey === "tonnage" ? "Volume" : "Reps"]}
                    labelStyle={{ color: "var(--muted-foreground)", fontWeight: 600, marginBottom: 4 }}
                  />
                  <Area
                    type="monotone"
                    dataKey={activeMetricKey}
                    stroke="var(--foreground)"
                    strokeWidth={2.5}
                    fill="url(#coachTelemetryFill)"
                    dot={{ r: 4, fill: "var(--card)", stroke: "var(--foreground)", strokeWidth: 2 }}
                    activeDot={{ r: 6, fill: "var(--foreground)", stroke: "var(--card)", strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-52 rounded-xl border border-dashed border-border bg-secondary/20 flex flex-col items-center justify-center text-center px-4">
              <Dumbbell className="w-6 h-6 text-muted-foreground mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-foreground">
                {tx("No logged sessions yet", "Sin sesiones registradas aún")}
              </p>
              <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                {tx(
                  `${currentAthlete.name} has not logged any sets for this exercise yet.`,
                  `${currentAthlete.name} todavía no ha registrado series para este ejercicio.`
                )}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Complete Exercise History Till Date */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm font-bold min-w-0 break-words">
            {tx("Session Log", "Registro de Sesiones")} —{" "}
            {locale === "es" && selectedExercise.nameEs ? selectedExercise.nameEs : selectedExercise.name}
          </CardTitle>
          <Badge variant="secondary" className="font-mono text-xs tabular-nums shrink-0">
            {historyPoints.length} {tx("sessions", "sesiones")}
          </Badge>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{tx("Date", "Fecha")}</TableHead>
                  <TableHead>{isCardio ? tx("Distance", "Distancia") : tx("Load", "Carga")}</TableHead>
                  <TableHead>{isCardio ? tx("Duration", "Duración") : isIsometric ? tx("Hold", "Retención") : "Reps"}</TableHead>
                  <TableHead>RPE</TableHead>
                  {!isBodyweightOnly && !isCardio && <TableHead>{tx("Est. 1RM", "1RM Est.")}</TableHead>}
                  <TableHead>
                    {isCardio
                      ? tx("Time", "Tiempo")
                      : isIsometric
                        ? tx("Total Hold", "Retención Total")
                        : isBodyweightOnly
                          ? tx("Total Reps", "Reps Totales")
                          : tx("Volume", "Volumen")}
                  </TableHead>
                  <TableHead className="text-right">{tx("Status", "Estado")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {historyPoints.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={!isBodyweightOnly && !isCardio ? 7 : 6} className="text-center py-6 text-xs text-muted-foreground">
                      {tx("No sessions recorded for this movement yet.", "Aún no hay sesiones registradas para este movimiento.")}
                    </TableCell>
                  </TableRow>
                ) : (
                  [...historyPoints].reverse().map((row, idx) => (
                  <TableRow key={`${row.date}-${idx}`}>
                    <TableCell className="font-mono text-xs font-medium">{row.date}</TableCell>
                    <TableCell className="font-bold tabular-nums">
                      {isCardio ? `${row.weight} km` : row.weight > 0 ? `${row.weight} kg` : tx("BW", "PC")}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {row.reps}{isIsometric ? "s" : isCardio ? " min" : ""}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground tabular-nums">
                      {row.rpe}
                    </TableCell>
                    {!isBodyweightOnly && !isCardio && (
                      <TableCell className="font-semibold tabular-nums">{row.est1rm} kg</TableCell>
                    )}
                    <TableCell className="tabular-nums text-muted-foreground">
                      {row.tonnage.toLocaleString()} {isCardio ? "min" : isIsometric ? "s" : isBodyweightOnly ? "reps" : "kg"}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.isTruePr ? (
                        <Badge variant="default" className="text-[10px]">PR</Badge>
                      ) : idx === 0 ? (
                        <Badge variant="outline" className="text-[10px]">
                          {tx("Latest", "Última")}
                        </Badge>
                      ) : (
                        <Badge variant="secondary" className="text-[10px]">
                          {tx("Verified", "Verificada")}
                        </Badge>
                      )}
                    </TableCell>
                  </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
