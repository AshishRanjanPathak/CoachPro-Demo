"use client";

import {
  User,
  Exercise,
  Program,
  ProgramDay,
  ExercisePrescription,
  WorkoutSession,
  AthleteProfile,
  CoachNote,
  CheckIn,
  Invoice,
  AuditEvent,
  UserRole,
  Message,
  WeekdayKey
} from "@/types";
import { getTodayIsoDate } from "@/lib/coachSchedule";
import { createInitialsAvatarDataUrl } from "@/lib/accountSecurity";

export const INITIAL_USERS: User[] = [
  {
    id: "usr-athlete-1",
    name: "Pablo Pazos",
    email: "p.pablopazos@gmail.com",
    role: "athlete",
    avatarUrl: createInitialsAvatarDataUrl("Pablo Pazos"),
    organizationId: "org-1",
    organizationName: "RcTraining • Verin FC"
  },
  {
    id: "usr-coach-1",
    name: "Emilio Pazos",
    email: "pazosseoaneemilio@gmail.com",
    role: "coach",
    avatarUrl: createInitialsAvatarDataUrl("Emilio Pazos"),
    organizationId: "org-1",
    organizationName: "RcTraining • Verin FC"
  },
  {
    id: "usr-admin-1",
    name: "Administrador",
    email: "admin@coachpro.com",
    role: "org_admin",
    avatarUrl: createInitialsAvatarDataUrl("Administrador"),
    organizationId: "org-1",
    organizationName: "RcTraining • Verin FC"
  },
  {
    id: "usr-plat-1",
    name: "Director General",
    email: "director@coachpro.com",
    role: "platform_admin",
    avatarUrl: createInitialsAvatarDataUrl("Director General"),
    organizationId: "org-platform",
    organizationName: "CoachPRO • RcTraining"
  }
];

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
    title: "Verin FC & RcTraining — Fuerza Block A",
    description: "4-week undulating strength & conditioning block designed by Emilio Pazos for Verin FC & RcTraining.",
    coachId: "usr-coach-1",
    coachName: "Emilio Pazos",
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

const HEAD_COACH_ID = "usr-coach-1";
const HEAD_COACH_NAME = "Emilio Pazos";
const PRIMARY_PROGRAM_ID = "prog-1";
const PRIMARY_PROGRAM_TITLE = "Verin FC & RcTraining — Fuerza Block A";

