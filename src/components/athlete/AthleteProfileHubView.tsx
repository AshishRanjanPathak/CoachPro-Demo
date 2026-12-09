"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import {
  createInitialsAvatarDataUrl,
  loadAccountPreferences,
  saveAccountPreferences,
} from "@/lib/accountSecurity";
import { loadCompanionState, saveCompanionState } from "@/lib/companion";
import { buildStreakCalendarWeek } from "@/lib/athleteQuests";
import { getCurrentWeekDates, getTodayIsoDate, getTodayWeekdayKey } from "@/lib/coachSchedule";
import { soundController } from "@/lib/audio";
import { useLanguage } from "@/lib/i18n";
import { AthleteStatusBar } from "@/components/athlete/AthleteStatusBar";
import { AthleteProgressView } from "@/components/athlete/AthleteProgressView";
import {
  ProfileSettingsDialog,
  ProfileSettingsTab,
} from "@/components/shared/ProfileSettingsDialog";
import {
  BadgeCheck,
  Check,
  ChevronRight,
  Lock,
  Mail,
  Moon,
  RefreshCw,
  Scale,
  Settings,
  Shield,
  ShieldCheck,
  Smile,
  Volume2,
  Zap,
} from "lucide-react";

interface AthleteProfileHubViewProps {
  onNavigateTab?: (tab: "path" | "quests" | "coach" | "profile") => void;
}

