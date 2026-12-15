"use client";

import React, { useState } from "react";
import { AuthProvider, useAuth } from "@/domains/auth/AuthContext";
import { Navbar } from "@/components/navigation/Navbar";
import { MobileNav } from "@/components/navigation/MobileNav";
import { LoginPage } from "@/components/auth/LoginPage";
import { InviteOnboardingFlow } from "@/components/auth/InviteOnboardingFlow";
import { TrainingPathView } from "@/components/athlete/TrainingPathView";
import { DailyQuestsView } from "@/components/athlete/DailyQuestsView";
import { AthleteCoachHubView } from "@/components/athlete/AthleteCoachHubView";
import { AthleteProfileHubView } from "@/components/athlete/AthleteProfileHubView";
import { AthleteRoster } from "@/components/coach/AthleteRoster";
import { AthleteProfileView } from "@/components/coach/AthleteProfileView";
import { PrioritizedAttentionQueue } from "@/components/coach/PrioritizedAttentionQueue";
import { CoachDashboard } from "@/components/coach/CoachDashboard";
import { CoachProgressionCurve } from "@/components/coach/stitch/CoachProgressionCurve";
import { ProgramBuilder } from "@/components/coach/ProgramBuilder";
import { ExerciseLibraryView } from "@/components/coach/ExerciseLibraryView";
import { MessagingView } from "@/components/shared/MessagingView";
import { AthleteProfile } from "@/types";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { useLanguage } from "@/lib/i18n";
import { shouldDeepLinkAthleteToChat } from "@/lib/messagingUtils";
import {
  TrendingUp,
  Users,
  BookOpen,
  Layers,
  MessageSquare,
  AlertTriangle,
  Activity,
  Route,
  Trophy,
  User as UserIcon
} from "lucide-react";

