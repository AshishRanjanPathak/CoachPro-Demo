import crypto from "node:crypto";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { ensureExtendedBackendSchema } from "./ensureSchema";
import {
  athleteInvites,
  auditLogs,
  futbolistas,
  gdprConsents,
  organizations,
  userSessions,
  users,
} from "@/db/schema";
import { checkDistributedRateLimit } from "@/lib/rateLimit";
import {
  buildWhatsappInviteMessages,
  COACH_EMILIO_EMAIL,
  computeInviteStatus,
  computeOtpHmac,
  createInviteClaimToken,
  GDPR_POLICY_VERSION,
  hashPasswordScrypt,
  INVITE_TTL_MS,
  isCoachEmilio,
  issueSignedSession,
  LOGIN_LOCKOUT_MS,
  MAX_LOGIN_FAILURES,
  MAX_OTP_ATTEMPTS,
  openInviteEnvelope,
  sealInviteEnvelope,
  sha256Hex,
  timingSafeHexEqual,
  verifyInviteClaimCookie,
  verifyPasswordHash,
  verifySessionSignatureOnly,
  type AccessStatus,
  type AuthenticateResult,
  type InviteStatus,
  type IssuedInviteResponse,
  type SessionPayload,
  type VaultAuditEntry,
  type VaultUserRecord,
} from "@/lib/server/authCrypto";
import type { UserRole } from "@/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapDbRoleToAppRole(rol: "admin" | "coach" | "atleta" | "platform_admin"): UserRole {
  if (rol === "atleta") return "athlete";
  if (rol === "admin") return "org_admin";
  return rol;
}

async function ensureClubOrganization() {
  await ensureExtendedBackendSchema();
  const db = getDb();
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
    throw new Error("Club organization record could not be resolved in Postgres.");
  }
  return org;
}

async function logAudit(params: {
  actorUserId: string | null;
  actorEmail: string;
  action: string;
  target: string;
  ipAddress: string;
  status: "success" | "warning" | "error";
}) {
  try {
    const db = getDb();
    const safeActorId =
      params.actorUserId && UUID_RE.test(params.actorUserId) ? params.actorUserId : null;
    await db.insert(auditLogs).values({
      actorUserId: safeActorId,
      actorEmail: params.actorEmail,
      accion: params.action,
      objetivo: params.target.slice(0, 160),
      ipHash: sha256Hex(params.ipAddress),
      status: params.status,
    });
  } catch {
    // Audit logging should not mask primary security response
  }
}

async function persistUserSession(params: {
  payload: SessionPayload;
  sessionToken: string;
  ipAddress: string;
}) {
  await ensureExtendedBackendSchema();
  const db = getDb();
  await db.insert(userSessions).values({
    sid: params.payload.sid,
    userId: params.payload.userId,
    tokenHash: sha256Hex(params.sessionToken),
    ipHash: sha256Hex(params.ipAddress),
    expiresAt: new Date(params.payload.exp * 1000),
  });
}

function toVaultUserRecord(
  userRow: typeof users.$inferSelect,
  orgName: string,
  squad?: string
): VaultUserRecord {
  return {
    id: userRow.id,
    name: userRow.nombre,
    email: userRow.email,
    role: mapDbRoleToAppRole(userRow.rol),
    athleteId: userRow.futbolistaId || undefined,
    squad,
    organizationId: userRow.organizationId || "verin-rc",
    organizationName: orgName,
    passwordHash: userRow.passwordHash,
    passwordVersion: userRow.passwordVersion,
    accessStatus: userRow.accessStatus as AccessStatus,
    locale: userRow.locale,
    onboardingCompletedAt: userRow.onboardingCompletedAt
      ? userRow.onboardingCompletedAt.toISOString()
      : null,
    failedLoginAttempts: userRow.failedLoginAttempts,
    lockedUntil: userRow.lockedUntil ? userRow.lockedUntil.toISOString() : null,
    passwordUpdatedAt: userRow.passwordUpdatedAt
      ? userRow.passwordUpdatedAt.toISOString()
      : null,
    gdprConsentAt: userRow.gdprConsentAt
      ? userRow.gdprConsentAt.toISOString()
      : null,
    gdprPolicyVersion: userRow.gdprPolicyVersion ?? null,
    createdAt: userRow.createdAt.toISOString(),
  };
}

export async function pgVerifySignedSessionAsync(
  cookieVal: string | undefined
): Promise<SessionPayload | null> {
  const payload = verifySessionSignatureOnly(cookieVal);
  if (!payload) return null;

  if (!UUID_RE.test(payload.userId)) {
    return null;
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  const [sessionRow] = await db
    .select()
    .from(userSessions)
    .where(eq(userSessions.sid, payload.sid))
    .limit(1);

  if (!sessionRow || sessionRow.revokedAt !== null || sessionRow.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, payload.userId))
    .limit(1);

  if (
    !userRow ||
    userRow.accessStatus !== "active" ||
    userRow.passwordVersion > payload.passwordVersion
  ) {
    return null;
  }

  return {
    ...payload,
    name: userRow.nombre,
    email: userRow.email,
    athleteId: userRow.futbolistaId || payload.athleteId,
    locale: userRow.locale,
    onboardingCompletedAt: userRow.onboardingCompletedAt
      ? userRow.onboardingCompletedAt.toISOString()
      : null,
  };
}

