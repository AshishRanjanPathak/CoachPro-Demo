import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  auditLogs,
  futbolistas,
  sundayComplianceReports,
  sundayRpeFines,
  sundayRpeLogs,
  users,
} from "@/db/schema";
import type { SessionPayload } from "@/lib/server/authCrypto";
import { INITIAL_ATHLETES } from "@/lib/server/seedCatalog";
import {
  ensureExtendedBackendSchema,
  resolveAthleteUuidForPostgres,
  resolveUserUuidForPostgres,
} from "@/lib/server/repositories/postgresDataRepository";
import {
  computeSundayComplianceSummary,
  getMadridSundayContext,
  isAthleteEligibleForSundayRpe,
  isVerinFcSquad,
  SUNDAY_RPE_TARGET_CLUB,
} from "@/lib/sundayRpe";
import type {
  AthleteProfile,
  SundayComplianceSummary,
  SundayRpeFineEntry,
  SundayRpeFineStatus,
  SundayRpeSessionType,
  SundayRpeSubmission,
} from "@/types";

interface LocalSundayRpeStore {
  submissions: SundayRpeSubmission[];
  reports: Array<{
    id: string;
    sundayDate: string;
    squad: string;
    totalEligibleCount: number;
    completedCount: number;
    missingCount: number;
    missingPlayerIds: string[];
    missingPlayerNames: string[];
    executionId?: string;
    auditedAt: string;
  }>;
  fines: SundayRpeFineEntry[];
  inactiveAthleteIds: string[];
}

const LOCAL_STORE_PATH = path.join(os.tmpdir(), "coachpro-bonobo-sunday-rpe-v1.json");

function loadLocalStore(): LocalSundayRpeStore {
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(LOCAL_STORE_PATH, "utf8"));
      if (parsed && Array.isArray(parsed.submissions)) {
        return {
          submissions: parsed.submissions || [],
          reports: parsed.reports || [],
          fines: parsed.fines || [],
          inactiveAthleteIds: Array.isArray(parsed.inactiveAthleteIds)
            ? parsed.inactiveAthleteIds
            : [],
        };
      }
    }
  } catch {
    // Recreate clean store on parse failure
  }
  return {
    submissions: [],
    reports: [],
    fines: [],
    inactiveAthleteIds: [],
  };
}

