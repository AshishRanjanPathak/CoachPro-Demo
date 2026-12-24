import crypto from "node:crypto";
import type { UserRole } from "@/types";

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
  gdprConsentAt?: string | null;
  gdprPolicyVersion?: string | null;
  createdAt: string;
}

export interface VaultGdprConsentEntry {
  id: string;
  userId: string;
  consentType: "art9_health_data" | "terms_privacy" | "ai_processing";
  policyVersion: string;
  granted: boolean;
  ipHash: string;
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

export interface InviteEnvelope {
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

export interface AuthenticateResult {
  ok: boolean;
  status: number;
  code: string;
  message: string;
  user?: VaultUserRecord;
  sessionToken?: string;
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

export const USE_HOST_PREFIX = process.env.VERCEL === "1";

export const SESSION_COOKIE_NAME = USE_HOST_PREFIX
  ? "__Host-bonobo_session"
  : "bonobo_session";
export const INVITE_CLAIM_COOKIE_NAME = USE_HOST_PREFIX
  ? "__Host-bonobo_invite_claim"
  : "bonobo_invite_claim";
export const GDPR_POLICY_VERSION = "2026-12-eu-v1";

export const COACH_EMILIO_ID = "usr-coach-1";
export const COACH_EMILIO_EMAIL = "pazosseoaneemilio@gmail.com";
export const DEFAULT_DEMO_COACH_EMAIL = "coach.demo@coachpro.local";
export const DEFAULT_DEMO_ATHLETE_EMAIL = "athlete.demo@coachpro.local";

export function getDemoCoachEmail(): string {
  return (process.env.DEMO_COACH_EMAIL || DEFAULT_DEMO_COACH_EMAIL).trim().toLowerCase();
}

export function getDemoAthleteEmail(): string {
  return (process.env.DEMO_ATHLETE_EMAIL || DEFAULT_DEMO_ATHLETE_EMAIL).trim().toLowerCase();
}

/**
 * Demo coach authority is enabled automatically only outside production/Vercel.
 * In production, it stays strictly disabled unless ENABLE_DEMO_ACCOUNTS="true" is explicitly set.
 */
export function isDemoAccountsEnabled(): boolean {
  const isProd = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
  return isProd
    ? process.env.ENABLE_DEMO_ACCOUNTS === "true"
    : process.env.ENABLE_DEMO_ACCOUNTS !== "false";
}

export function isAuthorizedCoachIdentity(role: UserRole, email: string): boolean {
  if (role !== "coach") return false;
  const clean = email.trim().toLowerCase();
  if (clean === COACH_EMILIO_EMAIL) return true;
  return isDemoAccountsEnabled() && clean === getDemoCoachEmail();
}
export const MAX_LOGIN_FAILURES = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60 * 1000;
export const SESSION_TTL_SEC = 14 * 24 * 60 * 60;
export const INVITE_TTL_MS = 72 * 60 * 60 * 1000;
export const INVITE_CLAIM_TTL_SEC = 15 * 60;
export const MAX_OTP_ATTEMPTS = 3;

const globalForAuthSecret = globalThis as typeof globalThis & {
  __coachproEphemeralVaultKey?: string;
};

function getMasterSecretMaterial(): string {
  const configured =
    process.env.AUTH_SESSION_SECRET ||
    process.env.API_SECRET_KEY ||
    process.env.NEXTAUTH_SECRET;
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === "production" || process.env.VERCEL === "1") {
    throw new Error(
      "AUTH_SESSION_SECRET is missing or shorter than 16 chars in production environment."
    );
  }
  if (!globalForAuthSecret.__coachproEphemeralVaultKey) {
    globalForAuthSecret.__coachproEphemeralVaultKey = crypto.randomBytes(32).toString("hex");
  }
  return globalForAuthSecret.__coachproEphemeralVaultKey;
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

export function timingSafeHexEqual(aHex: string, bHex: string): boolean {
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
  const derived = crypto
    .scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
    .toString("hex");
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

export function signPayloadToken<T extends object>(payload: T, purpose: string): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", deriveKey(purpose))
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function verifyPayloadToken<T>(token: string | undefined, purpose: string): T | null {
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

export function sealInviteEnvelope(envelope: InviteEnvelope): string {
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

export function openInviteEnvelope(rawToken: string): InviteEnvelope | null {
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

export function computeInviteStatus(
  inv: Pick<VaultInviteRecord, "revokedAt" | "usedAt" | "expiresAt">,
  nowMs = Date.now()
): InviteStatus {
  if (inv.revokedAt) return "revoked";
  if (inv.usedAt) return "accepted";
  if (nowMs > Date.parse(inv.expiresAt)) return "expired";
  return "pending";
}

export function hasCoachEmilioAuthority(session: SessionPayload | null): boolean {
  return Boolean(session && isAuthorizedCoachIdentity(session.role, session.email));
}

export function isCoachEmilio(session: SessionPayload | null): session is SessionPayload {
  return hasCoachEmilioAuthority(session);
}

export function issueSignedSession(user: VaultUserRecord): {
  sessionToken: string;
  payload: SessionPayload;
} {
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
  return {
    sessionToken: signPayloadToken(payload, "session-cookie-hmac-v1"),
    payload,
  };
}

export function createSignedSessionToken(user: VaultUserRecord): string {
  return issueSignedSession(user).sessionToken;
}

export function verifySessionSignatureOnly(cookieVal: string | undefined): SessionPayload | null {
  const payload = verifyPayloadToken<SessionPayload>(cookieVal, "session-cookie-hmac-v1");
  if (!payload) return null;
  if (Math.floor(Date.now() / 1000) > payload.exp) return null;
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

export function buildWhatsappInviteMessages(params: {
  athleteName: string;
  email: string;
  otp: string;
  invitePath: string;
  originUrl: string;
}): { formattedOtp: string; whatsappMessageEn: string; whatsappMessageEs: string } {
  const cleanOrigin = params.originUrl.replace(/\/$/, "");
  const fullUrl = `${cleanOrigin}${params.invitePath}`;
  const formattedOtp = `${params.otp.slice(0, 3)} ${params.otp.slice(3)}`;
  const firstName = params.athleteName.trim().split(" ")[0] || "Atleta";

  const whatsappMessageEs = [
    `Hola ${firstName} 👋`,
    `Soy Emilio Pazos. Aquí tienes tu acceso privado a BONOBO / CoachPRO:`,
    ``,
    `🔗 Enlace: ${fullUrl}`,
    `🔑 Código (6 dígitos): ${formattedOtp}`,
    `📧 Tu correo: ${params.email}`,
    ``,
    `Caduca en 72 horas y es de un solo uso. Al entrar crea tu contraseña y completa tu perfil.`,
  ].join("\n");

  const whatsappMessageEn = [
    `Hi ${firstName} 👋`,
    `Coach Emilio Pazos invited you to BONOBO / CoachPRO:`,
    ``,
    `🔗 Private link: ${fullUrl}`,
    `🔑 Invitation code: ${formattedOtp}`,
    `📧 Your email: ${params.email}`,
    ``,
    `Expires in 72 hours (single-use). Enter your email + code to activate your account.`,
  ].join("\n");

  return { formattedOtp, whatsappMessageEn, whatsappMessageEs };
}

export function getClientIpFromHeaders(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return headers.get("x-real-ip") || "127.0.0.1";
}