const BASE_INITIAL_ATHLETES: AthleteProfile[] = [
  {
    id: "ath-2",
    name: "Miguel Gandara",
    email: "miguelcelanova@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Miguel Gandara"),
    status: "needs_attention",
    squad: "Verin FC",
    sleepHours: 5.5,
    age: 30,
    heightCm: 200,
    weightKg: 83.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 18,
    adherencePercentage: 76,
    currentStreakDays: 1,
    lastWorkoutDate: "2026-11-08",
    recentPrCount: 1,
    trainingGoal: "Fuerza máxima y descarga de cuádriceps izquierdo y trapecio",
    fatigueLevel: "high",
    readinessScore: 4,
    injuryStatus: {
      hasInjury: true,
      injuryLocation: "Left Quad & Upper Traps (Cuádriceps Izq. / Trapecio)",
      severity: "moderate",
      details: "Dolencia activa (4/5) en cuádriceps izquierdo y trapecio. Adaptar carga de sentadilla.",
      flaggedAt: "2026-11-08"
    },
    priorityRank: 1
  },
  {
    id: "ath-3",
    name: "Iago",
    email: "rodrigueziago6@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Iago"),
    status: "needs_attention",
    squad: "Verin FC",
    sleepHours: 6.0,
    age: 29,
    heightCm: 173,
    weightKg: 66.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 19,
    adherencePercentage: 78,
    currentStreakDays: 2,
    lastWorkoutDate: "2026-11-08",
    recentPrCount: 1,
    trainingGoal: "Readaptación de isquiotibial izquierdo, gemelo derecho y pubalgia",
    fatigueLevel: "high",
    readinessScore: 5,
    injuryStatus: {
      hasInjury: true,
      injuryLocation: "Left Hamstring & Right Calf (Isquio Izq. / Gemelo Der.)",
      severity: "moderate",
      details: "Molestia activa en isquio izquierdo (4/5), gemelo derecho (3/5) y cadera izquierda.",
      flaggedAt: "2026-09-25"
    },
    priorityRank: 2
  },
  {
    id: "usr-athlete-1",
    name: "Pablo Pazos",
    email: "p.pablopazos@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Pablo Pazos"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.0,
    age: 23,
    heightCm: 186,
    weightKg: 80.0,
    experienceLevel: "Verin FC • Mediocampista",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri"],
    totalWorkoutsCompleted: 36,
    adherencePercentage: 94,
    currentStreakDays: 5,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 3,
    trainingGoal: "Fuerza de tren inferior, estabilidad de ingle y prevención en campo",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: {
      hasInjury: false,
      injuryLocation: "None",
      severity: "mild",
      details: "Carga leve previa en cadera/ingle izquierda controlada; movilidad completa.",
      flaggedAt: "2026-09-06"
    },
    priorityRank: 3
  },
  {
    id: "ath-4",
    name: "Vilachá",
    email: "mvilacha98@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Vilachá"),
    status: "needs_attention",
    squad: "Verin FC",
    sleepHours: 6.5,
    age: 27,
    heightCm: 180,
    weightKg: 73.5,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 21,
    adherencePercentage: 84,
    currentStreakDays: 2,
    lastWorkoutDate: "2026-11-28",
    recentPrCount: 1,
    trainingGoal: "Control de hombro izquierdo y fuerza unilateral",
    fatigueLevel: "moderate",
    readinessScore: 6,
    injuryStatus: {
      hasInjury: true,
      injuryLocation: "Left Shoulder (Hombro Izquierdo)",
      severity: "mild",
      details: "Molestia leve en hombro izquierdo (2/5). Priorizar estabilidad escapular.",
      flaggedAt: "2026-08-26"
    },
    priorityRank: 2
  },
  {
    id: "ath-5",
    name: "Miguel López",
    email: "miguellopez0065@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Miguel López"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.8,
    age: 20,
    heightCm: 182,
    weightKg: 81.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 34,
    adherencePercentage: 95,
    currentStreakDays: 6,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 4,
    trainingGoal: "Potencia de arranque y protección lumbar",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 4
  },
  {
    id: "ath-6",
    name: "Daniel Dos Santos (Bufalo)",
    email: "danimandin416@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Daniel Dos Santos"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.4,
    age: 22,
    heightCm: 168,
    weightKg: 75.0,
    experienceLevel: "Verin FC • Defensa",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 26,
    adherencePercentage: 88,
    currentStreakDays: 3,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Duels defensive stability & lower-body reactive strength",
    fatigueLevel: "moderate",
    readinessScore: 7,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 5
  },
  {
    id: "ath-7",
    name: "Jorge Aires Blanco (Keyta)",
    email: "jorgeairesblanco5@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Jorge Aires"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.1,
    age: 26,
    heightCm: 190,
    weightKg: 89.0,
    experienceLevel: "Verin FC • Defensa",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 31,
    adherencePercentage: 93,
    currentStreakDays: 5,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 3,
    trainingGoal: "Fuerza absoluta: Sentadilla 115kg / Peso Muerto 115kg / Banca 80kg",
    fatigueLevel: "low",
    readinessScore: 9,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 6
  },
  {
    id: "ath-8",
    name: "Cristian Salgado",
    email: "cristiansalgadoverin@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Cristian Salgado"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.5,
    age: 20,
    heightCm: 175,
    weightKg: 69.0,
    experienceLevel: "Verin FC • Mediocampista",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 27,
    adherencePercentage: 90,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Remo 50kg, Dominadas y resistencia repetida de sprint",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 7
  },
  {
    id: "ath-9",
    name: "Victor",
    email: "vitifernandez2008@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Victor"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.4,
    age: 18,
    heightCm: 172,
    weightKg: 68.7,
    experienceLevel: "Verin FC • Defensa",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["mon", "tue", "wed", "thu", "fri"],
    totalWorkoutsCompleted: 29,
    adherencePercentage: 96,
    currentStreakDays: 6,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 3,
    trainingGoal: "Control pélvico/lumbar y progresión en Sentadilla",
    fatigueLevel: "low",
    readinessScore: 9,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 7
  },
  {
    id: "ath-10",
    name: "Pablo Salgado",
    email: "pablosalgadoalvar@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Pablo Salgado"),
    status: "active",
    squad: "RcTraining",
    sleepHours: 7.6,
    age: 20,
    heightCm: 180,
    weightKg: 81.0,
    experienceLevel: "RcTraining • Alta Completa LCA",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "thu", "fri"],
    totalWorkoutsCompleted: 22,
    adherencePercentage: 89,
    currentStreakDays: 3,
    lastWorkoutDate: "2026-12-05",
    recentPrCount: 2,
    trainingGoal: "Consolidación de fuerza simétrica post-LCA derecha",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 8
  },
  {
    id: "ath-11",
    name: "Aitor Toro",
    email: "aitorblancoo55@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Aitor Toro"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.9,
    age: 22,
    heightCm: 194,
    weightKg: 81.0,
    experienceLevel: "Verin FC • Defensa",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 25,
    adherencePercentage: 90,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Juego aéreo, potencia excéntrica de gemelos y fuerza general",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 8
  },
  {
    id: "ath-12",
    name: "Sergio",
    email: "sergio630748582@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Sergio"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.8,
    age: 24,
    heightCm: 175,
    weightKg: 73.0,
    experienceLevel: "Verin FC • Mediocampista",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 39,
    adherencePercentage: 96,
    currentStreakDays: 7,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 3,
    trainingGoal: "Continuidad física de mediocampo y prevención isquiotibial",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 9
  },
  {
    id: "ath-13",
    name: "Alejandro",
    email: "alejandrodapiasanchez@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Alejandro"),
    status: "active",
    squad: "RcTraining",
    sleepHours: 8.1,
    age: 19,
    heightCm: 170,
    weightKg: 60.0,
    experienceLevel: "RcTraining • Fuerza",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["mon", "tue", "wed", "thu", "fri"],
    totalWorkoutsCompleted: 24,
    adherencePercentage: 92,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 3,
    trainingGoal: "Progresión en Press Banca, Remo y Peso Muerto",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 10
  },
  {
    id: "ath-14",
    name: "Adri",
    email: "paradaferreiraadrian@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Adri"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.4,
    age: 20,
    heightCm: 170,
    weightKg: 73.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 18,
    adherencePercentage: 82,
    currentStreakDays: 2,
    lastWorkoutDate: "2026-12-05",
    recentPrCount: 1,
    trainingGoal: "Aceleración en banda y fuerza funcional",
    fatigueLevel: "moderate",
    readinessScore: 7,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 10
  },
  {
    id: "ath-15",
    name: "Alvarito",
    email: "alvaroparadaferreira@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Alvarito"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.7,
    age: 15,
    heightCm: 183,
    weightKg: 99.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["mon", "wed", "fri"],
    totalWorkoutsCompleted: 25,
    adherencePercentage: 95,
    currentStreakDays: 5,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 3,
    trainingGoal: "Recomposicion corporal, fuerza básica y agilidad",
    fatigueLevel: "low",
    readinessScore: 9,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 11
  },
  {
    id: "ath-16",
    name: "Diego Alvarez",
    email: "dalvarezbarja@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Diego Alvarez"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.3,
    age: 19,
    heightCm: 168,
    weightKg: 66.0,
    experienceLevel: "Verin FC • Defensa",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 28,
    adherencePercentage: 97,
    currentStreakDays: 6,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 4,
    trainingGoal: "Velocidad repetida y estabilidad articular de tobillo/rodilla",
    fatigueLevel: "low",
    readinessScore: 9,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 12
  },
  {
    id: "ath-17",
    name: "Junior",
    email: "juniorhuaca97@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Junior"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.2,
    age: 22,
    heightCm: 176,
    weightKg: 72.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 21,
    adherencePercentage: 87,
    currentStreakDays: 3,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Potencia de sprint y explosividad ofensiva",
    fatigueLevel: "moderate",
    readinessScore: 7,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 13
  },
  {
    id: "ath-18",
    name: "Mociño",
    email: "adrianmocinodecelis@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Mociño"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.9,
    age: 22,
    heightCm: 178,
    weightKg: 71.0,
    experienceLevel: "Verin FC • Mediocampista",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 23,
    adherencePercentage: 89,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Capacidad aeróbica y resistencia a la fatiga",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 14
  },
  {
    id: "ath-19",
    name: "Enio",
    email: "eniomagrojunior@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Enio"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.8,
    age: 33,
    heightCm: 180,
    weightKg: 79.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 30,
    adherencePercentage: 93,
    currentStreakDays: 5,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 2,
    trainingGoal: "Mantenimiento de fuerza explosiva y recuperación rápida",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 15
  },
  {
    id: "ath-20",
    name: "Mellado",
    email: "alvaromelladogarcia@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Mellado"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.4,
    age: 22,
    heightCm: 183,
    weightKg: 77.0,
    experienceLevel: "Verin FC • Mediocampista",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 35,
    adherencePercentage: 98,
    currentStreakDays: 8,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 4,
    trainingGoal: "Control de carga de partido y fuerza tren inferior",
    fatigueLevel: "low",
    readinessScore: 9,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 16
  },
  {
    id: "ath-21",
    name: "Ivan Bousés",
    email: "fernandezfernandezi30@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Ivan Bousés"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.3,
    age: 24,
    heightCm: 178,
    weightKg: 74.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 20,
    adherencePercentage: 85,
    currentStreakDays: 3,
    lastWorkoutDate: "2026-12-05",
    recentPrCount: 1,
    trainingGoal: "Protección de gemelo derecho y lumbopelvis",
    fatigueLevel: "low",
    readinessScore: 7,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 17
  },
  {
    id: "ath-22",
    name: "Pepi",
    email: "gargildav@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Pepi"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.7,
    age: 27,
    heightCm: 182,
    weightKg: 81.0,
    experienceLevel: "Verin FC • Defensa",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 24,
    adherencePercentage: 90,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Fuerza defensiva y estabilidad de core",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 18
  },
  {
    id: "ath-23",
    name: "Borja",
    email: "boorjaprzzzzz@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Borja"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.4,
    age: 22,
    heightCm: 183,
    weightKg: 81.5,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 23,
    adherencePercentage: 88,
    currentStreakDays: 3,
    lastWorkoutDate: "2026-12-05",
    recentPrCount: 2,
    trainingGoal: "Prevención de aductor e isquio derecho en sprint",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 19
  },
  {
    id: "ath-24",
    name: "Adri Martinez",
    email: "adrianmartinez130206@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Adri Martinez"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.9,
    age: 20,
    heightCm: 185,
    weightKg: 74.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 22,
    adherencePercentage: 89,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Estabilidad de rodilla con vendaje preventivo y potencia",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 20
  },
  {
    id: "ath-25",
    name: "Paulo Rodrigues",
    email: "pvfaioes2006@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Paulo Rodrigues"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.0,
    age: 20,
    heightCm: 174,
    weightKg: 71.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 26,
    adherencePercentage: 94,
    currentStreakDays: 5,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 3,
    trainingGoal: "Press Banca 60kg+, Sentadilla y prevención de isquios",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 21
  },
  {
    id: "ath-26",
    name: "Joao Victor",
    email: "jvbsjoaovictorbatista12345@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Joao Victor"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.6,
    age: 21,
    heightCm: 177,
    weightKg: 73.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri", "sun"],
    totalWorkoutsCompleted: 22,
    adherencePercentage: 91,
    currentStreakDays: 3,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Readaptación muscular de pubalgia y fuerza de tren inferior",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 22
  },
  {
    id: "ath-27",
    name: "Elias",
    email: "barrioselias001@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Elias"),
    status: "active",
    squad: "RcTraining",
    sleepHours: 7.8,
    age: 21,
    heightCm: 200,
    weightKg: 90.0,
    experienceLevel: "RcTraining • Hipertrofia",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["thu"],
    totalWorkoutsCompleted: 18,
    adherencePercentage: 92,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-05",
    recentPrCount: 3,
    trainingGoal: "PIERNACA y Espalda-Bíceps: Sentadilla, Hip Thrust y Remo",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 23
  },
  {
    id: "ath-28",
    name: "Rogerio Pinto",
    email: "rogeriopinto823@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Rogerio Pinto"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.1,
    age: 27,
    heightCm: 176,
    weightKg: 77.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri"],
    totalWorkoutsCompleted: 27,
    adherencePercentage: 94,
    currentStreakDays: 5,
    lastWorkoutDate: "2026-12-08",
    recentPrCount: 2,
    trainingGoal: "Potencia de tren inferior y velocidad terminal",
    fatigueLevel: "low",
    readinessScore: 9,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 24
  },
  {
    id: "ath-29",
    name: "Lucas Ventura López",
    email: "lopesjogador30@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Lucas Ventura"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 7.7,
    age: 29,
    heightCm: 174,
    weightKg: 79.0,
    experienceLevel: "Verin FC • Delantero",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri"],
    totalWorkoutsCompleted: 24,
    adherencePercentage: 91,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Estabilidad de cambio de dirección y fuerza excéntrica",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 25
  },
  {
    id: "ath-30",
    name: "Raúl Toro",
    email: "rsalgadotoro@gmail.com",
    avatarUrl: createInitialsAvatarDataUrl("Raúl Toro"),
    status: "active",
    squad: "Verin FC",
    sleepHours: 8.2,
    age: 17,
    heightCm: 167,
    weightKg: 61.0,
    experienceLevel: "Verin FC • Defensa",
    assignedCoachId: HEAD_COACH_ID,
    assignedCoachName: HEAD_COACH_NAME,
    assignedProgramId: PRIMARY_PROGRAM_ID,
    assignedProgramTitle: PRIMARY_PROGRAM_TITLE,
    scheduledWeekdays: ["tue", "wed", "thu", "fri"],
    totalWorkoutsCompleted: 20,
    adherencePercentage: 90,
    currentStreakDays: 4,
    lastWorkoutDate: "2026-12-06",
    recentPrCount: 2,
    trainingGoal: "Desarrollo físico base y prevención de lesiones",
    fatigueLevel: "low",
    readinessScore: 8,
    injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
    priorityRank: 26
  }
];

