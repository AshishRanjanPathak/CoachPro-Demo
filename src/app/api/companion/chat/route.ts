import { NextRequest } from "next/server";
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { checkDistributedRateLimit } from "@/lib/rateLimit";
import { BONOBO_SYSTEM_INSTRUCTION, validateGymContext } from "@/lib/aiGuardrails";
import { parseBonoboNaturalLanguage } from "@/lib/bonoboNlp";
import { DAILY_AI_REQUEST_LIMIT } from "@/lib/aiQuota";
import { getExerciseIndex } from "@/lib/exercises";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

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

    // 1. Distributed 24h per-user quota keyed strictly by verified session.userId (ignores client-spoofed IDs)
    const todayUtc = new Date().toISOString().slice(0, 10);
    const dailyQuotaKey = `ai_daily_${session.userId}_${todayUtc}`;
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

    // 2. Pre-flight Gym & Prompt-Injection Guardrail (blocks spam/injection locally at 0 LLM cost)
    const guardrail = validateGymContext(message);
    if (!guardrail.isAllowed) {
      return apiSuccess(
        {
          reply: guardrail.cannedRedirect,
          intent: "out_of_context",
          quota: {
            remaining: dailyLimit.remaining,
            limit: DAILY_AI_REQUEST_LIMIT,
          },
          structuredAction: null,
          source: "guardrail_intercept",
        },
        requestId,
        startTime
      );
    }

    // 3. Domain exercise mapping + deterministic workout/injury fallback parser
    const exercisesCatalog = getExerciseIndex();
    const structuredNlp = parseBonoboNaturalLanguage(message, exercisesCatalog, activeLocale);

    // 4. Strictly server-only GEMINI_API_KEY (client keys / x-gemini-api-key headers are ignored)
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

    return apiSuccess(
      {
        reply: aiReply,
        intent: structuredNlp.intent,
        structuredAction: structuredNlp,
        quota: {
          remaining: dailyLimit.remaining,
          limit: DAILY_AI_REQUEST_LIMIT,
        },
        source,
      },
      requestId,
      startTime
    );
  },
  {
    rateLimit: { maxRequests: 10, windowMs: 60 * 1000 },
    botProtection: true,
  }
);
