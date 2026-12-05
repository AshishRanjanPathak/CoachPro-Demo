"use client";

import React from "react";
import { Flame, Layers, Shield, Sparkles } from "lucide-react";
import { CompanionState } from "@/lib/companion";
import { useLanguage } from "@/lib/i18n";

interface AthleteStatusBarProps {
  blockTitle: string;
  streakDays: number;
  companion: CompanionState;
  todayCompleted?: boolean;
  onOpenGuidebook: () => void;
  onGoToQuests: () => void;
  onGoToProfile: () => void;
  onToggleViewMode: () => void;
}

export function AthleteStatusBar({
  blockTitle,
  streakDays,
  companion,
  todayCompleted = false,
  onOpenGuidebook,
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
      className="w-full rounded-2xl bg-card/90 border border-border px-3 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar"
    >
      {/* (a) Active Training Unit Pill -> Guidebook */}
      <button
        type="button"
        onClick={onOpenGuidebook}
        className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer min-h-[36px]"
        title={tx("Open block guidebook", "Abrir guía del bloque")}
      >
        <Layers className="w-3.5 h-3.5 text-foreground shrink-0" aria-hidden="true" />
        <span className="text-[11px] font-semibold text-foreground whitespace-nowrap max-w-[140px] truncate">
          {blockTitle}
        </span>
      </button>

      {/* (b) Streak Flame + Streak Freeze Shield */}
      <button
        type="button"
        onClick={onGoToProfile}
        className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer min-h-[36px]"
        title={tx("View streak calendar & protection shields", "Ver calendario de racha y escudos")}
      >
        <Flame
          className={`w-3.5 h-3.5 shrink-0 ${
            todayCompleted ? "text-warning fill-warning" : "text-warning"
          }`}
          aria-hidden="true"
        />
        <span className="text-[11px] font-bold font-mono text-foreground tabular-nums whitespace-nowrap">
          {streakDays}d
        </span>
        <span
          className="ml-0.5 px-1.5 h-5 rounded-full bg-background/80 border border-border flex items-center gap-0.5 text-[10px] font-mono text-foreground"
          title={tx(`${freezeCount} Streak Freeze shield active`, `${freezeCount} escudo protector activo`)}
        >
          <Shield className="w-2.5 h-2.5 text-sky-400 fill-sky-400/30" aria-hidden="true" />
          <span className="tabular-nums">{freezeCount}</span>
        </span>
      </button>

      {/* (c) Banana Treasury Pill */}
      <button
        type="button"
        onClick={onGoToQuests}
        className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer min-h-[36px]"
        title={tx("Open Quests & Bonobo closet", "Abrir Misiones y armario de Bonobo")}
      >
        <span className="text-xs leading-none" aria-hidden="true">🍌</span>
        <span className="text-[11px] font-bold font-mono text-foreground tabular-nums whitespace-nowrap">
          {companion.bananaInventory || 0}
        </span>
      </button>

      {/* (d) Daily XP Donut Ring + Path / Pro View Toggle */}
      <button
        type="button"
        onClick={onToggleViewMode}
        className="shrink-0 ml-auto flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-full bg-secondary border border-border hover:bg-secondary/80 active:translate-y-0.5 transition-all cursor-pointer min-h-[38px]"
        title={
          isProView
            ? tx("Switch to Duolingo Training Path view", "Cambiar a Ruta de Entreno")
            : tx("Switch to compact Pro View", "Cambiar a Vista Pro")
        }
      >
        <div className="relative w-7 h-7 flex items-center justify-center shrink-0" aria-hidden="true">
          <svg className="w-7 h-7 -rotate-90" viewBox="0 0 36 36">
            <circle
              className="stroke-border"
              cx="18"
              cy="18"
              fill="none"
              r="14"
              strokeWidth="4"
            />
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
          {isProView ? tx("Pro View", "Vista Pro") : tx("Path View", "Vista Ruta")}
        </span>
      </button>
    </section>
  );
}
