import { z } from "zod";

/**
 * Zod Schemas for Runtime Validation.
 * Follows Fail-Fast principle: catches corrupt input data at system boundaries before persisting.
 */

export const programSectionSchema = z.enum(["warmup", "activation", "main"]);
export const programFocusSchema = z.enum([
  "strength",
  "hypertrophy",
  "hiit",
  "power",
  "endurance",
  "mobility",
  "recovery",
]);

export const workoutSetInputSchema = z.object({
  id: z.string().uuid().optional(),
  exerciseId: z.string().min(1, "Exercise ID is required"),
  exerciseName: z.string().min(1, "Exercise name is required"),
  section: programSectionSchema.optional(),
  setNumber: z.number().int().min(1, "Set number must be >= 1"),
  prescribedWeightKg: z.number().nonnegative().optional(),
  prescribedReps: z.union([z.string(), z.number()]).optional(),
  prescribedMinutes: z.number().nonnegative().optional(),
  completedWeightKg: z.number().nonnegative("Weight cannot be negative").optional(),
  weight: z.number().nonnegative("Weight cannot be negative").optional(),
  completedReps: z.number().int().nonnegative("Reps cannot be negative").optional(),
  reps: z.number().int().nonnegative("Reps cannot be negative").optional(),
  completedMinutes: z.number().nonnegative().optional(),
  completedDistanceKm: z.number().nonnegative().optional(),
  isBodyweightOnly: z.boolean().default(false),
  rpe: z.number().min(1).max(10).optional(),
  notes: z.string().max(500).optional(),
  isPr: z.boolean().default(false),
}).transform((data) => {
  const completedWeight = data.completedWeightKg ?? data.weight ?? 0;
  const completedReps = data.completedReps ?? data.reps ?? 0;
  return {
    ...data,
    completedWeightKg: completedWeight,
    completedReps: completedReps,
  };
});

export const batchWorkoutSetsInputSchema = z.object({
  sets: z.array(workoutSetInputSchema).min(1, "At least one set is required"),
  idempotencyKey: z.string().optional(),
});

const REP_TARGET_RE = /^(?:\d+(?:\s*[-–]\s*\d+)?(?:\s*(?:s|sec|secs|m|min|mins|h|hr|hrs|km|mi|reps?))?|amrap|max)$/i;

export const exercisePrescriptionInputSchema = z.object({
  id: z.string().optional(),
  exerciseId: z.string().min(1, "Exercise ID is required"),
  exerciseName: z.string().min(1, "Exercise name is required"),
  section: programSectionSchema.optional(),
  sets: z.number().int().min(1, "Sets must be at least 1").max(20),
  repTarget: z.union([
    z.number().int().min(1, "Rep target must be at least 1"),
    z
      .string()
      .trim()
      .min(1, "Rep target is required")
      .max(32, "Rep target is too long")
      .regex(
        REP_TARGET_RE,
        "Enter a valid rep or time target (e.g. 8-10, 5, 45s, 15 min)."
      ),
  ]),
  targetLoadKg: z.number().nonnegative().optional(),
  targetRpe: z.number().min(1).max(10).optional(),
  targetDurationMinutes: z.number().positive().optional(),
  restSeconds: z.number().int().nonnegative().optional(),
  notes: z.string().max(500).optional(),
});

export const programDayInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1, "Day name is required"),
  dayNumber: z.number().int().min(1),
  focus: programFocusSchema.optional(),
  weekdays: z
    .array(z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]))
    .optional(),
  prescriptions: z.array(exercisePrescriptionInputSchema),
});

export const createProgramInputSchema = z.object({
  id: z.string().min(1).max(80).optional(),
  title: z.string().min(2, "Program title must be at least 2 characters").max(100),
  description: z.string().max(1000).default("Structured training block.").optional(),
  targetWeeks: z.number().int().min(1).max(52).optional(),
  weeksCount: z.number().int().min(1).max(52).optional(),
  level: z.enum(["beginner", "intermediate", "advanced"]).default("intermediate"),
  focus: z.union([programFocusSchema, z.literal("mixed")]).optional(),
  isTemplate: z.boolean().default(false),
  days: z.array(programDayInputSchema).min(1, "Add at least one training day."),
}).transform((data) => ({
  ...data,
  description: data.description ?? "Structured training block.",
  targetWeeks: data.targetWeeks ?? data.weeksCount ?? 4,
  days: data.days ?? [],
}));

