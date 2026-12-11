import { ActiveInjuryEntry, AthleteProfile } from "@/types";

export interface NormalizedInjuryInput {
  location: string;
  view: "front" | "side" | "back";
  severity: "mild" | "moderate" | "severe";
  details: string;
}

export function severityFromIntensity(intensidad: number): "mild" | "moderate" | "severe" {
  if (intensidad >= 5) return "severe";
  if (intensidad >= 3) return "moderate";
  return "mild";
}

export function intensityFromSeverity(severity?: "mild" | "moderate" | "severe"): number {
  if (severity === "severe") return 5;
  if (severity === "moderate") return 3;
  return 2;
}

export function normalizeCheckInInjuries(input: {
  hasInjury?: boolean;
  injuryLocation?: string;
  injuryLocations?: string[];
  injuries?: Array<{
    location: string;
    view?: "front" | "side" | "back";
    severity?: "mild" | "moderate" | "severe";
    details?: string;
  }>;
  injurySeverity?: "mild" | "moderate" | "severe";
  injuryDetails?: string;
  notes?: string;
}): NormalizedInjuryInput[] {
  if (!input.hasInjury) return [];

  const fallbackSeverity = input.injurySeverity || "mild";
  const fallbackDetails = (input.injuryDetails || input.notes || "").trim();
  const seen = new Map<string, NormalizedInjuryInput>();

  const pushEntry = (
    location: string,
    view: "front" | "side" | "back" = "front",
    severity: "mild" | "moderate" | "severe" = fallbackSeverity,
    details: string = fallbackDetails
  ) => {
    const cleanLoc = location.trim();
    if (!cleanLoc) return;
    const key = cleanLoc.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, {
        location: cleanLoc.slice(0, 120),
        view,
        severity,
        details: details.slice(0, 500),
      });
    }
  };

  if (Array.isArray(input.injuries)) {
    for (const item of input.injuries) {
      pushEntry(
        item.location,
        item.view || "front",
        item.severity || fallbackSeverity,
        (item.details || fallbackDetails).trim()
      );
    }
  }

  if (Array.isArray(input.injuryLocations)) {
    for (const loc of input.injuryLocations) {
      pushEntry(loc);
    }
  }

  if (input.injuryLocation && seen.size === 0) {
    for (const part of input.injuryLocation.split(/[•,;]+/)) {
      pushEntry(part);
    }
  }

  return Array.from(seen.values());
}

export function summarizeActiveInjuries(
  entries: ActiveInjuryEntry[]
): NonNullable<AthleteProfile["injuryStatus"]> {
  if (!entries || entries.length === 0) {
    return {
      hasInjury: false,
      injuryLocation: "None",
      severity: "mild",
      details: "",
      flaggedAt: "",
    };
  }

  const rank: Record<"mild" | "moderate" | "severe", number> = {
    mild: 1,
    moderate: 2,
    severe: 3,
  };
  let topSeverity: "mild" | "moderate" | "severe" = "mild";
  for (const e of entries) {
    if (rank[e.severity] > rank[topSeverity]) topSeverity = e.severity;
  }

  const firstDetails = entries.find((e) => Boolean(e.details?.trim()))?.details || "";
  return {
    hasInjury: true,
    injuryLocation: entries.map((e) => e.location).join(" • "),
    severity: topSeverity,
    details: firstDetails,
    flaggedAt: entries[0]?.flaggedAt || new Date().toISOString().slice(0, 10),
  };
}
