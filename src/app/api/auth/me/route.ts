import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isCoachEmilio } from "@/lib/server/authVault";
import { getSessionFromRequestAsync, sanitizePublicUser } from "@/lib/server/cookies";

export const GET = withApiHandler(async (req: NextRequest, { requestId, startTime }) => {
  const session = await getSessionFromRequestAsync(req);
  if (!session) {
    if (req.nextUrl.searchParams.get("optional") === "1") {
      return apiSuccess(
        {
          authenticated: false,
          user: null,
          isCoachEmilio: false,
          needsOnboarding: false,
        },
        requestId,
        startTime,
        200
      );
    }
    return apiError("Not authenticated", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
  }

  return apiSuccess(
    {
      user: sanitizePublicUser({
        id: session.userId,
        name: session.name,
        email: session.email,
        role: session.role,
        athleteId: session.athleteId,
        organizationId: session.organizationId,
        organizationName: session.organizationName,
        locale: session.locale,
        onboardingCompletedAt: session.onboardingCompletedAt,
      }),
      isCoachEmilio: isCoachEmilio(session),
      needsOnboarding: session.role === "athlete" && session.onboardingCompletedAt === null,
    },
    requestId,
    startTime,
    200
  );
});
