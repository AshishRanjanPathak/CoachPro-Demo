import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { revokeInviteInputSchema } from "@/lib/schemas/auth";
import { getClientIpFromHeaders, manageInviteOrAccess } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const parsed = revokeInviteInputSchema.parse(json);

    const res = await manageInviteOrAccess({
      session,
      inviteId: parsed.inviteId,
      userId: parsed.userId,
      action: parsed.action,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!res.ok) {
      return apiError(res.message, res.code, res.status, requestId, undefined, startTime);
    }

    return apiSuccess({ updated: true, code: res.code, message: res.message }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 15 * 60 * 1000 },
  }
);
