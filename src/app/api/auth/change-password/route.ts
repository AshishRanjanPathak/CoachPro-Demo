import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { changePasswordInputSchema } from "@/lib/schemas/auth";
import { changeUserPassword, getClientIpFromHeaders } from "@/lib/server/authVault";
import { attachSessionCookie, getSessionFromRequestAsync } from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const { currentPassword, newPassword, signOutOtherSessions } =
      changePasswordInputSchema.parse(json);

    const result = await changeUserPassword({
      userId: session.userId,
      currentPassword,
      newPassword,
      signOutOtherSessions,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!result.ok || !result.sessionToken) {
      return apiError(result.message, result.code, result.status, requestId, undefined, startTime);
    }

    const res = apiSuccess({ updated: true, message: result.message }, requestId, startTime, 200);
    attachSessionCookie(res, req, result.sessionToken);
    return res;
  },
  {
    rateLimit: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
  }
);
