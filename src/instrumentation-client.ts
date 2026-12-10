import { initBotId } from "botid/client/core";

/**
 * Vercel BotID invisible client challenge protection on authentication & AI endpoints.
 * Automatically inert when running outside Vercel (e.g., local dev or future Hostinger VPS/Docker).
 */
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
