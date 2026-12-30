import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  atletaCheckins,
  bonoboChatMessages,
  bonoboCompanion,
  chatMessages,
  coachNotes,
  dolenciasAtleta,
  futbolistas,
  rewardTransactions,
  trainingPrograms,
  users,
  workoutSets,
} from "@/db/schema";
import {
  intensityFromSeverity,
  normalizeCheckInInjuries,
  severityFromIntensity,
} from "@/lib/injuryUtils";
import type {
  AthleteProfileUpdateInput,
  CheckInInput,
  CompanionActionInput,
  CompanionStateSyncInput,
  WorkoutSetInput,
} from "@/lib/schemas";
import { sha256Hex, type SessionPayload } from "@/lib/server/authCrypto";
import {
  deriveProgramFocus,
  encodeSetSectionInNotes,
  extractSetSectionFromNotes,
  getExerciseIdentityKey,
  isPlannedModeSet,
  isPrEligibleSet,
  isXpEligibleSet,
  stripSectionMarkerFromNotes,
} from "@/lib/programSections";
import { computeScheduledStreakDays, getMadridTodayIsoDate } from "@/lib/coachSchedule";
import {
  CURVE_VERSION,
  MAX_DAILY_NON_PR_XP,
  MAX_STREAK_FREEZE_SHIELDS,
  VERIFIED_PR_XP,
  computeSetXpForDailyIndex,
  computeWorkoutCompleteXp,
  getStreakFreezeCost,
  getWeeklyChestRequiredDays,
  legacyMaxStageForLevel,
  type EvolutionStageNum,
} from "@/lib/companionCurve";
import {
  FEED_BANANA_XP,
  MAX_DAILY_SET_REWARDS,
  computeLevelFromTotalXp,
  computeMinimumTotalXpForLevel,
  getCosmeticCost,
  maxEvolutionStageForLevel,
  mergeLevelUnlockedCosmetics,
  resolveServerRewardPolicy,
  sanitizeCosmeticEquip,
} from "@/lib/server/companionPolicy";
import {
  invalidateProgramsCache,
  readProgramsFromCache,
  writeProgramsToCacheIfFresh,
} from "@/lib/server/programCache";
import { INITIAL_PROGRAMS } from "@/lib/server/seedCatalog";
import { calculateEstimated1RM } from "@/lib/utils";
import { buildPersonalRecordsFromSets, computeQualifyingWorkoutDates } from "@/lib/workoutAnalytics";
import type {
  ActiveInjuryEntry,
  CheckIn,
  CoachNote,
  Message,
  Program,
  ProgramDay,
  WeekdayKey,
  WorkoutSet,
} from "@/types";
import { ensureExtendedBackendSchema } from "./ensureSchema";

export { ensureExtendedBackendSchema };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveUserUuidForPostgres(session: SessionPayload): Promise<string | null> {
  const db = getDb();
  if (UUID_RE.test(session.userId)) {
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);
    if (row) return row.id;
  }

  const normalizedEmail = session.email.trim().toLowerCase();
  if (normalizedEmail) {
    const [byEmail] = await db
      .select({ id: users.id })
      .from(users)
      .where(sql`LOWER(${users.email}) = ${normalizedEmail}`)
      .limit(1);
    if (byEmail) return byEmail.id;
  }

  if (session.athleteId && UUID_RE.test(session.athleteId)) {
    const [ath] = await db
      .select({ email: futbolistas.email })
      .from(futbolistas)
      .where(eq(futbolistas.id, session.athleteId))
      .limit(1);
    const athEmail = ath?.email?.trim().toLowerCase();
    if (athEmail) {
      const [byAthEmail] = await db
        .select({ id: users.id })
        .from(users)
        .where(sql`LOWER(${users.email}) = ${athEmail}`)
        .limit(1);
      if (byAthEmail) return byAthEmail.id;
    }
  }

  return null;
}

export async function resolveAthleteUuidForPostgres(
  session: SessionPayload,
  requestedAthleteId?: string | null
): Promise<{ futbolistaId: string; athleteName: string } | null> {
  const db = getDb();

  if (requestedAthleteId && UUID_RE.test(requestedAthleteId)) {
    const [row] = await db
      .select({ id: futbolistas.id, name: futbolistas.nombreCompleto })
      .from(futbolistas)
      .where(eq(futbolistas.id, requestedAthleteId))
      .limit(1);
    if (row) return { futbolistaId: row.id, athleteName: row.name };
  }

  if (requestedAthleteId) {
    const legacyMatch = requestedAthleteId.match(/^(?:ath-|usr-athlete-)(\d+)$/);
    if (legacyMatch) {
      const [row] = await db
        .select({ id: futbolistas.id, name: futbolistas.nombreCompleto })
        .from(futbolistas)
        .where(eq(futbolistas.legacySqlId, Number(legacyMatch[1])))
        .limit(1);
      if (row) return { futbolistaId: row.id, athleteName: row.name };
    }
  }

  if (session.athleteId && UUID_RE.test(session.athleteId)) {
    const [row] = await db
      .select({ id: futbolistas.id, name: futbolistas.nombreCompleto })
      .from(futbolistas)
      .where(eq(futbolistas.id, session.athleteId))
      .limit(1);
    if (row) return { futbolistaId: row.id, athleteName: row.name };
  }

  const [userRow] = await db
    .select({ futbolistaId: users.futbolistaId, nombre: users.nombre })
    .from(users)
    .where(eq(users.email, session.email.toLowerCase()))
    .limit(1);

  if (userRow?.futbolistaId) {
    return { futbolistaId: userRow.futbolistaId, athleteName: userRow.nombre };
  }

  return null;
}

export async function fetchCheckInsFromPostgres(
  session: SessionPayload,
  requestedAthleteId?: string | null
): Promise<CheckIn[]> {
  const resolved = await resolveAthleteUuidForPostgres(session, requestedAthleteId);
  if (!resolved) return [];

  const db = getDb();
  const [rows, injuryRows] = await Promise.all([
    db
      .select()
      .from(atletaCheckins)
      .where(eq(atletaCheckins.futbolistaId, resolved.futbolistaId))
      .orderBy(desc(atletaCheckins.fecha))
      .limit(30),
    db
      .select()
      .from(dolenciasAtleta)
      .where(eq(dolenciasAtleta.futbolistaId, resolved.futbolistaId))
      .orderBy(desc(dolenciasAtleta.createdAt))
      .limit(60),
  ]);

  return rows.map((row) => {
    const dayInjuries = injuryRows.filter((inj) => inj.fechaInicio === row.fecha);
    const injuryLocations =
      dayInjuries.length > 0 ? dayInjuries.map((inj) => inj.zona) : undefined;
    const summaryLocation =
      row.injuryLocation ||
      (injuryLocations && injuryLocations.length > 0
        ? injuryLocations.join(" • ")
        : undefined);
    const severity =
      (row.injurySeverity as CheckIn["injurySeverity"] | null) ||
      (dayInjuries[0] ? severityFromIntensity(dayInjuries[0].intensidad) : undefined);

    return {
      id: row.id,
      athleteId: row.futbolistaId,
      athleteName: resolved.athleteName,
      date: row.fecha,
      readinessScore: row.readinessScore,
      sorenessScore: row.sorenessScore,
      fatigueLevel: (row.fatigueLevel as CheckIn["fatigueLevel"]) || "low",
      sleepHours: Number(row.sleepHours),
      hasInjury: row.hasInjury,
      injuryLocation: summaryLocation,
      injuryLocations,
      injurySeverity: severity,
      notes: row.notes || undefined,
    };
  });
}

export async function fetchActiveInjuriesFromPostgres(
  futbolistaId: string
): Promise<ActiveInjuryEntry[]> {
  if (!UUID_RE.test(futbolistaId)) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(dolenciasAtleta)
    .where(and(eq(dolenciasAtleta.futbolistaId, futbolistaId), eq(dolenciasAtleta.resuelta, false)))
    .orderBy(desc(dolenciasAtleta.createdAt));

  return rows.map((row) => ({
    id: row.id,
    location: row.zona,
    view: row.vista === "trasero" ? "back" : "front",
    severity: severityFromIntensity(row.intensidad),
    details: row.nota || undefined,
    flaggedAt: row.fechaInicio,
  }));
}