function saveLocalStore(store: LocalSundayRpeStore): void {
  try {
    fs.writeFileSync(LOCAL_STORE_PATH, JSON.stringify(store, null, 2), "utf8");
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function resetSundayRpeStoreForTest(): void {
  try {
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      fs.unlinkSync(LOCAL_STORE_PATH);
    }
  } catch {
    // Ignore cleanup errors
  }
}

function getLocalAthletesWithOverrides(store: LocalSundayRpeStore): AthleteProfile[] {
  const inactiveSet = new Set(store.inactiveAthleteIds);
  return INITIAL_ATHLETES.map((ath) => ({
    ...ath,
    isActive: !inactiveSet.has(ath.id),
  }));
}

async function fetchDbVerinAthletes(): Promise<AthleteProfile[]> {
  await ensureExtendedBackendSchema();
  const db = getDb();
  const rows = await db.select().from(futbolistas);
  return rows
    .filter((row) => isVerinFcSquad(row.squad))
    .map((row) => ({
      id: row.id,
      name: row.nombreCompleto,
      email: row.email || "",
      avatarUrl: "",
      status:
        row.estatus === "needs_attention" || row.estatus === "inactive"
          ? row.estatus
          : "active",
      squad: row.squad,
      isActive: row.isActive ?? true,
      assignedCoachId: "usr-coach-1",
      assignedCoachName: "Emilio Pazos",
      assignedProgramId: row.assignedProgramId,
      assignedProgramTitle: "",
      totalWorkoutsCompleted: 0,
      adherencePercentage: 0,
      currentStreakDays: 0,
      lastWorkoutDate: "",
      recentPrCount: 0,
      trainingGoal: row.trainingGoal || "",
      fatigueLevel: "low",
      readinessScore: 8,
      priorityRank: 5,
    }));
}

export interface AthleteSundayRpePayload {
  eligible: boolean;
  clubName: string;
  isSunday: boolean;
  todayIso: string;
  activeSundayDate: string;
  minutesUntilCutoff: number;
  submission: SundayRpeSubmission | null;
  pendingFines: SundayRpeFineEntry[];
}

export interface CoachSundayRpePayload {
  clubName: string;
  isSunday: boolean;
  todayIso: string;
  activeSundayDate: string;
  selectedSundayDate: string;
  recentSundays: string[];
  minutesUntilCutoff: number;
  summary: SundayComplianceSummary;
  rosterControls: Array<{
    athleteId: string;
    name: string;
    status: AthleteProfile["status"];
    isActive: boolean;
  }>;
  whatsappTextEn: string;
  whatsappTextEs: string;
}

export async function getSundayRpeForAthlete(params: {
  session: SessionPayload;
  referenceDate?: Date;
}): Promise<AthleteSundayRpePayload> {
  const ctx = getMadridSundayContext(params.referenceDate);

  if (isDatabaseConfigured()) {
    await ensureExtendedBackendSchema();
    const resolved = await resolveAthleteUuidForPostgres(params.session);
    if (!resolved) {
      return {
        eligible: false,
        clubName: "",
        isSunday: ctx.isSunday,
        todayIso: ctx.todayIso,
        activeSundayDate: ctx.activeSundayDate,
        minutesUntilCutoff: ctx.minutesUntilCutoff,
        submission: null,
        pendingFines: [],
      };
    }

    const db = getDb();
    const [athRow] = await db
      .select()
      .from(futbolistas)
      .where(eq(futbolistas.id, resolved.futbolistaId))
      .limit(1);

    const eligible = Boolean(
      athRow &&
        isVerinFcSquad(athRow.squad) &&
        (athRow.isActive ?? true) &&
        athRow.estatus !== "inactive"
    );

    if (!eligible || !athRow) {
      return {
        eligible: false,
        clubName: athRow?.squad || "",
        isSunday: ctx.isSunday,
        todayIso: ctx.todayIso,
        activeSundayDate: ctx.activeSundayDate,
        minutesUntilCutoff: ctx.minutesUntilCutoff,
        submission: null,
        pendingFines: [],
      };
    }

    const [subRow] = await db
      .select()
      .from(sundayRpeLogs)
      .where(
        and(
          eq(sundayRpeLogs.futbolistaId, athRow.id),
          eq(sundayRpeLogs.sundayDate, ctx.activeSundayDate)
        )
      )
      .limit(1);

    const fineRows = await db
      .select()
      .from(sundayRpeFines)
      .where(
        and(
          eq(sundayRpeFines.futbolistaId, athRow.id),
          eq(sundayRpeFines.fineStatus, "pending")
        )
      )
      .orderBy(desc(sundayRpeFines.sundayDate))
      .limit(8);

    return {
      eligible: true,
      clubName: athRow.squad,
      isSunday: ctx.isSunday,
      todayIso: ctx.todayIso,
      activeSundayDate: ctx.activeSundayDate,
      minutesUntilCutoff: ctx.minutesUntilCutoff,
      submission: subRow
        ? {
            id: subRow.id,
            athleteId: subRow.futbolistaId,
            athleteName: athRow.nombreCompleto,
            squad: subRow.squad,
            sundayDate: subRow.sundayDate,
            rpeScore: subRow.rpeScore,
            sessionType: subRow.sessionType as SundayRpeSessionType,
            notes: subRow.notes || undefined,
            submittedAt: subRow.submittedAt.toISOString(),
          }
        : null,
      pendingFines: fineRows.map((f) => ({
        id: f.id,
        reportId: f.reportId,
        athleteId: f.futbolistaId,
        athleteName: athRow.nombreCompleto,
        squad: f.squad,
        sundayDate: f.sundayDate,
        reason: f.reason,
        fineStatus: f.fineStatus as SundayRpeFineStatus,
        resolvedAt: f.resolvedAt?.toISOString(),
        createdAt: f.createdAt.toISOString(),
      })),
    };
  }

  const store = loadLocalStore();
  const athletes = getLocalAthletesWithOverrides(store);
  const matched =
    athletes.find(
      (a) =>
        a.id === params.session.athleteId ||
        a.id === params.session.userId ||
        a.email.toLowerCase() === params.session.email.toLowerCase()
    ) || null;

  const eligible = isAthleteEligibleForSundayRpe(matched);
  if (!eligible || !matched) {
    return {
      eligible: false,
      clubName: matched?.squad || "",
      isSunday: ctx.isSunday,
      todayIso: ctx.todayIso,
      activeSundayDate: ctx.activeSundayDate,
      minutesUntilCutoff: ctx.minutesUntilCutoff,
      submission: null,
      pendingFines: [],
    };
  }

  const submission =
    store.submissions.find(
      (s) => s.athleteId === matched.id && s.sundayDate === ctx.activeSundayDate
    ) || null;
  const pendingFines = store.fines.filter(
    (f) => f.athleteId === matched.id && f.fineStatus === "pending"
  );

  return {
    eligible: true,
    clubName: matched.squad || SUNDAY_RPE_TARGET_CLUB,
    isSunday: ctx.isSunday,
    todayIso: ctx.todayIso,
    activeSundayDate: ctx.activeSundayDate,
    minutesUntilCutoff: ctx.minutesUntilCutoff,
    submission,
    pendingFines,
  };
}

export async function submitAthleteSundayRpe(params: {
  session: SessionPayload;
  rpeScore: number;
  sessionType: SundayRpeSessionType;
  notes?: string;
  referenceDate?: Date;
}): Promise<{
  ok: boolean;
  status: number;
  code: string;
  message: string;
  submission?: SundayRpeSubmission;
}> {
  const ctx = getMadridSundayContext(params.referenceDate);
  if (!ctx.isSunday) {
    return {
      ok: false,
      status: 403,
      code: "OUTSIDE_SUNDAY_WINDOW",
      message: "Sunday RPE submissions are only open on Sundays (00:00–23:59 Europe/Madrid).",
    };
  }

  const cleanNotes = params.notes?.trim() || undefined;

  if (isDatabaseConfigured()) {
    await ensureExtendedBackendSchema();
    const resolved = await resolveAthleteUuidForPostgres(params.session);
    if (!resolved) {
      return {
        ok: false,
        status: 404,
        code: "ATHLETE_NOT_FOUND",
        message: "Athlete record not found.",
      };
    }

    const db = getDb();
    const [athRow] = await db
      .select()
      .from(futbolistas)
      .where(eq(futbolistas.id, resolved.futbolistaId))
      .limit(1);

    if (!athRow || !isVerinFcSquad(athRow.squad)) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN_CLUB",
        message: "Sunday RPE tracking applies exclusively to Verin FC players.",
      };
    }

    if (athRow.isActive === false || athRow.estatus === "inactive") {
      return {
        ok: false,
        status: 403,
        code: "ATHLETE_EXEMPT_INACTIVE",
        message: "Athlete is currently marked inactive/exempt from Sunday RPE.",
      };
    }

    const [saved] = await db
      .insert(sundayRpeLogs)
      .values({
        futbolistaId: athRow.id,
        squad: athRow.squad,
        sundayDate: ctx.activeSundayDate,
        rpeScore: params.rpeScore,
        sessionType: params.sessionType,
        notes: cleanNotes || null,
        submittedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [sundayRpeLogs.futbolistaId, sundayRpeLogs.sundayDate],
        set: {
          rpeScore: params.rpeScore,
          sessionType: params.sessionType,
          notes: cleanNotes || null,
          submittedAt: new Date(),
        },
      })
      .returning();

    return {
      ok: true,
      status: 201,
      code: "SUBMITTED",
      message: "Sunday RPE recorded.",
      submission: {
        id: saved.id,
        athleteId: saved.futbolistaId,
        athleteName: athRow.nombreCompleto,
        squad: saved.squad,
        sundayDate: saved.sundayDate,
        rpeScore: saved.rpeScore,
        sessionType: saved.sessionType as SundayRpeSessionType,
        notes: saved.notes || undefined,
        submittedAt: saved.submittedAt.toISOString(),
      },
    };
  }

  const store = loadLocalStore();
  const athletes = getLocalAthletesWithOverrides(store);
  const matched =
    athletes.find(
      (a) =>
        a.id === params.session.athleteId ||
        a.id === params.session.userId ||
        a.email.toLowerCase() === params.session.email.toLowerCase()
    ) || null;

  if (!matched || !isVerinFcSquad(matched.squad)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_CLUB",
      message: "Sunday RPE tracking applies exclusively to Verin FC players.",
    };
  }

  if (!isAthleteEligibleForSundayRpe(matched)) {
    return {
      ok: false,
      status: 403,
      code: "ATHLETE_EXEMPT_INACTIVE",
      message: "Athlete is currently marked inactive/exempt from Sunday RPE.",
    };
  }

  const existingIdx = store.submissions.findIndex(
    (s) => s.athleteId === matched.id && s.sundayDate === ctx.activeSundayDate
  );
  const submission: SundayRpeSubmission = {
    id: existingIdx >= 0 ? store.submissions[existingIdx].id : `srpe-${Date.now()}`,
    athleteId: matched.id,
    athleteName: matched.name,
    squad: matched.squad || SUNDAY_RPE_TARGET_CLUB,
    sundayDate: ctx.activeSundayDate,
    rpeScore: params.rpeScore,
    sessionType: params.sessionType,
    notes: cleanNotes,
    submittedAt: (params.referenceDate || new Date()).toISOString(),
  };

  if (existingIdx >= 0) {
    store.submissions[existingIdx] = submission;
  } else {
    store.submissions.push(submission);
  }
  saveLocalStore(store);

  return {
    ok: true,
    status: 201,
    code: "SUBMITTED",
    message: "Sunday RPE recorded.",
    submission,
  };
}

