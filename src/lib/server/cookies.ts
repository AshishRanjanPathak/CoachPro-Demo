import type { NextRequest, NextResponse } from "next/server";
import {
  INVITE_CLAIM_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  type SessionPayload,
  verifySignedSessionCookie,
  verifySignedSessionCookieAsync,
} from "@/lib/server/authVault";

function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return req.nextUrl.protocol === "https:" || process.env.VERCEL === "1";
}

export function getSessionFromRequest(req: NextRequest): SessionPayload | null {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySignedSessionCookie(token);
}

export async function getSessionFromRequestAsync(
  req: NextRequest
): Promise<SessionPayload | null> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySignedSessionCookieAsync(token);
}

export function attachSessionCookie(
  res: NextResponse,
  req: NextRequest,
  sessionToken: string
): void {
  res.cookies.set(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(req),
    path: "/",
    maxAge: 14 * 24 * 60 * 60,
  });
}

export function clearSessionCookie(res: NextResponse, req: NextRequest): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(req),
    path: "/",
    maxAge: 0,
  });
}

export function attachInviteClaimCookie(
  res: NextResponse,
  req: NextRequest,
  claimToken: string
): void {
  res.cookies.set(INVITE_CLAIM_COOKIE_NAME, claimToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(req),
    path: "/",
    maxAge: 15 * 60,
  });
}

export function clearInviteClaimCookie(res: NextResponse, req: NextRequest): void {
  res.cookies.set(INVITE_CLAIM_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(req),
    path: "/",
    maxAge: 0,
  });
}

export function sanitizePublicUser(user: {
  id: string;
  name: string;
  email: string;
  role: SessionPayload["role"];
  athleteId?: string;
  squad?: string;
  organizationId: string;
  organizationName: string;
  locale: "en" | "es";
  onboardingCompletedAt: string | null;
  accessStatus?: string;
}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    athleteId: user.athleteId,
    squad: user.squad,
    organizationId: user.organizationId,
    organizationName: user.organizationName,
    locale: user.locale,
    onboardingCompletedAt: user.onboardingCompletedAt,
    accessStatus: user.accessStatus || "active",
  };
}
