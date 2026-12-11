import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { athleteProfileUpdateSchema } from "@/lib/schemas";
import { canAccessAthleteData, resolveScopedAthleteId } from "@/lib/server/apiGuards";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { persistAthleteProfileToPostgres } from "@/lib/server/repositories/postgresDataRepository";
import { localBackendAdapter } from "@/services/localBackendAdapter";

async function handleProfileUpdate(
  req: NextRequest,
  { requestId, startTime }: { requestId: string; startTime: number }
) {
  const session = await getSessionFromRequestAsync(req);
  if (!session) {
    return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
  }

  const json = await req.json();
  const parsed = athleteProfileUpdateSchema.parse(json);

  if (!canAccessAthleteData(session, parsed.athleteId)) {
    return apiError(
      "Forbidden: cannot update another athlete's profile.",
      "FORBIDDEN",
      403,
      requestId,
      undefined,
      startTime
    );
  }

  const scopedAthleteId = resolveScopedAthleteId(session, parsed.athleteId);

  if (isDatabaseConfigured()) {
    const updated = await persistAthleteProfileToPostgres({
      session,
      requestedAthleteId: scopedAthleteId,
      updates: parsed,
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

  const localRes = await localBackendAdapter.athlete.updateProfile(scopedAthleteId, parsed);
  if (!localRes.success) {
    return apiSuccess(
      {
        id: scopedAthleteId,
        ...parsed,
        localFallback: true,
      },
      requestId,
      startTime,
      200
    );
  }
  return apiSuccess(localRes.data, requestId, startTime, 200);
}

export const PATCH = withApiHandler(handleProfileUpdate, {
  rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
});

export const POST = PATCH;
