CREATE TYPE "public"."access_status" AS ENUM('invited', 'active', 'suspended', 'revoked');--> statement-breakpoint
CREATE TYPE "public"."locale" AS ENUM('en', 'es');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('admin', 'coach', 'atleta', 'platform_admin');--> statement-breakpoint
CREATE TABLE "athlete_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"futbolista_id" uuid NOT NULL,
	"invited_by_user_id" uuid NOT NULL,
	"email" varchar(120) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"nonce_hex" varchar(64) NOT NULL,
	"otp_hmac" varchar(64) NOT NULL,
	"channel" varchar(20) DEFAULT 'whatsapp' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"attempts_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "athlete_invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "atleta_checkins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"futbolista_id" uuid NOT NULL,
	"fecha" date NOT NULL,
	"readiness_score" integer DEFAULT 8 NOT NULL,
	"soreness_score" integer DEFAULT 2 NOT NULL,
	"fatigue_level" varchar(20) DEFAULT 'low' NOT NULL,
	"sleep_hours" numeric(4, 1) DEFAULT '7.5' NOT NULL,
	"has_injury" boolean DEFAULT false NOT NULL,
	"notes" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_email" varchar(120),
	"accion" varchar(80) NOT NULL,
	"objetivo" varchar(160),
	"ip_hash" varchar(64),
	"status" varchar(20) DEFAULT 'success' NOT NULL,
	"metadata" jsonb,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bonobo_companion" (
	"futbolista_id" uuid PRIMARY KEY NOT NULL,
	"nombre" varchar(60) DEFAULT 'Barnaby' NOT NULL,
	"nivel" integer DEFAULT 1 NOT NULL,
	"xp" integer DEFAULT 0 NOT NULL,
	"platanos" integer DEFAULT 0 NOT NULL,
	"fase" varchar(30) DEFAULT 'Rookie' NOT NULL,
	"racha_escudos" integer DEFAULT 1 NOT NULL,
	"hidratado_fecha" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dolencias_atleta" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"futbolista_id" uuid NOT NULL,
	"zona" varchar(100) NOT NULL,
	"vista" varchar(20) DEFAULT 'frontal' NOT NULL,
	"intensidad" integer DEFAULT 1 NOT NULL,
	"nota" text,
	"fecha_inicio" date NOT NULL,
	"fecha_resolucion" date,
	"resuelta" boolean DEFAULT false NOT NULL,
	"revisada" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "futbolistas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_sql_id" integer,
	"organization_id" uuid,
	"nombre_completo" varchar(120) NOT NULL,
	"email" varchar(120),
	"edad" integer DEFAULT 22 NOT NULL,
	"posicion" varchar(40) DEFAULT 'mediocampista' NOT NULL,
	"peso_kg" numeric(5, 2) DEFAULT '75.00' NOT NULL,
	"altura_cm" integer DEFAULT 178 NOT NULL,
	"porcentaje_grasa" numeric(4, 2) DEFAULT '10.00',
	"pierna_habil" varchar(20) DEFAULT 'derecha' NOT NULL,
	"nivel_condicion" integer DEFAULT 7 NOT NULL,
	"squad" varchar(60) DEFAULT 'Verin FC' NOT NULL,
	"dias_sesion" varchar(24) DEFAULT '2,3,4,5',
	"training_goal" text,
	"onboarding_completado" boolean DEFAULT false NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gdpr_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"consent_type" varchar(48) NOT NULL,
	"policy_version" varchar(24) NOT NULL,
	"accepted" boolean DEFAULT true NOT NULL,
	"ip_hash" varchar(64),
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(64) NOT NULL,
	"name" varchar(120) NOT NULL,
	"data_region" varchar(32) DEFAULT 'eu-central-1' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sid" varchar(80) NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"ip_hash" varchar(64),
	"user_agent" varchar(255),
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_sessions_sid_unique" UNIQUE("sid"),
	CONSTRAINT "user_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "usuarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"legacy_sql_id" integer,
	"organization_id" uuid,
	"futbolista_id" uuid,
	"nombre" varchar(120) NOT NULL,
	"email" varchar(120) NOT NULL,
	"password_hash" text,
	"password_version" integer DEFAULT 1 NOT NULL,
	"rol" "user_role" DEFAULT 'atleta' NOT NULL,
	"access_status" "access_status" DEFAULT 'invited' NOT NULL,
	"locale" "locale" DEFAULT 'es' NOT NULL,
	"onboarding_completed_at" timestamp with time zone,
	"gdpr_consent_at" timestamp with time zone,
	"gdpr_policy_version" varchar(24),
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"password_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuarios_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "athlete_invites" ADD CONSTRAINT "athlete_invites_futbolista_id_futbolistas_id_fk" FOREIGN KEY ("futbolista_id") REFERENCES "public"."futbolistas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "athlete_invites" ADD CONSTRAINT "athlete_invites_invited_by_user_id_usuarios_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "atleta_checkins" ADD CONSTRAINT "atleta_checkins_futbolista_id_futbolistas_id_fk" FOREIGN KEY ("futbolista_id") REFERENCES "public"."futbolistas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_usuarios_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."usuarios"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bonobo_companion" ADD CONSTRAINT "bonobo_companion_futbolista_id_futbolistas_id_fk" FOREIGN KEY ("futbolista_id") REFERENCES "public"."futbolistas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dolencias_atleta" ADD CONSTRAINT "dolencias_atleta_futbolista_id_futbolistas_id_fk" FOREIGN KEY ("futbolista_id") REFERENCES "public"."futbolistas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "futbolistas" ADD CONSTRAINT "futbolistas_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gdpr_consents" ADD CONSTRAINT "gdpr_consents_user_id_usuarios_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_usuarios_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."usuarios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_futbolista_id_futbolistas_id_fk" FOREIGN KEY ("futbolista_id") REFERENCES "public"."futbolistas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_invites_email" ON "athlete_invites" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_invites_futbolista" ON "athlete_invites" USING btree ("futbolista_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_checkin_athlete_date" ON "atleta_checkins" USING btree ("futbolista_id","fecha");--> statement-breakpoint
CREATE INDEX "idx_audit_actor" ON "audit_logs" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "idx_audit_accion" ON "audit_logs" USING btree ("accion","creado_en");--> statement-breakpoint
CREATE INDEX "idx_dolencias_fid_resuelta" ON "dolencias_atleta" USING btree ("futbolista_id","resuelta");--> statement-breakpoint
CREATE UNIQUE INDEX "uk_futbolistas_email" ON "futbolistas" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_futbolistas_squad" ON "futbolistas" USING btree ("squad");--> statement-breakpoint
CREATE INDEX "idx_gdpr_user" ON "gdpr_consents" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_user" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_usuarios_rol" ON "usuarios" USING btree ("rol");--> statement-breakpoint
CREATE INDEX "idx_usuarios_access" ON "usuarios" USING btree ("access_status");