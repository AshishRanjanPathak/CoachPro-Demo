import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PROTECTED_API_PREFIXES = [
  "/api/invites",
  "/api/auth/change-password",
  "/api/bootstrap",
  "/api/check-ins",
  "/api/workouts",
  "/api/programs",
  "/api/companion",
  "/api/gdpr",
  "/api/sunday-rpe",
];

// Explicit public invite redemption endpoints (token + email + OTP verified inside handler)
const PUBLIC_INVITE_ENDPOINTS = new Set([
  "/api/invites/verify",
  "/api/invites/activate",
]);

const SESSION_COOKIE_NAME =
  process.env.VERCEL === "1" ? "__Host-bonobo_session" : "bonobo_session";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    PROTECTED_API_PREFIXES.some((prefix) => pathname.startsWith(prefix)) &&
    !PUBLIC_INVITE_ENDPOINTS.has(pathname)
  ) {
    const cookieVal = request.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (!cookieVal || !cookieVal.includes(".")) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: "UNAUTHENTICATED",
            message: "Valid session required.",
          },
        },
        {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/invites/:path*",
    "/api/auth/change-password",
    "/api/bootstrap",
    "/api/check-ins/:path*",
    "/api/workouts/:path*",
    "/api/programs/:path*",
    "/api/companion/:path*",
    "/api/gdpr/:path*",
    "/api/sunday-rpe/:path*",
  ],
};
