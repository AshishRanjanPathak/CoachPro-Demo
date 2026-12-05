"use client";

import React from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import { useLanguage } from "@/lib/i18n";
import { 
  Home,
  Dumbbell, 
  TrendingUp, 
  HeartPulse, 
  Users, 
  Layers, 
  MessageSquare, 
  ShieldCheck, 
  CreditCard,
  AlertTriangle,
  Activity,
  Sparkles,
  Route,
  Trophy,
  User
} from "lucide-react";

interface MobileNavProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
}

export function MobileNav({ activeTab, onTabChange }: MobileNavProps) {
  const { currentRole, state, currentUser } = useAuth();
  const { isKeyboardVisible } = useKeyboardViewport();
  const { tx } = useLanguage();

  // Subtle 2026 mobile haptic feedback emulation
  const triggerHaptic = () => {
    if (typeof window !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(10);
      } catch {
        // Safe fallback if permission denied or unsupported
      }
    }
  };

  const triageCount = state.athletes?.filter(
    (a) => a.status === "needs_attention" || a.injuryStatus?.hasInjury
  ).length || 0;

  const unreadMessages = state.messages?.filter(
    (m) => !m.isRead && m.recipientId === currentUser.id
  ).length || 0;

  interface NavItem {
    id: string;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }

  let navItems: NavItem[] = [];

  if (currentRole === "athlete") {
    navItems = [
      { id: "path", label: tx("Path", "Ruta"), icon: <Route className="w-5 h-5" /> },
      { id: "quests", label: tx("Quests", "Misiones"), icon: <Trophy className="w-5 h-5" /> },
      { id: "coach", label: tx("Coach", "Coach"), icon: <MessageSquare className="w-5 h-5" />, badge: unreadMessages },
      { id: "profile", label: tx("Profile", "Perfil"), icon: <User className="w-5 h-5" /> },
    ];
  } else if (currentRole === "coach") {
    navItems = [
      { id: "dashboard", label: tx("Hub", "Panel"), icon: <Activity className="w-5 h-5" /> },
      { id: "queue", label: tx("Triage", "Avisos"), icon: <AlertTriangle className="w-5 h-5" />, badge: triageCount },
      { id: "roster", label: tx("Athletes", "Atletas"), icon: <Users className="w-5 h-5" /> },
      { id: "telemetry", label: tx("Strength", "Fuerza"), icon: <TrendingUp className="w-5 h-5" /> },
      { id: "builder", label: tx("Programs", "Programas"), icon: <Layers className="w-5 h-5" /> },
      { id: "messages", label: tx("Chat", "Chat"), icon: <MessageSquare className="w-5 h-5" />, badge: unreadMessages },
    ];
  } else if (currentRole === "org_admin") {
    navItems = [
      { id: "overview", label: tx("Team", "Equipo"), icon: <Users className="w-5 h-5" /> },
      { id: "billing", label: tx("Billing", "Facturas"), icon: <CreditCard className="w-5 h-5" /> },
    ];
  } else if (currentRole === "platform_admin") {
    navItems = [
      { id: "overview", label: tx("Metrics", "Métricas"), icon: <ShieldCheck className="w-5 h-5" /> },
      { id: "audit", label: tx("Audit", "Auditoría"), icon: <TrendingUp className="w-5 h-5" /> },
    ];
  }

  const normalizedActiveTab =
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

  return (
    <nav 
      className={`fixed bottom-0 left-0 right-0 z-50 bg-card border-t border-border sm:hidden shadow-lg safe-area-pb transition-transform duration-200 ${
        isKeyboardVisible ? "translate-y-full pointer-events-none" : "translate-y-0"
      }`}
      role="navigation"
      aria-label="Mobile Bottom Navigation"
    >
      <div className="flex items-center justify-around h-16 px-1.5 gap-1" role="tablist">
        {navItems.map((item) => {
          const isActive = normalizedActiveTab === item.id;
          const isAthletePill = currentRole === "athlete" && isActive;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`${item.label} tab`}
              onClick={() => {
                triggerHaptic();
                onTabChange(item.id);
              }}
              className={`relative flex flex-col items-center justify-center flex-1 min-w-0 min-h-[48px] py-1 px-1 cursor-pointer transition-all duration-150 touch-manipulation rounded-xl ${
                isAthletePill
                  ? "bg-[#00b954] text-[#002109] font-extrabold border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0"
                  : isActive
                    ? "h-full text-brand font-semibold"
                    : "h-full text-muted-foreground hover:text-foreground active:text-foreground"
              }`}
            >
              {/* Active Tab Crisp Hairline Indicator (non-athlete roles) */}
              {isActive && currentRole !== "athlete" && (
                <span className="absolute top-0 w-7 h-0.5 rounded-full bg-brand" />
              )}

              {/* Icon with relative badge positioning */}
              <div className="relative flex items-center justify-center">
                {item.icon}
                {Boolean(item.badge && item.badge > 0) && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-destructive text-destructive-foreground font-mono font-bold text-[10px] flex items-center justify-center shadow-xs">
                    {item.badge}
                  </span>
                )}
              </div>

              <span className={`text-[10px] mt-0.5 font-mono tracking-tight leading-none truncate max-w-full ${
                isAthletePill
                  ? "font-extrabold text-[#002109]"
                  : isActive
                    ? "font-bold text-foreground"
                    : "font-normal"
              }`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
