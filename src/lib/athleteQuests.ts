/**
 * Duolingo-Inspired Athlete Path Nodes, Daily Quests & Streak Calendar Helpers (EN / ES).
 */

import { AthleteProfile, Program, WeekdayKey, WorkoutSession } from "@/types";
import { CompanionState } from "@/lib/companion";
import { ALL_WEEKDAYS, getWeekdayLabel, WeekDayDateInfo } from "@/lib/coachSchedule";
import {
  getQuestTierForLevel,
  getWeeklyChestRequiredDays,
  type QuestTier,
} from "@/lib/companionCurve";
import { isXpEligibleSet } from "@/lib/programSections";
import { AppLocale } from "@/lib/i18n";

export interface DailyQuestItem {
  id: "readiness_checkin" | "daily_workout" | "hydrate_micro";
  title: string;
  subtitle: string;
  progress: number;
  target: number;
  xpReward: number;
  bananaReward: number;
  completed: boolean;
  tier?: QuestTier;
  actionTab: "path" | "coach" | "quests";
}

export interface BuildDailyQuestsParams {
  completedSets: number;
  plannedSets: number;
  sessionStatus: WorkoutSession["status"];
  isRestDay?: boolean;
  hasCheckedInToday: boolean;
  hasHydratedToday: boolean;
  level?: number;
  locale?: AppLocale;
}

export function buildAthleteDailyQuests({
  completedSets,
  plannedSets,
  sessionStatus,
  isRestDay = false,
  hasCheckedInToday,
  hasHydratedToday,
  level = 1,
  locale = "en",
}: BuildDailyQuestsParams): DailyQuestItem[] {
  const isEs = locale === "es";
  const tier = getQuestTierForLevel(level);
  const workoutCompleted = isRestDay
    ? completedSets > 0 || hasCheckedInToday
    : sessionStatus === "completed" || (plannedSets > 0 && completedSets >= plannedSets);
  const safeTarget = isRestDay ? 1 : Math.max(1, plannedSets || 1);
  const safeProgress = workoutCompleted ? safeTarget : Math.min(completedSets, safeTarget);

  const workoutSubtitle = isRestDay
    ? isEs
      ? "Descanso programado • Protege tu racha con tu chequeo"
      : "Scheduled rest day • Protect your streak with recovery"
    : tier === "apex"
      ? isEs
        ? "Busca sobrecarga progresiva (+peso/reps) y RPE en cada serie"
        : "Aim for progressive overload & log RPE on every Main Set"
      : tier === "veteran"
        ? isEs
          ? "Iguala o supera tu objetivo en ≥2 ejercicios con RPE"
          : "Match or beat targets on ≥2 lifts with RPE logged"
        : tier === "challenger"
          ? isEs
            ? "Registra tus series manualmente para ganar XP completo"
            : "Log Main Sets manually for full XP (Done as Planned = bonus only)"
          : isEs
            ? "Registra series o usa Hecho Según Plan"
            : "Log sets step-by-step or tap Done as Planned";

  const checkInSubtitle =
    tier === "apex" || tier === "veteran"
      ? isEs
        ? "Chequeo completo de sueño, fatiga y molestias"
        : "Complete sleep, soreness & recovery check-in"
      : isEs
        ? "Registra horas de sueño, fatiga o molestias"
        : "Log sleep, soreness & fatigue safely";

  const hydrationSubtitle =
    tier === "apex" || tier === "veteran"
      ? isEs
        ? "Mantén tu racha diaria de hidratación"
        : "Keep your hydration streak alive for peak output"
      : isEs
        ? "Suma agua hoy para proteger tu rendimiento"
        : "Log hydration today to fuel recovery";

  return [
    {
      id: "readiness_checkin",
      title: isEs ? "Chequeo de Energía" : "Morning Readiness Check-In",
      subtitle: checkInSubtitle,
      progress: hasCheckedInToday ? 1 : 0,
      target: 1,
      xpReward: 25,
      bananaReward: 1,
      completed: hasCheckedInToday,
      tier,
      actionTab: "coach",
    },
    {
      id: "daily_workout",
      title: isRestDay
        ? isEs
          ? "Recuperación Activa o Sesión Extra"
          : "Active Recovery or Bonus Session"
        : isEs
          ? "Completa tu Sesión de Hoy"
          : "Complete Today's Path Session",
      subtitle: workoutSubtitle,
      progress: safeProgress,
      target: safeTarget,
      xpReward: 50,
      bananaReward: 2,
      completed: workoutCompleted,
      tier,
      actionTab: "path",
    },
    {
      id: "hydrate_micro",
      title: isEs ? "Hidratación y Micro-Hábito" : "Hydration Micro-Win",
      subtitle: hydrationSubtitle,
      progress: hasHydratedToday ? 1 : 0,
      target: 1,
      xpReward: 15,
      bananaReward: 0,
      completed: hasHydratedToday,
      tier,
      actionTab: "path",
    },
  ];
}