export function AthleteProfileHubView({ onNavigateTab }: AthleteProfileHubViewProps) {
  const { state, currentUser, updateAthleteProfile } = useAuth();
  const { locale, isEs, setLocale, tx } = useLanguage();

  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, program, plannedSets } = resolveActiveSessionContext(state);

  const [companion, setCompanion] = useState(loadCompanionState);
  const [prefs, setPrefs] = useState(() => loadAccountPreferences(currentUser.id));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<ProfileSettingsTab>("profile");
  const [sfxMuted, setSfxMuted] = useState(() => soundController.getMuted());
  const [isDarkTheme, setIsDarkTheme] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      return localStorage.getItem("coachpro_theme") !== "light";
    } catch {
      return true;
    }
  });

  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const todayWeekday = useMemo(() => getTodayWeekdayKey(), []);
  const weekDates = useMemo(() => getCurrentWeekDates(new Date(), locale), [locale]);

  useEffect(() => {
    const syncComp = () => setCompanion(loadCompanionState());
    const syncPrefs = () => setPrefs(loadAccountPreferences(currentUser.id));
    const syncTheme = (e: Event) => {
      const custom = e as CustomEvent<{ isDark: boolean }>;
      if (typeof custom.detail?.isDark === "boolean") {
        setIsDarkTheme(custom.detail.isDark);
      }
    };
    syncComp();
    syncPrefs();
    window.addEventListener("coachpro_bonobo_updated", syncComp);
    window.addEventListener("coachpro_prefs_updated", syncPrefs);
    window.addEventListener("coachpro_theme_changed", syncTheme);
    return () => {
      window.removeEventListener("coachpro_bonobo_updated", syncComp);
      window.removeEventListener("coachpro_prefs_updated", syncPrefs);
      window.removeEventListener("coachpro_theme_changed", syncTheme);
    };
  }, [currentUser.id]);

  const todayWorkoutDone =
    session.status === "completed" || (plannedSets > 0 && session.sets.length >= plannedSets);
  const hasCheckedInToday = (state.checkIns || []).some(
    (c) => (c.athleteId === currentUser.id || c.athleteId === "usr-athlete-1") && c.date?.slice(0, 10) === todayIso
  );

  const streakWeek = useMemo(
    () =>
      buildStreakCalendarWeek({
        athlete,
        companion,
        weekDates,
        todayWeekday,
        todayWorkoutDone,
        hasCheckedInToday,
        locale,
      }),
    [athlete, companion, weekDates, todayWeekday, todayWorkoutDone, hasCheckedInToday, locale]
  );

  const openSettingsModal = (tab: ProfileSettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleAdjustWeight = (deltaKg: number) => {
    if (!athlete) return;
    const nextWeight = Math.min(220, Math.max(35, Math.round(((athlete.weightKg || 83.5) + deltaKg) * 10) / 10));
    updateAthleteProfile(athlete.id, { weightKg: nextWeight });
    soundController.playPop();
  };

  const handleToggleDarkTheme = () => {
    const next = !isDarkTheme;
    setIsDarkTheme(next);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("coachpro_theme", next ? "dark" : "light");
      } catch {
        // Ignore storage restriction
      }
      window.dispatchEvent(new CustomEvent("coachpro_theme_changed", { detail: { isDark: next } }));
    }
    soundController.playPop();
  };

  const handleToggleSound = () => {
    const nextMuted = soundController.toggleMute();
    setSfxMuted(nextMuted);
    if (!nextMuted) soundController.playPop();
  };

  const handleToggleProView = () => {
    const nextMode = companion.mode === "pro_minimalist" ? "gamified" : "pro_minimalist";
    const updated = { ...companion, mode: nextMode as "gamified" | "pro_minimalist" };
    saveCompanionState(updated);
    setCompanion(updated);
    soundController.playPop();
  };

  const handleToggleTwoFactor = () => {
    const next = saveAccountPreferences(currentUser.id, {
      ...prefs,
      twoFactorEnabled: !prefs.twoFactorEnabled,
    });
    setPrefs(next);
    soundController.playPop();
  };

  const handleToggleWeeklyEmail = () => {
    const next = saveAccountPreferences(currentUser.id, {
      ...prefs,
      emailNotifications: !prefs.emailNotifications,
    });
    setPrefs(next);
    soundController.playPop();
  };

  const avatarSrc = currentUser.avatarUrl || createInitialsAvatarDataUrl(currentUser.name);
  const weightKg = athlete?.weightKg || 83.5;
  const weightLbs = Math.round(weightKg * 2.20462);
  const blockShortTitle = program?.title
    ? program.title.split(" ").slice(0, 3).join(" ")
    : tx("Block A • Week 2", "Bloque A • Sem 2");

  return (
    <div className="mx-auto max-w-[480px] space-y-5 pb-6">
      <AthleteStatusBar
        blockTitle={blockShortTitle}
        streakDays={athlete?.currentStreakDays || 5}
        companion={companion}
        todayCompleted={todayWorkoutDone}
        onOpenGuidebook={() => onNavigateTab?.("path")}
        onGoToQuests={() => onNavigateTab?.("quests")}
        onGoToProfile={() => {}}
        onToggleViewMode={handleToggleProView}
      />

      {/* 1. Athlete Header & Weekly Streak Calendar */}
      <section className="bg-card/80 border border-border rounded-2xl p-4 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="relative w-15 h-15 rounded-full overflow-hidden border-2 border-[#4ae176] shrink-0 bg-secondary">
              <img
                src={avatarSrc}
                alt={currentUser.name}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-extrabold text-foreground truncate">
                  {currentUser.name}
                </h1>
                <span className="px-2 py-0.5 rounded-full bg-[#00b954]/20 text-[#4ae176] text-[10px] font-bold uppercase tracking-wider shrink-0">
                  {athlete?.squad || tx("PRO", "PRO")}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 truncate">
                {program?.title || tx("Apex Strength & Hypertrophy", "Fuerza e Hipertrofia")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => openSettingsModal("profile")}
            aria-label={tx("Open Protected Security & Account Settings", "Abrir perfil y seguridad")}
            className="flex items-center justify-center w-11 h-11 rounded-xl bg-secondary border border-border text-muted-foreground hover:text-foreground active:translate-y-0.5 transition-all cursor-pointer shrink-0"
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Visual 7-Day Streak Calendar */}
        <div className="bg-secondary/40 rounded-xl p-3 border border-border space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              {tx("Weekly Streak Calendar", "Calendario de Racha")}
            </span>
            <span className="text-[11px] font-bold text-[#4ae176] flex items-center gap-1 tabular-nums">
              <BadgeCheck className="w-3.5 h-3.5" aria-hidden="true" />
              {athlete?.currentStreakDays || 5}{tx("-Day Active", " Días Activo")}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-center">
            {streakWeek.map((day) => {
              const singleLetter = day.shortLabel.slice(0, 1).toUpperCase();
              const isTodayDone = day.isToday && day.status === "completed";
              return (
                <div
                  key={day.weekday}
                  title={`${day.shortLabel} ${day.dateLabel} (${day.status})`}
                  className="flex flex-col items-center gap-1"
                >
                  <span
                    className={`text-[11px] font-bold ${
                      day.isToday ? "text-foreground" : "text-muted-foreground"
                    }`}
                  >
                    {singleLetter}
                  </span>
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center ${
                      isTodayDone
                        ? "bg-[#00b954] text-[#002109] border-b-2 border-[#005321]"
                        : day.status === "completed"
                          ? "bg-[#00b954]/20 border border-[#4ae176]/40 text-[#4ae176]"
                          : day.status === "protected"
                            ? "bg-secondary border border-sky-400/50 text-sky-400"
                            : "bg-secondary/70 border border-border text-muted-foreground"
                    }`}
                  >
                    {day.status === "completed" ? (
                      <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                    ) : (
                      <Shield className="w-4 h-4" aria-hidden="true" />
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 2. Strength Progression & Personal Records */}
      <AthleteProgressView />

      {/* 3. Inline Editable Body Measurements Card */}
      <section className="bg-card/80 border border-border rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-extrabold text-foreground">
              {tx("Body Measurements", "Medidas Corporales")}
            </h2>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4ae176]">
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            {tx("Synced to Coach", "Sincronizado")}
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 bg-secondary/40 rounded-xl p-3 border border-border">
          <div className="min-w-0">
            <div className="text-base sm:text-lg font-extrabold text-foreground tabular-nums">
              {weightKg.toFixed(1)} kg <span className="text-xs font-normal text-muted-foreground">/ ~{weightLbs} lbs</span>
            </div>
            <div className="text-xs text-muted-foreground mt-0.5 tabular-nums">
              {tx("Height", "Altura")}: {athlete?.heightCm || 178} cm
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleAdjustWeight(-0.5)}
              aria-label={tx("Decrease weight by 0.5 kg", "Restar 0.5 kg")}
              className="w-12 h-12 rounded-xl bg-secondary border border-border border-b-4 border-b-background text-foreground font-bold text-xs active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer"
            >
              -0.5
            </button>
            <button
              type="button"
              onClick={() => handleAdjustWeight(0.5)}
              aria-label={tx("Increase weight by 0.5 kg", "Sumar 0.5 kg")}
              className="w-12 h-12 rounded-xl bg-primary text-primary-foreground border-b-4 border-neutral-400 font-bold text-xs active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer"
            >
              +0.5
            </button>
          </div>
        </div>
      </section>

      {/* 4. Account & Security Settings Quick List */}
      <section
        id="account-settings"
        className="bg-card/80 border border-border rounded-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <h2 className="text-sm sm:text-base font-extrabold text-foreground">
            {tx("Account & Security Settings", "Cuenta y Seguridad")}
          </h2>
          <ShieldCheck className="w-4 h-4 text-[#4ae176]" aria-hidden="true" />
        </div>

        <div className="divide-y divide-border/70">
          {/* Profile Photo & Avatar Presets */}
          <button
            type="button"
            onClick={() => openSettingsModal("profile")}
            className="w-full px-4 py-3.5 min-h-[48px] flex items-center justify-between hover:bg-secondary/60 transition-colors text-left cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <Smile className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-medium text-foreground">
                {tx("Profile Photo & Avatar Presets", "Foto de Perfil y Avatares")}
              </span>
            </div>
            <ChevronRight className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
          </button>

          {/* Protected Password Change & 2FA Switch */}
          <div className="px-4 py-3 min-h-[52px] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => openSettingsModal("security")}
              className="flex items-center gap-3 text-left flex-1 min-w-0 cursor-pointer group"
            >
              <Lock className="w-4 h-4 text-[#4ae176] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-medium text-foreground group-hover:underline">
                  {tx("Protected Password Change", "Cambio de Contraseña Seguro")}
                </div>
                <div className="text-[11px] font-semibold text-[#4ae176]">
                  {prefs.twoFactorEnabled
                    ? tx("2FA Switch Active", "2FA Activado")
                    : tx("Tap to change password · Toggle 2FA", "Toca para cambiar clave")}
                </div>
              </div>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.twoFactorEnabled}
              aria-label={tx("Toggle 2FA", "Alternar 2FA")}
              onClick={handleToggleTwoFactor}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center cursor-pointer shrink-0 ${
                prefs.twoFactorEnabled
                  ? "bg-[#00b954] justify-end"
                  : "bg-secondary border border-border justify-start"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-primary shadow" />
            </button>
          </div>

          {/* EN / ES Language Switch */}
          <div className="px-4 py-3 min-h-[48px] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono font-bold text-muted-foreground">A/文</span>
              <span className="text-xs sm:text-sm font-medium text-foreground">
                {tx("Language", "Idioma")}
              </span>
            </div>
            <div className="flex bg-secondary rounded-lg p-0.5 border border-border">
              <button
                type="button"
                onClick={() => setLocale("en")}
                className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                  !isEs ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLocale("es")}
                className={`px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer ${
                  isEs ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                }`}
              >
                ES
              </button>
            </div>
          </div>

          {/* Dark Mode Switch */}
          <div className="px-4 py-3 min-h-[48px] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Moon className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-medium text-foreground">
                {tx("Dark Mode", "Modo Oscuro")}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isDarkTheme}
              aria-label={tx("Toggle Dark Mode", "Alternar Modo Oscuro")}
              onClick={handleToggleDarkTheme}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center cursor-pointer ${
                isDarkTheme
                  ? "bg-[#00b954] justify-end"
                  : "bg-secondary border border-border justify-start"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-primary shadow" />
            </button>
          </div>

          {/* Sound Effects Switch */}
          <div className="px-4 py-3 min-h-[48px] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Volume2 className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-medium text-foreground">
                {tx("Sound Effects", "Efectos de Sonido")}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!sfxMuted}
              aria-label={tx("Toggle Sound Effects", "Alternar Sonido")}
              onClick={handleToggleSound}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center cursor-pointer ${
                !sfxMuted
                  ? "bg-[#00b954] justify-end"
                  : "bg-secondary border border-border justify-start"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-primary shadow" />
            </button>
          </div>

          {/* Pro View Switch */}
          <div className="px-4 py-3 min-h-[48px] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Zap className="w-4 h-4 text-warning" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-medium text-foreground">
                {tx("Pro View (Minimalist)", "Vista Pro (Minimalista)")}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={companion.mode === "pro_minimalist"}
              aria-label={tx("Toggle Pro View", "Alternar Vista Pro")}
              onClick={handleToggleProView}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center cursor-pointer ${
                companion.mode === "pro_minimalist"
                  ? "bg-[#00b954] justify-end"
                  : "bg-secondary border border-border justify-start"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-primary shadow" />
            </button>
          </div>

          {/* Weekly Summary Email Switch */}
          <div className="px-4 py-3 min-h-[48px] flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Mail className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
              <span className="text-xs sm:text-sm font-medium text-foreground">
                {tx("Weekly Summary Email", "Resumen Semanal por Correo")}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.emailNotifications}
              aria-label={tx("Toggle Weekly Summary Email", "Alternar Resumen Semanal")}
              onClick={handleToggleWeeklyEmail}
              className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center cursor-pointer ${
                prefs.emailNotifications
                  ? "bg-[#00b954] justify-end"
                  : "bg-secondary border border-border justify-start"
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-primary shadow" />
            </button>
          </div>
        </div>
      </section>

      <ProfileSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialTab={settingsTab}
      />
    </div>
  );
}
