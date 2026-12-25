"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import { isXpEligibleSet } from "@/lib/programSections";
import { loadCompanionState, saveCompanionState } from "@/lib/companion";
import { soundController } from "@/lib/audio";
import { useLanguage } from "@/lib/i18n";
import { AthleteStatusBar } from "@/components/athlete/AthleteStatusBar";

function CoachHubSectionSkeleton() {
  return <div className="h-64 rounded-2xl border border-border bg-card animate-pulse" aria-busy="true" />;
}

const MessagingView = dynamic(
  () => import("@/components/shared/MessagingView").then((m) => m.MessagingView),
  { loading: () => <CoachHubSectionSkeleton /> }
);
const RecoveryInjuryCard = dynamic(
  () => import("@/components/athlete/RecoveryInjuryCard").then((m) => m.RecoveryInjuryCard),
  { loading: () => <CoachHubSectionSkeleton /> }
);
const BonoboAssistantSheet = dynamic(
  () => import("@/components/companion/BonoboAssistantSheet").then((m) => m.BonoboAssistantSheet),
  { loading: () => <CoachHubSectionSkeleton /> }
);

type CoachHubSection = "messages" | "recovery" | "ai";

interface AthleteCoachHubViewProps {
  initialSection?: CoachHubSection;
  onSectionChange?: (section: CoachHubSection) => void;
  onNavigateTab?: (tab: "path" | "quests" | "coach" | "profile") => void;
}

export function AthleteCoachHubView({
  initialSection = "recovery",
  onSectionChange,
  onNavigateTab,
}: AthleteCoachHubViewProps) {
  const { state, currentUser } = useAuth();
  const { tx } = useLanguage();

  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, plannedSets, isRestDay } = resolveActiveSessionContext(state);

  const [section, setSection] = useState<CoachHubSection>(initialSection);
  const [prevInitialSection, setPrevInitialSection] = useState<CoachHubSection>(initialSection);
  if (prevInitialSection !== initialSection) {
    setPrevInitialSection(initialSection);
    setSection(initialSection);
  }
  const [companion, setCompanion] = useState(loadCompanionState);

  useEffect(() => {
    const syncComp = () => setCompanion(loadCompanionState());
    syncComp();
    window.addEventListener("coachpro_bonobo_updated", syncComp);
    return () => window.removeEventListener("coachpro_bonobo_updated", syncComp);
  }, []);

  const mainSetsDone = session.sets.filter(isXpEligibleSet).length;
  const todayCompleted =
    !isRestDay && (session.status === "completed" || (plannedSets > 0 && mainSetsDone >= plannedSets));
  const streakDays = athlete?.currentStreakDays ?? 0;
  const unreadCoachMessages = (state.messages || []).filter(
    (m) => !m.isRead && m.recipientId === currentUser?.id
  ).length;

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
        streakDays={streakDays}
        companion={companion}
        todayCompleted={todayCompleted}
        onGoToQuests={() => onNavigateTab?.("quests")}
        onGoToProfile={() => onNavigateTab?.("profile")}
        onToggleViewMode={handleToggleViewMode}
      />

      {/* Clean 3-Tab Segmented Switcher */}
      <div
        className="bg-card p-1 rounded-xl grid grid-cols-3 gap-1 border border-border"
        role="tablist"
        aria-label={tx("Coach Sections", "Secciones")}
      >
        {(
          [
            { id: "messages", en: "Coach Chat", es: "Chat Coach" },
            { id: "recovery", en: "Recovery", es: "Chequeo" },
            { id: "ai", en: "Bonobo AI", es: "Bonobo IA" },
          ] as const
        ).map((tab) => {
          const isSelected = section === tab.id;
          const badgeCount = tab.id === "messages" ? unreadCoachMessages : 0;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setSection(tab.id);
                onSectionChange?.(tab.id);
              }}
              className={`min-h-[44px] py-2 px-2 rounded-lg text-xs font-semibold transition-all text-center truncate cursor-pointer flex items-center justify-center gap-1.5 ${
                isSelected
                  ? "bg-secondary text-foreground shadow-sm border border-border font-bold"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>{tx(tab.en, tab.es)}</span>
              {badgeCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {badgeCount > 9 ? "9+" : badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Hub Panel */}
      {section === "messages" ? (
        <MessagingView initialRecipientId="usr-coach-1" />
      ) : section === "ai" ? (
        <div className="max-w-2xl mx-auto">
          <BonoboAssistantSheet
            onClose={() => {
              setSection("recovery");
              onSectionChange?.("recovery");
            }}
          />
        </div>
      ) : (
        <RecoveryInjuryCard />
      )}
    </div>
  );
}
