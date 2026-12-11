import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { gdprPreferencesInputSchema } from "@/lib/schemas";
import {
  getClientIpFromHeaders,
  getUserGdprPreferences,
  updateUserGdprPreferences,
} from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

export const GET = withApiHandler(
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

    const preferences = await getUserGdprPreferences(session);
    return apiSuccess({ preferences }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);

export const PATCH = withApiHandler(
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
    const parsed = gdprPreferencesInputSchema.parse(json);

    const updated = await updateUserGdprPreferences({
      session,
      processingRestricted: parsed.processingRestricted,
      aiOptOut: parsed.aiOptOut,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!updated.ok) {
      return apiError(
        "Account not found",
        "ACCOUNT_NOT_FOUND",
        updated.status,
        requestId,
        undefined,
        startTime
      );
    }

    return apiSuccess({ preferences: updated.preferences }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 60 * 1000 },
  }
);