export async function pgAuthenticateWithCredentials(
  emailRaw: string,
  password: string,
  ipAddress: string
): Promise<AuthenticateResult> {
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

  await ensureExtendedBackendSchema();
  const db = getDb();
  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!userRow) {
    await logAudit({
      actorUserId: null,
      actorEmail: email,
      action: "LOGIN_REJECTED_UNINVITED",
      target: email,
      ipAddress,
      status: "warning",
    });
    return {
      ok: false,
      status: 401,
      code: "INVALID_CREDENTIALS",
      message: "Account not active or invalid credentials. Ask Coach Emilio Pazos for an invite.",
    };
  }

  if (userRow.accessStatus === "revoked" || userRow.accessStatus === "suspended") {
    await logAudit({
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      action: "LOGIN_BLOCKED_REVOKED",
      target: userRow.accessStatus,
      ipAddress,
      status: "warning",
    });
    return {
      ok: false,
      status: 403,
      code: "ACCESS_REVOKED",
      message: "Your access has been paused or revoked by Coach Emilio Pazos.",
    };
  }

  if (userRow.accessStatus === "invited" || !userRow.passwordHash) {
    await logAudit({
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      action: "LOGIN_PENDING_INVITE",
      target: userRow.email,
      ipAddress,
      status: "warning",
    });
    return {
      ok: false,
      status: 403,
      code: "INVITE_ACTIVATION_REQUIRED",
      message: "Please activate your invitation with your 6-digit code before signing in.",
    };
  }

  if (userRow.lockedUntil && Date.now() < userRow.lockedUntil.getTime()) {
    const remainingSec = Math.ceil((userRow.lockedUntil.getTime() - Date.now()) / 1000);
    return {
      ok: false,
      status: 423,
      code: "ACCOUNT_LOCKED",
      message: `Account temporarily locked due to repeated failures. Retry in ${remainingSec}s.`,
    };
  }

  if (!verifyPasswordHash(password, userRow.passwordHash)) {
    const nextFailures = userRow.failedLoginAttempts + 1;
    const shouldLock = nextFailures >= MAX_LOGIN_FAILURES;
    await db
      .update(users)
      .set({
        failedLoginAttempts: nextFailures,
        lockedUntil: shouldLock ? new Date(Date.now() + LOGIN_LOCKOUT_MS) : null,
      })
      .where(eq(users.id, userRow.id));

    await logAudit({
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      action: shouldLock ? "ACCOUNT_LOCKED_BRUTE_FORCE" : "LOGIN_FAILED_PASSWORD",
      target: userRow.email,
      ipAddress,
      status: shouldLock ? "error" : "warning",
    });

    return {
      ok: false,
      status: 401,
      code: "INVALID_CREDENTIALS",
      message: "Invalid email or password.",
    };
  }

  await db
    .update(users)
    .set({ failedLoginAttempts: 0, lockedUntil: null })
    .where(eq(users.id, userRow.id));

  let squad: string | undefined;
  if (userRow.futbolistaId) {
    const [ath] = await db
      .select({ squad: futbolistas.squad })
      .from(futbolistas)
      .where(eq(futbolistas.id, userRow.futbolistaId))
      .limit(1);
    squad = ath?.squad;
  }

  const org = await ensureClubOrganization();
  const vaultUser = toVaultUserRecord(userRow, org.name, squad);
  const { sessionToken, payload } = issueSignedSession(vaultUser);

  await persistUserSession({ payload, sessionToken, ipAddress });
  await logAudit({
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    action: "LOGIN_SUCCESS",
    target: vaultUser.role,
    ipAddress,
    status: "success",
  });

  return {
    ok: true,
    status: 200,
    code: "OK",
    message: "Authenticated",
    user: vaultUser,
    sessionToken,
  };
}

export async function pgRevokeSessionById(
  sid: string,
  email: string,
  ipAddress: string
): Promise<void> {
  await ensureExtendedBackendSchema();
  const db = getDb();
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(eq(userSessions.sid, sid));

  await logAudit({
    actorUserId: null,
    actorEmail: email,
    action: "LOGOUT_SESSION_REVOKED",
    target: sid,
    ipAddress,
    status: "success",
  });
}