function defaultWeekdaysForAthlete(ath: AthleteProfile): WeekdayKey[] {
  if (Array.isArray(ath.scheduledWeekdays) && ath.scheduledWeekdays.length > 0) {
    return ath.scheduledWeekdays;
  }
  if (ath.squad === "RcTraining") {
    return ["tue", "thu", "fri"];
  }
  return ["tue", "wed", "thu", "fri", "sun"];
}

function getDemoTodayIso(): string {
  return getTodayIsoDate();
}

const TODAY_DEMO_COMPLETED_IDS = new Set([
  "ath-5",
  "ath-7",
  "ath-9",
  "ath-15",
  "ath-16",
  "ath-20",
  "ath-28",
]);

export const INITIAL_ATHLETES: AthleteProfile[] = BASE_INITIAL_ATHLETES.map((ath) => {
  const todayIso = getDemoTodayIso();
  return {
    ...ath,
    scheduledWeekdays: defaultWeekdaysForAthlete(ath),
    lastWorkoutDate: TODAY_DEMO_COMPLETED_IDS.has(ath.id) ? todayIso : ath.lastWorkoutDate,
  };
});

export const INITIAL_WORKOUT_SESSION: WorkoutSession = {
  id: "session-today",
  athleteId: "usr-athlete-1",
  programId: "prog-1",
  programTitle: "Verin FC & RcTraining — Fuerza Block A",
  dayName: "Day 1: Lower Body Strength (Squat Focus)",
  dayNumber: 1,
  status: "in_progress",
  startedAt: "2026-12-08T18:30:00.000Z",
  sets: [
    {
      id: "set-1",
      exerciseId: "ex-1",
      exerciseName: "Barbell Back Squat",
      setNumber: 1,
      prescribedWeightKg: 140,
      prescribedReps: 5,
      completedWeightKg: 140,
      completedReps: 5,
      rpe: 7.5,
      isPr: false,
      completedAt: "2026-10-27T08:45:00.000Z"
    },
    {
      id: "set-2",
      exerciseId: "ex-1",
      exerciseName: "Barbell Back Squat",
      setNumber: 2,
      prescribedWeightKg: 140,
      prescribedReps: 5,
      completedWeightKg: 142.5,
      completedReps: 5,
      rpe: 8,
      isPr: true,
      completedAt: "2026-10-27T08:50:00.000Z"
    }
  ]
};

