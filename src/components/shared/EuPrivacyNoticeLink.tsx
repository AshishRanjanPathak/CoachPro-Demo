"use client";

import React, { useState } from "react";
import { useLanguage } from "@/lib/i18n";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ShieldCheck,
  Lock,
  HeartPulse,
  Server,
  Sparkles,
  FileText,
  Download,
} from "lucide-react";

interface EuPrivacyNoticeLinkProps {
  className?: string;
  compact?: boolean;
  label?: string;
}

export function EuPrivacyNoticeLink({
  className = "",
  compact = false,
  label,
}: EuPrivacyNoticeLinkProps) {
  const { tx } = useLanguage();
  const [open, setOpen] = useState(false);

  const items = [
    {
      icon: Lock,
      tint: "text-[#0A84FF] bg-[#0A84FF]/12",
      title: tx("Account & Identity Data", "Datos de Cuenta e Identidad"),
      body: tx(
        "Collects only your display name, verified email address, and encrypted authentication credentials required to secure private access. Phone numbers are never requested or stored.",
        "Recopila únicamente tu nombre, correo verificado y credenciales cifradas necesarias para el acceso privado. Nunca solicitamos ni almacenamos números de teléfono."
      ),
    },
    {
      icon: HeartPulse,
      tint: "text-[#30D158] bg-[#30D158]/12",
      title: tx(
        "Health & Performance Telemetry (GDPR Art. 9)",
        "Telemetría de Salud y Rendimiento (RGPD Art. 9)"
      ),
      body: tx(
        "Readiness scores, sleep duration, soreness ratings, body-map discomfort reports, and training loads are isolated within your private club workspace and accessible solely to you and your assigned coaching staff.",
        "La disposición diaria, horas de sueño, fatiga, mapa de molestias y cargas de entrenamiento permanecen aisladas en tu club y solo son accesibles para ti y el cuerpo técnico asignado."
      ),
    },
    {
      icon: Server,
      tint: "text-[#5E5CE6] bg-[#5E5CE6]/12",
      title: tx(
        "European Infrastructure & Zero Tracking",
        "Infraestructura Europea y Cero Rastreo"
      ),
      body: tx(
        "All records are encrypted in transit and stored within European Union servers (Frankfurt, fra1 / eu-central-1). The application contains zero ad networks, behavioral profiling, or data brokerage.",
        "Todos los registros se cifran en tránsito y se almacenan en servidores de la Unión Europea (Frankfurt, fra1 / eu-central-1). Sin redes publicitarias, rastreadores ni cesión de datos."
      ),
    },
    {
      icon: Sparkles,
      tint: "text-[#FF9F0A] bg-[#FF9F0A]/12",
      title: tx("AI Assistant Safeguards", "Protección en Asistente IA"),
      body: tx(
        "AI training queries forward anonymized numeric load and recovery ranges only. Your name, email address, and club identity are stripped before external inference.",
        "Las consultas al asistente envían solo rangos numéricos anonimizados de carga y recuperación; tu nombre, correo e identidad se omiten antes del procesamiento."
      ),
    },
    {
      icon: FileText,
      tint: "text-[#64D2FF] bg-[#64D2FF]/12",
      title: tx("Terms of Service", "Condiciones de Uso"),
      body: tx(
        "Training analytics and recovery indicators support athletic preparation and do not replace licensed medical advice or clinical diagnosis. Private invitation credentials are single-user and non-transferable.",
        "Las métricas y análisis apoyan la preparación deportiva y no sustituyen el criterio médico profesional. Las credenciales privadas son personales e intransferibles."
      ),
    },
    {
      icon: Download,
      tint: "text-[#32D74B] bg-[#32D74B]/12",
      title: tx(
        "Your Rights: Access, Portability & Erasure",
        "Tus Derechos: Acceso, Portabilidad y Supresión"
      ),
      body: tx(
        "At any time under Profile → Security, you can download a complete JSON archive of your data (Art. 15/20) or permanently delete your account and cascading health telemetry (Art. 17).",
        "En Perfil → Seguridad puedes descargar en cualquier momento un archivo JSON completo con tus datos (Art. 15/20) o eliminar definitivamente tu cuenta y registros (Art. 17)."
      ),
    },
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-[#0A84FF] hover:opacity-80 active:scale-[0.98] transition-all cursor-pointer ${className}`}
      >
        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>
          {label ||
            (compact
              ? tx("Privacy & Terms", "Privacidad y Términos")
              : tx("See how your data is managed…", "Ver cómo se gestionan tus datos…"))}
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[460px] max-h-[88vh] p-0 overflow-hidden rounded-[24px] border border-white/10 bg-card/95 backdrop-blur-2xl shadow-2xl">
          <div className="max-h-[88vh] overflow-y-auto px-5 pt-7 pb-6 space-y-5">
            {/* Apple Privacy Header */}
            <DialogHeader className="text-center items-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-[#0A84FF]/15 border border-[#0A84FF]/30 flex items-center justify-center text-[#0A84FF]">
                <ShieldCheck className="w-6 h-6" aria-hidden="true" />
              </div>
              <DialogTitle className="text-xl font-semibold tracking-tight text-foreground">
                {tx("Data, Privacy & Terms", "Datos, Privacidad y Términos")}
              </DialogTitle>
              <DialogDescription className="text-[12.5px] leading-relaxed text-muted-foreground max-w-[360px]">
                {tx(
                  "This platform is built around data minimization: it collects only the information needed to deliver secure athletic coaching and recovery tracking.",
                  "Esta aplicación se basa en la minimización de datos: recopila únicamente lo necesario para gestionar tu preparación física y seguimiento de recuperación."
                )}
              </DialogDescription>
            </DialogHeader>

            {/* Grouped Inset List (Apple Health / Settings aesthetic) */}
            <div className="rounded-2xl bg-secondary/45 border border-border/70 divide-y divide-border/50 overflow-hidden">
              {items.map((item) => {
                const IconComp = item.icon;
                return (
                  <div key={item.title} className="p-3.5 flex items-start gap-3">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${item.tint}`}
                    >
                      <IconComp className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <div className="space-y-0.5 text-left">
                      <h4 className="text-[12.5px] font-semibold tracking-tight text-foreground">
                        {item.title}
                      </h4>
                      <p className="text-[11.5px] leading-relaxed text-muted-foreground">
                        {item.body}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Pill Button + Policy Meta */}
            <div className="space-y-2.5 pt-0.5">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-full min-h-[46px] rounded-xl bg-[#0A84FF] hover:bg-[#0070E0] text-white font-semibold text-sm active:scale-[0.98] transition-all cursor-pointer shadow-sm"
              >
                {tx("Done", "Aceptar y Cerrar")}
              </button>
              <p className="text-[10.5px] text-center text-muted-foreground font-mono">
                Policy 2026-12-eu-v1 • EU Frankfurt (fra1 / eu-central-1)
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
