"use client";

import React, { useState } from "react";
import { useAuth, ServerSessionUser } from "@/domains/auth/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { LanguageSwitch } from "@/components/shared/LanguageSwitch";
import { EuPrivacyNoticeLink } from "@/components/shared/EuPrivacyNoticeLink";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Sparkles,
  User as UserIcon,
} from "lucide-react";

interface InviteOnboardingFlowProps {
  initialToken?: string;
  initialEmail?: string;
  initialStep?: 1 | 2 | 3;
  onBackToLogin?: () => void;
  onCompleteRedirect?: () => void;
}

export function InviteOnboardingFlow({
  initialToken = "",
  initialEmail = "",
  initialStep = 1,
  onBackToLogin,
  onCompleteRedirect,
}: InviteOnboardingFlowProps) {
  const {
    currentUser,
    applyServerSession,
    completeOnboardingSession,
  } = useAuth();
  const { locale, setLocale, tx } = useLanguage();

  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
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

  // Step 3: Profile Confirmation (Skippable)
  const [displayName, setDisplayName] = useState(currentUser?.name || "");
  const [age, setAge] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [trainingGoal, setTrainingGoal] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleVerifyInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/invites/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email,
          otp: otp.replace(/\s|-/g, ""),
          ...(token ? { token } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error?.message || tx("Could not verify invitation.", "No se pudo verificar la invitación."));
        return;
      }
      const athlete = json.data.athlete;
      setVerifiedPreview(athlete);
      setDisplayName(athlete.athleteName || "");
      setStep(2);
    } catch {
      setErrorMsg(tx("Network error verifying code.", "Error de red al verificar el código."));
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
          "Please accept the EU GDPR consent to activate your account.",
          "Acepta el consentimiento RGPD de la UE para activar tu cuenta."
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
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error?.message || tx("Could not activate account.", "No se pudo activar tu cuenta."));
        return;
      }
      const user: ServerSessionUser = json.data.user;
      await applyServerSession(user, true);
      setDisplayName(user.name);
      setStep(3);
    } catch {
      setErrorMsg(tx("Network error activating account.", "Error de red al activar la cuenta."));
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
      if (!skip) {
        if (displayName.trim().length >= 2) payload.name = displayName.trim();
        if (age) payload.age = Number(age);
        if (heightCm) payload.heightCm = Number(heightCm);
        if (weightKg) payload.weightKg = Number(weightKg);
        if (trainingGoal.trim()) payload.trainingGoal = trainingGoal.trim();
      }

      const res = await fetch("/api/invites/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error?.message || tx("Could not save onboarding profile.", "No se pudo guardar tu perfil."));
        return;
      }

      completeOnboardingSession(
        skip
          ? undefined
          : {
              ...(displayName.trim().length >= 2 ? { name: displayName.trim() } : {}),
              ...(age ? { age: Number(age) } : {}),
              ...(heightCm ? { heightCm: Number(heightCm) } : {}),
              ...(weightKg ? { weightKg: Number(weightKg) } : {}),
              ...(trainingGoal.trim() ? { trainingGoal: trainingGoal.trim() } : {}),
            }
      );

      if (onCompleteRedirect) {
        onCompleteRedirect();
      } else if (typeof window !== "undefined") {
        window.location.href = "/";
      }
    } catch {
      setErrorMsg(tx("Network error saving profile.", "Error de red al guardar."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-background text-foreground flex flex-col justify-center p-4 sm:p-6 antialiased">
      <div className="w-full max-w-md mx-auto space-y-5">
        {/* Top Bar with Brand + EN/ES Switch */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl overflow-hidden bg-black border border-white/10 flex items-center justify-center shrink-0">
              <img src="/icon.png" alt="BONOBO Logo" className="w-full h-full object-cover" />
            </div>
            <div>
              <span className="text-lg font-black tracking-wider uppercase font-mono block leading-none">
                BONOBO
              </span>
              <span className="text-[11px] text-muted-foreground">
                Coach Emilio Pazos
              </span>
            </div>
          </div>

          <LanguageSwitch />
        </header>

        {/* Step Card */}
        <div className="bg-card rounded-2xl p-5 sm:p-6 border border-border shadow-xs space-y-5">
          {/* Progress Header */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-mono text-brand font-bold">
              <span>{tx(`Step ${step} of 3`, `Paso ${step} de 3`)}</span>
              <span className="text-muted-foreground">
                {step === 1
                  ? tx("Verify Invitation", "Verificar Invitación")
                  : step === 2
                  ? tx("Security & Language", "Contraseña e Idioma")
                  : tx("Athlete Profile", "Perfil de Atleta")}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
              <div
                className="h-full bg-[#00b954] transition-all duration-300"
                style={{ width: `${(step / 3) * 100}%` }}
              />
            </div>
          </div>

          {step === 1 && (
            <>
              <div className="space-y-1">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-foreground">
                  {tx("Welcome to CoachPRO", "Bienvenido a CoachPRO")}
                </h1>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  {tx("Your training journey starts here.", "Tu camino de entrenamiento empieza aquí.")}
                </p>
              </div>

              <form onSubmit={handleVerifyInvite} className="space-y-4">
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
                  className="w-full min-h-[48px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 mr-2" />
                  {submitting
                    ? tx("Verifying…", "Verificando…")
                    : tx("Verify invitation", "Verificar invitación")}
                </Button>
              </form>

              <div className="pt-2 border-t border-border flex items-center justify-between text-[11px] text-muted-foreground">
                <span>
                  {tx("Invited athletes only. No public registration.", "Solo atletas invitados. Sin registro público.")}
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
                  <a href="/" className="text-brand font-semibold hover:underline">
                    {tx("Sign in", "Entrar")}
                  </a>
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
                    "Set your personal password and choose English or Español.",
                    "Crea tu contraseña personal y elige tu idioma preferido."
                  )}
                </p>
              </div>

              {/* Language Picker Pills */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setLocale("es")}
                  className={`min-h-[48px] rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                    locale === "es"
                      ? "bg-brand/15 border-brand text-brand"
                      : "bg-secondary/50 border-border text-muted-foreground"
                  }`}
                >
                  🇪🇸 Español
                </button>
                <button
                  type="button"
                  onClick={() => setLocale("en")}
                  className={`min-h-[48px] rounded-xl border text-xs font-bold cursor-pointer transition-all ${
                    locale === "en"
                      ? "bg-brand/15 border-brand text-brand"
                      : "bg-secondary/50 border-border text-muted-foreground"
                  }`}
                >
                  🇬🇧 English
                </button>
              </div>

              <form onSubmit={handleActivatePassword} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="new-pw" className="text-xs font-semibold text-foreground block">
                    {tx("Create Password (8+ chars, letters & numbers)", "Crear Contraseña (8+ caracteres, letras y números)")}
                  </label>
                  <div className="relative">
                    <Input
                      id="new-pw"
                      type={showPw ? "text" : "password"}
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

                {/* EU GDPR Art. 7 / Art. 9 Explicit Opt-In Consent (Unchecked by default) */}
                <div className="rounded-xl border border-border bg-secondary/40 p-3 space-y-2">
                  <label
                    htmlFor="gdpr-consent-checkbox"
                    className="flex items-start gap-2.5 cursor-pointer select-none"
                  >
                    <input
                      id="gdpr-consent-checkbox"
                      type="checkbox"
                      checked={gdprConsent}
                      onChange={(e) => {
                        setGdprConsent(e.target.checked);
                        setErrorMsg(null);
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-border accent-emerald-500 cursor-pointer shrink-0"
                    />
                    <span className="text-xs leading-relaxed text-foreground">
                      {tx(
                        "I explicitly consent to Coach Emilio Pazos processing my readiness, sleep, soreness, and training logs in the EU (Frankfurt) solely for athletic coaching. I can export or delete my account anytime.",
                        "Consiento expresamente que el entrenador Emilio Pazos trate mis datos de recuperación, sueño, molestias y entrenamientos en la UE (Frankfurt) solo para mi preparación deportiva. Puedo exportar o borrar mi cuenta cuando quiera."
                      )}
                    </span>
                  </label>
                  <div className="pl-6">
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
                  className="w-full min-h-[48px] rounded-xl bg-primary text-primary-foreground font-bold text-sm cursor-pointer"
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
            <>
              <div className="space-y-1">
                <h1 className="text-xl font-extrabold tracking-tight text-foreground">
                  {tx("Confirm Profile & Start", "Confirma tu Perfil y Empieza")}
                </h1>
                <p className="text-xs text-muted-foreground">
                  {tx(
                    "Optional — Emilio Pazos can update missing stats anytime.",
                    "Opcional — Emilio Pazos puede completar cualquier dato luego."
                  )}
                </p>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold block">{tx("Display Name", "Nombre")}</label>
                  <Input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="min-h-[44px] rounded-xl"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold block">{tx("Age", "Edad")}</label>
                    <Input
                      type="number"
                      placeholder="22"
                      value={age}
                      onChange={(e) => setAge(e.target.value)}
                      className="min-h-[44px] rounded-xl"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold block">{tx("Height (cm)", "Altura")}</label>
                    <Input
                      type="number"
                      placeholder="178"
                      value={heightCm}
                      onChange={(e) => setHeightCm(e.target.value)}
                      className="min-h-[44px] rounded-xl"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold block">{tx("Weight (kg)", "Peso")}</label>
                    <Input
                      type="number"
                      step="0.5"
                      placeholder="75"
                      value={weightKg}
                      onChange={(e) => setWeightKg(e.target.value)}
                      className="min-h-[44px] rounded-xl"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold block">{tx("Training Focus (Optional)", "Objetivo (Opcional)")}</label>
                  <Input
                    value={trainingGoal}
                    onChange={(e) => setTrainingGoal(e.target.value)}
                    placeholder={tx("Strength & match durability", "Fuerza y prevención en campo")}
                    className="min-h-[44px] rounded-xl"
                  />
                </div>

                {/* Short Walkthrough Callout */}
                <div className="p-3.5 rounded-xl bg-secondary/50 border border-border space-y-1.5 text-xs">
                  <p className="font-bold text-foreground flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-brand" />
                    <span>{tx("Quick App Guide", "Guía Rápida")}</span>
                  </p>
                  <p className="text-muted-foreground leading-relaxed">
                    {tx(
                      "• Tap today's glowing node on your Path to log sets (or tap 'Done as Planned' in 1 tap). Report soreness anytime in Coach & Recovery.",
                      "• Toca el nodo activo en Ruta para registrar series (o 'Hecho Según Plan' en 1 toque). Reporta molestias en Coach y Salud."
                    )}
                  </p>
                </div>

                {errorMsg && (
                  <div role="alert" className="p-3 rounded-xl bg-destructive/15 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <Button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleFinishOnboarding(false)}
                    className="w-full min-h-[48px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm border-b-4 border-[#005321] cursor-pointer"
                  >
                    <UserIcon className="w-4 h-4 mr-2" />
                    {tx("Enter Training Path", "Entrar a Mi Ruta de Entreno")}
                    <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    disabled={submitting}
                    onClick={() => handleFinishOnboarding(true)}
                    className="w-full min-h-[44px] text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {tx("Skip for now — Coach Emilio can fill later", "Omitir por ahora — Emilio lo completa luego")}
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
