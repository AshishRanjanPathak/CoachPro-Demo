import { NextRequest, NextResponse } from "next/server";
import { withApiHandler, apiError } from "@/lib/api/handler";
import { exportGdprUserBundle } from "@/lib/server/authVault";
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

    const result = await exportGdprUserBundle(session);
    if (!result.ok || !result.bundle) {
      return apiError(
        result.message || "Unable to export personal data.",
        result.code || "EXPORT_FAILED",
        result.status || 400,
        requestId,
        undefined,
        startTime
      );
    }

    return new NextResponse(JSON.stringify(result.bundle, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="bonobo-gdpr-data-export.json"',
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
        "X-Response-Time": `${Date.now() - startTime}ms`,
      },
    });
  },
  {
    rateLimit: { maxRequests: 10, windowMs: 15 * 60 * 1000 },
  }
);
