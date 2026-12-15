import { handleSchedule } from "@vercel/schedules";
import { getMadridSundayContext } from "@/lib/sundayRpe";
import { runSundayRpeAuditForVerinFc } from "@/lib/server/sundayRpeService";
import { logger } from "@/lib/logger";

/**
 * Private Vercel Scheduled Function (`verin-sunday-rpe-cutoff`).
 * Triggered automatically every Monday at 00:05 Europe/Madrid to evaluate
 * all active Verin FC athletes against Sunday's 23:59 RPE submissions.
 */
export const POST = handleSchedule(async (metadata) => {
  const ctx = getMadridSundayContext(metadata.scheduledAt);
  const auditResult = await runSundayRpeAuditForVerinFc({
    sundayDate: ctx.activeSundayDate,
    executionId: metadata.executionId,
    referenceDate: metadata.scheduledAt,
  });

  logger.info("Automated Verin FC Sunday RPE cutoff audit finished", {
    context: {
      scheduleName: metadata.name,
      executionId: metadata.executionId,
      sundayDate: auditResult.summary.sundayDate,
      completedCount: auditResult.summary.completedCount,
      missingCount: auditResult.summary.missingCount,
      createdFinesCount: auditResult.createdFinesCount,
    },
  });
});