export const INITIAL_MESSAGES: Message[] = [
  {
    id: "msg-1",
    conversationId: "conv-pablo-emilio",
    senderId: "usr-athlete-1",
    senderName: "Pablo Pazos",
    senderRole: "athlete",
    recipientId: "usr-coach-1",
    content: "Emilio, completé la sesión de Fuerza y Sentadilla bien hoy; cero molestia en la ingle.",
    timestamp: "2026-12-08 20:35",
    isRead: true
  },
  {
    id: "msg-2",
    conversationId: "conv-pablo-emilio",
    senderId: "usr-coach-1",
    senderName: "Emilio Pazos",
    senderRole: "coach",
    recipientId: "usr-athlete-1",
    content: "Buen trabajo Pablo. Seguimos con esta carga esta semana y cuidando la movilidad de cadera.",
    timestamp: "2026-12-08 20:50",
    isRead: true
  },
  {
    id: "msg-3",
    conversationId: "conv-miguel-emilio",
    senderId: "ath-2",
    senderName: "Miguel Gandara",
    senderRole: "athlete",
    recipientId: "usr-coach-1",
    content: "Emilio, sigo con sobrecarga en el cuádriceps izquierdo y el trapecio tras el último partido.",
    timestamp: "2026-12-08 18:10",
    isRead: false
  }
];

