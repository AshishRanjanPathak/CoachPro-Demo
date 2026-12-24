import { NextRequest } from "next/server";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { workoutSetInputSchema } from "@/lib/schemas";
import { canAccessAthleteData, resolveScopedAthleteId } from "@/lib/server/apiGuards";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import {
  persistWorkoutSetsToPostgres,
  updateWorkoutSetInPostgres,
} from "@/lib/server/repositories/postgresDataRepository";
import { localBackendAdapter } from "@/services/localBackendAdapter";

const scopedWorkoutLogSchema = workoutSetInputSchema.and(
  z.object({
    athleteId: z.string().min(1).optional(),
  })
);

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const validated = scopedWorkoutLogSchema.parse(json);
    if (!canAccessAthleteData(session, validated.athleteId)) {
      return apiError("Forbidden: cannot log sets for another athlete.", "FORBIDDEN", 403, requestId, undefined, startTime);
    }

    const idempotencyKey = req.headers.get("idempotency-key") || undefined;
    const scopedAthleteId = resolveScopedAthleteId(session, validated.athleteId);

    if (isDatabaseConfigured()) {
      const dbSets = await persistWorkoutSetsToPostgres({
        session,
        requestedAthleteId: scopedAthleteId,
        sets: [validated],
        idempotencyKey,
      });
      if (dbSets && dbSets[0]) {
        return apiSuccess(dbSets[0], requestId, startTime, 201);
      }
    }

    const result = await localBackendAdapter.workout.logSet(validated, { idempotencyKey });

    if (!result.success || !result.data) {
      return apiError(
        result.error?.message || "Failed to log workout set",
        result.error?.code || "LOG_SET_FAILED",
        400,
        requestId,
        result.error?.details,
        startTime
      );
    }

    return apiSuccess(result.data, requestId, startTime, 201);
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);

const patchWorkoutSetSchema = z.object({
  setId: z.string().trim().min(1).max(120),
  athleteId: z.string().min(1).optional(),
  completedWeightKg: z.number().min(0, "Weight cannot be negative").max(1000).optional(),
  completedReps: z.number().int("Reps must be a whole number").min(1, "Enter at least 1 rep").max(500).optional(),
  rpe: z.number().min(1, "RPE must be between 1 and 10").max(10, "RPE must be between 1 and 10").optional(),
});

export const PATCH = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const parsed = patchWorkoutSetSchema.parse(json);

    if (!canAccessAthleteData(session, parsed.athleteId)) {
      return apiError("Forbidden: cannot edit sets for another athlete.", "FORBIDDEN", 403, requestId, undefined, startTime);
    }

    const scopedAthleteId = resolveScopedAthleteId(session, parsed.athleteId);

    if (isDatabaseConfigured()) {
      const updated = await updateWorkoutSetInPostgres({
        session,
        requestedAthleteId: scopedAthleteId,
        setId: parsed.setId,
        completedWeightKg: parsed.completedWeightKg,
        completedReps: parsed.completedReps,
        rpe: parsed.rpe,
      });
      if (!updated) {
        return apiError("Workout set not found.", "SET_NOT_FOUND", 404, requestId, undefined, startTime);
      }
      return apiSuccess(updated, requestId, startTime, 200);
    }

    return apiSuccess(
      {
        id: parsed.setId,
        completedWeightKg: parsed.completedWeightKg,
        completedReps: parsed.completedReps,
        rpe: parsed.rpe,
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
