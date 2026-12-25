"use client";

import {
  User,
  Exercise,
  Program,
  ProgramDay,
  ExercisePrescription,
  WorkoutSession,
  WorkoutSet,
  AthleteProfile,
  CoachNote,
  CheckIn,
  Invoice,
  AuditEvent,
  UserRole,
  Message,
  WeekdayKey
} from "@/types";
import {
  deriveProgramFocus,
  getMainSetPrescriptions,
  isXpEligibleSet,
  sortPrescriptionsBySection,
} from "@/lib/programSections";
import {
  filterSetsForDate,
  getMadridTodayIsoDate,
  getMadridWeekdayKey,
  resolveAthleteSessionForWeekday,
  toCalendarDateIso,
} from "@/lib/coachSchedule";

export const INITIAL_EXERCISES: Exercise[] = [
  {
    id: "ex-1",
    name: "Barbell Back Squat",
    category: "barbell",
    primaryMuscle: "quadriceps",
    secondaryMuscles: ["glutes", "hamstrings", "core"],
    equipment: "Barbell, Squat Rack",
    movementPattern: "Squat",
    instructions: "Brace core, descend hips back and down until thighs pass parallel. Drive through midfoot.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-2",
    name: "Barbell Bench Press",
    category: "barbell",
    primaryMuscle: "chest",
    secondaryMuscles: ["shoulders", "arms"],
    equipment: "Barbell, Flat Bench",
    movementPattern: "Horizontal Push",
    instructions: "Retract scapulae, lower bar under control to sternum, press explosively locking out elbows.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-3",
    name: "Conventional Deadlift",
    category: "barbell",
    primaryMuscle: "hamstrings",
    secondaryMuscles: ["glutes", "back", "core"],
    equipment: "Barbell, Plates",
    movementPattern: "Hinge",
    instructions: "Hinge at hips, grip bar firmly, engage lats, push floor away through the heels.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-4",
    name: "Overhead Press",
    category: "barbell",
    primaryMuscle: "shoulders",
    secondaryMuscles: ["arms", "core"],
    equipment: "Barbell",
    movementPattern: "Vertical Push",
    instructions: "Press bar straight overhead moving head back to clear path, lock out overhead with ribs down.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-5",
    name: "Weighted Pull-Up",
    category: "bodyweight",
    primaryMuscle: "back",
    secondaryMuscles: ["arms", "core"],
    equipment: "Pull-Up Bar, Dip Belt",
    movementPattern: "Vertical Pull",
    instructions: "From full hang, pull chest to bar leading with elbows. Control descent.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-6",
    name: "Romanian Deadlift",
    category: "barbell",
    primaryMuscle: "hamstrings",
    secondaryMuscles: ["glutes", "back"],
    equipment: "Barbell",
    movementPattern: "Hinge",
    instructions: "Soft knees, push hips back maintaining flat back until deep hamstring stretch. Return by driving hips forward.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-7",
    name: "Incline Dumbbell Press",
    category: "dumbbell",
    primaryMuscle: "chest",
    secondaryMuscles: ["shoulders", "arms"],
    equipment: "Incline Bench, Dumbbells",
    movementPattern: "Horizontal Push",
    instructions: "Set bench at 30 degrees. Press dumbbells up and slightly inward over clavicles.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-8",
    name: "Chest Supported T-Bar Row",
    category: "machine",
    primaryMuscle: "back",
    secondaryMuscles: ["arms"],
    equipment: "Row Machine",
    movementPattern: "Horizontal Pull",
    instructions: "Drive elbows behind ribcage, squeeze upper back for 1 second, control the eccentric.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-9",
    name: "Push-ups",
    category: "bodyweight",
    primaryMuscle: "chest",
    secondaryMuscles: ["shoulders", "arms", "core"],
    equipment: "Bodyweight",
    movementPattern: "Horizontal Push",
    instructions: "Keep body in straight rigid line. Lower chest to floor, press up locking elbows.",
    trackingMethod: "bodyweight_reps"
  },
  {
    id: "ex-10",
    name: "Standard Plank",
    category: "bodyweight",
    primaryMuscle: "core",
    secondaryMuscles: ["shoulders", "glutes"],
    equipment: "Mat",
    movementPattern: "Isometric Core",
    instructions: "Hold rigid plank on forearms and toes. Breathe rhythmically without sagging hips.",
    trackingMethod: "isometric"
  },
  {
    id: "ex-11",
    name: "Treadmill Running / Walking",
    category: "cardio",
    primaryMuscle: "full_body",
    secondaryMuscles: ["quadriceps", "hamstrings", "glutes"],
    equipment: "Treadmill",
    movementPattern: "Gait / Aerobic",
    instructions: "Steady aerobic pace with upright posture and neutral foot strike.",
    trackingMethod: "distance_duration"
  },
  {
    id: "ex-12",
    name: "Stationary Cycling",
    category: "cardio",
    primaryMuscle: "quadriceps",
    secondaryMuscles: ["hamstrings", "glutes"],
    equipment: "Stationary Bike",
    movementPattern: "Cyclical Ergometer",
    instructions: "Maintain smooth cadence between 80-95 RPM with constant tension.",
    trackingMethod: "distance_duration"
  },
  {
    id: "ex-13",
    name: "Dumbbell Bicep Curl",
    category: "dumbbell",
    primaryMuscle: "arms",
    secondaryMuscles: [],
    equipment: "Dumbbells",
    movementPattern: "Elbow Flexion",
    instructions: "Pin elbows to ribs, curl dumbbells while supinating wrists at top.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-14",
    name: "Leg Press",
    category: "machine",
    primaryMuscle: "quadriceps",
    secondaryMuscles: ["glutes"],
    equipment: "45-Degree Leg Press",
    movementPattern: "Squat Machine",
    instructions: "Feet hip-width on sled. Lower smoothly to 90 degrees, press through heels without locking knees.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-15",
    name: "Leg Extension",
    category: "machine",
    primaryMuscle: "quadriceps",
    secondaryMuscles: [],
    equipment: "Leg Extension Machine",
    movementPattern: "Knee Extension",
    instructions: "Extend legs fully, pause 1 second at top contraction, lower slowly.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-16",
    name: "Walking Lunges",
    category: "dumbbell",
    primaryMuscle: "quadriceps",
    secondaryMuscles: ["glutes", "hamstrings"],
    equipment: "Dumbbells",
    movementPattern: "Lunge",
    instructions: "Step forward into deep lunge, back knee kissing floor, drive up through front heel.",
    trackingMethod: "weight_reps"
  },
  {
    id: "ex-17",
    name: "Parallel Bar Dips",
    category: "bodyweight",
    primaryMuscle: "chest",
    secondaryMuscles: ["arms", "shoulders"],
    equipment: "Dip Bars",
    movementPattern: "Vertical Push",
    instructions: "Lower until shoulders drop slightly below elbows, press upward locking arms.",
    trackingMethod: "weight_reps"
  }
];

