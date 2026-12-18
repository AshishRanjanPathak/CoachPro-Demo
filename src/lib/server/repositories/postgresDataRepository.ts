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
  CompanionStateSyncInput,
  WorkoutSetInput,
} from "@/lib/schemas";
import { sha256Hex, type SessionPayload } from "@/lib/server/authCrypto";
import { getMadridTodayIsoDate } from "@/lib/coachSchedule";
import {
  invalidateProgramsCache,
  readProgramsFromCache,
  writeProgramsToCacheIfFresh,
} from "@/lib/server/programCache";
import { INITIAL_PROGRAMS } from "@/lib/server/seedCatalog";
import { calculateEstimated1RM } from "@/lib/utils";
import { buildPersonalRecordsFromSets } from "@/lib/workoutAnalytics";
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
  const rows = await db
    .select()
    .from(atletaCheckins)
    .where(eq(atletaCheckins.futbolistaId, resolved.futbolistaId))
    .orderBy(desc(atletaCheckins.fecha))
    .limit(30);

  return rows.map((row) => ({
    id: row.id,
    athleteId: row.futbolistaId,
    athleteName: resolved.athleteName,
    date: row.fecha,
    readinessScore: row.readinessScore,
    sorenessScore: row.sorenessScore,
    fatigueLevel: (row.fatigueLevel as CheckIn["fatigueLevel"]) || "low",
    sleepHours: Number(row.sleepHours),
    hasInjury: row.hasInjury,
    notes: row.notes || undefined,
  }));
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
  const todayIso = new Date().toISOString().slice(0, 10);
  const sleepStr = params.input.sleepHours.toFixed(1);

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
        notes: params.input.notes || null,
      },
    })
    .returning();

  const normalizedInjuries = normalizeCheckInInjuries(params.input);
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

  const summaryLoc =
    normalizedInjuries.length > 0
      ? normalizedInjuries.map((i) => i.location).join(" • ")
      : params.input.injuryLocation;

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
    injuryLocation: summaryLoc,
    injuryLocations: normalizedInjuries.map((i) => i.location),
    injuries: normalizedInjuries,
    injurySeverity: params.input.injurySeverity,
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
  const todayIso = new Date().toISOString().slice(0, 10);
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
  return {
    id: row.id,
    athleteId: row.futbolistaId,
    exerciseId: row.exerciseId,
    exerciseName: row.exerciseName,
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

  // Determine prior best Epley 1RM per exercise so weighted lifts logged via Path/Chat also record real PRs
  const priorSets = await db
    .select({
      exerciseName: workoutSets.exerciseName,
      completedWeightKg: workoutSets.completedWeightKg,
      completedReps: workoutSets.completedReps,
    })
    .from(workoutSets)
    .where(eq(workoutSets.futbolistaId, resolved.futbolistaId))
    .limit(500);

  const bestByExercise = new Map<string, number>();
  for (const prev of priorSets) {
    const w = Number(prev.completedWeightKg);
    const r = prev.completedReps;
    const est = w > 0 && r > 0 ? calculateEstimated1RM(w, r) : 0;
    const key = prev.exerciseName.trim().toLowerCase();
    if (est > (bestByExercise.get(key) ?? 0)) {
      bestByExercise.set(key, est);
    }
  }

  const valuesToInsert = params.sets.map((s, idx) => {
    const completedW = s.completedWeightKg ?? s.weight ?? 0;
    const completedR = s.completedReps ?? s.reps ?? 0;
    const key = s.exerciseName.trim().toLowerCase();
    const est = !s.isBodyweightOnly && completedW > 0 && completedR > 0
      ? calculateEstimated1RM(completedW, completedR)
      : 0;
    const prevBest = bestByExercise.get(key) ?? 0;
    const computedIsPr =
      Boolean(s.isPr) ||
      (est > 0 && (prevBest === 0 || est > prevBest));
    if (est > prevBest) {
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
      notes: s.notes || null,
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

export interface UndoWorkoutResult {
  deletedCount: number;
  deletedIds: string[];
  idempotentReplay: boolean;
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
  const distinctDates = Array.from(
    new Set(mapped.map((s) => (s.completedAt ? s.completedAt.slice(0, 10) : "")).filter(Boolean))
  ).sort();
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

  const remainingRows = await db
    .select()
    .from(workoutSets)
    .where(eq(workoutSets.futbolistaId, resolved.futbolistaId))
    .orderBy(asc(workoutSets.completedAt))
    .limit(400);

  return {
    deletedCount: deleted.length,
    deletedIds: deleted.map((r) => r.id),
    idempotentReplay: deleted.length === 0,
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

  const mapped: Program[] = rows.map((r) => ({
    id: r.id,
    coachId: r.coachId,
    coachName: r.coachName,
    title: r.title,
    description: r.description,
    targetWeeks: r.targetWeeks,
    level:
      r.level === "beginner" || r.level === "advanced" ? r.level : "intermediate",
    days: Array.isArray(r.days) ? (r.days as ProgramDay[]) : [],
  }));

  await writeProgramsToCacheIfFresh(cached.readVersion, mapped);
  return mapped;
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
    days: Array.isArray(saved.days) ? (saved.days as ProgramDay[]) : [],
  };
}

export async function deleteProgramFromPostgres(programId: string): Promise<boolean> {
  await ensureExtendedBackendSchema();
  const db = getDb();
  const deleted = await db
    .delete(trainingPrograms)
    .where(eq(trainingPrograms.id, programId))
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

export async function upsertCompanionStateInPostgres(params: {
  session: SessionPayload;
  state: CompanionStateSyncInput;
}): Promise<boolean> {
  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(params.session);
  if (!resolved) return false;

  const db = getDb();
  const hydratedDate = params.state.hasHydratedToday
    ? new Date().toISOString().slice(0, 10)
    : null;
  const stageName =
    params.state.level >= 7
      ? "Apex Bonobo"
      : params.state.level >= 5
        ? "Super Bonobo"
        : params.state.level >= 3
          ? "Iron Ape"
          : "Rookie";

  const extraState = {
    xpToNextLevel: params.state.xpToNextLevel ?? 100,
    totalXp: params.state.totalXp ?? params.state.xp,
    mood: params.state.mood ?? "happy",
    mode: params.state.mode ?? "gamified",
    theme: params.state.theme ?? "jungle",
    equippedHeadwear: params.state.equippedHeadwear ?? "red_headband",
    equippedProp: params.state.equippedProp ?? "tiny_dumbbell",
    unlockedHeadwear: params.state.unlockedHeadwear ?? ["none", "red_headband"],
    unlockedProps: params.state.unlockedProps ?? ["none", "banana", "tiny_dumbbell"],
    unlockedThemes: params.state.unlockedThemes ?? ["obsidian", "jungle"],
    selectedForm: params.state.selectedForm ?? "auto",
    totalBananasEarned: params.state.totalBananasEarned ?? params.state.bananaInventory,
    snacksFedToday: params.state.snacksFedToday ?? 0,
    lastFedDate: params.state.lastFedDate ?? new Date().toISOString().slice(0, 10),
    waterStreakDays: params.state.waterStreakDays ?? 0,
    hasHydratedToday: Boolean(params.state.hasHydratedToday),
    dailyXpToday: params.state.dailyXpToday ?? 0,
    dailyXpGoal: params.state.dailyXpGoal ?? 80,
    claimedBonusChestWeek: params.state.claimedBonusChestWeek,
    completedWorkoutDates: params.state.completedWorkoutDates ?? [],
    protectedRecoveryDates: params.state.protectedRecoveryDates ?? [],
  };

  await db
    .insert(bonoboCompanion)
    .values({
      futbolistaId: resolved.futbolistaId,
      nombre: params.state.name || "Barnaby",
      nivel: params.state.level,
      xp: params.state.xp,
      platanos: params.state.bananaInventory,
      fase: stageName,
      rachaEscudos: params.state.streakFreezeCount ?? 0,
      hidratadoFecha: hydratedDate,
      extraState,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: bonoboCompanion.futbolistaId,
      set: {
        nombre: params.state.name || "Barnaby",
        nivel: params.state.level,
        xp: params.state.xp,
        platanos: params.state.bananaInventory,
        fase: stageName,
        rachaEscudos: params.state.streakFreezeCount ?? 0,
        hidratadoFecha: hydratedDate,
        extraState,
        updatedAt: new Date(),
      },
    });

  return true;
}

export interface GrantCompanionRewardResult {
  granted: boolean;
  duplicate: boolean;
  rewardKey: string;
  xp: number;
  level: number;
  bananaInventory: number;
}

/**
 * Atomically grants companion XP and bananas at most once per `(futbolista_id, reward_key)`
 * enforced by PostgreSQL unique index `uk_reward_tx_athlete_key`.
 */
export async function grantCompanionRewardOnceInPostgres(params: {
  session: SessionPayload;
  rewardKey: string;
  xpDelta: number;
  bananasDelta: number;
  reason: string;
}): Promise<GrantCompanionRewardResult | null> {
  const lowerReason = params.reason.toLowerCase();
  if (
    lowerReason.includes("injury") ||
    lowerReason.includes("pain") ||
    lowerReason.includes("triage")
  ) {
    return {
      granted: false,
      duplicate: false,
      rewardKey: params.rewardKey,
      xp: 0,
      level: 1,
      bananaInventory: 0,
    };
  }

  await ensureExtendedBackendSchema();
  const resolved = await resolveAthleteUuidForPostgres(params.session);
  if (!resolved) return null;

  const db = getDb();
  const safeKey = params.rewardKey.trim().slice(0, 140);
  const safeXp = Math.max(0, Math.min(100, Math.round(params.xpDelta)));
  const safeBananas = Math.max(0, Math.min(5, Math.round(params.bananasDelta)));

  const inserted = await db
    .insert(rewardTransactions)
    .values({
      futbolistaId: resolved.futbolistaId,
      rewardKey: safeKey,
      xpDelta: safeXp,
      bananasDelta: safeBananas,
      reason: params.reason.trim().slice(0, 80),
    })
    .onConflictDoNothing({
      target: [rewardTransactions.futbolistaId, rewardTransactions.rewardKey],
    })
    .returning({ id: rewardTransactions.id });

  await db
    .insert(bonoboCompanion)
    .values({
      futbolistaId: resolved.futbolistaId,
      nombre: "Barnaby",
      nivel: 1,
      xp: 0,
      platanos: 0,
      fase: "Rookie",
      rachaEscudos: 0,
    })
    .onConflictDoNothing({ target: bonoboCompanion.futbolistaId });

  const [companionRow] = await db
    .select()
    .from(bonoboCompanion)
    .where(eq(bonoboCompanion.futbolistaId, resolved.futbolistaId))
    .limit(1);

  if (!companionRow) {
    return null;
  }

  if (inserted.length === 0) {
    return {
      granted: false,
      duplicate: true,
      rewardKey: safeKey,
      xp: companionRow.xp,
      level: companionRow.nivel,
      bananaInventory: companionRow.platanos,
    };
  }

  const prevExtra =
    companionRow.extraState && typeof companionRow.extraState === "object"
      ? (companionRow.extraState as Record<string, unknown>)
      : {};

  let nextXp = companionRow.xp + safeXp;
  let nextLevel = companionRow.nivel;
  let xpToNext =
    typeof prevExtra.xpToNextLevel === "number" && prevExtra.xpToNextLevel >= 1
      ? prevExtra.xpToNextLevel
      : 100;

  while (nextXp >= xpToNext) {
    nextXp -= xpToNext;
    nextLevel += 1;
    xpToNext = Math.round(xpToNext * 1.25);
  }

  const stageName =
    nextLevel >= 7
      ? "Apex Bonobo"
      : nextLevel >= 5
        ? "Super Bonobo"
        : nextLevel >= 3
          ? "Iron Ape"
          : "Rookie";

  const nextExtra = {
    ...prevExtra,
    xpToNextLevel: xpToNext,
    totalXp:
      (typeof prevExtra.totalXp === "number" ? prevExtra.totalXp : companionRow.xp) + safeXp,
    totalBananasEarned:
      (typeof prevExtra.totalBananasEarned === "number"
        ? prevExtra.totalBananasEarned
        : companionRow.platanos) + safeBananas,
  };

  const [updated] = await db
    .update(bonoboCompanion)
    .set({
      nivel: nextLevel,
      xp: nextXp,
      platanos: sql`GREATEST(0, ${bonoboCompanion.platanos} + ${safeBananas})`,
      fase: stageName,
      extraState: nextExtra,
      updatedAt: new Date(),
    })
    .where(eq(bonoboCompanion.futbolistaId, resolved.futbolistaId))
    .returning();

  return {
    granted: true,
    duplicate: false,
    rewardKey: safeKey,
    xp: updated?.xp ?? nextXp,
    level: updated?.nivel ?? nextLevel,
    bananaInventory: updated?.platanos ?? companionRow.platanos + safeBananas,
  };
}
