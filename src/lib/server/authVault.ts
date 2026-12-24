import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDatabaseConfigured } from "@/db";
import { checkDistributedRateLimit } from "@/lib/rateLimit";
import { buildScopedBootstrapPayload } from "@/lib/server/bootstrapService";
import {
  buildWhatsappInviteMessages,
  COACH_EMILIO_EMAIL,
  COACH_EMILIO_ID,
  computeInviteStatus,
  computeOtpHmac,
  createInviteClaimToken,
  createSignedSessionToken,
  getClientIpFromHeaders,
  GDPR_POLICY_VERSION,
  getDemoAthleteEmail,
  getDemoCoachEmail,
  hasCoachEmilioAuthority,
  hashPasswordScrypt,
  INVITE_CLAIM_COOKIE_NAME,
  INVITE_TTL_MS,
  isCoachEmilio,
  isDemoAccountsEnabled,
  LOGIN_LOCKOUT_MS,
  MAX_LOGIN_FAILURES,
  MAX_OTP_ATTEMPTS,
  openInviteEnvelope,
  sealInviteEnvelope,
  SESSION_COOKIE_NAME,
  sha256Hex,
  timingSafeHexEqual,
  verifyInviteClaimCookie,
  verifyPasswordHash,
  verifySessionSignatureOnly,
  type AccessStatus,
  type AuthenticateResult,
  type InviteClaimPayload,
  type InviteStatus,
  type IssuedInviteResponse,
  type SessionPayload,
  type VaultAuditEntry,
  type VaultGdprConsentEntry,
  type VaultInviteRecord,
  type VaultUserRecord,
} from "./authCrypto";
import {
  pgActivateInviteWithPassword,
  pgAuthenticateWithCredentials,
  pgChangeUserPassword,
  pgCompleteAthleteOnboarding,
  pgCreateAthleteInvite,
  pgListCoachInvitesAndAccess,
  pgManageInviteOrAccess,
  pgRegenerateInviteById,
  pgRevokeSessionById,
  pgVerifyInviteCredentials,
  pgVerifySignedSessionAsync,
} from "./repositories/postgresAuthRepository";
import {
  pgEraseAccountWithVerification,
  pgExportUserGdprData,
  type GdprExportBundle,
} from "./repositories/postgresGdprRepository";

export {
  computeInviteStatus,
  computeOtpHmac,
  createInviteClaimToken,
  createSignedSessionToken,
  getClientIpFromHeaders,
  GDPR_POLICY_VERSION,
  hashPasswordScrypt,
  INVITE_CLAIM_COOKIE_NAME,
  isCoachEmilio,
  SESSION_COOKIE_NAME,
  sha256Hex,
  verifyInviteClaimCookie,
  verifyPasswordHash,
  type AccessStatus,
  type AuthenticateResult,
  type GdprExportBundle,
  type InviteClaimPayload,
  type InviteStatus,
  type IssuedInviteResponse,
  type SessionPayload,
  type VaultAuditEntry,
  type VaultInviteRecord,
  type VaultUserRecord,
};

interface AuthVaultStore {
  version: number;
  users: VaultUserRecord[];
  invites: VaultInviteRecord[];
  revokedSessionIds: string[];
  usedInviteHashes: string[];
  revokedInviteHashes: string[];
  inviteAttemptsByHash: Record<string, number>;
  auditLogs: VaultAuditEntry[];
  gdprConsents?: VaultGdprConsentEntry[];
  erasedUserIds?: string[];
}

const VAULT_FILE_PATH = path.join(os.tmpdir(), "coachpro-bonobo-auth-vault-v1.json");

const DEFAULT_VAULT_ATHLETES: Array<{
  athleteId: string;
  name: string;
  email: string;
  squad: string;
}> = [
  { athleteId: "usr-athlete-1", name: "Pablo Pazos", email: "athlete-1@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-2", name: "Miguel Gandara", email: "athlete-2@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-3", name: "Iago", email: "athlete-3@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-4", name: "Vilachá", email: "athlete-4@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-5", name: "Miguel López", email: "athlete-5@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-6", name: "Daniel Dos Santos (Bufalo)", email: "athlete-6@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-7", name: "Jorge Aires Blanco (Keyta)", email: "athlete-7@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-8", name: "Cristian Salgado", email: "athlete-8@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-9", name: "Victor", email: "athlete-9@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-10", name: "Pablo Salgado", email: "athlete-10@demo.invalid", squad: "RcTraining" },
  { athleteId: "ath-11", name: "Aitor Toro", email: "athlete-11@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-12", name: "Sergio", email: "athlete-12@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-13", name: "Alejandro", email: "athlete-13@demo.invalid", squad: "RcTraining" },
  { athleteId: "ath-14", name: "Adri", email: "athlete-14@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-15", name: "Alvarito", email: "athlete-15@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-16", name: "Diego Alvarez", email: "athlete-16@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-17", name: "Junior", email: "athlete-17@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-18", name: "Mociño", email: "athlete-18@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-19", name: "Enio", email: "athlete-19@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-20", name: "Mellado", email: "athlete-20@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-21", name: "Ivan Bousés", email: "athlete-21@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-22", name: "Pepi", email: "athlete-22@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-23", name: "Borja", email: "athlete-23@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-24", name: "Adri Martinez", email: "athlete-24@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-25", name: "Paulo Rodrigues", email: "athlete-25@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-26", name: "Joao Victor", email: "athlete-26@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-27", name: "Elias", email: "athlete-27@demo.invalid", squad: "RcTraining" },
  { athleteId: "ath-28", name: "Rogerio Pinto", email: "athlete-28@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-29", name: "Lucas Ventura López", email: "athlete-29@demo.invalid", squad: "Verin FC" },
  { athleteId: "ath-30", name: "Raúl Toro", email: "athlete-30@demo.invalid", squad: "Verin FC" },
];

function getSeededVaultAthletes() {
  const raw = process.env.SEED_ROSTER_JSON;
  if (!raw) return DEFAULT_VAULT_ATHLETES;
  try {
    const parsed = JSON.parse(raw) as Array<{
      athleteId?: string;
      name?: string;
      email?: string;
      squad?: string;
    }>;
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_VAULT_ATHLETES;
    return parsed
      .filter((item) => item && item.name && item.email)
      .map((item, idx) => ({
        athleteId: item.athleteId || (idx === 0 ? "usr-athlete-1" : `ath-${idx + 1}`),
        name: String(item.name).trim(),
        email: String(item.email).trim().toLowerCase(),
        squad: item.squad === "RcTraining" ? "RcTraining" : "Verin FC",
      }));
  } catch {
    return DEFAULT_VAULT_ATHLETES;
  }
}

