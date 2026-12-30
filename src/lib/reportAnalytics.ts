import {
  ALL_WEEKDAYS,
  getMadridTodayIsoDate,
  getWeekdayKeyForIsoDate,
  toCalendarDateIso,
} from "@/lib/coachSchedule";
import { resolveExerciseMeta } from "@/lib/exercises";
import { isXpEligibleSet } from "@/lib/programSections";
import { calculateEstimated1RM } from "@/lib/utils";
import {
  buildExerciseHistoryFromSets,
  buildPersonalRecordsFromSets,
} from "@/lib/workoutAnalytics";
import type {
  AthleteProfile,
  CheckIn,
  CoachNote,
  Exercise,
  MuscleGroup,
  WeekdayKey,
  WorkoutSet,
} from "@/types";

export type ReportWindowKey = "4W" | "8W" | "ALL";

export interface ReportWeeklyVolumePoint {
  weekStartIso: string;
  label: string;
  tonnageKg: number;
  sets: number;
  avgRpe: number | null;
}

export interface ReportLiftPoint {
  isoDate: string;
  label: string;
  weight: number;
  reps: number;
  est1rm: number;
  rpe: number;
}

export interface ReportMuscleSplitItem {
  muscle: MuscleGroup;
  label: string;
  sets: number;
  tonnageKg: number;
  pct: number;
}

export interface ReportWellnessPoint {
  isoDate: string;
  label: string;
  readiness: number;
  sleepHours: number;
  soreness: number;
  fatigue: CheckIn["fatigueLevel"];
  hasInjury: boolean;
  injuryLocation?: string;
  notes?: string;
}

export interface ReportHeatmapCell {
  isoDate: string;
  weekday: WeekdayKey;
  status: "completed" | "partial" | "missed" | "rest";
  setsCount: number;
}

export interface ReportSessionSummary {
  isoDate: string;
  label: string;
  topExercises: string;
  mainSets: number;
  tonnageKg: number;
  avgRpe: number | null;
}

export interface ReportSundayRpeSummary {
  sundayDate: string;
  submitted: boolean;
  rpeScore?: number;
  sessionType?: string;
  notes?: string;
}

export interface AthleteReportBundle {
  windowKey: ReportWindowKey;
  windowLabel: string;
  totalMainSets: number;
  totalTonnageKg: number;
  distinctSessionDays: number;
  avgSetRpe: number | null;
  avgReadiness: number | null;
  avgSleepHours: number | null;
  avgSoreness: number | null;
  latestFatigue: string;
  weeklyVolume: ReportWeeklyVolumePoint[];
  topLiftName: string | null;
  topLiftDeltaKg: number | null;
  topLiftDeltaPct: number | null;
  topLiftSeries: ReportLiftPoint[];
  muscleSplit: ReportMuscleSplitItem[];
  wellnessTrend: ReportWellnessPoint[];
  recentCheckIns: ReportWellnessPoint[];
  heatmap28: ReportHeatmapCell[];
  prs: Array<{
    exercise: string;
    weight: number;
    reps: number;
    est1Rm: number;
    date: string;
    rpe?: number;
  }>;
  recentSessions: ReportSessionSummary[];
  sharedNotes: Array<{
    date: string;
    author: string;
    content: string;
    isPrivate: boolean;
  }>;
}

const MUSCLE_DISPLAY_NAMES: Record<MuscleGroup, string> = {
  chest: "Chest",
  back: "Back",
  quadriceps: "Quadriceps",
  hamstrings: "Hamstrings",
  glutes: "Glutes",
  shoulders: "Shoulders",
  arms: "Arms",
  core: "Core",
  full_body: "Full Body",
};

function formatShortDate(isoDate: string): string {
  const parsed = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function getMondayIso(isoDate: string): string {
  const parsed = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate.slice(0, 10);
  const utcDay = parsed.getUTCDay();
  const diffToMon = utcDay === 0 ? -6 : 1 - utcDay;
  parsed.setUTCDate(parsed.getUTCDate() + diffToMon);
  return parsed.toISOString().slice(0, 10);
}

function avgOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10;
}

