import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { companionRewardInputSchema } from "@/lib/schemas";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { resolveServerRewardPolicy } from "@/lib/server/companionPolicy";
import { grantCompanionRewardOnceInPostgres } from "@/lib/server/repositories/postgresDataRepository";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (session.role !== "athlete") {
      return apiError(
        "Forbidden: companion rewards apply to athlete accounts only.",
        "FORBIDDEN",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const parsed = companionRewardInputSchema.parse(json);

    // Reject unknown/forged reward keys immediately even without Postgres
    const policy = resolveServerRewardPolicy(parsed.rewardKey);
    if (!policy) {
      return apiError(
        "Invalid or unsupported reward key.",
        "INVALID_REWARD_KEY",
        400,
        requestId,
        undefined,
        startTime
      );
    }

    if (isDatabaseConfigured()) {
      const result = await grantCompanionRewardOnceInPostgres({
        session,
        rewardKey: policy.rewardKey,
      });
      if (!result) {
        return apiError(
          "Athlete companion profile not found.",
          "ATHLETE_NOT_FOUND",
          404,
          requestId,
          undefined,
          startTime
        );
      }
      if (result.invalidKey) {
        return apiError(
          "Invalid or unsupported reward key.",
          "INVALID_REWARD_KEY",
          400,
          requestId,
          undefined,
          startTime
        );
      }
      if (result.preconditionFailed) {
        return apiError(
          "Reward requirements have not been completed yet.",
          "REWARD_PRECONDITION_NOT_MET",
          409,
          requestId,
          undefined,
          startTime
        );
      }
      return apiSuccess(result, requestId, startTime, 200);
    }

    return apiSuccess(
      {
        granted: true,
        duplicate: false,
        rewardKey: policy.rewardKey,
        xpDelta: policy.xp,
        bananasDelta: policy.bananas,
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
