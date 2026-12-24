"use client";

import React, { Suspense, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { AuthProvider, useAuth } from "@/domains/auth/AuthContext";
import { Navbar } from "@/components/navigation/Navbar";
import { MobileNav } from "@/components/navigation/MobileNav";
import { LoginPage } from "@/components/auth/LoginPage";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import { useLanguage } from "@/lib/i18n";
import { shouldDeepLinkAthleteToChat } from "@/lib/messagingUtils";
import { buildUpdatedQueryUrl } from "@/lib/urlState";

function TabPanelSkeleton() {
  return (
    <div className="max-w-4xl mx-auto space-y-4 animate-pulse" aria-busy="true" aria-label="Loading section">
      <div className="h-24 rounded-2xl border border-border bg-card" />
      <div className="h-56 rounded-2xl border border-border bg-card" />
    </div>
  );
}

const TrainingPathView = dynamic(
  () => import("@/components/athlete/TrainingPathView").then((m) => m.TrainingPathView),
  { loading: () => <TabPanelSkeleton /> }
);

const InviteOnboardingFlow = dynamic(
  () => import("@/components/auth/InviteOnboardingFlow").then((m) => m.InviteOnboardingFlow),
  { loading: () => <TabPanelSkeleton /> }
);
const DailyQuestsView = dynamic(
  () => import("@/components/athlete/DailyQuestsView").then((m) => m.DailyQuestsView),
  { loading: () => <TabPanelSkeleton /> }
);
const AthleteCoachHubView = dynamic(
  () => import("@/components/athlete/AthleteCoachHubView").then((m) => m.AthleteCoachHubView),
  { loading: () => <TabPanelSkeleton /> }
);
const AthleteProfileHubView = dynamic(
  () => import("@/components/athlete/AthleteProfileHubView").then((m) => m.AthleteProfileHubView),
  { loading: () => <TabPanelSkeleton /> }
);
const CoachDashboard = dynamic(
  () => import("@/components/coach/CoachDashboard").then((m) => m.CoachDashboard),
  { loading: () => <TabPanelSkeleton /> }
);
const PrioritizedAttentionQueue = dynamic(
  () =>
    import("@/components/coach/PrioritizedAttentionQueue").then((m) => m.PrioritizedAttentionQueue),
  { loading: () => <TabPanelSkeleton /> }
);
const AthleteProfileView = dynamic(
  () => import("@/components/coach/AthleteProfileView").then((m) => m.AthleteProfileView),
  { loading: () => <TabPanelSkeleton /> }
);
const AthleteRoster = dynamic(
  () => import("@/components/coach/AthleteRoster").then((m) => m.AthleteRoster),
  { loading: () => <TabPanelSkeleton /> }
);
const CoachProgressionCurve = dynamic(
  () =>
    import("@/components/coach/stitch/CoachProgressionCurve").then((m) => m.CoachProgressionCurve),
  { ssr: false, loading: () => <TabPanelSkeleton /> }
);
const ProgramBuilder = dynamic(
  () => import("@/components/coach/ProgramBuilder").then((m) => m.ProgramBuilder),
  { loading: () => <TabPanelSkeleton /> }
);
const ExerciseLibraryView = dynamic(
  () => import("@/components/coach/ExerciseLibraryView").then((m) => m.ExerciseLibraryView),
  { loading: () => <TabPanelSkeleton /> }
);
const MessagingView = dynamic(
  () => import("@/components/shared/MessagingView").then((m) => m.MessagingView),
  { loading: () => <TabPanelSkeleton /> }
);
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

const ATHLETE_URL_TABS = new Set([
  "path",
  "home",
  "today",
  "training",
  "quests",
  "bonobo",
  "coach",
  "messages",
  "recovery",
  "profile",
  "progress",
]);

const COACH_URL_TABS = new Set([
  "dashboard",
  "queue",
  "roster",
  "telemetry",
  "builder",
  "exercises",
  "messages",
]);

function AppContent() {
  const { currentRole, isAuthenticated, authLoading, needsOnboarding, logout, state, currentUser } = useAuth();
  const { tx } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [targetedRecipientId, setTargetedRecipientId] = useState<string | undefined>(undefined);
  const [roleSwitchNotice, setRoleSwitchNotice] = useState<string | null>(null);

  React.useEffect(() => {
    if (!isAuthenticated || typeof window === "undefined") return;
    const raw = window.sessionStorage.getItem("coachpro_role_notice");
    if (raw) {
      window.sessionStorage.removeItem("coachpro_role_notice");
      setRoleSwitchNotice(raw);
    }
  }, [isAuthenticated]);

  const urlTab = searchParams.get("tab");
  const defaultTab = currentRole === "coach" ? "dashboard" : "path";
  const activeTab =
    currentRole === "coach"
      ? urlTab && COACH_URL_TABS.has(urlTab)
        ? urlTab
        : defaultTab
      : urlTab && ATHLETE_URL_TABS.has(urlTab)
        ? urlTab
        : defaultTab;

  const urlSection = searchParams.get("section");
  const coachHubSection: "messages" | "recovery" | "ai" =
    activeTab === "messages" || urlSection === "messages"
      ? "messages"
      : urlSection === "ai"
        ? "ai"
        : "recovery";

  const urlAthleteId = searchParams.get("athlete");
  const targetedAthlete =
    urlAthleteId && activeTab === "queue"
      ? state.athletes?.find((a) => a.id === urlAthleteId) || null
      : null;

  const navigateUrl = (
    updates: Record<string, string | null | undefined>,
    mode: "push" | "replace" = "push"
  ) => {
    const liveSearch =
      typeof window !== "undefined" ? new URLSearchParams(window.location.search) : searchParams;
    const nextUrl = buildUpdatedQueryUrl(pathname || "/", liveSearch, updates);
    if (typeof window !== "undefined") {
      if (mode === "replace") {
        window.history.replaceState(window.history.state, "", nextUrl);
      } else {
        window.history.pushState(window.history.state, "", nextUrl);
      }
    }
    router.replace(nextUrl, { scroll: false });
  };

  const unreadMessages =
    state.messages?.filter((m) => !m.isRead && m.recipientId === currentUser.id).length || 0;
  const triageCount =
    state.athletes?.filter((a) => a.status === "needs_attention" || a.injuryStatus?.hasInjury).length || 0;

  const handleSelectTab = (nextTab: string) => {
    const resolvedTab = shouldDeepLinkAthleteToChat(nextTab, currentRole, unreadMessages)
      ? "messages"
      : nextTab;
    navigateUrl({
      tab: resolvedTab,
      section: resolvedTab === "messages" && currentRole === "athlete" ? "messages" : null,
      athlete: null,
      q: resolvedTab === "roster" ? searchParams.get("q") : null,
      status: resolvedTab === "roster" ? searchParams.get("status") : null,
      squad: resolvedTab === "roster" ? searchParams.get("squad") : null,
      day: resolvedTab === "roster" ? searchParams.get("day") : null,
      sort: resolvedTab === "roster" ? searchParams.get("sort") : null,
      view: resolvedTab === "roster" ? searchParams.get("view") : null,
    });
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
      <div className="min-h-dvh w-full bg-background flex items-center justify-center p-6 safe-area-pt safe-area-pb">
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
        onCompleteRedirect={() => handleSelectTab("path")}
      />
    );
  }

  const effectiveRecipientId = searchParams.get("recipient") || targetedRecipientId;

  return (
    <div className="min-h-dvh flex flex-col bg-background pb-24 sm:pb-8">
      {/* Top Main Navbar */}
      <Navbar activeTab={activeTab} onTabChange={handleSelectTab} />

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
        {roleSwitchNotice && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs text-foreground"
          >
            <span>{roleSwitchNotice}</span>
            <button
              type="button"
              onClick={() => setRoleSwitchNotice(null)}
              className="shrink-0 font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label={tx("Dismiss notice", "Cerrar aviso")}
            >
              ×
            </button>
          </div>
        )}
        <ErrorBoundary name="MainTabContent">
          {/* ATHLETE INDEPENDENT INTERFACE (Duolingo Path Structure + Pro View Toggle) */}
          {currentRole === "athlete" && (
            <>
              {(activeTab === "path" || activeTab === "home" || activeTab === "today" || activeTab === "training") && (
                <TrainingPathView onNavigateTab={(t) => handleSelectTab(t)} />
              )}
              {(activeTab === "quests" || activeTab === "bonobo") && (
                <DailyQuestsView onNavigateTab={(t) => handleSelectTab(t)} />
              )}
              {(activeTab === "coach" || activeTab === "messages" || activeTab === "recovery") && (
                <AthleteCoachHubView
                  initialSection={coachHubSection}
                  onSectionChange={(sec) => {
                    navigateUrl({
                      tab: "coach",
                      section: sec,
                    });
                  }}
                  onNavigateTab={(t) => handleSelectTab(t)}
                />
              )}
              {(activeTab === "profile" || activeTab === "progress") && (
                <AthleteProfileHubView onNavigateTab={(t) => handleSelectTab(t)} />
              )}
            </>
          )}

          {/* COACH INDEPENDENT INTERFACE */}
          {currentRole === "coach" && (
            <>
              {activeTab === "dashboard" && (
                <CoachDashboard
                  onSelectAthlete={(ath) => {
                    navigateUrl({ tab: "queue", athlete: ath.id });
                  }}
                  onOpenMessages={(athId) => {
                    setTargetedRecipientId(athId);
                    navigateUrl({ tab: "messages", recipient: athId || null, athlete: null });
                  }}
                  onNavigateToBuilder={() => handleSelectTab("builder")}
                  onOpenQueue={() => handleSelectTab("queue")}
                />
              )}
              {activeTab === "queue" && (
                targetedAthlete ? (
                  <AthleteProfileView
                    athlete={targetedAthlete}
                    onBack={() => navigateUrl({ tab: "queue", athlete: null })}
                  />
                ) : (
                  <PrioritizedAttentionQueue
                    onSelectAthlete={(ath) => navigateUrl({ tab: "queue", athlete: ath.id })}
                    onOpenMessages={(athId) => {
                      setTargetedRecipientId(athId);
                      navigateUrl({ tab: "messages", recipient: athId || null, athlete: null });
                    }}
                  />
                )
              )}
              {activeTab === "roster" && <AthleteRoster />}
              {activeTab === "telemetry" && <CoachProgressionCurve />}
              {activeTab === "builder" && <ProgramBuilder />}
              {activeTab === "exercises" && <ExerciseLibraryView />}
              {activeTab === "messages" && <MessagingView initialRecipientId={effectiveRecipientId} />}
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
                className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-bold cursor-pointer"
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
      <Suspense
        fallback={
          <div className="min-h-dvh w-full bg-background flex items-center justify-center p-6 safe-area-pt safe-area-pb">
            <div className="w-8 h-8 rounded-full border-2 border-brand border-t-transparent animate-spin" aria-label="Loading view" />
          </div>
        }
      >
        <AppContent />
      </Suspense>
    </AuthProvider>
  );
}
