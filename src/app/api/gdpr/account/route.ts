import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { deleteAccountInputSchema } from "@/lib/schemas/auth";
import { eraseAccountWithVerification, getClientIpFromHeaders } from "@/lib/server/authVault";
import { clearSessionCookie, getSessionFromRequestAsync } from "@/lib/server/cookies";

export const DELETE = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required",
        "UNAUTHENTICATED",
        401,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const { currentPassword } = deleteAccountInputSchema.parse(json);

    const result = await eraseAccountWithVerification({
      session,
      currentPassword,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!result.ok) {
      return apiError(
        result.message,
        result.code,
        result.status,
        requestId,
        undefined,
        startTime
      );
    }

    const res = apiSuccess(
      {
        erased: true,
        message: result.message,
      },
      requestId,
      startTime,
      200
    );
    clearSessionCookie(res, req);
    res.headers.set("Cache-Control", "no-store");
    return res;
  },
  {
    rateLimit: { maxRequests: 5, windowMs: 15 * 60 * 1000 },
    botProtection: true,
  }
);