export async function persistCheckInToPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  input: CheckInInput;
}): Promise<(CheckIn & { activeInjuries?: ActiveInjuryEntry[] }) | null> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(
    params.session,
    params.requestedAthleteId
  );
  if (!resolved) return null;

  const db = getDb();
  const todayIso = getMadridTodayIsoDate();
  const sleepStr = params.input.sleepHours.toFixed(1);

  const normalizedInjuries = normalizeCheckInInjuries(params.input);
  const summaryLoc =
    normalizedInjuries.length > 0
      ? normalizedInjuries.map((i) => i.location).join(" • ")
      : params.input.injuryLocation;
  const savedInjuryLocation = params.input.hasInjury ? summaryLoc || null : null;
  const savedInjurySeverity = params.input.hasInjury
    ? params.input.injurySeverity || normalizedInjuries[0]?.severity || null
    : null;

  const [saved] = await db
    .insert(atletaCheckins)
    .values({
      futbolistaId: resolved.futbolistaId,
      fecha: todayIso,
      readinessScore: params.input.readinessScore ?? 8,
      sorenessScore: params.input.sorenessScore ?? 1,
      fatigueLevel: params.input.fatigueLevel ?? "low",
      sleepHours: sleepStr,
      hasInjury: params.input.hasInjury,
      injuryLocation: savedInjuryLocation,
      injurySeverity: savedInjurySeverity,
      notes: params.input.notes || null,
    })
    .onConflictDoUpdate({
      target: [atletaCheckins.futbolistaId, atletaCheckins.fecha],
      set: {
        readinessScore: params.input.readinessScore ?? 8,
        sorenessScore: params.input.sorenessScore ?? 1,
        fatigueLevel: params.input.fatigueLevel ?? "low",
        sleepHours: sleepStr,
        hasInjury: params.input.hasInjury,
        injuryLocation: savedInjuryLocation,
        injurySeverity: savedInjurySeverity,
        notes: params.input.notes || null,
      },
    })
    .returning();

  if (normalizedInjuries.length > 0) {
    const existingActive = await db
      .select()
      .from(dolenciasAtleta)
      .where(
        and(
          eq(dolenciasAtleta.futbolistaId, resolved.futbolistaId),
          eq(dolenciasAtleta.resuelta, false)
        )
      );

    for (const injuryItem of normalizedInjuries) {
      const severityIntensity = intensityFromSeverity(injuryItem.severity);
      const pgVista = injuryItem.view === "back" ? "trasero" : "frontal";
      const match = existingActive.find(
        (row) => row.zona.trim().toLowerCase() === injuryItem.location.toLowerCase()
      );
      if (match) {
        await db
          .update(dolenciasAtleta)
          .set({
            intensidad: severityIntensity,
            nota: injuryItem.details || match.nota,
            vista: pgVista,
          })
          .where(eq(dolenciasAtleta.id, match.id));
      } else {
        await db.insert(dolenciasAtleta).values({
          futbolistaId: resolved.futbolistaId,
          zona: injuryItem.location.slice(0, 100),
          vista: pgVista,
          intensidad: severityIntensity,
          nota: injuryItem.details || params.input.notes || null,
          fechaInicio: todayIso,
          resuelta: false,
        });
      }
    }
  }

  const activeInjuries = await fetchActiveInjuriesFromPostgres(resolved.futbolistaId);
  await db
    .update(futbolistas)
    .set({ estatus: activeInjuries.length > 0 ? "needs_attention" : "active" })
    .where(eq(futbolistas.id, resolved.futbolistaId));

  return {
    id: saved.id,
    athleteId: saved.futbolistaId,
    athleteName: resolved.athleteName,
    date: saved.fecha,
    readinessScore: saved.readinessScore,
    sorenessScore: saved.sorenessScore,
    fatigueLevel: (saved.fatigueLevel as CheckIn["fatigueLevel"]) || "low",
    sleepHours: Number(saved.sleepHours),
    hasInjury: saved.hasInjury,
    injuryLocation: saved.injuryLocation || summaryLoc,
    injuryLocations: normalizedInjuries.map((i) => i.location),
    injuries: normalizedInjuries,
    injurySeverity:
      (saved.injurySeverity as CheckIn["injurySeverity"] | null) || params.input.injurySeverity,
    injuryNotes: params.input.injuryDetails,
    notes: saved.notes || undefined,
    activeInjuries,
  };
}

export async function resolveAthleteInjuriesInPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  injuryId?: string;
  injuryLocation?: string;
  recoverAll?: boolean;
}): Promise<{
  athleteId: string;
  recoveredCount: number;
  activeInjuries: ActiveInjuryEntry[];
} | null> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(
    params.session,
    params.requestedAthleteId
  );
  if (!resolved) return null;

  const db = getDb();
  const todayIso = getMadridTodayIsoDate();
  const existingRows = await db
    .select()
    .from(dolenciasAtleta)
    .where(
      and(
        eq(dolenciasAtleta.futbolistaId, resolved.futbolistaId),
        eq(dolenciasAtleta.resuelta, false)
      )
    );

  let targetIds: string[] = [];
  if (params.recoverAll) {
    targetIds = existingRows.map((r) => r.id);
  } else if (params.injuryId && UUID_RE.test(params.injuryId)) {
    targetIds = existingRows
      .filter((r) => r.id === params.injuryId)
      .map((r) => r.id);
  } else if (params.injuryLocation) {
    const cleanLoc = params.injuryLocation.trim().toLowerCase();
    targetIds = existingRows
      .filter((r) => r.zona.trim().toLowerCase() === cleanLoc)
      .map((r) => r.id);
  }

  if (targetIds.length > 0) {
    await db
      .update(dolenciasAtleta)
      .set({
        resuelta: true,
        fechaResolucion: todayIso,
      })
      .where(
        and(
          eq(dolenciasAtleta.futbolistaId, resolved.futbolistaId),
          inArray(dolenciasAtleta.id, targetIds)
        )
      );
  }

  const remainingActive = await fetchActiveInjuriesFromPostgres(resolved.futbolistaId);
  await db
    .update(futbolistas)
    .set({ estatus: remainingActive.length > 0 ? "needs_attention" : "active" })
    .where(eq(futbolistas.id, resolved.futbolistaId));

  return {
    athleteId: resolved.futbolistaId,
    recoveredCount: targetIds.length,
    activeInjuries: remainingActive,
  };
}

export async function persistAthleteProfileToPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  updates: AthleteProfileUpdateInput;
}): Promise<{
  id: string;
  weightKg: number;
  heightCm: number;
  age: number;
  trainingGoal: string;
  squad: string;
  status: "active" | "needs_attention" | "inactive";
  assignedProgramId: string;
  scheduledWeekdays?: WeekdayKey[];
} | null> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(
    params.session,
    params.requestedAthleteId
  );
  if (!resolved) return null;

  const patch: {
    pesoKg?: string;
    alturaCm?: number;
    edad?: number;
    trainingGoal?: string;
    squad?: string;
    estatus?: string;
    assignedProgramId?: string;
    diasSesion?: string;
  } = {};

  if (typeof params.updates.weightKg === "number" && Number.isFinite(params.updates.weightKg)) {
    patch.pesoKg = Math.max(20, Math.min(300, params.updates.weightKg)).toFixed(2);
  }
  if (typeof params.updates.heightCm === "number" && Number.isFinite(params.updates.heightCm)) {
    patch.alturaCm = Math.max(100, Math.min(250, Math.round(params.updates.heightCm)));
  }
  if (typeof params.updates.age === "number" && Number.isFinite(params.updates.age)) {
    patch.edad = Math.max(10, Math.min(120, Math.round(params.updates.age)));
  }
  if (typeof params.updates.trainingGoal === "string") {
    patch.trainingGoal = params.updates.trainingGoal.trim().slice(0, 300);
  }
  if (typeof params.updates.squad === "string" && params.updates.squad.trim().length > 0) {
    patch.squad = params.updates.squad.trim().slice(0, 60);
  }
  if (params.session.role === "coach") {
    if (params.updates.status) {
      patch.estatus = params.updates.status;
    }
    if (typeof params.updates.assignedProgramId === "string") {
      patch.assignedProgramId = params.updates.assignedProgramId.trim().slice(0, 80);
    }
    if (Array.isArray(params.updates.scheduledWeekdays)) {
      const cleanDays = Array.from(new Set(params.updates.scheduledWeekdays));
      patch.diasSesion = cleanDays.join(",");
    }
  }

  const db = getDb();
  const [updated] =
    Object.keys(patch).length > 0
      ? await db
          .update(futbolistas)
          .set(patch)
          .where(eq(futbolistas.id, resolved.futbolistaId))
          .returning()
      : await db
          .select()
          .from(futbolistas)
          .where(eq(futbolistas.id, resolved.futbolistaId))
          .limit(1);

  if (!updated) return null;
  const safeStatus: "active" | "needs_attention" | "inactive" =
    updated.estatus === "needs_attention" || updated.estatus === "inactive"
      ? updated.estatus
      : "active";
  const validWeekdays = new Set<WeekdayKey>(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
  const parsedWeekdays = updated.diasSesion
    ? updated.diasSesion
        .split(",")
        .map((d) => d.trim().toLowerCase() as WeekdayKey)
        .filter((d) => validWeekdays.has(d))
    : undefined;

  return {
    id: updated.id,
    weightKg: Number(updated.pesoKg),
    heightCm: updated.alturaCm,
    age: updated.edad,
    trainingGoal: updated.trainingGoal || "",
    squad: updated.squad,
    status: safeStatus,
    assignedProgramId: updated.assignedProgramId ?? "prog-1",
    ...(parsedWeekdays && parsedWeekdays.length > 0 ? { scheduledWeekdays: parsedWeekdays } : {}),
  };
}

export async function updateUserProfileInPostgres(params: {
  session: SessionPayload;
  name?: string;
  avatarUrl?: string;
}): Promise<{ id: string; name: string; avatarUrl?: string | null } | null> {
  await ensureExtendedBackendSchema();
  const userUuid = await resolveUserUuidForPostgres(params.session);
  if (!userUuid) return null;

  const db = getDb();
  const patch: { nombre?: string; avatarUrl?: string | null } = {};
  if (params.name && params.name.trim().length > 0) {
    patch.nombre = params.name.trim().slice(0, 120);
  }
  if (params.avatarUrl !== undefined) {
    patch.avatarUrl = params.avatarUrl;
  }

  const [updated] =
    Object.keys(patch).length > 0
      ? await db.update(users).set(patch).where(eq(users.id, userUuid)).returning()
      : await db.select().from(users).where(eq(users.id, userUuid)).limit(1);

  if (!updated) return null;

  if (patch.nombre && updated.futbolistaId) {
    await db
      .update(futbolistas)
      .set({ nombreCompleto: patch.nombre })
      .where(eq(futbolistas.id, updated.futbolistaId));
  }

  return {
    id: updated.id,
    name: updated.nombre,
    avatarUrl: updated.avatarUrl,
  };
}

function mapWorkoutRow(row: typeof workoutSets.$inferSelect): WorkoutSet {
  const section = extractSetSectionFromNotes(row.notes);
  const cleanNotes = stripSectionMarkerFromNotes(row.notes);
  return {
    id: row.id,
    athleteId: row.futbolistaId,
    exerciseId: row.exerciseId,
    exerciseName: row.exerciseName,
    ...(section ? { section } : {}),
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    setNumber: row.setNumber,
    prescribedWeightKg: row.prescribedWeightKg ? Number(row.prescribedWeightKg) : undefined,
    prescribedReps: row.prescribedReps ?? undefined,
    completedWeightKg: Number(row.completedWeightKg),
    completedReps: row.completedReps,
    completedMinutes: row.completedMinutes ? Number(row.completedMinutes) : undefined,
    completedDistanceKm: row.completedDistanceKm ? Number(row.completedDistanceKm) : undefined,
    isBodyweightOnly: row.isBodyweightOnly,
    rpe: row.rpe ? Number(row.rpe) : undefined,
    isPr: row.isPr,
    completedAt: row.completedAt.toISOString(),
  };
}