export async function pgChangeUserPassword(params: {
  userId: string;
  currentPassword: string;
  newPassword: string;
  signOutOtherSessions: boolean;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; code: string; message: string; sessionToken?: string }> {
  if (!UUID_RE.test(params.userId)) {
    return { ok: false, status: 404, code: "USER_NOT_FOUND", message: "Account not found" };
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1);

  if (!userRow || !userRow.passwordHash) {
    return { ok: false, status: 404, code: "USER_NOT_FOUND", message: "Account not found" };
  }

  if (userRow.lockedUntil && Date.now() < userRow.lockedUntil.getTime()) {
    return { ok: false, status: 423, code: "ACCOUNT_LOCKED", message: "Account temporarily locked" };
  }

  if (!verifyPasswordHash(params.currentPassword, userRow.passwordHash)) {
    const nextFailures = userRow.failedLoginAttempts + 1;
    await db
      .update(users)
      .set({
        failedLoginAttempts: nextFailures,
        lockedUntil: nextFailures >= MAX_LOGIN_FAILURES ? new Date(Date.now() + LOGIN_LOCKOUT_MS) : null,
      })
      .where(eq(users.id, userRow.id));

    await logAudit({
      actorUserId: userRow.id,
      actorEmail: userRow.email,
      action: "PASSWORD_CHANGE_FAILED",
      target: userRow.email,
      ipAddress: params.ipAddress,
      status: "warning",
    });

    return { ok: false, status: 401, code: "WRONG_CURRENT_PASSWORD", message: "Current password is incorrect" };
  }

  const nextVersion = params.signOutOtherSessions
    ? userRow.passwordVersion + 1
    : userRow.passwordVersion;
  const now = new Date();
  const [updated] = await db
    .update(users)
    .set({
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordHash: hashPasswordScrypt(params.newPassword),
      passwordUpdatedAt: now,
      passwordVersion: nextVersion,
    })
    .where(eq(users.id, userRow.id))
    .returning();

  if (params.signOutOtherSessions) {
    await db
      .update(userSessions)
      .set({ revokedAt: now })
      .where(and(eq(userSessions.userId, userRow.id), isNull(userSessions.revokedAt)));
  }

  const org = await ensureClubOrganization();
  const vaultUser = toVaultUserRecord(updated, org.name);
  const { sessionToken, payload } = issueSignedSession(vaultUser);
  await persistUserSession({ payload, sessionToken, ipAddress: params.ipAddress });

  await logAudit({
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    action: "PASSWORD_ROTATED",
    target: userRow.email,
    ipAddress: params.ipAddress,
    status: "success",
  });

  return {
    ok: true,
    status: 200,
    code: "PASSWORD_UPDATED",
    message: "Password updated securely.",
    sessionToken,
  };
}

export async function pgCreateAthleteInvite(params: {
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

  await ensureExtendedBackendSchema();
  const db = getDb();
  const org = await ensureClubOrganization();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = params.athleteName.trim();
  const cleanSquad = params.squad.trim() || "Verin FC";

  // Ensure inviting coach exists in usuarios table
  let [coachRow] = await db
    .select()
    .from(users)
    .where(eq(users.email, COACH_EMILIO_EMAIL))
    .limit(1);

  if (!coachRow) {
    [coachRow] = await db
      .insert(users)
      .values({
        organizationId: org.id,
        nombre: "Emilio Pazos",
        email: COACH_EMILIO_EMAIL,
        rol: "coach",
        accessStatus: "active",
        locale: "es",
      })
      .returning();
  }

  // Reject inviting existing coach/admin accounts
  const [existingUserByEmail] = await db
    .select()
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);

  if (existingUserByEmail && existingUserByEmail.rol !== "atleta") {
    return {
      ok: false,
      status: 400,
      code: "INVALID_TARGET_ROLE",
      message: "Cannot send athlete invite to a coach or admin email.",
    };
  }

  // Locate or create futbolista record
  let [athleteRow] = await db
    .select()
    .from(futbolistas)
    .where(eq(futbolistas.email, cleanEmail))
    .limit(1);

  if (!athleteRow && params.athleteId) {
    if (UUID_RE.test(params.athleteId)) {
      [athleteRow] = await db
        .select()
        .from(futbolistas)
        .where(eq(futbolistas.id, params.athleteId))
        .limit(1);
    } else {
      const legacyMatch = params.athleteId.match(/^(?:ath-|usr-athlete-)(\d+)$/);
      if (legacyMatch) {
        [athleteRow] = await db
          .select()
          .from(futbolistas)
          .where(eq(futbolistas.legacySqlId, Number(legacyMatch[1])))
          .limit(1);
      }
    }
  }

  if (!athleteRow) {
    [athleteRow] = await db
      .insert(futbolistas)
      .values({
        organizationId: org.id,
        nombreCompleto: cleanName,
        email: cleanEmail,
        squad: cleanSquad,
        onboardingCompletado: false,
      })
      .returning();
  } else {
    [athleteRow] = await db
      .update(futbolistas)
      .set({
        nombreCompleto: cleanName,
        email: cleanEmail,
        squad: cleanSquad,
      })
      .where(eq(futbolistas.id, athleteRow.id))
      .returning();
  }

  // Upsert athlete user into invited state (invalidating old credentials)
  const [existingUserForAthlete] = existingUserByEmail
    ? [existingUserByEmail]
    : await db
        .select()
        .from(users)
        .where(eq(users.futbolistaId, athleteRow.id))
        .limit(1);

  if (!existingUserForAthlete) {
    await db.insert(users).values({
      organizationId: org.id,
      futbolistaId: athleteRow.id,
      nombre: cleanName,
      email: cleanEmail,
      passwordHash: null,
      passwordVersion: 1,
      rol: "atleta",
      accessStatus: "invited",
      locale: "es",
      onboardingCompletedAt: null,
    });
  } else {
    await db
      .update(users)
      .set({
        nombre: cleanName,
        email: cleanEmail,
        futbolistaId: athleteRow.id,
        passwordHash: null,
        passwordVersion: existingUserForAthlete.passwordVersion + 1,
        accessStatus: "invited",
        onboardingCompletedAt: null,
      })
      .where(eq(users.id, existingUserForAthlete.id));

    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, existingUserForAthlete.id), isNull(userSessions.revokedAt)));
  }

  // Revoke any active pending invites for same athlete or email
  await db
    .update(athleteInvites)
    .set({ revokedAt: new Date() })
    .where(
      and(
        or(
          eq(athleteInvites.email, cleanEmail),
          eq(athleteInvites.futbolistaId, athleteRow.id)
        ),
        isNull(athleteInvites.usedAt),
        isNull(athleteInvites.revokedAt)
      )
    );

  const nowMs = Date.now();
  const expiresAtDate = new Date(nowMs + INVITE_TTL_MS);
  const expiresAt = expiresAtDate.toISOString();
  const nonceHex = crypto.randomBytes(32).toString("hex");
  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHmac = computeOtpHmac(cleanEmail, nonceHex, otp);
  const inviteId = crypto.randomUUID();

  const rawToken = sealInviteEnvelope({
    id: inviteId,
    athleteId: athleteRow.id,
    athleteName: cleanName,
    email: cleanEmail,
    squad: cleanSquad,
    nonceHex,
    otpHmac,
    expMs: expiresAtDate.getTime(),
    iatMs: nowMs,
  });
  const tokenHash = sha256Hex(rawToken);

  await db.insert(athleteInvites).values({
    id: inviteId,
    futbolistaId: athleteRow.id,
    invitedByUserId: coachRow.id,
    email: cleanEmail,
    tokenHash,
    nonceHex,
    otpHmac,
    channel: params.channel,
    expiresAt: expiresAtDate,
    attemptsCount: 0,
  });

  await logAudit({
    actorUserId: coachRow.id,
    actorEmail: coachRow.email,
    action: "INVITE_CREATED",
    target: `${cleanName} (${cleanEmail})`,
    ipAddress: params.ipAddress,
    status: "success",
  });

  const invitePath = `/invite?token=${encodeURIComponent(rawToken)}`;
  const { formattedOtp, whatsappMessageEn, whatsappMessageEs } = buildWhatsappInviteMessages({
    athleteName: cleanName,
    email: cleanEmail,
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
      athleteId: athleteRow.id,
      athleteName: cleanName,
      email: cleanEmail,
      squad: cleanSquad,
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
}

export async function pgVerifyInviteCredentials(params: {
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

  await ensureExtendedBackendSchema();
  const db = getDb();
  let inviteRow: typeof athleteInvites.$inferSelect | undefined;
  let athleteName = "Athlete";
  let squad = "Verin FC";

  if (params.token && params.token.trim().length > 0) {
    const cleanToken = params.token.trim();
    const envelope = openInviteEnvelope(cleanToken);
    if (!envelope) {
      await logAudit({
        actorUserId: null,
        actorEmail: email,
        action: "INVITE_INVALID_TOKEN_ENVELOPE",
        target: email,
        ipAddress: params.ipAddress,
        status: "warning",
      });
      return {
        ok: false,
        status: 400,
        code: "INVALID_INVITE_TOKEN",
        message: "Invalid or corrupted invitation link.",
      };
    }

    const tokenHash = sha256Hex(cleanToken);
    const invRl = await checkDistributedRateLimit(`invite-token:${tokenHash}`, {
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

    [inviteRow] = await db
      .select()
      .from(athleteInvites)
      .where(eq(athleteInvites.tokenHash, tokenHash))
      .limit(1);
    athleteName = envelope.athleteName;
    squad = envelope.squad;
  } else {
    [inviteRow] = await db
      .select()
      .from(athleteInvites)
      .where(
        and(
          eq(athleteInvites.email, email),
          isNull(athleteInvites.usedAt),
          isNull(athleteInvites.revokedAt)
        )
      )
      .orderBy(desc(athleteInvites.createdAt))
      .limit(1);

    if (inviteRow) {
      const invRl = await checkDistributedRateLimit(`invite-token:${inviteRow.tokenHash}`, {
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

  if (!inviteRow) {
    await logAudit({
      actorUserId: null,
      actorEmail: email,
      action: "INVITE_NOT_FOUND",
      target: email,
      ipAddress: params.ipAddress,
      status: "warning",
    });
    return {
      ok: false,
      status: 404,
      code: "INVITE_NOT_FOUND",
      message: "No active invitation found for this email. Ask Coach Emilio Pazos for an invite.",
    };
  }

  const [athRow] = await db
    .select()
    .from(futbolistas)
    .where(eq(futbolistas.id, inviteRow.futbolistaId))
    .limit(1);
  if (athRow) {
    athleteName = athRow.nombreCompleto;
    squad = athRow.squad;
  }

  if (inviteRow.usedAt) {
    return {
      ok: false,
      status: 409,
      code: "INVITE_ALREADY_USED",
      message: "This invitation was already activated. Sign in with your password.",
    };
  }

  if (inviteRow.revokedAt) {
    return {
      ok: false,
      status: 403,
      code: "INVITE_REVOKED",
      message: "This invitation has been revoked or locked. Ask Coach Emilio Pazos for a new invite.",
    };
  }

  if (Date.now() > inviteRow.expiresAt.getTime()) {
    return {
      ok: false,
      status: 410,
      code: "INVITE_EXPIRED",
      message: "This invitation expired (72-hour window ended). Ask Coach Emilio Pazos to regenerate it.",
    };
  }

  if (inviteRow.attemptsCount >= MAX_OTP_ATTEMPTS) {
    await db
      .update(athleteInvites)
      .set({ revokedAt: new Date() })
      .where(and(eq(athleteInvites.id, inviteRow.id), isNull(athleteInvites.revokedAt)));
    return {
      ok: false,
      status: 403,
      code: "INVITE_LOCKED_MAX_ATTEMPTS",
      message: "Maximum 3 attempts reached. Invitation invalidated for security.",
    };
  }

  const emailMatches = inviteRow.email.toLowerCase() === email;
  const expectedHmac = computeOtpHmac(inviteRow.email, inviteRow.nonceHex, otp);
  const otpMatches = emailMatches && timingSafeHexEqual(expectedHmac, inviteRow.otpHmac);

  if (!otpMatches) {
    const [updatedInv] = await db
      .update(athleteInvites)
      .set({ attemptsCount: sql`${athleteInvites.attemptsCount} + 1` })
      .where(
        and(
          eq(athleteInvites.id, inviteRow.id),
          isNull(athleteInvites.usedAt),
          isNull(athleteInvites.revokedAt),
          lt(athleteInvites.attemptsCount, MAX_OTP_ATTEMPTS)
        )
      )
      .returning({ attemptsCount: athleteInvites.attemptsCount });

    const newCount = updatedInv?.attemptsCount ?? MAX_OTP_ATTEMPTS;
    if (newCount >= MAX_OTP_ATTEMPTS) {
      await db
        .update(athleteInvites)
        .set({ revokedAt: new Date() })
        .where(eq(athleteInvites.id, inviteRow.id));

      await logAudit({
        actorUserId: null,
        actorEmail: email,
        action: "INVITE_AUTO_REVOKED_3_ATTEMPTS",
        target: inviteRow.id,
        ipAddress: params.ipAddress,
        status: "error",
      });

      return {
        ok: false,
        status: 403,
        code: "INVITE_LOCKED_MAX_ATTEMPTS",
        remainingAttempts: 0,
        message: "Invalid code (3/3 attempts used). Invitation invalidated for security.",
      };
    }

    const remainingAttempts = MAX_OTP_ATTEMPTS - newCount;
    await logAudit({
      actorUserId: null,
      actorEmail: email,
      action: "INVITE_OTP_MISMATCH",
      target: `${inviteRow.id} (left:${remainingAttempts})`,
      ipAddress: params.ipAddress,
      status: "warning",
    });

    return {
      ok: false,
      status: 401,
      code: "INVALID_INVITE_CODE",
      remainingAttempts,
      message: `Email or 6-digit code incorrect. ${remainingAttempts} attempt(s) remaining.`,
    };
  }

  const claimToken = createInviteClaimToken({
    inviteId: inviteRow.id,
    tokenHash: inviteRow.tokenHash,
    nonceHex: inviteRow.nonceHex,
    otpHmac: inviteRow.otpHmac,
    email: inviteRow.email,
    athleteId: inviteRow.futbolistaId,
    athleteName,
    squad,
    expiresAt: inviteRow.expiresAt.toISOString(),
  });

  await logAudit({
    actorUserId: null,
    actorEmail: inviteRow.email,
    action: "INVITE_OTP_VERIFIED",
    target: inviteRow.id,
    ipAddress: params.ipAddress,
    status: "success",
  });

  return {
    ok: true,
    status: 200,
    code: "INVITE_VERIFIED",
    message: "Invitation verified. Proceed to set your password.",
    claimToken,
    preview: {
      athleteId: inviteRow.futbolistaId,
      athleteName,
      email: inviteRow.email,
      squad,
    },
  };
}

export async function pgActivateInviteWithPassword(params: {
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
  const claim = verifyInviteClaimCookie(params.claimCookie);
  if (!claim) {
    return {
      ok: false,
      status: 401,
      code: "MISSING_OR_EXPIRED_INVITE_CLAIM",
      message: "Invitation verification expired. Re-verify your email and 6-digit code.",
    };
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  const now = new Date();

  // Atomic conditional single-use redemption across Postgres connections
  const [claimedInvite] = await db
    .update(athleteInvites)
    .set({ usedAt: now })
    .where(
      and(
        eq(athleteInvites.tokenHash, claim.tokenHash),
        isNull(athleteInvites.usedAt),
        isNull(athleteInvites.revokedAt),
        lt(athleteInvites.attemptsCount, MAX_OTP_ATTEMPTS),
        gt(athleteInvites.expiresAt, now)
      )
    )
    .returning();

  if (!claimedInvite) {
    const [existingInv] = await db
      .select()
      .from(athleteInvites)
      .where(eq(athleteInvites.tokenHash, claim.tokenHash))
      .limit(1);

    if (existingInv?.usedAt) {
      return {
        ok: false,
        status: 409,
        code: "INVITE_ALREADY_USED",
        message: "Invitation already redeemed.",
      };
    }
    if (existingInv?.revokedAt) {
      return {
        ok: false,
        status: 403,
        code: "INVITE_REVOKED",
        message: "Invitation has been revoked.",
      };
    }
    return {
      ok: false,
      status: 410,
      code: "INVITE_EXPIRED",
      message: "Invitation has expired or is no longer valid.",
    };
  }

  const org = await ensureClubOrganization();
  const passwordHash = hashPasswordScrypt(params.password);
  const cleanEmail = claim.email.toLowerCase();

  let [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.email, cleanEmail))
    .limit(1);

  if (!userRow) {
    [userRow] = await db
      .insert(users)
      .values({
        organizationId: org.id,
        futbolistaId: claimedInvite.futbolistaId,
        nombre: claim.athleteName,
        email: cleanEmail,
        passwordHash,
        passwordVersion: 1,
        rol: "atleta",
        accessStatus: "active",
        locale: params.locale,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: now,
        onboardingCompletedAt: null,
        gdprConsentAt: now,
        gdprPolicyVersion: GDPR_POLICY_VERSION,
      })
      .returning();
  } else {
    [userRow] = await db
      .update(users)
      .set({
        nombre: claim.athleteName,
        futbolistaId: claimedInvite.futbolistaId,
        passwordHash,
        passwordVersion: userRow.passwordVersion + 1,
        accessStatus: "active",
        locale: params.locale,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordUpdatedAt: now,
        onboardingCompletedAt: null,
        gdprConsentAt: now,
        gdprPolicyVersion: GDPR_POLICY_VERSION,
      })
      .where(eq(users.id, userRow.id))
      .returning();
  }

  await db.insert(gdprConsents).values({
    userId: userRow.id,
    consentType: "art9_health_data",
    policyVersion: GDPR_POLICY_VERSION,
    accepted: true,
    ipHash: sha256Hex(params.ipAddress),
  });

  const vaultUser = toVaultUserRecord(userRow, org.name, claim.squad);
  const { sessionToken, payload } = issueSignedSession(vaultUser);

  await persistUserSession({ payload, sessionToken, ipAddress: params.ipAddress });
  await logAudit({
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    action: "GDPR_ART9_CONSENT_RECORDED",
    target: GDPR_POLICY_VERSION,
    ipAddress: params.ipAddress,
    status: "success",
  });
  await logAudit({
    actorUserId: userRow.id,
    actorEmail: userRow.email,
    action: "INVITE_ACCEPTED_ACCOUNT_ACTIVATED",
    target: claimedInvite.id,
    ipAddress: params.ipAddress,
    status: "success",
  });

  return {
    ok: true,
    status: 200,
    code: "ACCOUNT_ACTIVATED",
    message: "Account activated securely.",
    user: vaultUser,
    sessionToken,
  };
}

export async function pgCompleteAthleteOnboarding(params: {
  session: SessionPayload;
  locale?: "en" | "es";
  name?: string;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  trainingGoal?: string;
  ipAddress: string;
}): Promise<{ ok: boolean; status: number; user?: VaultUserRecord; sessionToken?: string }> {
  if (!UUID_RE.test(params.session.userId)) {
    return { ok: false, status: 404 };
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.id, params.session.userId))
    .limit(1);

  if (!existing) {
    return { ok: false, status: 404 };
  }

  const now = new Date();
  const nextName =
    params.name && params.name.trim().length >= 2 ? params.name.trim() : existing.nombre;

  const [updatedUser] = await db
    .update(users)
    .set({
      nombre: nextName,
      locale: params.locale || existing.locale,
      onboardingCompletedAt: now,
    })
    .where(eq(users.id, existing.id))
    .returning();

  let squad: string | undefined;
  if (updatedUser.futbolistaId) {
    const athleteUpdate: {
      nombreCompleto: string;
      onboardingCompletado: boolean;
      edad?: number;
      alturaCm?: number;
      pesoKg?: string;
      trainingGoal?: string;
    } = {
      nombreCompleto: nextName,
      onboardingCompletado: true,
    };
    if (typeof params.age === "number" && Number.isFinite(params.age)) {
      athleteUpdate.edad = Math.max(12, Math.min(95, Math.round(params.age)));
    }
    if (typeof params.heightCm === "number" && Number.isFinite(params.heightCm)) {
      athleteUpdate.alturaCm = Math.max(120, Math.min(240, Math.round(params.heightCm)));
    }
    if (typeof params.weightKg === "number" && Number.isFinite(params.weightKg)) {
      athleteUpdate.pesoKg = Math.max(35, Math.min(250, params.weightKg)).toFixed(2);
    }
    if (typeof params.trainingGoal === "string" && params.trainingGoal.trim().length > 0) {
      athleteUpdate.trainingGoal = params.trainingGoal.trim().slice(0, 300);
    }

    const [athRow] = await db
      .update(futbolistas)
      .set(athleteUpdate)
      .where(eq(futbolistas.id, updatedUser.futbolistaId))
      .returning();
    squad = athRow?.squad;
  }

  const org = await ensureClubOrganization();
  const vaultUser = toVaultUserRecord(updatedUser, org.name, squad);
  const { sessionToken, payload } = issueSignedSession(vaultUser);
  await persistUserSession({ payload, sessionToken, ipAddress: params.ipAddress });

  await logAudit({
    actorUserId: updatedUser.id,
    actorEmail: updatedUser.email,
    action: "ONBOARDING_COMPLETED",
    target: updatedUser.id,
    ipAddress: params.ipAddress,
    status: "success",
  });

  return {
    ok: true,
    status: 200,
    user: vaultUser,
    sessionToken,
  };
}

export async function pgListCoachInvitesAndAccess(session: SessionPayload | null): Promise<{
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

  await ensureExtendedBackendSchema();
  const db = getDb();
  const allAthletes = await db.select().from(futbolistas);
  const athleteById = new Map(allAthletes.map((a) => [a.id, a]));

  const inviteRows = await db
    .select()
    .from(athleteInvites)
    .orderBy(desc(athleteInvites.createdAt))
    .limit(100);

  const athleteUsers = await db
    .select()
    .from(users)
    .where(eq(users.rol, "atleta"));

  const auditRows = await db
    .select()
    .from(auditLogs)
    .orderBy(desc(auditLogs.creadoEn))
    .limit(30);

  const nowMs = Date.now();
  return {
    ok: true,
    status: 200,
    invites: inviteRows.map((inv) => {
      const ath = athleteById.get(inv.futbolistaId);
      const isoExpires = inv.expiresAt.toISOString();
      const isoUsed = inv.usedAt ? inv.usedAt.toISOString() : null;
      const isoRevoked = inv.revokedAt ? inv.revokedAt.toISOString() : null;
      return {
        id: inv.id,
        athleteId: inv.futbolistaId,
        athleteName: ath?.nombreCompleto || inv.email,
        email: inv.email,
        squad: ath?.squad || "Verin FC",
        channel: inv.channel === "email" ? "email" : "whatsapp",
        status: computeInviteStatus(
          { expiresAt: isoExpires, usedAt: isoUsed, revokedAt: isoRevoked },
          nowMs
        ),
        attemptsCount: inv.attemptsCount,
        maxAttempts: MAX_OTP_ATTEMPTS,
        expiresAt: isoExpires,
        usedAt: isoUsed,
        revokedAt: isoRevoked,
        createdAt: inv.createdAt.toISOString(),
      };
    }),
    athleteAccess: athleteUsers.map((u) => {
      const ath = u.futbolistaId ? athleteById.get(u.futbolistaId) : undefined;
      return {
        userId: u.id,
        athleteId: u.futbolistaId || u.id,
        name: u.nombre,
        email: u.email,
        squad: ath?.squad || "Verin FC",
        accessStatus: u.accessStatus as AccessStatus,
        onboardingCompletedAt: u.onboardingCompletedAt
          ? u.onboardingCompletedAt.toISOString()
          : null,
      };
    }),
    auditLogs: auditRows.map((row) => ({
      id: row.id,
      actorUserId: row.actorUserId,
      actorEmail: row.actorEmail || "system@coachpro.eu",
      action: row.accion,
      target: row.objetivo || "-",
      ipAddress: row.ipHash ? `sha256:${row.ipHash.slice(0, 12)}` : "unknown",
      status:
        row.status === "warning" || row.status === "error" ? row.status : "success",
      createdAt: row.creadoEn.toISOString(),
    })),
  };
}

export async function pgManageInviteOrAccess(params: {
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

  await ensureExtendedBackendSchema();
  const db = getDb();
  const now = new Date();

  if (params.action === "revoke_invite" && params.inviteId) {
    if (!UUID_RE.test(params.inviteId)) {
      return { ok: false, status: 404, code: "INVITE_NOT_FOUND", message: "Invitation not found." };
    }
    const [inv] = await db
      .select()
      .from(athleteInvites)
      .where(eq(athleteInvites.id, params.inviteId))
      .limit(1);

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

    await db
      .update(athleteInvites)
      .set({ revokedAt: now })
      .where(eq(athleteInvites.id, inv.id));

    await logAudit({
      actorUserId: params.session.userId,
      actorEmail: params.session.email,
      action: "INVITE_REVOKED",
      target: inv.email,
      ipAddress: params.ipAddress,
      status: "warning",
    });
    return { ok: true, status: 200, code: "INVITE_REVOKED", message: "Invitation revoked." };
  }

  if (!params.userId || !UUID_RE.test(params.userId)) {
    return { ok: false, status: 404, code: "ATHLETE_NOT_FOUND", message: "Athlete user not found." };
  }

  const [targetUser] = await db
    .select()
    .from(users)
    .where(or(eq(users.id, params.userId), eq(users.futbolistaId, params.userId)))
    .limit(1);

  if (!targetUser || targetUser.rol !== "atleta") {
    return { ok: false, status: 404, code: "ATHLETE_NOT_FOUND", message: "Athlete user not found." };
  }

  if (params.action === "revoke_access") {
    await db
      .update(users)
      .set({
        accessStatus: "revoked",
        passwordVersion: targetUser.passwordVersion + 1,
      })
      .where(eq(users.id, targetUser.id));

    await db
      .update(userSessions)
      .set({ revokedAt: now })
      .where(and(eq(userSessions.userId, targetUser.id), isNull(userSessions.revokedAt)));

    if (targetUser.futbolistaId) {
      await db
        .update(athleteInvites)
        .set({ revokedAt: now })
        .where(
          and(
            eq(athleteInvites.futbolistaId, targetUser.futbolistaId),
            isNull(athleteInvites.usedAt),
            isNull(athleteInvites.revokedAt)
          )
        );
    }

    await logAudit({
      actorUserId: params.session.userId,
      actorEmail: params.session.email,
      action: "ATHLETE_ACCESS_REVOKED",
      target: targetUser.email,
      ipAddress: params.ipAddress,
      status: "error",
    });

    return {
      ok: true,
      status: 200,
      code: "ACCESS_REVOKED",
      message: `Revoked access for ${targetUser.nombre}.`,
    };
  }

  if (params.action === "restore_access") {
    await db
      .update(users)
      .set({
        accessStatus: targetUser.passwordHash ? "active" : "invited",
        failedLoginAttempts: 0,
        lockedUntil: null,
      })
      .where(eq(users.id, targetUser.id));

    await logAudit({
      actorUserId: params.session.userId,
      actorEmail: params.session.email,
      action: "ATHLETE_ACCESS_RESTORED",
      target: targetUser.email,
      ipAddress: params.ipAddress,
      status: "success",
    });

    return {
      ok: true,
      status: 200,
      code: "ACCESS_RESTORED",
      message: `Restored access for ${targetUser.nombre}.`,
    };
  }

  return { ok: false, status: 400, code: "UNSUPPORTED_ACTION", message: "Unsupported action." };
}

export async function pgRegenerateInviteById(params: {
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

  if (!UUID_RE.test(params.inviteId)) {
    return { ok: false, status: 404, code: "INVITE_NOT_FOUND", message: "Invitation not found." };
  }

  await ensureExtendedBackendSchema();
  const db = getDb();
  const [existing] = await db
    .select()
    .from(athleteInvites)
    .where(eq(athleteInvites.id, params.inviteId))
    .limit(1);

  if (!existing) {
    return { ok: false, status: 404, code: "INVITE_NOT_FOUND", message: "Invitation not found." };
  }

  const [ath] = await db
    .select()
    .from(futbolistas)
    .where(eq(futbolistas.id, existing.futbolistaId))
    .limit(1);

  return pgCreateAthleteInvite({
    session: params.session,
    athleteId: existing.futbolistaId,
    athleteName: ath?.nombreCompleto || existing.email,
    email: existing.email,
    squad: ath?.squad || "Verin FC",
    channel: existing.channel === "email" ? "email" : "whatsapp",
    originUrl: params.originUrl,
    ipAddress: params.ipAddress,
  });
}
