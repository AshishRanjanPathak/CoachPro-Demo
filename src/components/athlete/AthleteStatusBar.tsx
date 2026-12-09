"use client";

import React from "react";
import { Flame, Shield, Sparkles } from "lucide-react";
import { CompanionState } from "@/lib/companion";
import { useLanguage } from "@/lib/i18n";

interface AthleteStatusBarProps {
  blockTitle?: string;
  streakDays: number;
  companion: CompanionState;
  todayCompleted?: boolean;
  onOpenGuidebook?: () => void;
  onGoToQuests: () => void;
  onGoToProfile: () => void;
  onToggleViewMode: () => void;
}

export function AthleteStatusBar({
  streakDays,
  companion,
  todayCompleted = false,
  onGoToQuests,
  onGoToProfile,
  onToggleViewMode,
}: AthleteStatusBarProps) {
  const { tx } = useLanguage();
  const isProView = companion.mode === "pro_minimalist";
  const dailyXp = companion.dailyXpToday || 0;
  const dailyGoal = companion.dailyXpGoal || 80;
  const xpPct = Math.min(100, Math.round((dailyXp / Math.max(1, dailyGoal)) * 100));
  const freezeCount = companion.streakFreezeCount ?? 1;

  return (
    <section
      aria-label={tx("Athlete daily status bar", "Barra de estado diario")}
      className="w-full rounded-2xl bg-card/90 border border-border px-2.5 py-2 flex items-center justify-between gap-1.5"
    >
      {/* Left Cluster: Streak, Protection Shield, Bananas (Fits cleanly on 390px screens) */}
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onGoToProfile}
          className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer min-h-[36px]"
          title={tx("View streak calendar", "Ver calendario de racha")}
        >
          <Flame
            className={`w-3.5 h-3.5 shrink-0 ${
              todayCompleted ? "text-warning fill-warning" : "text-warning"
            }`}
            aria-hidden="true"
          />
          <span className="text-[11px] font-bold font-mono text-foreground tabular-nums">
            {streakDays}d
          </span>
          <span className="text-border text-[10px]" aria-hidden="true">•</span>
          <Shield className="w-3 h-3 text-sky-400 fill-sky-400/25 shrink-0" aria-hidden="true" />
          <span className="text-[11px] font-mono text-foreground tabular-nums">{freezeCount}</span>
        </button>

        <button
          type="button"
          onClick={onGoToQuests}
          className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer min-h-[36px]"
          title={tx("Open Bonobo & Quests", "Abrir Bonobo y Misiones")}
        >
          <span className="text-xs leading-none" aria-hidden="true">🍌</span>
          <span className="text-[11px] font-bold font-mono text-foreground tabular-nums">
            {companion.bananaInventory || 0}
          </span>
        </button>
      </div>

      {/* Right: Daily XP Donut + Path / Pro View Toggle */}
      <button
        type="button"
        onClick={onToggleViewMode}
        className="shrink-0 flex items-center gap-1.5 pl-1.5 pr-2.5 py-1 rounded-full bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer min-h-[36px]"
        title={
          isProView
            ? tx("Switch to Training Path", "Cambiar a Ruta")
            : tx("Switch to Pro View", "Cambiar a Vista Pro")
        }
      >
        <div className="relative w-6 h-6 flex items-center justify-center shrink-0" aria-hidden="true">
          <svg className="w-6 h-6 -rotate-90" viewBox="0 0 36 36">
            <circle className="stroke-border" cx="18" cy="18" fill="none" r="14" strokeWidth="4" />
            <circle
              className="stroke-[#4ae176] transition-all duration-300"
              cx="18"
              cy="18"
              fill="none"
              r="14"
              strokeDasharray="87.96"
              strokeDashoffset={Math.max(0, 87.96 - (87.96 * xpPct) / 100)}
              strokeLinecap="round"
              strokeWidth="4"
            />
          </svg>
          <span className="absolute text-[9px] font-bold font-mono text-foreground tabular-nums">
            {dailyXp}
          </span>
        </div>
        <span className="text-[11px] font-bold text-emerald-500 dark:text-[#4ae176] whitespace-nowrap flex items-center gap-1">
          {!isProView && <Sparkles className="w-3 h-3" aria-hidden="true" />}
          {isProView ? tx("Pro", "Pro") : tx("Path", "Ruta")}
        </span>
      </button>
    </section>
  );
}
