import { and, desc, eq, inArray, like } from "drizzle-orm";
import { getDb } from "@/db";
import {
  atletaCheckins,
  dolenciasAtleta,
  futbolistas,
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
  WorkoutSetInput,
} from "@/lib/schemas";
import { sha256Hex, type SessionPayload } from "@/lib/server/authCrypto";
import type { ActiveInjuryEntry, CheckIn, WorkoutSet } from "@/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
} | null> {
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
  return {
    id: updated.id,
    weightKg: Number(updated.pesoKg),
    heightCm: updated.alturaCm,
    age: updated.edad,
    trainingGoal: updated.trainingGoal || "",
    squad: updated.squad,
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
      );
    if (existing.length > 0) {
      return existing.map(mapWorkoutRow);
    }
  }

  const inserted = await db
    .insert(workoutSets)
    .values(
      params.sets.map((s, idx) => ({
        futbolistaId: resolved.futbolistaId,
        exerciseId: s.exerciseId,
        exerciseName: s.exerciseName,
        setNumber: s.setNumber,
        prescribedWeightKg:
          s.prescribedWeightKg !== undefined ? String(s.prescribedWeightKg) : null,
        prescribedReps: s.prescribedReps !== undefined ? String(s.prescribedReps) : null,
        completedWeightKg: String(s.completedWeightKg ?? 0),
        completedReps: s.completedReps ?? 0,
        completedMinutes: s.completedMinutes !== undefined ? String(s.completedMinutes) : null,
        completedDistanceKm:
          s.completedDistanceKm !== undefined ? String(s.completedDistanceKm) : null,
        isBodyweightOnly: Boolean(s.isBodyweightOnly),
        rpe: s.rpe !== undefined ? String(s.rpe) : null,
        isPr: Boolean(s.isPr),
        notes: s.notes || null,
        idempotencyKey: safeBatchPrefix ? `${safeBatchPrefix}:${idx}` : null,
      }))
    )
    .returning();

  return inserted.map(mapWorkoutRow);
}

export async function fetchRecentWorkoutSetsFromPostgres(
  futbolistaId: string,
  limit = 50
): Promise<WorkoutSet[]> {
  if (!UUID_RE.test(futbolistaId)) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(workoutSets)
    .where(eq(workoutSets.futbolistaId, futbolistaId))
    .orderBy(desc(workoutSets.completedAt))
    .limit(limit);
  return rows.map(mapWorkoutRow);
}

export async function fetchAllRecentWorkoutSetsFromPostgres(
  limit = 300
): Promise<WorkoutSet[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(workoutSets)
    .orderBy(desc(workoutSets.completedAt))
    .limit(limit);
  return rows.map(mapWorkoutRow);
}
