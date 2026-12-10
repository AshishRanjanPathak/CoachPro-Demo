import { and, desc, eq, like } from "drizzle-orm";
import { getDb } from "@/db";
import {
  atletaCheckins,
  dolenciasAtleta,
  futbolistas,
  users,
  workoutSets,
} from "@/db/schema";
import type { CheckInInput, WorkoutSetInput } from "@/lib/schemas";
import { sha256Hex, type SessionPayload } from "@/lib/server/authCrypto";
import type { CheckIn, WorkoutSet } from "@/types";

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

export async function persistCheckInToPostgres(params: {
  session: SessionPayload;
  requestedAthleteId?: string;
  input: CheckInInput;
}): Promise<CheckIn | null> {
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

  if (params.input.hasInjury && params.input.injuryLocation) {
    const severityIntensity =
      params.input.injurySeverity === "severe"
        ? 5
        : params.input.injurySeverity === "moderate"
          ? 3
          : 2;

    await db.insert(dolenciasAtleta).values({
      futbolistaId: resolved.futbolistaId,
      zona: params.input.injuryLocation.slice(0, 100),
      vista: "frontal",
      intensidad: severityIntensity,
      nota: params.input.injuryDetails || params.input.notes || null,
      fechaInicio: todayIso,
      resuelta: false,
    });
  }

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
    injuryLocation: params.input.injuryLocation,
    injurySeverity: params.input.injurySeverity,
    injuryNotes: params.input.injuryDetails,
    notes: saved.notes || undefined,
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
