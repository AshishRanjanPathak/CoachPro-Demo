"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { hasAthleteCheckedInToday, resolveActiveAthlete } from "@/lib/store";
import {
  AnatomyHotspot,
  findAnatomyHotspot,
} from "@/lib/anatomyHotspots";
import { getTodayIsoDate } from "@/lib/coachSchedule";
import { useLanguage } from "@/lib/i18n";
import { soundController } from "@/lib/audio";
import { clearFormDraft, readFormDraft, writeFormDraft } from "@/lib/formDraft";
import { AnatomyPainSelector } from "@/components/athlete/AnatomyPainSelector";
import { Switch } from "@/components/ui/switch";
import {
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  HeartPulse,
  Shield,
  X,
} from "lucide-react";
import type { ActiveInjuryEntry } from "@/types";

interface RecoveryInjuryCardProps {
  onSubmitted?: () => void;
}

export function RecoveryInjuryCard({ onSubmitted }: RecoveryInjuryCardProps = {}) {
  const { state, addCheckIn, resolveInjury, currentUser } = useAuth();
  const { isEs, tx } = useLanguage();
  const currentAthlete = resolveActiveAthlete(state, currentUser?.id);

  const activeInjuriesList: ActiveInjuryEntry[] = useMemo(() => {
    if (currentAthlete?.activeInjuries && currentAthlete.activeInjuries.length > 0) {
      return currentAthlete.activeInjuries;
    }
    if (
      currentAthlete?.injuryStatus?.hasInjury &&
      currentAthlete.injuryStatus.injuryLocation &&
      currentAthlete.injuryStatus.injuryLocation !== "None"
    ) {
      return currentAthlete.injuryStatus.injuryLocation
        .split(/[•,;]+/)
        .map((loc, idx) => ({
          id: `inj-legacy-${idx}`,
          location: loc.trim(),
          severity: currentAthlete.injuryStatus?.severity || "mild",
          details: currentAthlete.injuryStatus?.details,
          flaggedAt: currentAthlete.injuryStatus?.flaggedAt || "",
        }))
        .filter((e) => e.location.length > 0);
    }
    return [];
  }, [currentAthlete]);

  const [soreness, setSoreness] = useState<number>(3);
  const [fatigue, setFatigue] = useState<"low" | "moderate" | "high" | "severe">(
    currentAthlete?.fatigueLevel || "moderate"
  );
  const [sleep, setSleep] = useState<number>(7.5);
  const [hasInjury, setHasInjury] = useState<boolean>(false);
  const [showBodyMap, setShowBodyMap] = useState<boolean>(true);
  const [selectedHotspots, setSelectedHotspots] = useState<AnatomyHotspot[]>([]);
  const [injurySeverity, setInjurySeverity] = useState<"mild" | "moderate" | "severe">(
    currentAthlete?.injuryStatus?.severity || "mild"
  );
  const [notes, setNotes] = useState<string>("");
  const [submitted, setSubmitted] = useState<boolean>(false);
  const [recoveringId, setRecoveringId] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const draftKey = `coachpro_draft_recovery_${currentUser.id}_${todayIso}`;
  const draftHydratedRef = useRef(false);
  const hasCheckedInToday = hasAthleteCheckedInToday(
    state.checkIns,
    currentUser.id,
    currentAthlete?.id,
    todayIso
  );
  const latestSavedCheckIn = (state.checkIns || [])
    .filter(
      (c) =>
        c.athleteId === currentUser.id ||
        (currentAthlete?.id ? c.athleteId === currentAthlete.id : false) ||
        (state.athletes?.length === 1 && currentUser.role === "athlete")
    )
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""))[0] || null;

  useEffect(() => {
    const saved = readFormDraft<{
      soreness?: number;
      fatigue?: "low" | "moderate" | "high" | "severe";
      sleep?: number;
      hasInjury?: boolean;
      injurySeverity?: "mild" | "moderate" | "severe";
      selectedHotspots?: AnatomyHotspot[];
      notes?: string;
    }>(draftKey);
    if (saved) {
      if (typeof saved.soreness === "number") setSoreness(saved.soreness);
      if (saved.fatigue) setFatigue(saved.fatigue);
      if (typeof saved.sleep === "number") setSleep(saved.sleep);
      if (typeof saved.hasInjury === "boolean") setHasInjury(saved.hasInjury);
      if (saved.injurySeverity) setInjurySeverity(saved.injurySeverity);
      if (Array.isArray(saved.selectedHotspots)) setSelectedHotspots(saved.selectedHotspots);
      if (typeof saved.notes === "string") setNotes(saved.notes);
    }
    draftHydratedRef.current = true;
  }, [draftKey]);

  useEffect(() => {
    if (!draftHydratedRef.current || submitted) return;
    writeFormDraft(draftKey, {
      soreness,
      fatigue,
      sleep,
      hasInjury,
      injurySeverity,
      selectedHotspots,
      notes,
    });
  }, [draftKey, submitted, soreness, fatigue, sleep, hasInjury, injurySeverity, selectedHotspots, notes]);

  const handleToggleHotspot = (spot: AnatomyHotspot) => {
    setSelectedHotspots((prev) => {
      const exists = prev.some((s) => s.id === spot.id);
      const next = exists ? prev.filter((s) => s.id !== spot.id) : [...prev, spot];
      setHasInjury(next.length > 0);
      return next;
    });
    soundController.playPop();
  };

  const handleRemoveHotspot = (spotId: string) => {
    setSelectedHotspots((prev) => {
      const next = prev.filter((s) => s.id !== spotId);
      setHasInjury(next.length > 0);
      return next;
    });
  };

  const handleMarkRecovered = async (entry: ActiveInjuryEntry) => {
    setRecoveringId(entry.id);
    await resolveInjury({
      injuryId: entry.id,
      injuryLocation: entry.location,
    });
    soundController.playChime();
    setRecoveringId(null);
    const displayLoc = (() => {
      const matched = findAnatomyHotspot(entry.location);
      const isExact = matched.label.toLowerCase() === entry.location.toLowerCase();
      return isExact && isEs ? matched.labelEs : entry.location;
    })();
    setRecoveryNotice(
      tx(
        `${displayLoc} marked as recovered & synced with Coach Emilio.`,
        `${displayLoc} marcada como recuperada y sincronizada con Emilio.`
      )
    );
    window.setTimeout(() => setRecoveryNotice(null), 3200);
  };

  const handleMarkAllRecovered = async () => {
    setRecoveringId("__all__");
    await resolveInjury({ recoverAll: true });
    soundController.playChime();
    setRecoveringId(null);
    setRecoveryNotice(
      tx(
        "All active injuries cleared as recovered!",
        "¡Todas las molestias marcadas como recuperadas!"
      )
    );
    window.setTimeout(() => setRecoveryNotice(null), 3200);
  };

  const adjustSleep = (delta: number) => {
    setSleep((prev) => {
      const next = Math.round((prev + delta) * 2) / 2;
      return Math.max(3, Math.min(12, next));
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitted) return;
    const fatiguePenalty =
      fatigue === "severe" ? 3 : fatigue === "high" ? 2 : fatigue === "moderate" ? 1 : 0;
    const injuryPenalty = hasInjury && injurySeverity === "severe" ? 2 : hasInjury ? 1 : 0;
    const computedReadiness = Math.max(1, Math.min(10, 10 - soreness - fatiguePenalty - injuryPenalty));

    const cleanNotes = notes.trim();
    const chosenSpots = hasInjury ? selectedHotspots : [];
    const injuriesPayload =
      hasInjury && chosenSpots.length > 0
        ? chosenSpots.map((spot) => ({
            location: spot.label,
            view: spot.view,
            severity: injurySeverity,
            details: cleanNotes || undefined,
          }))
        : hasInjury
          ? [
              {
                location: cleanNotes ? cleanNotes.slice(0, 60) : "General pain",
                view: "front" as const,
                severity: injurySeverity,
                details: cleanNotes || undefined,
              },
            ]
          : [];

    const summaryLoc =
      injuriesPayload.length > 0
        ? injuriesPayload.map((i) => i.location).join(" • ")
        : undefined;

    addCheckIn({
      readinessScore: computedReadiness,
      sorenessScore: soreness,
      fatigueLevel: fatigue,
      sleepHours: sleep,
      hasInjury,
      injuryLocation: summaryLoc,
      injuryLocations: injuriesPayload.map((i) => i.location),
      injuries: injuriesPayload,
      injurySeverity: hasInjury ? injurySeverity : undefined,
      injuryNotes: hasInjury
        ? cleanNotes || `Pain reported at ${summaryLoc}`
        : undefined,
      notes: cleanNotes || "Daily readiness check-in completed",
    });

    if (hasInjury) {
      setSelectedHotspots([]);
      setHasInjury(false);
    }
    setNotes("");
    clearFormDraft(draftKey);
    soundController.playChime();
    setSubmitted(true);
    onSubmitted?.();
    window.setTimeout(() => {
      setSubmitted(false);
    }, 3200);
  };

  const selectedLabelList = selectedHotspots.map((s) => (isEs ? s.labelEs : s.label));
  const displayPartName =
    selectedLabelList.length > 0
      ? selectedLabelList.join(" • ")
      : tx("Tap 1+ areas on map", "Toca 1+ zonas en el mapa");
  const surroundingText = Array.from(
    new Set(
      selectedHotspots.flatMap((s) => (isEs ? s.surroundingEs : s.surrounding))
    )
  )
    .filter((name) => !selectedLabelList.includes(name))
    .slice(0, 6)
    .join(", ");

  return (
    <div className="space-y-4">
      {recoveryNotice && (
        <div
          role="status"
          aria-live="polite"
          className="px-3.5 py-2.5 rounded-xl border border-[#4ae176]/40 bg-[#4ae176]/15 text-[#4ae176] text-xs font-bold flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{recoveryNotice}</span>
        </div>
      )}

      {/* Existing Active Injuries List + 1-Tap Mark Recovered */}
      {activeInjuriesList.length > 0 && (
        <div
          className="p-3.5 sm:p-4 rounded-xl border border-[#ffb95f]/40 bg-[#ffb95f]/10 space-y-3"
          role="region"
          aria-label={tx("Active injuries with recovery controls", "Molestias activas y recuperación")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-[#ffb95f] shrink-0" aria-hidden="true" />
              <span className="font-bold text-foreground text-xs sm:text-sm">
                {tx(
                  `Active Injuries (${activeInjuriesList.length})`,
                  `Molestias Activas (${activeInjuriesList.length})`
                )}
              </span>
            </div>
            {activeInjuriesList.length >= 2 && (
              <button
                type="button"
                disabled={recoveringId === "__all__"}
                onClick={handleMarkAllRecovered}
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#00b954]/15 dark:bg-[#00b954]/20 border border-[#00b954]/40 dark:border-[#4ae176]/40 text-emerald-700 dark:text-[#4ae176] hover:bg-[#00b954]/25 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
              >
                {tx("Mark All Recovered ✓", "Todas Recuperadas ✓")}
              </button>
            )}
          </div>

          <div className="space-y-2">
            {activeInjuriesList.map((inj) => {
              const matched = findAnatomyHotspot(inj.location);
              const isExactSpot = matched.label.toLowerCase() === inj.location.toLowerCase();
              const label = isExactSpot && isEs ? matched.labelEs : inj.location;
              const isBusy = recoveringId === inj.id || recoveringId === "__all__";

              return (
                <div
                  key={inj.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background/70 border border-border px-3 py-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-foreground">{label}</span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-[#ffb95f] text-[10px] font-semibold uppercase">
                        {inj.severity}
                      </span>
                    </div>
                    {inj.details && (
                      <p className="text-[11px] text-muted-foreground mt-0.5 break-words">
                        “{inj.details}”
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleMarkRecovered(inj)}
                    className="min-h-[44px] shrink-0 px-3.5 py-2 rounded-lg bg-[#4ae176] hover:bg-[#5ce885] text-[#003915] font-bold text-xs flex items-center gap-1.5 active:translate-y-0.5 transition-all cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{tx("Recovered", "Recuperado")}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Morning Readiness Card (Stitch Screen 5) */}
      <section
        aria-labelledby="morning-readiness-heading"
        className="bg-card border border-border rounded-2xl p-4 sm:p-5 shadow-md space-y-6"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2
              id="morning-readiness-heading"
              className="text-lg font-extrabold tracking-tight text-foreground"
            >
              {tx("Morning Readiness", "Chequeo Matutino")}
            </h2>
            <p className="text-xs font-medium text-muted-foreground mt-0.5">
              {tx("Pre-session calibration", "Calibración pre-sesión")}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 border ${
              hasCheckedInToday
                ? "bg-[#4ae176]/15 text-[#4ae176] border-[#4ae176]/30"
                : "bg-secondary text-muted-foreground border-border"
            }`}
          >
            {hasCheckedInToday ? tx("Logged Today", "Registrado Hoy") : tx("Today", "Hoy")}
          </span>
        </div>

        {latestSavedCheckIn && (
          <div
            data-testid="latest-saved-checkin"
            className="rounded-xl border border-border bg-secondary/40 px-3.5 py-2.5 text-xs space-y-1"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-foreground">
                {tx("Last saved check-in", "Último chequeo guardado")} ({latestSavedCheckIn.date})
              </span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {latestSavedCheckIn.readinessScore}/10 • {latestSavedCheckIn.sleepHours}h • {latestSavedCheckIn.fatigueLevel}
              </span>
            </div>
            {latestSavedCheckIn.hasInjury && latestSavedCheckIn.injuryLocation && (
              <p className="text-[11px] font-semibold text-amber-700 dark:text-[#ffb95f]">
                {tx("Pain area:", "Zona de molestia:")} {latestSavedCheckIn.injuryLocation}
                {latestSavedCheckIn.injurySeverity ? ` (${latestSavedCheckIn.injurySeverity})` : ""}
              </p>
            )}
            {latestSavedCheckIn.notes && (
              <p className="text-[11px] text-muted-foreground break-words">
                {tx("Notes:", "Notas:")} “{latestSavedCheckIn.notes}”
              </p>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Fatigue Level 4-Pill Selector */}
          <div className="space-y-2" role="group" aria-label={tx("Fatigue Level", "Nivel de Fatiga")}>
            <span className="block text-xs font-semibold text-muted-foreground">
              {tx("Fatigue Level", "Nivel de Fatiga")}
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  { id: "low", en: "Low", es: "Baja" },
                  { id: "moderate", en: "Moderate", es: "Media" },
                  { id: "high", en: "High", es: "Alta" },
                  { id: "severe", en: "Severe", es: "Severa" },
                ] as const
              ).map((lvl) => {
                const isSelected = fatigue === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setFatigue(lvl.id)}
                    className={`min-h-[48px] py-2 px-1.5 rounded-lg text-xs font-semibold text-center transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-[#4ae176] focus-visible:outline-none ${
                      isSelected
                        ? "bg-[#4ae176] text-[#003915] font-bold shadow-sm"
                        : "bg-secondary text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tx(lvl.en, lvl.es)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sleep Duration Stepper + Muscle Soreness 1-5 Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Sleep Duration Stepper */}
            <div className="bg-background/60 border border-border rounded-xl p-3 space-y-2">
              <span className="block text-[11px] font-semibold text-muted-foreground">
                {tx("Sleep Duration", "Horas de Sueño")}
              </span>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => adjustSleep(-0.5)}
                  disabled={sleep <= 3}
                  aria-label={tx("Decrease sleep duration by 0.5 hours", "Reducir sueño 0.5 horas")}
                  className="min-h-[48px] w-12 rounded-lg bg-secondary border border-border text-foreground text-xs font-bold flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40 cursor-pointer"
                >
                  -0.5
                </button>
                <div className="text-center">
                  <span className="text-lg font-extrabold text-foreground tabular-nums">
                    {sleep.toFixed(1)}
                  </span>
                  <span className="text-[11px] font-semibold text-muted-foreground ml-1">
                    {tx("hrs", "h")}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => adjustSleep(0.5)}
                  disabled={sleep >= 12}
                  aria-label={tx("Increase sleep duration by 0.5 hours", "Aumentar sueño 0.5 horas")}
                  className="min-h-[48px] w-12 rounded-lg bg-secondary border border-border text-foreground text-xs font-bold flex items-center justify-center active:scale-95 transition-transform disabled:opacity-40 cursor-pointer"
                >
                  +0.5
                </button>
              </div>
            </div>

            {/* Muscle Soreness 1-5 Selector */}
            <div
              className="bg-background/60 border border-border rounded-xl p-3 space-y-2"
              role="group"
              aria-label={tx("Muscle Soreness 1 to 5", "Agujetas musculares de 1 a 5")}
            >
              <span className="block text-[11px] font-semibold text-muted-foreground">
                {tx("Muscle Soreness", "Agujetas / Dolor Muscular")}
              </span>
              <div className="flex items-center justify-between gap-1">
                {[1, 2, 3, 4, 5].map((num) => {
                  const isSelected = soreness === num;
                  return (
                    <button
                      key={num}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setSoreness(num)}
                      className={`flex-1 min-h-[48px] rounded-lg text-xs font-bold tabular-nums transition-all cursor-pointer ${
                        isSelected
                          ? "bg-[#4ae176] text-[#003915] shadow-sm"
                          : "bg-secondary text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {num}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Injury / Pain Flare-Up Toggle + Always-Accessible 3D Anatomy Body Selector */}
          <div className="bg-background/60 rounded-xl p-3.5 space-y-3.5 border border-border">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <HeartPulse className="w-5 h-5 text-[#ffb95f] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <span className="block text-sm font-bold text-foreground">
                    {tx("Injury / Pain Flare-Up", "Lesión o Dolor Muscular")}
                  </span>
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    {hasInjury
                      ? tx(
                          `Marked: ${displayPartName}`,
                          `Marcado: ${displayPartName}`
                        )
                      : tx(
                          "Tap any muscle below if something hurts",
                          "Toca cualquier músculo abajo si algo duele"
                        )}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowBodyMap((prev) => !prev)}
                  className="min-h-[44px] text-xs font-semibold px-3 py-2 rounded-lg bg-secondary border border-border text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                >
                  {showBodyMap
                    ? tx("Hide Map", "Ocultar")
                    : tx("3D Body", "Cuerpo 3D")}
                </button>
                <Switch
                  aria-label={tx("Toggle injury or pain flare-up status", "Activar reporte de dolor")}
                  checked={hasInjury}
                  onCheckedChange={(checked) => {
                    setHasInjury(checked);
                    if (checked) setShowBodyMap(true);
                  }}
                />
              </div>
            </div>

            {showBodyMap && (
              <AnatomyPainSelector
                selectedHotspotIds={hasInjury ? selectedHotspots.map((s) => s.id) : []}
                onSelectHotspot={handleToggleHotspot}
              />
            )}

            {hasInjury && (
              <div className="space-y-3.5 animate-in fade-in duration-200">
                {/* High-Contrast Pain Notification Banner */}
                <div className="bg-destructive/10 dark:bg-[#93000a]/30 border border-destructive/35 dark:border-[#ffb4ab]/45 rounded-xl p-3.5 space-y-3">
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle
                        className="w-5 h-5 text-amber-700 dark:text-[#ffb95f] shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground leading-snug">
                          {tx(
                            selectedHotspots.length > 1
                              ? `Pain Reported (${selectedHotspots.length} areas):`
                              : "Pain Reported:",
                            selectedHotspots.length > 1
                              ? `Dolor Reportado (${selectedHotspots.length} zonas):`
                              : "Dolor Reportado:"
                          )}{" "}
                          <span className="text-amber-700 dark:text-[#ffb95f] font-bold">{displayPartName}</span>
                        </p>
                        {selectedHotspots.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {selectedHotspots.map((spot) => (
                              <span
                                key={spot.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-800 dark:text-[#ffb95f] border border-amber-500/35 dark:border-[#ffb95f]/35"
                              >
                                {isEs ? spot.labelEs : spot.label}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveHotspot(spot.id)}
                                  aria-label={tx(
                                    `Remove ${spot.label}`,
                                    `Quitar ${spot.labelEs}`
                                  )}
                                  className="ml-0.5 -mr-1 min-h-[24px] min-w-[24px] rounded-full text-[#ffb95f]/80 hover:text-white hover:bg-amber-500/20 leading-none cursor-pointer inline-flex items-center justify-center"
                                >
                                  <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                        {surroundingText && (
                          <p className="text-[11px] text-muted-foreground mt-1.5 leading-snug">
                            {tx("Surrounding area:", "Zonas cercanas:")} {surroundingText}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedHotspots([]);
                        setHasInjury(false);
                      }}
                      className="shrink-0 min-h-[44px] inline-flex items-center text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-secondary/90 border border-border text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {tx("Clear all", "Quitar todo")}
                    </button>
                  </div>

                  {/* 3-Pill Severity Selector */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-semibold text-muted-foreground">
                      {tx("How does it feel?", "¿Cómo se siente?")}
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "mild", en: "Mild", es: "Leve" },
                          { id: "moderate", en: "Moderate", es: "Moderado" },
                          { id: "severe", en: "Severe", es: "Severo" },
                        ] as const
                      ).map((sev) => {
                        const isSelected = injurySeverity === sev.id;
                        return (
                          <button
                            key={sev.id}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => setInjurySeverity(sev.id)}
                            className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold text-center transition-all cursor-pointer ${
                              isSelected
                                ? "bg-[#ffb95f] text-[#2a1700] font-bold shadow-sm"
                                : "bg-secondary text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {tx(sev.en, sev.es)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Ethical Safety Badge: 0 exploit XP, Streak Shield Automatic */}
                <div className="rounded-xl border border-sky-400/25 bg-sky-400/10 px-3 py-2 flex items-center gap-2 text-[11px] text-foreground">
                  <Shield className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  <span>
                    {tx(
                      "Protected Recovery active: your streak stays safe automatically (0 exploit XP).",
                      "Recuperación Protegida activa: tu racha queda a salvo automáticamente (0 XP extra)."
                    )}
                  </span>
                </div>
              </div>
            )}

            {/* Simple Optional Notes */}
            <div className="pt-1">
              <label
                htmlFor="readiness-optional-notes"
                className="block text-[11px] font-semibold text-muted-foreground mb-1"
              >
                {tx("Optional Notes", "Notas Opcionales")}
              </label>
              <input
                id="readiness-optional-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  hasInjury
                    ? tx(
                        "e.g. Slight tightness at bottom of squat (optional)…",
                        "Ej. Pinchazo leve abajo en la sentadilla (opcional)…"
                      )
                    : tx(
                        "Add a quick note for Emilio Pazos (optional)…",
                        "Añade una nota rápida para Emilio Pazos (opcional)…"
                      )
                }
                className="w-full min-h-[44px] bg-secondary/70 text-foreground placeholder:text-muted-foreground text-base md:text-sm rounded-lg px-3 py-2 border border-border focus:border-[#4ae176] focus:outline-none"
              />
            </div>
          </div>

          {/* Primary Tactile 3D Submit CTA */}
          <button
            type="submit"
            disabled={submitted}
            className="w-full min-h-[52px] py-3.5 px-4 rounded-xl bg-[#4ae176] hover:bg-[#5ce885] text-[#003915] font-bold text-sm sm:text-base shadow-[0_4px_0_0_#005321] active:translate-y-0.5 active:shadow-[0_2px_0_0_#005321] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-95"
          >
            {submitted ? (
              <span className="flex items-center gap-2" role="status" aria-live="polite">
                <span>{tx("Synced with Emilio Pazos", "Sincronizado con Emilio Pazos")}</span>
                <CheckCheck className="w-5 h-5" aria-hidden="true" />
              </span>
            ) : (
              <>
                <span>{tx("Submit Check-In", "Enviar Chequeo")}</span>
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              </>
            )}
          </button>
        </form>
      </section>
    </div>
  );
}
