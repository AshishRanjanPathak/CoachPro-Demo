"use client";

import { useEffect, useState } from "react";
import { loadAccountPreferences, saveAccountPreferences } from "@/lib/accountSecurity";

type WeightUnitUpdater = "kg" | "lbs" | ((prev: "kg" | "lbs") => "kg" | "lbs");

/**
 * Reactive hook keeping athlete weight display unit (`kg` | `lbs`) synchronized across
 * dashboard cards, profile measurements, workout logger, and progress charts.
 */
export function useWeightUnit(userId?: string): ["kg" | "lbs", (next: WeightUnitUpdater) => void] {
  const safeId = userId || "guest";
  const [unit, setUnit] = useState<"kg" | "lbs">(() => loadAccountPreferences(safeId).weightUnit);
  const [trackedId, setTrackedId] = useState(safeId);

  if (trackedId !== safeId) {
    setTrackedId(safeId);
    setUnit(loadAccountPreferences(safeId).weightUnit);
  }

  useEffect(() => {
    const onPrefsUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ userId?: string; prefs?: { weightUnit?: "kg" | "lbs" } }>).detail;
      if (!detail?.userId || detail.userId === safeId) {
        setUnit(detail?.prefs?.weightUnit || loadAccountPreferences(safeId).weightUnit);
      }
    };
    window.addEventListener("coachpro_prefs_updated", onPrefsUpdated);
    return () => window.removeEventListener("coachpro_prefs_updated", onPrefsUpdated);
  }, [safeId]);

  const updateUnit = (next: WeightUnitUpdater) => {
    setUnit((prev) => {
      const resolved = typeof next === "function" ? next(prev) : next;
      if (safeId !== "guest") {
        const current = loadAccountPreferences(safeId);
        saveAccountPreferences(safeId, { ...current, weightUnit: resolved });
      }
      return resolved;
    });
  };

  return [unit, updateUnit];
}