export async function persistWorkoutSetsToPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  sets: WorkoutSetInput[];
  idempotencyKey?: string;
}): Promise<WorkoutSet[] | null> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(
    params.session,
    params.requestedAthleteId
  );
  if (!resolved) return null;

  const db = getDb();
  const safeBatchPrefix = params.idempotencyKey
    ? sha256Hex(params.idempotencyKey).slice(0, 48)
    : null;

  if (safeBatchPrefix) {
    const existing = await db
      .select()
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.futbolistaId, resolved.futbolistaId),
          like(workoutSets.idempotencyKey, `${safeBatchPrefix}:%`)
        )
      )
      .orderBy(asc(workoutSets.completedAt));
    if (existing.length > 0) {
      return existing.map(mapWorkoutRow);
    }
  }

  // Determine prior best Epley 1RM per exercise identity (ignoring warm-up & activation sets)
  const priorSets = await db
    .select({
      exerciseId: workoutSets.exerciseId,
      exerciseName: workoutSets.exerciseName,
      completedWeightKg: workoutSets.completedWeightKg,
      completedReps: workoutSets.completedReps,
      isBodyweightOnly: workoutSets.isBodyweightOnly,
      notes: workoutSets.notes,
    })
    .from(workoutSets)
    .where(eq(workoutSets.futbolistaId, resolved.futbolistaId))
    .limit(500);

  const bestByExercise = new Map<string, number>();
  for (const prev of priorSets) {
    if (!isPrEligibleSet({ notes: prev.notes || undefined })) continue;
    const w = Number(prev.completedWeightKg);
    const r = prev.completedReps;
    const est = w > 0 && r > 0 ? calculateEstimated1RM(w, r) : 0;
    const key = getExerciseIdentityKey(prev);
    if (est > (bestByExercise.get(key) ?? 0)) {
      bestByExercise.set(key, est);
    }
  }

  const valuesToInsert = params.sets.map((s, idx) => {
    const completedW = s.completedWeightKg ?? s.weight ?? 0;
    const completedR = s.completedReps ?? s.reps ?? 0;
    const encodedNotes = encodeSetSectionInNotes(s.notes, s.section);
    const prEligible = isPrEligibleSet({ section: s.section, notes: encodedNotes });
    const key = getExerciseIdentityKey(s);
    const est =
      prEligible && !s.isBodyweightOnly && completedW > 0 && completedR > 0
        ? calculateEstimated1RM(completedW, completedR)
        : 0;
    const prevBest = bestByExercise.get(key) ?? 0;
    const computedIsPr =
      prEligible &&
      (Boolean(s.isPr) || (est > 0 && (prevBest === 0 || est > prevBest)));
    if (prEligible && est > prevBest) {
      bestByExercise.set(key, est);
    }

    const rowUuid = s.id && UUID_RE.test(s.id) ? s.id : crypto.randomUUID();
    return {
      id: rowUuid,
      futbolistaId: resolved.futbolistaId,
      exerciseId: s.exerciseId,
      exerciseName: s.exerciseName,
      setNumber: s.setNumber,
      prescribedWeightKg:
        s.prescribedWeightKg !== undefined ? String(s.prescribedWeightKg) : null,
      prescribedReps: s.prescribedReps !== undefined ? String(s.prescribedReps) : null,
      completedWeightKg: String(completedW),
      completedReps: completedR,
      completedMinutes: s.completedMinutes !== undefined ? String(s.completedMinutes) : null,
      completedDistanceKm:
        s.completedDistanceKm !== undefined ? String(s.completedDistanceKm) : null,
      isBodyweightOnly: Boolean(s.isBodyweightOnly),
      rpe: s.rpe !== undefined ? String(s.rpe) : null,
      isPr: computedIsPr,
      notes: encodedNotes || null,
      idempotencyKey: safeBatchPrefix ? `${safeBatchPrefix}:${idx}` : null,
    };
  });

  // Omit explicit conflict target so both PRIMARY KEY (id) and uk_workout_sets_idempotency
  // conflicts are ignored safely under concurrent retries/races.
  const inserted = await db
    .insert(workoutSets)
    .values(valuesToInsert)
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) {
    try {
      const todayIso = getMadridTodayIsoDate();
      const existingTodayRewards = await db
        .select({
          id: rewardTransactions.id,
          rewardKey: rewardTransactions.rewardKey,
          xpDelta: rewardTransactions.xpDelta,
        })
        .from(rewardTransactions)
        .where(
          and(
            eq(rewardTransactions.futbolistaId, resolved.futbolistaId),
            sql`DATE(${rewardTransactions.createdAt} AT TIME ZONE 'Europe/Madrid') = ${todayIso}`
          )
        );
      const existingSetRewardCount = existingTodayRewards.filter((r) =>
        r.rewardKey.startsWith("workout_set:")
      ).length;
      const existingNonPrXpToday = existingTodayRewards
        .filter((r) => !r.rewardKey.startsWith("pr:"))
        .reduce((sum, r) => sum + Math.max(0, r.xpDelta || 0), 0);
      let remainingNonPrXp = Math.max(0, MAX_DAILY_NON_PR_XP - existingNonPrXpToday);
      const remainingDailySlots = Math.max(
        0,
        MAX_DAILY_SET_REWARDS - existingSetRewardCount
      );
      // Done as Planned sets ([mode:planned]) grant 0 per-set XP (completion bonus only)
      const xpEligibleInserted = inserted.filter(
        (row) =>
          isXpEligibleSet({ notes: row.notes || undefined }) &&
          !isPlannedModeSet({ notes: row.notes || undefined })
      );
      const setsToReward = xpEligibleInserted.slice(0, remainingDailySlots);
      let totalGrantedXp = 0;

      if (setsToReward.length > 0 && remainingNonPrXp > 0) {
        const rewardRows = setsToReward
          .map((row, idx) => {
            const rawXp = computeSetXpForDailyIndex(existingSetRewardCount + idx);
            const cappedXp = Math.min(rawXp, remainingNonPrXp);
            remainingNonPrXp -= cappedXp;
            return cappedXp > 0
              ? {
                  futbolistaId: resolved.futbolistaId,
                  rewardKey: `workout_set:${row.id}`,
                  xpDelta: cappedXp,
                  bananasDelta: 0,
                  reason: "Logged Workout Set",
                }
              : null;
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        if (rewardRows.length > 0) {
          const rewardInserted = await db
            .insert(rewardTransactions)
            .values(rewardRows)
            .onConflictDoNothing({
              target: [rewardTransactions.futbolistaId, rewardTransactions.rewardKey],
            })
            .returning({ xpDelta: rewardTransactions.xpDelta });
          totalGrantedXp += rewardInserted.reduce((sum, r) => sum + (r.xpDelta || 0), 0);
        }
      }

      // Verified Main Set PR bonus (+40 XP once per exercise per week, only when beating prior e1RM)
      const weekBucket = todayIso.slice(0, 7);
      const weekIndex = Math.floor(new Date(`${todayIso}T12:00:00Z`).getTime() / (7 * 86_400_000));
      const prExercisesRewarded = new Set<string>();
      const prRowsToInsert = inserted
        .filter((row) => {
          if (!row.isPr || !isPrEligibleSet({ notes: row.notes || undefined })) return false;
          if (isPlannedModeSet({ notes: row.notes || undefined })) return false;
          const idKey = getExerciseIdentityKey({
            exerciseId: row.exerciseId,
            exerciseName: row.exerciseName,
          });
          if (prExercisesRewarded.has(idKey)) return false;
          // Require beating an existing recorded baseline e1RM (not first-ever set)
          const priorBest = priorSets.reduce((best, p) => {
            if (!isPrEligibleSet({ notes: p.notes || undefined }) || p.isBodyweightOnly) {
              return best;
            }
            const pKey = getExerciseIdentityKey(p);
            if (pKey !== idKey) return best;
            const pw = Number(p.completedWeightKg) || 0;
            const est =
              pw > 0 && p.completedReps > 0
                ? calculateEstimated1RM(pw, p.completedReps)
                : 0;
            return Math.max(best, est);
          }, 0);
          if (priorBest <= 0) return false;
          prExercisesRewarded.add(idKey);
          return true;
        })
        .map((row) => ({
          futbolistaId: resolved.futbolistaId,
          rewardKey: `pr:${getExerciseIdentityKey({ exerciseId: row.exerciseId, exerciseName: row.exerciseName })}:${weekBucket}-w${weekIndex}`,
          xpDelta: VERIFIED_PR_XP,
          bananasDelta: 0,
          reason: `Verified Main Set PR (${row.exerciseName})`,
        }));

      if (prRowsToInsert.length > 0) {
        const prInserted = await db
          .insert(rewardTransactions)
          .values(prRowsToInsert)
          .onConflictDoNothing({
            target: [rewardTransactions.futbolistaId, rewardTransactions.rewardKey],
          })
          .returning({ xpDelta: rewardTransactions.xpDelta });
        totalGrantedXp += prInserted.reduce((sum, r) => sum + (r.xpDelta || 0), 0);
      }

      if (totalGrantedXp > 0) {
        await adjustCompanionBalanceInDb(resolved.futbolistaId, {
          xpDelta: totalGrantedXp,
          bananasDelta: 0,
          dailyXpDelta: totalGrantedXp,
        });
      }
    } catch {
      // Never block workout persistence if reward ledger update encounters a transient error
    }
  }

  if (inserted.length === valuesToInsert.length) {
    return inserted.map(mapWorkoutRow);
  }

  // Concurrent race or replay occurred: fetch canonical persisted rows from Postgres
  const candidateIds = valuesToInsert.map((v) => v.id);
  const canonical = await db
    .select()
    .from(workoutSets)
    .where(
      and(
        eq(workoutSets.futbolistaId, resolved.futbolistaId),
        safeBatchPrefix
          ? or(
              inArray(workoutSets.id, candidateIds),
              like(workoutSets.idempotencyKey, `${safeBatchPrefix}:%`)
            )
          : inArray(workoutSets.id, candidateIds)
      )
    )
    .orderBy(asc(workoutSets.completedAt));

  return canonical.map(mapWorkoutRow);
}

export interface ServerCompanionStateSnapshot {
  level: number;
  xp: number;
  xpToNextLevel: number;
  totalXp: number;
  stage: string;
  bananaInventory: number;
  streakFreezeCount: number;
  snacksFedToday: number;
  dailyXpToday: number;
  hasHydratedToday: boolean;
  claimedBonusChestWeek?: string;
  unlockedHeadwear: string[];
  unlockedProps: string[];
  unlockedThemes: string[];
  equippedHeadwear: string;
  equippedProp: string;
  theme: string;
  grandfatheredStage?: EvolutionStageNum;
  curveVersion?: number;
  season1Og?: boolean;
}

export interface UndoWorkoutResult {
  deletedCount: number;
  deletedIds: string[];
  idempotentReplay: boolean;
  reversedXp: number;
  companion: ServerCompanionStateSnapshot | null;
  telemetry: {
    totalWorkoutsCompleted: number;
    currentStreakDays: number;
    adherencePercentage: number;
    recentPrCount: number;
    lastWorkoutDate: string;
  } | null;
}

function recomputeTelemetryFromWorkoutRows(rows: typeof workoutSets.$inferSelect[]) {
  const mapped = rows.map(mapWorkoutRow);
  const distinctDates = computeQualifyingWorkoutDates(mapped);
  const totalWorkoutsCompleted = distinctDates.length;
  const lastWorkoutDate =
    totalWorkoutsCompleted > 0 ? distinctDates[totalWorkoutsCompleted - 1] : "";
  const computedPrs = buildPersonalRecordsFromSets(mapped).length;
  const flaggedPrs = mapped.filter((s) => Boolean(s.isPr)).length;
  const recentPrCount = Math.max(flaggedPrs, computedPrs);

  let currentStreakDays = totalWorkoutsCompleted > 0 ? 1 : 0;
  for (let i = distinctDates.length - 1; i > 0; i--) {
    const cur = new Date(`${distinctDates[i]}T00:00:00Z`).getTime();
    const prev = new Date(`${distinctDates[i - 1]}T00:00:00Z`).getTime();
    const gapDays = Math.round((cur - prev) / 86_400_000);
    if (gapDays <= 2) {
      currentStreakDays += 1;
    } else {
      break;
    }
  }
  const adherencePercentage = Math.min(100, Math.round((totalWorkoutsCompleted / 3) * 100));

  return {
    totalWorkoutsCompleted,
    currentStreakDays,
    adherencePercentage,
    recentPrCount,
    lastWorkoutDate,
  };
}

export async function deleteWorkoutSetsFromPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  setIds: string[];
}): Promise<UndoWorkoutResult> {
  await ensureExtendedBackendSchema();
  const validUuids = Array.from(new Set(params.setIds.filter((id) => UUID_RE.test(id))));
  if (validUuids.length === 0) {
    return {
      deletedCount: 0,
      deletedIds: [],
      idempotentReplay: true,
      reversedXp: 0,
      companion: null,
      telemetry: null,
    };
  }

  const resolved = await resolveAthleteUuidForPostgres(
    params.session,
    params.requestedAthleteId
  );
  if (!resolved) {
    return {
      deletedCount: 0,
      deletedIds: [],
      idempotentReplay: true,
      reversedXp: 0,
      companion: null,
      telemetry: null,
    };
  }

  const db = getDb();
  const deleted = await db
    .delete(workoutSets)
    .where(
      and(
        eq(workoutSets.futbolistaId, resolved.futbolistaId),
        inArray(workoutSets.id, validUuids)
      )
    )
    .returning({ id: workoutSets.id });

  const deletedIds = deleted.map((r) => r.id);
  let reversedXp = 0;
  let companionSnapshot: ServerCompanionStateSnapshot | null = null;

  if (deletedIds.length > 0) {
    const rewardKeys = deletedIds.map((id) => `workout_set:${id}`);
    // Atomic DELETE ... RETURNING guarantees repeated undos cannot double-subtract XP
    const removedRewards = await db
      .delete(rewardTransactions)
      .where(
        and(
          eq(rewardTransactions.futbolistaId, resolved.futbolistaId),
          inArray(rewardTransactions.rewardKey, rewardKeys)
        )
      )
      .returning({
        xpDelta: rewardTransactions.xpDelta,
        bananasDelta: rewardTransactions.bananasDelta,
      });

    reversedXp = removedRewards.reduce((sum, r) => sum + (r.xpDelta || 0), 0);
    const reversedBananas = removedRewards.reduce((sum, r) => sum + (r.bananasDelta || 0), 0);

    if (reversedXp > 0 || reversedBananas > 0) {
      companionSnapshot = await adjustCompanionBalanceInDb(resolved.futbolistaId, {
        xpDelta: -reversedXp,
        bananasDelta: -reversedBananas,
        dailyXpDelta: -reversedXp,
      });
    } else {
      const existingComp = await ensureCompanionRowInDb(resolved.futbolistaId);
      companionSnapshot = existingComp ? formatCompanionSnapshot(existingComp) : null;
    }
  }

  const remainingRows = await db
    .select()
    .from(workoutSets)
    .where(eq(workoutSets.futbolistaId, resolved.futbolistaId))
    .orderBy(asc(workoutSets.completedAt))
    .limit(400);

  return {
    deletedCount: deletedIds.length,
    deletedIds,
    idempotentReplay: deletedIds.length === 0,
    reversedXp,
    companion: companionSnapshot,
    telemetry: recomputeTelemetryFromWorkoutRows(remainingRows),
  };
}

