import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { userProfileUpdateSchema } from "@/lib/schemas";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { updateUserProfileInPostgres } from "@/lib/server/repositories/postgresDataRepository";

async function handleUserProfileUpdate(req: NextRequest, requestId: string, startTime: number) {
  const session = await getSessionFromRequestAsync(req);
  if (!session) {
    return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
  }

  const json = await req.json();
  const parsed = userProfileUpdateSchema.parse(json);

  if (isDatabaseConfigured()) {
    const updated = await updateUserProfileInPostgres({
      session,
      name: parsed.name,
      avatarUrl: parsed.avatarUrl,
    });
    if (!updated) {
      return apiError("User account not found.", "USER_NOT_FOUND", 404, requestId, undefined, startTime);
    }
    return apiSuccess(updated, requestId, startTime, 200);
  }

  return apiSuccess(
    {
      id: session.userId,
      name: parsed.name || session.name,
      avatarUrl: parsed.avatarUrl || null,
      localFallback: true,
    },
    requestId,
    startTime,
    200
  );
}

export const PATCH = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) =>
    handleUserProfileUpdate(req, requestId, startTime),
  { rateLimit: { maxRequests: 30, windowMs: 60 * 1000 } }
);

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) =>
    handleUserProfileUpdate(req, requestId, startTime),
  { rateLimit: { maxRequests: 30, windowMs: 60 * 1000 } }
);
