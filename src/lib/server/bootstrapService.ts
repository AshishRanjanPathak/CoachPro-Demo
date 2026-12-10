import { desc, eq } from "drizzle-orm";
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
import type { SessionPayload } from "@/lib/server/authCrypto";
import { fetchRecentWorkoutSetsFromPostgres } from "@/lib/server/repositories/postgresDataRepository";
import {
  INITIAL_AUDIT_LOGS,
  INITIAL_ATHLETES,
  INITIAL_CHECKINS,
  INITIAL_COACH_NOTES,
  INITIAL_EXERCISES,
  INITIAL_INVOICES,
  INITIAL_MESSAGES,
  INITIAL_PROGRAMS,
  INITIAL_USERS,
  INITIAL_WORKOUT_SESSION,
} from "@/lib/server/seedCatalog";
import type { CoachProState } from "@/lib/store";
import type { AthleteProfile, CheckIn, User, UserRole, WeekdayKey } from "@/types";

export interface BootstrapPayload {
  state: CoachProState;
  companionSeed?: {
    level: number;
    xp: number;
    bananas: number;
    streakShields: number;
    hydratedDate: string | null;
  };
  dataSource: "neon-postgres" | "local-vault";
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

/**
 * Returns a strict Role-Scoped DTO for the authenticated user.
 * Athletes receive ONLY their own profile, check-ins, workouts, and non-private coach notes.
 * Head Coach Emilio receives the full club roster and health/injury telemetry.
 * Org/Platform admins receive seat, billing, and security audit metadata without clinical injury details (GDPR Art. 9).
 */
export async function buildScopedBootstrapPayload(
  session: SessionPayload
): Promise<BootstrapPayload> {
  if (isDatabaseConfigured()) {
    const fromDb = await buildBootstrapFromPostgres(session);
    if (fromDb) {
      return fromDb;
    }
  }
  return buildBootstrapFromCatalog(session);
}

async function buildBootstrapFromPostgres(
  session: SessionPayload
): Promise<BootstrapPayload | null> {
  try {
    const db = getDb();
    const [orgRow] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.slug, "verin-rc"))
      .limit(1);

    const orgId = orgRow?.id || session.organizationId;
    const orgName = orgRow?.name || session.organizationName || "RcTraining • Verin FC";

