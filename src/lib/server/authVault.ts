import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { UserRole } from "@/types";
import { checkRateLimit } from "@/lib/rateLimit";

export type AccessStatus = "invited" | "active" | "suspended" | "revoked";
export type InviteStatus = "pending" | "accepted" | "expired" | "revoked";

export interface VaultUserRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  athleteId?: string;
  squad?: string;
  organizationId: string;
  organizationName: string;
  passwordHash: string | null;
  passwordVersion: number;
  accessStatus: AccessStatus;
  locale: "en" | "es";
  onboardingCompletedAt: string | null;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  passwordUpdatedAt: string | null;
  createdAt: string;
}

export interface VaultInviteRecord {
  id: string;
  athleteId: string;
  athleteName: string;
  email: string;
  squad: string;
  tokenHash: string;
  nonceHex: string;
  otpHmac: string;
  createdByUserId: string;
  createdByEmail: string;
  channel: "whatsapp" | "email";
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  attemptsCount: number;
  createdAt: string;
}

export interface VaultAuditEntry {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  action: string;
  target: string;
  ipAddress: string;
  status: "success" | "warning" | "error";
  createdAt: string;
}

export interface SessionPayload {
  sid: string;
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  athleteId?: string;
  organizationId: string;
  organizationName: string;
  passwordVersion: number;
  locale: "en" | "es";
  onboardingCompletedAt: string | null;
  iat: number;
  exp: number;
}

export interface InviteClaimPayload {
  inviteId: string;
  tokenHash: string;
  nonceHex: string;
  otpHmac: string;
  email: string;
  athleteId: string;
  athleteName: string;
  squad: string;
  expiresAt: string;
  exp: number;
}

interface InviteEnvelope {
  id: string;
  athleteId: string;
  athleteName: string;
  email: string;
  squad: string;
  nonceHex: string;
  otpHmac: string;
  expMs: number;
  iatMs: number;
}

interface AuthVaultStore {
  version: number;
  users: VaultUserRecord[];
  invites: VaultInviteRecord[];
  revokedSessionIds: string[];
  usedInviteHashes: string[];
  revokedInviteHashes: string[];
  inviteAttemptsByHash: Record<string, number>;
  auditLogs: VaultAuditEntry[];
}

const USE_HOST_PREFIX = process.env.VERCEL === "1";

export const SESSION_COOKIE_NAME = USE_HOST_PREFIX
  ? "__Host-bonobo_session"
  : "bonobo_session";
export const INVITE_CLAIM_COOKIE_NAME = USE_HOST_PREFIX
  ? "__Host-bonobo_invite_claim"
  : "bonobo_invite_claim";

const COACH_EMILIO_ID = "usr-coach-1";
const COACH_EMILIO_EMAIL = "pazosseoaneemilio@gmail.com";
const MAX_LOGIN_FAILURES = 5;
const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
const SESSION_TTL_SEC = 14 * 24 * 60 * 60;
const INVITE_TTL_MS = 72 * 60 * 60 * 1000;
const INVITE_CLAIM_TTL_SEC = 15 * 60;
const MAX_OTP_ATTEMPTS = 3;

const VAULT_FILE_PATH = path.join(os.tmpdir(), "coachpro-bonobo-auth-vault-v1.json");

function getMasterSecretMaterial(): string {
  const configured =
    process.env.AUTH_SESSION_SECRET ||
    process.env.API_SECRET_KEY ||
    process.env.NEXTAUTH_SECRET;
  if (configured && configured.length >= 16) {
    return configured;
  }
  // Ephemeral fallback strictly for pre-Hostinger development/demo environments
  return "coachpro-verin-emilio-pazos-pre-hostinger-vault-key-2026";
}