export const injuryItemInputSchema = z.object({
  location: z.string().trim().min(1).max(120),
  view: z.enum(["front", "side", "back"]).optional(),
  severity: z.enum(["mild", "moderate", "severe"]).optional(),
  details: z.string().max(500).optional(),
});

export const checkInInputSchema = z.object({
  readinessScore: z.number().min(1).max(10).default(8).optional(),
  fatigueLevel: z.enum(["low", "moderate", "high", "severe"]).optional(),
  fatigue: z.union([z.enum(["low", "moderate", "high", "severe"]), z.number()]).optional(),
  sorenessScore: z.number().int().min(1).max(5).optional(),
  soreness: z.number().int().min(1).max(5).optional(),
  sleepHours: z.number().min(0).max(24),
  hasInjury: z.boolean().default(false),
  injuryDetails: z.string().max(500).optional(),
  injuryLocation: z.string().max(200).optional(),
  injuryLocations: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  injuries: z.array(injuryItemInputSchema).max(12).optional(),
  injurySeverity: z.enum(["mild", "moderate", "severe"]).optional(),
  notes: z.string().max(500).optional(),
}).transform((data) => {
  const soreness = data.sorenessScore ?? data.soreness ?? 1;
  const fatigue = typeof data.fatigue === "string" ? data.fatigue : (data.fatigueLevel ?? "low");
  return {
    ...data,
    readinessScore: data.readinessScore ?? 8,
    sorenessScore: soreness,
    fatigueLevel: (["low", "moderate", "high", "severe"].includes(fatigue) ? fatigue : "low") as "low" | "moderate" | "high" | "severe",
  };
});

export const injuryRecoveryInputSchema = z
  .object({
    athleteId: z.string().min(1).optional(),
    injuryId: z.string().min(1).max(120).optional(),
    injuryLocation: z.string().trim().min(1).max(120).optional(),
    recoverAll: z.boolean().optional().default(false),
  })
  .refine((d) => Boolean(d.recoverAll || d.injuryId || d.injuryLocation), {
    message: "Provide injuryId, injuryLocation, or recoverAll=true",
  });

export const athleteProfileUpdateSchema = z.object({
  athleteId: z.string().min(1).optional(),
  weightKg: z.number().min(20).max(300).optional(),
  heightCm: z.number().int().min(100).max(250).optional(),
  age: z.number().int().min(10).max(120).optional(),
  experienceLevel: z.string().max(80).optional(),
  trainingGoal: z.string().max(300).optional(),
  squad: z.string().max(60).optional(),
  status: z.enum(["active", "needs_attention", "inactive"]).optional(),
  assignedProgramId: z.string().max(80).optional(),
  scheduledWeekdays: z
    .array(z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]))
    .max(7)
    .optional(),
});

export const deleteWorkoutSetsInputSchema = z.object({
  athleteId: z.string().min(1).optional(),
  setIds: z.array(z.string().min(1).max(120)).min(1).max(50),
});

export const chatMessageInputSchema = z.object({
  recipientId: z.string().min(1).max(120).optional(),
  athleteId: z.string().min(1).max(120).optional(),
  content: z.string().trim().min(1, "Message is required").max(2000),
  isNudge: z.boolean().optional().default(false),
});

export const markMessagesReadInputSchema = z.object({
  athleteId: z.string().min(1).max(120).optional(),
});

export const coachNoteInputSchema = z.object({
  athleteId: z.string().min(1).max(120),
  content: z.string().trim().min(1, "Note cannot be empty").max(2000),
  isPrivate: z.boolean().optional().default(false),
});

export const userProfileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  avatarUrl: z
    .string()
    .max(250_000)
    .refine(
      (val) =>
        /^data:image\/(?:png|jpe?g|webp|avif|gif);base64,[A-Za-z0-9+/=]+$/i.test(val) ||
        val.startsWith("https://") ||
        (val.startsWith("/") && !val.startsWith("//")),
      { message: "Invalid avatar URL or image data URI (SVG is not permitted)" }
    )
    .optional(),
});

export const bonoboChatPatchSchema = z.object({
  messageId: z.string().min(1).max(120),
  confirmed: z.boolean().optional(),
  rejected: z.boolean().optional(),
});

