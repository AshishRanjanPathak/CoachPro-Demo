import { getRawNeonSql, isDatabaseConfigured } from "@/db";

let schemaEnsurePromise: Promise<void> | null = null;

/**
 * Ensures all additive columns and extended runtime tables exist on Neon Postgres
 * before any Drizzle SELECT/INSERT executes.
 *
 * Called across auth, GDPR, bootstrap, and data repositories so cold-start auth routes
 * (login, /api/auth/me, invites, GDPR) never fail if additive schema migrations have
 * not yet been applied manually.
 */
export async function ensureExtendedBackendSchema(): Promise<void> {
  if (!isDatabaseConfigured()) return;
  if (schemaEnsurePromise) {
    return schemaEnsurePromise;
  }

  schemaEnsurePromise = (async () => {
    const sql = getRawNeonSql();
    try {
      // Additive columns on base tables (safe, idempotent)
      await sql`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS avatar_url TEXT`;
      await sql`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS processing_restricted BOOLEAN NOT NULL DEFAULT false`;
      await sql`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS ai_opt_out BOOLEAN NOT NULL DEFAULT false`;
      await sql`ALTER TABLE futbolistas ADD COLUMN IF NOT EXISTS estatus VARCHAR(24) NOT NULL DEFAULT 'active'`;
      await sql`ALTER TABLE futbolistas ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true`;
      await sql`ALTER TABLE futbolistas ADD COLUMN IF NOT EXISTS assigned_program_id VARCHAR(80) NOT NULL DEFAULT 'prog-1'`;
      await sql`ALTER TABLE atleta_checkins ADD COLUMN IF NOT EXISTS injury_location TEXT`;
      await sql`ALTER TABLE atleta_checkins ADD COLUMN IF NOT EXISTS injury_severity VARCHAR(20)`;
      await sql`ALTER TABLE bonobo_companion ADD COLUMN IF NOT EXISTS extra_state JSONB`;

      // Workout set persistence with DB-level unique idempotency key per athlete
      await sql`
        CREATE TABLE IF NOT EXISTS workout_sets (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          futbolista_id UUID NOT NULL REFERENCES futbolistas(id) ON DELETE CASCADE,
          exercise_id VARCHAR(80) NOT NULL,
          exercise_name VARCHAR(160) NOT NULL,
          set_number INTEGER NOT NULL DEFAULT 1,
          prescribed_weight_kg NUMERIC(6,2),
          prescribed_reps VARCHAR(32),
          completed_weight_kg NUMERIC(6,2) NOT NULL DEFAULT 0,
          completed_reps INTEGER NOT NULL DEFAULT 0,
          completed_minutes NUMERIC(6,2),
          completed_distance_km NUMERIC(6,2),
          is_bodyweight_only BOOLEAN NOT NULL DEFAULT false,
          rpe NUMERIC(3,1),
          is_pr BOOLEAN NOT NULL DEFAULT false,
          notes TEXT,
          idempotency_key VARCHAR(120),
          completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uk_workout_sets_idempotency
        ON workout_sets(futbolista_id, idempotency_key)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_workout_sets_fid_date
        ON workout_sets(futbolista_id, completed_at DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_atleta_checkins_fecha
        ON atleta_checkins(fecha DESC)
      `;

      // Coach <-> Athlete direct chat
      await sql`
        CREATE TABLE IF NOT EXISTS chat_messages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          futbolista_id UUID NOT NULL REFERENCES futbolistas(id) ON DELETE CASCADE,
          sender_user_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
          sender_role VARCHAR(20) NOT NULL,
          sender_name VARCHAR(120) NOT NULL,
          content TEXT NOT NULL,
          is_nudge BOOLEAN NOT NULL DEFAULT false,
          is_read BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_chat_messages_fid
        ON chat_messages(futbolista_id, created_at DESC)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_chat_messages_unread
        ON chat_messages(futbolista_id, sender_role, is_read)
      `;

      // Bonobo AI companion conversation history
      await sql`
        CREATE TABLE IF NOT EXISTS bonobo_chat_messages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
          sender VARCHAR(20) NOT NULL,
          text TEXT NOT NULL,
          nlp_result JSONB,
          confirmed BOOLEAN NOT NULL DEFAULT false,
          rejected BOOLEAN NOT NULL DEFAULT false,
          source VARCHAR(30),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_bonobo_chat_user
        ON bonobo_chat_messages(user_id, created_at DESC)
      `;

      // Coach clinical & training notes
      await sql`
        CREATE TABLE IF NOT EXISTS coach_notes (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          futbolista_id UUID NOT NULL REFERENCES futbolistas(id) ON DELETE CASCADE,
          coach_user_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
          author_name VARCHAR(120) NOT NULL,
          content TEXT NOT NULL,
          is_private BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_coach_notes_fid
        ON coach_notes(futbolista_id, created_at DESC)
      `;

      // Training programs authored by Coach Emilio
      await sql`
        CREATE TABLE IF NOT EXISTS training_programs (
          id VARCHAR(80) PRIMARY KEY,
          coach_id VARCHAR(80) NOT NULL,
          coach_name VARCHAR(120) NOT NULL,
          title VARCHAR(140) NOT NULL,
          description TEXT NOT NULL,
          target_weeks INTEGER NOT NULL DEFAULT 4,
          level VARCHAR(24) NOT NULL DEFAULT 'intermediate',
          days JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;

      // Atomic reward ledger to prevent duplicate XP/banana payouts under concurrent requests
      await sql`
        CREATE TABLE IF NOT EXISTS reward_transactions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          futbolista_id UUID NOT NULL REFERENCES futbolistas(id) ON DELETE CASCADE,
          reward_key VARCHAR(140) NOT NULL,
          xp_delta INTEGER NOT NULL DEFAULT 0,
          bananas_delta INTEGER NOT NULL DEFAULT 0,
          reason VARCHAR(80) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uk_reward_tx_athlete_key
        ON reward_transactions(futbolista_id, reward_key)
      `;

      // Verin FC Sunday RPE compliance submissions, audits & fine ("tax") ledger
      await sql`
        CREATE TABLE IF NOT EXISTS sunday_rpe_logs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          futbolista_id UUID NOT NULL REFERENCES futbolistas(id) ON DELETE CASCADE,
          squad VARCHAR(60) NOT NULL DEFAULT 'Verin FC',
          sunday_date DATE NOT NULL,
          rpe_score INTEGER NOT NULL,
          session_type VARCHAR(24) NOT NULL DEFAULT 'match',
          notes TEXT,
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uk_sunday_rpe_athlete_date
        ON sunday_rpe_logs(futbolista_id, sunday_date)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_sunday_rpe_squad_date
        ON sunday_rpe_logs(squad, sunday_date)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS sunday_compliance_reports (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          sunday_date DATE NOT NULL,
          squad VARCHAR(60) NOT NULL DEFAULT 'Verin FC',
          total_eligible_count INTEGER NOT NULL DEFAULT 0,
          completed_count INTEGER NOT NULL DEFAULT 0,
          missing_count INTEGER NOT NULL DEFAULT 0,
          missing_player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          missing_player_names JSONB NOT NULL DEFAULT '[]'::jsonb,
          execution_id VARCHAR(120),
          audited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uk_sunday_report_squad_date
        ON sunday_compliance_reports(squad, sunday_date)
      `;

      await sql`
        CREATE TABLE IF NOT EXISTS sunday_rpe_fines (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          report_id UUID NOT NULL REFERENCES sunday_compliance_reports(id) ON DELETE CASCADE,
          futbolista_id UUID NOT NULL REFERENCES futbolistas(id) ON DELETE CASCADE,
          sunday_date DATE NOT NULL,
          squad VARCHAR(60) NOT NULL DEFAULT 'Verin FC',
          reason VARCHAR(64) NOT NULL DEFAULT 'MISSED_SUNDAY_RPE',
          fine_status VARCHAR(20) NOT NULL DEFAULT 'pending',
          marked_by_user_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
          resolved_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`
        CREATE UNIQUE INDEX IF NOT EXISTS uk_sunday_fine_athlete_date
        ON sunday_rpe_fines(futbolista_id, sunday_date)
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS idx_sunday_fine_status_date
        ON sunday_rpe_fines(squad, sunday_date, fine_status)
      `;
    } catch (error) {
      schemaEnsurePromise = null;
      throw error;
    }
  })();

  return schemaEnsurePromise;
}

export function resetExtendedSchemaEnsureForTest(): void {
  schemaEnsurePromise = null;
}