function createInitialVaultStore(): AuthVaultStore {
  const nowIso = new Date().toISOString();
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
  const seedDemoAccounts = isProd
    ? process.env.SEED_DEMO_ACCOUNTS === "true"
    : process.env.SEED_DEMO_ACCOUNTS !== "false";
  const configuredSeedPassword = process.env.SEED_DEFAULT_PASSWORD?.trim() || null;
  const seedHash = configuredSeedPassword ? hashPasswordScrypt(configuredSeedPassword) : null;
  const demoPassword =
    process.env.DEMO_ACCOUNT_PASSWORD?.trim() || configuredSeedPassword;
  const demoEnabled = isDemoAccountsEnabled() && Boolean(demoPassword);
  const demoHash = demoEnabled && demoPassword ? hashPasswordScrypt(demoPassword) : null;
  const seededAthletes = getSeededVaultAthletes();

  const users: VaultUserRecord[] = [
    {
      id: COACH_EMILIO_ID,
      name: "Emilio Pazos",
      email: COACH_EMILIO_EMAIL,
      role: "coach",
      organizationId: "org-1",
      organizationName: "RcTraining • Verin FC",
      passwordHash: seedHash,
      passwordVersion: 1,
      accessStatus: seedHash ? "active" : "invited",
      locale: "es",
      onboardingCompletedAt: "2026-06-16T11:52:48.000Z",
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordUpdatedAt: seedHash ? nowIso : null,
      createdAt: "2026-06-16T11:52:48.000Z",
    },
    {
      id: "usr-admin-1",
      name: "Administrador",
      email: "admin@coachpro.com",
      role: "org_admin",
      organizationId: "org-1",
      organizationName: "RcTraining • Verin FC",
      passwordHash: seedHash,
      passwordVersion: 1,
      accessStatus: seedHash ? "active" : "invited",
      locale: "es",
      onboardingCompletedAt: "2026-06-16T11:42:58.000Z",
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordUpdatedAt: seedHash ? nowIso : null,
      createdAt: "2026-06-16T11:42:58.000Z",
    },
    {
      id: "usr-plat-1",
      name: "Director General",
      email: "director@coachpro.com",
      role: "platform_admin",
      organizationId: "org-platform",
      organizationName: "CoachPRO • RcTraining",
      passwordHash: seedHash,
      passwordVersion: 1,
      accessStatus: seedHash ? "active" : "invited",
      locale: "es",
      onboardingCompletedAt: "2026-06-16T11:42:58.000Z",
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordUpdatedAt: seedHash ? nowIso : null,
      createdAt: "2026-06-16T11:42:58.000Z",
    },
    ...seededAthletes.map(
      (ath): VaultUserRecord => ({
        id: ath.athleteId === "usr-athlete-1" ? "usr-athlete-1" : `usr-${ath.athleteId}`,
        name: ath.name,
        email: ath.email.toLowerCase(),
        role: "athlete",
        athleteId: ath.athleteId,
        squad: ath.squad,
        organizationId: "org-1",
        organizationName: "RcTraining • Verin FC",
        passwordHash: seedDemoAccounts && seedHash ? seedHash : null,
        passwordVersion: 1,
        accessStatus: seedDemoAccounts && seedHash ? "active" : "invited",
        locale: "es",
        onboardingCompletedAt: seedDemoAccounts && seedHash ? nowIso : null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: seedDemoAccounts && seedHash ? nowIso : null,
        createdAt: nowIso,
      })
    ),
    ...(demoEnabled && demoHash
      ? [
          {
            id: "usr-demo-coach",
            name: "Demo Coach",
            email: getDemoCoachEmail(),
            role: "coach" as const,
            organizationId: "org-1",
            organizationName: "CoachPRO Demo Sandbox",
            passwordHash: demoHash,
            passwordVersion: 1,
            accessStatus: "active" as const,
            locale: "en" as const,
            onboardingCompletedAt: nowIso,
            failedLoginAttempts: 0,
            lockedUntil: null,
            passwordUpdatedAt: nowIso,
            createdAt: nowIso,
          },
          {
            id: "usr-demo-athlete",
            name: "Demo Athlete",
            email: getDemoAthleteEmail(),
            role: "athlete" as const,
            athleteId: "usr-athlete-1",
            squad: "Demo FC",
            organizationId: "org-1",
            organizationName: "CoachPRO Demo Sandbox",
            passwordHash: demoHash,
            passwordVersion: 1,
            accessStatus: "active" as const,
            locale: "en" as const,
            onboardingCompletedAt: nowIso,
            failedLoginAttempts: 0,
            lockedUntil: null,
            passwordUpdatedAt: nowIso,
            createdAt: nowIso,
          },
        ]
      : []),
  ];

  return {
    version: 1,
    users,
    invites: [],
    revokedSessionIds: [],
    usedInviteHashes: [],
    revokedInviteHashes: [],
    inviteAttemptsByHash: {},
    gdprConsents: [],
    erasedUserIds: [],
    auditLogs: [
      {
        id: `audit-boot-${Date.now()}`,
        actorUserId: COACH_EMILIO_ID,
        actorEmail: COACH_EMILIO_EMAIL,
        action: "AUTH_VAULT_INITIALIZED",
        target: "Emilio Pazos (Single Coach • Invite-Only Policy)",
        ipAddress: "127.0.0.1",
        status: "success",
        createdAt: nowIso,
      },
    ],
  };
}

let memoryVault: AuthVaultStore | null = null;
let vaultMutex: Promise<void> = Promise.resolve();

function loadVaultSync(): AuthVaultStore {
  if (memoryVault) return memoryVault;
  try {
    if (fs.existsSync(VAULT_FILE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(VAULT_FILE_PATH, "utf8")) as AuthVaultStore;
      if (parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        memoryVault = parsed;
        return memoryVault;
      }
    }
  } catch {
    // Re-seed if vault file is unreadable or corrupt
  }
  memoryVault = createInitialVaultStore();
  persistVaultSync(memoryVault);
  return memoryVault;
}

