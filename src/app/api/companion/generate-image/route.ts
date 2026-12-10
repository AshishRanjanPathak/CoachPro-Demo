import { NextRequest } from "next/server";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { generateCompanionImageWithNanoBanana } from "@/lib/geminiImageGen";
import { hasCoachEmilioAuthority } from "@/lib/server/authCrypto";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";

const generateImageSchema = z.object({
  mood: z.enum(["welcoming", "pumped", "recovery", "celebration"]).default("welcoming"),
  prompt: z.string().trim().max(400).optional(),
});

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required.",
        "UNAUTHENTICATED",
        401,
        requestId,
        null,
        startTime
      );
    }

    const canGenerate =
      hasCoachEmilioAuthority(session) ||
      session.role === "org_admin" ||
      session.role === "platform_admin";
    if (!canGenerate) {
      return apiError(
        "Restricted: only Coach Emilio Pazos or authorized administrators can regenerate companion media.",
        "FORBIDDEN",
        403,
        requestId,
        null,
        startTime
      );
    }

    const json = await req.json();
    const { mood, prompt } = generateImageSchema.parse(json);

    const serverGeminiKey = process.env.GEMINI_API_KEY?.trim();
    if (!serverGeminiKey) {
      return apiError(
        "Server GEMINI_API_KEY is not configured in environment variables.",
        "SERVICE_UNAVAILABLE",
        503,
        requestId,
        null,
        startTime
      );
    }

    const result = await generateCompanionImageWithNanoBanana({
      mood,
      prompt,
      apiKey: serverGeminiKey,
    });

    if (!result.success) {
      return apiError(
        "Failed to generate companion image.",
        "GENERATION_FAILED",
        500,
        requestId,
        null,
        startTime
      );
    }

    return apiSuccess({ success: true, url: result.url }, requestId, startTime);
  },
  {
    rateLimit: { maxRequests: 5, windowMs: 60 * 60 * 1000 },
    botProtection: true,
  }
);
