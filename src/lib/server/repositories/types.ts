import type { AccessStatus, InviteStatus, VaultAuditEntry } from "@/lib/server/authVault";
import type { UserRole } from "@/types";

export type StorageBackendMode = "neon-postgres" | "mariadb-hostinger" | "local-vault";

export interface RepoUserSummary {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  athleteId?: string;
  squad?: string;
  accessStatus: AccessStatus;
  locale: "en" | "es";
  onboardingCompletedAt: string | null;
}

export interface RepoInviteSummary {
  id: string;
  athleteId: string;
  athleteName: string;
  email: string;
  squad: string;
  channel: "whatsapp" | "email";
  status: InviteStatus;
  attemptsCount: number;
  maxAttempts: number;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

/**
 * Portable Database Repository Contract.
 * Allows running Vercel + Neon Postgres today and switching cleanly to Hostinger later
 * (either Hostinger VPS Postgres or Hostinger MariaDB) without touching route handlers or UI.
 */
export interface PersistenceHealthSnapshot {
  backend: StorageBackendMode;
  distributedRateLimit: "upstash-redis" | "memory";
  regionHint: string;
  connected: boolean;
  latencyMs: number;
}

export interface IAuthTelemetryRepository {
  getBackendMode(): StorageBackendMode;
  checkConnectivity(): Promise<PersistenceHealthSnapshot>;
  getRecentAuditLogs(limit?: number): Promise<VaultAuditEntry[]>;
}
