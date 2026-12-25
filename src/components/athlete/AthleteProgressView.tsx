"use client";

import React, { useState, useMemo } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext, resolveHistorySets } from "@/lib/store";
import {
  buildExerciseHistoryFromSets,
  buildPersonalRecordsFromSets,
} from "@/lib/workoutAnalytics";
import { useLanguage } from "@/lib/i18n";
import { useWeightUnit } from "@/lib/useWeightUnit";
import { convertWeight } from "@/lib/utils";
import type { WorkoutSet } from "@/types";
import { BarChart3, Check, ChevronDown, Dumbbell, Pencil, Trash2, TrendingUp, Trophy, X } from "lucide-react";
import {
  AnimatedContent,
  CountUp,
  SpotlightCard,
} from "@/components/reactbits/ReactBitsPrimitives";
import { getExerciseIndex } from "@/lib/exercises";
import { PROGRAM_SECTION_META, resolveSetSection } from "@/lib/programSections";
import {
  ALL_WEEKDAYS,
  getCurrentWeekDates,
  getWeekdayLabel,
  toCalendarDateIso,
} from "@/lib/coachSchedule";
import type { MuscleGroup } from "@/types";

const MUSCLE_LABELS: Record<MuscleGroup, { en: string; es: string; barClass: string }> = {
  chest: { en: "Chest", es: "Pecho", barClass: "bg-emerald-500" },
  back: { en: "Back", es: "Espalda", barClass: "bg-sky-400" },
  quadriceps: { en: "Quads", es: "Cuádriceps", barClass: "bg-[#4ae176]" },
  hamstrings: { en: "Hamstrings", es: "Isquios", barClass: "bg-amber-400" },
  glutes: { en: "Glutes", es: "Glúteos", barClass: "bg-teal-400" },
  shoulders: { en: "Shoulders", es: "Hombros", barClass: "bg-indigo-400" },
  arms: { en: "Arms", es: "Brazos", barClass: "bg-violet-400" },
  core: { en: "Core", es: "Core", barClass: "bg-orange-400" },
  full_body: { en: "Full Body", es: "Cuerpo Completo", barClass: "bg-primary/70" },
};

function generateBezierPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i === 0 ? 0 : i - 1];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2 < points.length ? i + 2 : i + 1];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function AthleteProgressView() {
  const { state, currentUser, updateWorkoutSet, removeWorkoutSets, addWorkoutSets } = useAuth();
  const { tx, locale } = useLanguage();
  const [weightUnit] = useWeightUnit(currentUser?.id);
  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  const [editWeight, setEditWeight] = useState<string>("");
  const [editReps, setEditReps] = useState<string>("");
  const [editRpe, setEditRpe] = useState<string>("");
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDeleteSetId, setConfirmDeleteSetId] = useState<string | null>(null);
  const [deletedSetUndo, setDeletedSetUndo] = useState<{
    set: WorkoutSet;
    timerId: number;
  } | null>(null);
  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { prescriptions } = resolveActiveSessionContext(state);

  const historySets = resolveHistorySets(state);
  const athleteSets = useMemo(() => {
    if (!athlete) return historySets;
    return historySets.filter((s) => !s.athleteId || s.athleteId === athlete.id);
  }, [historySets, athlete]);

  const personalRecords = useMemo(
    () => buildPersonalRecordsFromSets(athleteSets),
    [athleteSets]
  );

  const selectableExercises = useMemo(() => {
    const names = new Set<string>();
    for (const pr of personalRecords) names.add(pr.exercise);
    for (const rx of prescriptions) names.add(rx.exerciseName);
    if (names.size === 0) names.add("Barbell Back Squat");
    return Array.from(names);
  }, [personalRecords, prescriptions]);

  const [selectedExercise, setSelectedExercise] = useState<string>(
    () => selectableExercises[0] || "Barbell Back Squat"
  );
  const [timeRange, setTimeRange] = useState<"1M" | "3M">("1M");
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);
  const [selectedVolumeDay, setSelectedVolumeDay] = useState<string | null>(null);

  const exerciseMuscleMap = useMemo(() => {
    const map = new Map<string, MuscleGroup>();
    for (const item of getExerciseIndex()) {
      map.set(item.id.toLowerCase(), item.primaryMuscle);
      map.set(item.name.toLowerCase(), item.primaryMuscle);
    }
    return map;
  }, []);

  const { weeklyBars, maxDaySets, thisWeekTotalSets, thisWeekTonnageKg, activeVolumeDay } =
    useMemo(() => {
      const weekDates = getCurrentWeekDates(new Date(), locale);
      const isoToDay = new Map<string, (typeof ALL_WEEKDAYS)[number]>();
      for (const day of ALL_WEEKDAYS) {
        isoToDay.set(weekDates[day].isoDate, day);
      }

      const counts = new Map<
        (typeof ALL_WEEKDAYS)[number],
        { sets: number; tonnageKg: number }
      >();
      for (const day of ALL_WEEKDAYS) {
        counts.set(day, { sets: 0, tonnageKg: 0 });
      }

      for (const set of athleteSets) {
        if (!set.completedAt) continue;
        const iso = toCalendarDateIso(set.completedAt);
        const dayKey = isoToDay.get(iso);
        if (!dayKey) continue;
        const entry = counts.get(dayKey);
        if (!entry) continue;
        entry.sets += 1;
        entry.tonnageKg += Math.round((set.completedWeightKg || 0) * (set.completedReps || 0));
      }

      const todayIso = toCalendarDateIso(new Date());
      const bars = ALL_WEEKDAYS.map((day) => {
        const entry = counts.get(day)!;
        return {
          day,
          shortLabel: getWeekdayLabel(day, locale, "short"),
          isoDate: weekDates[day].isoDate,
          isToday: weekDates[day].isoDate === todayIso,
          sets: entry.sets,
          tonnageKg: entry.tonnageKg,
        };
      });

      const peak = Math.max(1, ...bars.map((b) => b.sets));
      const totalSets = bars.reduce((acc, b) => acc + b.sets, 0);
      const totalTonnage = bars.reduce((acc, b) => acc + b.tonnageKg, 0);
      const selected =
        (selectedVolumeDay ? bars.find((b) => b.day === selectedVolumeDay) : null) || null;

      return {
        weeklyBars: bars,
        maxDaySets: peak,
        thisWeekTotalSets: totalSets,
        thisWeekTonnageKg: totalTonnage,
        activeVolumeDay: selected,
      };
    }, [athleteSets, locale, selectedVolumeDay]);

  const muscleSplitStats = useMemo(() => {
    if (athleteSets.length === 0) return [];
    const tally = new Map<MuscleGroup, number>();
    for (const set of athleteSets) {
      const byId = exerciseMuscleMap.get(set.exerciseId.toLowerCase());
      const byName = exerciseMuscleMap.get(set.exerciseName.toLowerCase());
      const muscle: MuscleGroup = byId || byName || "full_body";
      tally.set(muscle, (tally.get(muscle) || 0) + 1);
    }
    const total = athleteSets.length;
    return Array.from(tally.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([muscle, count]) => ({
        muscle,
        count,
        pct: Math.round((count / total) * 100),
      }));
  }, [athleteSets, exerciseMuscleMap]);

  const activeExerciseName = selectableExercises.includes(selectedExercise)
    ? selectedExercise
    : selectableExercises[0];

  const historyData = useMemo(() => {
    const fullHistory = buildExerciseHistoryFromSets(athleteSets, activeExerciseName);
    return timeRange === "1M" ? fullHistory.slice(-6) : fullHistory.slice(-14);
  }, [athleteSets, activeExerciseName, timeRange]);

  const {
    overloadDelta,
    yTicks,
    plotBounds,
    coordinates,
    pathD,
    areaPathD,
    latestEst1Rm,
  } = useMemo(() => {
    if (historyData.length === 0) {
      return {
        overloadDelta: 0,
        yTicks: [100, 50, 0],
        plotBounds: { plotLeft: 40, plotRight: 328, topPad: 14, bottomY: 86 },
        coordinates: [],
        pathD: "",
        areaPathD: "",
        latestEst1Rm: 0,
      };
    }

    const estValues = historyData.map((d) => d.est1rm);
    const rawMin = Math.min(...estValues);
    const rawMax = Math.max(...estValues);
    const range = rawMax - rawMin || Math.max(10, Math.round(rawMax * 0.16));
    const pad = Math.max(range * 0.28, 2.5);

    const min = Math.max(0, Math.floor((rawMin - pad) / 2.5) * 2.5);
    const max = Math.ceil((rawMax + pad) / 2.5) * 2.5;

    const plotLeft = 40;
    const plotRight = 328;
    const plotWidth = plotRight - plotLeft;
    const topPad = 14;
    const plotHeight = 72;
    const bottomY = topPad + plotHeight;

    const coords = historyData.map((d, i) => {
      const x =
        historyData.length === 1
          ? plotLeft + plotWidth / 2
          : plotLeft + (i / (historyData.length - 1)) * plotWidth;
      const normalizedY = (d.est1rm - min) / (max - min || 1);
      const y = topPad + plotHeight - normalizedY * plotHeight;
      return { x, y, data: d };
    });

    let bezier = "";
    let areaD = "";
    if (coords.length === 1) {
      // Single baseline session: draw sleek horizontal reference band instead of a triangle peak
      const cy = coords[0].y;
      bezier = `M ${plotLeft} ${cy.toFixed(1)} L ${plotRight} ${cy.toFixed(1)}`;
      areaD = `M ${plotLeft} ${cy.toFixed(1)} L ${plotRight} ${cy.toFixed(1)} L ${plotRight} ${bottomY} L ${plotLeft} ${bottomY} Z`;
    } else {
      bezier = generateBezierPath(coords);
      const firstX = coords[0].x.toFixed(1);
      const lastX = coords[coords.length - 1].x.toFixed(1);
      areaD = `${bezier} L ${lastX} ${bottomY} L ${firstX} ${bottomY} Z`;
    }

    const first = historyData[0]?.est1rm || 0;
    const last = historyData[historyData.length - 1]?.est1rm || 0;
    const delta = Math.round((last - first) * 10) / 10;

    return {
      overloadDelta: delta,
      yTicks: [max, Math.round(((max + min) / 2) * 10) / 10, min],
      plotBounds: { plotLeft, plotRight, topPad, bottomY },
      coordinates: coords,
      pathD: bezier,
      areaPathD: areaD,
      latestEst1Rm: last,
    };
  }, [historyData]);

  const activePoint = activePointIndex !== null ? coordinates[activePointIndex] : null;
  const lastCoord = coordinates[coordinates.length - 1];
  const isWeightedAddition = /weighted/i.test(activeExerciseName);
  const isSingleSession = historyData.length === 1;

  return (
    <section className="space-y-3">
      {/* 3 Stitch KPI Tiles with React Bits Spotlight & CountUp */}
      <div className="grid grid-cols-3 gap-2.5">
        <SpotlightCard
          className="bg-card/80 border border-border rounded-2xl p-3"
          innerClassName="flex flex-col justify-between"
        >
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Recent All-Time PRs", "Récords")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-foreground tabular-nums">
              <CountUp to={Math.max(athlete?.recentPrCount ?? 0, personalRecords.length)} />
            </span>
          </div>
        </SpotlightCard>

        <SpotlightCard
          className="bg-card/80 border border-border rounded-2xl p-3"
          innerClassName="flex flex-col justify-between"
        >
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Workout Adherence", "Constancia")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-emerald-700 dark:text-[#4ae176] tabular-nums">
              <CountUp to={athlete?.adherencePercentage ?? 0} suffix="%" />
            </span>
          </div>
        </SpotlightCard>

        <SpotlightCard
          className="bg-card/80 border border-border rounded-2xl p-3"
          innerClassName="flex flex-col justify-between"
          spotlightColor="rgba(245, 158, 11, 0.14)"
        >
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Current Streak", "Racha")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-warning tabular-nums">
              <CountUp
                to={athlete?.currentStreakDays ?? 0}
                suffix={` ${tx("Days", "Días")}`}
              />
            </span>
          </div>
        </SpotlightCard>
      </div>

      {/* Interactive Smooth Emerald Area Progression Chart */}
      <AnimatedContent delayMs={40}>
        <div className="bg-card/80 border border-border rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="relative flex-1 min-w-0">
            <select
              aria-label={tx("Select Exercise", "Seleccionar Ejercicio")}
              value={activeExerciseName}
              onChange={(e) => {
                setSelectedExercise(e.target.value);
                setActivePointIndex(null);
              }}
              className="w-full bg-secondary border border-border rounded-xl pl-3 pr-8 py-2 text-foreground font-semibold text-base md:text-sm appearance-none truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {selectableExercises.map((exName) => (
                <option key={exName} value={exName}>
                  {exName}
                </option>
              ))}
            </select>
            <ChevronDown
              className="w-4 h-4 text-muted-foreground absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
          </div>

          <div className="flex bg-secondary rounded-xl p-1 border border-border shrink-0" role="tablist">
            {(["1M", "3M"] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={timeRange === r}
                onClick={() => {
                  setTimeRange(r);
                  setActivePointIndex(null);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  timeRange === r
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-semibold text-muted-foreground block">
              {activePoint
                ? `${activePoint.data.date} • ${activePoint.data.weight}kg × ${activePoint.data.reps}`
                : isWeightedAddition
                  ? tx("Est. Added-Load 1RM", "1RM Carga Extra Est.")
                  : tx("Est. 1RM Progression", "Progreso 1RM Est.")}
            </span>
            <div className="text-2xl sm:text-3xl font-extrabold text-foreground tabular-nums">
              <CountUp
                to={activePoint ? activePoint.data.est1rm : latestEst1Rm}
                decimals={1}
                durationMs={340}
                suffix=" kg"
              />
            </div>
          </div>

          {historyData.length > 0 && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold tabular-nums border ${
                isSingleSession
                  ? "bg-secondary/80 border-border text-foreground"
                  : overloadDelta >= 0
                    ? "bg-[#00b954]/15 dark:bg-[#00b954]/20 border-[#00b954]/40 dark:border-[#4ae176]/40 text-emerald-700 dark:text-[#4ae176]"
                    : "bg-amber-500/15 border-amber-500/35 text-amber-700 dark:text-amber-400"
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
              {isSingleSession
                ? tx("Session 1 Baseline", "Base • Sesión 1")
                : overloadDelta === 0
                  ? tx("0 kg vs Start", "0 kg vs Inicio")
                  : `${overloadDelta > 0 ? `+${overloadDelta}` : overloadDelta} kg ${tx("Overload", "Mejora")}`}
            </span>
          )}
        </div>

        {/* Smooth Emerald Area SVG Chart or Empty State */}
        {historyData.length > 0 ? (
          <div className="space-y-2">
            <div className="w-full h-36 pt-1">
              <svg className="w-full h-full overflow-visible" viewBox="0 0 340 112">
                <defs>
                  <linearGradient id="emeraldAreaGrad" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="#4ae176" stopOpacity={isSingleSession ? "0.22" : "0.35"} />
                    <stop offset="100%" stopColor="#4ae176" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

                {[plotBounds.topPad, (plotBounds.topPad + plotBounds.bottomY) / 2, plotBounds.bottomY].map(
                  (gridY, idx) => (
                    <g key={gridY}>
                      <text
                        x={plotBounds.plotLeft - 6}
                        y={gridY + 3}
                        textAnchor="end"
                        fontSize="9"
                        fontFamily="monospace"
                        fill="var(--muted-foreground)"
                        opacity="0.75"
                      >
                        {yTicks[idx]}kg
                      </text>
                      <line
                        stroke="var(--border)"
                        strokeDasharray="3 3"
                        strokeOpacity="0.55"
                        x1={plotBounds.plotLeft}
                        x2={plotBounds.plotRight}
                        y1={gridY}
                        y2={gridY}
                      />
                    </g>
                  )
                )}

                <path d={areaPathD} fill="url(#emeraldAreaGrad)" />
                {activePoint && (
                  <line
                    x1={activePoint.x}
                    x2={activePoint.x}
                    y1={plotBounds.topPad}
                    y2={plotBounds.bottomY}
                    stroke="#4ae176"
                    strokeDasharray="2 3"
                    strokeOpacity="0.45"
                  />
                )}
                <path
                  key={`${activeExerciseName}-${timeRange}`}
                  d={pathD}
                  fill="none"
                  stroke="#4ae176"
                  className={!isSingleSession ? "rb-line-draw" : undefined}
                  strokeDasharray={isSingleSession ? "5 4" : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={isSingleSession ? "2.25" : "3"}
                  opacity={isSingleSession ? 0.85 : 1}
                />

                {coordinates.map((pt, i) => {
                  const isSelected = activePointIndex === i;
                  const isLast = i === coordinates.length - 1;
                  return (
                    <g
                      key={`${pt.data.date}-${i}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setActivePointIndex(i)}
                      onClick={() => setActivePointIndex(i)}
                    >
                      <circle cx={pt.x} cy={pt.y} r="14" fill="transparent" />
                      {isSingleSession && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r="10"
                          fill="#4ae176"
                          opacity="0.18"
                        />
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isSelected || isLast ? "5" : "3.5"}
                        fill="#4ae176"
                        stroke="var(--background)"
                        strokeWidth="2"
                      />
                    </g>
                  );
                })}

                {lastCoord && (
                  <text
                    x={isSingleSession ? lastCoord.x : Math.max(plotBounds.plotLeft + 24, lastCoord.x - 4)}
                    y={Math.max(10, lastCoord.y - 10)}
                    textAnchor={isSingleSession ? "middle" : "end"}
                    fontSize="10"
                    fontFamily="monospace"
                    fill="#4ae176"
                    fontWeight="bold"
                  >
                    {(activePoint || lastCoord).data.est1rm} kg • {(activePoint || lastCoord).data.weight}×{(activePoint || lastCoord).data.reps}
                  </text>
                )}

                {/* X-axis session dates */}
                <text
                  x={plotBounds.plotLeft}
                  y={106}
                  textAnchor="start"
                  fontSize="9"
                  fontFamily="monospace"
                  fill="var(--muted-foreground)"
                >
                  {historyData[0].date}
                </text>
                {historyData.length >= 2 && (
                  <text
                    x={plotBounds.plotRight}
                    y={106}
                    textAnchor="end"
                    fontSize="9"
                    fontFamily="monospace"
                    fill="var(--muted-foreground)"
                  >
                    {historyData[historyData.length - 1].date}
                  </text>
                )}
              </svg>
            </div>

            {isSingleSession && (
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {tx(
                  `Day 1 baseline recorded (${historyData[0].weight}kg × ${historyData[0].reps}). Log this lift again on another day to chart progressive overload.`,
                  `Base inicial registrada (${historyData[0].weight}kg × ${historyData[0].reps}). Registra este ejercicio otro día para medir tu sobrecarga progresiva.`
                )}
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-border bg-secondary/20 px-4 py-7 text-center space-y-1.5">
            <Dumbbell className="w-5 h-5 text-muted-foreground mx-auto" aria-hidden="true" />
            <p className="text-xs font-semibold text-foreground">
              {tx("No logged sessions yet", "Aún no hay sesiones registradas")}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {tx(
                `Complete a workout with ${activeExerciseName} on your Path to chart your real 1RM progress.`,
                `Completa una sesión con ${activeExerciseName} en tu Ruta para graficar tu progreso real.`
              )}
            </p>
          </div>
        )}
        </div>
      </AnimatedContent>

      {/* Weekly Training Volume & Muscle Split Graph (Real Derived Telemetry) */}
      <AnimatedContent delayMs={80}>
        <div className="bg-card/80 border border-border rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <BarChart3 className="w-4 h-4 text-[#4ae176] shrink-0" aria-hidden="true" />
              <h2 className="text-sm sm:text-base font-extrabold text-foreground truncate">
                {tx("Weekly Volume", "Volumen Semanal")}
              </h2>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-secondary border border-border text-[11px] font-bold text-foreground tabular-nums shrink-0">
              {activeVolumeDay
                ? `${activeVolumeDay.shortLabel}: ${activeVolumeDay.sets} ${tx("sets", "series")}${
                    activeVolumeDay.tonnageKg > 0 ? ` • ${activeVolumeDay.tonnageKg.toLocaleString()} kg` : ""
                  }`
                : `${thisWeekTotalSets} ${tx("sets this week", "series esta sem.")}${
                    thisWeekTonnageKg > 0 ? ` • ${thisWeekTonnageKg.toLocaleString()} kg` : ""
                  }`}
            </span>
          </div>

          <div
            className="grid grid-cols-7 gap-1.5 items-end pt-3"
            role="group"
            aria-label={tx("Weekly sets per weekday", "Series semanales por día")}
          >
            {weeklyBars.map((bar) => {
              const ratio = bar.sets > 0 ? Math.max(0.18, bar.sets / maxDaySets) : 0.08;
              const isSelected = activeVolumeDay?.day === bar.day;
              return (
                <button
                  key={bar.day}
                  type="button"
                  onClick={() =>
                    setSelectedVolumeDay((prev) => (prev === bar.day ? null : bar.day))
                  }
                  className="flex flex-col items-center gap-1.5 group cursor-pointer focus-visible:outline-none"
                >
                  <span
                    className={`text-[10px] font-mono tabular-nums h-3.5 ${
                      bar.sets > 0
                        ? isSelected || bar.isToday
                          ? "text-[#4ae176] font-bold"
                          : "text-muted-foreground"
                        : "text-transparent"
                    }`}
                  >
                    {bar.sets > 0 ? bar.sets : "0"}
                  </span>
                  <div
                    className={`w-full max-w-[30px] h-14 rounded-lg bg-secondary/70 border flex items-end overflow-hidden p-0.5 transition-colors ${
                      isSelected
                        ? "border-[#4ae176] bg-secondary"
                        : bar.isToday
                          ? "border-warning/60"
                          : "border-border/60 group-hover:border-border"
                    }`}
                  >
                    <div
                      className={`w-full h-full rounded-[5px] rb-scale-bar-y ${
                        bar.sets > 0
                          ? isSelected || bar.isToday
                            ? "bg-[#4ae176]"
                            : "bg-emerald-500/75"
                          : "bg-muted-foreground/20"
                      }`}
                      style={{ transform: `scaleY(${ratio})` }}
                    />
                  </div>
                  <span
                    className={`text-[10px] font-bold ${
                      isSelected || bar.isToday ? "text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {bar.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-border/70 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
              <span>{tx("Muscle Focus Split", "Distribución Muscular")}</span>
              <span className="tabular-nums">
                {athleteSets.length} {tx("total logged sets", "series totales")}
              </span>
            </div>

            {muscleSplitStats.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                {tx(
                  "Log training sets on your Path to reveal your weekly muscle group distribution.",
                  "Registra series en tu Ruta para visualizar tu distribución muscular semanal."
                )}
              </p>
            ) : (
              <div className="space-y-2">
                {muscleSplitStats.map((item) => {
                  const meta = MUSCLE_LABELS[item.muscle] || MUSCLE_LABELS.full_body;
                  return (
                    <div key={item.muscle} className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-foreground">
                          {locale === "es" ? meta.es : meta.en}
                        </span>
                        <span className="font-mono text-muted-foreground tabular-nums">
                          {item.count} {tx("sets", "series")} ({item.pct}%)
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden">
                        <div
                          className={`h-full w-full rounded-full rb-scale-bar-x ${meta.barClass}`}
                          style={{ transform: `scaleX(${Math.max(0.06, item.pct / 100)})` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </AnimatedContent>

      {/* Personal Records Trophy Table (Compact 12-Col Responsive Grid) */}
      <AnimatedContent delayMs={110}>
        <div className="bg-card/80 border border-border rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-warning" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-extrabold text-foreground">
              {tx("Personal Records", "Récords Personales")}
            </h2>
          </div>
          <span className="text-[11px] font-semibold text-muted-foreground">
            {tx("All-Time", "Histórico")}
          </span>
        </div>

        <div className="divide-y divide-border/70">
          <div className="grid grid-cols-12 px-4 py-2 bg-secondary/40 text-muted-foreground text-[11px] font-semibold">
            <div className="col-span-5">{tx("Exercise", "Ejercicio")}</div>
            <div className="col-span-3 text-right">{tx("Best Set", "Marca")}</div>
            <div className="col-span-2 text-right">1RM</div>
            <div className="col-span-2 text-right">{tx("Date", "Fecha")}</div>
          </div>

          {personalRecords.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              {tx(
                "No personal records recorded yet — log your first training sets to track PRs automatically.",
                "Sin récords registrados aún — anota tus primeras series para seguir tus marcas."
              )}
            </div>
          ) : (
            personalRecords.map((pr) => {
              const isSelected = activeExerciseName === pr.exercise;
              return (
                <button
                  key={pr.exercise}
                  type="button"
                  onClick={() => {
                    setSelectedExercise(pr.exercise);
                    setActivePointIndex(null);
                  }}
                  className={`w-full grid grid-cols-12 px-4 py-3 items-center text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-[#00b954]/10 border-l-2 border-l-[#4ae176]"
                      : "hover:bg-secondary/50"
                  }`}
                >
                  <div className="col-span-5 text-xs sm:text-sm font-semibold text-foreground truncate pr-1">
                    {pr.shortName}
                  </div>
                  <div className="col-span-3 text-right text-xs sm:text-sm text-foreground font-mono tabular-nums">
                    {pr.weight > 0 ? `${convertWeight(pr.weight, weightUnit)}×${pr.reps}` : `${pr.reps}r`}
                  </div>
                  <div className="col-span-2 text-right text-xs font-bold text-emerald-700 dark:text-[#4ae176] font-mono tabular-nums">
                    {pr.weight > 0 ? convertWeight(pr.est1Rm, weightUnit) : "-"}
                  </div>
                  <div className="col-span-2 text-right text-[11px] text-muted-foreground font-mono">
                    {pr.date}
                  </div>
                </button>
              );
            })
          )}
        </div>
        </div>
      </AnimatedContent>

      {/* Recent Logged Sets — Edit / Delete History */}
      {athleteSets.length > 0 && (
        <AnimatedContent delayMs={130}>
          <div className="bg-card/80 border border-border rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Dumbbell className="w-4 h-4 text-brand" aria-hidden="true" />
                <h2 className="text-sm sm:text-base font-extrabold text-foreground">
                  {tx("Recent Logged Sets", "Series Recientes")}
                </h2>
              </div>
              <span className="text-[11px] font-mono text-muted-foreground uppercase">
                {weightUnit}
              </span>
            </div>
            <div className="divide-y divide-border/70">
              {editError && (
                <div
                  role="alert"
                  className="px-4 py-2 bg-destructive/10 text-destructive text-xs font-semibold"
                >
                  {editError}
                </div>
              )}
              {deletedSetUndo && (
                <div
                  role="status"
                  aria-live="polite"
                  className="px-4 py-2 bg-secondary/70 text-foreground text-xs flex items-center justify-between gap-2"
                >
                  <span>
                    {tx(
                      `Deleted ${deletedSetUndo.set.exerciseName} set.`,
                      `Serie de ${deletedSetUndo.set.exerciseName} borrada.`
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      window.clearTimeout(deletedSetUndo.timerId);
                      const s = deletedSetUndo.set;
                      addWorkoutSets([
                        {
                          athleteId: s.athleteId,
                          exerciseId: s.exerciseId,
                          exerciseName: s.exerciseName,
                          setNumber: s.setNumber,
                          prescribedWeightKg: s.prescribedWeightKg,
                          prescribedReps: s.prescribedReps,
                          prescribedMinutes: s.prescribedMinutes,
                          completedWeightKg: s.completedWeightKg,
                          completedReps: s.completedReps,
                          completedMinutes: s.completedMinutes,
                          completedDistanceKm: s.completedDistanceKm,
                          isBodyweightOnly: s.isBodyweightOnly,
                          section: s.section,
                          notes: s.notes,
                          rpe: s.rpe,
                          isPr: s.isPr,
                        },
                      ]);
                      setDeletedSetUndo(null);
                    }}
                    className="font-bold text-brand underline cursor-pointer shrink-0"
                  >
                    {tx("Undo", "Deshacer")}
                  </button>
                </div>
              )}
              {[...athleteSets].reverse().slice(0, 10).map((s) => {
                const isEditing = editingSetId === s.id;
                return (
                  <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-foreground truncate">{s.exerciseName}</span>
                        {(() => {
                          const sec = resolveSetSection(s);
                          if (sec !== "warmup" && sec !== "activation") return null;
                          const secMeta = PROGRAM_SECTION_META[sec];
                          return (
                            <span
                              className={`px-1.5 py-0 rounded border text-[9px] font-bold uppercase tracking-wider shrink-0 ${secMeta.badgeClass}`}
                            >
                              {locale === "es" ? secMeta.shortEs : secMeta.shortEn}
                            </span>
                          );
                        })()}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono">
                        {s.completedAt ? toCalendarDateIso(s.completedAt) : "-"} • S{s.setNumber}
                      </div>
                    </div>
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          value={editWeight}
                          onChange={(e) => setEditWeight(e.target.value)}
                          aria-label={tx("Edit weight in kg", "Editar peso en kg")}
                          className="w-16 h-8 px-2 rounded border border-border bg-background text-xs font-mono"
                        />
                        <input
                          type="number"
                          min="0"
                          value={editReps}
                          onChange={(e) => setEditReps(e.target.value)}
                          aria-label={tx("Edit reps", "Editar repeticiones")}
                          className="w-12 h-8 px-2 rounded border border-border bg-background text-xs font-mono"
                        />
                        <input
                          type="number"
                          step="0.5"
                          min="1"
                          max="10"
                          value={editRpe}
                          onChange={(e) => setEditRpe(e.target.value)}
                          aria-label="RPE"
                          className="w-12 h-8 px-2 rounded border border-border bg-background text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const rawW = editWeight.trim();
                            const rawR = editReps.trim();
                            const rawRpe = editRpe.trim();
                            const parsedW = rawW === "" ? NaN : Number(rawW);
                            const parsedR = rawR === "" ? NaN : Number(rawR);
                            const parsedRpe = rawRpe === "" ? NaN : Number(rawRpe);
                            if (!Number.isFinite(parsedW) || parsedW < 0 || parsedW > 1000) {
                              setEditError(
                                tx(
                                  "Enter a valid weight (0 or more).",
                                  "Introduce un peso válido (0 o mayor)."
                                )
                              );
                              return;
                            }
                            if (
                              !Number.isFinite(parsedR) ||
                              !Number.isInteger(parsedR) ||
                              parsedR < 1 ||
                              parsedR > 500
                            ) {
                              setEditError(
                                tx(
                                  "Enter at least 1 whole rep.",
                                  "Introduce al menos 1 repetición entera."
                                )
                              );
                              return;
                            }
                            if (!Number.isFinite(parsedRpe) || parsedRpe < 1 || parsedRpe > 10) {
                              setEditError(
                                tx(
                                  "RPE must be between 1 and 10.",
                                  "El RPE debe estar entre 1 y 10."
                                )
                              );
                              return;
                            }
                            setEditError(null);
                            void updateWorkoutSet(s.id, {
                              completedWeightKg: parsedW,
                              completedReps: parsedR,
                              rpe: parsedRpe,
                            });
                            setEditingSetId(null);
                          }}
                          aria-label={tx("Save set", "Guardar serie")}
                          className="p-1.5 rounded bg-brand text-brand-foreground cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditError(null);
                            setEditingSetId(null);
                          }}
                          aria-label={tx("Cancel edit", "Cancelar")}
                          className="p-1.5 rounded border border-border text-muted-foreground cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold font-mono tabular-nums text-foreground">
                          {s.completedWeightKg > 0
                            ? `${convertWeight(s.completedWeightKg, weightUnit)} ${weightUnit} × ${s.completedReps}`
                            : `${tx("BW", "PC")} × ${s.completedReps} reps`}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditError(null);
                            setConfirmDeleteSetId(null);
                            setEditingSetId(s.id);
                            setEditWeight(String(s.completedWeightKg));
                            setEditReps(String(s.completedReps));
                            setEditRpe(String(s.rpe || 8));
                          }}
                          aria-label={tx(`Edit ${s.exerciseName} set`, `Editar serie de ${s.exerciseName}`)}
                          className="p-1.5 rounded text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {confirmDeleteSetId === s.id ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (deletedSetUndo) window.clearTimeout(deletedSetUndo.timerId);
                                const timerId = window.setTimeout(() => {
                                  setDeletedSetUndo(null);
                                }, 5000);
                                setDeletedSetUndo({ set: s, timerId });
                                setConfirmDeleteSetId(null);
                                removeWorkoutSets([s.id]);
                              }}
                              className="px-1.5 py-0.5 rounded bg-destructive text-destructive-foreground text-[11px] font-bold cursor-pointer"
                            >
                              {tx("Confirm", "Borrar")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSetId(null)}
                              className="px-1 py-0.5 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              {tx("Cancel", "No")}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSetId(s.id)}
                            aria-label={tx(`Delete ${s.exerciseName} set`, `Borrar serie de ${s.exerciseName}`)}
                            className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </AnimatedContent>
      )}
    </section>
  );
}
