import { getSharedRedisClient } from "@/lib/rateLimit";
import type { Program } from "@/types";

export const PROGRAM_CACHE_VERSION_KEY = "coachpro:cache:programs:version";
export const PROGRAM_CACHE_DATA_PREFIX = "coachpro:cache:programs:gen:";
export const PROGRAM_CACHE_TTL_SECONDS = 300; // 5 minutes
const REDIS_OP_TIMEOUT_MS = 350;

export interface ProgramRedisAdapter {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown, opts?: { ex?: number }): Promise<unknown>;
  incr(key: string): Promise<number>;
  del(...keys: string[]): Promise<unknown>;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs = REDIS_OP_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Redis operation timeout")), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function resolveAdapter(override?: ProgramRedisAdapter | null): ProgramRedisAdapter | null {
  if (override !== undefined) return override;
  return getSharedRedisClient() as ProgramRedisAdapter | null;
}

function parseProgramVersion(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw ?? 0);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

function parseCachedPrograms(raw: unknown): Program[] | null {
  if (!raw) return null;
  const candidate = typeof raw === "string" ? safeJsonParse(raw) : raw;
  if (!Array.isArray(candidate) || candidate.length === 0) return null;
  return candidate as Program[];
}

function safeJsonParse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

export interface ProgramCacheReadResult {
  programs: Program[] | null;
  readVersion: number;
  status: "hit" | "miss" | "bypass";
}

/**
 * Reads shared non-PII training programs from generation-versioned Redis cache.
 * Captures `readVersion` before DB fallback so stale reads cannot repopulate post-write generations.
 */
export async function readProgramsFromCache(
  adapter?: ProgramRedisAdapter | null
): Promise<ProgramCacheReadResult> {
  const client = resolveAdapter(adapter);
  if (!client) {
    return { programs: null, readVersion: 0, status: "bypass" };
  }

  try {
    const rawVersion = await withTimeout(client.get<number | string>(PROGRAM_CACHE_VERSION_KEY));
    const readVersion = parseProgramVersion(rawVersion);
    const dataKey = `${PROGRAM_CACHE_DATA_PREFIX}${readVersion}`;
    const rawData = await withTimeout(client.get<Program[] | string>(dataKey));
    const parsed = parseCachedPrograms(rawData);
    if (parsed) {
      return { programs: parsed, readVersion, status: "hit" };
    }
    return { programs: null, readVersion, status: "miss" };
  } catch {
    return { programs: null, readVersion: 0, status: "bypass" };
  }
}

/**
 * Populates the generation cache key synchronously (awaited with timeout), aborting cleanly if
 * a write invalidation bumped the generation counter while the Postgres read was in flight.
 */
export async function writeProgramsToCacheIfFresh(
  readVersion: number,
  programs: Program[],
  adapter?: ProgramRedisAdapter | null
): Promise<boolean> {
  if (!programs || programs.length === 0) return false;
  const client = resolveAdapter(adapter);
  if (!client) return false;

  try {
    const latestRaw = await withTimeout(client.get<number | string>(PROGRAM_CACHE_VERSION_KEY));
    const latestVersion = parseProgramVersion(latestRaw);
    if (latestVersion !== readVersion) {
      // A mutation occurred during the DB read; refuse to cache stale data.
      return false;
    }

    const dataKey = `${PROGRAM_CACHE_DATA_PREFIX}${readVersion}`;
    await withTimeout(client.set(dataKey, JSON.stringify(programs), { ex: PROGRAM_CACHE_TTL_SECONDS }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Atomically bumps the training programs generation counter after a Postgres write,
 * preventing both stale reads and race-condition repopulation from an overlapping DB read.
 */
export async function invalidateProgramsCache(
  adapter?: ProgramRedisAdapter | null
): Promise<number | null> {
  const client = resolveAdapter(adapter);
  if (!client) return null;

  try {
    const newVersion = await withTimeout(client.incr(PROGRAM_CACHE_VERSION_KEY));
    const previousVersion = Math.max(0, newVersion - 1);
    await withTimeout(
      client.del(`${PROGRAM_CACHE_DATA_PREFIX}${previousVersion}`)
    ).catch(() => undefined);
    return newVersion;
  } catch {
    return null;
  }
}
