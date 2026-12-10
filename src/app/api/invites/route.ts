import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { listCoachInvitesAndAccess } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

export const GET = withApiHandler(async (req: NextRequest, { requestId, startTime }) => {
  const session = await getSessionFromRequestAsync(req);
  if (!session) {
    return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
  }

  const res = await listCoachInvitesAndAccess(session);
  if (!res.ok) {
    return apiError(res.message || "Forbidden", "FORBIDDEN", res.status, requestId, undefined, startTime);
  }

  return apiSuccess(
    {
      invites: res.invites || [],
      athleteAccess: res.athleteAccess || [],
      auditLogs: res.auditLogs || [],
      emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY || process.env.SMTP_HOST),
    },
    requestId,
    startTime,
    200
  );
});
