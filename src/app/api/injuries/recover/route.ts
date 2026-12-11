import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { injuryRecoveryInputSchema } from "@/lib/schemas";
import { canAccessAthleteData, resolveScopedAthleteId } from "@/lib/server/apiGuards";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { resolveAthleteInjuriesInPostgres } from "@/lib/server/repositories/postgresDataRepository";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const parsed = injuryRecoveryInputSchema.parse(json);

    if (!canAccessAthleteData(session, parsed.athleteId)) {
      return apiError(
        "Forbidden: cannot modify another athlete's injury status.",
        "FORBIDDEN",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const scopedAthleteId = resolveScopedAthleteId(session, parsed.athleteId);

    if (isDatabaseConfigured()) {
      const updated = await resolveAthleteInjuriesInPostgres({
        session,
        requestedAthleteId: scopedAthleteId,
        injuryId: parsed.injuryId,
        injuryLocation: parsed.injuryLocation,
        recoverAll: parsed.recoverAll,
      });
      if (!updated) {
        return apiError(
          "Athlete profile record not found.",
          "ATHLETE_NOT_FOUND",
          404,
          requestId,
          undefined,
          startTime
        );
      }
      return apiSuccess(updated, requestId, startTime, 200);
    }

    return apiSuccess(
      {
        athleteId: scopedAthleteId,
        recoveredCount: 1,
        activeInjuries: [],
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
