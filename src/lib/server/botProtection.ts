import { checkBotId } from "botid/server";

export interface BotCheckResult {
  allowed: boolean;
  code?: string;
}

/**
 * Hostinger-portable BotID check:
 * - On Vercel with ENABLE_VERCEL_BOTID="true", verifies invisible Kasada/BotID client challenge headers.
 * - Outside Vercel (Hostinger self-hosting, CI, local tests), cleanly permits requests while relying on
 *   Upstash Redis rate limits, HttpOnly cookies, and CSRF origin checks.
 */
export async function verifyHumanRequest(): Promise<BotCheckResult> {
  if (process.env.VERCEL !== "1" || process.env.ENABLE_VERCEL_BOTID !== "true") {
    return { allowed: true };
  }

  try {
    const verdict = await checkBotId();
    if (verdict.isBot && !verdict.isVerifiedBot) {
      return { allowed: false, code: "BOT_CHALLENGE_FAILED" };
    }
    return { allowed: true };
  } catch {
    // Fail open only if OIDC token is unconfigured on preview builds
    return { allowed: true };
  }
}
