import exercisesIndexData from "@/data/exercises-index.json";
import {
  Exercise,
  ExerciseIndexItem,
  ExerciseDetailItem,
  ExerciseCategory,
  ExercisePrescription,
  MuscleGroup,
  TrackingMethod,
} from "@/types";

export const REPDB_ATTRIBUTION = {
  name: "RepDB",
  url: "https://repdb.co",
  repoUrl: "https://github.com/RepDB/exercise-dataset",
  license: "CC BY 4.0 / RepDB Free Tier",
  text: "Exercise library data and 512px WebP illustrations provided by RepDB (repdb.co)."
};

export const ALL_MUSCLE_GROUPS: { id: MuscleGroup | "all"; label: string }[] = [
  { id: "all", label: "All Muscle Groups" },
  { id: "chest", label: "Chest" },
  { id: "back", label: "Back & Lats" },
  { id: "quadriceps", label: "Quadriceps" },
  { id: "hamstrings", label: "Hamstrings" },
  { id: "glutes", label: "Glutes & Hips" },
  { id: "shoulders", label: "Shoulders" },
  { id: "arms", label: "Arms & Biceps/Triceps" },
  { id: "core", label: "Core & Abs" },
  { id: "full_body", label: "Full Body" }
];

export const ALL_CATEGORIES: { id: ExerciseCategory | "all"; label: string }[] = [
  { id: "all", label: "All Categories" },
  { id: "barbell", label: "Barbell" },
  { id: "dumbbell", label: "Dumbbell" },
  { id: "machine", label: "Machine / Sled" },
  { id: "cable", label: "Cable" },
  { id: "bodyweight", label: "Bodyweight" },
  { id: "cardio", label: "Cardio" },
  { id: "mobility", label: "Mobility & Stretching" }
];

const indexItems: ExerciseIndexItem[] = exercisesIndexData as ExerciseIndexItem[];

export function getExerciseIndex(): ExerciseIndexItem[] {
  return indexItems;
}

