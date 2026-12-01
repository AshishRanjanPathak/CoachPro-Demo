"use client";

import React, { useState, useMemo, useEffect } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { AthleteProfile } from "@/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { CalendarCheck, Clock, Send } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import {
  getTodayWeekdayKey,
  getTodayIsoDate,
  getCurrentWeekDates,
  getWeekdayLabel,
  getScheduledSessionsForWeekday,
  getAthletesLoggedOrCompletedToday,
  markCoachSummarySeenToday,
  loadCoachNudges,
} from "@/lib/coachSchedule";

interface DailyCoachSummaryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectAthlete: (athlete: AthleteProfile) => void;
  onNudgeSent?: (message: string) => void;
}

export function DailyCoachSummaryDialog({
  open,
  onOpenChange,
  onSelectAthlete,
  onNudgeSent,
}: DailyCoachSummaryDialogProps) {
  const { state, sendFriendlyNudge, sendBulkFriendlyNudge } = useAuth();
  const { locale, isEs, tx } = useLanguage();
  const [summaryTab, setSummaryTab] = useState<"completed" | "scheduled">("completed");
  const [nudgedTodayIds, setNudgedTodayIds] = useState<string[]>([]);

  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const todayWeekday = useMemo(() => getTodayWeekdayKey(), []);
  const todayShortDate = useMemo(
    () => getCurrentWeekDates(new Date(), locale)[todayWeekday].shortDateLabel,
    [locale, todayWeekday]
  );

  useEffect(() => {
    const syncNudges = () => {
      const todayNudges = loadCoachNudges()
        .filter((n) => n.date === getTodayIsoDate())
        .map((n) => n.athleteId);
      setNudgedTodayIds(todayNudges);
    };
    syncNudges();
    window.addEventListener("coachpro_nudge_updated", syncNudges);
    return () => window.removeEventListener("coachpro_nudge_updated", syncNudges);
  }, []);

  const completedOrLoggedToday = useMemo(
    () =>
      getAthletesLoggedOrCompletedToday(
        state.athletes,
        state.programs,
        state.activeSession,
        todayIso
      ),
    [state.athletes, state.programs, state.activeSession, todayIso]
  );

  const todayScheduledSessions = useMemo(
    () =>
      getScheduledSessionsForWeekday(
        state.athletes,
        state.programs,
        state.activeSession,
        todayWeekday,
        todayIso
      ),
    [state.athletes, state.programs, state.activeSession, todayWeekday, todayIso]
  );

  const pendingTodayIds = useMemo(
    () =>
      todayScheduledSessions
        .filter((s) => s.logStatus === "pending" && !nudgedTodayIds.includes(s.athlete.id))
        .map((s) => s.athlete.id),
    [todayScheduledSessions, nudgedTodayIds]
  );

  const handleClose = () => {
    markCoachSummarySeenToday();
    onOpenChange(false);
  };

  const handleNudgeOne = (athlete: AthleteProfile) => {
    sendFriendlyNudge(athlete.id);
    onNudgeSent?.(
      isEs
        ? `Aviso amable enviado a ${athlete.name} (chat + campana).`
        : `Friendly nudge sent to ${athlete.name} (Chat + Bell reminder).`
    );
  };

  const handleNudgeAllPending = () => {
    if (pendingTodayIds.length === 0) return;
    const count = sendBulkFriendlyNudge(pendingTodayIds);
    onNudgeSent?.(
      isEs
        ? `Aviso amable enviado a ${count} atletas pendientes hoy.`
        : `Friendly nudge sent to ${count} pending athlete${count === 1 ? "" : "s"} today.`
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) markCoachSummarySeenToday();
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-xl max-h-[88dvh] overflow-y-auto bg-card border-border ring-1 ring-foreground/15 text-foreground rounded-2xl p-4 sm:p-6 shadow-2xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
              <CalendarCheck className="w-5 h-5 text-brand shrink-0" aria-hidden="true" />
              <span>
                {tx("Today's Training Summary", "Resumen de Entrenos de Hoy")} —{" "}
                {getWeekdayLabel(todayWeekday, locale, "full")}, {todayShortDate}
              </span>
            </DialogTitle>
            <Badge variant="outline" className="text-[11px] font-mono tabular-nums">
              {completedOrLoggedToday.length} {tx("active/done", "activos/listos")} ·{" "}
              {todayScheduledSessions.length} {tx("scheduled", "programados")}
            </Badge>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            {tx(
              "Clients who completed or logged sets today, plus everyone scheduled for today's workouts.",
              "Atletas que completaron o registraron series hoy y quienes tienen sesión programada hoy."
            )}
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={summaryTab}
          onValueChange={(v) => setSummaryTab(v as "completed" | "scheduled")}
          className="mt-1"
        >
          <TabsList className="grid grid-cols-2 w-full h-10">
            <TabsTrigger value="completed" className="text-xs sm:text-sm font-semibold">
              {tx("Logged Today", "Registrados Hoy")} ({completedOrLoggedToday.length})
            </TabsTrigger>
            <TabsTrigger value="scheduled" className="text-xs sm:text-sm font-semibold">
              {getWeekdayLabel(todayWeekday, locale, "short")} ({todayScheduledSessions.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="completed" className="pt-3">
            {completedOrLoggedToday.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-border text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">
                  {tx("No workouts logged yet today.", "Aún no hay entrenos registrados hoy.")}
                </p>
                <p>
                  {isEs
                    ? `${todayScheduledSessions.length} atletas tienen sesión programada hoy.`
                    : `${todayScheduledSessions.length} athletes have sessions scheduled today.`}
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {completedOrLoggedToday.map((entry) => {
                  const isDone = entry.logStatus === "completed";
                  return (
                    <div
                      key={entry.athlete.id}
                      className="p-3 rounded-xl border border-border bg-secondary/30 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={entry.athlete.avatarUrl}
                          alt=""
                          className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-foreground truncate">
                              {entry.athlete.name}
                            </span>
                            <Badge
                              variant={isDone ? "outline" : "secondary"}
                              className={
                                isDone
                                  ? "text-[10px] py-0 px-1.5 border-success/30 bg-success/10 text-success"
                                  : "text-[10px] py-0 px-1.5"
                              }
                            >
                              {isDone
                                ? tx("Completed", "Completado")
                                : isEs
                                  ? `${entry.loggedSetsCount}/${entry.plannedSetsCount} series`
                                  : `${entry.loggedSetsCount}/${entry.plannedSetsCount} sets`}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {entry.programDay?.name ||
                              entry.program?.title ||
                              tx("Strength Session", "Sesión de Fuerza")}
                            {entry.lastExerciseName ? ` • ${entry.lastExerciseName}` : ""}
                          </p>
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          handleClose();
                          onSelectAthlete(entry.athlete);
                        }}
                        className="h-8 px-3 text-xs font-semibold shrink-0 rounded-lg"
                      >
                        {tx("Inspect", "Ver")}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="scheduled" className="pt-3 space-y-2.5">
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {todayScheduledSessions.map((entry) => {
                const isDone = entry.logStatus === "completed";
                const isPartial = entry.logStatus === "logged_partial";
                const isNudged = nudgedTodayIds.includes(entry.athlete.id);
                return (
                  <div
                    key={entry.athlete.id}
                    className="p-3 rounded-xl border border-border bg-secondary/25 flex items-center justify-between gap-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={entry.athlete.avatarUrl}
                        alt=""
                        className="w-8 h-8 rounded-full object-cover border border-border shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs sm:text-sm font-semibold text-foreground truncate">
                            {entry.athlete.name}
                          </span>
                          {isDone ? (
                            <Badge
                              variant="outline"
                              className="text-[10px] py-0 px-1.5 border-success/30 bg-success/10 text-success"
                            >
                              {tx("Done", "Listo")}
                            </Badge>
                          ) : isPartial ? (
                            <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                              {entry.loggedSetsCount}/{entry.plannedSetsCount}
                            </Badge>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground font-mono">
                              <Clock className="w-3 h-3" aria-hidden="true" />
                              {tx("Pending", "Pendiente")}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {entry.prescriptions.length > 0
                            ? entry.prescriptions.map((r) => r.exerciseName).join(" · ")
                            : entry.programDay?.name || tx("Scheduled workout", "Entreno del día")}
                        </p>
                      </div>
                    </div>

                    {!isDone && (
                      <Button
                        type="button"
                        variant={isNudged ? "ghost" : "outline"}
                        size="sm"
                        disabled={isNudged}
                        onClick={() => handleNudgeOne(entry.athlete)}
                        className="h-8 px-2.5 text-xs font-semibold gap-1 shrink-0 rounded-lg"
                      >
                        <Send className="w-3 h-3" aria-hidden="true" />
                        <span>{isNudged ? tx("Nudged", "Enviado") : tx("Nudge", "Avisar")}</span>
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>

            {pendingTodayIds.length > 0 && (
              <div className="flex items-center justify-between pt-2 border-t border-border">
                <span className="text-xs text-muted-foreground">
                  {isEs
                    ? `${pendingTodayIds.length} atletas aún no han registrado hoy`
                    : `${pendingTodayIds.length} athlete${pendingTodayIds.length === 1 ? "" : "s"} haven't logged yet`}
                </span>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={handleNudgeAllPending}
                  className="h-9 px-3.5 text-xs font-semibold rounded-xl gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isEs
                      ? `Enviar Aviso (${pendingTodayIds.length})`
                      : `Nudge All Pending (${pendingTodayIds.length})`}
                  </span>
                </Button>
              </div>
            )}
          </TabsContent>
        </Tabs>

        <DialogFooter className="mx-0 mb-0 rounded-none bg-transparent border-t border-border pt-3 px-0 pb-0 sm:justify-between">
          <span className="text-[11px] text-muted-foreground hidden sm:inline">
            {tx(
              "Shows once daily — reopen anytime from Today's Summary.",
              "Se muestra 1 vez al día — ábrelo cuando quieras en Resumen de Hoy."
            )}
          </span>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleClose}
            className="h-9 px-4 text-xs font-semibold rounded-xl"
          >
            {tx("Got It", "Entendido")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
