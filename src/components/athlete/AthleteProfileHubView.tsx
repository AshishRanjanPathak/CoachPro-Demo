"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import { createInitialsAvatarDataUrl } from "@/lib/accountSecurity";
import { loadCompanionState } from "@/lib/companion";
import { buildStreakCalendarWeek } from "@/lib/athleteQuests";
import { getCurrentWeekDates, getTodayIsoDate, getTodayWeekdayKey } from "@/lib/coachSchedule";
import { useLanguage } from "@/lib/i18n";
import { AthleteProgressView } from "@/components/athlete/AthleteProgressView";
import { ProfileSettingsDialog } from "@/components/shared/ProfileSettingsDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Check, Flame, Shield, Sliders } from "lucide-react";

export function AthleteProfileHubView() {
  const { state, currentUser } = useAuth();
  const { locale, tx } = useLanguage();
  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, plannedSets } = resolveActiveSessionContext(state);

  const [companion, setCompanion] = useState(loadCompanionState);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const todayWeekday = useMemo(() => getTodayWeekdayKey(), []);
  const weekDates = useMemo(() => getCurrentWeekDates(new Date(), locale), [locale]);

  useEffect(() => {
    const sync = () => setCompanion(loadCompanionState());
    sync();
    window.addEventListener("coachpro_bonobo_updated", sync);
    return () => window.removeEventListener("coachpro_bonobo_updated", sync);
  }, []);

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

  const avatarSrc = currentUser.avatarUrl || createInitialsAvatarDataUrl(currentUser.name);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Athlete Identity & Account Security Trigger */}
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src={avatarSrc}
            alt={currentUser.name}
            className="w-14 h-14 rounded-full object-cover border-2 border-border shrink-0"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-extrabold text-foreground truncate">{currentUser.name}</h1>
              {athlete?.squad && (
                <Badge variant="outline" className="text-[10px]">
                  {athlete.squad}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 truncate">
              {athlete?.trainingGoal || tx("Consistent Strength & Health", "Fuerza y Salud Constante")}
            </p>
            <p className="text-[11px] font-mono text-muted-foreground mt-1 tabular-nums">
              {athlete?.weightKg || 83.5} kg • {athlete?.heightCm || 178} cm
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => setSettingsOpen(true)}
          className="min-h-[44px] px-4 rounded-xl text-xs font-bold gap-2 cursor-pointer shrink-0"
        >
          <Sliders className="w-4 h-4" aria-hidden="true" />
          <span>{tx("Profile & Security Settings", "Perfil y Seguridad")}</span>
        </Button>
      </section>

      {/* Weekly Streak Calendar (Green Check + Blue Freeze Shield) */}
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-warning fill-warning" aria-hidden="true" />
            <h2 className="text-sm sm:text-base font-extrabold text-foreground">
              {tx("Weekly Streak Calendar", "Calendario de Racha Semanal")}
            </h2>
          </div>
          <Badge variant="outline" className="font-mono text-xs tabular-nums border-warning/40 text-warning">
            {athlete?.currentStreakDays || 5} {tx("day streak", "días seguidos")} ·{" "}
            {companion.streakFreezeCount ?? 1} 🛡️
          </Badge>
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-2">
          {streakWeek.map((day) => (
            <div
              key={day.weekday}
              className={`rounded-xl border p-2 flex flex-col items-center justify-center text-center gap-1 ${
                day.isToday
                  ? "border-warning/60 bg-warning/10"
                  : "border-border bg-secondary/40"
              }`}
            >
              <span className="text-[10px] font-bold uppercase text-foreground">
                {day.shortLabel}
              </span>
              <span className="text-[9px] font-mono text-muted-foreground whitespace-nowrap">
                {day.dateLabel}
              </span>
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center mt-0.5 ${
                  day.status === "completed"
                    ? "bg-[#00b954] text-[#002109]"
                    : day.status === "protected"
                      ? "bg-sky-500/20 text-sky-400 border border-sky-500/40"
                      : "bg-background border border-border text-muted-foreground"
                }`}
              >
                {day.status === "completed" ? (
                  <Check className="w-4 h-4 stroke-[3]" aria-hidden="true" />
                ) : day.status === "protected" ? (
                  <Shield className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                ) : (
                  <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/40" />
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Personal Records & Strength Progression Chart */}
      <AthleteProgressView />

      <ProfileSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialTab="profile"
      />
    </div>
  );
}
