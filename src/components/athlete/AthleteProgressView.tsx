"use client";

import React, { useState, useMemo } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete } from "@/lib/store";
import { useLanguage } from "@/lib/i18n";
import { ChevronDown, TrendingUp, Trophy } from "lucide-react";

interface HistoryPoint {
  date: string;
  weight: number;
  reps: number;
  est1rm: number;
}

const EXERCISE_HISTORIES: Record<string, { "1M": HistoryPoint[]; "3M": HistoryPoint[] }> = {
  "Barbell Back Squat": {
    "1M": [
      { date: "Oct 05", weight: 130.0, reps: 5, est1rm: 151.6 },
      { date: "Oct 12", weight: 135.0, reps: 5, est1rm: 157.5 },
      { date: "Oct 19", weight: 137.5, reps: 5, est1rm: 160.4 },
      { date: "Oct 26", weight: 142.5, reps: 5, est1rm: 166.2 },
    ],
    "3M": [
      { date: "Sep 07", weight: 122.5, reps: 5, est1rm: 142.9 },
      { date: "Sep 14", weight: 125.0, reps: 5, est1rm: 145.8 },
      { date: "Sep 21", weight: 127.5, reps: 5, est1rm: 148.7 },
      { date: "Sep 28", weight: 130.0, reps: 5, est1rm: 151.6 },
      { date: "Oct 05", weight: 130.0, reps: 5, est1rm: 151.6 },
      { date: "Oct 12", weight: 135.0, reps: 5, est1rm: 157.5 },
      { date: "Oct 19", weight: 137.5, reps: 5, est1rm: 160.4 },
      { date: "Oct 26", weight: 142.5, reps: 5, est1rm: 166.2 },
    ],
  },
  "Barbell Bench Press": {
    "1M": [
      { date: "Oct 03", weight: 97.5, reps: 6, est1rm: 116.9 },
      { date: "Oct 10", weight: 100.0, reps: 6, est1rm: 119.9 },
      { date: "Oct 17", weight: 102.5, reps: 6, est1rm: 122.9 },
      { date: "Oct 24", weight: 105.0, reps: 6, est1rm: 125.9 },
    ],
    "3M": [
      { date: "Sep 05", weight: 90.0, reps: 6, est1rm: 107.9 },
      { date: "Sep 12", weight: 92.5, reps: 6, est1rm: 110.9 },
      { date: "Sep 19", weight: 95.0, reps: 6, est1rm: 113.9 },
      { date: "Sep 26", weight: 97.5, reps: 6, est1rm: 116.9 },
      { date: "Oct 03", weight: 97.5, reps: 6, est1rm: 116.9 },
      { date: "Oct 10", weight: 100.0, reps: 6, est1rm: 119.9 },
      { date: "Oct 17", weight: 102.5, reps: 6, est1rm: 122.9 },
      { date: "Oct 24", weight: 105.0, reps: 6, est1rm: 125.9 },
    ],
  },
  "Conventional Deadlift": {
    "1M": [
      { date: "Oct 01", weight: 170.0, reps: 3, est1rm: 186.9 },
      { date: "Oct 08", weight: 175.0, reps: 3, est1rm: 192.4 },
      { date: "Oct 15", weight: 180.0, reps: 3, est1rm: 197.9 },
      { date: "Oct 20", weight: 185.0, reps: 3, est1rm: 203.4 },
    ],
    "3M": [
      { date: "Sep 03", weight: 160.0, reps: 3, est1rm: 175.9 },
      { date: "Sep 10", weight: 162.5, reps: 3, est1rm: 178.6 },
      { date: "Sep 17", weight: 167.5, reps: 3, est1rm: 184.1 },
      { date: "Sep 24", weight: 170.0, reps: 3, est1rm: 186.9 },
      { date: "Oct 01", weight: 170.0, reps: 3, est1rm: 186.9 },
      { date: "Oct 08", weight: 175.0, reps: 3, est1rm: 192.4 },
      { date: "Oct 15", weight: 180.0, reps: 3, est1rm: 197.9 },
      { date: "Oct 20", weight: 185.0, reps: 3, est1rm: 203.4 },
    ],
  },
  "Overhead Press": {
    "1M": [
      { date: "Oct 02", weight: 60.0, reps: 5, est1rm: 70.0 },
      { date: "Oct 09", weight: 62.5, reps: 5, est1rm: 72.9 },
      { date: "Oct 14", weight: 65.0, reps: 5, est1rm: 75.8 },
      { date: "Oct 18", weight: 67.5, reps: 5, est1rm: 78.7 },
    ],
    "3M": [
      { date: "Sep 04", weight: 55.0, reps: 5, est1rm: 64.1 },
      { date: "Sep 11", weight: 57.5, reps: 5, est1rm: 67.0 },
      { date: "Sep 18", weight: 57.5, reps: 5, est1rm: 67.0 },
      { date: "Sep 25", weight: 60.0, reps: 5, est1rm: 70.0 },
      { date: "Oct 02", weight: 60.0, reps: 5, est1rm: 70.0 },
      { date: "Oct 09", weight: 62.5, reps: 5, est1rm: 72.9 },
      { date: "Oct 14", weight: 65.0, reps: 5, est1rm: 75.8 },
      { date: "Oct 18", weight: 67.5, reps: 5, est1rm: 78.7 },
    ],
  },
  "Weighted Pull-Up": {
    "1M": [
      { date: "Sep 28", weight: 10.0, reps: 5, est1rm: 11.6 },
      { date: "Oct 05", weight: 12.5, reps: 5, est1rm: 14.6 },
      { date: "Oct 11", weight: 15.0, reps: 5, est1rm: 17.5 },
      { date: "Oct 15", weight: 20.0, reps: 5, est1rm: 23.3 },
    ],
    "3M": [
      { date: "Sep 02", weight: 5.0, reps: 5, est1rm: 5.8 },
      { date: "Sep 09", weight: 7.5, reps: 5, est1rm: 8.7 },
      { date: "Sep 16", weight: 7.5, reps: 5, est1rm: 8.7 },
      { date: "Sep 23", weight: 10.0, reps: 5, est1rm: 11.6 },
      { date: "Sep 28", weight: 10.0, reps: 5, est1rm: 11.6 },
      { date: "Oct 05", weight: 12.5, reps: 5, est1rm: 14.6 },
      { date: "Oct 11", weight: 15.0, reps: 5, est1rm: 17.5 },
      { date: "Oct 15", weight: 20.0, reps: 5, est1rm: 23.3 },
    ],
  },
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
  const { state, currentUser } = useAuth();
  const { tx } = useLanguage();
  const athlete = resolveActiveAthlete(state, currentUser?.id);

  const personalRecords = useMemo(
    () => [
      { exercise: "Barbell Back Squat", shortName: "Back Squat", weight: 142.5, reps: 5, date: "Oct 26", est1Rm: 166.2 },
      { exercise: "Barbell Bench Press", shortName: "Bench Press", weight: 105.0, reps: 6, date: "Oct 24", est1Rm: 125.9 },
      { exercise: "Conventional Deadlift", shortName: "Deadlift", weight: 185.0, reps: 3, date: "Oct 20", est1Rm: 203.4 },
      { exercise: "Overhead Press", shortName: "OHP", weight: 67.5, reps: 5, date: "Oct 18", est1Rm: 78.7 },
      { exercise: "Weighted Pull-Up", shortName: "Pull-Up", weight: 20.0, reps: 5, date: "Oct 15", est1Rm: 23.3 },
    ],
    []
  );

  const [selectedExercise, setSelectedExercise] = useState<string>("Barbell Back Squat");
  const [timeRange, setTimeRange] = useState<"1M" | "3M">("1M");
  const [activePointIndex, setActivePointIndex] = useState<number | null>(null);

  const historyData = useMemo(() => {
    const exerciseHistory =
      EXERCISE_HISTORIES[selectedExercise] || EXERCISE_HISTORIES["Barbell Back Squat"];
    return exerciseHistory[timeRange] || exerciseHistory["1M"];
  }, [selectedExercise, timeRange]);

  const {
    overloadDelta,
    coordinates,
    pathD,
    areaPathD,
    latestEst1Rm,
  } = useMemo(() => {
    const estValues = historyData.map((d) => d.est1rm);
    const rawMin = Math.min(...estValues);
    const rawMax = Math.max(...estValues);
    const range = rawMax - rawMin || 10;
    const pad = Math.max(range * 0.25, 2.5);

    const min = Math.max(0, Math.floor((rawMin - pad) / 2.5) * 2.5);
    const max = Math.ceil((rawMax + pad) / 2.5) * 2.5;

    const width = 340;
    const topPad = 14;
    const plotHeight = 76;

    const coords = historyData.map((d, i) => {
      const x = historyData.length === 1 ? width / 2 : (i / (historyData.length - 1)) * width;
      const normalizedY = (d.est1rm - min) / (max - min || 1);
      const y = topPad + plotHeight - normalizedY * plotHeight;
      return { x, y, data: d };
    });

    const bezier = generateBezierPath(coords);
    const areaD = `${bezier} L340,104 L0,104 Z`;

    const first = historyData[0]?.est1rm || 0;
    const last = historyData[historyData.length - 1]?.est1rm || 0;
    const delta = Math.round((last - first) * 10) / 10;

    return {
      overloadDelta: delta,
      coordinates: coords,
      pathD: bezier,
      areaPathD: areaD,
      latestEst1Rm: last,
    };
  }, [historyData]);

  const activePoint = activePointIndex !== null ? coordinates[activePointIndex] : null;
  const lastCoord = coordinates[coordinates.length - 1];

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
              {athlete?.recentPrCount ?? 4}
            </span>
            <span className="text-[11px] font-bold text-[#4ae176] tabular-nums">+2</span>
          </div>
        </div>

        <div className="bg-card/80 border border-border rounded-2xl p-3 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Workout Adherence", "Constancia")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-[#4ae176] tabular-nums">
              {athlete?.adherencePercentage ?? 94}%
            </span>
          </div>
        </div>

        <div className="bg-card/80 border border-border rounded-2xl p-3 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-muted-foreground leading-tight">
            {tx("Current Streak", "Racha")}
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="text-xl font-extrabold text-warning tabular-nums">
              {athlete?.currentStreakDays ?? 5} {tx("Days", "Días")}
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
              value={selectedExercise}
              onChange={(e) => {
                setSelectedExercise(e.target.value);
                setActivePointIndex(null);
              }}
              className="w-full bg-secondary border border-border rounded-xl pl-3 pr-8 py-2 text-foreground font-semibold text-base sm:text-xs appearance-none truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {personalRecords.map((pr) => (
                <option key={pr.exercise} value={pr.exercise}>
                  {pr.exercise}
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
                : tx("Est. 1RM Progression", "Progreso 1RM Est.")}
            </span>
            <div className="text-2xl sm:text-3xl font-extrabold text-foreground tabular-nums">
              {activePoint ? activePoint.data.est1rm : latestEst1Rm} kg
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#00b954]/20 border border-[#4ae176]/40 text-[#4ae176] text-xs font-bold tabular-nums">
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
            +{overloadDelta} kg {tx("Overload", "Mejora")}
          </span>
        </div>

        {/* Smooth Emerald Area SVG Chart */}
        <div className="w-full h-36 pt-1">
          <svg className="w-full h-full overflow-visible" viewBox="0 0 340 110">
            <defs>
              <linearGradient id="emeraldAreaGrad" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#4ae176" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#4ae176" stopOpacity="0.0" />
              </linearGradient>
            </defs>

            <line stroke="var(--border)" strokeDasharray="3 3" strokeOpacity="0.5" x1="0" x2="340" y1="20" y2="20" />
            <line stroke="var(--border)" strokeDasharray="3 3" strokeOpacity="0.5" x1="0" x2="340" y1="55" y2="55" />
            <line stroke="var(--border)" strokeDasharray="3 3" strokeOpacity="0.5" x1="0" x2="340" y1="90" y2="90" />

            <path d={areaPathD} fill="url(#emeraldAreaGrad)" />
            <path
              d={pathD}
              fill="none"
              stroke="#4ae176"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="3"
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
                  {(isSelected || (activePointIndex === null && isLast)) && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="5"
                      fill="#4ae176"
                      stroke="var(--background)"
                      strokeWidth="2"
                    />
                  )}
                </g>
              );
            })}

            {lastCoord && activePointIndex === null && (
              <text
                x={Math.max(24, lastCoord.x - 4)}
                y={Math.max(11, lastCoord.y - 8)}
                textAnchor="end"
                fontSize="10"
                fontFamily="monospace"
                fill="#4ae176"
                fontWeight="bold"
              >
                {lastCoord.data.est1rm}kg
              </text>
            )}
          </svg>
        </div>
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

          {personalRecords.map((pr) => {
            const isSelected = selectedExercise === pr.exercise;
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
                <div className="col-span-2 text-right text-xs font-bold text-[#4ae176] font-mono tabular-nums">
                  {pr.est1Rm}
                </div>
                <div className="col-span-2 text-right text-[11px] text-muted-foreground font-mono">
                  {pr.date}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