    if (session.role === "athlete") {
      const targetEmail = session.email.toLowerCase();
      const [dbUser] = await db
        .select()
        .from(users)
        .where(eq(users.email, targetEmail))
        .limit(1);

      const athId = dbUser?.futbolistaId || session.athleteId;
      const [dbAth] = athId
        ? await db.select().from(futbolistas).where(eq(futbolistas.id, athId)).limit(1)
        : await db.select().from(futbolistas).where(eq(futbolistas.email, targetEmail)).limit(1);

      if (!dbAth) return null;

      const latestCheckIns = await db
        .select()
        .from(atletaCheckins)
        .where(eq(atletaCheckins.futbolistaId, dbAth.id))
        .orderBy(desc(atletaCheckins.fecha))
        .limit(30);

      const injuries = await db
        .select()
        .from(dolenciasAtleta)
        .where(eq(dolenciasAtleta.futbolistaId, dbAth.id))
        .orderBy(desc(dolenciasAtleta.createdAt))
        .limit(10);

      const [companionRow] = await db
        .select()
        .from(bonoboCompanion)
        .where(eq(bonoboCompanion.futbolistaId, dbAth.id))
        .limit(1);

      const catalogBase = resolveMatchedCatalogAthlete(dbAth.email, dbAth.nombreCompleto);
      const activeInjury = injuries.find((i) => !i.resuelta);
      const latestCheckIn = latestCheckIns[0];

      const selfAthlete: AthleteProfile = {
        id: dbAth.id,
        name: dbAth.nombreCompleto,
        email: dbAth.email || session.email,
        avatarUrl: createInitialsAvatarDataUrl(dbAth.nombreCompleto),
        status: activeInjury ? "needs_attention" : catalogBase?.status || "active",
        squad: dbAth.squad,
        sleepHours: latestCheckIn ? Number(latestCheckIn.sleepHours) : catalogBase?.sleepHours ?? 7.8,
        age: dbAth.edad || catalogBase?.age || 22,
        heightCm: dbAth.alturaCm || catalogBase?.heightCm || 178,
        weightKg: Number(dbAth.pesoKg) || catalogBase?.weightKg || 75,
        experienceLevel: `${dbAth.squad} • ${dbAth.posicion}`,
        assignedCoachId: "usr-coach-1",
        assignedCoachName: "Emilio Pazos",
        assignedProgramId: INITIAL_PROGRAMS[0].id,
        assignedProgramTitle: INITIAL_PROGRAMS[0].title,
        scheduledWeekdays: parseWeekdays(dbAth.diasSesion, dbAth.squad),
        totalWorkoutsCompleted: catalogBase?.totalWorkoutsCompleted ?? 0,
        adherencePercentage: catalogBase?.adherencePercentage ?? 100,
        currentStreakDays: catalogBase?.currentStreakDays ?? 0,
        lastWorkoutDate: catalogBase?.lastWorkoutDate ?? "",
        recentPrCount: catalogBase?.recentPrCount ?? 0,
        trainingGoal: dbAth.trainingGoal || catalogBase?.trainingGoal || "Fuerza y prevención",
        fatigueLevel:
          (latestCheckIn?.fatigueLevel as AthleteProfile["fatigueLevel"]) ||
          catalogBase?.fatigueLevel ||
          "low",
        readinessScore: latestCheckIn?.readinessScore ?? catalogBase?.readinessScore ?? 8,
        injuryStatus: activeInjury
          ? {
              hasInjury: true,
              injuryLocation: activeInjury.zona,
              severity: activeInjury.intensidad >= 4 ? "moderate" : "mild",
              details: activeInjury.nota || activeInjury.zona,
              flaggedAt: activeInjury.fechaInicio,
            }
          : catalogBase?.injuryStatus || {
              hasInjury: false,
              injuryLocation: "None",
              severity: "mild",
              details: "",
              flaggedAt: "",
            },
        priorityRank: catalogBase?.priorityRank ?? 10,
      };

      const selfUser: User = {
        id: dbUser?.id || session.userId,
        name: dbUser?.nombre || session.name,
        email: session.email,
        role: "athlete",
        avatarUrl: createInitialsAvatarDataUrl(dbUser?.nombre || session.name),
        organizationId: orgId,
        organizationName: orgName,
      };

      const coachDisplayUser: User = {
        id: "usr-coach-1",
        name: "Emilio Pazos",
        email: "coach@rctraining.internal",
        role: "coach",
        avatarUrl: createInitialsAvatarDataUrl("Emilio Pazos"),
        organizationId: orgId,
        organizationName: orgName,
      };

      const mappedCheckIns: CheckIn[] = latestCheckIns.map((c) => ({
        id: c.id,
        athleteId: dbAth.id,
        athleteName: dbAth.nombreCompleto,
        date: c.fecha,
        readinessScore: c.readinessScore,
        sorenessScore: c.sorenessScore,
        fatigueLevel: (c.fatigueLevel as CheckIn["fatigueLevel"]) || "low",
        sleepHours: Number(c.sleepHours),
        hasInjury: c.hasInjury,
        notes: c.notes || undefined,
      }));
      const persistedSets = await fetchRecentWorkoutSetsFromPostgres(dbAth.id, 50);

      return {
        dataSource: "neon-postgres",
        companionSeed: companionRow
          ? {
              level: companionRow.nivel,
              xp: companionRow.xp,
              bananas: companionRow.platanos,
              streakShields: companionRow.rachaEscudos,
              hydratedDate: companionRow.hidratadoFecha,
            }
          : undefined,
        state: {
          currentRole: "athlete",
          users: [selfUser, coachDisplayUser],
          athletes: [selfAthlete],
          exercises: INITIAL_EXERCISES,
          programs: INITIAL_PROGRAMS,
          activeSession: {
            ...INITIAL_WORKOUT_SESSION,
            athleteId: dbAth.id,
            sets:
              persistedSets.length > 0
                ? persistedSets
                : catalogBase
                  ? INITIAL_WORKOUT_SESSION.sets
                  : [],
          },
          notes: catalogBase
            ? INITIAL_COACH_NOTES.filter(
                (n) => n.athleteId === catalogBase.id && !n.isPrivate
              ).map((n) => ({ ...n, athleteId: dbAth.id }))
            : [],
          checkIns:
            mappedCheckIns.length > 0
              ? mappedCheckIns
              : catalogBase
                ? INITIAL_CHECKINS.filter((c) => c.athleteId === catalogBase.id).map((c) => ({
                    ...c,
                    athleteId: dbAth.id,
                  }))
                : [],
          messages: catalogBase
            ? INITIAL_MESSAGES.filter(
                (m) => m.senderId === catalogBase.id || m.recipientId === catalogBase.id
              ).map((m) => ({
                ...m,
                senderId: m.senderId === catalogBase.id ? selfUser.id : m.senderId,
                recipientId: m.recipientId === catalogBase.id ? selfUser.id : m.recipientId,
              }))
            : [],
          invoices: [],
          auditLogs: [],
        },
      };
    }