export const INITIAL_COACH_NOTES: CoachNote[] = [
  {
    id: "note-1",
    athleteId: "usr-athlete-1",
    coachId: "usr-coach-1",
    authorName: "Emilio Pazos",
    content: "Pablo Pazos mantiene gran regularidad semanal (Verin FC). Controlar carga acumulada en ingle izquierda.",
    isPrivate: false,
    createdAt: "2026-12-08T19:30:00Z"
  },
  {
    id: "note-2",
    athleteId: "ath-2",
    coachId: "usr-coach-1",
    authorName: "Emilio Pazos",
    content: "URGENTE: Miguel Gandara presenta dolencia 4/5 en cuádriceps izquierdo y trapecio. Aplicar descarga preventiva en PIERNACA.",
    isPrivate: true,
    createdAt: "2026-12-08T18:20:00Z"
  }
];

export const INITIAL_CHECKINS: CheckIn[] = [
  {
    id: "chk-1",
    athleteId: "usr-athlete-1",
    athleteName: "Pablo Pazos",
    date: "2026-12-08",
    readinessScore: 8,
    sorenessScore: 2,
    fatigueLevel: "low",
    sleepHours: 8.0,
    hasInjury: false,
    notes: "Buenas sensaciones, ingle estable."
  },
  {
    id: "chk-2",
    athleteId: "ath-2",
    athleteName: "Miguel Gandara",
    date: "2026-12-08",
    readinessScore: 4,
    sorenessScore: 4,
    fatigueLevel: "high",
    sleepHours: 5.5,
    hasInjury: true,
    injuryLocation: "Left Quad & Upper Traps (Cuádriceps Izq. / Trapecio)",
    injurySeverity: "moderate",
    injuryNotes: "Dolencia activa (4/5) en trapecio y cuádriceps izquierdo.",
    notes: "Carga alta tras partido."
  }
];

