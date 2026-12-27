"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useAuth } from "@/domains/auth/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { LanguageSwitch } from "@/components/shared/LanguageSwitch";
import { EuPrivacyNoticeLink } from "@/components/shared/EuPrivacyNoticeLink";

const InviteOnboardingFlow = dynamic(
  () => import("@/components/auth/InviteOnboardingFlow").then((m) => m.InviteOnboardingFlow),
  { ssr: false }
);
import {
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  KeyRound,
} from "lucide-react";

export function LoginPage() {
  const { applyServerSession } = useAuth();
  const { tx } = useLanguage();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [showInviteClaim, setShowInviteClaim] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      setErrorMsg(tx("Please fill in all credentials.", "Por favor completa todas tus credenciales."));
      return;
    }
    if (password.length < 6) {
      setErrorMsg(tx("Password must be at least 6 characters.", "La contraseña debe tener al menos 6 caracteres."));
      return;
    }

    setErrorMsg(null);
    setInfoNotice(null);
    setIsLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const json = await res.json();

      if (!res.ok || !json?.success || !json?.data?.user) {
        setErrorMsg(
          json?.error?.message ||
            tx(
              "Invalid email or password.",
              "Correo o contraseña incorrectos."
            )
        );
        return;
      }

      await applyServerSession(
        json.data.user,
        Boolean(json.data.needsOnboarding),
        Boolean(json.data.isCoachEmilio)
      );
    } catch {
      setErrorMsg(tx("Network error during sign-in. Please retry.", "Error de red al iniciar sesión."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleAuth = () => {
    setErrorMsg(null);
    setInfoNotice(
      tx(
        "Google SSO is restricted strictly to invited active accounts. Sign in with your verified email & password or claim a WhatsApp invitation code.",
        "El acceso con Google está restringido a cuentas activadas por invitación. Inicia sesión con tu correo o verifica tu código de invitación."
      )
    );
  };

  if (showInviteClaim) {
    return (
      <InviteOnboardingFlow
        initialEmail={email}
        initialStep={1}
        onBackToLogin={() => setShowInviteClaim(false)}
      />
    );
  }

  return (
    <div className="min-h-dvh w-full bg-background text-foreground flex flex-col justify-between p-4 sm:p-6 safe-area-pt safe-area-pb antialiased selection:bg-brand/20">
      <div className="w-full max-w-md mx-auto flex flex-col gap-5 py-2">
        {/* Top Brand Header + EN / ES Switch */}
        <header className="flex items-center justify-between pt-1 gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl overflow-hidden bg-black border border-white/10 flex items-center justify-center shadow-xs shrink-0">
              <Image
                src="/icon.png"
                alt="BONOBO Logo"
                width={40}
                height={40}
                priority
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex items-baseline tracking-wider" translate="no">
              <span className="text-xl font-black tracking-wider text-foreground uppercase font-mono">BONOBO</span>
            </div>
          </div>

          <LanguageSwitch />
        </header>

        {/* Clean Hero Photo (local optimized asset + priority preload for fast mobile LCP) */}
        <div className="relative w-full rounded-2xl overflow-hidden aspect-[16/9] shadow-xs border border-border bg-card">
          <Image
            alt={tx(
              "Athletic coach and performer training with dumbbell in fitness studio",
              "Entrenador y atleta entrenando con mancuerna en estudio deportivo"
            )}
            src="/login-hero.jpg"
            fill
            priority
            fetchPriority="high"
            sizes="(max-width: 640px) calc(100vw - 32px), 448px"
            className="object-cover object-center"
          />
        </div>

        {/* Concise Heading */}
        <div className="flex flex-col gap-0.5 text-left">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
            {tx("Sign in to BONOBO", "Inicia sesión en BONOBO")}
          </h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            {tx(
              "Sign in with your account email to open your portal.",
              "Inicia sesión con tu correo para abrir tu portal."
            )}
          </p>
        </div>

        {/* Login Form Card */}
        <div className="bg-card rounded-2xl p-5 border border-border shadow-xs flex flex-col gap-4">
          <form method="post" onSubmit={handleSubmit} className="flex flex-col gap-4">
            {/* Email Input */}
            <div className="flex flex-col gap-1.5 text-left">
              <label className="text-xs font-semibold text-foreground cursor-pointer" htmlFor="email">
                {tx("Email address", "Correo electrónico")}
              </label>
              <input
                id="email"
                type="email"
                name="email"
                autoComplete="email"
                spellCheck={false}
                autoCapitalize="none"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder={tx("you@club.com", "tu@club.com")}
                className="w-full h-11 px-3.5 bg-background rounded-lg text-sm text-foreground placeholder:text-muted-foreground border border-border focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand focus-visible:outline-hidden transition-colors"
              />
            </div>

            {/* Password Input */}
            <div className="flex flex-col gap-1.5 text-left">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground cursor-pointer" htmlFor="password">
                  {tx("Password", "Contraseña")}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const cleanEmail = email.trim();
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
                      setInfoNotice(null);
                      setErrorMsg(
                        tx(
                          "Enter a valid email address first.",
                          "Introduce primero un correo electrónico válido."
                        )
                      );
                      return;
                    }
                    setErrorMsg(null);
                    setInfoNotice(
                      tx(
                        "Password resets are managed by your coach. Contact Coach Emilio for a reset link.",
                        "Los restablecimientos de contraseña los gestiona tu entrenador. Contacta con Emilio para recibir un enlace."
                      )
                    );
                  }}
                  className="text-xs font-semibold text-brand hover:underline cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden rounded"
                >
                  {tx("Forgot password?", "¿Olvidaste tu contraseña?")}
                </button>
              </div>
              <div className="relative flex items-center">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  spellCheck={false}
                  autoCapitalize="none"
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setErrorMsg(null);
                  }}
                  placeholder={tx("Enter your password…", "Ingresa tu contraseña…")}
                  className="w-full h-11 pl-3.5 pr-11 bg-background rounded-lg text-sm text-foreground placeholder:text-muted-foreground border border-border focus-visible:ring-2 focus-visible:ring-brand focus-visible:border-brand focus-visible:outline-hidden transition-colors"
                />
                <button
                  type="button"
                  aria-label={showPassword ? tx("Hide password", "Ocultar contraseña") : tx("Show password", "Mostrar contraseña")}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-0 top-0 bottom-0 w-11 flex items-center justify-center text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden rounded-r-lg transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {/* Error Feedback Banner */}
            {errorMsg && (
              <div role="alert" aria-live="polite" className="flex items-start gap-2 p-3 rounded-lg bg-destructive/15 border border-destructive/20 text-destructive text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Info Notice Banner */}
            {infoNotice && (
              <div role="status" aria-live="polite" className="flex items-center gap-2 p-3 rounded-lg bg-brand/15 border border-brand/20 text-brand text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{infoNotice}</span>
              </div>
            )}

            {/* Submit Button */}
            <button
              id="submit-btn"
              type="submit"
              disabled={isLoading}
              className="w-full h-11 rounded-lg bg-primary text-primary-foreground text-sm font-semibold flex items-center justify-center gap-2 transition-colors shadow-xs hover:opacity-90 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden cursor-pointer mt-1 min-h-[44px]"
            >
              <span>{isLoading ? tx("Authenticating…", "Iniciando sesión…") : tx("Sign in", "Iniciar sesión")}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>

          {/* Divider */}
          <div className="relative flex py-1 items-center">
            <div className="flex-grow bg-border h-[1px]"></div>
            <span className="flex-shrink mx-3 text-muted-foreground text-[11px] uppercase tracking-wider font-medium">
              {tx("or continue with", "o continúa con")}
            </span>
            <div className="flex-grow bg-border h-[1px]"></div>
          </div>

          {/* Google SSO Button */}
          <button
            type="button"
            onClick={handleGoogleAuth}
            className="w-full h-11 rounded-lg bg-background hover:bg-secondary/70 border border-border text-foreground text-xs font-semibold flex items-center justify-center gap-3 transition-colors shadow-xs cursor-pointer min-h-[44px]"
          >
            <svg height="18" viewBox="0 0 24 24" width="18">
              <path
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.03h3.88c2.27-2.09 3.665-5.17 3.665-9.12z"
                fill="#4285F4"
              />
              <path
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.13C3.26 21.36 7.33 24 12 24z"
                fill="#34A853"
              />
              <path
                d="M5.28 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.58H1.25C.45 8.18 0 9.98 0 12s.45 3.82 1.25 5.42l4.03-3.13z"
                fill="#FBBC05"
              />
              <path
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.13c.95-2.83 3.6-4.96 6.72-4.96z"
                fill="#EA4335"
              />
            </svg>
            <span>{tx("Continue with Google Workspace", "Continuar con Google Workspace")}</span>
          </button>

          {/* First-Time Invited Athlete Activation CTA */}
          <div className="pt-1 space-y-2.5">
            <button
              type="button"
              onClick={() => setShowInviteClaim(true)}
              className="w-full min-h-[48px] rounded-xl bg-secondary hover:bg-secondary/80 border border-brand/30 text-foreground text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-brand" aria-hidden="true" />
              <span>{tx("First-Time Athlete? Verify Invitation Code", "¿Primera vez aquí? Verificar Código de Invitación")}</span>
            </button>
            <p className="text-[11px] text-center text-muted-foreground">
              {tx(
                "Invitation-only performance portal. Contact your coaching staff for access.",
                "Portal privado solo por invitación. Solicita acceso a tu cuerpo técnico."
              )}
            </p>
            <div className="flex justify-center">
              <EuPrivacyNoticeLink compact />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
