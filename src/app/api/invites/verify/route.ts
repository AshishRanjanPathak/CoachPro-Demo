import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { verifyInviteInputSchema } from "@/lib/schemas/auth";
import { getClientIpFromHeaders, verifyInviteCredentials } from "@/lib/server/authVault";
import { attachInviteClaimCookie } from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const json = await req.json();
    const parsed = verifyInviteInputSchema.parse(json);

    const result = await verifyInviteCredentials({
      email: parsed.email,
      otp: parsed.otp,
      token: parsed.token,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!result.ok || !result.claimToken || !result.preview) {
      return apiError(
        result.message,
        result.code,
        result.status,
        requestId,
        result.remainingAttempts !== undefined
          ? { remainingAttempts: result.remainingAttempts }
          : undefined,
        startTime
      );
    }

    const res = apiSuccess(
      {
        verified: true,
        athlete: result.preview,
      },
      requestId,
      startTime,
      200
    );
    attachInviteClaimCookie(res, req, result.claimToken);
    return res;
  },
  {
    rateLimit: { maxRequests: 15, windowMs: 15 * 60 * 1000 },
    botProtection: true,
  }
);