export async function fetchRecentWorkoutSetsFromPostgres(
  futbolistaId: string,
  limit = 150
): Promise<WorkoutSet[]> {
  if (!UUID_RE.test(futbolistaId)) return [];
  await ensureExtendedBackendSchema();
  const db = getDb();
  const rows = await db
    .select()
    .from(workoutSets)
    .where(eq(workoutSets.futbolistaId, futbolistaId))
    .orderBy(desc(workoutSets.completedAt))
    .limit(limit);
  return rows.reverse().map(mapWorkoutRow);
}

export async function fetchAllRecentWorkoutSetsFromPostgres(
  limit = 400,
  scopedAthleteIds?: string[]
): Promise<WorkoutSet[]> {
  if (scopedAthleteIds && scopedAthleteIds.length === 0) return [];
  await ensureExtendedBackendSchema();
  const db = getDb();
  const validIds = scopedAthleteIds?.filter((id) => UUID_RE.test(id));
  if (scopedAthleteIds && (!validIds || validIds.length === 0)) return [];

  const query = db
    .select()
    .from(workoutSets)
    .orderBy(desc(workoutSets.completedAt))
    .limit(limit);

  const rows = validIds
    ? await db
        .select()
        .from(workoutSets)
        .where(inArray(workoutSets.futbolistaId, validIds))
        .orderBy(desc(workoutSets.completedAt))
        .limit(limit)
    : await query;

  return rows.reverse().map(mapWorkoutRow);
}

function mapChatRowForPerspective(
  row: typeof chatMessages.$inferSelect,
  session: SessionPayload,
  athleteUserId?: string
): Message {
  const isCoachSender = row.senderRole === "coach";
  if (session.role === "coach") {
    return {
      id: row.id,
      conversationId: `conv-${row.futbolistaId}`,
      senderId: isCoachSender ? session.userId : row.futbolistaId,
      senderName: row.senderName,
      senderRole: isCoachSender ? "coach" : "athlete",
      recipientId: isCoachSender ? row.futbolistaId : session.userId,
      content: row.content,
      timestamp: row.createdAt.toISOString().replace("T", " ").substring(0, 16),
      isRead: row.isRead,
    };
  }

  const selfId = athleteUserId || session.userId;
  return {
    id: row.id,
    conversationId: `conv-${row.futbolistaId}`,
    senderId: isCoachSender ? "usr-coach-1" : selfId,
    senderName: row.senderName,
    senderRole: isCoachSender ? "coach" : "athlete",
    recipientId: isCoachSender ? selfId : "usr-coach-1",
    content: row.content,
    timestamp: row.createdAt.toISOString().replace("T", " ").substring(0, 16),
    isRead: row.isRead,
  };
}

export async function persistChatMessageToPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  content: string;
  isNudge?: boolean;
}): Promise<Message | null> {
  await ensureExtendedBackendSchema();
  const targetAthleteId =
    params.session.role === "athlete" ? undefined : params.requestedAthleteId;
  const resolved = await resolveAthleteUuidForPostgres(params.session, targetAthleteId);
  if (!resolved) return null;

  const senderUuid = await resolveUserUuidForPostgres(params.session);
  const db = getDb();
  const [inserted] = await db
    .insert(chatMessages)
    .values({
      futbolistaId: resolved.futbolistaId,
      senderUserId: senderUuid,
      senderRole: params.session.role === "coach" ? "coach" : "athlete",
      senderName: params.session.name,
      content: params.content,
      isNudge: Boolean(params.isNudge),
      isRead: false,
    })
    .returning();

  return mapChatRowForPerspective(inserted, params.session, params.session.userId);
}

export async function fetchChatMessagesFromPostgres(
  session: SessionPayload,
  athleteFutbolistaId?: string,
  scopedRosterIds?: string[]
): Promise<Message[]> {
  await ensureExtendedBackendSchema();
  const db = getDb();

  if (session.role === "coach") {
    const validIds = scopedRosterIds?.filter((id) => UUID_RE.test(id));
    if (scopedRosterIds && (!validIds || validIds.length === 0)) return [];

    const rows = validIds
      ? await db
          .select()
          .from(chatMessages)
          .where(inArray(chatMessages.futbolistaId, validIds))
          .orderBy(desc(chatMessages.createdAt))
          .limit(250)
      : await db
          .select()
          .from(chatMessages)
          .orderBy(desc(chatMessages.createdAt))
          .limit(250);
    return rows.reverse().map((r) => mapChatRowForPerspective(r, session));
  }

  if (session.role === "athlete") {
    const resolvedId =
      athleteFutbolistaId && UUID_RE.test(athleteFutbolistaId)
        ? athleteFutbolistaId
        : (await resolveAthleteUuidForPostgres(session))?.futbolistaId;
    if (!resolvedId) return [];

    const rows = await db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.futbolistaId, resolvedId))
      .orderBy(desc(chatMessages.createdAt))
      .limit(120);
    return rows.reverse().map((r) => mapChatRowForPerspective(r, session, session.userId));
  }

  return [];
}