export const INITIAL_PROGRAMS: Program[] = [
  {
    id: "prog-1",
    title: "Block A — Strength & Conditioning",
    description: "4-week undulating strength & conditioning mesocycle.",
    coachId: "usr-coach-1",
    coachName: "Head Coach",
    targetWeeks: 4,
    level: "intermediate",
    days: [
      {
        id: "day-1",
        name: "Day 1: Lower Body Strength (Squat Focus)",
        dayNumber: 1,
        weekdays: ["mon", "thu"],
        prescriptions: [
          {
            id: "rx-1",
            exerciseId: "ex-1",
            exerciseName: "Barbell Back Squat",
            sets: 4,
            repTarget: "5",
            targetLoadKg: 115,
            targetRpe: 8,
            restSeconds: 180,
            notes: "Focus on controlled 3-second eccentric."
          },
          {
            id: "rx-2",
            exerciseId: "ex-6",
            exerciseName: "Romanian Deadlift",
            sets: 3,
            repTarget: "8-10",
            targetLoadKg: 85,
            targetRpe: 7.5,
            restSeconds: 120,
            notes: "Deep hamstring stretch, no lumbar flexion."
          }
        ]
      },
      {
        id: "day-2",
        name: "Day 2: Upper Body Power (Bench Focus)",
        dayNumber: 2,
        weekdays: ["tue", "fri"],
        prescriptions: [
          {
            id: "rx-3",
            exerciseId: "ex-2",
            exerciseName: "Barbell Bench Press",
            sets: 4,
            repTarget: "6",
            targetLoadKg: 80,
            targetRpe: 8,
            restSeconds: 150,
            notes: "Pause 1 sec at sternum on every rep."
          },
          {
            id: "rx-4",
            exerciseId: "ex-5",
            exerciseName: "Weighted Pull-Up",
            sets: 3,
            repTarget: "6",
            targetLoadKg: 10,
            targetRpe: 8,
            restSeconds: 120
          }
        ]
      }
    ]
  }
];

