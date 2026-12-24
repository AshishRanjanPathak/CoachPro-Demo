import { NextRequest } from "next/server";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { chatMessageInputSchema, markMessagesReadInputSchema } from "@/lib/schemas";
import { canAccessAthleteData } from "@/lib/server/apiGuards";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import {
  deleteChatMessageInPostgres,
  fetchChatMessagesFromPostgres,
  markChatMessagesReadInPostgres,
  persistChatMessageToPostgres,
} from "@/lib/server/repositories/postgresDataRepository";

const deleteMessageSchema = z.object({
  messageId: z.string().trim().min(1).max(120),
});

export const GET = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (isDatabaseConfigured()) {
      const messages = await fetchChatMessagesFromPostgres(session);
      return apiSuccess({ messages }, requestId, startTime, 200);
    }

    return apiSuccess({ messages: [], localFallback: true }, requestId, startTime, 200);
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

    const json = await req.json();
    const parsed = chatMessageInputSchema.parse(json);
    const targetId = parsed.athleteId || parsed.recipientId;

    if (session.role !== "coach" && !canAccessAthleteData(session, session.athleteId || session.userId)) {
      return apiError("Forbidden: messaging unavailable for this role.", "FORBIDDEN", 403, requestId, undefined, startTime);
    }

    if (isDatabaseConfigured()) {
      const saved = await persistChatMessageToPostgres({
        session,
        requestedAthleteId: targetId,
        content: parsed.content,
        isNudge: parsed.isNudge,
      });
      if (!saved) {
        return apiError(
          "Target chat thread not found.",
          "THREAD_NOT_FOUND",
          404,
          requestId,
          undefined,
          startTime
        );
      }
      return apiSuccess(saved, requestId, startTime, 201);
    }

    return apiSuccess(
      {
        id: `msg-${Date.now()}`,
        content: parsed.content,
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

export const PATCH = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json().catch(() => ({}));
    const parsed = markMessagesReadInputSchema.parse(json);

    if (session.role !== "coach" && !canAccessAthleteData(session, session.athleteId || session.userId)) {
      return apiError("Forbidden: messaging unavailable for this role.", "FORBIDDEN", 403, requestId, undefined, startTime);
    }

    if (isDatabaseConfigured()) {
      const updatedCount = await markChatMessagesReadInPostgres({
        session,
        athleteId: session.role === "coach" ? parsed.athleteId : undefined,
      });
      return apiSuccess({ updatedCount }, requestId, startTime, 200);
    }

    return apiSuccess({ updatedCount: 0, localFallback: true }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 90, windowMs: 60 * 1000 },
  }
);

export const DELETE = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    const json = await req.json().catch(() => ({}));
    const parsed = deleteMessageSchema.parse(json);

    if (isDatabaseConfigured()) {
      const res = await deleteChatMessageInPostgres({
        session,
        messageId: parsed.messageId,
      });
      if (!res.deleted) {
        return apiError(
          "Message not found or you do not have permission to delete it.",
          "MESSAGE_DELETE_FORBIDDEN",
          404,
          requestId,
          undefined,
          startTime
        );
      }
      return apiSuccess(res, requestId, startTime, 200);
    }

    return apiSuccess(
      { deleted: true, deletedId: parsed.messageId, localFallback: true },
      requestId,
      startTime,
      200
    );
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);
