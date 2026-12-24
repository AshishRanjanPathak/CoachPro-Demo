export { cn } from "cn";

export const KG_TO_LBS = 2.20462;

export function convertWeight(kg: number, unit: "kg" | "lbs"): number {
  const safe = Number.isFinite(kg) ? kg : 0;
  return unit === "lbs"
    ? Math.round(safe * KG_TO_LBS * 10) / 10
    : Math.round(safe * 10) / 10;
}

export function formatWeight(kg: number, unit: "kg" | "lbs" = "kg"): string {
  const val = convertWeight(kg, unit);
  return `${Number(val.toFixed(1))} ${unit}`;
}

export function calculateEstimated1RM(weightKg: number, reps: number): number {
  if (reps <= 0 || weightKg <= 0) return 0;
  if (reps === 1) return weightKg;
  // Epley formula: Weight * (1 + 0.0333 * reps)
  const estimated = weightKg * (1 + 0.0333 * reps);
  return Math.round(estimated * 10) / 10;
}

const DEFAULT_GOAL_EN_MAP: Record<string, string> = {
  "fuerza y prevención": "Strength & injury prevention",
  "fuerza y prevencion": "Strength & injury prevention",
  "fuerza y acondicionamiento": "Strength & conditioning",
  "ganar fuerza cuidando la salud articular.": "Build strength while preserving joint health.",
  "hipertrofia": "Hypertrophy & muscle growth",
  "potencia y velocidad": "Power & speed development",
  "readaptación": "Return-to-play rehabilitation",
  "readaptacion": "Return-to-play rehabilitation",
};

/**
 * Translates common seeded Spanish training goal phrases when UI locale is English,
 * leaving custom athlete/coach goals verbatim.
 */
export function localizeGoalText(goal: string | undefined, locale: "en" | "es"): string {
  if (!goal) return "";
  if (locale === "es") return goal;
  const trimmed = goal.trim();
  return DEFAULT_GOAL_EN_MAP[trimmed.toLowerCase()] || trimmed;
}
