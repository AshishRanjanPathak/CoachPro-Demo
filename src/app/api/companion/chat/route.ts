import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { checkDistributedRateLimit, peekDistributedRateLimit } from "@/lib/rateLimit";
import { BONOBO_SYSTEM_INSTRUCTION, sanitizeAiOutput, validateGymContext } from "@/lib/aiGuardrails";
import { parseBonoboNaturalLanguage } from "@/lib/bonoboNlp";
import { DAILY_AI_REQUEST_LIMIT } from "@/lib/aiQuota";
import { getExerciseIndex } from "@/lib/exercises";
import { getMadridTodayIsoDate } from "@/lib/coachSchedule";
import { bonoboChatPatchSchema } from "@/lib/schemas";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import {
  appendBonoboChatTurnToPostgres,
  countBonoboUserMessagesTodayInPostgres,
  fetchBonoboChatHistoryFromPostgres,
  updateBonoboChatMessageStatusInPostgres,
} from "@/lib/server/repositories/postgresDataRepository";

const companionChatSchema = z.object({
  message: z.string().trim().min(1, "Message is required").max(800, "Message exceeds 800 characters"),
  locale: z.enum(["en", "es"]).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "model", "assistant"]),
        text: z.string().max(800),
      })
    )
    .max(6)
    .optional(),
});