export const INITIAL_INVOICES: Invoice[] = [
  {
    id: "INV-2026-001",
    date: "2026-12-01",
    amount: 199.00,
    currency: "EUR",
    status: "paid",
    planName: "RcTraining • Single-Coach Pro (Up to 50 Athletes)"
  }
];

export const INITIAL_AUDIT_LOGS: AuditEvent[] = [
  {
    id: "audit-1",
    timestamp: "2026-12-08 10:14:02",
    actorName: "Emilio Pazos (Coach)",
    action: "Assigned Fuerza Block A (PIERNACA / PECHO TRICEPS)",
    target: "Pablo Pazos (Verin FC)",
    status: "success"
  },
  {
    id: "audit-2",
    timestamp: "2026-12-08 20:34:18",
    actorName: "Pablo Pazos (Athlete)",
    action: "Logged Training Check-In & Sets",
    target: "Verin FC • Fuerza",
    status: "success"
  },
  {
    id: "audit-3",
    timestamp: "2026-12-08 18:10:00",
    actorName: "Miguel Gandara (Athlete)",
    action: "Flagged Injury: Left Quad & Upper Traps",
    target: "Emilio Pazos Attention Queue",
    status: "warning"
  }
];

const STORAGE_KEY = "coachpro_state_v4";

export interface CoachProState {
  currentRole: UserRole;
  users: User[];
  athletes: AthleteProfile[];
  exercises: Exercise[];
  programs: Program[];
  activeSession: WorkoutSession;
  notes: CoachNote[];
  checkIns: CheckIn[];
  messages: Message[];
  invoices: Invoice[];
  auditLogs: AuditEvent[];
}