export interface WeeklyBossChallenge {
  id: "zero_missed" | "rpe_discipline" | "pr_hunter";
  tier: QuestTier;
  title: string;
  subtitle: string;
  progress: number;
  target: number;
  rewardLabel: string;
  completed: boolean;
}

export function buildWeeklyBossChallenge(params: {
  weekKey: string;
  level: number;
  sessionsThisWeek: number;
  scheduledDaysPerWeek: number;
  weeklyPrCount: number;
  locale?: AppLocale;
}): WeeklyBossChallenge {
  const isEs = params.locale === "es";
  const tier = getQuestTierForLevel(params.level);
  const weekNum = Number(params.weekKey.replaceAll("-", "")) || 1;
  const variant = weekNum % 3;
  const targetSessions = getWeeklyChestRequiredDays(params.level, params.scheduledDaysPerWeek);

  if (variant === 1) {
    const targetPrs = tier === "apex" ? 2 : 1;
    const progress = Math.min(targetPrs, Math.max(0, params.weeklyPrCount));
    return {
      id: "pr_hunter",
      tier,
      title: isEs ? "Desafío Semanal: Cazador de PRs" : "Weekly Boss: PR Hunter",
      subtitle: isEs
        ? `Logra ${targetPrs} récord(s) verificado(s) en Bloque Principal`
        : `Hit ${targetPrs} verified Main Set PR${targetPrs === 1 ? "" : "s"} this week`,
      progress,
      target: targetPrs,
      rewardLabel: "+40 XP / PR • +2 🍌",
      completed: progress >= targetPrs,
    };
  }

  if (variant === 2) {
    const progress = Math.min(targetSessions, Math.max(0, params.sessionsThisWeek));
    return {
      id: "rpe_discipline",
      tier,
      title: isEs ? "Desafío Semanal: Disciplina RPE" : "Weekly Boss: RPE Discipline",
      subtitle: isEs
        ? `Completa ${targetSessions} sesiones registrando tu esfuerzo real`
        : `Log ${targetSessions} Main Set sessions with honest RPE tracking`,
      progress,
      target: targetSessions,
      rewardLabel: "+25 XP • +2 🍌",
      completed: progress >= targetSessions,
    };
  }

  const progress = Math.min(targetSessions, Math.max(0, params.sessionsThisWeek));
  return {
    id: "zero_missed",
    tier,
    title: isEs ? "Desafío Semanal: Semana Perfecta" : "Weekly Boss: Zero Missed Days",
    subtitle: isEs
      ? `Completa ${targetSessions} sesiones programadas esta semana`
      : `Complete ${targetSessions} scheduled sessions this week`,
    progress,
    target: targetSessions,
    rewardLabel: "+25 XP • +2 🍌",
    completed: progress >= targetSessions,
  };
}

export type PathNodeKind = "completed" | "active" | "chest" | "recovery" | "benchmark";

export interface TrainingPathNode {
  id: string;
  kind: PathNodeKind;
  eyebrow: string;
  title: string;
  subtitle?: string;
  weekday?: WeekdayKey;
  dateLabel?: string;
  align: "left" | "center" | "right";
  completed: boolean;
  locked?: boolean;
}

export interface BuildPathNodesParams {
  athlete?: AthleteProfile;
  program?: Program;
  session: WorkoutSession;
  plannedSets: number;
  isRestDay?: boolean;
  hasCheckedInToday: boolean;
  companion: CompanionState;
  weekDates: Record<WeekdayKey, WeekDayDateInfo>;
  todayWeekday: WeekdayKey;
  locale?: AppLocale;
}

