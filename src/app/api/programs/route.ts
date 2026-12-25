import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { z } from "zod";
import { withApiHandler, apiSuccess, apiError } from "@/lib/api/handler";
import { getDb, isDatabaseConfigured } from "@/db";
import { futbolistas } from "@/db/schema";
import { createProgramInputSchema } from "@/lib/schemas";
import { isCoachEmilio } from "@/lib/server/authVault";
import { getSessionFromRequestAsync } from "@/lib/server/cookies";
import {
  deleteProgramFromPostgres,
  fetchProgramsFromPostgres,
  insertProgramInPostgres,
  updateProgramInPostgres,
} from "@/lib/server/repositories/postgresDataRepository";
import { getExerciseIndex } from "@/lib/exercises";
import { deriveProgramFocus, sortPrescriptionsBySection } from "@/lib/programSections";
import { INITIAL_ATHLETES, INITIAL_EXERCISES, INITIAL_PROGRAMS } from "@/lib/server/seedCatalog";
import { localBackendAdapter } from "@/services/localBackendAdapter";
import type { Program, ProgramDay, User, WeekdayKey } from "@/types";

function resolveCanonicalExerciseName(exerciseId: string, fallbackName: string): string {
  const cleanId = exerciseId.trim();
  const seedMatch = INITIAL_EXERCISES.find((e) => e.id === cleanId);
  if (seedMatch) return seedMatch.name;
  const repMatch = getExerciseIndex().find((e) => e.id === cleanId);
  if (repMatch) return repMatch.name;
  return fallbackName.trim();
}

function generateServerProgramId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `prog-${crypto.randomUUID()}`;
  }
  return `prog-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function mapValidatedToProgram(
  validated: z.output<typeof createProgramInputSchema>,
  session: { userId: string; name: string },
  explicitId: string
): Program {
  const progId = explicitId;
  const days: ProgramDay[] = validated.days.map((d, dIdx) => ({
    id: d.id || `day-${progId}-${dIdx + 1}`,
    name: d.name,
    dayNumber: d.dayNumber,
    focus: d.focus,
    weekdays:
      d.weekdays && d.weekdays.length > 0
        ? (d.weekdays as WeekdayKey[])
        : undefined,
    prescriptions: sortPrescriptionsBySection(
      d.prescriptions.map((rx, rIdx) => ({
        id: rx.id || `rx-${progId}-${dIdx + 1}-${rIdx + 1}`,
        exerciseId: rx.exerciseId,
        exerciseName: resolveCanonicalExerciseName(rx.exerciseId, rx.exerciseName),
        section: rx.section,
        sets: rx.sets,
        repTarget: String(rx.repTarget).trim(),
        targetLoadKg: rx.targetLoadKg,
        targetRpe: rx.targetRpe,
        targetDurationMinutes: rx.targetDurationMinutes,
        restSeconds: rx.restSeconds ?? 90,
        notes: rx.notes,
      }))
    ),
  }));

  return {
    id: progId,
    title: validated.title,
    description: validated.description || "Structured training block.",
    coachId: session.userId,
    coachName: session.name,
    targetWeeks: validated.targetWeeks ?? 4,
    level: validated.level,
    focus: validated.focus ?? deriveProgramFocus(days),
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
      if (session.role === "athlete") {
        let assignedProgramId: string | undefined;
        if (session.athleteId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session.athleteId)) {
          const [ath] = await getDb()
            .select({ assignedProgramId: futbolistas.assignedProgramId })
            .from(futbolistas)
            .where(eq(futbolistas.id, session.athleteId))
            .limit(1);
          assignedProgramId = ath?.assignedProgramId;
        }
        const assigned = assignedProgramId
          ? programs.filter((p) => p.id === assignedProgramId)
          : [];
        return apiSuccess(assigned, requestId, startTime);
      }
      return apiSuccess(programs, requestId, startTime);
    }

    const result = await localBackendAdapter.program.getPrograms();
    const programs = result.data && result.data.length > 0 ? result.data : INITIAL_PROGRAMS;
    if (session.role === "athlete") {
      const matched = INITIAL_ATHLETES.find(
        (a) =>
          (session.athleteId && a.id === session.athleteId) ||
          a.name.toLowerCase() === session.name.toLowerCase()
      );
      const assigned = matched
        ? programs.filter((p) => p.id === matched.assignedProgramId)
        : [];
      return apiSuccess(assigned, requestId, startTime);
    }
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
      const targetId = validated.id?.trim() || generateServerProgramId();
      const program = mapValidatedToProgram(validated, session, targetId);
      const saved = await insertProgramInPostgres(program);
      if (!saved) {
        return apiError(
          "A program with that ID already exists.",
          "PROGRAM_ID_CONFLICT",
          409,
          requestId,
          undefined,
          startTime
        );
      }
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
    const targetId = validated.id?.trim();
    if (!targetId) {
      return apiError(
        "Program ID is required to update a program.",
        "MISSING_PROGRAM_ID",
        400,
        requestId,
        undefined,
        startTime
      );
    }
    const program = mapValidatedToProgram(validated, session, targetId);

    if (isDatabaseConfigured()) {
      const saved = await updateProgramInPostgres(program, session.userId);
      if (!saved) {
        return apiError(
          "Program not found or not owned by your account.",
          "PROGRAM_NOT_FOUND",
          404,
          requestId,
          undefined,
          startTime
        );
      }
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
      const deleted = await deleteProgramFromPostgres(targetId, session.userId);
      return apiSuccess({ deleted, id: targetId }, requestId, startTime, 200);
    }

    return apiSuccess({ deleted: true, id: targetId, localFallback: true }, requestId, startTime, 200);
  },
  {
    rateLimit: { maxRequests: 30, windowMs: 60 * 1000 },
  }
);
