import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { coachNoteInputSchema } from "@/lib/schemas";
import { sanitizeAiOutput } from "@/lib/aiGuardrails";
import { isCoachEmilio } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import { persistCoachNoteToPostgres } from "@/lib/server/repositories/postgresDataRepository";

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (!isCoachEmilio(session)) {
      return apiError(
        "Restricted: only Coach Emilio Pazos can record coaching notes.",
        "COACH_EMILIO_ONLY",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const parsed = coachNoteInputSchema.parse(json);
    const sanitizedContent = sanitizeAiOutput(parsed.content) || parsed.content.trim();

    if (isDatabaseConfigured()) {
      const saved = await persistCoachNoteToPostgres({
        session,
        athleteId: parsed.athleteId,
        content: sanitizedContent,
        isPrivate: parsed.isPrivate,
      });
      if (!saved) {
        return apiError("Athlete record not found.", "ATHLETE_NOT_FOUND", 404, requestId, undefined, startTime);
      }
      return apiSuccess(saved, requestId, startTime, 201);
    }

    return apiSuccess(
      {
        id: `note-${Date.now()}`,
        athleteId: parsed.athleteId,
        coachId: session.userId,
        authorName: session.name,
        content: parsed.content,
        isPrivate: parsed.isPrivate,
        createdAt: new Date().toISOString(),
        localFallback: true,
      },
      requestId,
      startTime,
      201
    );
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);
