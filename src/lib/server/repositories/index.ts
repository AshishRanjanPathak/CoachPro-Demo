import { desc } from "drizzle-orm";
import { getDb, getRawNeonSql, isDatabaseConfigured } from "@/db";
import { auditLogs } from "@/db/schema";
import { isRedisConfigured } from "@/lib/rateLimit";
import { getRecentVaultAuditLogs, type VaultAuditEntry } from "@/lib/server/authVault";
import type {
  IAuthTelemetryRepository,
  PersistenceHealthSnapshot,
  StorageBackendMode,
} from "./types";

/**
 * Neon Postgres telemetry & audit repository.
 * Queries Neon Serverless HTTP pool cleanly without holding open TCP sockets in Vercel Functions.
 */
class NeonPostgresTelemetryRepository implements IAuthTelemetryRepository {
  public getBackendMode(): StorageBackendMode {
    return "neon-postgres";
  }

  public async checkConnectivity(): Promise<PersistenceHealthSnapshot> {
    const start = Date.now();
    const regionHint = process.env.VERCEL_REGION || "eu-central-1";
    const distributedRateLimit = isRedisConfigured() ? "upstash-redis" : "memory";

    try {
      const sql = getRawNeonSql();
      await sql`SELECT 1 AS ok`;
      return {
        backend: "neon-postgres",
        distributedRateLimit,
        regionHint,
        connected: true,
        latencyMs: Date.now() - start,
      };
    } catch {
      return {
        backend: "neon-postgres",
        distributedRateLimit,
        regionHint,
        connected: false,
        latencyMs: Date.now() - start,
      };
    }
  }

  public async getRecentAuditLogs(limit = 50): Promise<VaultAuditEntry[]> {
    const db = getDb();
    const rows = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.creadoEn))
      .limit(limit);

    return rows.map((row) => ({
      id: row.id,
      actorUserId: row.actorUserId,
      actorEmail: row.actorEmail ?? "system@coachpro.eu",
      action: row.accion,
      target: row.objetivo ?? "-",
      ipAddress: row.ipHash ? `sha256:${row.ipHash.slice(0, 12)}` : "unknown",
      status:
        row.status === "warning" || row.status === "error" ? row.status : "success",
      createdAt: row.creadoEn.toISOString(),
    }));
  }
}

/**
 * Ephemeral / Local Vault fallback used in offline dev, CI tests, and unprovisioned previews.
 *
 * Hostinger Portability Seam:
 * To switch from Vercel + Neon Postgres to Hostinger (VPS Postgres or Hostinger MariaDB),
 * replace or add an adapter implementing IAuthTelemetryRepository (using mysql2/promise +
 * drizzle-orm/mysql2 against database/u413784096_CoachPro_upgraded.sql) without modifying
 * any API routes or UI components.
 */
class LocalVaultTelemetryRepository implements IAuthTelemetryRepository {
  public getBackendMode(): StorageBackendMode {
    return "local-vault";
  }

  public async checkConnectivity(): Promise<PersistenceHealthSnapshot> {
    return {
      backend: "local-vault",
      distributedRateLimit: isRedisConfigured() ? "upstash-redis" : "memory",
      regionHint: process.env.VERCEL_REGION || "local",
      connected: true,
      latencyMs: 1,
    };
  }

  public async getRecentAuditLogs(limit = 50): Promise<VaultAuditEntry[]> {
    return getRecentVaultAuditLogs(limit);
  }
}

const neonRepo = new NeonPostgresTelemetryRepository();
const localRepo = new LocalVaultTelemetryRepository();

export function getTelemetryRepository(): IAuthTelemetryRepository {
  return isDatabaseConfigured() ? neonRepo : localRepo;
}

export type {
  IAuthTelemetryRepository,
  PersistenceHealthSnapshot,
  RepoInviteSummary,
  RepoUserSummary,
  StorageBackendMode,
} from "./types";
