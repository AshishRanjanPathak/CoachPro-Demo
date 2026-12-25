import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "@/db";
import {
  atletaCheckins,
  auditLogs,
  bonoboCompanion,
  dolenciasAtleta,
  futbolistas,
  organizations,
  users,
} from "@/db/schema";
import { createInitialsAvatarDataUrl } from "@/lib/accountSecurity";
import {
  filterSetsForDate,
  getMadridTodayIsoDate,
  getMadridWeekdayKey,
  resolveAthleteSessionForWeekday,
  toCalendarDateIso,
} from "@/lib/coachSchedule";
import {
  compareAthletesByUrgency,
  deduplicateAthletesByIdentity,
  getAthleteUrgency,
} from "@/lib/coachUrgency";
import { getMainSetPrescriptions, isXpEligibleSet } from "@/lib/programSections";
import { severityFromIntensity, summarizeActiveInjuries } from "@/lib/injuryUtils";
import type { SessionPayload } from "@/lib/server/authCrypto";
import {
  ensureExtendedBackendSchema,
  fetchAllRecentWorkoutSetsFromPostgres,
  fetchChatMessagesFromPostgres,
  fetchCoachNotesFromPostgres,
  fetchProgramsFromPostgres,
  fetchRecentWorkoutSetsFromPostgres,
} from "@/lib/server/repositories/postgresDataRepository";
import {
  INITIAL_ATHLETES,
  INITIAL_EXERCISES,
  INITIAL_INVOICES,
  INITIAL_PROGRAMS,
  INITIAL_USERS,
  INITIAL_WORKOUT_SESSION,
} from "@/lib/server/seedCatalog";
import type { CoachProState } from "@/lib/store";
import { buildPersonalRecordsFromSets, computeQualifyingWorkoutDates } from "@/lib/workoutAnalytics";
import type { AthleteProfile, CheckIn, User, UserRole, WeekdayKey, WorkoutSet } from "@/types";

export interface BootstrapTimingMetrics {
  schemaMs: number;
  wave1Ms: number;
  queriesMs: number;
  computeMs: number;
  totalMs: number;
}

