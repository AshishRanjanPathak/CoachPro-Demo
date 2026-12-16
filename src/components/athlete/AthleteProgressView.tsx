"use client";

import React, { useState, useMemo } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext, resolveHistorySets } from "@/lib/store";
import {
  buildExerciseHistoryFromSets,
  buildPersonalRecordsFromSets,
} from "@/lib/workoutAnalytics";
import { useLanguage } from "@/lib/i18n";
import { ChevronDown, Dumbbell, TrendingUp, Trophy } from "lucide-react";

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
  const { state, currentUser } = useAuth();
  const { tx } = useLanguage();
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
      {/* 3 Stitch KPI Tiles */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="bg-card/80 border border-border rounded-2xl p-3 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Recent All-Time PRs", "Récords")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-foreground tabular-nums">
              {Math.max(athlete?.recentPrCount ?? 0, personalRecords.length)}
            </span>
          </div>
        </div>

        <div className="bg-card/80 border border-border rounded-2xl p-3 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Workout Adherence", "Constancia")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-emerald-700 dark:text-[#4ae176] tabular-nums">
              {athlete?.adherencePercentage ?? 0}%
            </span>
          </div>
        </div>

        <div className="bg-card/80 border border-border rounded-2xl p-3 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Current Streak", "Racha")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-warning tabular-nums">
              {athlete?.currentStreakDays ?? 0} {tx("Days", "Días")}
            </span>
          </div>
        </div>
      </div>

      {/* Interactive Smooth Emerald Area Progression Chart */}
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
              {activePoint ? activePoint.data.est1rm : latestEst1Rm} kg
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
                <path
                  d={pathD}
                  fill="none"
                  stroke="#4ae176"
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

      {/* Personal Records Trophy Table (Compact 12-Col Responsive Grid) */}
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
                    {pr.weight}×{pr.reps}
                  </div>
                  <div className="col-span-2 text-right text-xs font-bold text-emerald-700 dark:text-[#4ae176] font-mono tabular-nums">
                    {pr.est1Rm}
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
    </section>
  );
}