/**
 * Marks unread incoming messages as read in Postgres scoped by reader role:
 * - Athletes mark messages sent by Coach (`senderRole === "coach"`) as read.
 * - Coach Emilio marks messages sent by the targeted athlete (`senderRole === "athlete"`) as read.
 */
export async function markChatMessagesReadInPostgres(params: {
  session: SessionPayload;
  athleteId?: string;
}): Promise<number> {
  await ensureExtendedBackendSchema();
  const targetAthleteId =
    params.session.role === "athlete" ? undefined : params.athleteId;
  const resolved = await resolveAthleteUuidForPostgres(params.session, targetAthleteId);
  if (!resolved) return 0;

  const expectedSenderRole = params.session.role === "coach" ? "athlete" : "coach";
  const db = getDb();
  const updated = await db
    .update(chatMessages)
    .set({ isRead: true })
    .where(
      and(
        eq(chatMessages.futbolistaId, resolved.futbolistaId),
        eq(chatMessages.senderRole, expectedSenderRole),
        eq(chatMessages.isRead, false)
      )
    )
    .returning({ id: chatMessages.id });

  return updated.length;
}

export async function persistCoachNoteToPostgres(params: {
  session: SessionPayload;
  athleteId: string;
  content: string;
  isPrivate: boolean;
}): Promise<CoachNote | null> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(params.session, params.athleteId);
  if (!resolved) return null;

  const coachUuid = await resolveUserUuidForPostgres(params.session);
  const db = getDb();
  const [inserted] = await db
    .insert(coachNotes)
    .values({
      futbolistaId: resolved.futbolistaId,
      coachUserId: coachUuid,
      authorName: params.session.name,
      content: params.content,
      isPrivate: params.isPrivate,
    })
    .returning();

  return {
    id: inserted.id,
    athleteId: inserted.futbolistaId,
    coachId: params.session.userId,
    authorName: inserted.authorName,
    content: inserted.content,
    isPrivate: inserted.isPrivate,
    createdAt: inserted.createdAt.toISOString(),
  };
}

