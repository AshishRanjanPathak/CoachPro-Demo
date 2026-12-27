/**
 * Weekly Schedule, Daily Completion Aggregator & Coach Friendly Nudge Helpers.
 * Computes Mon-Sun athlete session counts, prescribed exercises per weekday,
 * today's completed/logged workout status, once-per-day popup tracking,
 * and non-intrusive coach nudge notifications for tired clients.
 */

import {
  AthleteProfile,
  ExercisePrescription,
  Program,
  ProgramDay,
  WeekdayKey,
  WorkoutSession,
  WorkoutSet,
} from "@/types";
import type { AppLocale } from "@/lib/i18n";
import { getMainSetPrescriptions, isXpEligibleSet } from "@/lib/programSections";

export const ALL_WEEKDAYS: WeekdayKey[] = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
];

const JS_DAY_TO_WEEKDAY: Record<number, WeekdayKey> = {
  0: "sun",
  1: "mon",
  2: "tue",
  3: "wed",
  4: "thu",
  5: "fri",
  6: "sat",
};

const WEEKDAY_LABELS: Record<
  WeekdayKey,
  { shortEn: string; fullEn: string; shortEs: string; fullEs: string }
> = {
  mon: { shortEn: "Mon", fullEn: "Monday", shortEs: "Lun", fullEs: "Lunes" },
  tue: { shortEn: "Tue", fullEn: "Tuesday", shortEs: "Mar", fullEs: "Martes" },
  wed: { shortEn: "Wed", fullEn: "Wednesday", shortEs: "Mié", fullEs: "Miércoles" },
  thu: { shortEn: "Thu", fullEn: "Thursday", shortEs: "Jue", fullEs: "Jueves" },
  fri: { shortEn: "Fri", fullEn: "Friday", shortEs: "Vie", fullEs: "Viernes" },
  sat: { shortEn: "Sat", fullEn: "Saturday", shortEs: "Sáb", fullEs: "Sábado" },
  sun: { shortEn: "Sun", fullEn: "Sunday", shortEs: "Dom", fullEs: "Domingo" },
};

export const CLUB_TIMEZONE = "Europe/Madrid";

export function toCalendarDateIso(
  input?: string | Date | null,
  timeZone: string = CLUB_TIMEZONE
): string {
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return trimmed;
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.slice(0, 10) : "";
    }
    return toCalendarDateIso(parsed, timeZone);
  }

  const date = input instanceof Date ? input : new Date();
  if (Number.isNaN(date.getTime())) return "";

  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
}

export function getMadridTodayIsoDate(date: Date = new Date()): string {
  return toCalendarDateIso(date, CLUB_TIMEZONE);
}

export function getMadridWeekdayKey(date: Date = new Date()): WeekdayKey {
  try {
    const short = new Intl.DateTimeFormat("en-US", {
      timeZone: CLUB_TIMEZONE,
      weekday: "short",
    })
      .format(date)
      .toLowerCase();
    if (short.startsWith("mon")) return "mon";
    if (short.startsWith("tue")) return "tue";
    if (short.startsWith("wed")) return "wed";
    if (short.startsWith("thu")) return "thu";
    if (short.startsWith("fri")) return "fri";
    if (short.startsWith("sat")) return "sat";
    if (short.startsWith("sun")) return "sun";
  } catch {
    // Fallback below
  }
  return JS_DAY_TO_WEEKDAY[date.getDay()] || "mon";
}

