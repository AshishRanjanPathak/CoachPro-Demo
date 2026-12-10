import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { onboardingProfileInputSchema } from "@/lib/schemas/auth";
import { completeAthleteOnboarding, getClientIpFromHeaders } from "@/lib/server/authVault";
import {
  attachSessionCookie,
  getSessionFromRequestAsync,
  sanitizePublicUser,
} from "@/lib/server/cookies";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const parsed = onboardingProfileInputSchema.parse(json);

    const res = await completeAthleteOnboarding({
      session,
      name: parsed.name,
      age: parsed.age,
      heightCm: parsed.heightCm,
      weightKg: parsed.weightKg,
      trainingGoal: parsed.trainingGoal,
      locale: parsed.locale,
      ipAddress: getClientIpFromHeaders(req.headers),
    });

    if (!res.ok || !res.user || !res.sessionToken) {
      return apiError("Failed to save onboarding", "ONBOARDING_FAILED", 400, requestId, undefined, startTime);
    }

    const response = apiSuccess(
      {
        completed: true,
        skipped: parsed.skip,
        user: sanitizePublicUser(res.user),
      },
      requestId,
      startTime,
      200
    );
    attachSessionCookie(response, req, res.sessionToken);
    return response;
  },
  {
    rateLimit: { maxRequests: 20, windowMs: 15 * 60 * 1000 },
  }
);