function getCutoffIso(windowKey: ReportWindowKey, todayIso: string): string | null {
  if (windowKey === "ALL") return null;
  const daysBack = windowKey === "4W" ? 27 : 55;
  const dt = new Date(`${todayIso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return null;
  dt.setUTCDate(dt.getUTCDate() - daysBack);
  return dt.toISOString().slice(0, 10);
}

/**
 * Pure aggregation engine for CoachPRO Athlete PDF & Modal reports.
 * Strictly zero fake data: empty athletes produce empty arrays & null averages.
 */
export function buildAthleteReportBundle(params: {
  athlete: AthleteProfile;
  sets: WorkoutSet[];
  checkIns: CheckIn[];
  notes: CoachNote[];
  exercises: Exercise[];
  windowKey?: ReportWindowKey;
  includePrivateNotes?: boolean;
  todayIso?: string;
}): AthleteReportBundle {
  const windowKey = params.windowKey ?? "8W";
  const todayIso = params.todayIso ?? getMadridTodayIsoDate();
  const cutoffIso = getCutoffIso(windowKey, todayIso);
  const windowLabel =
    windowKey === "4W" ? "Last 4 Weeks" : windowKey === "8W" ? "Last 8 Weeks" : "All Time";

  const scopedSets = params.sets.filter((s) => {
    if (!s.completedAt) return false;
    const iso = toCalendarDateIso(s.completedAt);
    if (!iso) return false;
    return !cutoffIso || iso >= cutoffIso;
  });

  // Main Set / XP-eligible sets drive volume, PRs, muscle split, and session counts
  const mainSets = scopedSets.filter(isXpEligibleSet);
  const totalMainSets = mainSets.length;
  const totalTonnageKg = Math.round(
    mainSets.reduce(
      (sum, s) => sum + (s.completedWeightKg || 0) * Math.max(0, s.completedReps || 0),
      0
    )
  );

  const setRpes = mainSets
    .map((s) => s.rpe)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
  const avgSetRpe = avgOrNull(setRpes);

  // Weekly tonnage & avg RPE buckets
  const weeklyMap = new Map<string, { tonnage: number; sets: number; rpes: number[] }>();
  for (const s of mainSets) {
    const iso = toCalendarDateIso(s.completedAt);
    if (!iso) continue;
    const mon = getMondayIso(iso);
    const entry = weeklyMap.get(mon) || { tonnage: 0, sets: 0, rpes: [] };
    entry.tonnage += (s.completedWeightKg || 0) * Math.max(0, s.completedReps || 0);
    entry.sets += 1;
    if (typeof s.rpe === "number" && s.rpe > 0) entry.rpes.push(s.rpe);
    weeklyMap.set(mon, entry);
  }
  const weeklyVolume: ReportWeeklyVolumePoint[] = Array.from(weeklyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-8)
    .map(([weekStartIso, v]) => ({
      weekStartIso,
      label: formatShortDate(weekStartIso),
      tonnageKg: Math.round(v.tonnage),
      sets: v.sets,
      avgRpe: avgOrNull(v.rpes),
    }));

  // Most-logged loaded lift for strength progression curve
  const liftCounts = new Map<string, { id: string; name: string; count: number; maxEst: number }>();
  for (const s of mainSets) {
    if (s.isBodyweightOnly || (s.completedWeightKg || 0) <= 0 || (s.completedReps || 0) <= 0) {
      continue;
    }
    const key = s.exerciseName.trim().toLowerCase();
    const est = calculateEstimated1RM(s.completedWeightKg, s.completedReps);
    const existing = liftCounts.get(key) || {
      id: s.exerciseId,
      name: s.exerciseName,
      count: 0,
      maxEst: 0,
    };
    existing.count += 1;
    if (est > existing.maxEst) existing.maxEst = est;
    liftCounts.set(key, existing);
  }
  const topLift = Array.from(liftCounts.values()).sort((a, b) =>
    b.count !== a.count ? b.count - a.count : b.maxEst - a.maxEst
  )[0];

  const topLiftSeries: ReportLiftPoint[] = topLift
    ? buildExerciseHistoryFromSets(mainSets, topLift.id, "weight_reps", topLift.name)
        .slice(-10)
        .map((pt) => ({
          isoDate: pt.isoDate,
          label: pt.date,
          weight: pt.weight,
          reps: pt.reps,
          est1rm: pt.est1rm,
          rpe: pt.rpe,
        }))
    : [];

  const firstEst = topLiftSeries[0]?.est1rm ?? 0;
  const lastEst = topLiftSeries[topLiftSeries.length - 1]?.est1rm ?? 0;
  const topLiftDeltaKg =
    topLiftSeries.length >= 2 ? Math.round((lastEst - firstEst) * 10) / 10 : null;
  const topLiftDeltaPct =
    topLiftSeries.length >= 2 && firstEst > 0
      ? Math.round(((lastEst - firstEst) / firstEst) * 1000) / 10
      : null;

  // Muscle group split (by Main Set count / tonnage weight)
  const muscleMap = new Map<MuscleGroup, { sets: number; tonnage: number }>();
  for (const s of mainSets) {
    const meta = resolveExerciseMeta(s.exerciseId, params.exercises, s.exerciseName);
    const muscle: MuscleGroup = meta?.primaryMuscle || "full_body";
    const entry = muscleMap.get(muscle) || { sets: 0, tonnage: 0 };
    entry.sets += 1;
    entry.tonnage += (s.completedWeightKg || 0) * Math.max(0, s.completedReps || 0);
    muscleMap.set(muscle, entry);
  }
  const totalMuscleSets = Math.max(1, totalMainSets);
  const muscleSplit: ReportMuscleSplitItem[] = Array.from(muscleMap.entries())
    .sort((a, b) => (b[1].sets !== a[1].sets ? b[1].sets - a[1].sets : b[1].tonnage - a[1].tonnage))
    .slice(0, 6)
    .map(([muscle, v]) => ({
      muscle,
      label: MUSCLE_DISPLAY_NAMES[muscle] || muscle,
      sets: v.sets,
      tonnageKg: Math.round(v.tonnage),
      pct: Math.round((v.sets / totalMuscleSets) * 100),
    }));

  // Wellness / check-ins (strictly scoped to athlete & window)
  const scopedCheckIns = params.checkIns
    .filter((c) => {
      if (c.athleteId && c.athleteId !== params.athlete.id) return false;
      const iso = c.date?.slice(0, 10) || "";
      if (!iso) return false;
      return !cutoffIso || iso >= cutoffIso;
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const wellnessPoints: ReportWellnessPoint[] = scopedCheckIns.map((c) => ({
    isoDate: c.date.slice(0, 10),
    label: formatShortDate(c.date.slice(0, 10)),
    readiness: c.readinessScore,
    sleepHours: c.sleepHours,
    soreness: c.sorenessScore,
    fatigue: c.fatigueLevel,
    hasInjury: Boolean(c.hasInjury),
    injuryLocation: c.injuryLocation,
    notes: c.notes,
  }));

  const avgReadiness = avgOrNull(wellnessPoints.filter((w) => w.readiness > 0).map((w) => w.readiness));
  const avgSleepHours = avgOrNull(wellnessPoints.filter((w) => w.sleepHours > 0).map((w) => w.sleepHours));
  const avgSoreness = avgOrNull(wellnessPoints.filter((w) => w.soreness > 0).map((w) => w.soreness));
  const latestFatigue =
    wellnessPoints[wellnessPoints.length - 1]?.fatigue ||
    (params.athlete.readinessScore > 0 ? params.athlete.fatigueLevel : "No check-in");

  // 28-day consistency heatmap (4 Mon-Sun weeks aligned cleanly to today's week)
  const setCountByDate = new Map<string, number>();
  for (const s of params.sets.filter(isXpEligibleSet)) {
    if (!s.completedAt) continue;
    const iso = toCalendarDateIso(s.completedAt);
    if (!iso) continue;
    setCountByDate.set(iso, (setCountByDate.get(iso) || 0) + 1);
  }
  const activeSchedule = new Set<WeekdayKey>(
    params.athlete.scheduledWeekdays && params.athlete.scheduledWeekdays.length > 0
      ? params.athlete.scheduledWeekdays
      : ALL_WEEKDAYS
  );
  const currentMondayIso = getMondayIso(todayIso);
  const startHeatDate = new Date(`${currentMondayIso}T12:00:00Z`);
  startHeatDate.setUTCDate(startHeatDate.getUTCDate() - 21); // 3 full prior weeks + current week = 28 cells
  const heatmap28: ReportHeatmapCell[] = [];
  for (let i = 0; i < 28; i++) {
    const dt = new Date(startHeatDate.getTime() + i * 86_400_000);
    const iso = dt.toISOString().slice(0, 10);
    const weekday = getWeekdayKeyForIsoDate(iso);
    const setsCount = setCountByDate.get(iso) || 0;
    const isFuture = iso > todayIso;
    const isScheduled = activeSchedule.has(weekday);
    const status: ReportHeatmapCell["status"] =
      setsCount >= 3
        ? "completed"
        : setsCount > 0
          ? "partial"
          : isScheduled && !isFuture && iso < todayIso
            ? "missed"
            : "rest";
    heatmap28.push({ isoDate: iso, weekday, status, setsCount });
  }

  // Session log summaries (group main sets by Madrid date)
  const sessionMap = new Map<
    string,
    { sets: number; tonnage: number; rpes: number[]; names: Map<string, number> }
  >();
  for (const s of mainSets) {
    const iso = toCalendarDateIso(s.completedAt);
    if (!iso) continue;
    const entry = sessionMap.get(iso) || {
      sets: 0,
      tonnage: 0,
      rpes: [] as number[],
      names: new Map<string, number>(),
    };
    entry.sets += 1;
    entry.tonnage += (s.completedWeightKg || 0) * Math.max(0, s.completedReps || 0);
    if (typeof s.rpe === "number" && s.rpe > 0) entry.rpes.push(s.rpe);
    entry.names.set(s.exerciseName, (entry.names.get(s.exerciseName) || 0) + 1);
    sessionMap.set(iso, entry);
  }
  const distinctSessionDays = sessionMap.size;
  const recentSessions: ReportSessionSummary[] = Array.from(sessionMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 8)
    .map(([isoDate, entry]) => ({
      isoDate,
      label: formatShortDate(isoDate),
      topExercises: Array.from(entry.names.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([n]) => n)
        .join(", "),
      mainSets: entry.sets,
      tonnageKg: Math.round(entry.tonnage),
      avgRpe: avgOrNull(entry.rpes),
    }));

  // Top 8 verified Main Set PRs (enriched with best RPE if recorded)
  const rpeByPrKey = new Map<string, number>();
  for (const s of mainSets) {
    if (typeof s.rpe === "number" && s.rpe > 0) {
      const k = s.exerciseName.trim().toLowerCase();
      rpeByPrKey.set(k, Math.max(rpeByPrKey.get(k) || 0, s.rpe));
    }
  }
  const prs = buildPersonalRecordsFromSets(mainSets)
    .slice(0, 8)
    .map((pr) => ({
      exercise: pr.exercise,
      weight: pr.weight,
      reps: pr.reps,
      est1Rm: pr.est1Rm,
      date: pr.date,
      rpe: rpeByPrKey.get(pr.exercise.trim().toLowerCase()),
    }));

  // Coach notes: strictly exclude private notes unless coach opts in
  const sharedNotes = params.notes
    .filter((n) => n.athleteId === params.athlete.id && (params.includePrivateNotes || !n.isPrivate))
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
    .slice(0, 5)
    .map((n) => ({
      date: n.createdAt ? formatShortDate(toCalendarDateIso(n.createdAt)) : "-",
      author: n.authorName || "Coach",
      content: n.content,
      isPrivate: Boolean(n.isPrivate),
    }));

  return {
    windowKey,
    windowLabel,
    totalMainSets,
    totalTonnageKg,
    distinctSessionDays,
    avgSetRpe,
    avgReadiness,
    avgSleepHours,
    avgSoreness,
    latestFatigue,
    weeklyVolume,
    topLiftName: topLift?.name ?? null,
    topLiftDeltaKg,
    topLiftDeltaPct,
    topLiftSeries,
    muscleSplit,
    wellnessTrend: wellnessPoints.slice(-14),
    recentCheckIns: [...wellnessPoints].reverse().slice(0, 8),
    heatmap28,
    prs,
    recentSessions,
    sharedNotes,
  };
}
