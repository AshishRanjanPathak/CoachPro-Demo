"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth, ServerSessionUser } from "@/domains/auth/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { addCompanionXp, notifyServerCompanionReward } from "@/lib/companion";
import { soundController } from "@/lib/audio";
import { clearFormDraft, readFormDraft, writeFormDraft } from "@/lib/formDraft";
import { LanguageSwitch } from "@/components/shared/LanguageSwitch";
import { EuPrivacyNoticeLink } from "@/components/shared/EuPrivacyNoticeLink";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Dumbbell,
  Eye,
  EyeOff,
  Flame,
  HeartPulse,
  KeyRound,
  Lock,
  Minus,
  Plus,
  Ruler,
  Scale,
  Sparkles,
  Zap,
} from "lucide-react";

interface InviteOnboardingFlowProps {
  initialToken?: string;
  initialEmail?: string;
  initialStep?: 1 | 2 | 3;
  onBackToLogin?: () => void;
  onCompleteRedirect?: () => void;
}

interface ParsedOnboardingResponse {
  success?: boolean;
  data?: {
    athlete?: {
      athleteId: string;
      athleteName: string;
      email: string;
      squad: string;
    };
    user?: ServerSessionUser;
  };
  error?: {
    code?: string;
    message?: string;
  };
}

async function parseOnboardingJson(res: Response): Promise<ParsedOnboardingResponse | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as ParsedOnboardingResponse;
  } catch {
    return null;
  }
}

const ONBOARDING_DRAFT_KEY = "coachpro_draft_onboarding_v1";

interface OnboardingDraft {
  email?: string;
  profileStage?: 1 | 2 | 3;
  displayName?: string;
  age?: number;
  heightCm?: number;
  weightKg?: number;
  selectedGoalId?: string;
  customGoal?: string;
}