function persistVaultSync(store: AuthVaultStore): void {
  memoryVault = store;
  try {
    const tmpFile = `${VAULT_FILE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store), "utf8");
    fs.renameSync(tmpFile, VAULT_FILE_PATH);
  } catch {
    // Best-effort tmp persistence when running in constrained serverless environments
  }
}

export async function withVaultTransaction<T>(
  fn: (vault: AuthVaultStore) => Promise<T> | T
): Promise<T> {
  const run = async () => {
    const vault = loadVaultSync();
    const res = await fn(vault);
    persistVaultSync(vault);
    return res;
  };
  const next = vaultMutex.then(run, run);
  vaultMutex = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function resetAuthVaultForTest(): void {
  memoryVault = createInitialVaultStore();
  try {
    if (fs.existsSync(VAULT_FILE_PATH)) fs.unlinkSync(VAULT_FILE_PATH);
  } catch {
    // Ignore cleanup errors
  }
}

export function verifySignedSessionCookie(cookieVal: string | undefined): SessionPayload | null {
  const payload = verifySessionSignatureOnly(cookieVal);
  if (!payload) return null;

  const vault = loadVaultSync();
  if (vault.revokedSessionIds.includes(payload.sid)) return null;
  if (vault.erasedUserIds?.includes(payload.userId)) return null;

  const user = vault.users.find((u) => u.id === payload.userId);
  if (user) {
    if (user.accessStatus !== "active") return null;
    if (user.passwordVersion > payload.passwordVersion) return null;
    return {
      ...payload,
      name: user.name,
      email: user.email,
      locale: user.locale,
      onboardingCompletedAt: user.onboardingCompletedAt,
    };
  }
  return payload;
}

export async function verifySignedSessionCookieAsync(
  cookieVal: string | undefined
): Promise<SessionPayload | null> {
  if (isDatabaseConfigured()) {
    return pgVerifySignedSessionAsync(cookieVal);
  }
  return verifySignedSessionCookie(cookieVal);
}

function appendAudit(
  vault: AuthVaultStore,
  actorUserId: string | null,
  actorEmail: string,
  action: string,
  target: string,
  ipAddress: string,
  status: "success" | "warning" | "error"
) {
  vault.auditLogs.unshift({
    id: `aud-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
    actorUserId,
    actorEmail,
    action,
    target,
    ipAddress,
    status,
    createdAt: new Date().toISOString(),
  });
  if (vault.auditLogs.length > 250) {
    vault.auditLogs.length = 250;
  }
}

export async function authenticateWithCredentials(
  emailRaw: string,
  password: string,
  ipAddress: string
): Promise<AuthenticateResult> {
  if (isDatabaseConfigured()) {
    return pgAuthenticateWithCredentials(emailRaw, password, ipAddress);
  }

  const email = emailRaw.trim().toLowerCase();
  const rl = await checkDistributedRateLimit(`login-email:${email}`, {
    maxRequests: 8,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.success) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message: `Too many login attempts. Retry in ${rl.reset}s.`,
    };
  }

  return withVaultTransaction((vault) => {
    const genericAuthFailure: AuthenticateResult = {
      ok: false,
      status: 401,
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password. If you were invited, activate your account with your 6-digit code.",
    };

    const user = vault.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      appendAudit(vault, null, email, "LOGIN_REJECTED_UNINVITED", email, ipAddress, "warning");
      return genericAuthFailure;
    }

    if (user.accessStatus === "revoked" || user.accessStatus === "suspended") {
      appendAudit(vault, user.id, user.email, "LOGIN_BLOCKED_REVOKED", user.accessStatus, ipAddress, "warning");
      return genericAuthFailure;
    }

    if (user.accessStatus === "invited" || !user.passwordHash) {
      appendAudit(vault, user.id, user.email, "LOGIN_PENDING_INVITE", user.email, ipAddress, "warning");
      return genericAuthFailure;
    }

    if (user.lockedUntil && Date.now() < Date.parse(user.lockedUntil)) {
      const remainingSec = Math.ceil((Date.parse(user.lockedUntil) - Date.now()) / 1000);
      return {
        ok: false,
        status: 423,
        code: "ACCOUNT_LOCKED",
        message: `Account temporarily locked due to repeated failures. Retry in ${remainingSec}s.`,
      };
    }

    if (!verifyPasswordHash(password, user.passwordHash)) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_LOGIN_FAILURES) {
        user.lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
        appendAudit(vault, user.id, user.email, "ACCOUNT_LOCKED_BRUTE_FORCE", user.email, ipAddress, "error");
      } else {
        appendAudit(vault, user.id, user.email, "LOGIN_FAILED_PASSWORD", user.email, ipAddress, "warning");
      }
      return {
        ok: false,
        status: 401,
        code: "INVALID_CREDENTIALS",
        message: "Invalid email or password.",
      };
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    const sessionToken = createSignedSessionToken(user);
    appendAudit(vault, user.id, user.email, "LOGIN_SUCCESS", user.role, ipAddress, "success");

    return {
      ok: true,
      status: 200,
      code: "OK",
      message: "Authenticated",
      user,
      sessionToken,
    };
  });
}

export async function revokeSessionById(sid: string, email: string, ipAddress: string): Promise<void> {
  if (isDatabaseConfigured()) {
    return pgRevokeSessionById(sid, email, ipAddress);
  }
  await withVaultTransaction((vault) => {
    if (!vault.revokedSessionIds.includes(sid)) {
      vault.revokedSessionIds.push(sid);
    }
    if (vault.revokedSessionIds.length > 500) {
      vault.revokedSessionIds.shift();
    }
    appendAudit(vault, null, email, "LOGOUT_SESSION_REVOKED", sid, ipAddress, "success");
  });
}

export async function changeUserPassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  signOutOtherSessions: boolean;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; code: string; message: string; sessionToken?: string }> {
  if (isDatabaseConfigured()) {
    return pgChangeUserPassword(params);
  }
  return withVaultTransaction((vault) => {
    const user = vault.users.find((u) => u.id === params.userId);
    if (!user || !user.passwordHash) {
      return { ok: false, status: 404, code: "USER_NOT_FOUND", message: "Account not found" };
    }
    if (user.lockedUntil && Date.now() < Date.parse(user.lockedUntil)) {
      return { ok: false, status: 423, code: "ACCOUNT_LOCKED", message: "Account temporarily locked" };
    }
    if (!verifyPasswordHash(params.currentPassword, user.passwordHash)) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_LOGIN_FAILURES) {
        user.lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
      }
      appendAudit(vault, user.id, user.email, "PASSWORD_CHANGE_FAILED", user.email, params.ipAddress, "warning");
      return { ok: false, status: 401, code: "WRONG_CURRENT_PASSWORD", message: "Current password is incorrect" };
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.passwordHash = hashPasswordScrypt(params.newPassword);
    user.passwordUpdatedAt = new Date().toISOString();
    if (params.signOutOtherSessions) {
      user.passwordVersion += 1;
    }

    appendAudit(vault, user.id, user.email, "PASSWORD_ROTATED", user.email, params.ipAddress, "success");
    return {
      ok: true,
      status: 200,
      code: "PASSWORD_UPDATED",
      message: "Password updated securely.",
      sessionToken: createSignedSessionToken(user),
    };
  });
}