export function buildTrainingPathNodes({
  athlete,
  program,
  session,
  plannedSets,
  isRestDay = false,
  hasCheckedInToday,
  companion,
  weekDates,
  todayWeekday,
  locale = "en",
}: BuildPathNodesParams): TrainingPathNode[] {
  const isEs = locale === "es";
  const weekKey = weekDates.mon.isoDate;
  const activeDays =
    athlete?.scheduledWeekdays && athlete.scheduledWeekdays.length > 0
      ? athlete.scheduledWeekdays
      : (["mon", "tue", "thu", "fri"] as WeekdayKey[]);

  const todayIdx = ALL_WEEKDAYS.indexOf(todayWeekday);
  const pastDay =
    [...activeDays]
      .reverse()
      .find((d) => ALL_WEEKDAYS.indexOf(d) < todayIdx) || "mon";
  const futureDay =
    activeDays.find((d) => ALL_WEEKDAYS.indexOf(d) > todayIdx) ||
    activeDays[activeDays.length - 1] ||
    "fri";

  const mainSetsCount = session.sets.filter(isXpEligibleSet).length;
  const isTodayDone = isRestDay
    ? hasCheckedInToday || mainSetsCount > 0
    : session.status === "completed" || (plannedSets > 0 && mainSetsCount >= plannedSets);
  const weekEnd = weekDates.sun.isoDate;
  const weekCompletedDates = new Set(
    (companion.completedWorkoutDates || []).filter(
      (d) => d >= weekKey && (!weekEnd || d <= weekEnd)
    )
  );
  const todayIso = weekDates[todayWeekday]?.isoDate;
  const sessionsThisWeekCount =
    weekCompletedDates.size +
    (isTodayDone && (!todayIso || !weekCompletedDates.has(todayIso)) ? 1 : 0);
  const chestClaimed = companion.claimedBonusChestWeek === weekKey;
  const requiredChestSessions = getWeeklyChestRequiredDays(companion.level, activeDays.length);
  const chestUnlocked = sessionsThisWeekCount >= requiredChestSessions;

  const pastIso = weekDates[pastDay]?.isoDate;
  const pastSessionDone = Boolean(
    (pastIso && weekCompletedDates.has(pastIso)) ||
      (pastIso && athlete?.lastWorkoutDate === pastIso)
  );
  const pastLabel = `${getWeekdayLabel(pastDay, locale, "short")} ${weekDates[pastDay].shortDateLabel}`;
  const todayLabel = `${getWeekdayLabel(todayWeekday, locale, "short")} ${weekDates[todayWeekday].shortDateLabel}`;
  const futureLabel = `${getWeekdayLabel(futureDay, locale, "short")} ${weekDates[futureDay].shortDateLabel}`;

  const programDays = program?.days || [];
  const pastProgramDay = programDays.find((d) => d.weekdays?.includes(pastDay)) || programDays[0];
  const benchmarkDay = programDays[programDays.length - 1];

  return [
    {
      id: "node-past-session",
      kind: "completed",
      eyebrow: pastSessionDone
        ? isEs
          ? "REGISTRADO"
          : "LOGGED"
        : isEs
          ? "SIN REGISTRO"
          : "UNLOGGED",
      title: pastLabel,
      subtitle: pastProgramDay?.name || (isEs ? "Bloque Base" : "Foundation Block"),
      weekday: pastDay,
      dateLabel: weekDates[pastDay].shortDateLabel,
      align: "left",
      completed: pastSessionDone,
    },
    {
      id: "node-today-session",
      kind: "active",
      eyebrow: `${isRestDay ? (isEs ? "DESCANSO" : "RECOVERY") : isEs ? "HOY" : "TODAY"} • ${todayLabel.toUpperCase()}`,
      title: isRestDay
        ? isEs
          ? "Día de Descanso y Recuperación"
          : "Rest & Recovery Day"
        : session.dayName ||
          (isEs ? "Fuerza Tren Inferior: Sentadilla" : "Lower Body Strength: Squat Focus"),
      weekday: todayWeekday,
      dateLabel: weekDates[todayWeekday].shortDateLabel,
      align: "center",
      completed: isTodayDone,
    },
    {
      id: "node-bonus-chest",
      kind: "chest",
      eyebrow: chestClaimed
        ? isEs
          ? "COFRE RECLAMADO"
          : "CHEST CLAIMED"
        : isEs
          ? "COFRE EXTRA"
          : "BONUS CHEST",
      title: chestClaimed
        ? isEs
          ? "+25 XP y +2 Plátanos guardados"
          : "+25 XP & +2 Bananas collected"
        : chestUnlocked
          ? isEs
            ? "¡Toca para abrir (+25 XP)!"
            : "Tap to open (+25 XP • +2 🍌)!"
          : isEs
            ? `Se abre al cumplir ${requiredChestSessions} sesiones`
            : `Unlock after ${requiredChestSessions} sessions`,
      align: "right",
      completed: chestClaimed,
      locked: !chestUnlocked && !chestClaimed,
    },
    {
      id: "node-recovery-checkpoint",
      kind: "recovery",
      eyebrow: hasCheckedInToday
        ? isEs
          ? "CHEQUEO LISTO"
          : "CHECKED IN"
        : isEs
          ? "PUNTO DE CONTROL"
          : "CHECKPOINT",
      title: isEs ? "Chequeo de Recuperación" : "Recovery Check-In",
      subtitle: isEs
        ? "Sueño, agujetas, fatiga o molestias"
        : "Sleep, soreness & fatigue",
      align: "left",
      completed: hasCheckedInToday,
    },
    {
      id: "node-benchmark",
      kind: "benchmark",
      eyebrow: futureLabel.toUpperCase(),
      title:
        benchmarkDay?.name ||
        (isEs ? "Día de Marca Personal (PR)" : "PR Benchmark Day"),
      weekday: futureDay,
      dateLabel: weekDates[futureDay].shortDateLabel,
      align: "center",
      completed: false,
      locked: true,
    },
  ];
}