export function InviteOnboardingFlow({
  initialToken = "",
  initialEmail = "",
  initialStep = 1,
  onBackToLogin,
  onCompleteRedirect,
}: InviteOnboardingFlowProps) {
  const router = useRouter();
  const {
    currentUser,
    applyServerSession,
    completeOnboardingSession,
  } = useAuth();
  const { locale, setLocale, tx } = useLanguage();

  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [profileStage, setProfileStage] = useState<1 | 2 | 3>(1);

  const [token] = useState(initialToken);
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");

  const [verifiedPreview, setVerifiedPreview] = useState<{
    athleteId: string;
    athleteName: string;
    email: string;
    squad: string;
  } | null>(null);

  // Step 2: Set Password + Language + GDPR Consent (unchecked by default)
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [gdprConsent, setGdprConsent] = useState(false);

  // Step 3: Gamified Duolingo Onboarding Profile State
  const [displayName, setDisplayName] = useState(currentUser?.name || "");
  const [age, setAge] = useState<number>(22);
  const [heightCm, setHeightCm] = useState<number>(178);
  const [weightKg, setWeightKg] = useState<number>(74);
  const [selectedGoalId, setSelectedGoalId] = useState<string>("strength");
  const [customGoal, setCustomGoal] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const draftHydratedRef = useRef(false);

  useEffect(() => {
    const draft = readFormDraft<OnboardingDraft>(ONBOARDING_DRAFT_KEY);
    if (draft) {
      if (!initialEmail && draft.email) setEmail(draft.email);
      if (draft.profileStage) setProfileStage(draft.profileStage);
      if (draft.displayName) setDisplayName(draft.displayName);
      if (typeof draft.age === "number") setAge(draft.age);
      if (typeof draft.heightCm === "number") setHeightCm(draft.heightCm);
      if (typeof draft.weightKg === "number") setWeightKg(draft.weightKg);
      if (draft.selectedGoalId) setSelectedGoalId(draft.selectedGoalId);
      if (typeof draft.customGoal === "string") setCustomGoal(draft.customGoal);
    }
    draftHydratedRef.current = true;
  }, [initialEmail]);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    writeFormDraft<OnboardingDraft>(ONBOARDING_DRAFT_KEY, {
      email,
      profileStage,
      displayName,
      age,
      heightCm,
      weightKg,
      selectedGoalId,
      customGoal,
    });
  }, [email, profileStage, displayName, age, heightCm, weightKg, selectedGoalId, customGoal]);

  const goalOptions = [
    {
      id: "strength",
      icon: Dumbbell,
      title: tx("Explosive Strength", "Fuerza Explosiva"),
      subtitle: tx("Build maximal force & power", "Ganar fuerza máxima y potencia"),
      value: tx("Explosive Strength & Power", "Fuerza Explosiva y Potencia"),
      tint: "text-[#30D158]",
    },
    {
      id: "speed",
      icon: Zap,
      title: tx("Speed & Agility", "Velocidad y Agilidad"),
      subtitle: tx("Sharper sprints & changes of pace", "Esprints y cambios de ritmo"),
      value: tx("Speed & Match Agility", "Velocidad y Agilidad en Campo"),
      tint: "text-[#FF9F0A]",
    },
    {
      id: "conditioning",
      icon: Flame,
      title: tx("Match Stamina", "Resistencia 90'"),
      subtitle: tx("Sustain high output all 90 mins", "Mantener ritmo alto los 90 minutos"),
      value: tx("90-Minute Match Conditioning", "Resistencia y Ritmo 90'"),
      tint: "text-[#0A84FF]",
    },
    {
      id: "durability",
      icon: HeartPulse,
      title: tx("Injury Prevention", "Prevención y Salud"),
      subtitle: tx("Bulletproof joints & recovery", "Proteger articulaciones y recuperar"),
      value: tx("Durability & Injury Prevention", "Durabilidad y Prevención de Lesiones"),
      tint: "text-[#BF5AF2]",
    },
  ];

  const activeGoalLabel =
    customGoal.trim() ||
    goalOptions.find((g) => g.id === selectedGoalId)?.value ||
    goalOptions[0].value;

  const progressPct =
    step === 1
      ? 20
      : step === 2
      ? 45
      : profileStage === 1
      ? 65
      : profileStage === 2
      ? 85
      : 100;

  const barnabyVisual =
    step === 3 && profileStage === 3
      ? "/companion/bonobo-celebration.png"
      : step === 3 && profileStage === 2
      ? "/companion/bonobo-pumped.png"
      : "/companion/bonobo-welcoming.png";

  const barnabyLine =
    step === 1
      ? tx(
          "Hey! Let's verify your private invitation link first.",
          "¡Hola! Validemos primero tu invitación privada."
        )
      : step === 2
      ? tx(
          "Lock in a strong password and confirm your privacy settings.",
          "Crea tu contraseña segura y confirma tus ajustes de privacidad."
        )
      : profileStage === 1
      ? tx(
          "Step 1 of 3 — Confirm your name & age to earn +25 Bonus XP!",
          "Paso 1 de 3 — Confirma tu nombre y edad para ganar +25 XP!"
        )
      : profileStage === 2
      ? tx(
          "Awesome! Dial in your height and weight so weight prescriptions scale automatically.",
          "¡Genial! Ajusta altura y peso para calibrar tus cargas de entreno."
        )
      : tx(
          "Final tap! Pick your main focus and let's unlock your Training Path!",
          "¡Último paso! Elige tu objetivo principal y abre tu Ruta!"
        );

  const handleVerifyInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanedOtp = otp.replace(/\s|-/g, "");
    if (!/^\d{6}$/.test(cleanedOtp)) {
      setErrorMsg(
        tx(
          "Enter the full 6-digit invitation code.",
          "Introduce el código de invitación completo de 6 dígitos."
        )
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/invites/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email,
          otp: cleanedOtp,
          ...(token ? { token } : {}),
        }),
      });
      const json = await parseOnboardingJson(res);
      if (!res.ok || !json?.success || !json.data?.athlete) {
        setErrorMsg(
          json?.error?.message ||
            tx(
              `Could not verify invitation (HTTP ${res.status}).`,
              `No se pudo verificar la invitación (HTTP ${res.status}).`
            )
        );
        return;
      }
      const athlete = json.data.athlete;
      setVerifiedPreview(athlete);
      setDisplayName(athlete.athleteName || "");
      soundController.playPop();
      setStep(2);
    } catch {
      setErrorMsg(tx("Connection error verifying code.", "Error de conexión al verificar el código."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password !== confirmPassword) {
      setErrorMsg(tx("Passwords do not match.", "Las contraseñas no coinciden."));
      return;
    }
    if (!gdprConsent) {
      setErrorMsg(
        tx(
          "Please confirm the privacy and data processing consent before activating.",
          "Confirma el consentimiento de privacidad y tratamiento de datos para activar tu cuenta."
        )
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/invites/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          password,
          confirmPassword,
          locale,
          gdprConsent,
        }),
      });
      const json = await parseOnboardingJson(res);
      if (!res.ok || !json?.success || !json.data?.user) {
        setErrorMsg(
          json?.error?.message ||
            tx(
              `Could not activate account (HTTP ${res.status}).`,
              `No se pudo activar tu cuenta (HTTP ${res.status}).`
            )
        );
        return;
      }
      const user: ServerSessionUser = json.data.user;
      await applyServerSession(user, true);
      setDisplayName(user.name);
      setProfileStage(1);
      soundController.playChime();
      setStep(3);
    } catch {
      setErrorMsg(tx("Connection error activating account.", "Error de conexión al activar la cuenta."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinishOnboarding = async (skip: boolean) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        skip,
        locale,
      };
      const cleanAge = Math.max(12, Math.min(95, Math.round(Number(age) || 22)));
      const cleanHeight = Math.max(120, Math.min(240, Math.round(Number(heightCm) || 178)));
      const cleanWeight = Number(Math.max(35, Math.min(250, Number(weightKg) || 74)).toFixed(1));

      if (!skip) {
        if (displayName.trim().length >= 2) payload.name = displayName.trim();
        payload.age = cleanAge;
        payload.heightCm = cleanHeight;
        payload.weightKg = cleanWeight;
        if (activeGoalLabel) payload.trainingGoal = activeGoalLabel;
      }

      const res = await fetch("/api/invites/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      const json = await parseOnboardingJson(res);
      if (!res.ok || !json?.success) {
        setErrorMsg(
          json?.error?.message ||
            (res.status === 401
              ? tx("Your session expired — please sign in again.", "Tu sesión caducó — vuelve a iniciar sesión.")
              : tx(
                  `Could not save onboarding profile (HTTP ${res.status}).`,
                  `No se pudo guardar tu perfil (HTTP ${res.status}).`
                ))
        );
        return;
      }

      if (!skip) {
        addCompanionXp(25, "Athlete Onboarding Bonus");
        notifyServerCompanionReward("onboarding_bonus");
        soundController.playChime();
      }

      completeOnboardingSession(
        skip
          ? undefined
          : {
              ...(displayName.trim().length >= 2 ? { name: displayName.trim() } : {}),
              age: cleanAge,
              heightCm: cleanHeight,
              weightKg: cleanWeight,
              trainingGoal: activeGoalLabel,
            }
      );
      clearFormDraft(ONBOARDING_DRAFT_KEY);

      if (onCompleteRedirect) {
        onCompleteRedirect();
      } else {
        router.push("/");
      }
    } catch {
      setErrorMsg(tx("Network error saving profile.", "Error de red al guardar."));
    } finally {
      setSubmitting(false);
    }
  };

  const adjustNumber = (
    setter: React.Dispatch<React.SetStateAction<number>>,
    delta: number,
    min: number,
    max: number
  ) => {
    soundController.playPop();
    setter((prev) => Math.min(max, Math.max(min, Number((prev + delta).toFixed(1)))));
  };

  return (
    <div className="min-h-dvh w-full bg-background text-foreground flex flex-col justify-center p-4 sm:p-6 safe-area-pt safe-area-pb antialiased">
      <div className="w-full max-w-md mx-auto space-y-4">
        {/* Top Bar with Brand + EN/ES Switch */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl overflow-hidden bg-black border border-white/10 flex items-center justify-center shrink-0">
              <Image src="/icon.png" alt="BONOBO Logo" width={40} height={40} sizes="40px" priority className="w-full h-full object-cover" />
            </div>
            <div>
              <span className="text-lg font-black tracking-wider uppercase font-mono block leading-none">
                BONOBO
              </span>
              <span className="text-[11px] text-muted-foreground">
                {tx("Performance Platform", "Plataforma de Rendimiento")}
              </span>
            </div>
          </div>

          <LanguageSwitch />
        </header>

        {/* Step Card */}
        <div className="bg-card rounded-[24px] p-5 sm:p-6 border border-border shadow-xs space-y-5">
          {/* Duolingo Progress Header + XP Pill */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-mono font-bold">
              <span className="text-[#00b954]">
                {step < 3
                  ? tx(`Step ${step} of 3`, `Paso ${step} de 3`)
                  : tx(`Setup ${profileStage}/3`, `Perfil ${profileStage}/3`)}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-400 text-[11px]">
                <Sparkles className="w-3 h-3" aria-hidden="true" />
                <span>+25 XP</span>
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-secondary overflow-hidden p-0.5 border border-border/50">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#00b954] to-[#4ae176] transition-all duration-300 ease-out"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Live Barnaby Speech Banner */}
            <div className="flex items-center gap-3 pt-1">
              <div className="w-12 h-12 rounded-2xl bg-secondary/70 border border-border overflow-hidden shrink-0">
                <Image
                  src={barnabyVisual}
                  alt="Barnaby companion"
                  width={48}
                  height={48}
                  sizes="48px"
                  priority
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="relative flex-1 rounded-2xl bg-secondary/60 border border-border/80 px-3.5 py-2.5 text-xs leading-snug text-foreground">
                {barnabyLine}
              </div>
            </div>
          </div>

          {step === 1 && (
            <>
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground">
                  {tx("Welcome to BONOBO", "Bienvenido a BONOBO")}
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  {tx("Enter your email and 6-digit private code to begin.", "Introduce tu correo y tu código privado de 6 dígitos.")}
                </p>
              </div>

              <form method="post" onSubmit={handleVerifyInvite} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="verify-email" className="text-xs font-semibold text-foreground block">
                    {tx("Email address", "Correo electrónico")}
                  </label>
                  <Input
                    id="verify-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="carlos@example.com"
                    className="min-h-[48px] rounded-xl text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="verify-otp" className="text-xs font-semibold text-foreground block">
                    {tx("6-digit invitation code", "Código de invitación (6 dígitos)")}
                  </label>
                  <Input
                    id="verify-otp"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9 ]*"
                    autoComplete="one-time-code"
                    spellCheck={false}
                    maxLength={7}
                    required
                    value={otp}
                    onChange={(e) => {
                      setOtp(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="482 913"
                    className="min-h-[48px] rounded-xl text-lg font-mono tracking-[0.2em] text-center"
                  />
                </div>

                {errorMsg && (
                  <div role="alert" className="p-3 rounded-xl bg-destructive/15 border border-destructive/20 text-destructive text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 transition-all cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 mr-2" />
                  {submitting
                    ? tx("Verifying…", "Verificando…")
                    : tx("Verify invitation", "Verificar invitación")}
                </Button>
              </form>

              <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  {tx("Invitation-only access.", "Acceso exclusivo por invitación.")}
                </span>
                {onBackToLogin ? (
                  <button
                    type="button"
                    onClick={onBackToLogin}
                    className="text-brand font-semibold hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowLeft className="w-3 h-3" />
                    {tx("Back", "Volver")}
                  </button>
                ) : (
                  <Link href="/" className="text-brand font-semibold hover:underline">
                    {tx("Sign in", "Entrar")}
                  </Link>
                )}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-success/15 text-success text-[11px] font-bold mb-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {verifiedPreview?.athleteName} • {verifiedPreview?.squad || "Verin FC"}
                  </span>
                </div>
                <h1 className="text-xl font-extrabold tracking-tight text-foreground">
                  {tx("Secure Your Account", "Protege tu Cuenta")}
                </h1>
                <p className="text-xs text-muted-foreground">
                  {tx(
                    "Set your private password and choose your preferred language.",
                    "Crea tu contraseña privada y elige tu idioma preferido."
                  )}
                </p>
              </div>

              {/* Language Picker Pills */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    soundController.playPop();
                    setLocale("es");
                  }}
                  className={`min-h-[48px] rounded-xl border-2 border-b-4 text-xs font-bold cursor-pointer active:translate-y-0.5 transition-all ${
                    locale === "es"
                      ? "bg-[#00b954]/15 border-[#00b954] text-[#4ae176]"
                      : "bg-secondary/50 border-border text-muted-foreground"
                  }`}
                >
                  🇪🇸 Español
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundController.playPop();
                    setLocale("en");
                  }}
                  className={`min-h-[48px] rounded-xl border-2 border-b-4 text-xs font-bold cursor-pointer active:translate-y-0.5 transition-all ${
                    locale === "en"
                      ? "bg-[#00b954]/15 border-[#00b954] text-[#4ae176]"
                      : "bg-secondary/50 border-border text-muted-foreground"
                  }`}
                >
                  🇬🇧 English
                </button>
              </div>

              <form method="post" onSubmit={handleActivatePassword} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="new-pw" className="text-xs font-semibold text-foreground block">
                    {tx("Create Password (8+ chars, letters & numbers)", "Crear Contraseña (8+ caracteres, letras y números)")}
                  </label>
                  <div className="relative">
                    <Input
                      id="new-pw"
                      type={showPw ? "text" : "password"}
                      autoComplete="new-password"
                      spellCheck={false}
                      autoCapitalize="none"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setErrorMsg(null);
                      }}
                      className="min-h-[48px] pr-11 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((v) => !v)}
                      aria-label={tx("Toggle password visibility", "Mostrar contraseña")}
                      className="absolute right-0 top-0 bottom-0 w-11 flex items-center justify-center text-muted-foreground cursor-pointer"
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="confirm-pw" className="text-xs font-semibold text-foreground block">
                    {tx("Confirm Password", "Confirmar Contraseña")}
                  </label>
                  <Input
                    id="confirm-pw"
                    type={showPw ? "text" : "password"}
                    autoComplete="new-password"
                    spellCheck={false}
                    autoCapitalize="none"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setErrorMsg(null);
                    }}
                    className="min-h-[48px] rounded-xl"
                  />
                </div>

                {/* Apple-Style Privacy & EU Data Processing Consent (Unchecked by default) */}
                <div className="rounded-2xl border border-white/10 bg-secondary/45 p-3.5 space-y-2.5">
                  <label
                    htmlFor="gdpr-consent-checkbox"
                    className="flex items-start gap-3 cursor-pointer select-none"
                  >
                    <input
                      id="gdpr-consent-checkbox"
                      type="checkbox"
                      checked={gdprConsent}
                      onChange={(e) => {
                        setGdprConsent(e.target.checked);
                        setErrorMsg(null);
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-border accent-[#0A84FF] cursor-pointer shrink-0"
                    />
                    <span className="text-[11.5px] leading-relaxed text-foreground">
                      {tx(
                        "I agree to the BONOBO Terms of Service and explicitly consent to the processing of my recovery, sleep, soreness, and training telemetry on EU infrastructure (Frankfurt) strictly for coaching analytics. I may export or delete my account at any time.",
                        "Acepto las Condiciones de Uso de BONOBO y consiento expresamente el tratamiento de mis datos de recuperación, sueño, molestias y cargas en servidores de la UE (Frankfurt) para mi seguimiento deportivo. Puedo exportar o eliminar mi cuenta en cualquier momento."
                      )}
                    </span>
                  </label>
                  <div className="pl-7">
                    <EuPrivacyNoticeLink />
                  </div>
                </div>

                {errorMsg && (
                  <div role="alert" className="p-3 rounded-xl bg-destructive/15 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <Button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 transition-all cursor-pointer"
                >
                  <Lock className="w-4 h-4 mr-2" />
                  {submitting
                    ? tx("Activating account…", "Activando cuenta…")
                    : tx("Activate & Continue", "Activar y Continuar")}
                </Button>
              </form>
            </>
          )}

          {step === 3 && (
            <div className="space-y-4">
              {/* SUB-STEP 3.1: GAMIFIED NAME & AGE */}
              {profileStage === 1 && (
                <div className="space-y-4">
                  <div>
                    <h1 className="text-xl font-extrabold tracking-tight text-foreground">
                      {tx("Tell Barnaby About You", "Cuéntale a Barnaby sobre Ti")}
                    </h1>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {tx(
                        "Pick your age bracket or tap +/- — zero typing hassle.",
                        "Elige tu edad con un toque — sin escribir de más."
                      )}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="onb-name" className="text-xs font-semibold block">
                      {tx("Athlete Name", "Nombre de Atleta")}
                    </label>
                    <Input
                      id="onb-name"
                      type="text"
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="min-h-[46px] rounded-xl font-semibold"
                    />
                  </div>

                  {/* Quick Age Bracket Chips */}
                  <div className="space-y-2">
                    <span className="text-xs font-semibold block">
                      {tx("Age", "Edad")}
                    </span>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { label: "18", val: 18 },
                        { label: "22", val: 22 },
                        { label: "26", val: 26 },
                        { label: "31", val: 31 },
                      ].map((preset) => {
                        const active = age === preset.val;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => {
                              soundController.playPop();
                              setAge(preset.val);
                            }}
                            className={`min-h-[44px] rounded-xl border-2 border-b-4 text-xs font-bold tabular-nums active:translate-y-0.5 transition-all cursor-pointer ${
                              active
                                ? "bg-[#00b954]/15 border-[#00b954] text-[#4ae176]"
                                : "bg-secondary/50 border-border text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {preset.label} {tx("yrs", "años")}
                          </button>
                        );
                      })}
                    </div>

                    {/* Fine-Tune Big Tactile Stepper */}
                    <div className="flex items-center justify-between p-3 rounded-2xl bg-secondary/50 border border-border">
                      <button
                        type="button"
                        aria-label={tx("Decrease age", "Restar edad")}
                        onClick={() => adjustNumber(setAge, -1, 12, 95)}
                        className="w-11 h-11 rounded-xl bg-card border-2 border-border border-b-4 flex items-center justify-center active:translate-y-0.5 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <div className="text-center">
                        <span className="text-2xl font-extrabold font-mono tabular-nums text-foreground">
                          {age}
                        </span>
                        <span className="text-xs text-muted-foreground ml-1.5">
                          {tx("years", "años")}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={tx("Increase age", "Sumar edad")}
                        onClick={() => adjustNumber(setAge, 1, 12, 95)}
                        className="w-11 h-11 rounded-xl bg-card border-2 border-border border-b-4 flex items-center justify-center active:translate-y-0.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <Button
                    type="button"
                    onClick={() => {
                      soundController.playPop();
                      setProfileStage(2);
                    }}
                    className="w-full min-h-[48px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 transition-all cursor-pointer"
                  >
                    <span>{tx("Next: Body Stats", "Siguiente: Estatura y Peso")}</span>
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </div>
              )}

              {/* SUB-STEP 3.2: TACTILE HEIGHT & WEIGHT CARDS */}
              {profileStage === 2 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h1 className="text-xl font-extrabold tracking-tight text-foreground">
                        {tx("Calibrate Your Baseline", "Calibra tu Base Física")}
                      </h1>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {tx("Tap +/- to adjust height & weight.", "Toca +/- para ajustar altura y peso.")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProfileStage(1)}
                      className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Height Card */}
                  <div className="p-3.5 rounded-2xl bg-secondary/50 border border-border space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                        <Ruler className="w-4 h-4 text-[#0A84FF]" />
                        {tx("Height", "Altura")}
                      </span>
                      <span className="text-lg font-extrabold font-mono tabular-nums text-foreground">
                        {heightCm} <span className="text-xs text-muted-foreground font-normal">cm</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => adjustNumber(setHeightCm, -5, 120, 240)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        -5
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustNumber(setHeightCm, -1, 120, 240)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        -1
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustNumber(setHeightCm, 1, 120, 240)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustNumber(setHeightCm, 5, 120, 240)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        +5
                      </button>
                    </div>
                  </div>

                  {/* Weight Card */}
                  <div className="p-3.5 rounded-2xl bg-secondary/50 border border-border space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold flex items-center gap-1.5 text-foreground">
                        <Scale className="w-4 h-4 text-[#30D158]" />
                        {tx("Body Weight", "Peso Corporal")}
                      </span>
                      <span className="text-lg font-extrabold font-mono tabular-nums text-foreground">
                        {weightKg} <span className="text-xs text-muted-foreground font-normal">kg</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => adjustNumber(setWeightKg, -5, 35, 250)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        -5
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustNumber(setWeightKg, -0.5, 35, 250)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        -0.5
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustNumber(setWeightKg, 0.5, 35, 250)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        +0.5
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustNumber(setWeightKg, 5, 35, 250)}
                        className="min-h-[40px] rounded-xl bg-card border border-border border-b-2 text-xs font-bold active:translate-y-0.5 cursor-pointer"
                      >
                        +5
                      </button>
                    </div>
                  </div>

                  <Button
                    type="button"
                    onClick={() => {
                      soundController.playPop();
                      setProfileStage(3);
                    }}
                    className="w-full min-h-[48px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 transition-all cursor-pointer"
                  >
                    <span>{tx("Next: Training Goal", "Siguiente: Objetivo")}</span>
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </div>
              )}

              {/* SUB-STEP 3.3: DUOLINGO GOAL TILES + +25 XP LAUNCH */}
              {profileStage === 3 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h1 className="text-xl font-extrabold tracking-tight text-foreground">
                        {tx("Choose Your Main Goal", "Elige tu Objetivo Principal")}
                      </h1>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {tx("Finish setup to claim +25 Onboarding XP.", "Completa este paso y gana +25 XP.")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProfileStage(2)}
                      className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    {goalOptions.map((opt) => {
                      const IconComp = opt.icon;
                      const selected = !customGoal.trim() && selectedGoalId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            soundController.playPop();
                            setSelectedGoalId(opt.id);
                            setCustomGoal("");
                          }}
                          className={`p-3 rounded-2xl border-2 border-b-4 text-left flex items-center justify-between gap-3 active:translate-y-0.5 transition-all cursor-pointer ${
                            selected
                              ? "bg-[#00b954]/12 border-[#00b954]"
                              : "bg-secondary/45 border-border hover:border-border/80"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center shrink-0">
                              <IconComp className={`w-5 h-5 ${opt.tint}`} />
                            </div>
                            <div>
                              <p className="text-xs font-bold text-foreground">{opt.title}</p>
                              <p className="text-[11px] text-muted-foreground">{opt.subtitle}</p>
                            </div>
                          </div>
                          {selected && (
                            <div className="w-6 h-6 rounded-full bg-[#00b954] text-[#002109] flex items-center justify-center shrink-0">
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <Input
                    type="text"
                    autoComplete="off"
                    value={customGoal}
                    onChange={(e) => setCustomGoal(e.target.value)}
                    placeholder={tx("Or type custom goal (optional)…", "O escribe un objetivo personalizado…")}
                    className="min-h-[44px] h-11 text-base md:text-sm rounded-xl"
                  />

                  {errorMsg && (
                    <div role="alert" className="p-3 rounded-xl bg-destructive/15 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleFinishOnboarding(false)}
                    className="w-full min-h-[50px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 transition-all cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 mr-2" />
                    {submitting
                      ? tx("Launching Path…", "Abriendo Ruta…")
                      : tx("Claim +25 XP & Enter Path", "Reclamar +25 XP y Empezar")}
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </div>
              )}

              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => handleFinishOnboarding(true)}
                className="w-full min-h-[44px] text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
              >
                {tx("Skip setup & enter Path directly", "Omitir y entrar directo a mi Ruta")}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
