import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { regenerateInviteInputSchema } from "@/lib/schemas/auth";
import { getClientIpFromHeaders, regenerateInviteById } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const { inviteId } = regenerateInviteInputSchema.parse(json);

    const originHeader = req.headers.get("origin");
    const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host");
    const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "") || "https";
    const originUrl =
      originHeader ||
      (hostHeader ? `${proto}://${hostHeader}` : process.env.NEXT_PUBLIC_APP_URL || "https://coachpro-demo.vercel.app");

    const res = await regenerateInviteById({
      session,
      inviteId,
      originUrl,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!res.ok || !res.invite) {
      return apiError(res.message, res.code, res.status, requestId, undefined, startTime);
    }

    return apiSuccess({ invite: res.invite }, requestId, startTime, 201);
  },
  {
    rateLimit: { maxRequests: 25, windowMs: 15 * 60 * 1000 },
  }
);
