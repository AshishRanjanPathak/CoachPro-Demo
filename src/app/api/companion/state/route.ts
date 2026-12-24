import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { companionActionInputSchema, companionStateSyncSchema } from "@/lib/schemas";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import {
  applyCompanionActionInPostgres,
  upsertCompanionStateInPostgres,
} from "@/lib/server/repositories/postgresDataRepository";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (session.role !== "athlete") {
      return apiError(
        "Forbidden: companion state applies to athlete accounts only.",
        "FORBIDDEN",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();

    // Server-authoritative banana spending & cosmetic unlocks
    if (json && typeof json === "object" && "action" in json) {
      const actionInput = companionActionInputSchema.parse(json);
      if (!isDatabaseConfigured()) {
        return apiSuccess(
          { ok: true, localFallback: true, companion: null },
          requestId,
          startTime,
          200
        );
      }
      const res = await applyCompanionActionInPostgres({ session, input: actionInput });
      if (!res.ok) {
        const status = res.code === "ATHLETE_NOT_FOUND" ? 404 : 400;
        return apiError(res.message, res.code, status, requestId, undefined, startTime);
      }
      return apiSuccess(
        { ok: true, code: res.code, companion: res.companion },
        requestId,
        startTime,
        200
      );
    }

    // Cosmetic/display preference sync only — server ignores XP/level/bananas/unlocks
    const parsed = companionStateSyncSchema.parse(json);

    if (isDatabaseConfigured()) {
      const result = await upsertCompanionStateInPostgres({
        session,
        state: parsed,
      });
      return apiSuccess(
        { persisted: result.persisted, companion: result.companion },
        requestId,
        startTime,
        200
      );
    }

    return apiSuccess({ persisted: false, localFallback: true, companion: null }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 90, windowMs: 60 * 1000 },
  }
);