export interface ExerciseFilterOptions {
  query?: string;
  muscle?: string;
  category?: string;
  difficulty?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedExercisesResult {
  items: ExerciseIndexItem[];
  total: number;
  page: number;
  totalPages: number;
  hasMore: boolean;
}

export function filterExercises(options: ExerciseFilterOptions = {}): PaginatedExercisesResult {
  const {
    query = "",
    muscle = "all",
    category = "all",
    difficulty = "all",
    page = 1,
    limit = 24
  } = options;

  const q = query.trim().toLowerCase();

  const filtered = indexItems.filter(item => {
    // Search query match across English, German, and Spanish names, plus equipment
    if (q) {
      const matchName =
        item.name.toLowerCase().includes(q) ||
        (item.nameDe && item.nameDe.toLowerCase().includes(q)) ||
        (item.nameEs && item.nameEs.toLowerCase().includes(q)) ||
        item.equipment.toLowerCase().includes(q) ||
        item.primaryMuscle.toLowerCase().includes(q);
      if (!matchName) return false;
    }

    // Muscle filter
    if (muscle !== "all") {
      const matchPrimary = item.primaryMuscle === muscle;
      const matchSecondary = item.secondaryMuscles?.includes(muscle as MuscleGroup);
      if (!matchPrimary && !matchSecondary) return false;
    }

    // Category filter
    if (category !== "all") {
      if (item.category !== category) return false;
    }

    // Difficulty filter
    if (difficulty !== "all") {
      if (item.difficulty !== difficulty) return false;
    }

    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (safePage - 1) * limit;
  const items = filtered.slice(startIndex, startIndex + limit);

  return {
    items,
    total,
    page: safePage,
    totalPages,
    hasMore: safePage < totalPages
  };
}

export const SEED_EXERCISE_MAP: Record<string, string> = {
  "ex-1": "ex-repdb-squat", // Barbell Back Squat
  "ex-2": "ex-repdb-bench-press", // Barbell Bench Press
  "ex-3": "ex-repdb-deadlift", // Conventional Deadlift
  "ex-4": "ex-repdb-ohp", // Overhead Press
  "ex-5": "ex-repdb-weighted-pull-up", // Weighted Pull-Up
  "ex-6": "ex-repdb-romanian-deadlift", // Romanian Deadlift
  "ex-7": "ex-repdb-incline-db-press", // Incline Dumbbell Press
  "ex-8": "ex-repdb-chest-supported-db-row", // Chest Supported T-Bar Row
  "ex-9": "ex-repdb-push-up", // Push-ups
  "ex-10": "ex-repdb-plank", // Standard Plank
  "ex-11": "ex-repdb-treadmill-running", // Treadmill Running / Walking
  "ex-12": "ex-repdb-stationary-bike", // Stationary Cycling
  "ex-13": "ex-repdb-bicep-curl", // Dumbbell Bicep Curl
  "ex-14": "ex-repdb-leg-press", // Leg Press
  "ex-15": "ex-repdb-leg-extension", // Leg Extension
  "ex-16": "ex-repdb-walking-lunge", // Walking Lunges
  "ex-17": "ex-repdb-dips" // Parallel Bar Dips
};

/**
 * Resolves any exercise ID (seed or RepDB) or exercise name to its RepDB ID.
 */
export function resolveRepdbId(id?: string, name?: string): string | undefined {
  if (id && SEED_EXERCISE_MAP[id]) {
    return SEED_EXERCISE_MAP[id];
  }

  if (id) {
    const directMatch = indexItems.find(e => e.id === id || e.sourceId === id);
    if (directMatch) return directMatch.id;
  }

  if (name) {
    const lowerName = name.toLowerCase().trim();
    // 1. Exact match
    const exactMatch = indexItems.find(e => e.name.toLowerCase() === lowerName);
    if (exactMatch) return exactMatch.id;

    // 2. Contains match
    const containsMatch = indexItems.find(e => e.name.toLowerCase().includes(lowerName) || lowerName.includes(e.name.toLowerCase()));
    if (containsMatch) return containsMatch.id;

    // 3. Normalized keyword match
    const cleanWords = lowerName.replace(/[^a-z0-9]/g, " ").split(" ").filter(w => w.length > 2);
    if (cleanWords.length > 0) {
      const keywordMatch = indexItems.find(e => {
        const en = e.name.toLowerCase();
        return cleanWords.every(w => en.includes(w));
      });
      if (keywordMatch) return keywordMatch.id;
    }
  }

  return undefined;
}

/**
 * Resolves a thumbnail URL for any exercise by ID or name.
 */
export function resolveExerciseThumbnail(id?: string, name?: string): string | undefined {
  const repdbId = resolveRepdbId(id, name);
  if (!repdbId) return undefined;
  const item = indexItems.find(e => e.id === repdbId);
  return item?.thumbUrl;
}

let cachedDetails: Record<string, ExerciseDetailItem> | null = null;

export async function getExerciseDetail(id: string, name?: string): Promise<ExerciseDetailItem | null> {
  if (!cachedDetails) {
    try {
      const detailsModule = await import("@/data/exercises-details.json");
      cachedDetails = detailsModule.default as Record<string, ExerciseDetailItem>;
    } catch (e) {
      console.error("Failed to load exercise details JSON", e);
      return null;
    }
  }

  const targetId = resolveRepdbId(id, name) || id;
  return cachedDetails[targetId] || null;
}

export type CatalogExercise = Exercise & {
  nameEs?: string;
};

/**
 * Merges CoachPRO seed/custom exercises with the 708-item RepDB catalog without duplicates.
 */
export function mergeExerciseCatalog(baseExercises: Exercise[]): CatalogExercise[] {
  const seenIds = new Set<string>(baseExercises.map((e) => e.id));
  const mappedRepDbIds = new Set<string>(
    baseExercises.map((e) => SEED_EXERCISE_MAP[e.id]).filter(Boolean)
  );
  const seenNames = new Set<string>(
    baseExercises.map((e) => e.name.trim().toLowerCase())
  );

  const repDbExtras: CatalogExercise[] = [];
  for (const item of indexItems) {
    const normalizedName = item.name.trim().toLowerCase();
    if (
      seenIds.has(item.id) ||
      mappedRepDbIds.has(item.id) ||
      seenNames.has(normalizedName)
    ) {
      continue;
    }
    seenIds.add(item.id);
    seenNames.add(normalizedName);
    repDbExtras.push({
      id: item.id,
      name: item.name,
      nameEs: item.nameEs,
      category: item.category,
      primaryMuscle: item.primaryMuscle,
      secondaryMuscles: item.secondaryMuscles,
      equipment: item.equipment,
      movementPattern: item.category,
      instructions: "",
      trackingMethod: item.trackingMethod,
      source: item.source,
      sourceId: item.sourceId,
      difficulty: item.difficulty,
    });
  }

  return [...baseExercises, ...repDbExtras];
}

/**
 * Ranks and filters exercises across EN/ES names, equipment, and muscle groups.
 */
export function searchExerciseCatalog(
  catalog: CatalogExercise[],
  query: string,
  prioritizedIds: Set<string> = new Set(),
  limit: number = 25
): CatalogExercise[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return catalog.slice(0, limit);
  }
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  const scored: Array<{ item: CatalogExercise; score: number }> = [];
  for (const item of catalog) {
    const en = item.name.toLowerCase();
    const es = (item.nameEs || "").toLowerCase();
    const haystack = `${en} ${es} ${item.primaryMuscle.toLowerCase()} ${item.equipment.toLowerCase()}`;
    if (!tokens.every((tok) => haystack.includes(tok))) {
      continue;
    }

    let score = prioritizedIds.has(item.id) ? 100 : 0;
    if (en === trimmed || es === trimmed) score += 80;
    else if (en.startsWith(trimmed) || es.startsWith(trimmed)) score += 50;
    else if (en.includes(trimmed) || es.includes(trimmed)) score += 25;
    else score += 10;

    scored.push({ item, score });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.item.name.localeCompare(b.item.name);
  });

  return scored.slice(0, limit).map((s) => s.item);
}

export interface ResolvedExerciseMeta {
  id: string;
  name: string;
  category: ExerciseCategory;
  primaryMuscle?: MuscleGroup;
  trackingMethod: TrackingMethod;
  isBodyweight: boolean;
  thumbUrl?: string;
}

/**
 * Resolves tracking & equipment metadata across BOTH Coach seed/custom exercises
 * and the 708-item RepDB catalog (`ex-repdb-*`) so planks, stretches, cardio,
 * and bodyweight movements keep accurate timed/no-weight tracking everywhere.
 */
export function resolveExerciseMeta(
  idOrName?: string,
  baseExercises: Exercise[] = [],
  fallbackName?: string
): ResolvedExerciseMeta | undefined {
  const rawQuery = (idOrName || "").trim();
  const qLower = rawQuery.toLowerCase();
  const fallbackLower = (fallbackName || "").trim().toLowerCase();

  const fromBase =
    baseExercises.find((e) => e.id === rawQuery) ||
    (qLower ? baseExercises.find((e) => e.name.toLowerCase() === qLower) : undefined) ||
    (fallbackLower ? baseExercises.find((e) => e.name.toLowerCase() === fallbackLower) : undefined);

  const mappedId = rawQuery && SEED_EXERCISE_MAP[rawQuery];
  const fromRepDb =
    (mappedId ? indexItems.find((e) => e.id === mappedId) : undefined) ||
    (rawQuery
      ? indexItems.find((e) => e.id === rawQuery || e.sourceId === rawQuery)
      : undefined) ||
    (qLower ? indexItems.find((e) => e.name.toLowerCase() === qLower) : undefined) ||
    (fallbackLower
      ? indexItems.find((e) => e.name.toLowerCase() === fallbackLower)
      : undefined);

  if (fromBase) {
    return {
      id: fromBase.id,
      name: fromBase.name,
      category: fromBase.category,
      primaryMuscle: fromBase.primaryMuscle,
      trackingMethod: fromBase.trackingMethod,
      isBodyweight:
        fromBase.category === "bodyweight" && fromBase.trackingMethod !== "weight_reps",
      thumbUrl: fromRepDb?.thumbUrl,
    };
  }

  if (fromRepDb) {
    return {
      id: fromRepDb.id,
      name: fromRepDb.name,
      category: fromRepDb.category,
      primaryMuscle: fromRepDb.primaryMuscle,
      trackingMethod: fromRepDb.trackingMethod,
      isBodyweight: fromRepDb.isBodyweight,
      thumbUrl: fromRepDb.thumbUrl,
    };
  }

  return undefined;
}

/**
 * Returns false for cardio (`distance_duration`), pure bodyweight drills (`bodyweight_reps`),
 * and bodyweight/mobility holds (`isometric` planks, stretches, wall sits, hangs).
 * Returns true for loaded lifts and external-load carries/holds (`barbell`, `dumbbell`, `machine`, `cable`).
 */
export function exerciseUsesLoad(
  meta?: {
    category?: ExerciseCategory | string;
    trackingMethod?: TrackingMethod;
    name?: string;
  }
): boolean {
  if (!meta) return true;
  if (meta.trackingMethod === "distance_duration") return false;
  if (meta.trackingMethod === "bodyweight_reps") return false;
  if (meta.trackingMethod === "isometric") {
    return (
      meta.category === "barbell" ||
      meta.category === "dumbbell" ||
      meta.category === "cable" ||
      meta.category === "machine"
    );
  }
  return true;
}

/**
 * Extracts target hold duration in seconds from targets like "45s", "60 sec", "1.5 min", or defaults to 45s.
 */
export function parseHoldSecondsFromTarget(
  repTarget?: string,
  targetDurationMinutes?: number
): number {
  const raw = String(repTarget || "").trim().toLowerCase();
  if (raw) {
    const minMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*(?:min|m\b)/i);
    if (minMatch) {
      const mins = parseFloat(minMatch[1].replace(",", "."));
      if (Number.isFinite(mins) && mins > 0) return Math.round(mins * 60);
    }
    const secMatch = raw.match(/(\d+)/);
    if (secMatch) {
      const secs = parseInt(secMatch[1], 10);
      if (Number.isFinite(secs) && secs > 0) return secs;
    }
  }
  if (targetDurationMinutes && targetDurationMinutes > 0) {
    return Math.round(targetDurationMinutes * 60);
  }
  return 45;
}