function deriveKey(purpose: string): Buffer {
  return crypto
    .createHmac("sha256", getMasterSecretMaterial())
    .update(`coachpro-auth-domain::${purpose}`)
    .digest();
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function computeOtpHmac(email: string, nonceHex: string, otp: string): string {
  return crypto
    .createHmac("sha256", deriveKey("otp-hmac-v1"))
    .update(`${email.trim().toLowerCase()}:${nonceHex}:${otp.trim()}`)
    .digest("hex");
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  try {
    const a = Buffer.from(aHex, "hex");
    const b = Buffer.from(bHex, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPasswordHash(password: string, storedHash: string | null): boolean {
  if (!storedHash || !password) return false;
  const parts = storedHash.split("$");
  if (parts.length === 3 && parts[0] === "scrypt") {
    const [, salt, expectedHex] = parts;
    const derivedHex = crypto
      .scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
      .toString("hex");
    return timingSafeHexEqual(derivedHex, expectedHex);
  }
  return false;
}

function signPayloadToken<T extends object>(payload: T, purpose: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", deriveKey(purpose))
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifyPayloadToken<T>(token: string | undefined, purpose: string): T | null {
  if (!token || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", deriveKey(purpose))
    .update(body)
    .digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

function sealInviteEnvelope(envelope: InviteEnvelope): string {
  const key = deriveKey("invite-envelope-aes256gcm");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(envelope), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `inv1.${iv.toString("base64url")}.${ciphertext.toString("base64url")}.${tag.toString("base64url")}`;
}

function openInviteEnvelope(rawToken: string): InviteEnvelope | null {
  if (!rawToken || !rawToken.startsWith("inv1.")) return null;
  const parts = rawToken.split(".");
  if (parts.length !== 4) return null;
  const [, ivB64, cipherB64, tagB64] = parts;
  try {
    const key = deriveKey("invite-envelope-aes256gcm");
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivB64, "base64url")
    );
    decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(cipherB64, "base64url")),
      decipher.final(),
    ]);
    return JSON.parse(plaintext.toString("utf8")) as InviteEnvelope;
  } catch {
    return null;
  }
}

const SEEDED_ATHLETES: Array<{
  athleteId: string;
  name: string;
  email: string;
  squad: string;
}> = [
  { athleteId: "usr-athlete-1", name: "Pablo Pazos", email: "p.pablopazos@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-2", name: "Miguel Gandara", email: "miguelcelanova@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-3", name: "Iago", email: "rodrigueziago6@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-4", name: "Vilachá", email: "mvilacha98@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-5", name: "Miguel López", email: "miguellopez0065@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-6", name: "Daniel Dos Santos (Bufalo)", email: "danimandin416@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-7", name: "Jorge Aires Blanco (Keyta)", email: "jorgeairesblanco5@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-8", name: "Cristian Salgado", email: "cristiansalgadoverin@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-9", name: "Victor", email: "vitifernandez2008@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-10", name: "Pablo Salgado", email: "pablosalgadoalvar@gmail.com", squad: "RcTraining" },
  { athleteId: "ath-11", name: "Aitor Toro", email: "aitorblancoo55@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-12", name: "Sergio", email: "sergio630748582@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-13", name: "Alejandro", email: "alejandrodapiasanchez@gmail.com", squad: "RcTraining" },
  { athleteId: "ath-14", name: "Adri", email: "paradaferreiraadrian@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-15", name: "Alvarito", email: "alvaroparadaferreira@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-16", name: "Diego Alvarez", email: "dalvarezbarja@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-17", name: "Junior", email: "juniorhuaca97@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-18", name: "Mociño", email: "adrianmocinodecelis@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-19", name: "Enio", email: "eniomagrojunior@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-20", name: "Mellado", email: "alvaromelladogarcia@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-21", name: "Ivan Bousés", email: "fernandezfernandezi30@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-22", name: "Pepi", email: "gargildav@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-23", name: "Borja", email: "boorjaprzzzzz@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-24", name: "Adri Martinez", email: "adrianmartinez130206@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-25", name: "Paulo Rodrigues", email: "pvfaioes2006@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-26", name: "Joao Victor", email: "jvbsjoaovictorbatista12345@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-27", name: "Elias", email: "barrioselias001@gmail.com", squad: "RcTraining" },
  { athleteId: "ath-28", name: "Rogerio Pinto", email: "rogeriopinto823@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-29", name: "Lucas Ventura López", email: "lopesjogador30@gmail.com", squad: "Verin FC" },
  { athleteId: "ath-30", name: "Raúl Toro", email: "rsalgadotoro@gmail.com", squad: "Verin FC" },
];

const INITIAL_DEMO_PW = process.env.SEED_DEFAULT_PASSWORD || "password123";

function createInitialVaultStore(): AuthVaultStore {
  const nowIso = new Date().toISOString();
  // One shared scrypt computation for initial demo accounts in pre-DB preview mode;
  // unique random per-user salts are always used whenever passwords change or invites activate.
  const seedHash = hashPasswordScrypt(INITIAL_DEMO_PW);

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
      accessStatus: "active",
      locale: "es",
      onboardingCompletedAt: "2026-06-16T11:52:48.000Z",
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordUpdatedAt: nowIso,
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
      accessStatus: "active",
      locale: "es",
      onboardingCompletedAt: "2026-06-16T11:42:58.000Z",
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordUpdatedAt: nowIso,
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
      accessStatus: "active",
      locale: "es",
      onboardingCompletedAt: "2026-06-16T11:42:58.000Z",
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordUpdatedAt: nowIso,
      createdAt: "2026-06-16T11:42:58.000Z",
    },
    ...SEEDED_ATHLETES.map(
      (ath): VaultUserRecord => ({
        id: ath.athleteId === "usr-athlete-1" ? "usr-athlete-1" : `usr-${ath.athleteId}`,
        name: ath.name,
        email: ath.email.toLowerCase(),
        role: "athlete",
        athleteId: ath.athleteId,
        squad: ath.squad,
        organizationId: "org-1",
        organizationName: "RcTraining • Verin FC",
        passwordHash: seedHash,
        passwordVersion: 1,
        accessStatus: "active",
        locale: "es",
        onboardingCompletedAt: nowIso,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: nowIso,
        createdAt: nowIso,
      })
    ),
  ];

  return {
    version: 1,
    users,
    invites: [],
    revokedSessionIds: [],
    usedInviteHashes: [],
    revokedInviteHashes: [],
    inviteAttemptsByHash: {},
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

// Keep memory cache synced with temp disk persistence + strict serial transaction mutex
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

export function computeInviteStatus(inv: VaultInviteRecord, nowMs = Date.now()): InviteStatus {
  if (inv.revokedAt) return "revoked";
  if (inv.usedAt) return "accepted";
  if (nowMs > Date.parse(inv.expiresAt)) return "expired";
  return "pending";
}

export function isCoachEmilio(session: SessionPayload | null): session is SessionPayload {
  return Boolean(
    session &&
      session.role === "coach" &&
      session.userId === COACH_EMILIO_ID &&
      session.email.toLowerCase() === COACH_EMILIO_EMAIL
  );
}

export function createSignedSessionToken(user: VaultUserRecord): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sid: `sid-${crypto.randomBytes(16).toString("hex")}`,
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    athleteId: user.athleteId,
    organizationId: user.organizationId,
    organizationName: user.organizationName,
    passwordVersion: user.passwordVersion,
    locale: user.locale,
    onboardingCompletedAt: user.onboardingCompletedAt,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  };
  return signPayloadToken(payload, "session-cookie-hmac-v1");
}

