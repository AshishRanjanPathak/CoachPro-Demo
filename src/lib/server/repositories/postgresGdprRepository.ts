import { and, desc, eq, ilike, or } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureExtendedBackendSchema } from "./ensureSchema";
import {
  atletaCheckins,
  athleteInvites,
  bonoboChatMessages,
  chatMessages,
  coachNotes,
  rewardTransactions,
  auditLogs,
  bonoboCompanion,
  dolenciasAtleta,
  futbolistas,
  gdprConsents,
  userSessions,
  users,
  workoutSets,
} from "@/db/schema";
import {
  hasCoachEmilioAuthority,
  LOGIN_LOCKOUT_MS,
  MAX_LOGIN_FAILURES,
  sha256Hex,
  verifyPasswordHash,
  type SessionPayload,
} from "@/lib/server/authCrypto";
import type { UserRole } from "@/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface GdprExportBundle {
  schemaVersion: "gdpr-art15-v1";
  exportedAt: string;
  dataRegion: "eu-central-1";
  controller: {
    club: string;
    headCoach: string;
    policyVersion: string | null;
  };
  account: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    locale: "en" | "es";
    accessStatus: string;
    onboardingCompletedAt: string | null;
    gdprConsentAt: string | null;
    gdprPolicyVersion: string | null;
    createdAt: string;
  };
  consents: Array<{
    id: string;
    consentType: string;
    policyVersion: string;
    accepted: boolean;
    acceptedAt: string;
  }>;
  sessions: Array<{
    sid: string;
    expiresAt: string;
    revokedAt: string | null;
    lastSeenAt: string;
    createdAt: string;
  }>;
  athleteProfile: Record<string, unknown> | null;
  checkIns: Array<Record<string, unknown>>;
  injuries: Array<Record<string, unknown>>;
  workoutSets: Array<Record<string, unknown>>;
  companion: Record<string, unknown> | null;
  invitations: Array<{
    id: string;
    channel: string;
    expiresAt: string;
    usedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
  }>;
  chatMessages?: Array<Record<string, unknown>>;
  bonoboChatMessages?: Array<Record<string, unknown>>;
  coachNotes?: Array<Record<string, unknown>>;
  rewardTransactions?: Array<Record<string, unknown>>;
  gdprRights?: {
    art15Access: string;
    art16Rectification: string;
    art17Erasure: string;
    art18RestrictionOfProcessing: string;
    art20DataPortability: string;
    art21ObjectToAiProcessing: string;
    processingRestricted: boolean;
    aiOptOut: boolean;
  };
  retentionAndProcessors?: {
    storageRegion: string;
    backupRetentionDays: number;
    processors: string[];
  };
}

function mapDbRoleToAppRole(rol: "admin" | "coach" | "atleta" | "platform_admin"): UserRole {
  if (rol === "atleta") return "athlete";
  if (rol === "admin") return "org_admin";
  return rol;
}

