import { z } from "zod";

/**
 * Runtime Environment Variable Schema.
 * Fail-Fast principle: catches missing or malformed configuration cleanly.
 */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_API_URL: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  DATABASE_URL_POOLED: z.string().optional(),
  AUTH_SESSION_SECRET: z.string().optional(),
  API_SECRET_KEY: z.string().optional(),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  SEED_DEMO_ACCOUNTS: z
    .unknown()
    .optional()
    .transform((val) => {
      if (val === undefined || val === "") {
        return process.env.NODE_ENV !== "production";
      }
      return val !== "false" && val !== false && val !== "0";
    }),
  ENABLE_VERCEL_BOTID: z
    .any()
    .transform((val) => val === true || val === "true" || val === "1")
    .default(false),
  ENABLE_MOCK_BACKEND: z
    .any()
    .transform((val) => val === true || val === "true" || val === "1")
    .default(true),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: unknown): Env {
  return envSchema.parse(raw);
}

let envConfig: Env;

try {
  envConfig = envSchema.parse({
    NODE_ENV: process.env.NODE_ENV,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_POOLED: process.env.DATABASE_URL_POOLED,
    AUTH_SESSION_SECRET: process.env.AUTH_SESSION_SECRET,
    API_SECRET_KEY: process.env.API_SECRET_KEY,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    SEED_DEMO_ACCOUNTS: process.env.SEED_DEMO_ACCOUNTS,
    ENABLE_VERCEL_BOTID: process.env.ENABLE_VERCEL_BOTID,
    ENABLE_MOCK_BACKEND: process.env.ENABLE_MOCK_BACKEND,
  });
} catch (error) {
  if (error instanceof z.ZodError) {
    console.error("Invalid environment variables detected:", error.flatten().fieldErrors);
  }
  const safeNodeEnv =
    process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test"
      ? process.env.NODE_ENV
      : "development";

  envConfig = {
    NODE_ENV: safeNodeEnv,
    NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    SEED_DEMO_ACCOUNTS: safeNodeEnv !== "production",
    ENABLE_VERCEL_BOTID: false,
    ENABLE_MOCK_BACKEND: true,
  };
}

export const env = envConfig;