const EMPTY_WORKOUT_SESSION: WorkoutSession = {
  id: "session-today",
  athleteId: "",
  programId: "prog-1",
  programTitle: INITIAL_PROGRAMS[0].title,
  dayName: INITIAL_PROGRAMS[0].days[0].name,
  dayNumber: 1,
  status: "in_progress",
  startedAt: "",
  sets: []
};

const STORAGE_KEY = "coachpro_state_v5";

export interface CoachProState {
  currentRole: UserRole;
  users: User[];
  athletes: AthleteProfile[];
  exercises: Exercise[];
  programs: Program[];
  activeSession: WorkoutSession;
  workoutHistory?: WorkoutSet[];
  notes: CoachNote[];
  checkIns: CheckIn[];
  messages: Message[];
  invoices: Invoice[];
  auditLogs: AuditEvent[];
}

export function resolveHistorySets(
  state: Pick<CoachProState, "workoutHistory" | "activeSession">
): WorkoutSet[] {
  const history = Array.isArray(state.workoutHistory) ? state.workoutHistory : [];
  const activeSets = Array.isArray(state.activeSession?.sets) ? state.activeSession.sets : [];
  if (history.length === 0) return activeSets;
  if (activeSets.length === 0) return history;
  const seen = new Set(history.map((s) => s.id));
  const merged = [...history];
  for (const s of activeSets) {
    if (!seen.has(s.id)) {
      seen.add(s.id);
      merged.push(s);
    }
  }
  return merged;
}

/**
 * PII-free baseline state prior to authenticated /api/bootstrap hydration.
 * No athlete names, emails, injuries, biometrics, or club roster data ever live in public client chunks.
 */
export function createDefaultState(): CoachProState {
  return {
    currentRole: "athlete",
    users: [],
    athletes: [],
    exercises: INITIAL_EXERCISES,
    programs: INITIAL_PROGRAMS,
    activeSession: { ...EMPTY_WORKOUT_SESSION, sets: [] },
    workoutHistory: [],
    notes: [],
    checkIns: [],
    messages: [],
    invoices: [],
    auditLogs: []
  };
}

const VALID_ROLES: UserRole[] = ["athlete", "coach", "org_admin", "platform_admin"];