export async function createAthleteInvite(params: {
  session: SessionPayload;
  athleteId?: string;
  athleteName: string;
  email: string;
  squad: string;
  channel: "whatsapp" | "email";
  originUrl: string;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; code: string; message: string; invite?: IssuedInviteResponse }> {
  if (isDatabaseConfigured()) {
    return pgCreateAthleteInvite(params);
  }
  if (!isCoachEmilio(params.session)) {
    return {
      ok: false,
      status: 403,
      code: "COACH_EMILIO_ONLY",
      message: "Restricted: only Coach Emilio Pazos can create athlete invitations.",
    };
  }

  return withVaultTransaction((vault) => {
    const email = params.email.trim().toLowerCase();
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + INVITE_TTL_MS).toISOString();

    let targetUser =
      vault.users.find((u) => u.email.toLowerCase() === email) ||
      (params.athleteId
        ? vault.users.find((u) => u.athleteId === params.athleteId || u.id === params.athleteId)
        : undefined);

    if (targetUser && targetUser.role !== "athlete") {
      return {
        ok: false,
        status: 400,
        code: "INVALID_TARGET_ROLE",
        message: "Cannot send athlete invite to a coach or admin email.",
      };
    }

    const resolvedAthleteId =
      params.athleteId ||
      targetUser?.athleteId ||
      `ath-${crypto.randomBytes(4).toString("hex")}`;

    if (!targetUser) {
      targetUser = {
        id: `usr-${resolvedAthleteId}`,
        name: params.athleteName.trim(),
        email,
        role: "athlete",
        athleteId: resolvedAthleteId,
        squad: params.squad.trim() || "Verin FC",
        organizationId: "org-1",
        organizationName: "RcTraining • Verin FC",
        passwordHash: null,
        passwordVersion: 1,
        accessStatus: "invited",
        locale: "es",
        onboardingCompletedAt: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: null,
        createdAt: nowIso,
      };
      vault.users.push(targetUser);
    } else {
      targetUser.email = email;
      targetUser.name = params.athleteName.trim();
      targetUser.squad = params.squad.trim() || targetUser.squad || "Verin FC";
      targetUser.passwordVersion += 1;
      targetUser.accessStatus = "invited";
      targetUser.passwordHash = null;
      targetUser.onboardingCompletedAt = null;
    }

    for (const prev of vault.invites) {
      if (
        (prev.email.toLowerCase() === email || prev.athleteId === resolvedAthleteId) &&
        !prev.revokedAt &&
        !prev.usedAt
      ) {
        prev.revokedAt = nowIso;
        if (!vault.revokedInviteHashes.includes(prev.tokenHash)) {
          vault.revokedInviteHashes.push(prev.tokenHash);
        }
      }
    }

    const nonceHex = crypto.randomBytes(32).toString("hex");
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHmac = computeOtpHmac(email, nonceHex, otp);
    const inviteId = `inv-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;

    const rawToken = sealInviteEnvelope({
      id: inviteId,
      athleteId: resolvedAthleteId,
      athleteName: params.athleteName.trim(),
      email,
      squad: params.squad.trim() || "Verin FC",
      nonceHex,
      otpHmac,
      expMs: nowMs + INVITE_TTL_MS,
      iatMs: nowMs,
    });
    const tokenHash = sha256Hex(rawToken);

    const record: VaultInviteRecord = {
      id: inviteId,
      athleteId: resolvedAthleteId,
      athleteName: params.athleteName.trim(),
      email,
      squad: params.squad.trim() || "Verin FC",
      tokenHash,
      nonceHex,
      otpHmac,
      createdByUserId: COACH_EMILIO_ID,
      createdByEmail: COACH_EMILIO_EMAIL,
      channel: params.channel,
      expiresAt,
      usedAt: null,
      revokedAt: null,
      attemptsCount: 0,
      createdAt: nowIso,
    };

    vault.invites.unshift(record);
    appendAudit(
      vault,
      params.session.userId,
      params.session.email,
      "INVITE_CREATED",
      `${params.athleteName.trim()} (${email})`,
      params.ipAddress,
      "success"
    );

    const invitePath = `/invite?token=${encodeURIComponent(rawToken)}`;
    const { formattedOtp, whatsappMessageEn, whatsappMessageEs } = buildWhatsappInviteMessages({
      athleteName: record.athleteName,
      email: record.email,
      otp,
      invitePath,
      originUrl: params.originUrl,
    });

    return {
      ok: true,
      status: 201,
      code: "INVITE_CREATED",
      message: "Invitation generated.",
      invite: {
        inviteId,
        athleteId: resolvedAthleteId,
        athleteName: record.athleteName,
        email: record.email,
        squad: record.squad,
        otp,
        formattedOtp,
        rawToken,
        invitePath,
        expiresAt,
        status: "pending",
        whatsappMessageEn,
        whatsappMessageEs,
      },
    };
  });
}

export async function verifyInviteCredentials(params: {
  email: string;
  otp: string;
  token?: string;
  ipAddress: string;
}): Promise<{
  ok: boolean;
  status: number;
  code: string;
  message: string;
  remainingAttempts?: number;
  claimToken?: string;
  preview?: { athleteId: string; athleteName: string; email: string; squad: string };
}> {
  if (isDatabaseConfigured()) {
    return pgVerifyInviteCredentials(params);
  }

  const email = params.email.trim().toLowerCase();
  const otp = params.otp.replace(/\s|-/g, "");

  const ipRl = await checkDistributedRateLimit(`invite-verify-ip:${params.ipAddress}`, {
    maxRequests: 15,
    windowMs: 15 * 60 * 1000,
  });
  if (!ipRl.success) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message: `Too many verification attempts from this network. Wait ${ipRl.reset}s.`,
    };
  }

  let candidateHashPrecheck = "";
  if (params.token && params.token.trim().length > 0) {
    candidateHashPrecheck = sha256Hex(params.token.trim());
    const invRl = await checkDistributedRateLimit(`invite-token:${candidateHashPrecheck}`, {
      maxRequests: 5,
      windowMs: 15 * 60 * 1000,
    });
    if (!invRl.success) {
      return {
        ok: false,
        status: 429,
        code: "INVITE_RATE_LIMITED",
        message: "Too many attempts on this invitation.",
      };
    }
  }

  return withVaultTransaction((vault) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    let invite: VaultInviteRecord | undefined;
    let candidateHash = candidateHashPrecheck;

    if (params.token && params.token.trim().length > 0) {
      const envelope = openInviteEnvelope(params.token.trim());
      if (!envelope) {
        appendAudit(vault, null, email, "INVITE_INVALID_TOKEN_ENVELOPE", email, params.ipAddress, "warning");
        return {
          ok: false,
          status: 400,
          code: "INVALID_INVITE_TOKEN",
          message: "Invalid or corrupted invitation link.",
        };
      }

      invite = vault.invites.find((i) => i.tokenHash === candidateHash);
      if (!invite) {
        const priorAttempts = vault.inviteAttemptsByHash[candidateHash] || 0;
        const alreadyUsed = vault.usedInviteHashes.includes(candidateHash);
        const alreadyRevoked = vault.revokedInviteHashes.includes(candidateHash);
        invite = {
          id: envelope.id,
          athleteId: envelope.athleteId,
          athleteName: envelope.athleteName,
          email: envelope.email.toLowerCase(),
          squad: envelope.squad,
          tokenHash: candidateHash,
          nonceHex: envelope.nonceHex,
          otpHmac: envelope.otpHmac,
          createdByUserId: COACH_EMILIO_ID,
          createdByEmail: COACH_EMILIO_EMAIL,
          channel: "whatsapp",
          expiresAt: new Date(envelope.expMs).toISOString(),
          usedAt: alreadyUsed ? nowIso : null,
          revokedAt: alreadyRevoked ? nowIso : null,
          attemptsCount: priorAttempts,
          createdAt: new Date(envelope.iatMs).toISOString(),
        };
        vault.invites.unshift(invite);
      }
    } else {
      invite = vault.invites.find(
        (i) => i.email.toLowerCase() === email && !i.usedAt && !i.revokedAt
      );
      if (invite) {
        candidateHash = invite.tokenHash;
      }
    }

    if (!invite) {
      appendAudit(vault, null, email, "INVITE_NOT_FOUND", email, params.ipAddress, "warning");
      return {
        ok: false,
        status: 404,
        code: "INVITE_NOT_FOUND",
        message: "No active invitation found for this email. Ask Coach Emilio Pazos for an invite.",
      };
    }

    if (invite.usedAt || vault.usedInviteHashes.includes(invite.tokenHash)) {
      return {
        ok: false,
        status: 409,
        code: "INVITE_ALREADY_USED",
        message: "This invitation was already activated. Sign in with your password.",
      };
    }

    if (invite.revokedAt || vault.revokedInviteHashes.includes(invite.tokenHash)) {
      return {
        ok: false,
        status: 403,
        code: "INVITE_REVOKED",
        message: "This invitation has been revoked or locked. Ask Coach Emilio Pazos for a new invite.",
      };
    }

    if (nowMs > Date.parse(invite.expiresAt)) {
      return {
        ok: false,
        status: 410,
        code: "INVITE_EXPIRED",
        message: "This invitation expired (72-hour window ended). Ask Coach Emilio Pazos to regenerate it.",
      };
    }

    if (invite.attemptsCount >= MAX_OTP_ATTEMPTS) {
      invite.revokedAt = nowIso;
      if (!vault.revokedInviteHashes.includes(invite.tokenHash)) {
        vault.revokedInviteHashes.push(invite.tokenHash);
      }
      return {
        ok: false,
        status: 403,
        code: "INVITE_LOCKED_MAX_ATTEMPTS",
        message: "Maximum 3 attempts reached. Invitation invalidated for security.",
      };
    }

    const emailMatches = invite.email.toLowerCase() === email;
    const expectedHmac = computeOtpHmac(invite.email, invite.nonceHex, otp);
    const otpMatches = emailMatches && timingSafeHexEqual(expectedHmac, invite.otpHmac);

    if (!otpMatches) {
      invite.attemptsCount += 1;
      vault.inviteAttemptsByHash[invite.tokenHash] = invite.attemptsCount;

      if (invite.attemptsCount >= MAX_OTP_ATTEMPTS) {
        invite.revokedAt = nowIso;
        if (!vault.revokedInviteHashes.includes(invite.tokenHash)) {
          vault.revokedInviteHashes.push(invite.tokenHash);
        }
        appendAudit(
          vault,
          null,
          email,
          "INVITE_AUTO_REVOKED_3_ATTEMPTS",
          invite.id,
          params.ipAddress,
          "error"
        );
        return {
          ok: false,
          status: 403,
          code: "INVITE_LOCKED_MAX_ATTEMPTS",
          remainingAttempts: 0,
          message: "Invalid code (3/3 attempts used). Invitation invalidated for security.",
        };
      }

      const remainingAttempts = MAX_OTP_ATTEMPTS - invite.attemptsCount;
      appendAudit(vault, null, email, "INVITE_OTP_MISMATCH", `${invite.id} (left:${remainingAttempts})`, params.ipAddress, "warning");
      return {
        ok: false,
        status: 401,
        code: "INVALID_INVITE_CODE",
        remainingAttempts,
        message: `Email or 6-digit code incorrect. ${remainingAttempts} attempt(s) remaining.`,
      };
    }

    const claimToken = createInviteClaimToken({
      inviteId: invite.id,
      tokenHash: invite.tokenHash,
      nonceHex: invite.nonceHex,
      otpHmac: invite.otpHmac,
      email: invite.email,
      athleteId: invite.athleteId,
      athleteName: invite.athleteName,
      squad: invite.squad,
      expiresAt: invite.expiresAt,
    });

    appendAudit(vault, null, invite.email, "INVITE_OTP_VERIFIED", invite.id, params.ipAddress, "success");

    return {
      ok: true,
      status: 200,
      code: "INVITE_VERIFIED",
      message: "Invitation verified. Proceed to set your password.",
      claimToken,
      preview: {
        athleteId: invite.athleteId,
        athleteName: invite.athleteName,
        email: invite.email,
        squad: invite.squad,
      },
    };
  });
}

export async function activateInviteWithPassword(params: {
  claimCookie: string | undefined;
  password: string;
  locale: "en" | "es";
  gdprConsent?: boolean;
  ipAddress: string;
}): Promise<{
  ok: boolean;
  status: number;
  code: string;
  message: string;
  user?: VaultUserRecord;
  sessionToken?: string;
}> {
  if (params.gdprConsent === false) {
    return {
      ok: false,
      status: 400,
      code: "GDPR_CONSENT_REQUIRED",
      message: "Explicit EU GDPR consent for training and recovery data is required to activate your account.",
    };
  }
  if (isDatabaseConfigured()) {
    return pgActivateInviteWithPassword(params);
  }

  const claim = verifyInviteClaimCookie(params.claimCookie);
  if (!claim) {
    return {
      ok: false,
      status: 401,
      code: "MISSING_OR_EXPIRED_INVITE_CLAIM",
      message: "Invitation verification expired. Re-verify your email and 6-digit code.",
    };
  }

  return withVaultTransaction((vault) => {
    const nowIso = new Date().toISOString();

    if (
      vault.usedInviteHashes.includes(claim.tokenHash) ||
      vault.revokedInviteHashes.includes(claim.tokenHash)
    ) {
      return {
        ok: false,
        status: 409,
        code: "INVITE_NO_LONGER_VALID",
        message: "This invitation has already been used or revoked.",
      };
    }

    let invite = vault.invites.find((i) => i.tokenHash === claim.tokenHash);
    if (invite) {
      if (invite.usedAt) {
        return { ok: false, status: 409, code: "INVITE_ALREADY_USED", message: "Invitation already redeemed." };
      }
      if (invite.revokedAt) {
        return { ok: false, status: 403, code: "INVITE_REVOKED", message: "Invitation has been revoked." };
      }
      if (Date.now() > Date.parse(invite.expiresAt)) {
        return { ok: false, status: 410, code: "INVITE_EXPIRED", message: "Invitation has expired." };
      }
      invite.usedAt = nowIso;
    } else {
      invite = {
        id: claim.inviteId,
        athleteId: claim.athleteId,
        athleteName: claim.athleteName,
        email: claim.email,
        squad: claim.squad,
        tokenHash: claim.tokenHash,
        nonceHex: claim.nonceHex,
        otpHmac: claim.otpHmac,
        createdByUserId: COACH_EMILIO_ID,
        createdByEmail: COACH_EMILIO_EMAIL,
        channel: "whatsapp",
        expiresAt: claim.expiresAt,
        usedAt: nowIso,
        revokedAt: null,
        attemptsCount: 0,
        createdAt: nowIso,
      };
      vault.invites.unshift(invite);
    }

    vault.usedInviteHashes.push(claim.tokenHash);

    let user = vault.users.find(
      (u) =>
        u.email.toLowerCase() === claim.email.toLowerCase() ||
        u.athleteId === claim.athleteId
    );
    const passwordHash = hashPasswordScrypt(params.password);

    if (!user) {
      user = {
        id: claim.athleteId.startsWith("usr-") ? claim.athleteId : `usr-${claim.athleteId}`,
        name: claim.athleteName,
        email: claim.email.toLowerCase(),
        role: "athlete",
        athleteId: claim.athleteId,
        squad: claim.squad,
        organizationId: "org-1",
        organizationName: "RcTraining • Verin FC",
        passwordHash,
        passwordVersion: 1,
        accessStatus: "active",
        locale: params.locale,
        onboardingCompletedAt: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: nowIso,
        gdprConsentAt: nowIso,
        gdprPolicyVersion: GDPR_POLICY_VERSION,
        createdAt: nowIso,
      };
      vault.users.push(user);
    } else {
      user.email = claim.email.toLowerCase();
      user.name = claim.athleteName;
      user.passwordHash = passwordHash;
      user.passwordVersion += 1;
      user.accessStatus = "active";
      user.locale = params.locale;
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      user.passwordUpdatedAt = nowIso;
      user.gdprConsentAt = nowIso;
      user.gdprPolicyVersion = GDPR_POLICY_VERSION;
      user.onboardingCompletedAt = null;
    }

    if (!vault.gdprConsents) {
      vault.gdprConsents = [];
    }
    vault.gdprConsents.unshift({
      id: `gdpr-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      userId: user.id,
      consentType: "art9_health_data",
      policyVersion: GDPR_POLICY_VERSION,
      granted: true,
      ipHash: sha256Hex(params.ipAddress),
      createdAt: nowIso,
    });

    const sessionToken = createSignedSessionToken(user);
    appendAudit(
      vault,
      user.id,
      user.email,
      "GDPR_ART9_CONSENT_RECORDED",
      GDPR_POLICY_VERSION,
      params.ipAddress,
      "success"
    );
    appendAudit(
      vault,
      user.id,
      user.email,
      "INVITE_ACCEPTED_ACCOUNT_ACTIVATED",
      invite.id,
      params.ipAddress,
      "success"
    );

    return {
      ok: true,
      status: 200,
      code: "ACCOUNT_ACTIVATED",
      message: "Account activated securely.",
      user,
      sessionToken,
    };
  });
}

