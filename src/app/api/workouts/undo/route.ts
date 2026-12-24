import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { deleteWorkoutSetsInputSchema } from "@/lib/schemas";
import { canAccessAthleteData, resolveScopedAthleteId } from "@/lib/server/apiGuards";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { deleteWorkoutSetsFromPostgres } from "@/lib/server/repositories/postgresDataRepository";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const parsed = deleteWorkoutSetsInputSchema.parse(json);

    if (!canAccessAthleteData(session, parsed.athleteId)) {
      return apiError(
        "Forbidden: cannot remove sets for another athlete.",
        "FORBIDDEN",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const scopedAthleteId = resolveScopedAthleteId(session, parsed.athleteId);

    if (isDatabaseConfigured()) {
      const undoResult = await deleteWorkoutSetsFromPostgres({
        session,
        requestedAthleteId: scopedAthleteId,
        setIds: parsed.setIds,
      });
      return apiSuccess(
        {
          deletedCount: undoResult.deletedCount,
          deletedIds: undoResult.deletedIds,
          idempotentReplay: undoResult.idempotentReplay,
          reversedXp: undoResult.reversedXp,
          companion: undoResult.companion,
          telemetry: undoResult.telemetry,
          setIds: parsed.setIds,
        },
        requestId,
        startTime,
        200
      );
    }

    return apiSuccess(
      {
        deletedCount: parsed.setIds.length,
        deletedIds: parsed.setIds,
        idempotentReplay: false,
        reversedXp: 0,
        companion: null,
        telemetry: null,
        setIds: parsed.setIds,
        localFallback: true,
      },
      requestId,
      startTime,
      200
    );
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);