export function createDefaultState(): CoachProState {
  return {
    currentRole: "athlete",
    users: INITIAL_USERS,
    athletes: INITIAL_ATHLETES,
    exercises: INITIAL_EXERCISES,
    programs: INITIAL_PROGRAMS,
    activeSession: INITIAL_WORKOUT_SESSION,
    notes: INITIAL_COACH_NOTES,
    checkIns: INITIAL_CHECKINS,
    messages: INITIAL_MESSAGES,
    invoices: INITIAL_INVOICES,
    auditLogs: INITIAL_AUDIT_LOGS
  };
}

const VALID_ROLES: UserRole[] = ["athlete", "coach", "org_admin", "platform_admin"];

/**
 * Validates and repairs persisted CoachPRO state so missing or empty
 * collections (e.g. from older storage payloads or deleted templates)
 * never leave screens referencing undefined programs, days, or sessions.
 */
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

  const users =
    Array.isArray(rawState.users) && rawState.users.length > 0
      ? rawState.users
      : ((repaired = true), defaults.users);

  const exercises =
    Array.isArray(rawState.exercises) && rawState.exercises.length >= INITIAL_EXERCISES.length
      ? rawState.exercises
      : ((repaired = true), defaults.exercises);

  let athletes: AthleteProfile[];
  if (!Array.isArray(rawState.athletes) || rawState.athletes.length < INITIAL_ATHLETES.length) {
    athletes = defaults.athletes;
    repaired = true;
  } else {
    athletes = rawState.athletes.map((a) => {
      const init = INITIAL_ATHLETES.find((ia) => ia.id === a.id);
      return {
        ...a,
        age: a.age ?? init?.age ?? 26,
        heightCm: a.heightCm ?? init?.heightCm ?? 178,
        weightKg: a.weightKg ?? init?.weightKg ?? 83.5,
        experienceLevel: a.experienceLevel ?? init?.experienceLevel ?? "Intermediate Lifter (3 yrs)",
        scheduledWeekdays:
          Array.isArray(a.scheduledWeekdays) && a.scheduledWeekdays.length > 0
            ? a.scheduledWeekdays
            : init?.scheduledWeekdays,
        lastWorkoutDate:
          a.lastWorkoutDate === "2026-10-27" && init?.lastWorkoutDate
            ? init.lastWorkoutDate
            : a.lastWorkoutDate
      };
    });
  }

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
                : idx === 0
                  ? (["mon", "thu"] as WeekdayKey[])
                  : idx === 1
                    ? (["tue", "fri"] as WeekdayKey[])
                    : (["wed", "sat"] as WeekdayKey[]),
            prescriptions: Array.isArray(day.prescriptions) ? day.prescriptions : []
          }))
        : [];
      return { ...prog, days: safeDays };
    });
  }

  let activeSession: WorkoutSession;
  if (
    !rawState.activeSession ||
    typeof rawState.activeSession !== "object" ||
    !Array.isArray(rawState.activeSession.sets)
  ) {
    activeSession = defaults.activeSession;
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
      notes,
      checkIns,
      messages,
      invoices,
      auditLogs
    },
    repaired
  };
}