export async function completeAthleteOnboarding(params: {
  session: SessionPayload;
  locale?: "en" | "es";
  name?: string;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  trainingGoal?: string;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; user?: VaultUserRecord; sessionToken?: string }> {
  if (isDatabaseConfigured()) {
    return pgCompleteAthleteOnboarding(params);
  }
  return withVaultTransaction((vault) => {
    const nowIso = new Date().toISOString();
    let user = vault.users.find((u) => u.id === params.session.userId);
    if (!user) {
      user = {
        id: params.session.userId,
        name: params.name?.trim() || params.session.name,
        email: params.session.email,
        role: params.session.role,
        athleteId: params.session.athleteId,
        organizationId: params.session.organizationId,
        organizationName: params.session.organizationName,
        passwordHash: null,
        passwordVersion: params.session.passwordVersion,
        accessStatus: "active",
        locale: params.locale || params.session.locale || "es",
        onboardingCompletedAt: nowIso,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: nowIso,
        createdAt: nowIso,
      };
      vault.users.push(user);
    } else {
      if (params.name && params.name.trim().length >= 2) user.name = params.name.trim();
      if (params.locale) user.locale = params.locale;
      user.onboardingCompletedAt = nowIso;
    }

    appendAudit(vault, user.id, user.email, "ONBOARDING_COMPLETED", user.id, params.ipAddress, "success");
    return {
      ok: true,
      status: 200,
      user,
      sessionToken: createSignedSessionToken(user),
    };
  });
}

export async function listCoachInvitesAndAccess(session: SessionPayload | null): Promise<{
  ok: boolean;
  status: number;
  message?: string;
  invites?: Array<{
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
  }>;
  athleteAccess?: Array<{
    userId: string;
    athleteId: string;
    name: string;
    email: string;
    squad: string;
    accessStatus: AccessStatus;
    onboardingCompletedAt: string | null;
  }>;
  auditLogs?: VaultAuditEntry[];
}> {
  if (isDatabaseConfigured()) {
    return pgListCoachInvitesAndAccess(session);
  }
  if (!isCoachEmilio(session)) {
    return {
      ok: false,
      status: 403,
      message: "Restricted: only Coach Emilio Pazos can view invitations and athlete access.",
    };
  }

  return withVaultTransaction((vault) => {
    const nowMs = Date.now();
    return {
      ok: true,
      status: 200,
      invites: vault.invites.map((inv) => ({
        id: inv.id,
        athleteId: inv.athleteId,
        athleteName: inv.athleteName,
        email: inv.email,
        squad: inv.squad,
        channel: inv.channel,
        status: computeInviteStatus(inv, nowMs),
        attemptsCount: inv.attemptsCount,
        maxAttempts: MAX_OTP_ATTEMPTS,
        expiresAt: inv.expiresAt,
        usedAt: inv.usedAt,
        revokedAt: inv.revokedAt,
        createdAt: inv.createdAt,
      })),
      athleteAccess: vault.users
        .filter((u) => u.role === "athlete")
        .map((u) => ({
          userId: u.id,
          athleteId: u.athleteId || u.id,
          name: u.name,
          email: u.email,
          squad: u.squad || "Verin FC",
          accessStatus: u.accessStatus,
          onboardingCompletedAt: u.onboardingCompletedAt,
        })),
      auditLogs: vault.auditLogs.slice(0, 30),
    };
  });
}

export async function manageInviteOrAccess(params: {
  session: SessionPayload | null;
  inviteId?: string;
  userId?: string;
  action: "revoke_invite" | "revoke_access" | "restore_access";
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; code: string; message: string }> {
  if (isDatabaseConfigured()) {
    return pgManageInviteOrAccess(params);
  }
  if (!isCoachEmilio(params.session)) {
    return {
      ok: false,
      status: 403,
      code: "COACH_EMILIO_ONLY",
      message: "Restricted: only Coach Emilio Pazos can revoke or restore access.",
    };
  }

  return withVaultTransaction((vault) => {
    const nowIso = new Date().toISOString();

    if (params.action === "revoke_invite" && params.inviteId) {
      const inv = vault.invites.find((i) => i.id === params.inviteId);
      if (!inv) {
        return { ok: false, status: 404, code: "INVITE_NOT_FOUND", message: "Invitation not found." };
      }
      if (inv.usedAt) {
        return {
          ok: false,
          status: 400,
          code: "INVITE_ALREADY_ACCEPTED",
          message: "Invite already accepted — use Revoke Access on the athlete instead.",
        };
      }
      inv.revokedAt = nowIso;
      if (!vault.revokedInviteHashes.includes(inv.tokenHash)) {
        vault.revokedInviteHashes.push(inv.tokenHash);
      }
      appendAudit(vault, params.session!.userId, params.session!.email, "INVITE_REVOKED", inv.email, params.ipAddress, "warning");
      return { ok: true, status: 200, code: "INVITE_REVOKED", message: "Invitation revoked." };
    }

    const user = vault.users.find(
      (u) => u.id === params.userId || u.athleteId === params.userId
    );
    if (!user || user.role !== "athlete") {
      return { ok: false, status: 404, code: "ATHLETE_NOT_FOUND", message: "Athlete user not found." };
    }

    if (params.action === "revoke_access") {
      user.accessStatus = "revoked";
      user.passwordVersion += 1;
      for (const inv of vault.invites) {
        if (inv.athleteId === user.athleteId && !inv.usedAt && !inv.revokedAt) {
          inv.revokedAt = nowIso;
          vault.revokedInviteHashes.push(inv.tokenHash);
        }
      }
      appendAudit(vault, params.session!.userId, params.session!.email, "ATHLETE_ACCESS_REVOKED", user.email, params.ipAddress, "error");
      return { ok: true, status: 200, code: "ACCESS_REVOKED", message: `Revoked access for ${user.name}.` };
    }

    if (params.action === "restore_access") {
      user.accessStatus = user.passwordHash ? "active" : "invited";
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      appendAudit(vault, params.session!.userId, params.session!.email, "ATHLETE_ACCESS_RESTORED", user.email, params.ipAddress, "success");
      return { ok: true, status: 200, code: "ACCESS_RESTORED", message: `Restored access for ${user.name}.` };
    }

    return { ok: false, status: 400, code: "UNSUPPORTED_ACTION", message: "Unsupported action." };
  });
}

export async function regenerateInviteById(params: {
  session: SessionPayload | null;
  inviteId: string;
  originUrl: string;
  ipAddress: string;
}) {
  if (isDatabaseConfigured()) {
    return pgRegenerateInviteById(params);
  }
  if (!isCoachEmilio(params.session)) {
    return {
      ok: false,
      status: 403,
      code: "COACH_EMILIO_ONLY",
      message: "Restricted: only Coach Emilio Pazos can regenerate invitations.",
    };
  }

  const vault = loadVaultSync();
  const existing = vault.invites.find((i) => i.id === params.inviteId);
  if (!existing) {
    return { ok: false, status: 404, code: "INVITE_NOT_FOUND", message: "Invitation not found." };
  }

  return createAthleteInvite({
    session: params.session,
    athleteId: existing.athleteId,
    athleteName: existing.athleteName,
    email: existing.email,
    squad: existing.squad,
    channel: existing.channel,
    originUrl: params.originUrl,
    ipAddress: params.ipAddress,
  });
}

export async function getRecentVaultAuditLogs(limit = 50): Promise<VaultAuditEntry[]> {
  const vault = loadVaultSync();
  return vault.auditLogs.slice(0, Math.max(1, limit));
}

export async function exportGdprUserBundle(session: SessionPayload): Promise<{
  ok: boolean;
  status: number;
  code?: string;
  message?: string;
  bundle?: GdprExportBundle;
}> {
  if (isDatabaseConfigured()) {
    return pgExportUserGdprData(session);
  }

  const vault = loadVaultSync();
  if (vault.erasedUserIds?.includes(session.userId)) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Account record not found.",
    };
  }

  const user = vault.users.find((u) => u.id === session.userId);
  if (!user) {
    return {
      ok: false,
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
      message: "Account record not found.",
    };
  }

  const scoped = await buildScopedBootstrapPayload(session);
  const athlete = scoped.state.athletes[0] || null;
  const consents = (vault.gdprConsents ?? []).filter((c) => c.userId === user.id);
  const invites = vault.invites
    .filter(
      (i) =>
        i.email.toLowerCase() === user.email.toLowerCase() ||
        (user.athleteId ? i.athleteId === user.athleteId : false)
    )
    .map((inv) => ({
      id: inv.id,
      channel: inv.channel,
      expiresAt: inv.expiresAt,
      usedAt: inv.usedAt,
      revokedAt: inv.revokedAt,
      createdAt: inv.createdAt,
    }));

  await withVaultTransaction((txVault) => {
    appendAudit(
      txVault,
      user.id,
      user.email,
      "GDPR_ART15_DATA_EXPORTED",
      user.id,
      "127.0.0.1",
      "success"
    );
  });

  return {
    ok: true,
    status: 200,
    bundle: {
      schemaVersion: "gdpr-art15-v1",
      exportedAt: new Date().toISOString(),
      dataRegion: "eu-central-1",
      controller: {
        club: user.organizationName,
        headCoach: "Emilio Pazos",
        policyVersion: user.gdprPolicyVersion ?? GDPR_POLICY_VERSION,
      },
      account: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        locale: user.locale,
        accessStatus: user.accessStatus,
        onboardingCompletedAt: user.onboardingCompletedAt,
        gdprConsentAt: user.gdprConsentAt ?? null,
        gdprPolicyVersion: user.gdprPolicyVersion ?? null,
        createdAt: user.createdAt,
      },
      consents: consents.map((c) => ({
        id: c.id,
        consentType: c.consentType,
        policyVersion: c.policyVersion,
        accepted: c.granted,
        acceptedAt: c.createdAt,
      })),
      sessions: [
        {
          sid: session.sid,
          expiresAt: new Date(session.exp * 1000).toISOString(),
          revokedAt: null,
          lastSeenAt: new Date().toISOString(),
          createdAt: new Date(session.iat * 1000).toISOString(),
        },
      ],
      athleteProfile: athlete ? ({ ...athlete } as Record<string, unknown>) : null,
      checkIns: scoped.state.checkIns.map((c) => ({ ...c }) as Record<string, unknown>),
      injuries: [
        ...(athlete?.injuryStatus?.hasInjury ? [{ ...athlete.injuryStatus }] : []),
        ...scoped.state.checkIns
          .filter((c) => c.hasInjury)
          .map((c) => ({
            checkInId: c.id,
            date: c.date,
            region: c.injuryLocation,
            severity: c.injurySeverity,
            notes: c.injuryNotes,
          })),
      ],
      workoutSets: (scoped.state.activeSession?.sets ?? []).map(
        (s) => ({ ...s }) as Record<string, unknown>
      ),
      companion: scoped.companionSeed ? { ...scoped.companionSeed } : null,
      invitations: invites,
      chatMessages: scoped.state.messages.map((m) => ({ ...m }) as Record<string, unknown>),
      bonoboChatMessages: [],
      coachNotes: scoped.state.notes
        .filter((n) => !n.isPrivate || session.role === "coach")
        .map((n) => ({ ...n }) as Record<string, unknown>),
      rewardTransactions: [],
      gdprRights: {
        art15Access: "/api/gdpr/export",
        art16Rectification: "/api/user/profile & /api/athlete/profile",
        art17Erasure: "/api/gdpr/account",
        art18RestrictionOfProcessing: "/api/gdpr/preferences",
        art20DataPortability: "/api/gdpr/export",
        art21ObjectToAiProcessing: "/api/gdpr/preferences",
        processingRestricted: Boolean((user as { processingRestricted?: boolean }).processingRestricted),
        aiOptOut: Boolean((user as { aiOptOut?: boolean }).aiOptOut),
      },
      retentionAndProcessors: {
        storageRegion: "EU Central (Frankfurt, fra1)",
        backupRetentionDays: 30,
        processors: [
          "Neon Serverless Postgres (eu-central-1, Frankfurt)",
          "Vercel Functions & Edge Network (fra1, Frankfurt)",
          "Upstash Redis (EU rate-limiting & daily AI quota)",
          "Google Gemini API (sanitized zero-PII fitness context only)",
        ],
      },
    },
  };
}

