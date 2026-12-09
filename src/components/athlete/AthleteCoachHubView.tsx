"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import { loadCompanionState, saveCompanionState } from "@/lib/companion";
import { getTodayIsoDate } from "@/lib/coachSchedule";
import { soundController } from "@/lib/audio";
import { useLanguage } from "@/lib/i18n";
import { AthleteStatusBar } from "@/components/athlete/AthleteStatusBar";
import { MessagingView } from "@/components/shared/MessagingView";
import { RecoveryInjuryCard } from "@/components/athlete/RecoveryInjuryCard";
import { BonoboAssistantSheet } from "@/components/companion/BonoboAssistantSheet";
import { Sparkles } from "lucide-react";

type CoachHubSection = "messages" | "recovery" | "ai";

interface AthleteCoachHubViewProps {
  initialSection?: CoachHubSection;
  onNavigateTab?: (tab: "path" | "quests" | "coach" | "profile") => void;
}

export function AthleteCoachHubView({
  initialSection = "recovery",
  onNavigateTab,
}: AthleteCoachHubViewProps) {
  const { state, currentUser } = useAuth();
  const { tx } = useLanguage();

  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, program, plannedSets } = resolveActiveSessionContext(state);

  const [section, setSection] = useState<CoachHubSection>(initialSection);
  const [companion, setCompanion] = useState(loadCompanionState);

  useEffect(() => {
    const syncComp = () => setCompanion(loadCompanionState());
    syncComp();
    window.addEventListener("coachpro_bonobo_updated", syncComp);
    return () => window.removeEventListener("coachpro_bonobo_updated", syncComp);
  }, []);

  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const hasCheckedInToday = (state.checkIns || []).some(
    (c) =>
      (c.athleteId === currentUser.id || c.athleteId === "usr-athlete-1") &&
      c.date?.slice(0, 10) === todayIso
  );
  const todayCompleted =
    session.status === "completed" || (plannedSets > 0 && session.sets.length >= plannedSets);
  const streakDays = athlete?.currentStreakDays || 5;
  const blockShortTitle = program?.title
    ? program.title.split(" ").slice(0, 3).join(" ")
    : tx("Block A • Week 2", "Bloque A • Sem 2");

  const handleToggleViewMode = () => {
    const current = loadCompanionState();
    const nextMode = current.mode === "gamified" ? "pro_minimalist" : "gamified";
    const updated = { ...current, mode: nextMode as "gamified" | "pro_minimalist" };
    saveCompanionState(updated);
    setCompanion(updated);
    soundController.playPop();
    if (nextMode === "gamified" && onNavigateTab) {
      onNavigateTab("path");
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <AthleteStatusBar
        blockTitle={blockShortTitle}
        streakDays={streakDays}
        companion={companion}
        todayCompleted={todayCompleted}
        onOpenGuidebook={() => onNavigateTab?.("path")}
        onGoToQuests={() => onNavigateTab?.("quests")}
        onGoToProfile={() => onNavigateTab?.("profile")}
        onToggleViewMode={handleToggleViewMode}
      />

      {/* Slim Readiness & Sync Status Strip */}
      <div className="rounded-xl bg-card/80 border border-border px-3.5 py-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-muted-foreground">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[#4ae176] font-bold whitespace-nowrap">
            {streakDays}-{tx("Day Streak", "Días de Racha")}
          </span>
          <span className="text-border" aria-hidden="true">•</span>
          <span className="truncate">
            {hasCheckedInToday
              ? tx("Readiness Synced", "Chequeo Sincronizado")
              : tx("Readiness Pending", "Chequeo Pendiente")}
          </span>
        </div>
        <span className="px-2 py-0.5 rounded-full bg-secondary border border-border text-[#4ae176] text-[10px] font-bold flex items-center gap-1.5 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-[#4ae176] animate-pulse" aria-hidden="true" />
          <span>{tx("Sync Live", "Sincronizado")}</span>
        </span>
      </div>

      {/* Stitch 3-Tab Segmented Bar: Coach Sarah Chat | Recovery Check-In | Bonobo AI */}
      <div
        className="bg-card p-1 rounded-xl grid grid-cols-3 gap-1 border border-border"
        role="tablist"
        aria-label={tx("Coach and Recovery Sections", "Secciones de Coach y Salud")}
      >
        {(
          [
            { id: "messages", en: "Coach Sarah Chat", es: "Chat con Sarah" },
            { id: "recovery", en: "Recovery Check-In", es: "Chequeo Salud" },
            { id: "ai", en: "Bonobo AI", es: "Bonobo IA" },
          ] as const
        ).map((tab) => {
          const isSelected = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSection(tab.id)}
              className={`min-h-[40px] py-2 px-2 rounded-lg text-xs font-semibold transition-all text-center truncate cursor-pointer ${
                isSelected
                  ? "bg-secondary text-foreground shadow-sm border border-border font-bold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tx(tab.en, tab.es)}
            </button>
          );
        })}
      </div>

      {/* Prominent Top Quick AI Help Button (Stitch Screen 5) */}
      {section !== "ai" && (
        <button
          type="button"
          onClick={() => setSection("ai")}
          className="w-full min-h-[52px] py-3 px-4 rounded-xl bg-secondary/90 hover:bg-secondary border border-[#4ae176]/40 text-foreground text-sm sm:text-base font-bold flex items-center justify-center gap-2.5 active:scale-[0.99] transition-all shadow-sm cursor-pointer"
        >
          <Sparkles className="w-5 h-5 text-[#4ae176] shrink-0" aria-hidden="true" />
          <span>{tx("Ask Bonobo AI for Quick Help", "Pedir Ayuda a Bonobo IA")}</span>
        </button>
      )}

      {/* Active Hub Panel */}
      {section === "messages" ? (
        <MessagingView initialRecipientId="usr-coach-1" />
      ) : section === "ai" ? (
        <div className="max-w-2xl mx-auto">
          <BonoboAssistantSheet onClose={() => setSection("recovery")} />
        </div>
      ) : (
        <RecoveryInjuryCard />
      )}
    </div>
  );
}