export function verifySignedSessionCookie(cookieVal: string | undefined): SessionPayload | null {
  const payload = verifyPayloadToken<SessionPayload>(cookieVal, "session-cookie-hmac-v1");
  if (!payload) return null;
  if (Math.floor(Date.now() / 1000) > payload.exp) return null;

  const vault = loadVaultSync();
  if (vault.revokedSessionIds.includes(payload.sid)) return null;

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

export function createInviteClaimToken(claim: Omit<InviteClaimPayload, "exp">): string {
  const payload: InviteClaimPayload = {
    ...claim,
    exp: Math.floor(Date.now() / 1000) + INVITE_CLAIM_TTL_SEC,
  };
  return signPayloadToken(payload, "invite-claim-cookie-hmac-v1");
}

export function verifyInviteClaimCookie(cookieVal: string | undefined): InviteClaimPayload | null {
  const payload = verifyPayloadToken<InviteClaimPayload>(cookieVal, "invite-claim-cookie-hmac-v1");
  if (!payload) return null;
  if (Math.floor(Date.now() / 1000) > payload.exp) return null;
  if (Date.now() > Date.parse(payload.expiresAt)) return null;
  return payload;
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

export interface AuthenticateResult {
  ok: boolean;
  status: number;
  code: string;
  message: string;
  user?: VaultUserRecord;
  sessionToken?: string;
}

export async function authenticateWithCredentials(
  emailRaw: string,
  password: string,
  ipAddress: string
): Promise<AuthenticateResult> {
  const email = emailRaw.trim().toLowerCase();
  const rl = checkRateLimit(`login-email:${email}`, { maxRequests: 8, windowMs: 15 * 60 * 1000 });
  if (!rl.success) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message: `Too many login attempts. Retry in ${rl.reset}s.`,
    };
  }

  return withVaultTransaction((vault) => {
    const user = vault.users.find((u) => u.email.toLowerCase() === email);
    if (!user) {
      appendAudit(vault, null, email, "LOGIN_REJECTED_UNINVITED", email, ipAddress, "warning");
      return {
        ok: false,
        status: 401,
        code: "INVALID_CREDENTIALS",
        message: "Account not active or invalid credentials. Ask Coach Emilio Pazos for an invite.",
      };
    }

    if (user.accessStatus === "revoked" || user.accessStatus === "suspended") {
      appendAudit(vault, user.id, user.email, "LOGIN_BLOCKED_REVOKED", user.accessStatus, ipAddress, "warning");
      return {
        ok: false,
        status: 403,
        code: "ACCESS_REVOKED",
        message: "Your access has been paused or revoked by Coach Emilio Pazos.",
      };
    }

    if (user.accessStatus === "invited" || !user.passwordHash) {
      appendAudit(vault, user.id, user.email, "LOGIN_PENDING_INVITE", user.email, ipAddress, "warning");
      return {
        ok: false,
        status: 403,
        code: "INVITE_ACTIVATION_REQUIRED",
        message: "Please activate your invitation with your 6-digit code before signing in.",
      };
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

export interface IssuedInviteResponse {
  inviteId: string;
  athleteId: string;
  athleteName: string;
  email: string;
  squad: string;
  otp: string; // Returned ONLY once at creation; NEVER persisted plaintext
  formattedOtp: string;
  rawToken: string;
  invitePath: string;
  expiresAt: string;
  status: InviteStatus;
  whatsappMessageEn: string;
  whatsappMessageEs: string;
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

    // Find or provision invited athlete user (no password usable yet!)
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
        passwordHash: null, // Strictly unusable until invite OTP & email verified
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
      // Re-inviting pauses old sessions and puts athlete into invite-verification state
      targetUser.passwordVersion += 1;
      targetUser.accessStatus = "invited";
      targetUser.passwordHash = null;
      targetUser.onboardingCompletedAt = null;
    }

    // Revoke any previous pending invites for same email/athlete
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

    const nonceHex = crypto.randomBytes(32).toString("hex"); // 256-bit cryptographically random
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
    const cleanOrigin = params.originUrl.replace(/\/$/, "");
    const fullUrl = `${cleanOrigin}${invitePath}`;
    const formattedOtp = `${otp.slice(0, 3)} ${otp.slice(3)}`;

    const whatsappMessageEs = [
      `Hola ${params.athleteName.trim().split(" ")[0]} 👋`,
      `Soy Emilio Pazos. Aquí tienes tu acceso privado a BONOBO / CoachPRO:`,
      ``,
      `🔗 Enlace: ${fullUrl}`,
      `🔑 Código (6 dígitos): ${formattedOtp}`,
      `📧 Tu correo: ${email}`,
      ``,
      `Caduca en 72 horas y es de un solo uso. Al entrar crea tu contraseña y completa tu perfil.`,
    ].join("\n");

    const whatsappMessageEn = [
      `Hi ${params.athleteName.trim().split(" ")[0]} 👋`,
      `Coach Emilio Pazos invited you to BONOBO / CoachPRO:`,
      ``,
      `🔗 Private link: ${fullUrl}`,
      `🔑 Invitation code: ${formattedOtp}`,
      `📧 Your email: ${email}`,
      ``,
      `Expires in 72 hours (single-use). Enter your email + code to activate your account.`,
    ].join("\n");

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
  const email = params.email.trim().toLowerCase();
  const otp = params.otp.replace(/\s|-/g, "");

  // IP-level throttling
  const ipRl = checkRateLimit(`invite-verify-ip:${params.ipAddress}`, {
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

  return withVaultTransaction((vault) => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    let invite: VaultInviteRecord | undefined;
    let candidateHash = "";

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

      candidateHash = sha256Hex(params.token.trim());
      // Per-invite rate limit
      const invRl = checkRateLimit(`invite-token:${candidateHash}`, {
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

      invite = vault.invites.find((i) => i.tokenHash === candidateHash);
      if (!invite) {
        // Hydrate sealed envelope safely across stateless lambdas while still honoring used/revoked/attempt ledgers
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
        const invRl = checkRateLimit(`invite-token:${candidateHash}`, {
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
  ipAddress: string;
}): Promise<{
  ok: boolean;
  status: number;
  code: string;
  message: string;
  user?: VaultUserRecord;
  sessionToken?: string;
}> {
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
      user.onboardingCompletedAt = null;
    }

    const sessionToken = createSignedSessionToken(user);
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
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; user?: VaultUserRecord; sessionToken?: string }> {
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
      user.passwordVersion += 1; // Immediately invalidates all active session cookies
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

export function getClientIpFromHeaders(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return headers.get("x-real-ip") || "127.0.0.1";
}

export async function getRecentVaultAuditLogs(limit = 50): Promise<VaultAuditEntry[]> {
  const vault = loadVaultSync();
  return vault.auditLogs.slice(0, Math.max(1, limit));
}