export async function eraseAccountWithVerification(params: {
  session: SessionPayload;
  currentPassword: string;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; code: string; message: string }> {
  if (hasCoachEmilioAuthority(params.session)) {
    return {
      ok: false,
      status: 403,
      code: "SINGLE_COACH_PROTECTED",
      message:
        "The single Head Coach account (Emilio Pazos) is protected against accidental self-deletion.",
    };
  }

  if (isDatabaseConfigured()) {
    return pgEraseAccountWithVerification(params);
  }

  return withVaultTransaction((vault) => {
    const userIndex = vault.users.findIndex((u) => u.id === params.session.userId);
    if (userIndex === -1) {
      return {
        ok: false,
        status: 404,
        code: "ACCOUNT_NOT_FOUND",
        message: "Account record not found.",
      };
    }

    const user = vault.users[userIndex];
    if (!verifyPasswordHash(params.currentPassword, user.passwordHash)) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_LOGIN_FAILURES) {
        user.lockedUntil = new Date(Date.now() + LOGIN_LOCKOUT_MS).toISOString();
      }
      appendAudit(
        vault,
        user.id,
        user.email,
        "ACCOUNT_ERASURE_REJECTED_BAD_PASSWORD",
        user.id,
        params.ipAddress,
        "warning"
      );
      return {
        ok: false,
        status: 401,
        code: "WRONG_CURRENT_PASSWORD",
        message: "Current password is incorrect.",
      };
    }

    const cleanEmail = user.email.toLowerCase();
    const anonSubject = `anon:${sha256Hex(cleanEmail).slice(0, 16)}`;

    // Remove user and related invite/consent records
    vault.users.splice(userIndex, 1);
    if (!vault.erasedUserIds) {
      vault.erasedUserIds = [];
    }
    if (!vault.erasedUserIds.includes(user.id)) {
      vault.erasedUserIds.push(user.id);
    }
    if (!vault.revokedSessionIds.includes(params.session.sid)) {
      vault.revokedSessionIds.push(params.session.sid);
    }
    vault.invites = vault.invites.filter(
      (i) =>
        i.email.toLowerCase() !== cleanEmail &&
        (!user.athleteId || i.athleteId !== user.athleteId)
    );
    if (vault.gdprConsents) {
      vault.gdprConsents = vault.gdprConsents.filter((c) => c.userId !== user.id);
    }

    const cleanName = user.name.trim().toLowerCase();
    // Scrub identifying PII from existing vault audit logs for this subject
    vault.auditLogs = vault.auditLogs.map((entry) => {
      const targetLower = entry.target.toLowerCase();
      if (
        entry.actorUserId === user.id ||
        entry.actorEmail.toLowerCase() === cleanEmail ||
        targetLower.includes(cleanEmail) ||
        (cleanName.length >= 2 && targetLower.includes(cleanName))
      ) {
        return {
          ...entry,
          actorUserId: null,
          actorEmail: "erased@gdpr-art17.invalid",
          target: anonSubject,
        };
      }
      return entry;
    });

    // Insert anonymized GDPR Art. 17 erasure tombstone
    appendAudit(
      vault,
      null,
      "erased@gdpr-art17.invalid",
      "GDPR_ART17_ACCOUNT_ERASED",
      anonSubject,
      params.ipAddress,
      "success"
    );

    return {
      ok: true,
      status: 200,
      code: "ACCOUNT_ERASED",
      message: "Your account and personal training telemetry have been permanently deleted.",
    };
  });
}

