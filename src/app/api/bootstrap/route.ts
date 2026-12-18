import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import {
  buildScopedBootstrapPayloadWithMetrics,
  formatServerTimingHeader,
} from "@/lib/server/bootstrapService";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

export const GET = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required",
        "UNAUTHENTICATED",
        401,
        requestId,
        undefined,
        startTime
      );
    }

    const { payload, timings } = await buildScopedBootstrapPayloadWithMetrics(session);
    const res = apiSuccess(payload, requestId, startTime, 200);
    res.headers.set("Server-Timing", formatServerTimingHeader(timings));
    return res;
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);