export async function pgExportUserGdprData(session: SessionPayload): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  message?: string;
  bundle?: GdprExportBundle;
}> {
  if (!UUID_RE.test(session.userId)) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Account record not found.",
    };
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!userRow) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Account record not found.",
    };
  }

  const [consents, sessions] = await Promise.all([
    db
      .select()
      .from(gdprConsents)
      .where(eq(gdprConsents.userId, userRow.id))
      .orderBy(desc(gdprConsents.acceptedAt)),
    db
      .select({
        sid: userSessions.sid,
        expiresAt: userSessions.expiresAt,
        revokedAt: userSessions.revokedAt,
        lastSeenAt: userSessions.lastSeenAt,
        createdAt: userSessions.createdAt,
      })
      .from(userSessions)
      .where(eq(userSessions.userId, userRow.id))
      .orderBy(desc(userSessions.createdAt)),
  ]);

  let athleteProfile: Record<string, unknown> | null = null;
  let checkIns: Array<Record<string, unknown>> = [];
  let injuries: Array<Record<string, unknown>> = [];
  let sets: Array<Record<string, unknown>> = [];
  let companion: Record<string, unknown> | null = null;
  let invites: Array<{
    id: string;
    channel: string;
    expiresAt: string;
    usedAt: string | null;
    revokedAt: string | null;
    createdAt: string;
  }> = [];

  if (userRow.futbolistaId) {
    const fid = userRow.futbolistaId;
    const [
      [athleteRow],
      checkinRows,
      injuryRows,
      setRows,
      [companionRow],
      inviteRows,
    ] = await Promise.all([
      db.select().from(futbolistas).where(eq(futbolistas.id, fid)).limit(1),
      db
        .select()
        .from(atletaCheckins)
        .where(eq(atletaCheckins.futbolistaId, fid))
        .orderBy(desc(atletaCheckins.fecha)),
      db
        .select()
        .from(dolenciasAtleta)
        .where(eq(dolenciasAtleta.futbolistaId, fid))
        .orderBy(desc(dolenciasAtleta.createdAt)),
      db
        .select()
        .from(workoutSets)
        .where(eq(workoutSets.futbolistaId, fid))
        .orderBy(desc(workoutSets.completedAt)),
      db
        .select()
        .from(bonoboCompanion)
        .where(eq(bonoboCompanion.futbolistaId, fid))
        .limit(1),
      db
        .select({
          id: athleteInvites.id,
          channel: athleteInvites.channel,
          expiresAt: athleteInvites.expiresAt,
          usedAt: athleteInvites.usedAt,
          revokedAt: athleteInvites.revokedAt,
          createdAt: athleteInvites.createdAt,
        })
        .from(athleteInvites)
        .where(eq(athleteInvites.futbolistaId, fid))
        .orderBy(desc(athleteInvites.createdAt)),
    ]);

    if (athleteRow) {
      athleteProfile = {
        id: athleteRow.id,
        name: athleteRow.nombreCompleto,
        email: athleteRow.email,
        age: athleteRow.edad,
        position: athleteRow.posicion,
        weightKg: Number(athleteRow.pesoKg),
        heightCm: athleteRow.alturaCm,
        bodyFatPercent: athleteRow.porcentajeGrasa ? Number(athleteRow.porcentajeGrasa) : null,
        dominantFoot: athleteRow.piernaHabil,
        fitnessLevel: athleteRow.nivelCondicion,
        squad: athleteRow.squad,
        sessionDays: athleteRow.diasSesion,
        trainingGoal: athleteRow.trainingGoal,
        onboardingCompleted: athleteRow.onboardingCompletado,
        createdAt: athleteRow.creadoEn.toISOString(),
      };
    }

    checkIns = checkinRows.map((c) => ({
      id: c.id,
      date: c.fecha,
      readinessScore: c.readinessScore,
      sorenessScore: c.sorenessScore,
      fatigueLevel: c.fatigueLevel,
      sleepHours: Number(c.sleepHours),
      hasInjury: c.hasInjury,
      notes: c.notes,
      createdAt: c.creadoEn.toISOString(),
    }));

    injuries = injuryRows.map((i) => ({
      id: i.id,
      region: i.zona,
      view: i.vista,
      severity: i.intensidad,
      notes: i.nota,
      reportedAt: i.fechaInicio,
      resolvedAt: i.fechaResolucion,
      resolved: i.resuelta,
      reviewedByCoach: i.revisada,
    }));

    sets = setRows.map((s) => ({
      id: s.id,
      exerciseId: s.exerciseId,
      exerciseName: s.exerciseName,
      setNumber: s.setNumber,
      completedWeightKg: Number(s.completedWeightKg),
      completedReps: s.completedReps,
      completedMinutes: s.completedMinutes ? Number(s.completedMinutes) : null,
      completedDistanceKm: s.completedDistanceKm ? Number(s.completedDistanceKm) : null,
      rpe: s.rpe ? Number(s.rpe) : null,
      isPr: s.isPr,
      notes: s.notes,
      completedAt: s.completedAt.toISOString(),
    }));

    if (companionRow) {
      companion = {
        name: companionRow.nombre,
        level: companionRow.nivel,
        xp: companionRow.xp,
        bananas: companionRow.platanos,
        stage: companionRow.fase,
        streakShields: companionRow.rachaEscudos,
        lastHydratedDate: companionRow.hidratadoFecha,
        updatedAt: companionRow.updatedAt.toISOString(),
      };
    }

    invites = inviteRows.map((inv) => ({
      id: inv.id,
      channel: inv.channel,
      expiresAt: inv.expiresAt.toISOString(),
      usedAt: inv.usedAt ? inv.usedAt.toISOString() : null,
      revokedAt: inv.revokedAt ? inv.revokedAt.toISOString() : null,
      createdAt: inv.createdAt.toISOString(),
    }));
  }

  const [bonoboRows, chatRows, noteRows, rewardRows] = await Promise.all([
    db
      .select()
      .from(bonoboChatMessages)
      .where(eq(bonoboChatMessages.userId, userRow.id))
      .orderBy(desc(bonoboChatMessages.createdAt))
      .limit(250),
    userRow.futbolistaId
      ? db
          .select()
          .from(chatMessages)
          .where(eq(chatMessages.futbolistaId, userRow.futbolistaId))
          .orderBy(desc(chatMessages.createdAt))
          .limit(250)
      : db
          .select()
          .from(chatMessages)
          .where(eq(chatMessages.senderUserId, userRow.id))
          .orderBy(desc(chatMessages.createdAt))
          .limit(250),
    userRow.futbolistaId
      ? db
          .select()
          .from(coachNotes)
          .where(
            and(
              eq(coachNotes.futbolistaId, userRow.futbolistaId),
              eq(coachNotes.isPrivate, false)
            )
          )
          .orderBy(desc(coachNotes.createdAt))
      : db
          .select()
          .from(coachNotes)
          .where(eq(coachNotes.coachUserId, userRow.id))
          .orderBy(desc(coachNotes.createdAt)),
    userRow.futbolistaId
      ? db
          .select()
          .from(rewardTransactions)
          .where(eq(rewardTransactions.futbolistaId, userRow.futbolistaId))
          .orderBy(desc(rewardTransactions.createdAt))
      : Promise.resolve([]),
  ]);

  try {
    await db.insert(auditLogs).values({
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      accion: "GDPR_ART15_DATA_EXPORTED",
      objetivo: userRow.id,
      status: "success",
    });
  } catch {
    // Do not fail data portability download on audit insertion errors
  }

  return {
    ok: true,
    status: 200,
    bundle: {
      schemaVersion: "gdpr-art15-v1",
      exportedAt: new Date().toISOString(),
      dataRegion: "eu-central-1",
      controller: {
        club: session.organizationName || "RcTraining • Verin FC",
        headCoach: "Emilio Pazos",
        policyVersion: userRow.gdprPolicyVersion ?? null,
      },
      account: {
        id: userRow.id,
        name: userRow.nombre,
        email: userRow.email,
        role: mapDbRoleToAppRole(userRow.rol),
        locale: userRow.locale,
        accessStatus: userRow.accessStatus,
        onboardingCompletedAt: userRow.onboardingCompletedAt
          ? userRow.onboardingCompletedAt.toISOString()
          : null,
        gdprConsentAt: userRow.gdprConsentAt ? userRow.gdprConsentAt.toISOString() : null,
        gdprPolicyVersion: userRow.gdprPolicyVersion ?? null,
        createdAt: userRow.createdAt.toISOString(),
      },
      consents: consents.map((c) => ({
        id: c.id,
        consentType: c.consentType,
        policyVersion: c.policyVersion,
        accepted: c.accepted,
        acceptedAt: c.acceptedAt.toISOString(),
      })),
      sessions: sessions.map((s) => ({
        sid: s.sid,
        expiresAt: s.expiresAt.toISOString(),
        revokedAt: s.revokedAt ? s.revokedAt.toISOString() : null,
        lastSeenAt: s.lastSeenAt.toISOString(),
        createdAt: s.createdAt.toISOString(),
      })),
      athleteProfile,
      checkIns,
      injuries,
      workoutSets: sets,
      companion,
      invitations: invites,
      chatMessages: chatRows.map((m) => ({
        id: m.id,
        senderRole: m.senderRole,
        senderName: m.senderName,
        content: m.content,
        isNudge: m.isNudge,
        createdAt: m.createdAt.toISOString(),
      })),
      bonoboChatMessages: bonoboRows.map((b) => ({
        id: b.id,
        sender: b.sender,
        text: b.text,
        confirmed: b.confirmed,
        rejected: b.rejected,
        source: b.source,
        createdAt: b.createdAt.toISOString(),
      })),
      coachNotes: noteRows.map((n) => ({
        id: n.id,
        authorName: n.authorName,
        content: n.content,
        createdAt: n.createdAt.toISOString(),
      })),
      rewardTransactions: rewardRows.map((r) => ({
        id: r.id,
        rewardKey: r.rewardKey,
        xpDelta: r.xpDelta,
        bananasDelta: r.bananasDelta,
        reason: r.reason,
        createdAt: r.createdAt.toISOString(),
      })),
      gdprRights: {
        art15Access: "/api/gdpr/export",
        art16Rectification: "/api/user/profile & /api/athlete/profile",
        art17Erasure: "/api/gdpr/account",
        art18RestrictionOfProcessing: "/api/gdpr/preferences",
        art20DataPortability: "/api/gdpr/export",
        art21ObjectToAiProcessing: "/api/gdpr/preferences",
        processingRestricted: Boolean(userRow.processingRestricted),
        aiOptOut: Boolean(userRow.aiOptOut),
      },
      retentionAndProcessors: {
        storageRegion: "EU Central (Frankfurt, fra1)",
        backupRetentionDays: 30,
        processors: [
          "Neon Serverless Postgres (eu-central-1, Frankfurt)",
          "Vercel Functions & Edge Network (fra1, Frankfurt)",
          "Upstash Redis (EU rate-limiting & daily AI quota)",
          "Google Gemini API (sanitized zero-PII fitness context only)",
        ],
      },
    },
  };
}

