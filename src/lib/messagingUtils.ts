import type { AthleteProfile, Message } from "@/types";

export interface CoachThreadSummary {
  athlete: AthleteProfile;
  unreadCount: number;
  latestMessage: Message | null;
  latestIndex: number;
}

/**
 * Parses our normalized Postgres/local timestamp string ("YYYY-MM-DD HH:mm" or ISO)
 * into epoch milliseconds for reliable cross-thread ordering.
 */
function parseThreadTimestampMs(timestamp?: string): number {
  if (!timestamp) return 0;
  const isoCandidate = timestamp.includes("T")
    ? timestamp
    : `${timestamp.replace(" ", "T")}Z`;
  const parsed = Date.parse(isoCandidate);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Aggregates Coach <-> Athlete threads with unread counts and latest message
 * previews, sorting unread threads first, then active threads by recency, and
 * finally inactive roster threads in their original order.
 */
export function buildCoachThreadSummaries(
  athletes: AthleteProfile[] = [],
  messages: Message[] = [],
  coachUserId?: string
): CoachThreadSummary[] {
  const safeMessages = Array.isArray(messages) ? messages : [];

  const summaries: Array<CoachThreadSummary & { originalIndex: number; latestTimestampMs: number }> =
    athletes.map((athlete, originalIndex) => {
      let unreadCount = 0;
      let latestMessage: Message | null = null;
      let latestIndex = -1;

      for (let i = 0; i < safeMessages.length; i += 1) {
        const msg = safeMessages[i];
        const belongsToThread = coachUserId
          ? (msg.senderId === athlete.id && msg.recipientId === coachUserId) ||
            (msg.senderId === coachUserId && msg.recipientId === athlete.id)
          : msg.senderId === athlete.id || msg.recipientId === athlete.id;

        if (!belongsToThread) continue;

        if (!msg.isRead && (!coachUserId || msg.recipientId === coachUserId) && msg.senderId === athlete.id) {
          unreadCount += 1;
        }
        latestMessage = msg;
        latestIndex = i;
      }

      return {
        athlete,
        unreadCount,
        latestMessage,
        latestIndex,
        originalIndex,
        latestTimestampMs: parseThreadTimestampMs(latestMessage?.timestamp),
      };
    });

  summaries.sort((a, b) => {
    const aHasUnread = a.unreadCount > 0 ? 1 : 0;
    const bHasUnread = b.unreadCount > 0 ? 1 : 0;
    if (bHasUnread !== aHasUnread) return bHasUnread - aHasUnread;

    const aHasMessage = a.latestMessage ? 1 : 0;
    const bHasMessage = b.latestMessage ? 1 : 0;
    if (bHasMessage !== aHasMessage) return bHasMessage - aHasMessage;

    if (b.latestTimestampMs !== a.latestTimestampMs) {
      return b.latestTimestampMs - a.latestTimestampMs;
    }

    if (b.latestIndex !== a.latestIndex) {
      return b.latestIndex - a.latestIndex;
    }

    return a.originalIndex - b.originalIndex;
  });

  return summaries.map(({ athlete, unreadCount, latestMessage, latestIndex }) => ({
    athlete,
    unreadCount,
    latestMessage,
    latestIndex,
  }));
}

/**
 * Formats the single-line thread preview shown below an athlete's name in Coach Chat.
 */
export function formatThreadPreview(
  latestMessage: Message | null,
  fallbackText: string,
  coachUserId: string | undefined,
  isEs: boolean
): string {
  if (!latestMessage) return fallbackText;
  const sentByCoach =
    latestMessage.senderRole === "coach" ||
    (Boolean(coachUserId) && latestMessage.senderId === coachUserId);
  return sentByCoach
    ? `${isEs ? "Tú" : "You"}: ${latestMessage.content}`
    : latestMessage.content;
}

/**
 * Routes an athlete tapping the Coach nav tab directly into the Coach Chat subtab
 * whenever they have unread messages from Coach Emilio.
 */
export function shouldDeepLinkAthleteToChat(
  requestedTab: string,
  role: string,
  unreadMessages: number
): boolean {
  return role === "athlete" && requestedTab === "coach" && unreadMessages > 0;
}