/**
 * Resolves the active athlete profile matching userId, defaulting safely.
 */
export function resolveActiveAthlete(
  state: Pick<CoachProState, "athletes">,
  userId?: string
): AthleteProfile | undefined {
  const athletes = Array.isArray(state.athletes) ? state.athletes : INITIAL_ATHLETES;
  if (userId) {
    const direct = athletes.find((a) => a.id === userId);
    if (direct) return direct;
  }
  return athletes.find((a) => a.id === "usr-athlete-1") || athletes[0];
}

/**
 * Resolves active workout session, matching program, current day, and
 * exercise prescriptions without throwing when programs or days are empty.
 */
export function resolveActiveSessionContext(
  state: Pick<CoachProState, "programs" | "activeSession">
): {
  session: WorkoutSession;
  program: Program | undefined;
  currentDay: ProgramDay | undefined;
  prescriptions: ExercisePrescription[];
  plannedSets: number;
} {
  const rawSession = state.activeSession;
  const session: WorkoutSession =
    rawSession && Array.isArray(rawSession.sets)
      ? rawSession
      : { ...INITIAL_WORKOUT_SESSION, ...(rawSession || {}), sets: [] };

  const programs = Array.isArray(state.programs) ? state.programs : [];
  const program = programs.find((p) => p.id === session.programId) || programs[0];
  const days = Array.isArray(program?.days) ? program.days : [];
  const currentDay = days.find((d) => d.dayNumber === session.dayNumber) || days[0];
  const prescriptions = Array.isArray(currentDay?.prescriptions) ? currentDay.prescriptions : [];
  const plannedSets = prescriptions.reduce((acc, rx) => acc + (rx.sets || 0), 0);

  return { session, program, currentDay, prescriptions, plannedSets };
}

export function loadSavedState(): CoachProState {
  if (typeof window === "undefined") {
    return createDefaultState();
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createDefaultState();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      } catch {
        // Ignore storage quota or private mode errors
      }
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<CoachProState>;
    const { state: normalized, repaired } = normalizeCoachProState(parsed);
    if (repaired) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      } catch {
        // Ignore storage quota or private mode errors
      }
    }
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