export interface BootstrapPayload {
  state: CoachProState;
  companionSeed?: {
    level: number;
    xp: number;
    bananas: number;
    streakShields: number;
    hydratedDate: string | null;
    extraState?: Record<string, unknown> | null;
    completedWorkoutDates?: string[];
  };
  dataSource: "neon-postgres" | "local-vault";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function formatServerTimingHeader(metrics: BootstrapTimingMetrics): string {
  return [
    `schema;dur=${metrics.schemaMs.toFixed(1)}`,
    `db_wave1;dur=${metrics.wave1Ms.toFixed(1)}`,
    `db_queries;dur=${metrics.queriesMs.toFixed(1)}`,
    `compute;dur=${metrics.computeMs.toFixed(1)}`,
    `total;dur=${metrics.totalMs.toFixed(1)}`,
  ].join(", ");
}

function mapDbRole(rol: "admin" | "coach" | "atleta" | "platform_admin"): UserRole {
  if (rol === "atleta") return "athlete";
  if (rol === "admin") return "org_admin";
  return rol;
}

function mapAuditStatus(rawStatus: string): "success" | "warning" | "denied" {
  if (rawStatus === "warning") return "warning";
  if (rawStatus === "error" || rawStatus === "denied") return "denied";
  return "success";
}

function isAuthPrivacyAuditAction(action: string): boolean {
  const upper = action.toUpperCase();
  return (
    upper.startsWith("LOGIN_") ||
    upper.startsWith("LOGOUT_") ||
    upper.startsWith("ACCOUNT_LOCKED") ||
    upper.startsWith("PASSWORD_") ||
    upper.startsWith("SESSION_")
  );
}

function parseWeekdays(raw: string | null | undefined, squad: string): WeekdayKey[] {
  const valid: Record<string, WeekdayKey> = {
    "1": "mon",
    "2": "tue",
    "3": "wed",
    "4": "thu",
    "5": "fri",
    "6": "sat",
    "7": "sun",
    mon: "mon",
    tue: "tue",
    wed: "wed",
    thu: "thu",
    fri: "fri",
    sat: "sat",
    sun: "sun",
  };
  if (raw && raw.trim().length > 0) {
    const parsed = raw
      .split(",")
      .map((s) => valid[s.trim().toLowerCase()])
      .filter((d): d is WeekdayKey => Boolean(d));
    if (parsed.length > 0) return parsed;
  }
  return squad === "RcTraining" ? ["tue", "thu", "fri"] : ["tue", "wed", "thu", "fri", "sun"];
}

function resolveMatchedCatalogAthlete(email: string | null | undefined, idOrName?: string) {
  const cleanEmail = email?.trim().toLowerCase();
  return INITIAL_ATHLETES.find(
    (a) =>
      (cleanEmail && a.email.toLowerCase() === cleanEmail) ||
      (idOrName && (a.id === idOrName || a.name.toLowerCase() === idOrName.toLowerCase()))
  );
}

function computeAthleteTelemetryStats(
  sets: WorkoutSet[],
  scheduledWeekdays: WeekdayKey[]
): {
  totalWorkoutsCompleted: number;
  adherencePercentage: number;
  currentStreakDays: number;
  lastWorkoutDate: string;
  recentPrCount: number;
  distinctDates: string[];
} {
  if (sets.length === 0) {
    return {
      totalWorkoutsCompleted: 0,
      adherencePercentage: 0,
      currentStreakDays: 0,
      lastWorkoutDate: "",
      recentPrCount: 0,
      distinctDates: [],
    };
  }

  const distinctDates = computeQualifyingWorkoutDates(sets);

  const totalWorkoutsCompleted = distinctDates.length;
  const lastWorkoutDate =
    totalWorkoutsCompleted > 0 ? distinctDates[totalWorkoutsCompleted - 1] : "";
  const computedPrs = buildPersonalRecordsFromSets(sets).length;
  const flaggedPrs = sets.filter((s) => Boolean(s.isPr)).length;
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

  const weeklyTarget = Math.max(1, scheduledWeekdays.length || 3);
  const adherencePercentage = Math.min(
    100,
    Math.round((totalWorkoutsCompleted / weeklyTarget) * 100)
  );

  return {
    totalWorkoutsCompleted,
    adherencePercentage,
    currentStreakDays,
    lastWorkoutDate,
    recentPrCount,
    distinctDates,
  };
}

/**
 * Returns a strict Role-Scoped DTO for the authenticated user.
 * Athletes receive ONLY their own profile, check-ins, workouts, and non-private coach notes.
 * Head Coach Emilio receives the full club roster and health/injury telemetry.
 * Org/Platform admins receive seat, billing, and security audit metadata without clinical injury details (GDPR Art. 9).
 */
export async function buildScopedBootstrapPayloadWithMetrics(
  session: SessionPayload
): Promise<{ payload: BootstrapPayload; timings: BootstrapTimingMetrics }> {
  const totalStart = performance.now();
  if (isDatabaseConfigured()) {
    const { payload, timings } = await buildBootstrapFromPostgresWithMetrics(session, totalStart);
    if (payload) {
      return { payload, timings };
    }
  }
  const fallback = buildBootstrapFromCatalog(session);
  const totalMs = performance.now() - totalStart;
  return {
    payload: fallback,
    timings: { schemaMs: 0, wave1Ms: 0, queriesMs: 0, computeMs: totalMs, totalMs },
  };
}

export async function buildScopedBootstrapPayload(
  session: SessionPayload
): Promise<BootstrapPayload> {
  const { payload } = await buildScopedBootstrapPayloadWithMetrics(session);
  return payload;
}

async function buildBootstrapFromPostgresWithMetrics(
  session: SessionPayload,
  totalStart: number
): Promise<{ payload: BootstrapPayload | null; timings: BootstrapTimingMetrics }> {
  const timings: BootstrapTimingMetrics = {
    schemaMs: 0,
    wave1Ms: 0,
    queriesMs: 0,
    computeMs: 0,
    totalMs: 0,
  };

  try {
    const tSchemaStart = performance.now();
    await ensureExtendedBackendSchema();
    timings.schemaMs = performance.now() - tSchemaStart;

    const db = getDb();
    const orgFilter =
      session.organizationId && UUID_RE.test(session.organizationId)
        ? eq(organizations.id, session.organizationId)
        : eq(organizations.slug, "verin-rc");

    const tWave1Start = performance.now();
    const [orgRows, dbPrograms] = await Promise.all([
      db
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(orgFilter)
        .limit(1),
      fetchProgramsFromPostgres().catch(() => INITIAL_PROGRAMS),
    ]);
    timings.wave1Ms = performance.now() - tWave1Start;

    const orgRow = orgRows[0];
    const orgId = orgRow?.id || session.organizationId;
    const orgName = orgRow?.name || session.organizationName || "RcTraining • Verin FC";
    const programsList = dbPrograms.length > 0 ? dbPrograms : INITIAL_PROGRAMS;

    if (session.role === "athlete") {
      const targetEmail = session.email.toLowerCase();
      const tQueriesStart = performance.now();

      const [userRows, coachRows] = await Promise.all([
        db
          .select({
            id: users.id,
            nombre: users.nombre,
            avatarUrl: users.avatarUrl,
            futbolistaId: users.futbolistaId,
          })
          .from(users)
          .where(eq(users.email, targetEmail))
          .limit(1),
        db
          .select({
            nombre: users.nombre,
            avatarUrl: users.avatarUrl,
          })
          .from(users)
          .where(
            orgRow?.id
              ? and(eq(users.rol, "coach"), eq(users.organizationId, orgRow.id))
              : eq(users.rol, "coach")
          )
          .limit(1),
      ]);
      const dbUser = userRows[0];
      const coachUserRow = coachRows[0];

      const athId = dbUser?.futbolistaId || session.athleteId;
      const [dbAth] = athId
        ? await db.select().from(futbolistas).where(eq(futbolistas.id, athId)).limit(1)
        : await db.select().from(futbolistas).where(eq(futbolistas.email, targetEmail)).limit(1);

      if (!dbAth) {
        timings.queriesMs = performance.now() - tQueriesStart;
        timings.totalMs = performance.now() - totalStart;
        return { payload: null, timings };
      }
      if (orgRow?.id && dbAth.organizationId && dbAth.organizationId !== orgRow.id) {
        timings.queriesMs = performance.now() - tQueriesStart;
        timings.totalMs = performance.now() - totalStart;
        return { payload: null, timings };
      }

      // Strictly independent per-athlete telemetry queries scoped to verified dbAth.id
      const [
        latestCheckIns,
        injuries,
        companionRows,
        persistedSets,
        persistedMessages,
        persistedNotes,
      ] = await Promise.all([
        db
          .select()
          .from(atletaCheckins)
          .where(eq(atletaCheckins.futbolistaId, dbAth.id))
          .orderBy(desc(atletaCheckins.fecha))
          .limit(30),
        db
          .select()
          .from(dolenciasAtleta)
          .where(eq(dolenciasAtleta.futbolistaId, dbAth.id))
          .orderBy(desc(dolenciasAtleta.createdAt))
          .limit(20),
        db
          .select()
          .from(bonoboCompanion)
          .where(eq(bonoboCompanion.futbolistaId, dbAth.id))
          .limit(1),
        fetchRecentWorkoutSetsFromPostgres(dbAth.id, 150),
        fetchChatMessagesFromPostgres(session, dbAth.id).catch(() => []),
        fetchCoachNotesFromPostgres(session, dbAth.id).catch(() => []),
      ]);
      timings.queriesMs = performance.now() - tQueriesStart;

      const tComputeStart = performance.now();
      const companionRow = companionRows[0];

      const catalogBase = resolveMatchedCatalogAthlete(dbAth.email, dbAth.nombreCompleto);
      const unresolvedInjuries = injuries.filter((i) => !i.resuelta);
      const mappedActiveInjuries = unresolvedInjuries.map((inj) => ({
        id: inj.id,
        location: inj.zona,
        view: (inj.vista === "trasero" ? "back" : "front") as "front" | "side" | "back",
        severity: severityFromIntensity(inj.intensidad),
        details: inj.nota || undefined,
        flaggedAt: inj.fechaInicio,
      }));
      const injurySummary = summarizeActiveInjuries(mappedActiveInjuries);
      const latestCheckIn = latestCheckIns[0];
      const scheduledWeekdays = parseWeekdays(dbAth.diasSesion, dbAth.squad);
      const telemetryStats = computeAthleteTelemetryStats(persistedSets, scheduledWeekdays);

      const assignedProgram =
        programsList.find((p) => p.id === dbAth.assignedProgramId) || programsList[0];
      const todayIso = getMadridTodayIsoDate();
      const todayWeekday = getMadridWeekdayKey();
      const todaySets = filterSetsForDate(persistedSets, todayIso);
      const persistedStatus: AthleteProfile["status"] =
        injurySummary.hasInjury
          ? "needs_attention"
          : dbAth.estatus === "needs_attention" || dbAth.estatus === "inactive"
            ? dbAth.estatus
            : "active";

      const resolvedAvatar =
        dbUser?.avatarUrl || createInitialsAvatarDataUrl(dbUser?.nombre || dbAth.nombreCompleto);

      const selfAthlete: AthleteProfile = {
        id: dbAth.id,
        name: dbAth.nombreCompleto,
        email: dbAth.email || session.email,
        avatarUrl: resolvedAvatar,
        status: persistedStatus,
        squad: dbAth.squad,
        isActive: dbAth.isActive ?? true,
        sleepHours: latestCheckIn ? Number(latestCheckIn.sleepHours) : 0,
        age: dbAth.edad || catalogBase?.age || 22,
        heightCm: dbAth.alturaCm || catalogBase?.heightCm || 178,
        weightKg: Number(dbAth.pesoKg) || catalogBase?.weightKg || 75,
        experienceLevel: `${dbAth.squad} • ${dbAth.posicion}`,
        assignedCoachId: "usr-coach-1",
        assignedCoachName: coachUserRow?.nombre || "Emilio Pazos",
        assignedProgramId: assignedProgram.id,
        assignedProgramTitle: assignedProgram.title,
        scheduledWeekdays,
        totalWorkoutsCompleted: telemetryStats.totalWorkoutsCompleted,
        adherencePercentage: telemetryStats.adherencePercentage,
        currentStreakDays: telemetryStats.currentStreakDays,
        lastWorkoutDate: telemetryStats.lastWorkoutDate,
        recentPrCount: telemetryStats.recentPrCount,
        trainingGoal: dbAth.trainingGoal || catalogBase?.trainingGoal || "Fuerza y prevención",
        fatigueLevel:
          (latestCheckIn?.fatigueLevel as AthleteProfile["fatigueLevel"]) || "low",
        readinessScore: latestCheckIn?.readinessScore ?? 0,
        activeInjuries: mappedActiveInjuries,
        injuryStatus: injurySummary,
        priorityRank: injurySummary.hasInjury ? 1 : 10,
      };

      const selfUser: User = {
        id: dbUser?.id || session.userId,
        name: dbUser?.nombre || session.name,
        email: session.email,
        role: "athlete",
        avatarUrl: resolvedAvatar,
        organizationId: orgId,
        organizationName: orgName,
      };

      const coachDisplayUser: User = {
        id: "usr-coach-1",
        name: coachUserRow?.nombre || "Emilio Pazos",
        email: "",
        role: "coach",
        avatarUrl:
          coachUserRow?.avatarUrl ||
          createInitialsAvatarDataUrl(coachUserRow?.nombre || "Emilio Pazos"),
        organizationId: orgId,
        organizationName: orgName,
      };

      const mappedCheckIns: CheckIn[] = latestCheckIns.map((c) => {
        const dayInjuries = injuries.filter((inj) => inj.fechaInicio === c.fecha);
        const injuryLocations =
          dayInjuries.length > 0 ? dayInjuries.map((inj) => inj.zona) : undefined;
        const injuryLocation =
          c.injuryLocation ||
          (injuryLocations && injuryLocations.length > 0
            ? injuryLocations.join(" • ")
            : undefined);
        const injurySeverity =
          (c.injurySeverity as CheckIn["injurySeverity"] | null) ||
          (dayInjuries[0] ? severityFromIntensity(dayInjuries[0].intensidad) : undefined);

        return {
          id: c.id,
          athleteId: dbAth.id,
          athleteName: dbAth.nombreCompleto,
          date: c.fecha,
          readinessScore: c.readinessScore,
          sorenessScore: c.sorenessScore,
          fatigueLevel: (c.fatigueLevel as CheckIn["fatigueLevel"]) || "low",
          sleepHours: Number(c.sleepHours),
          hasInjury: c.hasInjury,
          injuryLocation,
          injuryLocations,
          injurySeverity,
          notes: c.notes || undefined,
        };
      });

      const todaySessionMatch = resolveAthleteSessionForWeekday(
        selfAthlete,
        programsList,
        todayWeekday
      );
      const isRestDay = todaySessionMatch === null;
      const plannedDay = isRestDay ? undefined : todaySessionMatch.programDay || assignedProgram.days[0];
      const plannedSetsCount = plannedDay
        ? getMainSetPrescriptions(plannedDay.prescriptions).reduce(
            (acc, rx) => acc + (rx.sets || 0),
            0
          )
        : 0;
      const todayMainSetsCount = todaySets.filter(isXpEligibleSet).length;
      const isTodayCompleted =
        !isRestDay &&
        todayMainSetsCount > 0 &&
        plannedSetsCount > 0 &&
        todayMainSetsCount >= plannedSetsCount;

      timings.computeMs = performance.now() - tComputeStart;
      timings.totalMs = performance.now() - totalStart;

      return {
        timings,
        payload: {
          dataSource: "neon-postgres",
          companionSeed: companionRow
            ? {
                level: companionRow.nivel,
                xp: companionRow.xp,
                bananas: companionRow.platanos,
                streakShields: companionRow.rachaEscudos,
                hydratedDate: companionRow.hidratadoFecha,
                extraState:
                  companionRow.extraState && typeof companionRow.extraState === "object"
                    ? (companionRow.extraState as Record<string, unknown>)
                    : null,
                completedWorkoutDates: telemetryStats.distinctDates,
              }
            : telemetryStats.distinctDates.length > 0
              ? {
                  level: 1,
                  xp: 0,
                  bananas: 0,
                  streakShields: 1,
                  hydratedDate: null,
                  extraState: null,
                  completedWorkoutDates: telemetryStats.distinctDates,
                }
              : undefined,
          state: {
            currentRole: "athlete",
            users: [selfUser, coachDisplayUser],
            athletes: [selfAthlete],
            exercises: INITIAL_EXERCISES,
            programs: assignedProgram ? [assignedProgram] : [],
            workoutHistory: persistedSets,
            activeSession: {
              ...INITIAL_WORKOUT_SESSION,
              athleteId: dbAth.id,
              programId: assignedProgram.id,
              programTitle: assignedProgram.title,
              dayName: isRestDay
                ? "Rest & Recovery Day"
                : plannedDay?.name || INITIAL_WORKOUT_SESSION.dayName,
              dayNumber: isRestDay ? 0 : plannedDay?.dayNumber || 1,
              sets: todaySets,
              status: isTodayCompleted ? "completed" : "in_progress",
              completedAt: isTodayCompleted
                ? todaySets[0]?.completedAt || new Date().toISOString()
                : undefined,
            },
            notes: persistedNotes,
            checkIns: mappedCheckIns,
            messages: persistedMessages,
            invoices: [],
            auditLogs: [],
          },
        },
      };
    }

    if (session.role === "coach") {
      const tQueriesStart = performance.now();

      // Resolve organization-scoped users & athlete roster FIRST before loading telemetry
      const [dbUsers, dbAthletes] = await Promise.all([
        db
          .select({
            id: users.id,
            nombre: users.nombre,
            email: users.email,
            rol: users.rol,
            avatarUrl: users.avatarUrl,
            organizationId: users.organizationId,
            futbolistaId: users.futbolistaId,
          })
          .from(users)
          .where(orgRow?.id ? eq(users.organizationId, orgRow.id) : undefined),
        db
          .select()
          .from(futbolistas)
          .where(orgRow?.id ? eq(futbolistas.organizationId, orgRow.id) : undefined),
      ]);

      if (dbAthletes.length === 0) {
        timings.queriesMs = performance.now() - tQueriesStart;
        timings.totalMs = performance.now() - totalStart;
        return { payload: null, timings };
      }

      const rosterIds = dbAthletes.map((a) => a.id);

      // Parallelize dependent coach queries strictly scoped to verified rosterIds
      const [
        dbCheckIns,
        dbInjuries,
        dbAudits,
        allRecentSets,
        persistedMessages,
        persistedNotes,
      ] = await Promise.all([
        db
          .select()
          .from(atletaCheckins)
          .where(inArray(atletaCheckins.futbolistaId, rosterIds))
          .orderBy(desc(atletaCheckins.fecha))
          .limit(120),
        db
          .select()
          .from(dolenciasAtleta)
          .where(inArray(dolenciasAtleta.futbolistaId, rosterIds))
          .orderBy(desc(dolenciasAtleta.createdAt))
          .limit(120),
        db
          .select({
            id: auditLogs.id,
            creadoEn: auditLogs.creadoEn,
            actorEmail: auditLogs.actorEmail,
            accion: auditLogs.accion,
            objetivo: auditLogs.objetivo,
            status: auditLogs.status,
          })
          .from(auditLogs)
          .orderBy(desc(auditLogs.creadoEn))
          .limit(60),
        fetchAllRecentWorkoutSetsFromPostgres(400, rosterIds),
        fetchChatMessagesFromPostgres(session, undefined, rosterIds).catch(() => []),
        fetchCoachNotesFromPostgres(session, undefined, rosterIds).catch(() => []),
      ]);
      timings.queriesMs = performance.now() - tQueriesStart;

      const tComputeStart = performance.now();
      const setsByAthlete = new Map<string, WorkoutSet[]>();
      for (const s of allRecentSets) {
        if (!s.athleteId) continue;
        const arr = setsByAthlete.get(s.athleteId) || [];
        arr.push(s);
        setsByAthlete.set(s.athleteId, arr);
      }

      const avatarByAthleteId = new Map<string, string>();
      const avatarByEmail = new Map<string, string>();
      for (const u of dbUsers) {
        if (u.avatarUrl) {
          if (u.futbolistaId) avatarByAthleteId.set(u.futbolistaId, u.avatarUrl);
          avatarByEmail.set(u.email.toLowerCase(), u.avatarUrl);
        }
      }

      const mappedUsers: User[] = dbUsers.map((u) => ({
        id: u.id,
        name: u.nombre,
        email: u.email,
        role: mapDbRole(u.rol),
        avatarUrl: u.avatarUrl || createInitialsAvatarDataUrl(u.nombre),
        organizationId: u.organizationId || orgId,
        organizationName: orgName,
      }));

      const rawMappedAthletes: AthleteProfile[] = dbAthletes.map((ath) => {
        const catalogBase = resolveMatchedCatalogAthlete(ath.email, ath.nombreCompleto);
        const latestChk = dbCheckIns.find((c) => c.futbolistaId === ath.id);
        const unresolvedInjuries = dbInjuries.filter(
          (i) => i.futbolistaId === ath.id && !i.resuelta
        );
        const mappedActiveInjuries = unresolvedInjuries.map((inj) => ({
          id: inj.id,
          location: inj.zona,
          view: (inj.vista === "trasero" ? "back" : "front") as "front" | "side" | "back",
          severity: severityFromIntensity(inj.intensidad),
          details: inj.nota || undefined,
          flaggedAt: inj.fechaInicio,
        }));
        const injurySummary = summarizeActiveInjuries(mappedActiveInjuries);
        const scheduledWeekdays = parseWeekdays(ath.diasSesion, ath.squad);
        const athleteSets = setsByAthlete.get(ath.id) || [];
        const telemetryStats = computeAthleteTelemetryStats(athleteSets, scheduledWeekdays);
        const assignedProg =
          programsList.find((p) => p.id === ath.assignedProgramId) || programsList[0];
        const persistedStatus: AthleteProfile["status"] =
          injurySummary.hasInjury
            ? "needs_attention"
            : ath.estatus === "needs_attention" || ath.estatus === "inactive"
              ? ath.estatus
              : "active";

        const athAvatar =
          avatarByAthleteId.get(ath.id) ||
          (ath.email ? avatarByEmail.get(ath.email.toLowerCase()) : undefined) ||
          createInitialsAvatarDataUrl(ath.nombreCompleto);

        const profileDraft: AthleteProfile = {
          id: ath.id,
          name: ath.nombreCompleto,
          email: ath.email || "",
          avatarUrl: athAvatar,
          status: persistedStatus,
          squad: ath.squad,
          isActive: ath.isActive ?? true,
          sleepHours: latestChk ? Number(latestChk.sleepHours) : 0,
          age: ath.edad || catalogBase?.age || 22,
          heightCm: ath.alturaCm || catalogBase?.heightCm || 178,
          weightKg: Number(ath.pesoKg) || catalogBase?.weightKg || 75,
          experienceLevel: `${ath.squad} • ${ath.posicion}`,
          assignedCoachId: session.userId,
          assignedCoachName: session.name || "Emilio Pazos",
          assignedProgramId: assignedProg.id,
          assignedProgramTitle: assignedProg.title,
          scheduledWeekdays,
          totalWorkoutsCompleted: telemetryStats.totalWorkoutsCompleted,
          adherencePercentage: telemetryStats.adherencePercentage,
          currentStreakDays: telemetryStats.currentStreakDays,
          lastWorkoutDate: telemetryStats.lastWorkoutDate,
          recentPrCount: telemetryStats.recentPrCount,
          trainingGoal: ath.trainingGoal || catalogBase?.trainingGoal || "Fuerza y prevención",
          fatigueLevel:
            (latestChk?.fatigueLevel as AthleteProfile["fatigueLevel"]) || "low",
          readinessScore: latestChk?.readinessScore ?? 0,
          activeInjuries: mappedActiveInjuries,
          injuryStatus: injurySummary,
          priorityRank: 5,
        };
        return {
          ...profileDraft,
          priorityRank: getAthleteUrgency(profileDraft).priorityRank,
        };
      });

      const mappedAthletes = deduplicateAthletesByIdentity(rawMappedAthletes).sort(
        compareAthletesByUrgency
      );

      const todayIso = getMadridTodayIsoDate();
      const coachTodaySets = filterSetsForDate(allRecentSets, todayIso);

      timings.computeMs = performance.now() - tComputeStart;
      timings.totalMs = performance.now() - totalStart;

      return {
        timings,
        payload: {
          dataSource: "neon-postgres",
          state: {
            currentRole: "coach",
            users: mappedUsers,
            athletes: mappedAthletes,
            exercises: INITIAL_EXERCISES,
            programs: programsList,
            workoutHistory: allRecentSets,
            activeSession: {
              ...INITIAL_WORKOUT_SESSION,
              programId: programsList[0].id,
              programTitle: programsList[0].title,
              sets: coachTodaySets,
              status: "in_progress",
            },
            notes: persistedNotes,
            checkIns: dbCheckIns.map((c) => {
              const ath = mappedAthletes.find((a) => a.id === c.futbolistaId);
              const dayInjuries = dbInjuries.filter(
                (inj) => inj.futbolistaId === c.futbolistaId && inj.fechaInicio === c.fecha
              );
              const injuryLocations =
                dayInjuries.length > 0 ? dayInjuries.map((inj) => inj.zona) : undefined;
              const injuryLocation =
                c.injuryLocation ||
                (injuryLocations && injuryLocations.length > 0
                  ? injuryLocations.join(" • ")
                  : undefined);
              const injurySeverity =
                (c.injurySeverity as CheckIn["injurySeverity"] | null) ||
                (dayInjuries[0] ? severityFromIntensity(dayInjuries[0].intensidad) : undefined);
              return {
                id: c.id,
                athleteId: c.futbolistaId,
                athleteName: ath?.name || "Athlete",
                date: c.fecha,
                readinessScore: c.readinessScore,
                sorenessScore: c.sorenessScore,
                fatigueLevel: (c.fatigueLevel as CheckIn["fatigueLevel"]) || "low",
                sleepHours: Number(c.sleepHours),
                hasInjury: c.hasInjury,
                injuryLocation,
                injuryLocations,
                injurySeverity,
                notes: c.notes || undefined,
              };
            }),
            messages: persistedMessages,
            invoices: [],
            auditLogs: dbAudits
              .filter((row) => !isAuthPrivacyAuditAction(row.accion))
              .map((row) => {
                const emailKey = (row.actorEmail || "").trim().toLowerCase();
                const matchedUser = emailKey
                  ? mappedUsers.find((u) => u.email.toLowerCase() === emailKey)
                  : undefined;
                return {
                  id: row.id,
                  timestamp: row.creadoEn.toISOString(),
                  actorName: matchedUser?.name || "System",
                  action: row.accion,
                  target:
                    row.objetivo && row.objetivo.includes("@")
                      ? "Account"
                      : row.objetivo || "-",
                  status: mapAuditStatus(row.status),
                };
              }),
          },
        },
      };
    }

    // org_admin / platform_admin: stripped of clinical Art. 9 injury telemetry
    const tQueriesStart = performance.now();
    const [dbUsers, dbAudits] = await Promise.all([
      db
        .select({
          id: users.id,
          nombre: users.nombre,
          email: users.email,
          rol: users.rol,
          avatarUrl: users.avatarUrl,
          organizationId: users.organizationId,
        })
        .from(users)
        .where(orgRow?.id ? eq(users.organizationId, orgRow.id) : undefined),
      db
        .select({
          id: auditLogs.id,
          creadoEn: auditLogs.creadoEn,
          actorEmail: auditLogs.actorEmail,
          accion: auditLogs.accion,
          objetivo: auditLogs.objetivo,
          status: auditLogs.status,
        })
        .from(auditLogs)
        .orderBy(desc(auditLogs.creadoEn))
        .limit(30),
    ]);
    timings.queriesMs = performance.now() - tQueriesStart;

    const tComputeStart = performance.now();
    const adminState: CoachProState = {
      currentRole: session.role,
      users: dbUsers.map((u) => ({
        id: u.id,
        name: u.nombre,
        email: u.email,
        role: mapDbRole(u.rol),
        avatarUrl: u.avatarUrl || createInitialsAvatarDataUrl(u.nombre),
        organizationId: u.organizationId || orgId,
        organizationName: orgName,
      })),
      athletes: [],
      exercises: INITIAL_EXERCISES,
      programs: programsList,
      activeSession: { ...INITIAL_WORKOUT_SESSION, sets: [] },
      notes: [],
      checkIns: [],
      messages: [],
      invoices: INITIAL_INVOICES,
      auditLogs: dbAudits.map((row) => ({
        id: row.id,
        timestamp: row.creadoEn.toISOString(),
        actorName: row.actorEmail || "System",
        action: row.accion,
        target: row.objetivo || "-",
        status: mapAuditStatus(row.status),
      })),
    };
    timings.computeMs = performance.now() - tComputeStart;
    timings.totalMs = performance.now() - totalStart;

    return {
      timings,
      payload: {
        dataSource: "neon-postgres",
        state: adminState,
      },
    };
  } catch {
    timings.totalMs = performance.now() - totalStart;
    return { payload: null, timings };
  }
}

function buildBootstrapFromCatalog(session: SessionPayload): BootstrapPayload {
  if (session.role === "athlete") {
    const matchedAthlete =
      resolveMatchedCatalogAthlete(session.email, session.athleteId) ||
      {
        id: session.athleteId || session.userId,
        name: session.name,
        email: session.email,
        avatarUrl: createInitialsAvatarDataUrl(session.name),
        status: "active" as const,
        squad: "Verin FC",
        isActive: true,
        sleepHours: 0,
        age: 22,
        heightCm: 178,
        weightKg: 75,
        experienceLevel: "Verin FC • Athlete",
        assignedCoachId: "usr-coach-1",
        assignedCoachName: "Emilio Pazos",
        assignedProgramId: INITIAL_PROGRAMS[0].id,
        assignedProgramTitle: INITIAL_PROGRAMS[0].title,
        scheduledWeekdays: ["tue", "wed", "thu", "fri"] as WeekdayKey[],
        totalWorkoutsCompleted: 0,
        adherencePercentage: 0,
        currentStreakDays: 0,
        lastWorkoutDate: "",
        recentPrCount: 0,
        trainingGoal: "Fuerza y acondicionamiento",
        fatigueLevel: "low" as const,
        readinessScore: 0,
        injuryStatus: {
          hasInjury: false,
          injuryLocation: "None",
          severity: "mild" as const,
          details: "",
          flaggedAt: "",
        },
        priorityRank: 10,
      };

    const selfUser: User = {
      id: session.userId,
      name: session.name,
      email: session.email,
      role: "athlete",
      avatarUrl: createInitialsAvatarDataUrl(session.name),
      organizationId: session.organizationId,
      organizationName: session.organizationName,
    };

    const coachSummary: User = {
      id: "usr-coach-1",
      name: "Emilio Pazos",
      email: "",
      role: "coach",
      avatarUrl: createInitialsAvatarDataUrl("Emilio Pazos"),
      organizationId: session.organizationId,
      organizationName: session.organizationName,
    };

    const todayWeekday = getMadridWeekdayKey();
    const todayMatch = resolveAthleteSessionForWeekday(matchedAthlete, INITIAL_PROGRAMS, todayWeekday);
    const isRestDay = todayMatch === null;
    const assignedProg =
      todayMatch?.program ||
      INITIAL_PROGRAMS.find((p) => p.id === matchedAthlete.assignedProgramId) ||
      INITIAL_PROGRAMS[0];
    const plannedDay = isRestDay ? undefined : todayMatch?.programDay || assignedProg.days[0];
    const scopedAthleteProfile: AthleteProfile = {
      ...matchedAthlete,
      email: session.email,
    };

    return {
      dataSource: "local-vault",
      state: {
        currentRole: "athlete",
        users: [selfUser, coachSummary],
        athletes: [scopedAthleteProfile],
        exercises: INITIAL_EXERCISES,
        programs: assignedProg ? [assignedProg] : [],
        workoutHistory: [],
        activeSession: {
          ...INITIAL_WORKOUT_SESSION,
          athleteId: matchedAthlete.id,
          programId: assignedProg.id,
          programTitle: assignedProg.title,
          dayName: isRestDay
            ? "Rest & Recovery Day"
            : plannedDay?.name || INITIAL_WORKOUT_SESSION.dayName,
          dayNumber: isRestDay ? 0 : plannedDay?.dayNumber || 1,
          sets: [],
          status: "in_progress",
        },
        notes: [],
        checkIns: [],
        messages: [],
        invoices: [],
        auditLogs: [],
      },
    };
  }

  if (session.role === "coach") {
    return {
      dataSource: "local-vault",
      state: {
        currentRole: "coach",
        users: INITIAL_USERS,
        athletes: INITIAL_ATHLETES,
        exercises: INITIAL_EXERCISES,
        programs: INITIAL_PROGRAMS,
        workoutHistory: [],
        activeSession: INITIAL_WORKOUT_SESSION,
        notes: [],
        checkIns: [],
        messages: [],
        invoices: INITIAL_INVOICES,
        auditLogs: [],
      },
    };
  }

  // org_admin / platform_admin: seat/invoice/audit view without athlete clinical injury telemetry
  return {
    dataSource: "local-vault",
    state: {
      currentRole: session.role,
      users: INITIAL_USERS,
      athletes: [],
      exercises: INITIAL_EXERCISES,
      programs: INITIAL_PROGRAMS,
      workoutHistory: [],
      activeSession: { ...INITIAL_WORKOUT_SESSION, sets: [] },
      notes: [],
      checkIns: [],
      messages: [],
      invoices: INITIAL_INVOICES,
      auditLogs: [],
    },
  };
}