export interface UserGdprPreferences {
  processingRestricted: boolean;
  aiOptOut: boolean;
}

export async function getUserGdprPreferences(
  session: SessionPayload
): Promise<UserGdprPreferences> {
  if (isDatabaseConfigured()) {
    const { pgGetUserGdprPreferences } = await import(
      "./repositories/postgresGdprRepository"
    );
    return pgGetUserGdprPreferences(session);
  }
  const vault = loadVaultSync();
  const user = vault.users.find((u) => u.id === session.userId) as
    | (VaultUserRecord & { processingRestricted?: boolean; aiOptOut?: boolean })
    | undefined;
  return {
    processingRestricted: Boolean(user?.processingRestricted),
    aiOptOut: Boolean(user?.aiOptOut),
  };
}

export async function updateUserGdprPreferences(params: {
  session: SessionPayload;
  processingRestricted?: boolean;
  aiOptOut?: boolean;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; preferences: UserGdprPreferences }> {
  if (isDatabaseConfigured()) {
    const { pgUpdateUserGdprPreferences } = await import(
      "./repositories/postgresGdprRepository"
    );
    return pgUpdateUserGdprPreferences(params);
  }

  return withVaultTransaction((vault) => {
    const user = vault.users.find((u) => u.id === params.session.userId) as
      | (VaultUserRecord & { processingRestricted?: boolean; aiOptOut?: boolean })
      | undefined;
    if (!user) {
      return {
        ok: false,
        status: 404,
        preferences: { processingRestricted: false, aiOptOut: false },
      };
    }
    if (params.processingRestricted !== undefined) {
      user.processingRestricted = params.processingRestricted;
    }
    if (params.aiOptOut !== undefined) {
      user.aiOptOut = params.aiOptOut;
    }
    appendAudit(
      vault,
      user.id,
      user.email,
      "GDPR_ART18_21_PREFERENCES_UPDATED",
      user.id,
      params.ipAddress,
      "success"
    );
    return {
      ok: true,
      status: 200,
      preferences: {
        processingRestricted: Boolean(user.processingRestricted),
        aiOptOut: Boolean(user.aiOptOut),
      },
    };
  });
}
