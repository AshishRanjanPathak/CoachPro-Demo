import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { createProgramInputSchema } from "@/lib/schemas";
import { isCoachEmilio } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { INITIAL_PROGRAMS } from "@/lib/server/seedCatalog";
import { localBackendAdapter } from "@/services/localBackendAdapter";
import type { User } from "@/types";

export const GET = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const result = await localBackendAdapter.program.getPrograms();
    const programs = result.data && result.data.length > 0 ? result.data : INITIAL_PROGRAMS;
    return apiSuccess(programs, requestId, startTime);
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

    if (!isCoachEmilio(session)) {
      return apiError(
        "Restricted: only Coach Emilio Pazos can create or publish training programs.",
        "COACH_EMILIO_ONLY",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const validated = createProgramInputSchema.parse(json);

    const coachUser: User = {
      id: session.userId,
      name: session.name,
      email: session.email,
      role: "coach",
      organizationId: session.organizationId,
      organizationName: session.organizationName,
    };

    const result = await localBackendAdapter.program.createProgram(validated, coachUser);
    if (!result.success || !result.data) {
      return apiError(
        result.error?.message || "Failed to create program template",
        result.error?.code || "CREATE_PROGRAM_FAILED",
        400,
        requestId,
        result.error?.details,
        startTime
      );
    }

    return apiSuccess(result.data, requestId, startTime, 201);
  },
  {
    rateLimit: { maxRequests: 20, windowMs: 60 * 1000 },
  }
);
