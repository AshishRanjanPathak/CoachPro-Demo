import type {
  AthleteProfile,
  SundayComplianceSummary,
  SundayRpeFineEntry,
  SundayRpeFineStatus,
  SundayRpeSubmission,
} from "@/types";
import type { AppLocale } from "@/lib/i18n";

export const SUNDAY_RPE_TARGET_CLUB = "Verin FC";
export const MADRID_TIMEZONE = "Europe/Madrid";

const WEEKDAY_INDEX_FROM_SHORT: Record<string, number> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

function stripAccentsLower(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

/**
 * Strictly scopes Sunday RPE compliance & fine tracking to Verin FC players only.
 * Other squads/clubs (e.g., RcTraining) are intentionally excluded.
 */
export function isVerinFcSquad(squad?: string | null): boolean {
  const normalized = stripAccentsLower(squad);
  return normalized === "verin fc" || normalized === "verin football club";
}

/**
 * Checks whether an athlete belongs to Verin FC and is active on the squad.
 * Note: Injured players (`status === "needs_attention"`) ARE included per club rules
 * and remain required to submit their Sunday RPE unless Coach marks them `isActive: false`.
 */
export function isAthleteEligibleForSundayRpe(
  athlete: Pick<AthleteProfile, "squad" | "isActive" | "status"> | null | undefined
): boolean {
  if (!athlete) return false;
  if (!isVerinFcSquad(athlete.squad)) return false;
  if (athlete.isActive === false) return false;
  if (athlete.status === "inactive") return false;
  return true;
}

function addDaysToIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export interface MadridSundayContext {
  todayIso: string;
  weekdayIndex: number; // 0 = Sun, 1 = Mon ... 6 = Sat
  isSunday: boolean;
  activeSundayDate: string; // Today on Sunday, otherwise the most recently ended Sunday
  previousClosedSundayDate: string; // Prior Sunday (-7d from activeSundayDate)
  recentSundays: string[]; // Last 6 Sundays descending
  minutesUntilCutoff: number;
}

/**
 * Computes deterministic Sunday dates in Spain's timezone (`Europe/Madrid`)
 * so CET/CEST midnight transitions align cleanly with the Sunday 23:59 club cutoff.
 */
export function getMadridSundayContext(referenceDate: Date = new Date()): MadridSundayContext {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MADRID_TIMEZONE,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(referenceDate);

  const lookup = (type: string) => parts.find((p) => p.type === type)?.value || "";
  const year = lookup("year") || "2026";
  const month = lookup("month") || "01";
  const day = lookup("day") || "01";
  const rawHour = Number(lookup("hour")) % 24;
  const minute = Number(lookup("minute")) || 0;
  const weekdayShort = lookup("weekday").slice(0, 3).toLowerCase();
  const weekdayIndex = WEEKDAY_INDEX_FROM_SHORT[weekdayShort] ?? 0;

  const todayIso = `${year}-${month}-${day}`;
  const isSunday = weekdayIndex === 0;
  const activeSundayDate = isSunday ? todayIso : addDaysToIsoDate(todayIso, -weekdayIndex);
  const previousClosedSundayDate = addDaysToIsoDate(activeSundayDate, -7);
  const recentSundays = Array.from({ length: 6 }, (_, i) =>
    addDaysToIsoDate(activeSundayDate, -i * 7)
  );
  const minutesUntilCutoff = isSunday
    ? Math.max(0, 24 * 60 - 1 - (rawHour * 60 + minute))
    : 0;

  return {
    todayIso,
    weekdayIndex,
    isSunday,
    activeSundayDate,
    previousClosedSundayDate,
    recentSundays,
    minutesUntilCutoff,
  };
}

export function formatMadridCountdown(minutesRemaining: number, locale: AppLocale = "en"): string {
  const safeMins = Math.max(0, Math.round(minutesRemaining));
  const hours = Math.floor(safeMins / 60);
  const mins = safeMins % 60;
  if (locale === "es") {
    return hours > 0 ? `${hours}h ${mins}m restantes` : `${mins}m restantes`;
  }
  return hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
}

/**
 * Splits active Verin FC players into `completedPlayers` and `missingPlayers`
 * for the requested Sunday date, attaching fine/tax statuses.
 */
export function computeSundayComplianceSummary(
  athletes: AthleteProfile[],
  submissions: SundayRpeSubmission[],
  fines: SundayRpeFineEntry[],
  sundayDate: string
): SundayComplianceSummary {
  const eligibleAthletes = athletes.filter((a) => isAthleteEligibleForSundayRpe(a));

  const submissionByAthlete = new Map<string, SundayRpeSubmission>();
  for (const sub of submissions) {
    if (sub.sundayDate === sundayDate) {
      submissionByAthlete.set(sub.athleteId, sub);
    }
  }

  const fineByAthlete = new Map<string, SundayRpeFineEntry>();
  for (const fine of fines) {
    if (fine.sundayDate === sundayDate) {
      fineByAthlete.set(fine.athleteId, fine);
    }
  }

  const completedPlayers: SundayComplianceSummary["completedPlayers"] = [];
  const missingPlayers: SundayComplianceSummary["missingPlayers"] = [];

  for (const athlete of eligibleAthletes) {
    const sub = submissionByAthlete.get(athlete.id);
    if (sub) {
      completedPlayers.push({
        athleteId: athlete.id,
        name: athlete.name,
        rpeScore: sub.rpeScore,
        sessionType: sub.sessionType,
        submittedAt: sub.submittedAt,
      });
    } else {
      const fine = fineByAthlete.get(athlete.id);
      const fineStatus: SundayRpeFineStatus | "not_audited" = fine
        ? fine.fineStatus
        : "not_audited";
      missingPlayers.push({
        athleteId: athlete.id,
        name: athlete.name,
        status: athlete.status,
        fineStatus,
      });
    }
  }

  completedPlayers.sort((a, b) => a.name.localeCompare(b.name));
  missingPlayers.sort((a, b) => a.name.localeCompare(b.name));

  return {
    sundayDate,
    clubName: SUNDAY_RPE_TARGET_CLUB,
    totalEligibleCount: eligibleAthletes.length,
    completedCount: completedPlayers.length,
    missingCount: missingPlayers.length,
    completedPlayers,
    missingPlayers,
  };
}

/**
 * Formats the shareable WhatsApp compliance report with completed count and
 * itemized list of players who missed the Sunday RPE deadline.
 */
export function formatSundayWhatsAppReport(
  summary: SundayComplianceSummary,
  locale: AppLocale = "en"
): string {
  const isEs = locale === "es";
  const header = isEs
    ? `📋 ${summary.clubName} — RPE Domingo (${summary.sundayDate})`
    : `📋 ${summary.clubName} — Sunday RPE (${summary.sundayDate})`;

  const completedLine = isEs
    ? `✅ ${summary.completedCount} ${summary.completedCount === 1 ? "jugador completó" : "jugadores completaron"} la lista (de ${summary.totalEligibleCount}).`
    : `✅ ${summary.completedCount} ${summary.completedCount === 1 ? "player" : "players"} completed the list (of ${summary.totalEligibleCount}).`;

  if (summary.missingPlayers.length === 0) {
    const cleanSweep = isEs
      ? "🎉 ¡Plantilla completa! Nadie tiene multa este domingo."
      : "🎉 Full squad compliance! Zero club fines this Sunday.";
    return `${header}\n${completedLine}\n\n${cleanSweep}`;
  }

  const missingHeader = isEs
    ? "⚠️ Faltaron por completar (Multa / Tax):"
    : "⚠️ These players didn't complete (Club Tax):";

  const bullets = summary.missingPlayers
    .map((player) => {
      if (player.fineStatus === "paid") {
        return `• ${player.name} (${isEs ? "Pagado ✓" : "Paid ✓"})`;
      }
      if (player.fineStatus === "excused") {
        return `• ${player.name} (${isEs ? "Justificado" : "Excused"})`;
      }
      return `• ${player.name}`;
    })
    .join("\n");

  return `${header}\n${completedLine}\n\n${missingHeader}\n${bullets}`;
}
