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

const VERIN_ATHLETES: SeedAthleteSpec[] = [
  { legacySqlId: 1, name: "Pablo Pazos", email: "p.pablopazos@gmail.com", squad: "Verin FC", onboardingCompleted: true },
  { legacySqlId: 2, name: "Miguel Gandara", email: "miguelcelanova@gmail.com", squad: "Verin FC" },
  { legacySqlId: 3, name: "Iago", email: "rodrigueziago6@gmail.com", squad: "Verin FC" },
  { legacySqlId: 4, name: "Vilachá", email: "mvilacha98@gmail.com", squad: "Verin FC" },
  { legacySqlId: 5, name: "Miguel López", email: "miguellopez0065@gmail.com", squad: "Verin FC" },
  { legacySqlId: 6, name: "Daniel Dos Santos (Bufalo)", email: "danimandin416@gmail.com", squad: "Verin FC" },
  { legacySqlId: 7, name: "Jorge Aires Blanco (Keyta)", email: "jorgeairesblanco5@gmail.com", squad: "Verin FC" },
  { legacySqlId: 8, name: "Cristian Salgado", email: "cristiansalgadoverin@gmail.com", squad: "Verin FC" },
  { legacySqlId: 9, name: "Victor", email: "vitifernandez2008@gmail.com", squad: "Verin FC" },
  { legacySqlId: 10, name: "Pablo Salgado", email: "pablosalgadoalvar@gmail.com", squad: "RcTraining" },
  { legacySqlId: 11, name: "Aitor Toro", email: "aitorblancoo55@gmail.com", squad: "Verin FC" },
  { legacySqlId: 12, name: "Sergio", email: "sergio630748582@gmail.com", squad: "Verin FC" },
  { legacySqlId: 13, name: "Alejandro", email: "alejandrodapiasanchez@gmail.com", squad: "RcTraining" },
  { legacySqlId: 14, name: "Adri", email: "paradaferreiraadrian@gmail.com", squad: "Verin FC" },
  { legacySqlId: 15, name: "Alvarito", email: "alvaroparadaferreira@gmail.com", squad: "Verin FC" },
  { legacySqlId: 16, name: "Diego Alvarez", email: "dalvarezbarja@gmail.com", squad: "Verin FC" },
  { legacySqlId: 17, name: "Junior", email: "juniorhuaca97@gmail.com", squad: "Verin FC" },
  { legacySqlId: 18, name: "Mociño", email: "adrianmocinodecelis@gmail.com", squad: "Verin FC" },
  { legacySqlId: 19, name: "Enio", email: "eniomagrojunior@gmail.com", squad: "Verin FC" },
  { legacySqlId: 20, name: "Mellado", email: "alvaromelladogarcia@gmail.com", squad: "Verin FC" },
  { legacySqlId: 21, name: "Ivan Bousés", email: "fernandezfernandezi30@gmail.com", squad: "Verin FC" },
  { legacySqlId: 22, name: "Pepi", email: "gargildav@gmail.com", squad: "Verin FC" },
  { legacySqlId: 23, name: "Borja", email: "boorjaprzzzzz@gmail.com", squad: "Verin FC" },
  { legacySqlId: 24, name: "Adri Martinez", email: "adrianmartinez130206@gmail.com", squad: "Verin FC" },
  { legacySqlId: 25, name: "Paulo Rodrigues", email: "pvfaioes2006@gmail.com", squad: "Verin FC" },
  { legacySqlId: 26, name: "Joao Victor", email: "jvbsjoaovictorbatista12345@gmail.com", squad: "Verin FC" },
  { legacySqlId: 27, name: "Elias", email: "barrioselias001@gmail.com", squad: "RcTraining" },
  { legacySqlId: 28, name: "Rogerio Pinto", email: "rogeriopinto823@gmail.com", squad: "Verin FC" },
  { legacySqlId: 29, name: "Lucas Ventura López", email: "lopesjogador30@gmail.com", squad: "Verin FC" },
  { legacySqlId: 30, name: "Raúl Toro", email: "rsalgadotoro@gmail.com", squad: "Verin FC" },
];

export async function runSeed(): Promise<void> {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured. Add Neon EU DATABASE_URL before running db:seed.");
  }

  const db = getDb();
  const seedDemoAccounts = process.env.SEED_DEMO_ACCOUNTS !== "false";
  const initialPassword =
    process.env.SEED_DEFAULT_PASSWORD || (seedDemoAccounts ? "password123" : null);
  const sharedHash = initialPassword ? hashPasswordScrypt(initialPassword) : null;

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

  // Single head coach (Emilio Pazos) & club administrator
  await db
    .insert(users)
    .values([
      {
        organizationId: org.id,
        nombre: "Emilio Pazos",
        email: "pazosseoaneemilio@gmail.com",
        passwordHash: sharedHash,
        rol: "coach",
        accessStatus: sharedHash ? "active" : "invited",
        locale: "es",
        onboardingCompletedAt: new Date("2026-06-16T11:52:48.000Z"),
      },
      {
        organizationId: org.id,
        nombre: "Administrador",
        email: "admin@coachpro.com",
        passwordHash: sharedHash,
        rol: "admin",
        accessStatus: sharedHash ? "active" : "invited",
        locale: "es",
        onboardingCompletedAt: new Date("2026-06-16T11:42:58.000Z"),
      },
    ])
    .onConflictDoNothing({ target: users.email });

  for (const athlete of VERIN_ATHLETES) {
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

    // In production (SEED_DEMO_ACCOUNTS=false), athletes start invited with null password until WhatsApp invite claim.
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

  console.log(`Seeded organization ${org.slug}, Emilio Pazos coach account, and ${VERIN_ATHLETES.length} athletes.`);
}

if (typeof require !== "undefined" && require.main === module) {
  runSeed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Database seed failed:", err);
      process.exit(1);
    });
}
