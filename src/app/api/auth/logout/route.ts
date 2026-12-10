import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess } from "@/lib/api/handler";
import { getClientIpFromHeaders, revokeSessionById } from "@/lib/server/authVault";
import { clearSessionCookie, getSessionFromRequestAsync } from "@/lib/server/cookies";

export const POST = withApiHandler(async (req: NextRequest, { requestId, startTime }) => {
  const session = await getSessionFromRequestAsync(req);
  if (session) {
    await revokeSessionById(session.sid, session.email, getClientIpFromHeaders(req.headers));
  }
  const res = apiSuccess({ loggedOut: true }, requestId, startTime, 200);
  clearSessionCookie(res, req);
  return res;
});