export async function fetchCoachNotesFromPostgres(
  session: SessionPayload,
  athleteFutbolistaId?: string,
  scopedRosterIds?: string[]
): Promise<CoachNote[]> {
  await ensureExtendedBackendSchema();
  const db = getDb();

  if (session.role === "coach") {
    const validIds = scopedRosterIds?.filter((id) => UUID_RE.test(id));
    if (scopedRosterIds && (!validIds || validIds.length === 0)) return [];

    const rows = validIds
      ? await db
          .select()
          .from(coachNotes)
          .where(inArray(coachNotes.futbolistaId, validIds))
          .orderBy(desc(coachNotes.createdAt))
          .limit(200)
      : await db
          .select()
          .from(coachNotes)
          .orderBy(desc(coachNotes.createdAt))
          .limit(200);
    return rows.map((r) => ({
      id: r.id,
      athleteId: r.futbolistaId,
      coachId: r.coachUserId || session.userId,
      authorName: r.authorName,
      content: r.content,
      isPrivate: r.isPrivate,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  if (session.role === "athlete") {
    const resolvedId =
      athleteFutbolistaId && UUID_RE.test(athleteFutbolistaId)
        ? athleteFutbolistaId
        : (await resolveAthleteUuidForPostgres(session))?.futbolistaId;
    if (!resolvedId) return [];

    const rows = await db
      .select()
      .from(coachNotes)
      .where(
        and(eq(coachNotes.futbolistaId, resolvedId), eq(coachNotes.isPrivate, false))
      )
      .orderBy(desc(coachNotes.createdAt))
      .limit(60);
    return rows.map((r) => ({
      id: r.id,
      athleteId: r.futbolistaId,
      coachId: r.coachUserId || "usr-coach-1",
      authorName: r.authorName,
      content: r.content,
      isPrivate: r.isPrivate,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  return [];
}

export async function fetchProgramsFromPostgres(): Promise<Program[]> {
  const cached = await readProgramsFromCache();
  if (cached.status === "hit" && cached.programs) {
    return cached.programs;
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  let rows = await db
    .select({
      id: trainingPrograms.id,
      coachId: trainingPrograms.coachId,
      coachName: trainingPrograms.coachName,
      title: trainingPrograms.title,
      description: trainingPrograms.description,
      targetWeeks: trainingPrograms.targetWeeks,
      level: trainingPrograms.level,
      days: trainingPrograms.days,
    })
    .from(trainingPrograms)
    .orderBy(asc(trainingPrograms.createdAt));

  if (rows.length === 0) {
    const base = INITIAL_PROGRAMS[0];
    await db
      .insert(trainingPrograms)
      .values({
        id: base.id,
        coachId: base.coachId,
        coachName: base.coachName,
        title: base.title,
        description: base.description,
        targetWeeks: base.targetWeeks,
        level: base.level,
        days: base.days,
      })
      .onConflictDoNothing({ target: trainingPrograms.id });

    rows = await db
      .select({
        id: trainingPrograms.id,
        coachId: trainingPrograms.coachId,
        coachName: trainingPrograms.coachName,
        title: trainingPrograms.title,
        description: trainingPrograms.description,
        targetWeeks: trainingPrograms.targetWeeks,
        level: trainingPrograms.level,
        days: trainingPrograms.days,
      })
      .from(trainingPrograms)
      .orderBy(asc(trainingPrograms.createdAt));
  }

  const mapped: Program[] = rows.map((r) => {
    const days = Array.isArray(r.days) ? (r.days as ProgramDay[]) : [];
    return {
      id: r.id,
      coachId: r.coachId,
      coachName: r.coachName,
      title: r.title,
      description: r.description,
      targetWeeks: r.targetWeeks,
      level:
        r.level === "beginner" || r.level === "advanced" ? r.level : "intermediate",
      focus: deriveProgramFocus(days),
      days,
    };
  });

  await writeProgramsToCacheIfFresh(cached.readVersion, mapped);
  return mapped;
}

function mapSavedProgramRow(
  saved: typeof trainingPrograms.$inferSelect,
  explicitFocus?: Program["focus"]
): Program {
  const savedDays = Array.isArray(saved.days) ? (saved.days as ProgramDay[]) : [];
  return {
    id: saved.id,
    coachId: saved.coachId,
    coachName: saved.coachName,
    title: saved.title,
    description: saved.description,
    targetWeeks: saved.targetWeeks,
    level:
      saved.level === "beginner" || saved.level === "advanced"
        ? saved.level
        : "intermediate",
    focus: explicitFocus ?? deriveProgramFocus(savedDays),
    days: savedDays,
  };
}

/**
 * Insert-only program creation: returns null if the program ID already exists
 * so callers can respond with 409 Conflict instead of silently overwriting.
 */
export async function insertProgramInPostgres(program: Program): Promise<Program | null> {
  await ensureExtendedBackendSchema();
  const db = getDb();
  const [saved] = await db
    .insert(trainingPrograms)
    .values({
      id: program.id,
      coachId: program.coachId,
      coachName: program.coachName,
      title: program.title,
      description: program.description,
      targetWeeks: program.targetWeeks,
      level: program.level,
      days: program.days,
      updatedAt: new Date(),
    })
    .onConflictDoNothing({ target: trainingPrograms.id })
    .returning();

  if (!saved) return null;
  await invalidateProgramsCache();
  return mapSavedProgramRow(saved, program.focus);
}

/**
 * Owner-scoped update: refuses to overwrite programs belonging to another coach.
 */
export async function updateProgramInPostgres(
  program: Program,
  coachId: string
): Promise<Program | null> {
  await ensureExtendedBackendSchema();
  const db = getDb();
  const [saved] = await db
    .update(trainingPrograms)
    .set({
      title: program.title,
      description: program.description,
      targetWeeks: program.targetWeeks,
      level: program.level,
      days: program.days,
      updatedAt: new Date(),
    })
    .where(and(eq(trainingPrograms.id, program.id), eq(trainingPrograms.coachId, coachId)))
    .returning();

  if (!saved) return null;
  await invalidateProgramsCache();
  return mapSavedProgramRow(saved, program.focus);
}

export async function upsertProgramInPostgres(program: Program): Promise<Program> {
  await ensureExtendedBackendSchema();
  const db = getDb();
  const [saved] = await db
    .insert(trainingPrograms)
    .values({
      id: program.id,
      coachId: program.coachId,
      coachName: program.coachName,
      title: program.title,
      description: program.description,
      targetWeeks: program.targetWeeks,
      level: program.level,
      days: program.days,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: trainingPrograms.id,
      set: {
        title: program.title,
        description: program.description,
        targetWeeks: program.targetWeeks,
        level: program.level,
        days: program.days,
        updatedAt: new Date(),
      },
    })
    .returning();

  await invalidateProgramsCache();
  return mapSavedProgramRow(saved, program.focus);
}

export async function deleteProgramFromPostgres(
  programId: string,
  coachId?: string
): Promise<boolean> {
  await ensureExtendedBackendSchema();
  const db = getDb();
  const whereClause = coachId
    ? and(eq(trainingPrograms.id, programId), eq(trainingPrograms.coachId, coachId))
    : eq(trainingPrograms.id, programId);
  const deleted = await db
    .delete(trainingPrograms)
    .where(whereClause)
    .returning({ id: trainingPrograms.id });
  if (deleted.length > 0) {
    await invalidateProgramsCache();
  }
  return deleted.length > 0;
}

export interface PersistedBonoboChatItem {
  id: string;
  sender: "user" | "bonobo";
  text: string;
  nlpResult?: Record<string, unknown> | null;
  confirmed: boolean;
  rejected: boolean;
  source?: string | null;
  timestamp: string;
}

export async function fetchBonoboChatHistoryFromPostgres(
  session: SessionPayload,
  limit = 60
): Promise<PersistedBonoboChatItem[]> {
  await ensureExtendedBackendSchema();
  const userUuid = await resolveUserUuidForPostgres(session);
  if (!userUuid) return [];

  const db = getDb();
  const rows = await db
    .select()
    .from(bonoboChatMessages)
    .where(eq(bonoboChatMessages.userId, userUuid))
    .orderBy(desc(bonoboChatMessages.createdAt))
    .limit(limit);

  return rows.reverse().map((r) => ({
    id: r.id,
    sender: r.sender === "user" ? "user" : "bonobo",
    text: r.text,
    nlpResult: (r.nlpResult as Record<string, unknown> | null) ?? null,
    confirmed: r.confirmed,
    rejected: r.rejected,
    source: r.source,
    timestamp: r.createdAt.toISOString(),
  }));
}

export async function countBonoboUserMessagesTodayInPostgres(
  session: SessionPayload,
  dateIso: string = getMadridTodayIsoDate()
): Promise<number> {
  await ensureExtendedBackendSchema();
  const userUuid = await resolveUserUuidForPostgres(session);
  if (!userUuid) return 0;

  const db = getDb();
  const [row] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(bonoboChatMessages)
    .where(
      and(
        eq(bonoboChatMessages.userId, userUuid),
        eq(bonoboChatMessages.sender, "user"),
        sql`(${bonoboChatMessages.createdAt} AT TIME ZONE 'Europe/Madrid')::date = ${dateIso}::date`
      )
    );
  return Number(row?.count ?? 0);
}

export async function appendBonoboChatTurnToPostgres(params: {
  session: SessionPayload;
  userText: string;
  bonoboReply: string;
  nlpResult?: Record<string, unknown> | null;
  source: string;
}): Promise<{ userMessageId: string; replyMessageId: string } | null> {
  await ensureExtendedBackendSchema();
  const userUuid = await resolveUserUuidForPostgres(params.session);
  if (!userUuid) return null;

  const db = getDb();
  const now = new Date();
  const replyTime = new Date(now.getTime() + 10);
  const safeSource = (params.source || "local_nlp").slice(0, 30);

  const [userMsg] = await db
    .insert(bonoboChatMessages)
    .values({
      userId: userUuid,
      sender: "user",
      text: params.userText,
      confirmed: false,
      rejected: false,
      createdAt: now,
    })
    .returning({ id: bonoboChatMessages.id });

  const [botMsg] = await db
    .insert(bonoboChatMessages)
    .values({
      userId: userUuid,
      sender: "bonobo",
      text: params.bonoboReply,
      nlpResult: params.nlpResult ?? null,
      confirmed: false,
      rejected: false,
      source: safeSource,
      createdAt: replyTime,
    })
    .returning({ id: bonoboChatMessages.id });

  return {
    userMessageId: userMsg.id,
    replyMessageId: botMsg.id,
  };
}

export async function updateBonoboChatMessageStatusInPostgres(params: {
  session: SessionPayload;
  messageId: string;
  confirmed?: boolean;
  rejected?: boolean;
}): Promise<boolean> {
  if (!UUID_RE.test(params.messageId)) return false;
  await ensureExtendedBackendSchema();
  const userUuid = await resolveUserUuidForPostgres(params.session);
  if (!userUuid) return false;

  const db = getDb();
  const patch: { confirmed?: boolean; rejected?: boolean } = {};
  if (params.confirmed !== undefined) patch.confirmed = params.confirmed;
  if (params.rejected !== undefined) patch.rejected = params.rejected;
  if (Object.keys(patch).length === 0) return false;

  const updated = await db
    .update(bonoboChatMessages)
    .set(patch)
    .where(
      and(
        eq(bonoboChatMessages.id, params.messageId),
        eq(bonoboChatMessages.userId, userUuid)
      )
    )
    .returning({ id: bonoboChatMessages.id });

  return updated.length > 0;
}

function formatCompanionSnapshot(
  row: typeof bonoboCompanion.$inferSelect
): ServerCompanionStateSnapshot {
  const extra =
    row.extraState && typeof row.extraState === "object"
      ? (row.extraState as Record<string, unknown>)
      : {};
  const todayIso = getMadridTodayIsoDate();
  const isLegacyRow = extra.curveVersion !== CURVE_VERSION && (row.nivel > 1 || row.xp > 0);
  const grandfatheredStage = Math.max(
    isLegacyRow ? legacyMaxStageForLevel(row.nivel) : 1,
    typeof extra.grandfatheredStage === "number" ? extra.grandfatheredStage : 1
  ) as EvolutionStageNum;
  const minTotalFromRow = computeMinimumTotalXpForLevel(row.nivel, row.xp);
  const rawTotalXp =
    !isLegacyRow && typeof extra.totalXp === "number" && Number.isFinite(extra.totalXp)
      ? Math.max(minTotalFromRow, extra.totalXp)
      : minTotalFromRow;
  const computed = computeLevelFromTotalXp(rawTotalXp);
  const unlocks = mergeLevelUnlockedCosmetics(
    computed.level,
    Array.isArray(extra.unlockedHeadwear) ? (extra.unlockedHeadwear as string[]) : [],
    Array.isArray(extra.unlockedProps) ? (extra.unlockedProps as string[]) : [],
    Array.isArray(extra.unlockedThemes) ? (extra.unlockedThemes as string[]) : []
  );
  const lastFedDate = typeof extra.lastFedDate === "string" ? extra.lastFedDate : "";
  const isSameDay = lastFedDate === todayIso;

  return {
    level: computed.level,
    xp: computed.xp,
    xpToNextLevel: computed.xpToNextLevel,
    totalXp: computed.totalXp,
    stage: computed.stage,
    grandfatheredStage,
    curveVersion: CURVE_VERSION,
    season1Og: Boolean(extra.season1Og || isLegacyRow),
    bananaInventory: Math.max(0, row.platanos),
    streakFreezeCount: Math.max(0, row.rachaEscudos),
    snacksFedToday: isSameDay && typeof extra.snacksFedToday === "number" ? Math.max(0, extra.snacksFedToday) : 0,
    dailyXpToday: isSameDay && typeof extra.dailyXpToday === "number" ? Math.max(0, extra.dailyXpToday) : 0,
    hasHydratedToday: row.hidratadoFecha === todayIso,
    ...(typeof extra.claimedBonusChestWeek === "string"
      ? { claimedBonusChestWeek: extra.claimedBonusChestWeek }
      : {}),
    unlockedHeadwear: unlocks.unlockedHeadwear,
    unlockedProps: unlocks.unlockedProps,
    unlockedThemes: unlocks.unlockedThemes,
    equippedHeadwear: sanitizeCosmeticEquip(
      typeof extra.equippedHeadwear === "string" ? extra.equippedHeadwear : undefined,
      unlocks.unlockedHeadwear,
      "red_headband"
    ),
    equippedProp: sanitizeCosmeticEquip(
      typeof extra.equippedProp === "string" ? extra.equippedProp : undefined,
      unlocks.unlockedProps,
      "tiny_dumbbell"
    ),
    theme: sanitizeCosmeticEquip(
      typeof extra.theme === "string" ? extra.theme : undefined,
      unlocks.unlockedThemes,
      "jungle"
    ),
  };
}

async function ensureCompanionRowInDb(
  futbolistaId: string
): Promise<typeof bonoboCompanion.$inferSelect | null> {
  const db = getDb();
  await db
    .insert(bonoboCompanion)
    .values({
      futbolistaId,
      nombre: "Barnaby",
      nivel: 1,
      xp: 0,
      platanos: 0,
      fase: "Rookie",
      rachaEscudos: 0,
    })
    .onConflictDoNothing({ target: bonoboCompanion.futbolistaId });

  const [row] = await db
    .select()
    .from(bonoboCompanion)
    .where(eq(bonoboCompanion.futbolistaId, futbolistaId))
    .limit(1);

  return row ?? null;
}

async function adjustCompanionBalanceInDb(
  futbolistaId: string,
  delta: {
    xpDelta: number;
    bananasDelta: number;
    dailyXpDelta?: number;
    extraPatch?: Record<string, unknown>;
    hydratedDate?: string;
    skipBananaIncrement?: boolean;
  }
): Promise<ServerCompanionStateSnapshot | null> {
  const db = getDb();
  const row = await ensureCompanionRowInDb(futbolistaId);
  if (!row) return null;

  const prevExtra =
    row.extraState && typeof row.extraState === "object"
      ? (row.extraState as Record<string, unknown>)
      : {};
  const todayIso = getMadridTodayIsoDate();
  const isSameDay = prevExtra.lastFedDate === todayIso;
  const isLegacyRow = prevExtra.curveVersion !== CURVE_VERSION && (row.nivel > 1 || row.xp > 0);
  const grandfatheredStage = Math.max(
    isLegacyRow ? legacyMaxStageForLevel(row.nivel) : 1,
    typeof prevExtra.grandfatheredStage === "number" ? prevExtra.grandfatheredStage : 1
  ) as EvolutionStageNum;
  const minTotalFromRow = computeMinimumTotalXpForLevel(row.nivel, row.xp);
  const prevTotalXp =
    !isLegacyRow && typeof prevExtra.totalXp === "number" && Number.isFinite(prevExtra.totalXp)
      ? Math.max(minTotalFromRow, prevExtra.totalXp)
      : minTotalFromRow;
  const computed = computeLevelFromTotalXp(prevTotalXp + delta.xpDelta);
  const unlocks = mergeLevelUnlockedCosmetics(
    computed.level,
    Array.isArray(prevExtra.unlockedHeadwear) ? (prevExtra.unlockedHeadwear as string[]) : [],
    Array.isArray(prevExtra.unlockedProps) ? (prevExtra.unlockedProps as string[]) : [],
    Array.isArray(prevExtra.unlockedThemes) ? (prevExtra.unlockedThemes as string[]) : []
  );
  const prevDailyXp =
    isSameDay && typeof prevExtra.dailyXpToday === "number" ? prevExtra.dailyXpToday : 0;
  const nextDailyXp = Math.max(0, prevDailyXp + (delta.dailyXpDelta ?? 0));
  const prevTotalBananas =
    typeof prevExtra.totalBananasEarned === "number" ? prevExtra.totalBananasEarned : row.platanos;
  const nextTotalBananas =
    delta.bananasDelta > 0 ? prevTotalBananas + delta.bananasDelta : prevTotalBananas;

  const nextExtra: Record<string, unknown> = {
    ...prevExtra,
    ...delta.extraPatch,
    xpToNextLevel: computed.xpToNextLevel,
    totalXp: computed.totalXp,
    totalBananasEarned: nextTotalBananas,
    dailyXpToday: nextDailyXp,
    lastFedDate: todayIso,
    curveVersion: CURVE_VERSION,
    grandfatheredStage,
    season1Og: Boolean(prevExtra.season1Og || isLegacyRow),
    unlockedHeadwear: unlocks.unlockedHeadwear,
    unlockedProps: unlocks.unlockedProps,
    unlockedThemes: unlocks.unlockedThemes,
  };

  const [updated] = await db
    .update(bonoboCompanion)
    .set({
      nivel: computed.level,
      xp: computed.xp,
      ...(delta.skipBananaIncrement
        ? {}
        : { platanos: sql`GREATEST(0, ${bonoboCompanion.platanos} + ${delta.bananasDelta})` }),
      fase: computed.stage,
      ...(delta.hydratedDate ? { hidratadoFecha: delta.hydratedDate } : {}),
      extraState: nextExtra,
      updatedAt: new Date(),
    })
    .where(eq(bonoboCompanion.futbolistaId, futbolistaId))
    .returning();

  return updated ? formatCompanionSnapshot(updated) : null;
}

/**
 * Persists strictly non-economic companion cosmetic/display preferences.
 * Browser-supplied XP, levels, bananas, shields, unlocks, and dates are ignored.
 */
export async function upsertCompanionStateInPostgres(params: {
  session: SessionPayload;
  state: CompanionStateSyncInput;
}): Promise<{ persisted: boolean; companion: ServerCompanionStateSnapshot | null }> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(params.session);
  if (!resolved) return { persisted: false, companion: null };

  const existing = await ensureCompanionRowInDb(resolved.futbolistaId);
  if (!existing) return { persisted: false, companion: null };

  const currentSnapshot = formatCompanionSnapshot(existing);
  const prevExtra =
    existing.extraState && typeof existing.extraState === "object"
      ? (existing.extraState as Record<string, unknown>)
      : {};
  const maxStage = maxEvolutionStageForLevel(
    currentSnapshot.level,
    undefined,
    currentSnapshot.grandfatheredStage
  );
  const requestedForm = params.state.selectedForm;
  const safeSelectedForm =
    requestedForm === "auto" || (typeof requestedForm === "number" && requestedForm <= maxStage)
      ? requestedForm
      : prevExtra.selectedForm ?? "auto";

  const nextExtra: Record<string, unknown> = {
    ...prevExtra,
    xpToNextLevel: currentSnapshot.xpToNextLevel,
    totalXp: currentSnapshot.totalXp,
    mood: params.state.mood ?? (typeof prevExtra.mood === "string" ? prevExtra.mood : "happy"),
    mode: params.state.mode ?? (prevExtra.mode === "pro_minimalist" ? "pro_minimalist" : "gamified"),
    theme: sanitizeCosmeticEquip(
      params.state.theme,
      currentSnapshot.unlockedThemes,
      currentSnapshot.theme
    ),
    equippedHeadwear: sanitizeCosmeticEquip(
      params.state.equippedHeadwear,
      currentSnapshot.unlockedHeadwear,
      currentSnapshot.equippedHeadwear
    ),
    equippedProp: sanitizeCosmeticEquip(
      params.state.equippedProp,
      currentSnapshot.unlockedProps,
      currentSnapshot.equippedProp
    ),
    unlockedHeadwear: currentSnapshot.unlockedHeadwear,
    unlockedProps: currentSnapshot.unlockedProps,
    unlockedThemes: currentSnapshot.unlockedThemes,
    selectedForm: safeSelectedForm,
  };

  const db = getDb();
  const [updated] = await db
    .update(bonoboCompanion)
    .set({
      nombre: params.state.name || existing.nombre || "Barnaby",
      extraState: nextExtra,
      updatedAt: new Date(),
    })
    .where(eq(bonoboCompanion.futbolistaId, resolved.futbolistaId))
    .returning();

  return {
    persisted: Boolean(updated),
    companion: updated ? formatCompanionSnapshot(updated) : currentSnapshot,
  };
}

export interface CompanionActionResult {
  ok: boolean;
  code: string;
  message: string;
  companion: ServerCompanionStateSnapshot | null;
}

/**
 * Performs server-authoritative banana spending (`feed_banana`, `buy_streak_freeze`, `unlock_cosmetic`)
 * using atomic conditional SQL updates (`WHERE platanos >= cost`) so balances can never go negative
 * or be forged by the browser.
 */
export async function applyCompanionActionInPostgres(params: {
  session: SessionPayload;
  input: CompanionActionInput;
}): Promise<CompanionActionResult> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(params.session);
  if (!resolved) {
    return { ok: false, code: "ATHLETE_NOT_FOUND", message: "Athlete companion profile not found.", companion: null };
  }

  const db = getDb();
  const existing = await ensureCompanionRowInDb(resolved.futbolistaId);
  if (!existing) {
    return { ok: false, code: "ATHLETE_NOT_FOUND", message: "Athlete companion profile not found.", companion: null };
  }

  const current = formatCompanionSnapshot(existing);
  const prevExtra =
    existing.extraState && typeof existing.extraState === "object"
      ? (existing.extraState as Record<string, unknown>)
      : {};
  const todayIso = getMadridTodayIsoDate();

  if (params.input.action === "feed_banana") {
    const deducted = await db
      .update(bonoboCompanion)
      .set({
        platanos: sql`${bonoboCompanion.platanos} - 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(bonoboCompanion.futbolistaId, resolved.futbolistaId), sql`${bonoboCompanion.platanos} >= 1`))
      .returning({ futbolistaId: bonoboCompanion.futbolistaId });

    if (deducted.length === 0) {
      return { ok: false, code: "INSUFFICIENT_BANANAS", message: "No bananas in stash.", companion: current };
    }

    const updatedSnap = await adjustCompanionBalanceInDb(resolved.futbolistaId, {
      xpDelta: FEED_BANANA_XP,
      bananasDelta: 0,
      dailyXpDelta: FEED_BANANA_XP,
      skipBananaIncrement: true,
      extraPatch: {
        snacksFedToday: current.snacksFedToday + 1,
        lastFedDate: todayIso,
        mood: "pumped",
      },
    });
    return { ok: true, code: "OK", message: "Fed banana", companion: updatedSnap };
  }

  if (params.input.action === "buy_streak_freeze") {
    const held = Math.max(0, current.streakFreezeCount);
    const shieldCost = getStreakFreezeCost(held);
    if (shieldCost === null || held >= MAX_STREAK_FREEZE_SHIELDS) {
      return {
        ok: false,
        code: "SHIELD_CAP_REACHED",
        message: `Maximum ${MAX_STREAK_FREEZE_SHIELDS} Streak Freeze shields stored.`,
        companion: current,
      };
    }

    const [updated] = await db
      .update(bonoboCompanion)
      .set({
        platanos: sql`${bonoboCompanion.platanos} - ${shieldCost}`,
        rachaEscudos: sql`${bonoboCompanion.rachaEscudos} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(bonoboCompanion.futbolistaId, resolved.futbolistaId),
          eq(bonoboCompanion.rachaEscudos, held),
          sql`${bonoboCompanion.platanos} >= ${shieldCost}`
        )
      )
      .returning();

    if (!updated) {
      return {
        ok: false,
        code: "INSUFFICIENT_BANANAS",
        message: `Need ${shieldCost} bananas for a Streak Freeze shield.`,
        companion: current,
      };
    }
    return { ok: true, code: "OK", message: "Streak Freeze purchased", companion: formatCompanionSnapshot(updated) };
  }

  // unlock_cosmetic
  const { kind, itemId } = params.input;
  const cost = getCosmeticCost(kind, itemId);
  if (cost === null) {
    return { ok: false, code: "INVALID_ITEM", message: "Unknown cosmetic item.", companion: current };
  }

  const alreadyOwned =
    kind === "headwear"
      ? current.unlockedHeadwear.includes(itemId)
      : kind === "prop"
        ? current.unlockedProps.includes(itemId)
        : current.unlockedThemes.includes(itemId);

  if (!alreadyOwned && cost > 0) {
    const deducted = await db
      .update(bonoboCompanion)
      .set({
        platanos: sql`${bonoboCompanion.platanos} - ${cost}`,
        updatedAt: new Date(),
      })
      .where(and(eq(bonoboCompanion.futbolistaId, resolved.futbolistaId), sql`${bonoboCompanion.platanos} >= ${cost}`))
      .returning({ futbolistaId: bonoboCompanion.futbolistaId });

    if (deducted.length === 0) {
      return {
        ok: false,
        code: "INSUFFICIENT_BANANAS",
        message: `Need ${cost} bananas to unlock.`,
        companion: current,
      };
    }
  }

  const nextUnlockedHeadwear =
    kind === "headwear" && !alreadyOwned
      ? [...current.unlockedHeadwear, itemId]
      : current.unlockedHeadwear;
  const nextUnlockedProps =
    kind === "prop" && !alreadyOwned ? [...current.unlockedProps, itemId] : current.unlockedProps;
  const nextUnlockedThemes =
    kind === "theme" && !alreadyOwned
      ? [...current.unlockedThemes, itemId]
      : current.unlockedThemes;

  const [updated] = await db
    .update(bonoboCompanion)
    .set({
      extraState: {
        ...prevExtra,
        unlockedHeadwear: nextUnlockedHeadwear,
        unlockedProps: nextUnlockedProps,
        unlockedThemes: nextUnlockedThemes,
        equippedHeadwear: kind === "headwear" ? itemId : current.equippedHeadwear,
        equippedProp: kind === "prop" ? itemId : current.equippedProp,
        theme: kind === "theme" ? itemId : current.theme,
        mood: alreadyOwned ? (typeof prevExtra.mood === "string" ? prevExtra.mood : "happy") : "happy",
      },
      updatedAt: new Date(),
    })
    .where(eq(bonoboCompanion.futbolistaId, resolved.futbolistaId))
    .returning();

  return {
    ok: true,
    code: "OK",
    message: alreadyOwned ? "Cosmetic equipped" : "Cosmetic unlocked",
    companion: updated ? formatCompanionSnapshot(updated) : current,
  };
}

export interface GrantCompanionRewardResult {
  granted: boolean;
  duplicate: boolean;
  invalidKey?: boolean;
  preconditionFailed?: boolean;
  rewardKey: string;
  xp: number;
  level: number;
  bananaInventory: number;
  companion?: ServerCompanionStateSnapshot | null;
}

/**
 * Atomically grants server-determined companion XP and bananas strictly from an allowlisted
 * `rewardKey` after verifying real Postgres preconditions. Client `xpDelta`/`bananasDelta`/`reason`
 * values are intentionally ignored.
 */
export async function grantCompanionRewardOnceInPostgres(params: {
  session: SessionPayload;
  rewardKey: string;
}): Promise<GrantCompanionRewardResult | null> {
  const policy = resolveServerRewardPolicy(params.rewardKey);
  if (!policy) {
    return {
      granted: false,
      duplicate: false,
      invalidKey: true,
      rewardKey: params.rewardKey.trim().slice(0, 140),
      xp: 0,
      level: 1,
      bananaInventory: 0,
      companion: null,
    };
  }

  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(params.session);
  if (!resolved) return null;

  const db = getDb();
  const existingRow = await ensureCompanionRowInDb(resolved.futbolistaId);
  if (!existingRow) return null;
  const currentSnap = formatCompanionSnapshot(existingRow);

  const [athRow] = await db
    .select({ diasSesion: futbolistas.diasSesion })
    .from(futbolistas)
    .where(eq(futbolistas.id, resolved.futbolistaId))
    .limit(1);
  const parsedSchedule = (athRow?.diasSesion || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((d): d is "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun" =>
      ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].includes(d)
    );
  const requiredChestDays = getWeeklyChestRequiredDays(
    currentSnap.level,
    parsedSchedule.length || 3
  );
  let grantedXp = policy.xp;

  // Verify real database preconditions per reward type
  if (policy.type === "workout_complete") {
    const setsOnDate = await db
      .select({ id: workoutSets.id })
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.futbolistaId, resolved.futbolistaId),
          sql`DATE(${workoutSets.completedAt} AT TIME ZONE 'Europe/Madrid') = ${policy.date}`
        )
      )
      .limit(1);
    if (setsOnDate.length === 0) {
      return {
        granted: false,
        duplicate: false,
        preconditionFailed: true,
        rewardKey: policy.rewardKey,
        xp: currentSnap.xp,
        level: currentSnap.level,
        bananaInventory: currentSnap.bananaInventory,
        companion: currentSnap,
      };
    }
    const recentDateRows = await db
      .select({
        day: sql<string>`DATE(${workoutSets.completedAt} AT TIME ZONE 'Europe/Madrid')::text`,
      })
      .from(workoutSets)
      .where(eq(workoutSets.futbolistaId, resolved.futbolistaId))
      .groupBy(sql`DATE(${workoutSets.completedAt} AT TIME ZONE 'Europe/Madrid')`);
    const streakDays = computeScheduledStreakDays(
      recentDateRows.map((r) => r.day),
      parsedSchedule.length > 0 ? parsedSchedule : undefined,
      policy.date
    );
    grantedXp = computeWorkoutCompleteXp(streakDays);
  } else if (policy.type === "daily_checkin") {
    const healthyCheckIn = await db
      .select({ id: atletaCheckins.id })
      .from(atletaCheckins)
      .where(
        and(
          eq(atletaCheckins.futbolistaId, resolved.futbolistaId),
          eq(atletaCheckins.fecha, policy.date),
          eq(atletaCheckins.hasInjury, false)
        )
      )
      .limit(1);
    if (healthyCheckIn.length === 0) {
      return {
        granted: false,
        duplicate: false,
        preconditionFailed: true,
        rewardKey: policy.rewardKey,
        xp: currentSnap.xp,
        level: currentSnap.level,
        bananaInventory: currentSnap.bananaInventory,
        companion: currentSnap,
      };
    }
  } else if (policy.type === "bonus_chest") {
    const distinctDateRows = await db
      .select({
        day: sql<string>`DATE(${workoutSets.completedAt} AT TIME ZONE 'Europe/Madrid')::text`,
      })
      .from(workoutSets)
      .where(
        and(
          eq(workoutSets.futbolistaId, resolved.futbolistaId),
          sql`DATE(${workoutSets.completedAt} AT TIME ZONE 'Europe/Madrid') >= ${policy.date}::date`
        )
      )
      .groupBy(sql`DATE(${workoutSets.completedAt} AT TIME ZONE 'Europe/Madrid')`)
      .limit(requiredChestDays);
    const recentChestRows = await db
      .select({ id: rewardTransactions.id })
      .from(rewardTransactions)
      .where(
        and(
          eq(rewardTransactions.futbolistaId, resolved.futbolistaId),
          like(rewardTransactions.rewardKey, "bonus_chest:%"),
          sql`${rewardTransactions.createdAt} >= NOW() - INTERVAL '6 days'`
        )
      )
      .limit(1);
    if (recentChestRows.length > 0) {
      const syncedSnap =
        currentSnap.claimedBonusChestWeek !== policy.date
          ? (await adjustCompanionBalanceInDb(resolved.futbolistaId, {
              xpDelta: 0,
              bananasDelta: 0,
              extraPatch: { claimedBonusChestWeek: policy.date },
            })) || { ...currentSnap, claimedBonusChestWeek: policy.date }
          : currentSnap;
      return {
        granted: false,
        duplicate: true,
        preconditionFailed: false,
        rewardKey: policy.rewardKey,
        xp: syncedSnap.xp,
        level: syncedSnap.level,
        bananaInventory: syncedSnap.bananaInventory,
        companion: syncedSnap,
      };
    }
    if (distinctDateRows.length < requiredChestDays) {
      return {
        granted: false,
        duplicate: false,
        preconditionFailed: true,
        rewardKey: policy.rewardKey,
        xp: currentSnap.xp,
        level: currentSnap.level,
        bananaInventory: currentSnap.bananaInventory,
        companion: currentSnap,
      };
    }
  }

  const inserted = await db
    .insert(rewardTransactions)
    .values({
      futbolistaId: resolved.futbolistaId,
      rewardKey: policy.rewardKey,
      xpDelta: grantedXp,
      bananasDelta: policy.bananas,
      reason: policy.reason,
    })
    .onConflictDoNothing({
      target: [rewardTransactions.futbolistaId, rewardTransactions.rewardKey],
    })
    .returning({ id: rewardTransactions.id });

  if (inserted.length === 0) {
    return {
      granted: false,
      duplicate: true,
      rewardKey: policy.rewardKey,
      xp: currentSnap.xp,
      level: currentSnap.level,
      bananaInventory: currentSnap.bananaInventory,
      companion: currentSnap,
    };
  }

  const updatedSnap = await adjustCompanionBalanceInDb(resolved.futbolistaId, {
    xpDelta: grantedXp,
    bananasDelta: policy.bananas,
    dailyXpDelta: grantedXp,
    ...(policy.type === "hydration" ? { hydratedDate: policy.date } : {}),
    ...(policy.type === "bonus_chest"
      ? { extraPatch: { claimedBonusChestWeek: policy.date } }
      : {}),
  });

  const finalSnap = updatedSnap || currentSnap;
  return {
    granted: true,
    duplicate: false,
    rewardKey: policy.rewardKey,
    xp: finalSnap.xp,
    level: finalSnap.level,
    bananaInventory: finalSnap.bananaInventory,
    companion: finalSnap,
  };
}

export async function updateWorkoutSetInPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  setId: string;
  completedWeightKg?: number;
  completedReps?: number;
  rpe?: number;
}): Promise<WorkoutSet | null> {
  if (!UUID_RE.test(params.setId)) return null;
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(
    params.session,
    params.requestedAthleteId
  );
  if (!resolved) return null;

  const patch: Partial<typeof workoutSets.$inferInsert> = {};
  if (typeof params.completedWeightKg === "number" && Number.isFinite(params.completedWeightKg)) {
    patch.completedWeightKg = String(Math.max(0, Math.min(1000, params.completedWeightKg)));
  }
  if (typeof params.completedReps === "number" && Number.isFinite(params.completedReps)) {
    patch.completedReps = Math.max(0, Math.min(500, Math.round(params.completedReps)));
  }
  if (typeof params.rpe === "number" && Number.isFinite(params.rpe)) {
    patch.rpe = String(Math.max(1, Math.min(10, params.rpe)));
  }
  if (Object.keys(patch).length === 0) return null;

  const db = getDb();
  const [updated] = await db
    .update(workoutSets)
    .set(patch)
    .where(
      and(
        eq(workoutSets.id, params.setId),
        eq(workoutSets.futbolistaId, resolved.futbolistaId)
      )
    )
    .returning();

  return updated ? mapWorkoutRow(updated) : null;
}

export async function deleteChatMessageInPostgres(params: {
  session: SessionPayload;
  messageId: string;
}): Promise<{ deleted: boolean; deletedId: string }> {
  if (!UUID_RE.test(params.messageId)) {
    return { deleted: false, deletedId: params.messageId };
  }
  await ensureExtendedBackendSchema();
  const userUuid = await resolveUserUuidForPostgres(params.session);
  if (!userUuid) {
    return { deleted: false, deletedId: params.messageId };
  }

  const db = getDb();
  const isCoach = params.session.role === "coach";
  let deleted: Array<{ id: string }> = [];

  if (isCoach) {
    deleted = await db
      .delete(chatMessages)
      .where(
        and(
          eq(chatMessages.id, params.messageId),
          eq(chatMessages.senderRole, "coach"),
          or(eq(chatMessages.senderUserId, userUuid), sql`${chatMessages.senderUserId} IS NULL`)
        )
      )
      .returning({ id: chatMessages.id });
  } else {
    const resolved = await resolveAthleteUuidForPostgres(params.session);
    if (!resolved) {
      return { deleted: false, deletedId: params.messageId };
    }
    deleted = await db
      .delete(chatMessages)
      .where(
        and(
          eq(chatMessages.id, params.messageId),
          eq(chatMessages.futbolistaId, resolved.futbolistaId),
          eq(chatMessages.senderRole, "athlete"),
          or(eq(chatMessages.senderUserId, userUuid), sql`${chatMessages.senderUserId} IS NULL`)
        )
      )
      .returning({ id: chatMessages.id });
  }

  return { deleted: deleted.length > 0, deletedId: params.messageId };
}
