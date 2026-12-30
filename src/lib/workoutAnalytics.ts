import {
  getExerciseIdentityKey,
  isPrEligibleSet,
  isXpEligibleSet,
} from "@/lib/programSections";
import { toCalendarDateIso } from "@/lib/coachSchedule";
import { WorkoutSet } from "@/types";
import { calculateEstimated1RM } from "@/lib/utils";

/**
 * Minimum logged sets required on a calendar day for that day to qualify as a completed
 * workout session for adherence % and active streak calculations (prevents a single stray
 * 1-set custom/test log from jumping adherence to 100%).
 */
export const MIN_SETS_FOR_COMPLETED_WORKOUT = 3;

export function computeQualifyingWorkoutDates(
  sets: WorkoutSet[],
  minSetsPerDay = MIN_SETS_FOR_COMPLETED_WORKOUT
): string[] {
  const countsByDate = new Map<string, number>();
  for (const s of sets) {
    if (!isXpEligibleSet(s)) continue;
    const dayKey = s.completedAt ? toCalendarDateIso(s.completedAt) : "";
    if (!dayKey) continue;
    countsByDate.set(dayKey, (countsByDate.get(dayKey) || 0) + 1);
  }
  return Array.from(countsByDate.entries())
    .filter(([, count]) => count >= minSetsPerDay)
    .map(([iso]) => iso)
    .sort();
}

export interface ExerciseHistoryPoint {
  isoDate: string;
  date: string;
  weight: number;
  reps: number;
  rpe: number;
  est1rm: number;
  tonnage: number;
  isPr: boolean;
}

export interface ComputedPersonalRecord {
  exerciseId?: string;
  exercise: string;
  shortName: string;
  weight: number;
  reps: number;
  date: string;
  est1Rm: number;
}

function formatShortSessionDate(isoDate: string): string {
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function abbreviateExerciseName(name: string): string {
  if (name === "Barbell Back Squat") return "Back Squat";
  if (name === "Barbell Bench Press") return "Bench Press";
  if (name === "Conventional Deadlift") return "Deadlift";
  if (name === "Overhead Press") return "OHP";
  if (name === "Weighted Pull-Up") return "Pull-Up";
  return name.replace(/^Barbell\s+/i, "");
}

export function buildExerciseHistoryFromSets(
  sets: WorkoutSet[],
  exerciseIdOrName: string,
  trackingMethod?: string,
  fallbackExerciseName?: string
): ExerciseHistoryPoint[] {
  const targetLower = exerciseIdOrName.trim().toLowerCase();
  const fallbackLower = fallbackExerciseName?.trim().toLowerCase();
  const matching = sets.filter((s) => {
    const idLower = s.exerciseId.toLowerCase();
    const nameLower = s.exerciseName.toLowerCase();
    const matchesIdentity =
      idLower === targetLower ||
      nameLower === targetLower ||
      (Boolean(fallbackLower) && nameLower === fallbackLower);
    return matchesIdentity;
  });

  if (matching.length === 0) return [];

  const isBodyweightOnly =
    trackingMethod === "bodyweight_reps" || trackingMethod === "isometric";

  const byDay = new Map<string, WorkoutSet[]>();
  for (const s of matching) {
    const dayKey = s.completedAt
      ? toCalendarDateIso(s.completedAt)
      : toCalendarDateIso(new Date());
    const list = byDay.get(dayKey) || [];
    list.push(s);
    byDay.set(dayKey, list);
  }

  return Array.from(byDay.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([isoDate, daySets]) => {
      const topSet = daySets.reduce((best, cur) => {
        const bestScore =
          best.completedWeightKg > 0
            ? calculateEstimated1RM(best.completedWeightKg, best.completedReps)
            : best.completedReps;
        const curScore =
          cur.completedWeightKg > 0
            ? calculateEstimated1RM(cur.completedWeightKg, cur.completedReps)
            : cur.completedReps;
        return curScore >= bestScore ? cur : best;
      }, daySets[0]);

      const tonnage = daySets.reduce((sum, s) => {
        if (s.completedWeightKg > 0) {
          return sum + s.completedWeightKg * Math.max(1, s.completedReps);
        }
        return sum + s.completedReps;
      }, 0);

      const est1rm =
        !isBodyweightOnly && topSet.completedWeightKg > 0
          ? calculateEstimated1RM(topSet.completedWeightKg, topSet.completedReps)
          : topSet.completedReps;

      return {
        isoDate,
        date: formatShortSessionDate(isoDate),
        weight: topSet.completedWeightKg,
        reps: topSet.completedReps,
        rpe: topSet.rpe || 8,
        est1rm,
        tonnage: Math.round(tonnage),
        isPr: daySets.some((s) => Boolean(s.isPr)),
      };
    });
}

export function buildPersonalRecordsFromSets(
  sets: WorkoutSet[]
): ComputedPersonalRecord[] {
  if (sets.length === 0) return [];

  const bestByExercise = new Map<
    string,
    {
      exerciseId?: string;
      exercise: string;
      weight: number;
      reps: number;
      est1Rm: number;
      isoDate: string;
    }
  >();

  for (const s of sets) {
    if (!isPrEligibleSet(s)) continue;
    const est1Rm =
      s.completedWeightKg > 0
        ? calculateEstimated1RM(s.completedWeightKg, s.completedReps)
        : s.completedReps;
    const isoDate = s.completedAt ? toCalendarDateIso(s.completedAt) : "";
    const identityKey = getExerciseIdentityKey(s);
    const existing = bestByExercise.get(identityKey);
    if (!existing || est1Rm >= existing.est1Rm) {
      bestByExercise.set(identityKey, {
        exerciseId: s.exerciseId,
        exercise: s.exerciseName,
        weight: s.completedWeightKg,
        reps: s.completedReps,
        est1Rm,
        isoDate,
      });
    }
  }

  return Array.from(bestByExercise.values())
    .sort((a, b) => b.est1Rm - a.est1Rm)
    .map((entry) => ({
      exerciseId: entry.exerciseId,
      exercise: entry.exercise,
      shortName: abbreviateExerciseName(entry.exercise),
      weight: entry.weight,
      reps: entry.reps,
      date: entry.isoDate ? formatShortSessionDate(entry.isoDate) : "-",
      est1Rm: entry.est1Rm,
    }));
}