export const companionStateSyncSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  level: z.number().int().min(1).max(99),
  xp: z.number().int().min(0),
  xpToNextLevel: z.number().int().min(1).optional(),
  totalXp: z.number().int().min(0).optional(),
  mood: z.string().max(30).optional(),
  mode: z.enum(["gamified", "pro_minimalist"]).optional(),
  theme: z.string().max(30).optional(),
  equippedHeadwear: z.string().max(40).optional(),
  equippedProp: z.string().max(40).optional(),
  unlockedHeadwear: z.array(z.string().max(40)).max(20).optional(),
  unlockedProps: z.array(z.string().max(40)).max(20).optional(),
  unlockedThemes: z.array(z.string().max(40)).max(20).optional(),
  selectedForm: z.union([z.number().int().min(1).max(4), z.literal("auto")]).optional(),
  bananaInventory: z.number().int().min(0),
  totalBananasEarned: z.number().int().min(0).optional(),
  snacksFedToday: z.number().int().min(0).optional(),
  lastFedDate: z.string().max(20).optional(),
  waterStreakDays: z.number().int().min(0).optional(),
  hasHydratedToday: z.boolean().optional(),
  dailyXpToday: z.number().int().min(0).optional(),
  dailyXpGoal: z.number().int().min(1).optional(),
  streakFreezeCount: z.number().int().min(0).optional(),
  claimedBonusChestWeek: z.string().max(20).optional(),
  completedWorkoutDates: z.array(z.string().max(20)).max(366).optional(),
  protectedRecoveryDates: z.array(z.string().max(20)).max(366).optional(),
});

export const companionActionInputSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("feed_banana"),
  }),
  z.object({
    action: z.literal("buy_streak_freeze"),
  }),
  z.object({
    action: z.literal("unlock_cosmetic"),
    kind: z.enum(["headwear", "prop", "theme"]),
    itemId: z.string().trim().min(1).max(40),
  }),
]);

export const companionRewardInputSchema = z.object({
  rewardKey: z.string().trim().min(3).max(140),
  // Deprecated client hints kept optional for backward compatibility; server ignores them
  // and computes authoritative XP/bananas strictly from `rewardKey`.
  xpDelta: z.number().int().min(0).max(100).optional(),
  bananasDelta: z.number().int().min(0).max(5).optional(),
  reason: z.string().trim().min(2).max(80).optional(),
});

export const gdprPreferencesInputSchema = z
  .object({
    processingRestricted: z.boolean().optional(),
    aiOptOut: z.boolean().optional(),
  })
  .refine(
    (d) => d.processingRestricted !== undefined || d.aiOptOut !== undefined,
    { message: "Provide processingRestricted or aiOptOut" }
  );

export const sundayRpeSubmissionSchema = z.object({
  rpeScore: z.number().int().min(1, "RPE must be between 1 and 10").max(10, "RPE must be between 1 and 10"),
  sessionType: z.enum(["match", "training", "rest"]).default("match"),
  notes: z.string().trim().max(400).optional(),
  sundayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const sundayRpeCoachPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_fine_status"),
    athleteId: z.string().min(1).max(120),
    sundayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    fineStatus: z.enum(["pending", "paid", "excused"]),
  }),
  z.object({
    action: z.literal("set_player_active"),
    athleteId: z.string().min(1).max(120),
    isActive: z.boolean(),
  }),
  z.object({
    action: z.literal("run_audit"),
    sundayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
]);

export type WorkoutSetInput = z.input<typeof workoutSetInputSchema>;
export type WorkoutSetOutput = z.output<typeof workoutSetInputSchema>;
export type BatchWorkoutSetsInput = z.input<typeof batchWorkoutSetsInputSchema>;
export type CreateProgramInput = z.input<typeof createProgramInputSchema>;
export type CheckInInput = z.input<typeof checkInInputSchema>;
export type InjuryRecoveryInput = z.infer<typeof injuryRecoveryInputSchema>;
export type AthleteProfileUpdateInput = z.infer<typeof athleteProfileUpdateSchema>;
export type ChatMessageInput = z.infer<typeof chatMessageInputSchema>;
export type CoachNoteInput = z.infer<typeof coachNoteInputSchema>;
export type UserProfileUpdateInput = z.infer<typeof userProfileUpdateSchema>;
export type CompanionActionInput = z.infer<typeof companionActionInputSchema>;
export type CompanionStateSyncInput = z.infer<typeof companionStateSyncSchema>;