export async function pgEraseAccountWithVerification(params: {
  session: SessionPayload;
  currentPassword: string;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; code: string; message: string }> {
  if (hasCoachEmilioAuthority(params.session)) {
    return {
      ok: false,
      status: 403,
      code: "SINGLE_COACH_PROTECTED",
      message:
        "The single Head Coach account (Emilio Pazos) is protected against accidental self-deletion.",
    };
  }

  if (!UUID_RE.test(params.session.userId)) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Account record not found.",
    };
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, params.session.userId))
    .limit(1);

  if (!userRow) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Account record not found.",
    };
  }

  if (!verifyPasswordHash(params.currentPassword, userRow.passwordHash)) {
    const nextFailures = userRow.failedLoginAttempts + 1;
    const lockedUntil =
      nextFailures >= MAX_LOGIN_FAILURES ? new Date(Date.now() + LOGIN_LOCKOUT_MS) : null;

    await db
      .update(users)
      .set({
        failedLoginAttempts: nextFailures,
        lockedUntil,
      })
      .where(eq(users.id, userRow.id));

    await db.insert(auditLogs).values({
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      accion: "ACCOUNT_ERASURE_REJECTED_BAD_PASSWORD",
      objetivo: userRow.id,
      ipHash: sha256Hex(params.ipAddress),
      status: "warning",
    });

    return {
      ok: false,
      status: 401,
      code: "WRONG_CURRENT_PASSWORD",
      message: "Current password is incorrect.",
    };
  }

  const cleanEmail = userRow.email.toLowerCase();
  const anonSubject = `anon:${sha256Hex(cleanEmail).slice(0, 16)}`;

  // Scrub prior identifying email/name traces from audit logs before deleting user row
  await db
    .update(auditLogs)
    .set({
      actorUserId: null,
      actorEmail: "erased@gdpr-art17.invalid",
      objetivo: anonSubject,
    })
    .where(
      or(
        eq(auditLogs.actorUserId, userRow.id),
        eq(auditLogs.actorEmail, cleanEmail),
        ilike(auditLogs.objetivo, `%${cleanEmail}%`),
        ilike(auditLogs.objetivo, `%${userRow.nombre}%`)
      )
    );

  // Cascade-delete all athlete PII & telemetry first
  await db.delete(bonoboChatMessages).where(eq(bonoboChatMessages.userId, userRow.id));

  if (userRow.futbolistaId && userRow.rol === "atleta") {
    const fid = userRow.futbolistaId;
    await db.delete(chatMessages).where(eq(chatMessages.futbolistaId, fid));
    await db.delete(coachNotes).where(eq(coachNotes.futbolistaId, fid));
    await db.delete(rewardTransactions).where(eq(rewardTransactions.futbolistaId, fid));
    await db.delete(dolenciasAtleta).where(eq(dolenciasAtleta.futbolistaId, fid));
    await db.delete(atletaCheckins).where(eq(atletaCheckins.futbolistaId, fid));
    await db.delete(workoutSets).where(eq(workoutSets.futbolistaId, fid));
    await db.delete(bonoboCompanion).where(eq(bonoboCompanion.futbolistaId, fid));
    await db.delete(athleteInvites).where(eq(athleteInvites.futbolistaId, fid));
    await db.delete(futbolistas).where(eq(futbolistas.id, fid));
  }

  await db.delete(gdprConsents).where(eq(gdprConsents.userId, userRow.id));
  await db.delete(userSessions).where(eq(userSessions.userId, userRow.id));
  await db.delete(users).where(eq(users.id, userRow.id));

  // Leave strictly non-PII Art. 17 erasure compliance tombstone
  await db.insert(auditLogs).values({
    actorUserId: null,
    actorEmail: "erased@gdpr-art17.invalid",
    accion: "GDPR_ART17_ACCOUNT_ERASED",
    objetivo: anonSubject,
    ipHash: sha256Hex(params.ipAddress),
    status: "success",
  });

  return {
    ok: true,
    status: 200,
    code: "ACCOUNT_ERASED",
    message: "Your account and personal training telemetry have been permanently deleted.",
  };
}

