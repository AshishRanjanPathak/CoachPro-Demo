import { z } from "zod";

const normalizeEmail = (val: string) => val.trim().toLowerCase();

export const loginInputSchema = z
  .object({
    email: z.string().trim().email("Valid email address is required").max(120).transform(normalizeEmail),
    password: z.string().min(6, "Password must be at least 6 characters").max(128),
  })
  .strict();

export const changePasswordInputSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    newPassword: z.string().min(8, "New password must be at least 8 characters").max(128),
    confirmPassword: z.string().min(8, "Confirm password is required").max(128),
    signOutOtherSessions: z.boolean().optional().default(true),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const createInviteInputSchema = z
  .object({
    athleteId: z.string().trim().min(1).max(64).optional(),
    athleteName: z.string().trim().min(2, "Athlete name is required").max(100),
    email: z.string().trim().email("Valid email address is required").max(120).transform(normalizeEmail),
    squad: z.string().trim().max(60).optional().default("Verin FC"),
    channel: z.enum(["whatsapp", "email"]).optional().default("whatsapp"),
  })
  .strict();

export const verifyInviteInputSchema = z
  .object({
    email: z.string().trim().email("Valid email address is required").max(120).transform(normalizeEmail),
    otp: z
      .string()
      .trim()
      .transform((s) => s.replace(/\s|-/g, ""))
      .pipe(z.string().regex(/^\d{6}$/, "6-digit invitation code is required")),
    token: z.string().trim().max(2048).optional(),
  })
  .strict();

export const activateInviteInputSchema = z
  .object({
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128)
      .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), {
        message: "Password must include at least one letter and one number",
      }),
    confirmPassword: z.string().min(8).max(128),
    locale: z.enum(["en", "es"]).default("es"),
    gdprConsent: z.boolean().refine((val) => val === true, {
      message: "Explicit EU GDPR consent is required before activating your account",
    }),
  })
  .strict()
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const deleteAccountInputSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required").max(128),
    confirmText: z
      .string()
      .trim()
      .refine((v) => v.toUpperCase() === "DELETE" || v.toUpperCase() === "ELIMINAR", {
        message: "Type DELETE or ELIMINAR to permanently delete your account",
      }),
  })
  .strict();

export const revokeInviteInputSchema = z
  .object({
    inviteId: z.string().trim().min(1).max(120).optional(),
    userId: z.string().trim().min(1).max(120).optional(),
    action: z.enum(["revoke_invite", "revoke_access", "restore_access"]).default("revoke_invite"),
  })
  .strict()
  .refine((d) => Boolean(d.inviteId || d.userId), {
    message: "inviteId or userId is required",
  });

export const regenerateInviteInputSchema = z
  .object({
    inviteId: z.string().trim().min(1).max(120),
  })
  .strict();

export const onboardingProfileInputSchema = z
  .object({
    skip: z.boolean().optional().default(false),
    name: z.string().trim().min(2).max(100).optional(),
    age: z.number().int().min(12).max(95).optional(),
    heightCm: z.number().int().min(120).max(240).optional(),
    weightKg: z.number().min(35).max(250).optional(),
    trainingGoal: z.string().trim().max(300).optional(),
    locale: z.enum(["en", "es"]).optional(),
  })
  .strict();
