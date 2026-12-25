import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess } from "@/lib/api/handler";
import { dbManager } from "@/lib/db";
import { isRedisConfigured } from "@/lib/rateLimit";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { getTelemetryRepository } from "@/lib/server/repositories";

/**
 * Health Check Endpoint.
 * Unauthenticated uptime monitors receive minimal liveness status without internal
 * connection pool usage, region, or heap diagnostics.
 */
export const GET = withApiHandler(async (req: NextRequest, { requestId, startTime }) => {
  const session = await getSessionFromRequestAsync(req);
  const canInspectInfra =
    session?.role === "coach" ||
    session?.role === "org_admin" ||
    session?.role === "platform_admin";

  const dbHealth = await dbManager.checkHealth();
  const basePayload = {
    status: dbHealth.status === "disconnected" ? "degraded" : "healthy",
    service: "coachpro-app",
    timestamp: new Date().toISOString(),
  };

  if (!canInspectInfra) {
    return apiSuccess(basePayload, requestId, startTime);
  }

  const memoryUsage = typeof process !== "undefined" ? process.memoryUsage() : null;
  const repo = getTelemetryRepository();

  return apiSuccess(
    {
      ...basePayload,
      version: "0.1.0",
      uptimeSeconds: typeof process !== "undefined" ? Math.floor(process.uptime()) : 0,
      environment: process.env.NODE_ENV || "development",
      region: process.env.VERCEL_REGION || "local",
      persistenceBackend: repo.getBackendMode(),
      rateLimiter: isRedisConfigured() ? "upstash-redis" : "memory",
      database: dbHealth,
      memoryMb: memoryUsage
        ? {
            rss: Math.round(memoryUsage.rss / 1024 / 1024),
            heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024),
            heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024),
          }
        : null,
    },
    requestId,
    startTime
  );
});
