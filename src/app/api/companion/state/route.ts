import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { companionStateSyncSchema } from "@/lib/schemas";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { upsertCompanionStateInPostgres } from "@/lib/server/repositories/postgresDataRepository";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json();
    const parsed = companionStateSyncSchema.parse(json);

    if (isDatabaseConfigured()) {
      const persisted = await upsertCompanionStateInPostgres({
        session,
        state: parsed,
      });
      return apiSuccess({ persisted }, requestId, startTime, 200);
    }

    return apiSuccess({ persisted: false, localFallback: true }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 90, windowMs: 60 * 1000 },
  }
);