export const GET = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required to access Bonobo AI.",
        "UNAUTHENTICATED",
        401,
        requestId,
        null,
        startTime
      );
    }

    const todayIso = getMadridTodayIsoDate();
    const dailyQuotaKey = `ai_daily_${session.userId}_${todayIso}`;
    const [peeked, messages, dbUsedToday] = await Promise.all([
      peekDistributedRateLimit(dailyQuotaKey, {
        maxRequests: DAILY_AI_REQUEST_LIMIT,
        windowMs: 24 * 60 * 60 * 1000,
      }),
      isDatabaseConfigured()
        ? fetchBonoboChatHistoryFromPostgres(session, 60).catch((err) => {
            console.error("[BonoboChat GET] Failed to fetch history:", err);
            return [];
          })
        : Promise.resolve([]),
      isDatabaseConfigured()
        ? countBonoboUserMessagesTodayInPostgres(session, todayIso).catch((err) => {
            console.error("[BonoboChat GET] Failed to count daily quota:", err);
            return 0;
          })
        : Promise.resolve(0),
    ]);

    const redisUsedToday = Math.max(0, DAILY_AI_REQUEST_LIMIT - peeked.remaining);
    const durableUsedToday = Math.max(dbUsedToday, redisUsedToday);
    const remaining = Math.max(0, DAILY_AI_REQUEST_LIMIT - durableUsedToday);

    return apiSuccess(
      {
        messages,
        quota: {
          remaining,
          limit: DAILY_AI_REQUEST_LIMIT,
        },
      },
      requestId,
      startTime,
      200
    );
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required to access Bonobo AI.",
        "UNAUTHENTICATED",
        401,
        requestId,
        null,
        startTime
      );
    }

    const json = await req.json();
    const { message, locale, history } = companionChatSchema.parse(json);
    const activeLocale = locale || session.locale || "en";

    // Enforce GDPR Art. 18 (Restriction of Processing) & Art. 21 (Object to AI Processing)
    const { getUserGdprPreferences } = await import("@/lib/server/authVault");
    const gdprPrefs = await getUserGdprPreferences(session);
    if (gdprPrefs.processingRestricted || gdprPrefs.aiOptOut) {
      return apiError(
        gdprPrefs.processingRestricted
          ? "Data processing is currently restricted under GDPR Article 18. Disable restriction in Privacy Settings to resume Bonobo AI."
          : "Bonobo AI processing is opted out under GDPR Article 21. Re-enable AI assistance in Privacy Settings to continue.",
        gdprPrefs.processingRestricted ? "GDPR_PROCESSING_RESTRICTED" : "GDPR_AI_OPT_OUT",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const todayIso = getMadridTodayIsoDate();
    const dailyQuotaKey = `ai_daily_${session.userId}_${todayIso}`;
    const dbUsedBefore = isDatabaseConfigured()
      ? await countBonoboUserMessagesTodayInPostgres(session, todayIso).catch((err) => {
          console.error("[BonoboChat POST] Daily quota count failed:", err);
          return 0;
        })
      : 0;

    if (dbUsedBefore >= DAILY_AI_REQUEST_LIMIT) {
      return apiError(
        `Daily AI limit reached (${DAILY_AI_REQUEST_LIMIT}/${DAILY_AI_REQUEST_LIMIT}). Your quota resets tomorrow. Rest up! 🍌`,
        "DAILY_LIMIT_EXCEEDED",
        429,
        requestId,
        { remaining: 0, limit: DAILY_AI_REQUEST_LIMIT },
        startTime
      );
    }

    const dailyLimit = await checkDistributedRateLimit(dailyQuotaKey, {
      maxRequests: DAILY_AI_REQUEST_LIMIT,
      windowMs: 24 * 60 * 60 * 1000,
    });

    if (!dailyLimit.success) {
      return apiError(
        `Daily AI limit reached (${DAILY_AI_REQUEST_LIMIT}/${DAILY_AI_REQUEST_LIMIT}). Your quota resets tomorrow. Rest up! 🍌`,
        "DAILY_LIMIT_EXCEEDED",
        429,
        requestId,
        { remaining: 0, limit: DAILY_AI_REQUEST_LIMIT },
        startTime
      );
    }

    const guardrail = validateGymContext(message);
    if (!guardrail.isAllowed) {
      const safeRedirect =
        guardrail.cannedRedirect ||
        "Let's keep our chat focused on your training, recovery, and nutrition!";
      let persisted: { userMessageId: string; replyMessageId: string } | null = null;
      if (isDatabaseConfigured()) {
        try {
          persisted = await appendBonoboChatTurnToPostgres({
            session,
            userText: message,
            bonoboReply: safeRedirect,
            nlpResult: null,
            source: "guardrail_intercept",
          });
        } catch (err) {
          console.error("[BonoboChat POST] Guardrail persistence failed:", err);
          return apiError(
            "Unable to save chat turn right now. Please try again.",
            "CHAT_PERSISTENCE_FAILED",
            503,
            requestId,
            undefined,
            startTime
          );
        }
      }

      const redisUsedAfter = Math.max(0, DAILY_AI_REQUEST_LIMIT - dailyLimit.remaining);
      const durableUsedAfter = isDatabaseConfigured()
        ? Math.max(dbUsedBefore + (persisted ? 1 : 0), redisUsedAfter)
        : redisUsedAfter;

      return apiSuccess(
        {
          reply: safeRedirect,
          intent: "out_of_context",
          quota: {
            remaining: Math.max(0, DAILY_AI_REQUEST_LIMIT - durableUsedAfter),
            limit: DAILY_AI_REQUEST_LIMIT,
          },
          structuredAction: null,
          source: "guardrail_intercept",
          userMessageId: persisted?.userMessageId,
          replyMessageId: persisted?.replyMessageId,
        },
        requestId,
        startTime
      );
    }

    const exercisesCatalog = getExerciseIndex();
    const structuredNlp = parseBonoboNaturalLanguage(message, exercisesCatalog, activeLocale);

    const serverGeminiKey = process.env.GEMINI_API_KEY?.trim();

    let aiReply = "";
    let source: "gemini_api" | "local_nlp" = "local_nlp";

    if (serverGeminiKey && serverGeminiKey.length > 10) {
      try {
        const ai = new GoogleGenAI({ apiKey: serverGeminiKey });
        const contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }> = [];

        if (history && Array.isArray(history)) {
          for (const item of history.slice(-6)) {
            const role = item.role === "assistant" || item.role === "model" ? "model" : "user";
            contents.push({
              role,
              parts: [{ text: item.text }],
            });
          }
        }

        // GDPR minimization: NEVER forward full athlete names, emails, or clinical identity to external LLM APIs
        const portalRoleTag = session.role === "coach" ? "HeadCoach" : "Athlete";
        contents.push({
          role: "user",
          parts: [{ text: `[Role: ${portalRoleTag} | Lang: ${activeLocale}] ${message}` }],
        });

        const candidateModels = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"];
        let lastErr: Error | null = null;

        for (const model of candidateModels) {
          try {
            const response = await ai.models.generateContent({
              model,
              contents,
              config: {
                systemInstruction: BONOBO_SYSTEM_INSTRUCTION,
                temperature: 0.5,
                maxOutputTokens: 250,
              },
            });

            if (response.text) {
              aiReply = response.text.trim();
              source = "gemini_api";
              break;
            }
          } catch (mErr: unknown) {
            lastErr = mErr instanceof Error ? mErr : new Error(String(mErr));
          }
        }

        if (!aiReply && lastErr) {
          console.warn("[Gemini API] Falling back to local NLP:", lastErr.message);
        }
      } catch (apiErr) {
        console.warn(
          "[Gemini API] Client failure:",
          apiErr instanceof Error ? apiErr.message : "unknown"
        );
      }
    }

    if (!aiReply) {
      aiReply = structuredNlp.chatResponse || structuredNlp.summary;
      source = "local_nlp";
    }

    aiReply = sanitizeAiOutput(aiReply) || "Let's stay focused on your training and recovery!";

    let persisted: { userMessageId: string; replyMessageId: string } | null = null;
    if (isDatabaseConfigured()) {
      try {
        persisted = await appendBonoboChatTurnToPostgres({
          session,
          userText: message,
          bonoboReply: aiReply,
          nlpResult: structuredNlp as unknown as Record<string, unknown>,
          source,
        });
      } catch (persistErr) {
        console.error("[BonoboChat POST] Chat turn persistence failed:", persistErr);
        return apiError(
          "Unable to save chat turn right now. Please try again.",
          "CHAT_PERSISTENCE_FAILED",
          503,
          requestId,
          undefined,
          startTime
        );
      }

      if (!persisted) {
        console.error("[BonoboChat POST] Could not resolve PostgreSQL user UUID for session", {
          userId: session.userId,
          role: session.role,
        });
        return apiError(
          "Account persistence record unavailable. Please sign out and sign back in.",
          "CHAT_PERSISTENCE_USER_MISSING",
          503,
          requestId,
          undefined,
          startTime
        );
      }
    }

    const redisUsedAfter = Math.max(0, DAILY_AI_REQUEST_LIMIT - dailyLimit.remaining);
    const durableUsedAfter = isDatabaseConfigured()
      ? Math.max(dbUsedBefore + (persisted ? 1 : 0), redisUsedAfter)
      : redisUsedAfter;

    return apiSuccess(
      {
        reply: aiReply,
        intent: structuredNlp.intent,
        structuredAction: structuredNlp,
        quota: {
          remaining: Math.max(0, DAILY_AI_REQUEST_LIMIT - durableUsedAfter),
          limit: DAILY_AI_REQUEST_LIMIT,
        },
        source,
        userMessageId: persisted?.userMessageId,
        replyMessageId: persisted?.replyMessageId,
      },
      requestId,
      startTime
    );
  },
  {
    rateLimit: { maxRequests: 15, windowMs: 60 * 1000 },
  }
);

export const PATCH = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required to access Bonobo AI.",
        "UNAUTHENTICATED",
        401,
        requestId,
        null,
        startTime
      );
    }

    const json = await req.json();
    const parsed = bonoboChatPatchSchema.parse(json);

    if (isDatabaseConfigured()) {
      const updated = await updateBonoboChatMessageStatusInPostgres({
        session,
        messageId: parsed.messageId,
        confirmed: parsed.confirmed,
        rejected: parsed.rejected,
      });
      return apiSuccess({ updated }, requestId, startTime, 200);
    }

    return apiSuccess({ updated: true, localFallback: true }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);