export function normalizeCoachProState(
  rawState: Partial<CoachProState> | null | undefined
): { state: CoachProState; repaired: boolean } {
  const defaults = createDefaultState();
  if (!rawState || typeof rawState !== "object") {
    return { state: defaults, repaired: true };
  }

  let repaired = false;

  const currentRole = VALID_ROLES.includes(rawState.currentRole as UserRole)
    ? (rawState.currentRole as UserRole)
    : ((repaired = true), defaults.currentRole);

  const users = Array.isArray(rawState.users) ? rawState.users : ((repaired = true), defaults.users);

  const exercises =
    Array.isArray(rawState.exercises) && rawState.exercises.length >= INITIAL_EXERCISES.length
      ? rawState.exercises
      : ((repaired = true), defaults.exercises);

  const athletes: AthleteProfile[] = Array.isArray(rawState.athletes)
    ? rawState.athletes.map((a) => ({
        ...a,
        age: a.age ?? 22,
        heightCm: a.heightCm ?? 178,
        weightKg: a.weightKg ?? 75,
        experienceLevel: a.experienceLevel ?? "Athlete",
        scheduledWeekdays:
          Array.isArray(a.scheduledWeekdays) && a.scheduledWeekdays.length > 0
            ? a.scheduledWeekdays
            : ["tue", "wed", "thu", "fri"],
      }))
    : ((repaired = true), defaults.athletes);

  let programs: Program[];
  if (!Array.isArray(rawState.programs) || rawState.programs.length === 0) {
    programs = defaults.programs;
    repaired = true;
  } else {
    programs = rawState.programs.map((prog) => {
      if (!Array.isArray(prog.days)) repaired = true;
      const safeDays = Array.isArray(prog.days)
        ? prog.days.map((day, idx) => ({
            ...day,
            dayNumber: day.dayNumber ?? idx + 1,
            weekdays:
              Array.isArray(day.weekdays) && day.weekdays.length > 0
                ? day.weekdays
                : prog.id === "prog-1"
                  ? idx === 0
                    ? (["mon", "thu"] as WeekdayKey[])
                    : idx === 1
                      ? (["tue", "fri"] as WeekdayKey[])
                      : (["wed", "sat"] as WeekdayKey[])
                  : undefined,
            prescriptions: Array.isArray(day.prescriptions)
              ? sortPrescriptionsBySection(day.prescriptions)
              : []
          }))
        : [];
      return {
        ...prog,
        focus: prog.focus ?? deriveProgramFocus(safeDays),
        days: safeDays,
      };
    });
  }

  let activeSession: WorkoutSession;
  if (
    !rawState.activeSession ||
    typeof rawState.activeSession !== "object" ||
    !Array.isArray(rawState.activeSession.sets)
  ) {
    activeSession = { ...defaults.activeSession, sets: [] };
    repaired = true;
  } else {
    const matchedProgram =
      programs.find((p) => p.id === rawState.activeSession?.programId) || programs[0];
    if (matchedProgram && rawState.activeSession.programId !== matchedProgram.id) {
      activeSession = {
        ...rawState.activeSession,
        programId: matchedProgram.id,
        programTitle: matchedProgram.title
      };
      repaired = true;
    } else {
      activeSession = rawState.activeSession;
    }
  }

  const todayIso = getMadridTodayIsoDate();
  const workoutHistory = Array.isArray(rawState.workoutHistory)
    ? rawState.workoutHistory
    : [...activeSession.sets];
  const todaySets = filterSetsForDate(activeSession.sets, todayIso);
  const completedToday =
    activeSession.status === "completed" &&
    Boolean(activeSession.completedAt && toCalendarDateIso(activeSession.completedAt) === todayIso);

  if (
    todaySets.length !== activeSession.sets.length ||
    (activeSession.status === "completed" && !completedToday)
  ) {
    activeSession = {
      ...activeSession,
      sets: todaySets,
      status: completedToday ? "completed" : "in_progress",
      completedAt: completedToday ? activeSession.completedAt : undefined,
    };
  }

  const notes = Array.isArray(rawState.notes) ? rawState.notes : ((repaired = true), defaults.notes);
  const checkIns = Array.isArray(rawState.checkIns) ? rawState.checkIns : ((repaired = true), defaults.checkIns);
  const messages = Array.isArray(rawState.messages) ? rawState.messages : ((repaired = true), defaults.messages);
  const invoices = Array.isArray(rawState.invoices) ? rawState.invoices : ((repaired = true), defaults.invoices);
  const auditLogs = Array.isArray(rawState.auditLogs) ? rawState.auditLogs : ((repaired = true), defaults.auditLogs);

  return {
    state: {
      currentRole,
      users,
      athletes,
      exercises,
      programs,
      activeSession,
      workoutHistory,
      notes,
      checkIns,
      messages,
      invoices,
      auditLogs
    },
    repaired
  };
}

export function resolveActiveAthlete(
  state: Pick<CoachProState, "athletes">,
  userId?: string
): AthleteProfile | undefined {
  const athletes = Array.isArray(state.athletes) ? state.athletes : [];
  if (userId) {
    const direct = athletes.find((a) => a.id === userId);
    if (direct) return direct;
  }
  return athletes.find((a) => a.id === "usr-athlete-1") || athletes[0];
}

/**
 * Matches today's check-in consistently whether `c.athleteId` stores `usuarios.id`,
 * `futbolistas.id`, or legacy fallback `"usr-athlete-1"`.
 */
export function hasAthleteCheckedInToday(
  checkIns: CheckIn[] | undefined,
  userId: string | undefined,
  athleteId: string | undefined,
  todayIso: string
): boolean {
  if (!Array.isArray(checkIns) || checkIns.length === 0) return false;
  return checkIns.some((c) => {
    const sameDay = c.date?.slice(0, 10) === todayIso;
    if (!sameDay) return false;
    return (
      (Boolean(userId) && c.athleteId === userId) ||
      (Boolean(athleteId) && c.athleteId === athleteId) ||
      c.athleteId === "usr-athlete-1"
    );
  });
}