export async function pgGetUserGdprPreferences(session: SessionPayload): Promise<{
  processingRestricted: boolean;
  aiOptOut: boolean;
}> {
  if (!UUID_RE.test(session.userId)) {
    return { processingRestricted: false, aiOptOut: false };
  }
  await ensureExtendedBackendSchema();
  const db = getDb();
  const [row] = await db
    .select({
      processingRestricted: users.processingRestricted,
      aiOptOut: users.aiOptOut,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1);

  return {
    processingRestricted: Boolean(row?.processingRestricted),
    aiOptOut: Boolean(row?.aiOptOut),
  };
}

export async function pgUpdateUserGdprPreferences(params: {
  session: SessionPayload;
  processingRestricted?: boolean;
  aiOptOut?: boolean;
  ipAddress: string;
}): Promise<{
  ok: boolean;
  status: number;
  preferences: { processingRestricted: boolean; aiOptOut: boolean };
}> {
  if (!UUID_RE.test(params.session.userId)) {
    return {
      ok: false,
      status: 404,
      preferences: { processingRestricted: false, aiOptOut: false },
    };
  }
  await ensureExtendedBackendSchema();
  const db = getDb();

  const patch: Partial<{ processingRestricted: boolean; aiOptOut: boolean }> = {};
  if (params.processingRestricted !== undefined) {
    patch.processingRestricted = params.processingRestricted;
  }
  if (params.aiOptOut !== undefined) {
    patch.aiOptOut = params.aiOptOut;
  }

  const [updated] = await db
    .update(users)
    .set(patch)
    .where(eq(users.id, params.session.userId))
    .returning({
      id: users.id,
      processingRestricted: users.processingRestricted,
      aiOptOut: users.aiOptOut,
    });

  if (!updated) {
    return {
      ok: false,
      status: 404,
      preferences: { processingRestricted: false, aiOptOut: false },
    };
  }

  try {
    await db.insert(auditLogs).values({
      actorUserId: updated.id,
      actorEmail: params.session.email,
      accion: "GDPR_ART18_21_PREFERENCES_UPDATED",
      objetivo: updated.id,
      ipHash: sha256Hex(params.ipAddress),
      status: "success",
    });
  } catch {
    // Non-blocking audit insert
  }

  return {
    ok: true,
    status: 200,
    preferences: {
      processingRestricted: Boolean(updated.processingRestricted),
      aiOptOut: Boolean(updated.aiOptOut),
    },
  };
}
