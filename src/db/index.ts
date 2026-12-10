import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import * as schema from "./schema";

function getConnectionString(): string | null {
  const url = process.env.DATABASE_URL_POOLED || process.env.DATABASE_URL || "";
  return url.trim().length > 0 ? url.trim() : null;
}

export function isDatabaseConfigured(): boolean {
  const url = getConnectionString();
  return Boolean(url && (url.startsWith("postgres://") || url.startsWith("postgresql://")));
}

function createDb() {
  const url = getConnectionString();
  if (!url) {
    throw new Error("DATABASE_URL is not configured for Neon Postgres.");
  }
  const sql = neon(url);
  return drizzle(sql, { schema });
}

let _db: ReturnType<typeof createDb> | null = null;

/**
 * Lazy Neon Postgres Drizzle client.
 * Never instantiates neon() at module import time so Next.js build succeeds cleanly before provisioning.
 */
export function getDb() {
  if (!_db) {
    _db = createDb();
  }
  return _db;
}

export function getRawNeonSql() {
  const url = getConnectionString();
  if (!url) {
    throw new Error("DATABASE_URL is not configured for Neon Postgres.");
  }
  return neon(url);
}
