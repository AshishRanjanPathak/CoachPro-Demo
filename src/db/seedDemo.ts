import { eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "./index";
import { bonoboCompanion, futbolistas, organizations, users } from "./schema";
import {
  getDemoAthleteEmail,
  getDemoCoachEmail,
  hashPasswordScrypt,
} from "../lib/server/authCrypto";

/**
 * Seeds an isolated fake-data Demo Sandbox org with 1 Demo Coach and 1 Demo Athlete
 * so you can freely test CoachPRO without touching real club athletes.
 *
 * Requires:
 * - DATABASE_URL (Neon Postgres; use a staging/branch DB recommended)
 * - DEMO_ACCOUNT_PASSWORD (>= 10 chars; no default hard-coded password)
 *
 * Optional:
 * - DEMO_COACH_EMAIL (default: coach.demo@coachpro.local)
 * - DEMO_ATHLETE_EMAIL (default: athlete.demo@coachpro.local)
 * - ENABLE_DEMO_ACCOUNTS="true" in runtime env if running demo coach in production
 * - ALLOW_DEMO_SEED_IN_PROD="true" to permit seeding when NODE_ENV="production"
 */
export async function runDemoSeed(): Promise<void> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured. Point DATABASE_URL to your demo/staging Neon DB first.");
  }
  if (
    process.env.NODE_ENV === "production" &&
    process.env.ALLOW_DEMO_SEED_IN_PROD !== "true"
  ) {
    throw new Error(
      "Refusing to run demo seed in NODE_ENV=production without ALLOW_DEMO_SEED_IN_PROD=true."
    );
  }

  const demoPassword = process.env.DEMO_ACCOUNT_PASSWORD?.trim();
  if (!demoPassword || demoPassword.length < 10) {
    throw new Error(
      "Set DEMO_ACCOUNT_PASSWORD (at least 10 characters) before running db:seed:demo."
    );
  }

  const db = getDb();
  const coachEmail = getDemoCoachEmail();
  const athleteEmail = getDemoAthleteEmail();
  const passwordHash = hashPasswordScrypt(demoPassword);
  const now = new Date();

  await db
    .insert(organizations)
    .values({
      slug: "coachpro-demo-sandbox",
      name: "CoachPRO Demo Sandbox",
      dataRegion: "eu-central-1",
    })
    .onConflictDoNothing({ target: organizations.slug });

  const [demoOrg] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, "coachpro-demo-sandbox"))
    .limit(1);

  if (!demoOrg) {
    throw new Error("Failed to resolve demo sandbox organization.");
  }

  // 1. Demo Coach account (requires ENABLE_DEMO_ACCOUNTS="true" in production to exercise coach powers)
  await db
    .insert(users)
    .values({
      organizationId: demoOrg.id,
      nombre: "Demo Coach",
      email: coachEmail,
      passwordHash,
      rol: "coach",
      accessStatus: "active",
      locale: "en",
      onboardingCompletedAt: now,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        passwordHash,
        accessStatus: "active",
        failedLoginAttempts: 0,
        lockedUntil: null,
        onboardingCompletedAt: now,
      },
    });

  // 2. Demo Athlete profile (completely synthetic fake data, separate squad)
  await db
    .insert(futbolistas)
    .values({
      organizationId: demoOrg.id,
      nombreCompleto: "Demo Athlete",
      email: athleteEmail,
      squad: "Demo FC",
      posicion: "Midfielder",
      edad: 24,
      alturaCm: 178,
      pesoKg: "74.0",
      diasSesion: "mon,wed,fri",
      trainingGoal: "Strength & conditioning",
      isActive: true,
      onboardingCompletado: true,
    })
    .onConflictDoNothing({ target: futbolistas.email });

  const [demoAthlete] = await db
    .select()
    .from(futbolistas)
    .where(eq(futbolistas.email, athleteEmail))
    .limit(1);

  if (!demoAthlete) {
    throw new Error("Failed to resolve Demo Athlete profile.");
  }

  await db
    .insert(users)
    .values({
      organizationId: demoOrg.id,
      futbolistaId: demoAthlete.id,
      nombre: "Demo Athlete",
      email: athleteEmail,
      passwordHash,
      rol: "atleta",
      accessStatus: "active",
      locale: "en",
      onboardingCompletedAt: now,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        futbolistaId: demoAthlete.id,
        passwordHash,
        accessStatus: "active",
        failedLoginAttempts: 0,
        lockedUntil: null,
        onboardingCompletedAt: now,
      },
    });

  await db
    .insert(bonoboCompanion)
    .values({
      futbolistaId: demoAthlete.id,
      nombre: "Barnaby",
      nivel: 1,
      xp: 0,
      platanos: 0,
      fase: "Rookie",
      rachaEscudos: 1,
    })
    .onConflictDoNothing({ target: bonoboCompanion.futbolistaId });

  console.log("Demo Sandbox accounts ready (password read from DEMO_ACCOUNT_PASSWORD, not logged):");
  console.log(`  Coach:   ${coachEmail}`);
  console.log(`  Athlete: ${athleteEmail}`);
  console.log("  Org:     coachpro-demo-sandbox (isolated fake squad: Demo FC)");
}

if (typeof require !== "undefined" && require.main === module) {
  runDemoSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Demo seed failed:", err);
      process.exit(1);
    });
}