export function resolveActiveSessionContext(
  state: Pick<CoachProState, "programs" | "activeSession"> &
    Partial<Pick<CoachProState, "athletes" | "currentRole">>,
  options?: { weekday?: WeekdayKey; todayIso?: string }
): {
  session: WorkoutSession;
  program: Program | undefined;
  currentDay: ProgramDay | undefined;
  prescriptions: ExercisePrescription[];
  plannedSets: number;
  isRestDay: boolean;
} {
  const rawSession = state.activeSession;
  const baseSession: WorkoutSession =
    rawSession && Array.isArray(rawSession.sets)
      ? rawSession
      : { ...EMPTY_WORKOUT_SESSION, ...(rawSession || {}), sets: [] };

  const todayIso = options?.todayIso ?? getMadridTodayIsoDate();
  const todayWeekday = options?.weekday ?? getMadridWeekdayKey();
  const todaySets = filterSetsForDate(baseSession.sets, todayIso);
  const completedToday =
    baseSession.status === "completed" &&
    Boolean(baseSession.completedAt && toCalendarDateIso(baseSession.completedAt) === todayIso);

  const programs = Array.isArray(state.programs) ? state.programs : [];
  const athletes = Array.isArray(state.athletes) ? state.athletes : [];
  const targetAthlete =
    athletes.find((a) => a.id === baseSession.athleteId) ||
    (state.currentRole === "athlete" ? resolveActiveAthlete({ athletes }) : undefined);

  if (targetAthlete && programs.length > 0) {
    const scheduled = resolveAthleteSessionForWeekday(targetAthlete, programs, todayWeekday);
    const assignedProgram =
      scheduled?.program ||
      programs.find((p) => p.id === targetAthlete.assignedProgramId) ||
      programs.find((p) => p.id === baseSession.programId) ||
      programs[0];

    if (scheduled === null) {
      const session: WorkoutSession = {
        ...baseSession,
        programId: assignedProgram?.id || baseSession.programId,
        programTitle: assignedProgram?.title || baseSession.programTitle,
        dayNumber: 0,
        dayName: "Rest & Recovery Day",
        sets: todaySets,
        status: completedToday ? "completed" : "in_progress",
        completedAt: completedToday ? baseSession.completedAt : undefined,
      };
      return {
        session,
        program: assignedProgram,
        currentDay: undefined,
        prescriptions: [],
        plannedSets: 0,
        isRestDay: true,
      };
    }

    const currentDay = scheduled.programDay;
    const prescriptions = Array.isArray(scheduled.prescriptions)
      ? sortPrescriptionsBySection(scheduled.prescriptions)
      : [];
    const plannedSets = getMainSetPrescriptions(prescriptions).reduce(
      (acc, rx) => acc + (rx.sets || 0),
      0
    );
    const todayMainSets = todaySets.filter(isXpEligibleSet);
    const isCompleted = completedToday || (plannedSets > 0 && todayMainSets.length >= plannedSets);
    const session: WorkoutSession = {
      ...baseSession,
      programId: assignedProgram?.id || baseSession.programId,
      programTitle: assignedProgram?.title || baseSession.programTitle,
      dayNumber: currentDay?.dayNumber ?? baseSession.dayNumber,
      dayName: currentDay?.name ?? baseSession.dayName,
      sets: todaySets,
      status: isCompleted ? "completed" : "in_progress",
      completedAt: isCompleted ? baseSession.completedAt : undefined,
    };

    return {
      session,
      program: assignedProgram,
      currentDay,
      prescriptions,
      plannedSets,
      isRestDay: false,
    };
  }

  const program = programs.find((p) => p.id === baseSession.programId) || programs[0];
  const days = Array.isArray(program?.days) ? program.days : [];
  const currentDay = days.find((d) => d.dayNumber === baseSession.dayNumber) || days[0];
  const prescriptions = Array.isArray(currentDay?.prescriptions)
    ? sortPrescriptionsBySection(currentDay.prescriptions)
    : [];
  const plannedSets = getMainSetPrescriptions(prescriptions).reduce(
    (acc, rx) => acc + (rx.sets || 0),
    0
  );
  const todayMainSets = todaySets.filter(isXpEligibleSet);
  const isCompleted = completedToday || (plannedSets > 0 && todayMainSets.length >= plannedSets);
  const session: WorkoutSession = {
    ...baseSession,
    sets: todaySets,
    status: isCompleted ? "completed" : "in_progress",
    completedAt: isCompleted ? baseSession.completedAt : undefined,
  };

  return { session, program, currentDay, prescriptions, plannedSets, isRestDay: false };
}

export function loadSavedState(): CoachProState {
  if (typeof window === "undefined") {
    return createDefaultState();
  }

  try {
    // Purge legacy v4 storage containing static unauthenticated roster PII
    localStorage.removeItem("coachpro_state_v4");
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDefaultState();
    }
    const parsed = JSON.parse(raw) as Partial<CoachProState>;
    const { state: normalized } = normalizeCoachProState(parsed);
    return normalized;
  } catch {
    return createDefaultState();
  }
}

export function saveState(state: CoachProState) {
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error("Failed to save CoachPRO state", e);
    }
  }
}

export function clearSavedState() {
  if (typeof window !== "undefined") {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem("coachpro_state_v4");
    } catch {
      // Ignore storage access errors
    }
  }
}
