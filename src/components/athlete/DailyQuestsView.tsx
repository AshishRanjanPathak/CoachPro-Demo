"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveAthlete, resolveActiveSessionContext } from "@/lib/store";
import { buildAthleteDailyQuests } from "@/lib/athleteQuests";
import { getTodayIsoDate } from "@/lib/coachSchedule";
import {
  buyStreakFreezeWithBananas,
  loadCompanionState,
  saveCompanionState,
} from "@/lib/companion";
import { soundController } from "@/lib/audio";
import { useLanguage } from "@/lib/i18n";
import { AthleteStatusBar } from "@/components/athlete/AthleteStatusBar";
import { BonoboCompanionCard } from "@/components/companion/BonoboCompanionCard";
import { BonoboAssistantSheet } from "@/components/companion/BonoboAssistantSheet";
import { FlyingSnackOverlay } from "@/components/companion/FlyingSnackOverlay";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, ChevronRight, Shield, Trophy } from "lucide-react";

interface DailyQuestsViewProps {
  onNavigateTab: (tab: "path" | "quests" | "coach" | "profile") => void;
}

export function DailyQuestsView({ onNavigateTab }: DailyQuestsViewProps) {
  const { state, currentUser } = useAuth();
  const { locale, tx } = useLanguage();
  const athlete = resolveActiveAthlete(state, currentUser?.id);
  const { session, program, plannedSets } = resolveActiveSessionContext(state);
  const [companion, setCompanion] = useState(loadCompanionState);
  const [bonoboOpen, setBonoboOpen] = useState(false);
  const [freezeNotice, setFreezeNotice] = useState<string | null>(null);

  const todayIso = useMemo(() => getTodayIsoDate(), []);

  useEffect(() => {
    const sync = () => setCompanion(loadCompanionState());
    sync();
    window.addEventListener("coachpro_bonobo_updated", sync);
    return () => window.removeEventListener("coachpro_bonobo_updated", sync);
  }, []);

  const hasCheckedInToday = (state.checkIns || []).some(
    (c) => (c.athleteId === currentUser.id || c.athleteId === "usr-athlete-1") && c.date?.slice(0, 10) === todayIso
  );

  const quests = useMemo(
    () =>
      buildAthleteDailyQuests({
        completedSets: session.sets.length,
        plannedSets,
        sessionStatus: session.status,
        hasCheckedInToday,
        hasHydratedToday: companion.hasHydratedToday,
        locale,
      }),
    [session.sets.length, plannedSets, session.status, hasCheckedInToday, companion.hasHydratedToday, locale]
  );

  const completedQuestsCount = quests.filter((q) => q.completed).length;

  const handleBuyFreeze = () => {
    const res = buyStreakFreezeWithBananas(3);
    if (!res.success) {
      setFreezeNotice(
        tx(
          "You need 3 bananas to equip another Streak Freeze shield. Complete workouts to earn bananas!",
          "Necesitas 3 plátanos para equipar otro Escudo de Racha."
        )
      );
    } else {
      soundController.playChime();
      setCompanion(res.state);
      setFreezeNotice(
        tx(
          "Streak Freeze equipped! Your streak stays safe if you ever miss a scheduled session.",
          "¡Escudo equipado! Tu racha estará protegida si faltas algún día."
        )
      );
    }
    window.setTimeout(() => setFreezeNotice(null), 3800);
  };

  const handleToggleViewMode = () => {
    const current = loadCompanionState();
    const nextMode = current.mode === "gamified" ? "pro_minimalist" : "gamified";
    const updated = { ...current, mode: nextMode as "gamified" | "pro_minimalist" };
    saveCompanionState(updated);
    setCompanion(updated);
    onNavigateTab("path");
  };

  const blockShortTitle = program?.title
    ? program.title.split(" ").slice(0, 3).join(" ")
    : tx("Block A • Week 2", "Bloque A • Sem 2");

  const freezeCount = companion.streakFreezeCount ?? 1;
  const isCompleted =
    session.status === "completed" || (plannedSets > 0 && session.sets.length >= plannedSets);

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-6">
      <FlyingSnackOverlay />

      <AthleteStatusBar
        blockTitle={blockShortTitle}
        streakDays={athlete?.currentStreakDays || 5}
        companion={companion}
        todayCompleted={isCompleted}
        onOpenGuidebook={() => onNavigateTab("path")}
        onGoToQuests={() => {}}
        onGoToProfile={() => onNavigateTab("profile")}
        onToggleViewMode={handleToggleViewMode}
      />

      {/* Daily Quests Card */}
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3.5 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-warning" aria-hidden="true" />
            <h2 className="text-base font-extrabold text-foreground tracking-tight">
              {tx("Daily Quests", "Misiones Diarias")}
            </h2>
          </div>
          <Badge variant="outline" className="font-mono text-xs tabular-nums border-warning/40 text-warning">
            {completedQuestsCount} / {quests.length} {tx("Done", "Listas")}
          </Badge>
        </div>

        <div className="space-y-2.5">
          {quests.map((q) => {
            const pct = Math.min(100, Math.round((q.progress / q.target) * 100));
            return (
              <div
                key={q.id}
                className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                  q.completed ? "border-[#00b954]/40 bg-[#00b954]/10" : "border-border bg-secondary/40"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-foreground flex items-center gap-1.5">
                      {q.completed && (
                        <CheckCircle2 className="w-4 h-4 text-[#00b954] shrink-0" aria-hidden="true" />
                      )}
                      <span>{q.title}</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">{q.subtitle}</p>
                  </div>

                  {!q.completed && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(q.actionTab)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold flex items-center gap-0.5 cursor-pointer hover:opacity-90"
                    >
                      <span>{tx("Go", "Ir")}</span>
                      <ChevronRight className="w-3 h-3" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-muted-foreground">
                      {q.progress} / {q.target}
                    </span>
                    <span className="text-warning font-bold">
                      +{q.xpReward} XP{q.bananaReward > 0 ? ` • +${q.bananaReward} 🍌` : ""}
                    </span>
                  </div>
                  <Progress value={pct} className="h-2" />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Streak Freeze & Protection Shop */}
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 text-sky-400 fill-sky-400/20" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-foreground">
                  {tx("Streak Freeze Shield", "Escudo Protector de Racha")}
                </h3>
                <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
                  {freezeCount} {tx("equipped", "activos")}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5 leading-snug">
                {tx(
                  "Covers a busy rest day automatically. Injury check-ins always protect your streak for free.",
                  "Cubre un día de descanso o viaje. Reportar molestias siempre protege tu racha gratis."
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleBuyFreeze}
            className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-secondary border border-border border-b-4 border-b-background hover:bg-secondary/80 active:translate-y-0.5 active:border-b-0 text-xs font-extrabold text-foreground transition-all cursor-pointer shrink-0"
          >
            {tx("Equip Shield (3 🍌)", "Equipar Escudo (3 🍌)")}
          </button>
        </div>

        {freezeNotice && (
          <p role="status" className="text-xs font-semibold text-sky-400 px-1">
            {freezeNotice}
          </p>
        )}
      </section>

      {/* Full Barnaby Companion Card (Evolutions, Feed Bananas, Outfits, Colors, Sound, AI Chat) */}
      <BonoboCompanionCard onOpenAssistant={() => setBonoboOpen(true)} />

      <Dialog open={bonoboOpen} onOpenChange={setBonoboOpen}>
        <DialogContent showCloseButton={false} className="p-0 border-0 bg-transparent sm:max-w-xl ring-0">
          <BonoboAssistantSheet onClose={() => setBonoboOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