export function getWeekdayKeyForIsoDate(isoDate: string): WeekdayKey {
  const parsed = new Date(`${isoDate.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return getMadridWeekdayKey();
  return JS_DAY_TO_WEEKDAY[parsed.getUTCDay()] || "mon";
}

/**
 * Counts consecutive scheduled training days completed walking backwards from today
 * in Europe/Madrid time. Today is given grace if still unlogged before midnight;
 * any missed past scheduled day resets the streak immediately.
 */
export function computeScheduledStreakDays(
  completedDates: string[],
  scheduledWeekdays: WeekdayKey[] | undefined,
  todayIso: string = getMadridTodayIsoDate()
): number {
  const completedSet = new Set(
    completedDates.map((d) => toCalendarDateIso(d)).filter(Boolean)
  );
  if (completedSet.size === 0 || !todayIso) return 0;

  const activeSchedule = new Set<WeekdayKey>(
    scheduledWeekdays && scheduledWeekdays.length > 0
      ? scheduledWeekdays
      : ALL_WEEKDAYS
  );

  let cursorMs = new Date(`${todayIso}T12:00:00Z`).getTime();
  if (Number.isNaN(cursorMs)) return 0;

  let streak = 0;
  for (let i = 0; i < 366; i++) {
    const cursorIso = new Date(cursorMs).toISOString().slice(0, 10);
    const isToday = i === 0;
    const isScheduled = activeSchedule.has(getWeekdayKeyForIsoDate(cursorIso));
    const isDone = completedSet.has(cursorIso);

    if (isDone) {
      streak += 1;
    } else if (isScheduled && !isToday) {
      break;
    }
    cursorMs -= 86_400_000;
  }

  return streak;
}

/**
 * Computes rolling compliance percentage across the last `windowDays` calendar days
 * ending at `todayIso` in Europe/Madrid time: completed scheduled days divided by
 * scheduled days in the window. An unlogged `todayIso` is excluded from the denominator
 * until midnight so athletes are not penalized before finishing today's session.
 */
export function computeRollingCompliancePct(
  completedDates: string[],
  scheduledWeekdays: WeekdayKey[] | undefined,
  todayIso: string = getMadridTodayIsoDate(),
  windowDays = 7
): number {
  if (!todayIso || windowDays <= 0) return 0;
  const completedSet = new Set(
    completedDates.map((d) => toCalendarDateIso(d)).filter(Boolean)
  );
  if (completedSet.size === 0) return 0;

  const activeSchedule = new Set<WeekdayKey>(
    scheduledWeekdays && scheduledWeekdays.length > 0
      ? scheduledWeekdays
      : ALL_WEEKDAYS
  );

  let cursorMs = new Date(`${todayIso}T12:00:00Z`).getTime();
  if (Number.isNaN(cursorMs)) return 0;

  let scheduledCount = 0;
  let completedCount = 0;
  for (let i = 0; i < windowDays; i++) {
    const cursorIso = new Date(cursorMs).toISOString().slice(0, 10);
    const isToday = i === 0;
    const isScheduled = activeSchedule.has(getWeekdayKeyForIsoDate(cursorIso));
    const isDone = completedSet.has(cursorIso);

    if (isScheduled) {
      if (isDone) {
        scheduledCount += 1;
        completedCount += 1;
      } else if (!isToday) {
        scheduledCount += 1;
      }
    }
    cursorMs -= 86_400_000;
  }

  if (scheduledCount === 0) return 0;
  return Math.min(100, Math.round((completedCount / scheduledCount) * 100));
}

export function filterSetsForDate(
  sets: WorkoutSet[] | undefined,
  dateIso: string = getMadridTodayIsoDate()
): WorkoutSet[] {
  if (!Array.isArray(sets) || sets.length === 0) return [];
  return sets.filter(
    (set) => Boolean(set?.completedAt) && toCalendarDateIso(set.completedAt) === dateIso
  );
}

export function getTodayWeekdayKey(date: Date = new Date()): WeekdayKey {
  return JS_DAY_TO_WEEKDAY[date.getDay()] || "mon";
}

export function getWeekdayLabel(
  day: WeekdayKey,
  locale: AppLocale = "en",
  variant: "short" | "full" = "short"
): string {
  const entry = WEEKDAY_LABELS[day] || WEEKDAY_LABELS.mon;
  if (locale === "es") {
    return variant === "full" ? entry.fullEs : entry.shortEs;
  }
  return variant === "full" ? entry.fullEn : entry.shortEn;
}

export function getTodayIsoDate(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface WeekDayDateInfo {
  weekday: WeekdayKey;
  isoDate: string;
  dayOfMonth: number;
  shortDateLabel: string;
}

export function getCurrentWeekDates(
  referenceDate: Date = new Date(),
  locale: AppLocale = "en"
): Record<WeekdayKey, WeekDayDateInfo> {
  const jsDay = referenceDate.getDay();
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  const monday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + diffToMonday
  );
  const result = {} as Record<WeekdayKey, WeekDayDateInfo>;
  ALL_WEEKDAYS.forEach((weekday, idx) => {
    const current = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + idx
    );
    const rawLabel = current.toLocaleDateString(locale === "es" ? "es-ES" : "en-US", {
      month: "short",
      day: "numeric",
    });
    result[weekday] = {
      weekday,
      isoDate: getTodayIsoDate(current),
      dayOfMonth: current.getDate(),
      shortDateLabel: rawLabel.replace(/\.$/, ""),
    };
  });
  return result;
}

export type AthleteDayLogStatus = "completed" | "logged_partial" | "pending";

export interface ScheduledAthleteSession {
  athlete: AthleteProfile;
  program?: Program;
  programDay?: ProgramDay;
  prescriptions: ExercisePrescription[];
  logStatus: AthleteDayLogStatus;
  loggedSetsCount: number;
  plannedSetsCount: number;
  lastExerciseName?: string;
}

export function extractProgramWeekdays(program?: Program): WeekdayKey[] {
  const dayTags = new Set<WeekdayKey>();
  program?.days?.forEach((d) => {
    d.weekdays?.forEach((w) => dayTags.add(w));
  });
  return ALL_WEEKDAYS.filter((w) => dayTags.has(w));
}

export function getAthleteActiveWeekdays(
  athlete: AthleteProfile,
  program?: Program
): WeekdayKey[] {
  const programWeekdays = extractProgramWeekdays(program);
  if (program?.id && program.id !== "prog-1" && programWeekdays.length > 0) {
    return programWeekdays;
  }
  if (Array.isArray(athlete.scheduledWeekdays) && athlete.scheduledWeekdays.length > 0) {
    return athlete.scheduledWeekdays;
  }
  if (programWeekdays.length > 0) {
    return programWeekdays;
  }
  return ["mon", "wed", "fri"];
}

export function resolveAthleteSessionForWeekday(
  athlete: AthleteProfile,
  programs: Program[],
  weekday: WeekdayKey
): { program?: Program; programDay?: ProgramDay; prescriptions: ExercisePrescription[] } | null {
  const program =
    programs.find((p) => p.id === athlete.assignedProgramId) || programs[0];
  const activeWeekdays = getAthleteActiveWeekdays(athlete, program);

  if (!activeWeekdays.includes(weekday)) {
    return null;
  }

  const days = program?.days || [];
  if (days.length === 0) {
    return { program, programDay: undefined, prescriptions: [] };
  }

  // Prefer explicit weekday match on a ProgramDay, otherwise distribute cleanly across program days
  const directMatch = days.find((d) => d.weekdays?.includes(weekday));
  const slotIdx = Math.max(0, activeWeekdays.indexOf(weekday));
  const programDay = directMatch || days[slotIdx % days.length];

  return {
    program,
    programDay,
    prescriptions: programDay?.prescriptions || [],
  };
}

export function resolveAthleteTodayLog(
  athlete: AthleteProfile,
  activeSession: WorkoutSession,
  prescriptions: ExercisePrescription[],
  todayIso: string = getMadridTodayIsoDate()
): {
  logStatus: AthleteDayLogStatus;
  loggedSetsCount: number;
  plannedSetsCount: number;
  lastExerciseName?: string;
} {
  const mainRx = getMainSetPrescriptions(prescriptions);
  const plannedFromRx = mainRx.reduce((sum, rx) => sum + (rx.sets || 0), 0);
  const plannedSetsCount = plannedFromRx > 0 ? plannedFromRx : 8;

  const todaySetsForAthlete = filterSetsForDate(activeSession?.sets, todayIso).filter(
    (s) => s.athleteId === athlete.id || (!s.athleteId && activeSession?.athleteId === athlete.id)
  );
  const todayMainSetsForAthlete = todaySetsForAthlete.filter(isXpEligibleSet);
  const setsCount = todayMainSetsForAthlete.length;

  const isTargetSession = activeSession?.athleteId === athlete.id;
  const completedToday =
    isTargetSession &&
    activeSession?.status === "completed" &&
    Boolean(activeSession.completedAt && toCalendarDateIso(activeSession.completedAt) === todayIso);

  if (completedToday || athlete.lastWorkoutDate === todayIso) {
    return {
      logStatus: "completed",
      loggedSetsCount: Math.max(setsCount, plannedSetsCount),
      plannedSetsCount,
      lastExerciseName:
        todayMainSetsForAthlete[setsCount - 1]?.exerciseName ||
        todaySetsForAthlete[todaySetsForAthlete.length - 1]?.exerciseName ||
        mainRx[0]?.exerciseName ||
        prescriptions[0]?.exerciseName,
    };
  }

  if (setsCount > 0) {
    return {
      logStatus: setsCount >= plannedSetsCount ? "completed" : "logged_partial",
      loggedSetsCount: setsCount,
      plannedSetsCount,
      lastExerciseName: todayMainSetsForAthlete[setsCount - 1]?.exerciseName,
    };
  }

  return {
    logStatus: "pending",
    loggedSetsCount: 0,
    plannedSetsCount,
  };
}

export function getScheduledSessionsForWeekday(
  athletes: AthleteProfile[],
  programs: Program[],
  activeSession: WorkoutSession,
  weekday: WeekdayKey,
  todayIso: string = getMadridTodayIsoDate()
): ScheduledAthleteSession[] {
  const sessions: ScheduledAthleteSession[] = [];

  for (const athlete of athletes) {
    const match = resolveAthleteSessionForWeekday(athlete, programs, weekday);
    if (!match) continue;
    const log = resolveAthleteTodayLog(
      athlete,
      activeSession,
      match.prescriptions,
      todayIso
    );
    sessions.push({
      athlete,
      program: match.program,
      programDay: match.programDay,
      prescriptions: match.prescriptions,
      ...log,
    });
  }

  return sessions;
}

export function getWeeklyScheduleCounts(
  athletes: AthleteProfile[],
  programs: Program[],
  activeSession: WorkoutSession,
  todayIso: string = getTodayIsoDate()
): Array<{ weekday: WeekdayKey; count: number; completedCount: number }> {
  return ALL_WEEKDAYS.map((weekday) => {
    const items = getScheduledSessionsForWeekday(
      athletes,
      programs,
      activeSession,
      weekday,
      todayIso
    );
    return {
      weekday,
      count: items.length,
      completedCount: items.filter((i) => i.logStatus === "completed").length,
    };
  });
}

export function getAthletesLoggedOrCompletedToday(
  athletes: AthleteProfile[],
  programs: Program[],
  activeSession: WorkoutSession,
  todayIso: string = getMadridTodayIsoDate()
): ScheduledAthleteSession[] {
  const results: ScheduledAthleteSession[] = [];
  const todayWeekday = getWeekdayKeyForIsoDate(todayIso);

  for (const athlete of athletes) {
    const program =
      programs.find((p) => p.id === athlete.assignedProgramId) || programs[0];
    const scheduledMatch = resolveAthleteSessionForWeekday(athlete, programs, todayWeekday);
    const resolvedDay = scheduledMatch?.programDay || program?.days?.[0];
    const prescriptions = scheduledMatch ? scheduledMatch.prescriptions : [];
    const log = resolveAthleteTodayLog(athlete, activeSession, prescriptions, todayIso);

    if (log.logStatus === "completed" || log.logStatus === "logged_partial") {
      results.push({
        athlete,
        program: scheduledMatch?.program || program,
        programDay: resolvedDay,
        prescriptions,
        ...log,
      });
    }
  }

  return results.sort((a, b) => {
    if (a.logStatus !== b.logStatus) {
      return a.logStatus === "completed" ? -1 : 1;
    }
    return b.loggedSetsCount - a.loggedSetsCount;
  });
}

const ROSTER_POPUP_SEEN_KEY = "coachpro_coach_hub_summary_seen_date";
const COACH_NUDGES_KEY = "coachpro_coach_nudges";

export function hasSeenCoachSummaryToday(todayIso: string = getTodayIsoDate()): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(ROSTER_POPUP_SEEN_KEY) === todayIso;
  } catch {
    return false;
  }
}

export function markCoachSummarySeenToday(todayIso: string = getTodayIsoDate()): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(ROSTER_POPUP_SEEN_KEY, todayIso);
  } catch {
    // Ignore storage restriction
  }
}

export interface CoachNudgeRecord {
  athleteId: string;
  coachName: string;
  sentAtIso: string;
  date: string;
  messageEn: string;
  messageEs: string;
  dismissed?: boolean;
}

export function loadCoachNudges(): CoachNudgeRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(COACH_NUDGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordCoachNudge(
  athleteId: string,
  coachName: string = "Emilio Pazos"
): CoachNudgeRecord {
  const now = new Date();
  const entry: CoachNudgeRecord = {
    athleteId,
    coachName,
    sentAtIso: now.toISOString(),
    date: getTodayIsoDate(now),
    messageEn: `${coachName}: Quick nudge — tired after training? Tap "Done as Planned" to log today's workout in 1 click!`,
    messageEs: `${coachName}: Aviso amable — ¿cansado después de entrenar? Toca "Hecho Según Plan" para registrar en 1 clic.`,
    dismissed: false,
  };
  if (typeof window !== "undefined") {
    try {
      const existing = loadCoachNudges().filter((n) => n.athleteId !== athleteId);
      const next = [entry, ...existing];
      localStorage.setItem(COACH_NUDGES_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("coachpro_nudge_updated", { detail: next }));
    } catch {
      // Ignore storage errors
    }
  }
  return entry;
}

export function dismissCoachNudgeForAthlete(athleteId: string): CoachNudgeRecord[] {
  const next = loadCoachNudges().map((n) =>
    n.athleteId === athleteId ? { ...n, dismissed: true } : n
  );
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(COACH_NUDGES_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent("coachpro_nudge_updated", { detail: next }));
    } catch {
      // Ignore
    }
  }
  return next;
}