function AppContent() {
  const { currentRole, isAuthenticated, authLoading, needsOnboarding, logout, state, currentUser } = useAuth();
  const { tx } = useLanguage();
  const [activeTab, setActiveTab] = useState<string>(() => {
    if (currentRole === "coach") return "dashboard";
    return "path";
  });
  const [targetedAthlete, setTargetedAthlete] = useState<AthleteProfile | null>(null);
  const [targetedRecipientId, setTargetedRecipientId] = useState<string | undefined>(undefined);

  const unreadMessages =
    state.messages?.filter((m) => !m.isRead && m.recipientId === currentUser.id).length || 0;
  const triageCount =
    state.athletes?.filter((a) => a.status === "needs_attention" || a.injuryStatus?.hasInjury).length || 0;

  const handleSelectTab = (nextTab: string) => {
    const resolvedTab = shouldDeepLinkAthleteToChat(nextTab, currentRole, unreadMessages)
      ? "messages"
      : nextTab;
    setActiveTab(resolvedTab);
    setTargetedAthlete(null);
  };

  // Tabs configured strictly per role (Admin UI archived to src/archive/admin for zero bundle impact)
  const getTabsForRole = () => {
    switch (currentRole) {
      case "athlete":
        return [
          { id: "path", label: tx("Path", "Ruta"), icon: <Route className="w-4 h-4" /> },
          { id: "quests", label: tx("Quests & Bonobo", "Misiones y Bonobo"), icon: <Trophy className="w-4 h-4" /> },
          { id: "coach", label: tx("Coach & Recovery", "Coach y Salud"), icon: <MessageSquare className="w-4 h-4" />, badge: unreadMessages },
          { id: "profile", label: tx("Profile & PRs", "Perfil y Récords"), icon: <UserIcon className="w-4 h-4" /> }
        ];
      case "coach":
        return [
          { id: "dashboard", label: tx("Coach Hub", "Panel Coach"), icon: <Activity className="w-4 h-4 text-brand" /> },
          { id: "queue", label: tx("Attention Queue", "Avisos Prioritarios"), icon: <AlertTriangle className="w-4 h-4 text-destructive" />, badge: triageCount },
          { id: "roster", label: tx("Athlete Roster", "Plantilla"), icon: <Users className="w-4 h-4" /> },
          { id: "telemetry", label: tx("Strength", "Fuerza"), icon: <TrendingUp className="w-4 h-4" /> },
          { id: "builder", label: tx("Program Builder", "Programas"), icon: <Layers className="w-4 h-4" /> },
          { id: "exercises", label: tx("Exercise Library", "Ejercicios"), icon: <BookOpen className="w-4 h-4" /> },
          { id: "messages", label: tx("Athlete Messages", "Mensajes"), icon: <MessageSquare className="w-4 h-4" />, badge: unreadMessages }
        ];
      default:
        return [];
    }
  };

  const tabs = getTabsForRole();

  // Adjust active tab during render when role changes (React 19 pattern)
  const [prevRole, setPrevRole] = useState(currentRole);
  if (prevRole !== currentRole) {
    setPrevRole(currentRole);
    if (currentRole === "coach") setActiveTab("dashboard");
    else setActiveTab("path");
  }

  const normalizedDesktopTab =
    currentRole === "athlete"
      ? activeTab === "home" || activeTab === "today" || activeTab === "training"
        ? "path"
        : activeTab === "bonobo"
          ? "quests"
          : activeTab === "messages" || activeTab === "recovery"
            ? "coach"
            : activeTab === "progress"
              ? "profile"
              : activeTab
      : activeTab;

  if (authLoading) {
    return (
      <div className="min-h-screen w-full bg-background flex items-center justify-center p-6">
        <div className="w-8 h-8 rounded-full border-2 border-brand border-t-transparent animate-spin" aria-label="Loading session" />
      </div>
    );
  }

  // When not authenticated, show login page by default
  if (!isAuthenticated) {
    return <LoginPage />;
  }

  // First-time athletes finish or skip Step 3 profile walkthrough before entering Path
  if (currentRole === "athlete" && needsOnboarding) {
    return (
      <InviteOnboardingFlow
        initialStep={3}
        onCompleteRedirect={() => setActiveTab("path")}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-background pb-24 sm:pb-8">
      {/* Top Main Navbar */}
      <Navbar activeTab={activeTab} onTabChange={setActiveTab} />

      {/* Desktop Sub-navigation Header */}
      <div className="border-b border-border bg-card hidden sm:block">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex space-x-6 h-12 items-center" role="tablist" aria-label="Role Navigation Tabs">
            {tabs.map((tab) => {
              const isActive = normalizedDesktopTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={tab.label}
                  onClick={() => handleSelectTab(tab.id)}
                  className={`inline-flex items-center gap-2 h-full text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                    isActive
                      ? "border-brand text-brand"
                      : "border-transparent text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                  {"badge" in tab && typeof tab.badge === "number" && tab.badge > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {tab.badge > 9 ? "9+" : tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main View Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        <ErrorBoundary name="MainTabContent">
          {/* ATHLETE INDEPENDENT INTERFACE (Duolingo Path Structure + Pro View Toggle) */}
          {currentRole === "athlete" && (
            <>
              {(activeTab === "path" || activeTab === "home" || activeTab === "today" || activeTab === "training") && (
                <TrainingPathView onNavigateTab={(t) => setActiveTab(t)} />
              )}
              {(activeTab === "quests" || activeTab === "bonobo") && (
                <DailyQuestsView onNavigateTab={(t) => setActiveTab(t)} />
              )}
              {(activeTab === "coach" || activeTab === "messages" || activeTab === "recovery") && (
                <AthleteCoachHubView
                  key={activeTab === "messages" ? "messages" : "recovery"}
                  initialSection={activeTab === "messages" ? "messages" : "recovery"}
                  onSectionChange={(sec) => {
                    if (sec === "messages") setActiveTab("messages");
                    else if (sec === "recovery") setActiveTab("coach");
                  }}
                  onNavigateTab={(t) => setActiveTab(t)}
                />
              )}
              {(activeTab === "profile" || activeTab === "progress") && (
                <AthleteProfileHubView onNavigateTab={(t) => setActiveTab(t)} />
              )}
            </>
          )}

          {/* COACH INDEPENDENT INTERFACE */}
          {currentRole === "coach" && (
            <>
              {activeTab === "dashboard" && (
                <CoachDashboard
                  onSelectAthlete={(ath) => {
                    setTargetedAthlete(ath);
                    setActiveTab("queue");
                  }}
                  onOpenMessages={(athId) => {
                    setTargetedRecipientId(athId);
                    setActiveTab("messages");
                  }}
                  onNavigateToBuilder={() => setActiveTab("builder")}
                  onOpenQueue={() => setActiveTab("queue")}
                />
              )}
              {activeTab === "queue" && (
                targetedAthlete ? (
                  <AthleteProfileView
                    athlete={targetedAthlete}
                    onBack={() => setTargetedAthlete(null)}
                  />
                ) : (
                  <PrioritizedAttentionQueue
                    onSelectAthlete={(ath) => setTargetedAthlete(ath)}
                    onOpenMessages={(athId) => {
                      setTargetedRecipientId(athId);
                      setActiveTab("messages");
                    }}
                  />
                )
              )}
              {activeTab === "roster" && <AthleteRoster />}
              {activeTab === "telemetry" && <CoachProgressionCurve />}
              {activeTab === "builder" && <ProgramBuilder />}
              {activeTab === "exercises" && <ExerciseLibraryView />}
              {activeTab === "messages" && <MessagingView initialRecipientId={targetedRecipientId} />}
            </>
          )}

          {(currentRole === "org_admin" || currentRole === "platform_admin") && (
            <div className="max-w-md mx-auto p-6 rounded-2xl border border-border bg-card text-center space-y-3">
              <p className="text-sm font-bold text-foreground">
                {tx("Admin portal is archived in this workspace.", "El panel Admin está archivado en este espacio.")}
              </p>
              <p className="text-xs text-muted-foreground">
                {tx(
                  "Sign in with your Coach or Athlete credentials to continue.",
                  "Inicia sesión con tu cuenta de Entrenador o Atleta."
                )}
              </p>
              <button
                type="button"
                onClick={() => logout()}
                className="min-h-[42px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
              >
                {tx("Return to Login", "Volver al Acceso")}
              </button>
            </div>
          )}
        </ErrorBoundary>
      </main>

      {/* Accessible Mobile Bottom Navigation */}
      <MobileNav
        activeTab={activeTab}
        onTabChange={handleSelectTab}
      />
    </div>
  );
}

export default function Home() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
