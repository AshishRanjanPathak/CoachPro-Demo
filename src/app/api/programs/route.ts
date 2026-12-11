import { NextRequest } from "next/server";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { isDatabaseConfigured } from "@/db";
import { createProgramInputSchema } from "@/lib/schemas";
import { isCoachEmilio } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import {
  deleteProgramFromPostgres,
  fetchProgramsFromPostgres,
  upsertProgramInPostgres,
} from "@/lib/server/repositories/postgresDataRepository";
import { INITIAL_PROGRAMS } from "@/lib/server/seedCatalog";
import { localBackendAdapter } from "@/services/localBackendAdapter";
import type { Program, ProgramDay, User, WeekdayKey } from "@/types";

function mapValidatedToProgram(
  validated: z.output<typeof createProgramInputSchema>,
  session: { userId: string; name: string },
  fallbackId?: string
): Program {
  const progId = validated.id || fallbackId || `prog-${Date.now()}`;
  const days: ProgramDay[] = validated.days.map((d, dIdx) => ({
    id: d.id || `day-${progId}-${dIdx + 1}`,
    name: d.name,
    dayNumber: d.dayNumber,
    weekdays:
      d.weekdays && d.weekdays.length > 0
        ? (d.weekdays as WeekdayKey[])
        : undefined,
    prescriptions: d.prescriptions.map((rx, rIdx) => ({
      id: rx.id || `rx-${progId}-${dIdx + 1}-${rIdx + 1}`,
      exerciseId: rx.exerciseId,
      exerciseName: rx.exerciseName,
      sets: rx.sets,
      repTarget: String(rx.repTarget),
      targetLoadKg: rx.targetLoadKg,
      targetRpe: rx.targetRpe,
      targetDurationMinutes: rx.targetDurationMinutes,
      restSeconds: rx.restSeconds ?? 90,
      notes: rx.notes,
    })),
  }));

  return {
    id: progId,
    title: validated.title,
    description: validated.description || "Structured training block.",
    coachId: session.userId,
    coachName: session.name,
    targetWeeks: validated.targetWeeks ?? 4,
    level: validated.level,
    days,
  };
}

export const GET = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (isDatabaseConfigured()) {
      const programs = await fetchProgramsFromPostgres();
      return apiSuccess(programs, requestId, startTime);
    }

    const result = await localBackendAdapter.program.getPrograms();
    const programs = result.data && result.data.length > 0 ? result.data : INITIAL_PROGRAMS;
    return apiSuccess(programs, requestId, startTime);
  },
  {
    rateLimit: { maxRequests: 60, windowMs: 60 * 1000 },
  }
);

export const POST = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (!isCoachEmilio(session)) {
      return apiError(
        "Restricted: only Coach Emilio Pazos can create or publish training programs.",
        "COACH_EMILIO_ONLY",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const validated = createProgramInputSchema.parse(json);

    if (isDatabaseConfigured()) {
      const program = mapValidatedToProgram(validated, session);
      const saved = await upsertProgramInPostgres(program);
      return apiSuccess(saved, requestId, startTime, 201);
    }

    const coachUser: User = {
      id: session.userId,
      name: session.name,
      email: session.email,
      role: "coach",
      organizationId: session.organizationId,
      organizationName: session.organizationName,
    };

    const result = await localBackendAdapter.program.createProgram(validated, coachUser);
    if (!result.success || !result.data) {
      return apiError(
        result.error?.message || "Failed to create program template",
        result.error?.code || "CREATE_PROGRAM_FAILED",
        400,
        requestId,
        result.error?.details,
        startTime
      );
    }

    return apiSuccess(result.data, requestId, startTime, 201);
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 60 * 1000 },
  }
);

export const PATCH = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (!isCoachEmilio(session)) {
      return apiError(
        "Restricted: only Coach Emilio Pazos can edit training programs.",
        "COACH_EMILIO_ONLY",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const json = await req.json();
    const validated = createProgramInputSchema.parse(json);
    const program = mapValidatedToProgram(validated, session, validated.id || "prog-1");

    if (isDatabaseConfigured()) {
      const saved = await upsertProgramInPostgres(program);
      return apiSuccess(saved, requestId, startTime, 200);
    }

    return apiSuccess(program, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 40, windowMs: 60 * 1000 },
  }
);

export const DELETE = withApiHandler(
  async (req: NextRequest, { requestId, startTime }) => {
    const session = await getSessionFromRequestAsync(req);
    if (!session) {
      return apiError("Authentication required", "UNAUTHENTICATED", 401, requestId, undefined, startTime);
    }

    if (!isCoachEmilio(session)) {
      return apiError(
        "Restricted: only Coach Emilio Pazos can delete training programs.",
        "COACH_EMILIO_ONLY",
        403,
        requestId,
        undefined,
        startTime
      );
    }

    const urlId = req.nextUrl.searchParams.get("id");
    let bodyId: string | undefined;
    try {
      const json = await req.json();
      bodyId = z.object({ id: z.string().min(1) }).parse(json).id;
    } catch {
      bodyId = undefined;
    }
    const targetId = (urlId || bodyId || "").trim();
    if (!targetId) {
      return apiError("Program ID is required.", "MISSING_PROGRAM_ID", 400, requestId, undefined, startTime);
    }

    if (isDatabaseConfigured()) {
      const deleted = await deleteProgramFromPostgres(targetId);
      return apiSuccess({ deleted, id: targetId }, requestId, startTime, 200);
    }

    return apiSuccess({ deleted: true, id: targetId, localFallback: true }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 60 * 1000 },
  }
);
