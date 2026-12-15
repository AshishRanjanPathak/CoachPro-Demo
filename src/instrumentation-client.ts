import { initBotId } from "botid/client/core";

const isLocalHost =
  typeof window !== "undefined" &&
  (window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "[::1]");

/**
 * Vercel BotID invisible client challenge protection on authentication & AI endpoints.
 * Automatically inert outside Vercel deployments (e.g., local `next start`, CI, Hostinger VPS/Docker)
 * because Vercel's edge proxy is required to serve BotID's client challenge script.
 */
if (process.env.NEXT_PUBLIC_IS_VERCEL === "true" && !isLocalHost) {
  initBotId({
    protect: [
      { path: "/api/auth/login", method: "POST" },
      { path: "/api/invites/verify", method: "POST" },
      { path: "/api/invites/activate", method: "POST" },
      { path: "/api/companion/chat", method: "POST" },
      { path: "/api/companion/generate-image", method: "POST" },
      { path: "/api/gdpr/account", method: "DELETE" },
    ],
  });
}