/**
 * Generates clean initial prescription targets matched to the exercise's real trackingMethod
 * so Planks start at 3x45s (no weight), Cardio starts at 1x15 min (no weight), and Push-ups start bodyweight.
 */
export function buildDefaultPrescriptionForExercise(meta: {
  id: string;
  name: string;
  category?: ExerciseCategory | string;
  trackingMethod?: TrackingMethod;
}): Omit<ExercisePrescription, "id"> {
  const tm = meta.trackingMethod || "weight_reps";
  const usesLoad = exerciseUsesLoad(meta);

  if (tm === "isometric") {
    return {
      exerciseId: meta.id,
      exerciseName: meta.name,
      sets: 3,
      repTarget: usesLoad ? "30s" : "45s",
      targetLoadKg: usesLoad ? 20 : undefined,
      targetRpe: usesLoad ? 8 : 7,
      restSeconds: usesLoad ? 90 : 60,
    };
  }

  if (tm === "distance_duration") {
    return {
      exerciseId: meta.id,
      exerciseName: meta.name,
      sets: 1,
      repTarget: "15 min",
      targetLoadKg: undefined,
      targetDurationMinutes: 15,
      targetRpe: 7,
      restSeconds: 60,
    };
  }

  if (tm === "bodyweight_reps") {
    return {
      exerciseId: meta.id,
      exerciseName: meta.name,
      sets: 3,
      repTarget: "12",
      targetLoadKg: 0,
      targetRpe: 8,
      restSeconds: 90,
    };
  }

  const defaultLoadKg =
    meta.category === "bodyweight"
      ? 10
      : meta.category === "dumbbell"
        ? 16
        : meta.category === "machine" || meta.category === "cable"
          ? 40
          : 60;

  return {
    exerciseId: meta.id,
    exerciseName: meta.name,
    sets: 3,
    repTarget: "8-10",
    targetLoadKg: defaultLoadKg,
    targetRpe: 8,
    restSeconds: 120,
  };
}

