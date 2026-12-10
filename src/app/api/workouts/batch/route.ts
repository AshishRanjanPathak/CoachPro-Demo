import { NextRequest } from "next/server";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { batchWorkoutSetsInputSchema } from "@/lib/schemas";
import { canAccessAthleteData, resolveScopedAthleteId } from "@/lib/server/apiGuards";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { persistWorkoutSetsToPostgres } from "@/lib/server/repositories/postgresDataRepository";
import { localBackendAdapter } from "@/services/localBackendAdapter";

const scopedBatchWorkoutSchema = batchWorkoutSetsInputSchema.extend({
  athleteId: z.string().min(1).optional(),
});

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const validated = scopedBatchWorkoutSchema.parse(json);

    if (!canAccessAthleteData(session, validated.athleteId)) {
      return apiError("Forbidden: cannot log batch sets for another athlete.", "FORBIDDEN", 403, requestId, undefined, startTime);
    }

    const idempotencyKey = req.headers.get("idempotency-key") || validated.idempotencyKey || undefined;
    const scopedAthleteId = resolveScopedAthleteId(session, validated.athleteId);

    if (isDatabaseConfigured()) {
      const dbSets = await persistWorkoutSetsToPostgres({
        session,
        requestedAthleteId: scopedAthleteId,
        sets: validated.sets,
        idempotencyKey,
      });
      if (dbSets) {
        return apiSuccess(dbSets, requestId, startTime, 201);
      }
    }

    const result = await localBackendAdapter.workout.logBatch(validated.sets, { idempotencyKey });

    if (!result.success || !result.data) {
      return apiError(
        result.error?.message || "Failed to batch log workout sets",
        result.error?.code || "BATCH_LOG_FAILED",
        400,
        requestId,
        result.error?.details,
        startTime
      );
    }

    return apiSuccess(result.data, requestId, startTime, 201);
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 60 * 1000 },
  }
);
