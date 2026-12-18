"use client";

import React from "react";
import { SpeedInsights } from "@vercel/speed-insights/next";

type SpeedInsightsBeforeSend = NonNullable<
  React.ComponentProps<typeof SpeedInsights>["beforeSend"]
>;
type SpeedInsightsEvent = Parameters<SpeedInsightsBeforeSend>[0];

/**
 * Strips invite tokens, emails, and recipient IDs from Speed Insights URLs
 * before transmitting performance vitals so PII never reaches edge telemetry.
 */
export function sanitizeSpeedInsightsEvent(
  event: SpeedInsightsEvent
): SpeedInsightsEvent {
  try {
    const parsed = new URL(event.url, "https://coachpro-demo.vercel.app");
    const safeTab = parsed.searchParams.get("tab");
    const cleanParams = new URLSearchParams();
    if (safeTab && /^[a-z0-9_-]{1,24}$/i.test(safeTab)) {
      cleanParams.set("tab", safeTab);
    }
    const qs = cleanParams.toString();
    return {
      ...event,
      url: `${parsed.origin}${parsed.pathname}${qs ? `?${qs}` : ""}`,
    };
  } catch {
    return {
      ...event,
      url: event.url.split("?")[0] || "/",
    };
  }
}

export function VercelSpeedInsights() {
  return <SpeedInsights beforeSend={sanitizeSpeedInsightsEvent} />;
}