export async function runSundayRpeAuditForVerinFc(params: {
  sundayDate?: string;
  executionId?: string;
  actorUserId?: string;
  referenceDate?: Date;
}): Promise<{
  reportId: string;
  summary: SundayComplianceSummary;
  createdFinesCount: number;
}> {
  const ctx = getMadridSundayContext(params.referenceDate);
  const targetSunday = params.sundayDate || ctx.activeSundayDate;

  if (isDatabaseConfigured()) {
    await ensureExtendedBackendSchema();
    const db = getDb();

    const verinAthletes = await fetchDbVerinAthletes();
    const eligibleAthletes = verinAthletes.filter((a) => isAthleteEligibleForSundayRpe(a));

    const dbLogs = await db
      .select()
      .from(sundayRpeLogs)
      .where(eq(sundayRpeLogs.sundayDate, targetSunday));

    const nameMap = new Map(verinAthletes.map((a) => [a.id, a.name]));
    const mappedLogs: SundayRpeSubmission[] = dbLogs
      .filter((r) => isVerinFcSquad(r.squad))
      .map((r) => ({
        id: r.id,
        athleteId: r.futbolistaId,
        athleteName: nameMap.get(r.futbolistaId) || "Player",
        squad: r.squad,
        sundayDate: r.sundayDate,
        rpeScore: r.rpeScore,
        sessionType: r.sessionType as SundayRpeSessionType,
        notes: r.notes || undefined,
        submittedAt: r.submittedAt.toISOString(),
      }));

    const existingFines = await db
      .select()
      .from(sundayRpeFines)
      .where(eq(sundayRpeFines.sundayDate, targetSunday));

    const mappedFines: SundayRpeFineEntry[] = existingFines.map((f) => ({
      id: f.id,
      reportId: f.reportId,
      athleteId: f.futbolistaId,
      athleteName: nameMap.get(f.futbolistaId) || "Player",
      squad: f.squad,
      sundayDate: f.sundayDate,
      reason: f.reason,
      fineStatus: f.fineStatus as SundayRpeFineStatus,
      resolvedAt: f.resolvedAt?.toISOString(),
      createdAt: f.createdAt.toISOString(),
    }));

    const summary = computeSundayComplianceSummary(
      eligibleAthletes,
      mappedLogs,
      mappedFines,
      targetSunday
    );

    const missingIds = summary.missingPlayers.map((p) => p.athleteId);
    const missingNames = summary.missingPlayers.map((p) => p.name);

    const [reportRow] = await db
      .insert(sundayComplianceReports)
      .values({
        sundayDate: targetSunday,
        squad: SUNDAY_RPE_TARGET_CLUB,
        totalEligibleCount: summary.totalEligibleCount,
        completedCount: summary.completedCount,
        missingCount: summary.missingCount,
        missingPlayerIds: missingIds,
        missingPlayerNames: missingNames,
        executionId: params.executionId || null,
        auditedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [sundayComplianceReports.squad, sundayComplianceReports.sundayDate],
        set: {
          totalEligibleCount: summary.totalEligibleCount,
          completedCount: summary.completedCount,
          missingCount: summary.missingCount,
          missingPlayerIds: missingIds,
          missingPlayerNames: missingNames,
          executionId: params.executionId || null,
          auditedAt: new Date(),
        },
      })
      .returning();

    let createdFinesCount = 0;
    for (const defaulter of summary.missingPlayers) {
      const inserted = await db
        .insert(sundayRpeFines)
        .values({
          reportId: reportRow.id,
          futbolistaId: defaulter.athleteId,
          sundayDate: targetSunday,
          squad: SUNDAY_RPE_TARGET_CLUB,
          reason: "MISSED_SUNDAY_RPE",
          fineStatus: "pending",
        })
        .onConflictDoNothing({
          target: [sundayRpeFines.futbolistaId, sundayRpeFines.sundayDate],
        })
        .returning({ id: sundayRpeFines.id });
      if (inserted.length > 0) createdFinesCount += 1;
    }

    const updatedFines = await db
      .select()
      .from(sundayRpeFines)
      .where(eq(sundayRpeFines.sundayDate, targetSunday));

    const refreshedSummary = computeSundayComplianceSummary(
      eligibleAthletes,
      mappedLogs,
      updatedFines.map((f) => ({
        id: f.id,
        reportId: f.reportId,
        athleteId: f.futbolistaId,
        athleteName: nameMap.get(f.futbolistaId) || "Player",
        squad: f.squad,
        sundayDate: f.sundayDate,
        reason: f.reason,
        fineStatus: f.fineStatus as SundayRpeFineStatus,
        resolvedAt: f.resolvedAt?.toISOString(),
        createdAt: f.createdAt.toISOString(),
      })),
      targetSunday
    );
    refreshedSummary.auditedAt = reportRow.auditedAt.toISOString();

    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId || null,
      actorEmail: params.actorUserId ? null : "scheduler@vercel.internal",
      accion: "VERIN_SUNDAY_RPE_AUDIT",
      objetivo: `${SUNDAY_RPE_TARGET_CLUB} (${targetSunday})`,
      status: "success",
      metadata: {
        completedCount: refreshedSummary.completedCount,
        missingCount: refreshedSummary.missingCount,
        createdFinesCount,
        executionId: params.executionId || "manual",
      },
    });

    return {
      reportId: reportRow.id,
      summary: refreshedSummary,
      createdFinesCount,
    };
  }

  const store = loadLocalStore();
  const verinAthletes = getLocalAthletesWithOverrides(store).filter((a) =>
    isVerinFcSquad(a.squad)
  );
  const eligibleAthletes = verinAthletes.filter((a) => isAthleteEligibleForSundayRpe(a));
  const summary = computeSundayComplianceSummary(
    eligibleAthletes,
    store.submissions,
    store.fines,
    targetSunday
  );

  const reportIdx = store.reports.findIndex(
    (r) => isVerinFcSquad(r.squad) && r.sundayDate === targetSunday
  );
  const reportId =
    reportIdx >= 0 ? store.reports[reportIdx].id : `srpt-${targetSunday}-${Date.now()}`;
  const auditedAt = new Date().toISOString();
  const reportRecord = {
    id: reportId,
    sundayDate: targetSunday,
    squad: SUNDAY_RPE_TARGET_CLUB,
    totalEligibleCount: summary.totalEligibleCount,
    completedCount: summary.completedCount,
    missingCount: summary.missingCount,
    missingPlayerIds: summary.missingPlayers.map((p) => p.athleteId),
    missingPlayerNames: summary.missingPlayers.map((p) => p.name),
    executionId: params.executionId,
    auditedAt,
  };
  if (reportIdx >= 0) store.reports[reportIdx] = reportRecord;
  else store.reports.push(reportRecord);

  let createdFinesCount = 0;
  for (const defaulter of summary.missingPlayers) {
    const exists = store.fines.some(
      (f) => f.athleteId === defaulter.athleteId && f.sundayDate === targetSunday
    );
    if (!exists) {
      store.fines.push({
        id: `sfine-${defaulter.athleteId}-${targetSunday}`,
        reportId,
        athleteId: defaulter.athleteId,
        athleteName: defaulter.name,
        squad: SUNDAY_RPE_TARGET_CLUB,
        sundayDate: targetSunday,
        reason: "MISSED_SUNDAY_RPE",
        fineStatus: "pending",
        createdAt: auditedAt,
      });
      createdFinesCount += 1;
    }
  }
  saveLocalStore(store);

  const refreshedSummary = computeSundayComplianceSummary(
    eligibleAthletes,
    store.submissions,
    store.fines,
    targetSunday
  );
  refreshedSummary.auditedAt = auditedAt;

  return {
    reportId,
    summary: refreshedSummary,
    createdFinesCount,
  };
}