    if (session.role === "coach") {
      const dbUsers = await db.select().from(users);
      const dbAthletes = await db.select().from(futbolistas);
      if (dbAthletes.length === 0) return null;

      const dbCheckIns = await db
        .select()
        .from(atletaCheckins)
        .orderBy(desc(atletaCheckins.fecha))
        .limit(100);
      const dbInjuries = await db
        .select()
        .from(dolenciasAtleta)
        .orderBy(desc(dolenciasAtleta.createdAt))
        .limit(100);
      const dbAudits = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.creadoEn))
        .limit(30);

      const mappedUsers: User[] = dbUsers.map((u) => ({
        id: u.id,
        name: u.nombre,
        email: u.email,
        role: mapDbRole(u.rol),
        avatarUrl: createInitialsAvatarDataUrl(u.nombre),
        organizationId: u.organizationId || orgId,
        organizationName: orgName,
      }));

      const mappedAthletes: AthleteProfile[] = dbAthletes.map((ath, idx) => {
        const catalogBase = resolveMatchedCatalogAthlete(ath.email, ath.nombreCompleto);
        const latestChk = dbCheckIns.find((c) => c.futbolistaId === ath.id);
        const activeInjury = dbInjuries.find((i) => i.futbolistaId === ath.id && !i.resuelta);

        return {
          id: ath.id,
          name: ath.nombreCompleto,
          email: ath.email || "",
          avatarUrl: createInitialsAvatarDataUrl(ath.nombreCompleto),
          status: activeInjury ? "needs_attention" : catalogBase?.status || "active",
          squad: ath.squad,
          sleepHours: latestChk ? Number(latestChk.sleepHours) : catalogBase?.sleepHours ?? 7.8,
          age: ath.edad || catalogBase?.age || 22,
          heightCm: ath.alturaCm || catalogBase?.heightCm || 178,
          weightKg: Number(ath.pesoKg) || catalogBase?.weightKg || 75,
          experienceLevel: `${ath.squad} • ${ath.posicion}`,
          assignedCoachId: session.userId,
          assignedCoachName: "Emilio Pazos",
          assignedProgramId: INITIAL_PROGRAMS[0].id,
          assignedProgramTitle: INITIAL_PROGRAMS[0].title,
          scheduledWeekdays: parseWeekdays(ath.diasSesion, ath.squad),
          totalWorkoutsCompleted: catalogBase?.totalWorkoutsCompleted ?? 0,
          adherencePercentage: catalogBase?.adherencePercentage ?? 90,
          currentStreakDays: catalogBase?.currentStreakDays ?? 0,
          lastWorkoutDate: catalogBase?.lastWorkoutDate ?? "",
          recentPrCount: catalogBase?.recentPrCount ?? 0,
          trainingGoal: ath.trainingGoal || catalogBase?.trainingGoal || "Fuerza y prevención",
          fatigueLevel:
            (latestChk?.fatigueLevel as AthleteProfile["fatigueLevel"]) ||
            catalogBase?.fatigueLevel ||
            "low",
          readinessScore: latestChk?.readinessScore ?? catalogBase?.readinessScore ?? 8,
          injuryStatus: activeInjury
            ? {
                hasInjury: true,
                injuryLocation: activeInjury.zona,
                severity: activeInjury.intensidad >= 4 ? "moderate" : "mild",
                details: activeInjury.nota || activeInjury.zona,
                flaggedAt: activeInjury.fechaInicio,
              }
            : catalogBase?.injuryStatus || {
                hasInjury: false,
                injuryLocation: "None",
                severity: "mild",
                details: "",
                flaggedAt: "",
              },
          priorityRank: catalogBase?.priorityRank ?? idx + 1,
        };
      });

      return {
        dataSource: "neon-postgres",
        state: {
          currentRole: "coach",
          users: mappedUsers,
          athletes: mappedAthletes,
          exercises: INITIAL_EXERCISES,
          programs: INITIAL_PROGRAMS,
          activeSession: INITIAL_WORKOUT_SESSION,
          notes: INITIAL_COACH_NOTES,
          checkIns:
            dbCheckIns.length > 0
              ? dbCheckIns.map((c) => {
                  const ath = mappedAthletes.find((a) => a.id === c.futbolistaId);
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
                    notes: c.notes || undefined,
                  };
                })
              : INITIAL_CHECKINS,
          messages: INITIAL_MESSAGES,
          invoices: INITIAL_INVOICES,
          auditLogs:
            dbAudits.length > 0
              ? dbAudits.map((row) => ({
                  id: row.id,
                  timestamp: row.creadoEn.toISOString(),
                  actorName: row.actorEmail || "System",
                  action: row.accion,
                  target: row.objetivo || "-",
                  status: mapAuditStatus(row.status),
                }))
              : INITIAL_AUDIT_LOGS,
        },
      };
    }

    // org_admin / platform_admin: stripped of clinical Art. 9 injury telemetry
    const dbUsers = await db.select().from(users);
    const dbAudits = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.creadoEn))
      .limit(30);

    return {
      dataSource: "neon-postgres",
      state: {
        currentRole: session.role,
        users: dbUsers.map((u) => ({
          id: u.id,
          name: u.nombre,
          email: u.email,
          role: mapDbRole(u.rol),
          avatarUrl: createInitialsAvatarDataUrl(u.nombre),
          organizationId: u.organizationId || orgId,
          organizationName: orgName,
        })),
        athletes: [],
        exercises: INITIAL_EXERCISES,
        programs: INITIAL_PROGRAMS,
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
      },
    };
  } catch {
    return null;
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
        sleepHours: 7.5,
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
        adherencePercentage: 100,
        currentStreakDays: 0,
        lastWorkoutDate: "",
        recentPrCount: 0,
        trainingGoal: "Fuerza y acondicionamiento",
        fatigueLevel: "low" as const,
        readinessScore: 8,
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
      email: "coach@rctraining.internal",
      role: "coach",
      avatarUrl: createInitialsAvatarDataUrl("Emilio Pazos"),
      organizationId: session.organizationId,
      organizationName: session.organizationName,
    };

    return {
      dataSource: "local-vault",
      state: {
        currentRole: "athlete",
        users: [selfUser, coachSummary],
        athletes: [matchedAthlete],
        exercises: INITIAL_EXERCISES,
        programs: INITIAL_PROGRAMS,
        activeSession: {
          ...INITIAL_WORKOUT_SESSION,
          athleteId: matchedAthlete.id,
        },
        notes: INITIAL_COACH_NOTES.filter(
          (n) => n.athleteId === matchedAthlete.id && !n.isPrivate
        ),
        checkIns: INITIAL_CHECKINS.filter((c) => c.athleteId === matchedAthlete.id),
        messages: INITIAL_MESSAGES.filter(
          (m) =>
            m.senderId === matchedAthlete.id ||
            m.recipientId === matchedAthlete.id ||
            m.senderId === session.userId ||
            m.recipientId === session.userId
        ),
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
        activeSession: INITIAL_WORKOUT_SESSION,
        notes: INITIAL_COACH_NOTES,
        checkIns: INITIAL_CHECKINS,
        messages: INITIAL_MESSAGES,
        invoices: INITIAL_INVOICES,
        auditLogs: INITIAL_AUDIT_LOGS,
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
      activeSession: { ...INITIAL_WORKOUT_SESSION, sets: [] },
      notes: [],
      checkIns: [],
      messages: [],
      invoices: INITIAL_INVOICES,
      auditLogs: INITIAL_AUDIT_LOGS,
    },
  };
}
