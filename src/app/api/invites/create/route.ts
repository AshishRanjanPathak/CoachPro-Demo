import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { createInviteInputSchema } from "@/lib/schemas/auth";
import { createAthleteInvite, getClientIpFromHeaders } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const parsed = createInviteInputSchema.parse(json);

    const originHeader = req.headers.get("origin");
    const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "") || "https";
    const originUrl =
      originHeader ||
      (hostHeader ? `${proto}://${hostHeader}` : process.env.NEXT_PUBLIC_APP_URL || "https://coachpro-demo.vercel.app");

    const result = await createAthleteInvite({
      session,
      athleteId: parsed.athleteId,
      athleteName: parsed.athleteName,
      email: parsed.email,
      squad: parsed.squad,
      channel: parsed.channel,
      originUrl,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!result.ok || !result.invite) {
      return apiError(result.message, result.code, result.status, requestId, undefined, startTime);
    }

    const emailConfigured = Boolean(process.env.RESEND_API_KEY || process.env.SMTP_HOST);
    return apiSuccess(
      {
        invite: result.invite,
        emailDispatched: false,
        emailConfigured,
      },
      requestId,
      startTime,
      201
    );
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 15 * 60 * 1000 },
  }
);