export async function getSundayRpeCoachDashboard(params: {
  sundayDate?: string;
  referenceDate?: Date;
}): Promise<CoachSundayRpePayload> {
  const { formatSundayWhatsAppReport } = await import("@/lib/sundayRpe");
  const ctx = getMadridSundayContext(params.referenceDate);
  const selectedSunday = params.sundayDate || ctx.activeSundayDate;

  if (isDatabaseConfigured()) {
    await ensureExtendedBackendSchema();
    const db = getDb();

    const verinAthletes = await fetchDbVerinAthletes();
    const nameMap = new Map(verinAthletes.map((a) => [a.id, a.name]));

    const dbLogs = await db
      .select()
      .from(sundayRpeLogs)
      .where(eq(sundayRpeLogs.sundayDate, selectedSunday));

    const mappedLogs: SundayRpeSubmission[] = dbLogs
      .filter((r) => isVerinFcSquad(r.squad))
      .map((r) => ({
        id: r.id,
        athleteId: r.futbolistaId,
        athleteName: nameMap.get(r.futbolistaId) || "Player",
        squad: r.squad,
        sundayDate: r.sundayDate,
        rpeScore: r.rpeScore,
        sessionType: r.sessionType as SundayRpeSessionType,
        notes: r.notes || undefined,
        submittedAt: r.submittedAt.toISOString(),
      }));

    const dbFines = await db
      .select()
      .from(sundayRpeFines)
      .where(eq(sundayRpeFines.sundayDate, selectedSunday));

    const mappedFines: SundayRpeFineEntry[] = dbFines.map((f) => ({
      id: f.id,
      reportId: f.reportId,
      athleteId: f.futbolistaId,
      athleteName: nameMap.get(f.futbolistaId) || "Player",
      squad: f.squad,
      sundayDate: f.sundayDate,
      reason: f.reason,
      fineStatus: f.fineStatus as SundayRpeFineStatus,
      resolvedAt: f.resolvedAt?.toISOString(),
      createdAt: f.createdAt.toISOString(),
    }));

    const [reportRow] = await db
      .select()
      .from(sundayComplianceReports)
      .where(
        and(
          eq(sundayComplianceReports.squad, SUNDAY_RPE_TARGET_CLUB),
          eq(sundayComplianceReports.sundayDate, selectedSunday)
        )
      )
      .limit(1);

    const summary = computeSundayComplianceSummary(
      verinAthletes,
      mappedLogs,
      mappedFines,
      selectedSunday
    );
    summary.auditedAt = reportRow?.auditedAt.toISOString();

    return {
      clubName: SUNDAY_RPE_TARGET_CLUB,
      isSunday: ctx.isSunday,
      todayIso: ctx.todayIso,
      activeSundayDate: ctx.activeSundayDate,
      selectedSundayDate: selectedSunday,
      recentSundays: ctx.recentSundays,
      minutesUntilCutoff: ctx.minutesUntilCutoff,
      summary,
      rosterControls: verinAthletes
        .map((a) => ({
          athleteId: a.id,
          name: a.name,
          status: a.status,
          isActive: a.isActive ?? true,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      whatsappTextEn: formatSundayWhatsAppReport(summary, "en"),
      whatsappTextEs: formatSundayWhatsAppReport(summary, "es"),
    };
  }

  const store = loadLocalStore();
  const verinAthletes = getLocalAthletesWithOverrides(store).filter((a) =>
    isVerinFcSquad(a.squad)
  );
  const report = store.reports.find(
    (r) => isVerinFcSquad(r.squad) && r.sundayDate === selectedSunday
  );
  const summary = computeSundayComplianceSummary(
    verinAthletes,
    store.submissions,
    store.fines,
    selectedSunday
  );
  summary.auditedAt = report?.auditedAt;

  return {
    clubName: SUNDAY_RPE_TARGET_CLUB,
    isSunday: ctx.isSunday,
    todayIso: ctx.todayIso,
    activeSundayDate: ctx.activeSundayDate,
    selectedSundayDate: selectedSunday,
    recentSundays: ctx.recentSundays,
    minutesUntilCutoff: ctx.minutesUntilCutoff,
    summary,
    rosterControls: verinAthletes
      .map((a) => ({
        athleteId: a.id,
        name: a.name,
        status: a.status,
        isActive: a.isActive ?? true,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    whatsappTextEn: formatSundayWhatsAppReport(summary, "en"),
    whatsappTextEs: formatSundayWhatsAppReport(summary, "es"),
  };
}

export async function updateSundayFineStatusForCoach(params: {
  session: SessionPayload;
  athleteId: string;
  sundayDate: string;
  fineStatus: SundayRpeFineStatus;
}): Promise<{ ok: boolean }> {
  if (isDatabaseConfigured()) {
    await ensureExtendedBackendSchema();
    const resolved = await resolveAthleteUuidForPostgres(params.session, params.athleteId);
    if (!resolved) return { ok: false };

    const coachUuid = await resolveUserUuidForPostgres(params.session);
    const db = getDb();

    // Guarantee a report exists for this Sunday so Coach can manage fines even prior to Monday cron
    const [existingReport] = await db
      .select()
      .from(sundayComplianceReports)
      .where(
        and(
          eq(sundayComplianceReports.squad, SUNDAY_RPE_TARGET_CLUB),
          eq(sundayComplianceReports.sundayDate, params.sundayDate)
        )
      )
      .limit(1);

    let reportId = existingReport?.id;
    if (!reportId) {
      const audit = await runSundayRpeAuditForVerinFc({
        sundayDate: params.sundayDate,
        actorUserId: coachUuid || undefined,
      });
      reportId = audit.reportId;
    }

    await db
      .insert(sundayRpeFines)
      .values({
        reportId,
        futbolistaId: resolved.futbolistaId,
        sundayDate: params.sundayDate,
        squad: SUNDAY_RPE_TARGET_CLUB,
        reason: "MISSED_SUNDAY_RPE",
        fineStatus: params.fineStatus,
        markedByUserId: coachUuid,
        resolvedAt: params.fineStatus === "pending" ? null : new Date(),
      })
      .onConflictDoUpdate({
        target: [sundayRpeFines.futbolistaId, sundayRpeFines.sundayDate],
        set: {
          fineStatus: params.fineStatus,
          markedByUserId: coachUuid,
          resolvedAt: params.fineStatus === "pending" ? null : new Date(),
        },
      });
    return { ok: true };
  }

  const store = loadLocalStore();
  let fine = store.fines.find(
    (f) => f.athleteId === params.athleteId && f.sundayDate === params.sundayDate
  );
  if (!fine) {
    const audit = await runSundayRpeAuditForVerinFc({ sundayDate: params.sundayDate });
    const reloaded = loadLocalStore();
    reloaded.fines.forEach((f) => {
      if (!store.fines.some((s) => s.id === f.id)) store.fines.push(f);
    });
    if (!store.reports.some((r) => r.id === audit.reportId)) {
      store.reports.push(...reloaded.reports);
    }
    fine = store.fines.find(
      (f) => f.athleteId === params.athleteId && f.sundayDate === params.sundayDate
    );
  }
  if (!fine) return { ok: false };

  fine.fineStatus = params.fineStatus;
  fine.resolvedAt = params.fineStatus === "pending" ? undefined : new Date().toISOString();
  saveLocalStore(store);
  return { ok: true };
}

export async function setVerinPlayerActiveStatus(params: {
  session: SessionPayload;
  athleteId: string;
  isActive: boolean;
}): Promise<{ ok: boolean }> {
  if (isDatabaseConfigured()) {
    await ensureExtendedBackendSchema();
    const resolved = await resolveAthleteUuidForPostgres(params.session, params.athleteId);
    if (!resolved) return { ok: false };

    const db = getDb();
    await db
      .update(futbolistas)
      .set({ isActive: params.isActive })
      .where(eq(futbolistas.id, resolved.futbolistaId));
    return { ok: true };
  }

  const store = loadLocalStore();
  const nextInactive = new Set(store.inactiveAthleteIds);
  if (params.isActive) {
    nextInactive.delete(params.athleteId);
  } else {
    nextInactive.add(params.athleteId);
  }
  store.inactiveAthleteIds = Array.from(nextInactive);
  saveLocalStore(store);
  return { ok: true };
}

/**
 * Helper used cleanly in tests & bootstrap to inspect active coach/user eligibility.
 */
export async function resolveAuditActorUuidForEmail(email: string): Promise<string | null> {
  if (!isDatabaseConfigured()) return null;
  const db = getDb();
  const [row] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email.toLowerCase()))
    .limit(1);
  return row?.id || null;
}
