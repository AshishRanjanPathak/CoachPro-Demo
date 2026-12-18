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

function buildCspHeader(nonce: string, isDev: boolean, isHttps: boolean): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://cdn.jsdelivr.net https://images.unsplash.com https://lh3.googleusercontent.com",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isHttps ? ["upgrade-insecure-requests"] : []),
  ];
  return directives.join("; ");
}

const TRUSTED_TYPES_REPORT_ONLY =
  "require-trusted-types-for 'script'; trusted-types nextjs nextjs#bundler default bonobo-default";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/api/")) {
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

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  const proto = request.headers.get("x-forwarded-proto") || request.nextUrl.protocol.replace(":", "");
  const isHttps = proto === "https";
  const cspHeader = buildCspHeader(nonce, isDev, isHttps);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set("Content-Security-Policy", cspHeader);
  response.headers.set("Content-Security-Policy-Report-Only", TRUSTED_TYPES_REPORT_ONLY);
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");

  return response;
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
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|robots.txt|manifest.json|.*\\.(?:png|webp|jpg|jpeg|svg|ico)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
