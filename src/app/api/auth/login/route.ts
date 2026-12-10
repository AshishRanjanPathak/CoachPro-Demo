import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { loginInputSchema } from "@/lib/schemas/auth";
import {
  authenticateWithCredentials,
  getClientIpFromHeaders,
} from "@/lib/server/authVault";
import { COACH_EMILIO_EMAIL } from "@/lib/server/authCrypto";
import { attachSessionCookie, sanitizePublicUser } from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const json = await req.json();
    const { email, password } = loginInputSchema.parse(json);
    const ipAddress = getClientIpFromHeaders(req.headers);

    const auth = await authenticateWithCredentials(email, password, ipAddress);
    if (!auth.ok || !auth.user || !auth.sessionToken) {
      return apiError(auth.message, auth.code, auth.status, requestId, undefined, startTime);
    }

    const res = apiSuccess(
      {
        user: sanitizePublicUser(auth.user),
        isCoachEmilio:
          auth.user.role === "coach" &&
          auth.user.email.toLowerCase() === COACH_EMILIO_EMAIL,
        needsOnboarding:
          auth.user.role === "athlete" && auth.user.onboardingCompletedAt === null,
      },
      requestId,
      startTime,
      200
    );
    attachSessionCookie(res, req, auth.sessionToken);
    return res;
  },
  {
    rateLimit: { maxRequests: 20, windowMs: 15 * 60 * 1000 },
    botProtection: true,
  }
);
