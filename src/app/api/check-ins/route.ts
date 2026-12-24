import { NextRequest } from "next/server";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { checkInInputSchema } from "@/lib/schemas";
import { canAccessAthleteData, resolveScopedAthleteId } from "@/lib/server/apiGuards";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { getMadridTodayIsoDate } from "@/lib/coachSchedule";
import {
  fetchCheckInsFromPostgres,
  grantCompanionRewardOnceInPostgres,
  persistCheckInToPostgres,
} from "@/lib/server/repositories/postgresDataRepository";
import { localBackendAdapter } from "@/services/localBackendAdapter";

const checkInPostSchema = checkInInputSchema.and(
  z.object({
    athleteId: z.string().min(1).optional(),
    athleteName: z.string().min(1).optional(),
  })
);

export const GET = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const url = new URL(req.url);
    const requestedAthleteId = url.searchParams.get("athleteId");
    if (!canAccessAthleteData(session, requestedAthleteId)) {
      return apiError("Forbidden: cannot access another athlete's health check-ins.", "FORBIDDEN", 403, requestId, undefined, startTime);
    }

    const scopedAthleteId = resolveScopedAthleteId(session, requestedAthleteId);
    if (isDatabaseConfigured()) {
      const dbCheckIns = await fetchCheckInsFromPostgres(session, scopedAthleteId);
      return apiSuccess(dbCheckIns, requestId, startTime);
    }

    const result = await localBackendAdapter.checkIn.getRecentCheckIns(scopedAthleteId);
    if (!result.success) {
      return apiError(
        result.error?.message || "Failed to retrieve check-ins",
        result.error?.code || "CHECK_INS_FETCH_FAILED",
        400,
        requestId,
        result.error?.details,
        startTime
      );
    }

    return apiSuccess(result.data, requestId, startTime);
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const validated = checkInPostSchema.parse(json);

    if (!canAccessAthleteData(session, validated.athleteId)) {
      return apiError("Forbidden: cannot submit check-ins for another athlete.", "FORBIDDEN", 403, requestId, undefined, startTime);
    }

    const scopedAthleteId = resolveScopedAthleteId(session, validated.athleteId);
    const scopedName =
      session.role === "athlete" ? session.name : (validated.athleteName || session.name);

    const { athleteId: _a, athleteName: _n, ...checkInData } = validated;
    void _a;
    void _n;

    if (isDatabaseConfigured()) {
      const saved = await persistCheckInToPostgres({
        session,
        requestedAthleteId: scopedAthleteId,
        input: checkInData,
      });
      if (saved) {
        let companionSnapshot = null;
        if (!checkInData.hasInjury && session.role === "athlete") {
          try {
            const todayIso = getMadridTodayIsoDate();
            const rewardRes = await grantCompanionRewardOnceInPostgres({
              session,
              rewardKey: `daily_checkin:${todayIso}`,
            });
            if (rewardRes && !rewardRes.invalidKey && !rewardRes.preconditionFailed && rewardRes.companion) {
              companionSnapshot = rewardRes.companion;
            }
          } catch {
            // Never fail check-in persistence if reward ledger encounters a transient error
          }
        }
        return apiSuccess(
          companionSnapshot ? { ...saved, companion: companionSnapshot } : saved,
          requestId,
          startTime,
          201
        );
      }
    }

    const result = await localBackendAdapter.checkIn.submitCheckIn(
      checkInData,
      scopedAthleteId,
      scopedName
    );

    if (!result.success || !result.data) {
      return apiError(
        result.error?.message || "Failed to submit check-in",
        result.error?.code || "CHECK_IN_SUBMIT_FAILED",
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