/**
 * Formats prescription goal text cleanly without printing `reps` or `0 kg` on planks/cardio.
 */
export function formatPrescriptionTarget(
  rx: ExercisePrescription,
  meta?: {
    category?: ExerciseCategory | string;
    trackingMethod?: TrackingMethod;
    name?: string;
  },
  locale: "en" | "es" = "en"
): string {
  const tm = meta?.trackingMethod || "weight_reps";
  const usesLoad = exerciseUsesLoad(meta);
  const setsSuffix = locale === "es" ? "series" : "sets";

  if (tm === "isometric") {
    const base = `${rx.sets} ${setsSuffix} × ${rx.repTarget || "45s"}`;
    return usesLoad && rx.targetLoadKg && rx.targetLoadKg > 0
      ? `${base} · ${rx.targetLoadKg} kg`
      : base;
  }

  if (tm === "distance_duration") {
    const dur = rx.repTarget || `${rx.targetDurationMinutes || 15} min`;
    return `${rx.sets} × ${dur}`;
  }

  const repsLabel = `${rx.sets} × ${rx.repTarget} ${locale === "es" ? "reps" : "reps"}`;
  if (tm === "bodyweight_reps") {
    return rx.targetLoadKg && rx.targetLoadKg > 0
      ? `${repsLabel} · +${rx.targetLoadKg} kg`
      : repsLabel;
  }

  return rx.targetLoadKg && rx.targetLoadKg > 0
    ? `${repsLabel} · ${rx.targetLoadKg} kg`
    : repsLabel;
}
