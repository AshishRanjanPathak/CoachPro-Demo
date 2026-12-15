import { NextRequest } from "next/server";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import {
  sundayRpeCoachPatchSchema,
  sundayRpeSubmissionSchema,
} from "@/lib/schemas";
import { isCoachEmilio } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import {
  getSundayRpeCoachDashboard,
  getSundayRpeForAthlete,
  runSundayRpeAuditForVerinFc,
  setVerinPlayerActiveStatus,
  submitAthleteSundayRpe,
  updateSundayFineStatusForCoach,
} from "@/lib/server/sundayRpeService";

export const GET = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required",
        "UNAUTHENTICATED",
        401,
        requestId,
        undefined,
        startTime
      );
    }

    if (session.role === "coach") {
      if (!isCoachEmilio(session)) {
        return apiError(
          "Forbidden: restricted to Coach Emilio Pazos.",
          "FORBIDDEN",
          403,
          requestId,
          undefined,
          startTime
        );
      }

      const rawDate = req.nextUrl.searchParams.get("sundayDate") || undefined;
      const validSunday = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
      const dashboard = await getSundayRpeCoachDashboard({ sundayDate: validSunday });
      return apiSuccess(dashboard, requestId, startTime, 200);
    }

    if (session.role === "athlete") {
      const payload = await getSundayRpeForAthlete({ session });
      return apiSuccess(payload, requestId, startTime, 200);
    }

    return apiError(
      "Forbidden: Sunday RPE compliance is scoped strictly to Verin FC athletes and Coach Emilio.",
      "FORBIDDEN",
      403,
      requestId,
      undefined,
      startTime
    );
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required",
        "UNAUTHENTICATED",
        401,
        requestId,
        undefined,
        startTime
      );
    }

    if (session.role !== "athlete") {
      return apiError(
        "Only Verin FC athletes may submit Sunday RPE logs.",
        "FORBIDDEN",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const parsed = sundayRpeSubmissionSchema.parse(json);
    const result = await submitAthleteSundayRpe({
      session,
      rpeScore: parsed.rpeScore,
      sessionType: parsed.sessionType,
      notes: parsed.notes,
    });

    if (!result.ok || !result.submission) {
      return apiError(
        result.message,
        result.code,
        result.status,
        requestId,
        undefined,
        startTime
      );
    }

    return apiSuccess({ submission: result.submission }, requestId, startTime, 201);
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 15 * 60 * 1000 },
  }
);

export const PATCH = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError(
        "Authentication required",
        "UNAUTHENTICATED",
        401,
        requestId,
        undefined,
        startTime
      );
    }

    if (!isCoachEmilio(session)) {
      return apiError(
        "Forbidden: only Coach Emilio Pazos may manage Verin FC Sunday compliance & fines.",
        "FORBIDDEN",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const parsed = sundayRpeCoachPatchSchema.parse(json);

    let activeSundayDate: string | undefined;
    if (parsed.action === "update_fine_status") {
      const updated = await updateSundayFineStatusForCoach({
        session,
        athleteId: parsed.athleteId,
        sundayDate: parsed.sundayDate,
        fineStatus: parsed.fineStatus,
      });
      if (!updated.ok) {
        return apiError(
          "Athlete or fine record not found.",
          "NOT_FOUND",
          404,
          requestId,
          undefined,
          startTime
        );
      }
      activeSundayDate = parsed.sundayDate;
    } else if (parsed.action === "set_player_active") {
      const updated = await setVerinPlayerActiveStatus({
        session,
        athleteId: parsed.athleteId,
        isActive: parsed.isActive,
      });
      if (!updated.ok) {
        return apiError(
          "Athlete record not found.",
          "NOT_FOUND",
          404,
          requestId,
          undefined,
          startTime
        );
      }
    } else {
      const audit = await runSundayRpeAuditForVerinFc({
        sundayDate: parsed.sundayDate,
        actorUserId: session.userId,
      });
      activeSundayDate = audit.summary.sundayDate;
    }

    const dashboard = await getSundayRpeCoachDashboard({ sundayDate: activeSundayDate });
    return apiSuccess(dashboard, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);
