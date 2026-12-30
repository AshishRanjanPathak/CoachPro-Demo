import type {
  ExerciseIndexItem,
  ExercisePrescription,
  Program,
  ProgramDay,
  ProgramFocus,
  ProgramSection,
  WorkoutSet,
} from "@/types";
import { buildDefaultPrescriptionForExercise } from "@/lib/exercises";

export const PROGRAM_SECTIONS: readonly ProgramSection[] = [
  "warmup",
  "activation",
  "main",
] as const;

export const PROGRAM_SECTION_ORDER: Record<ProgramSection, number> = {
  warmup: 0,
  activation: 1,
  main: 2,
};

export interface ProgramSectionMeta {
  id: ProgramSection;
  labelEn: string;
  labelEs: string;
  shortEn: string;
  shortEs: string;
  badgeClass: string;
  hintEn: string;
  hintEs: string;
}

export const PROGRAM_SECTION_META: Record<ProgramSection, ProgramSectionMeta> = {
  warmup: {
    id: "warmup",
    labelEn: "Warm-up",
    labelEs: "Calentamiento",
    shortEn: "Warm-up",
    shortEs: "Calent.",
    badgeClass: "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
    hintEn: "Optional log • No XP or PR credit",
    hintEs: "Opcional • Sin XP ni PR",
  },
  activation: {
    id: "activation",
    labelEn: "Activation",
    labelEs: "Activación",
    shortEn: "Activation",
    shortEs: "Activación",
    badgeClass: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
    hintEn: "Optional log • No XP or PR credit",
    hintEs: "Opcional • Sin XP ni PR",
  },
  main: {
    id: "main",
    labelEn: "Main Set",
    labelEs: "Bloque Principal",
    shortEn: "Main",
    shortEs: "Principal",
    badgeClass: "bg-brand/15 text-brand border-brand/30",
    hintEn: "Counts for Done as Planned, XP & PRs",
    hintEs: "Cuenta para Hecho Según Plan, XP y PRs",
  },
};

export interface ProgramFocusMeta {
  id: ProgramFocus;
  labelEn: string;
  labelEs: string;
  badgeClass: string;
}

