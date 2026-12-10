import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { activateInviteInputSchema } from "@/lib/schemas/auth";
import {
  activateInviteWithPassword,
  getClientIpFromHeaders,
  INVITE_CLAIM_COOKIE_NAME,
} from "@/lib/server/authVault";
import {
  attachSessionCookie,
  clearInviteClaimCookie,
  sanitizePublicUser,
} from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const json = await req.json();
    const { password, locale, gdprConsent } = activateInviteInputSchema.parse(json);
    const claimCookie = req.cookies.get(INVITE_CLAIM_COOKIE_NAME)?.value;

    const result = await activateInviteWithPassword({
      claimCookie,
      password,
      locale,
      gdprConsent,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!result.ok || !result.user || !result.sessionToken) {
      return apiError(result.message, result.code, result.status, requestId, undefined, startTime);
    }

    const res = apiSuccess(
      {
        activated: true,
        user: sanitizePublicUser(result.user),
      },
      requestId,
      startTime,
      200
    );
    clearInviteClaimCookie(res, req);
    attachSessionCookie(res, req, result.sessionToken);
    return res;
  },
  {
    rateLimit: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
    botProtection: true,
  }
);
