import { eq } from "drizzle-orm";
import { getDb, isDatabaseConfigured } from "./index";
import { bonoboCompanion, futbolistas, organizations, users } from "./schema";
import { hashPasswordScrypt } from "../lib/server/authVault";

interface SeedAthleteSpec {
  legacySqlId: number;
  name: string;
  email: string;
  squad: "Verin FC" | "RcTraining";
  onboardingCompleted?: boolean;
}

const DEFAULT_PLACEHOLDER_ATHLETES: SeedAthleteSpec[] = [
  { legacySqlId: 1, name: "Demo Athlete 1", email: "athlete-1@demo.invalid", squad: "Verin FC", onboardingCompleted: true },
  { legacySqlId: 2, name: "Demo Athlete 2", email: "athlete-2@demo.invalid", squad: "Verin FC" },
  { legacySqlId: 3, name: "Demo Athlete 3", email: "athlete-3@demo.invalid", squad: "RcTraining" },
];

function loadSeedAthletes(): SeedAthleteSpec[] {
  const raw = process.env.SEED_ROSTER_JSON;
  if (!raw) return DEFAULT_PLACEHOLDER_ATHLETES;
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("SEED_ROSTER_JSON must be a non-empty JSON array of athlete specs.");
  }
  return parsed.map((item, idx) => {
    const rec = item as Partial<SeedAthleteSpec>;
    if (!rec.name || !rec.email) {
      throw new Error(`SEED_ROSTER_JSON entry ${idx} is missing name or email.`);
    }
    return {
      legacySqlId: typeof rec.legacySqlId === "number" ? rec.legacySqlId : idx + 1,
      name: String(rec.name).trim(),
      email: String(rec.email).trim().toLowerCase(),
      squad: rec.squad === "RcTraining" ? "RcTraining" : "Verin FC",
      onboardingCompleted: Boolean(rec.onboardingCompleted),
    };
  });
}

export async function runSeed(): Promise<void> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured. Add Neon EU DATABASE_URL before running db:seed.");
  }

  const db = getDb();
  const roster = loadSeedAthletes();
  const seedDemoAccounts =
    process.env.NODE_ENV !== "production"
      ? process.env.SEED_DEMO_ACCOUNTS !== "false"
      : process.env.SEED_DEMO_ACCOUNTS === "true";
  const initialPassword = process.env.SEED_DEFAULT_PASSWORD?.trim() || null;
  const sharedHash = initialPassword ? hashPasswordScrypt(initialPassword) : null;
  const coachEmail = (process.env.SEED_COACH_EMAIL || "coach@demo.invalid").trim().toLowerCase();
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || "admin@demo.invalid").trim().toLowerCase();

  await db
    .insert(organizations)
    .values({
      slug: "verin-rc",
      name: "RcTraining • Verin FC",
      dataRegion: "eu-central-1",
    })
    .onConflictDoNothing({ target: organizations.slug });

  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.slug, "verin-rc"))
    .limit(1);

  if (!org) {
    throw new Error("Failed to resolve organization verin-rc after insert.");
  }

  // Head coach & club administrator (set SEED_COACH_EMAIL / SEED_ADMIN_EMAIL / SEED_DEFAULT_PASSWORD via env)
  await db
    .insert(users)
    .values([
      {
        organizationId: org.id,
        nombre: process.env.SEED_COACH_NAME?.trim() || "Head Coach",
        email: coachEmail,
        passwordHash: sharedHash,
        rol: "coach",
        accessStatus: sharedHash ? "active" : "invited",
        locale: "es",
        onboardingCompletedAt: new Date("2026-06-16T11:52:48.000Z"),
      },
      {
        organizationId: org.id,
        nombre: "Administrador",
        email: adminEmail,
        passwordHash: sharedHash,
        rol: "admin",
        accessStatus: sharedHash ? "active" : "invited",
        locale: "es",
        onboardingCompletedAt: new Date("2026-06-16T11:42:58.000Z"),
      },
    ])
    .onConflictDoNothing({ target: users.email });

  for (const athlete of roster) {
    await db
      .insert(futbolistas)
      .values({
        legacySqlId: athlete.legacySqlId,
        organizationId: org.id,
        nombreCompleto: athlete.name,
        email: athlete.email,
        squad: athlete.squad,
        onboardingCompletado: Boolean(athlete.onboardingCompleted),
      })
      .onConflictDoNothing({ target: futbolistas.email });

    const [insertedAthlete] = await db
      .select()
      .from(futbolistas)
      .where(eq(futbolistas.email, athlete.email))
      .limit(1);

    if (!insertedAthlete) continue;

    // Without SEED_DEFAULT_PASSWORD (or in production), athletes start invited with null password until invite claim.
    const athleteActiveDemo = seedDemoAccounts && Boolean(athlete.onboardingCompleted) && sharedHash;

    await db
      .insert(users)
      .values({
        organizationId: org.id,
        futbolistaId: insertedAthlete.id,
        nombre: athlete.name,
        email: athlete.email,
        passwordHash: athleteActiveDemo ? sharedHash : null,
        rol: "atleta",
        accessStatus: athleteActiveDemo ? "active" : "invited",
        locale: "es",
        onboardingCompletedAt: athleteActiveDemo ? new Date("2026-06-16T12:00:00.000Z") : null,
      })
      .onConflictDoNothing({ target: users.email });

    await db
      .insert(bonoboCompanion)
      .values({
        futbolistaId: insertedAthlete.id,
        nombre: "Barnaby",
        nivel: 1,
        xp: 0,
        platanos: 0,
        fase: "Rookie",
        rachaEscudos: 1,
      })
      .onConflictDoNothing({ target: bonoboCompanion.futbolistaId });
  }

  console.log(`Seeded organization ${org.slug}, coach account, and ${roster.length} athletes.`);
}

if (typeof require !== "undefined" && require.main === module) {
  runSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Database seed failed:", err);
      process.exit(1);
    });
}