export const PROGRAM_FOCUS_OPTIONS: readonly ProgramFocusMeta[] = [
  {
    id: "strength",
    labelEn: "Strength",
    labelEs: "Fuerza",
    badgeClass: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30",
  },
  {
    id: "hypertrophy",
    labelEn: "Hypertrophy",
    labelEs: "Hipertrofia",
    badgeClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30",
  },
  {
    id: "hiit",
    labelEn: "HIIT",
    labelEs: "HIIT",
    badgeClass: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
  {
    id: "power",
    labelEn: "Power",
    labelEs: "Potencia",
    badgeClass: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
  },
  {
    id: "endurance",
    labelEn: "Endurance",
    labelEs: "Resistencia",
    badgeClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30",
  },
  {
    id: "mobility",
    labelEn: "Mobility",
    labelEs: "Movilidad",
    badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  },
  {
    id: "recovery",
    labelEn: "Recovery",
    labelEs: "Recuperación",
    badgeClass: "bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30",
  },
] as const;

export function getProgramFocusMeta(focus?: ProgramFocus | "mixed"): ProgramFocusMeta | null {
  if (!focus) return null;
  if (focus === "mixed") {
    return {
      id: "strength",
      labelEn: "Mixed",
      labelEs: "Mixto",
      badgeClass: "bg-secondary text-foreground border-border",
    };
  }
  return PROGRAM_FOCUS_OPTIONS.find((opt) => opt.id === focus) || null;
}

export function deriveProgramFocus(days: ProgramDay[] | undefined): ProgramFocus | "mixed" | undefined {
  if (!days || days.length === 0) return undefined;
  const distinct = Array.from(
    new Set(days.map((d) => d.focus).filter((f): f is ProgramFocus => Boolean(f)))
  );
  if (distinct.length === 0) return undefined;
  return distinct.length === 1 ? distinct[0] : "mixed";
}

/**
 * Missing/legacy `section` always resolves to `"main"` so pre-existing programs
 * behave identically with zero DB migration.
 */
export function getPrescriptionSection(
  rx?: { section?: ProgramSection | null } | null
): ProgramSection {
  if (rx?.section === "warmup" || rx?.section === "activation" || rx?.section === "main") {
    return rx.section;
  }
  return "main";
}

export function isMainSetPrescription(
  rx?: { section?: ProgramSection | null } | null
): boolean {
  return getPrescriptionSection(rx) === "main";
}

export function getMainSetPrescriptions(
  prescriptions: ExercisePrescription[]
): ExercisePrescription[] {
  return prescriptions.filter(isMainSetPrescription);
}

/**
 * Stable sort placing Warm-up -> Activation -> Main Set while preserving relative
 * order within each section.
 */
export function sortPrescriptionsBySection(
  prescriptions: ExercisePrescription[]
): ExercisePrescription[] {
  return prescriptions
    .map((rx, idx) => ({ rx, idx, rank: PROGRAM_SECTION_ORDER[getPrescriptionSection(rx)] }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
    .map((entry) => entry.rx);
}

export interface GroupedSectionItem {
  rx: ExercisePrescription;
  globalIndex: number;
  sectionIndex: number;
}

export function groupPrescriptionsBySection(
  prescriptions: ExercisePrescription[]
): Record<ProgramSection, GroupedSectionItem[]> {
  const ordered = sortPrescriptionsBySection(prescriptions);
  const grouped: Record<ProgramSection, GroupedSectionItem[]> = {
    warmup: [],
    activation: [],
    main: [],
  };
  ordered.forEach((rx, globalIndex) => {
    const sec = getPrescriptionSection(rx);
    grouped[sec].push({
      rx,
      globalIndex,
      sectionIndex: grouped[sec].length,
    });
  });
  return grouped;
}

const SECTION_MARKER_RE = /^\[section:(warmup|activation)\]\s*/i;
const PLANNED_MODE_MARKER_RE = /\[mode:planned\]\s*/gi;

/**
 * Encodes optional non-main section tags inside `workout_sets.notes` so warm-up
 * and activation sets persist cleanly in Postgres without requiring a DB schema migration.
 */
export function encodeSetSectionInNotes(
  notes: string | undefined | null,
  section?: ProgramSection | null
): string | undefined {
  const isPlanned = isPlannedModeSet({ notes: notes || undefined });
  const clean = stripSectionMarkerFromNotes(notes);
  const prefixes: string[] = [];
  if (section === "warmup" || section === "activation") {
    prefixes.push(`[section:${section}]`);
  }
  if (isPlanned) {
    prefixes.push("[mode:planned]");
  }
  if (prefixes.length === 0) return clean || undefined;
  return clean ? `${prefixes.join(" ")} ${clean}` : prefixes.join(" ");
}

export function encodePlannedModeInNotes(notes: string | undefined | null): string {
  const clean = stripSectionMarkerFromNotes(notes);
  return clean ? `[mode:planned] ${clean}` : "[mode:planned]";
}

export function isPlannedModeSet(set: Pick<WorkoutSet, "notes">): boolean {
  if (!set.notes) return false;
  return /\[mode:planned\]/i.test(set.notes);
}

export function extractSetSectionFromNotes(
  notes: string | undefined | null
): ProgramSection | undefined {
  if (!notes) return undefined;
  const match = notes.match(SECTION_MARKER_RE);
  if (!match) return undefined;
  const tag = match[1].toLowerCase();
  return tag === "warmup" || tag === "activation" ? tag : undefined;
}

export function stripSectionMarkerFromNotes(notes: string | undefined | null): string {
  if (!notes) return "";
  return notes.replace(SECTION_MARKER_RE, "").replace(PLANNED_MODE_MARKER_RE, "").trim();
}

export function resolveSetSection(
  set: Pick<WorkoutSet, "section" | "notes">
): ProgramSection | undefined {
  if (set.section === "warmup" || set.section === "activation" || set.section === "main") {
    return set.section;
  }
  return extractSetSectionFromNotes(set.notes);
}

export function isXpEligibleSet(set: Pick<WorkoutSet, "section" | "notes">): boolean {
  const sec = resolveSetSection(set);
  return sec !== "warmup" && sec !== "activation";
}

export function isPrEligibleSet(set: Pick<WorkoutSet, "section" | "notes">): boolean {
  const sec = resolveSetSection(set);
  return sec !== "warmup" && sec !== "activation";
}

/**
 * Keys exercise PR/history records by stable `exerciseId` first (ignoring ephemeral `custom-*` IDs),
 * falling back to normalized `exerciseName` so renaming an exercise between program variants
 * preserves its historical records and PR continuity.
 */
export function getExerciseIdentityKey(
  item: Pick<WorkoutSet, "exerciseId" | "exerciseName">
): string {
  const cleanId = (item.exerciseId || "").trim().toLowerCase();
  if (cleanId && !cleanId.startsWith("custom-")) {
    return `id:${cleanId}`;
  }
  return `name:${(item.exerciseName || "").trim().toLowerCase()}`;
}

/**
 * Matches a logged workout set against a prescribed exercise by exact ID first
 * (case-insensitive, trimmed), falling back to normalized exercise name so sets
 * logged via Quick Log, RepDB search, or Bonobo AI mark the prescribed lift done.
 */
export function doesSetMatchPrescription(
  set: Pick<WorkoutSet, "exerciseId" | "exerciseName">,
  rx: Pick<ExercisePrescription, "exerciseId" | "exerciseName">
): boolean {
  const setId = (set.exerciseId || "").trim().toLowerCase();
  const rxId = (rx.exerciseId || "").trim().toLowerCase();
  if (setId && rxId && setId === rxId) return true;
  const setName = (set.exerciseName || "").trim().toLowerCase().replace(/\s+/g, " ");
  const rxName = (rx.exerciseName || "").trim().toLowerCase().replace(/\s+/g, " ");
  return Boolean(setName && rxName && setName === rxName);
}

export function buildDefaultPrescriptionForSectionAndFocus(
  ex: Pick<ExerciseIndexItem, "id" | "name" | "category" | "trackingMethod">,
  section: ProgramSection,
  focus?: ProgramFocus
): Omit<ExercisePrescription, "id"> {
  const base = buildDefaultPrescriptionForExercise(ex);

  if (section === "warmup") {
    return {
      ...base,
      section: "warmup",
      sets: 2,
      repTarget: base.targetDurationMinutes ? "30s" : "8-10",
      targetLoadKg: undefined,
      targetRpe: 4,
      restSeconds: 30,
    };
  }

  if (section === "activation") {
    return {
      ...base,
      section: "activation",
      sets: 2,
      repTarget: base.targetDurationMinutes ? "30s" : "10-12",
      targetLoadKg: undefined,
      targetRpe: 5,
      restSeconds: 45,
    };
  }

  // Main set smart defaults guided by day focus
  if (focus === "strength") {
    return { ...base, section: "main", sets: 4, repTarget: "4-6", targetRpe: 8, restSeconds: 180 };
  }
  if (focus === "hypertrophy") {
    return { ...base, section: "main", sets: 3, repTarget: "10-12", targetRpe: 8, restSeconds: 90 };
  }
  if (focus === "hiit") {
    return {
      ...base,
      section: "main",
      sets: 4,
      repTarget: ex.trackingMethod === "isometric" ? "30s" : "40s",
      targetLoadKg: ex.category === "bodyweight" || ex.trackingMethod === "distance_duration" ? undefined : base.targetLoadKg,
      targetRpe: 9,
      restSeconds: 20,
    };
  }
  if (focus === "power") {
    return { ...base, section: "main", sets: 4, repTarget: "3-5", targetRpe: 7, restSeconds: 150 };
  }
  if (focus === "endurance") {
    return {
      ...base,
      section: "main",
      sets: 3,
      repTarget: ex.trackingMethod === "distance_duration" ? base.repTarget : "15-20",
      targetRpe: 7,
      restSeconds: 45,
    };
  }
  if (focus === "mobility" || focus === "recovery") {
    return {
      ...base,
      section: "main",
      sets: 2,
      repTarget: base.targetDurationMinutes ? "45s" : "10",
      targetLoadKg: undefined,
      targetRpe: 4,
      restSeconds: 30,
    };
  }

  return {
    ...base,
    section: "main",
  };
}

let cloneCounter = 0;

/**
 * Pure deep-clone helper ensuring duplicated programs never share IDs or mutate the original.
 */
export function duplicateProgramWithNewIds(
  source: Program,
  options?: {
    title?: string;
    description?: string;
    focus?: ProgramFocus | "mixed";
  }
): Program {
  cloneCounter += 1;
  const stamp = `${Date.now()}-${cloneCounter}`;
  const newProgId = `prog-${stamp}`;
  const clonedDays: ProgramDay[] = source.days.map((d, dIdx) => ({
    ...d,
    id: `day-${stamp}-${dIdx + 1}`,
    weekdays: d.weekdays ? [...d.weekdays] : undefined,
    prescriptions: sortPrescriptionsBySection(d.prescriptions).map((rx, rIdx) => ({
      ...rx,
      id: `rx-${stamp}-${dIdx + 1}-${rIdx + 1}`,
    })),
  }));

  return {
    ...source,
    id: newProgId,
    title: options?.title ?? `${source.title} (Variant)`,
    description: options?.description ?? source.description,
    focus: options?.focus ?? source.focus ?? deriveProgramFocus(clonedDays),
    days: clonedDays,
  };
}
