import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  integer,
  numeric,
  boolean,
  timestamp,
  date,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", [
  "admin",
  "coach",
  "atleta",
  "platform_admin",
]);

export const accessStatusEnum = pgEnum("access_status", [
  "invited",
  "active",
  "suspended",
  "revoked",
]);

export const localeEnum = pgEnum("locale", ["en", "es"]);

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  slug: varchar("slug", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  dataRegion: varchar("data_region", { length: 32 }).notNull().default("eu-central-1"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const futbolistas = pgTable(
  "futbolistas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacySqlId: integer("legacy_sql_id"),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    nombreCompleto: varchar("nombre_completo", { length: 120 }).notNull(),
    email: varchar("email", { length: 120 }),
    edad: integer("edad").notNull().default(22),
    posicion: varchar("posicion", { length: 40 }).notNull().default("mediocampista"),
    pesoKg: numeric("peso_kg", { precision: 5, scale: 2 }).notNull().default("75.00"),
    alturaCm: integer("altura_cm").notNull().default(178),
    porcentajeGrasa: numeric("porcentaje_grasa", { precision: 4, scale: 2 }).default("10.00"),
    piernaHabil: varchar("pierna_habil", { length: 20 }).notNull().default("derecha"),
    nivelCondicion: integer("nivel_condicion").notNull().default(7),
    squad: varchar("squad", { length: 60 }).notNull().default("Verin FC"),
    isActive: boolean("is_active").notNull().default(true),
    diasSesion: varchar("dias_sesion", { length: 24 }).default("2,3,4,5"),
    trainingGoal: text("training_goal"),
    estatus: varchar("estatus", { length: 24 }).notNull().default("active"),
    assignedProgramId: varchar("assigned_program_id", { length: 80 }).notNull().default("prog-1"),
    onboardingCompletado: boolean("onboarding_completado").notNull().default(false),
    creadoEn: timestamp("creado_en", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uk_futbolistas_email").on(t.email),
    index("idx_futbolistas_squad").on(t.squad),
  ]
);

export const users = pgTable(
  "usuarios",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    legacySqlId: integer("legacy_sql_id"),
    organizationId: uuid("organization_id").references(() => organizations.id, {
      onDelete: "cascade",
    }),
    futbolistaId: uuid("futbolista_id").references(() => futbolistas.id, {
      onDelete: "set null",
    }),
    nombre: varchar("nombre", { length: 120 }).notNull(),
    email: varchar("email", { length: 120 }).notNull().unique(),
    avatarUrl: text("avatar_url"),
    processingRestricted: boolean("processing_restricted").notNull().default(false),
    aiOptOut: boolean("ai_opt_out").notNull().default(false),
    passwordHash: text("password_hash"),
    passwordVersion: integer("password_version").notNull().default(1),
    rol: userRoleEnum("rol").notNull().default("atleta"),
    accessStatus: accessStatusEnum("access_status").notNull().default("invited"),
    locale: localeEnum("locale").notNull().default("es"),
    onboardingCompletedAt: timestamp("onboarding_completed_at", { withTimezone: true }),
    gdprConsentAt: timestamp("gdpr_consent_at", { withTimezone: true }),
    gdprPolicyVersion: varchar("gdpr_policy_version", { length: 24 }),
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    passwordUpdatedAt: timestamp("password_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_usuarios_rol").on(t.rol),
    index("idx_usuarios_access").on(t.accessStatus),
  ]
);

export const athleteInvites = pgTable(
  "athlete_invites",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    invitedByUserId: uuid("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 120 }).notNull(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    nonceHex: varchar("nonce_hex", { length: 64 }).notNull(),
    otpHmac: varchar("otp_hmac", { length: 64 }).notNull(),
    channel: varchar("channel", { length: 20 }).notNull().default("whatsapp"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    attemptsCount: integer("attempts_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_invites_email").on(t.email),
    index("idx_invites_futbolista").on(t.futbolistaId),
  ]
);

export const userSessions = pgTable(
  "user_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sid: varchar("sid", { length: 80 }).notNull().unique(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    ipHash: varchar("ip_hash", { length: 64 }),
    userAgent: varchar("user_agent", { length: 255 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_sessions_user").on(t.userId)]
);

export const dolenciasAtleta = pgTable(
  "dolencias_atleta",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    zona: varchar("zona", { length: 100 }).notNull(),
    vista: varchar("vista", { length: 20 }).notNull().default("frontal"),
    intensidad: integer("intensidad").notNull().default(1),
    nota: text("nota"),
    fechaInicio: date("fecha_inicio").notNull(),
    fechaResolucion: date("fecha_resolucion"),
    resuelta: boolean("resuelta").notNull().default(false),
    revisada: boolean("revisada").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_dolencias_fid_resuelta").on(t.futbolistaId, t.resuelta)]
);

export const atletaCheckins = pgTable(
  "atleta_checkins",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    fecha: date("fecha").notNull(),
    readinessScore: integer("readiness_score").notNull().default(8),
    sorenessScore: integer("soreness_score").notNull().default(2),
    fatigueLevel: varchar("fatigue_level", { length: 20 }).notNull().default("low"),
    sleepHours: numeric("sleep_hours", { precision: 4, scale: 1 }).notNull().default("7.5"),
    hasInjury: boolean("has_injury").notNull().default(false),
    injuryLocation: text("injury_location"),
    injurySeverity: varchar("injury_severity", { length: 20 }),
    notes: text("notes"),
    creadoEn: timestamp("creado_en", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uk_checkin_athlete_date").on(t.futbolistaId, t.fecha)]
);

export const bonoboCompanion = pgTable("bonobo_companion", {
  futbolistaId: uuid("futbolista_id")
    .primaryKey()
    .references(() => futbolistas.id, { onDelete: "cascade" }),
  nombre: varchar("nombre", { length: 60 }).notNull().default("Barnaby"),
  nivel: integer("nivel").notNull().default(1),
  xp: integer("xp").notNull().default(0),
  platanos: integer("platanos").notNull().default(0),
  fase: varchar("fase", { length: 30 }).notNull().default("Rookie"),
  rachaEscudos: integer("racha_escudos").notNull().default(1),
  hidratadoFecha: date("hidratado_fecha"),
  extraState: jsonb("extra_state"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorEmail: varchar("actor_email", { length: 120 }),
    accion: varchar("accion", { length: 80 }).notNull(),
    objetivo: varchar("objetivo", { length: 160 }),
    ipHash: varchar("ip_hash", { length: 64 }),
    status: varchar("status", { length: 20 }).notNull().default("success"),
    metadata: jsonb("metadata"),
    creadoEn: timestamp("creado_en", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_audit_actor").on(t.actorUserId),
    index("idx_audit_accion").on(t.accion, t.creadoEn),
  ]
);

export const gdprConsents = pgTable(
  "gdpr_consents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    consentType: varchar("consent_type", { length: 48 }).notNull(), // e.g. 'art9_health_data'
    policyVersion: varchar("policy_version", { length: 24 }).notNull(),
    accepted: boolean("accepted").notNull().default(true),
    ipHash: varchar("ip_hash", { length: 64 }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_gdpr_user").on(t.userId)]
);

export const workoutSets = pgTable(
  "workout_sets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    exerciseId: varchar("exercise_id", { length: 80 }).notNull(),
    exerciseName: varchar("exercise_name", { length: 160 }).notNull(),
    setNumber: integer("set_number").notNull().default(1),
    prescribedWeightKg: numeric("prescribed_weight_kg", { precision: 6, scale: 2 }),
    prescribedReps: varchar("prescribed_reps", { length: 32 }),
    completedWeightKg: numeric("completed_weight_kg", { precision: 6, scale: 2 }).notNull().default("0"),
    completedReps: integer("completed_reps").notNull().default(0),
    completedMinutes: numeric("completed_minutes", { precision: 6, scale: 2 }),
    completedDistanceKm: numeric("completed_distance_km", { precision: 6, scale: 2 }),
    isBodyweightOnly: boolean("is_bodyweight_only").notNull().default(false),
    rpe: numeric("rpe", { precision: 3, scale: 1 }),
    isPr: boolean("is_pr").notNull().default(false),
    notes: text("notes"),
    idempotencyKey: varchar("idempotency_key", { length: 120 }),
    completedAt: timestamp("completed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_workout_sets_fid_date").on(t.futbolistaId, t.completedAt),
    uniqueIndex("uk_workout_sets_idempotency").on(t.futbolistaId, t.idempotencyKey),
  ]
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    senderUserId: uuid("sender_user_id").references(() => users.id, { onDelete: "set null" }),
    senderRole: varchar("sender_role", { length: 20 }).notNull(),
    senderName: varchar("sender_name", { length: 120 }).notNull(),
    content: text("content").notNull(),
    isNudge: boolean("is_nudge").notNull().default(false),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_chat_messages_fid").on(t.futbolistaId, t.createdAt)]
);

export const bonoboChatMessages = pgTable(
  "bonobo_chat_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    sender: varchar("sender", { length: 20 }).notNull(),
    text: text("text").notNull(),
    nlpResult: jsonb("nlp_result"),
    confirmed: boolean("confirmed").notNull().default(false),
    rejected: boolean("rejected").notNull().default(false),
    source: varchar("source", { length: 30 }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_bonobo_chat_user").on(t.userId, t.createdAt)]
);

export const coachNotes = pgTable(
  "coach_notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    coachUserId: uuid("coach_user_id").references(() => users.id, { onDelete: "set null" }),
    authorName: varchar("author_name", { length: 120 }).notNull(),
    content: text("content").notNull(),
    isPrivate: boolean("is_private").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_coach_notes_fid").on(t.futbolistaId, t.createdAt)]
);

export const trainingPrograms = pgTable("training_programs", {
  id: varchar("id", { length: 80 }).primaryKey(),
  coachId: varchar("coach_id", { length: 80 }).notNull(),
  coachName: varchar("coach_name", { length: 120 }).notNull(),
  title: varchar("title", { length: 140 }).notNull(),
  description: text("description").notNull(),
  targetWeeks: integer("target_weeks").notNull().default(4),
  level: varchar("level", { length: 24 }).notNull().default("intermediate"),
  days: jsonb("days").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const rewardTransactions = pgTable(
  "reward_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    rewardKey: varchar("reward_key", { length: 140 }).notNull(),
    xpDelta: integer("xp_delta").notNull().default(0),
    bananasDelta: integer("bananas_delta").notNull().default(0),
    reason: varchar("reason", { length: 80 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uk_reward_tx_athlete_key").on(table.futbolistaId, table.rewardKey),
  ]
);

export const sundayRpeLogs = pgTable(
  "sunday_rpe_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    squad: varchar("squad", { length: 60 }).notNull().default("Verin FC"),
    sundayDate: date("sunday_date").notNull(),
    rpeScore: integer("rpe_score").notNull(),
    sessionType: varchar("session_type", { length: 24 }).notNull().default("match"),
    notes: text("notes"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uk_sunday_rpe_athlete_date").on(t.futbolistaId, t.sundayDate),
    index("idx_sunday_rpe_squad_date").on(t.squad, t.sundayDate),
  ]
);

export const sundayComplianceReports = pgTable(
  "sunday_compliance_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sundayDate: date("sunday_date").notNull(),
    squad: varchar("squad", { length: 60 }).notNull().default("Verin FC"),
    totalEligibleCount: integer("total_eligible_count").notNull().default(0),
    completedCount: integer("completed_count").notNull().default(0),
    missingCount: integer("missing_count").notNull().default(0),
    missingPlayerIds: jsonb("missing_player_ids").$type<string[]>().notNull().default([]),
    missingPlayerNames: jsonb("missing_player_names").$type<string[]>().notNull().default([]),
    executionId: varchar("execution_id", { length: 120 }),
    auditedAt: timestamp("audited_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("uk_sunday_report_squad_date").on(t.squad, t.sundayDate)]
);

export const sundayRpeFines = pgTable(
  "sunday_rpe_fines",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => sundayComplianceReports.id, { onDelete: "cascade" }),
    futbolistaId: uuid("futbolista_id")
      .notNull()
      .references(() => futbolistas.id, { onDelete: "cascade" }),
    sundayDate: date("sunday_date").notNull(),
    squad: varchar("squad", { length: 60 }).notNull().default("Verin FC"),
    reason: varchar("reason", { length: 64 }).notNull().default("MISSED_SUNDAY_RPE"),
    fineStatus: varchar("fine_status", { length: 20 }).notNull().default("pending"),
    markedByUserId: uuid("marked_by_user_id").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uk_sunday_fine_athlete_date").on(t.futbolistaId, t.sundayDate),
    index("idx_sunday_fine_status_date").on(t.squad, t.sundayDate, t.fineStatus),
  ]
);