export interface StreakDayCell {
  weekday: WeekdayKey;
  shortLabel: string;
  dateLabel: string;
  isoDate: string;
  status: "completed" | "protected" | "upcoming" | "rest";
  isToday: boolean;
}

export function buildStreakCalendarWeek(params: {
  athlete?: AthleteProfile;
  companion: CompanionState;
  weekDates: Record<WeekdayKey, WeekDayDateInfo>;
  todayWeekday: WeekdayKey;
  todayWorkoutDone: boolean;
  hasCheckedInToday: boolean;
  locale?: AppLocale;
}): StreakDayCell[] {
  const {
    athlete,
    companion,
    weekDates,
    todayWeekday,
    todayWorkoutDone,
    hasCheckedInToday,
    locale = "en",
  } = params;

  const scheduledSet = new Set<WeekdayKey>(
    athlete?.scheduledWeekdays?.length ? athlete.scheduledWeekdays : ["mon", "tue", "thu", "fri"]
  );
  const completedDates = new Set(companion.completedWorkoutDates || []);
  const protectedDates = new Set(companion.protectedRecoveryDates || []);
  if (athlete?.lastWorkoutDate) {
    completedDates.add(athlete.lastWorkoutDate);
  }
  const todayIndex = ALL_WEEKDAYS.indexOf(todayWeekday);

  return ALL_WEEKDAYS.map((weekday, idx) => {
    const info = weekDates[weekday];
    const isToday = weekday === todayWeekday;
    const isPast = idx < todayIndex;
    const isScheduled = scheduledSet.has(weekday);

    let status: StreakDayCell["status"] = "upcoming";
    if (isToday) {
      if (todayWorkoutDone || completedDates.has(info.isoDate)) status = "completed";
      else if (athlete?.injuryStatus?.hasInjury || protectedDates.has(info.isoDate)) status = "protected";
      else if (hasCheckedInToday && !isScheduled) status = "protected";
      else status = "upcoming";
    } else if (completedDates.has(info.isoDate)) {
      status = "completed";
    } else if (protectedDates.has(info.isoDate)) {
      status = "protected";
    } else if (isPast && isScheduled) {
      status = "rest";
    } else if (isPast && !isScheduled) {
      status = "rest";
    }

    return {
      weekday,
      shortLabel: getWeekdayLabel(weekday, locale, "short"),
      dateLabel: info.shortDateLabel,
      isoDate: info.isoDate,
      status,
      isToday,
    };
  });
}
