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
import { Button } from "@/components/ui/button";
import { ShieldCheck, Globe, HeartPulse, Sparkles, Download, Trash2 } from "lucide-react";

interface EuPrivacyNoticeLinkProps {
  className?: string;
  compact?: boolean;
}

export function EuPrivacyNoticeLink({
  className = "",
  compact = false,
}: EuPrivacyNoticeLinkProps) {
  const { tx } = useLanguage();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground hover:text-foreground underline decoration-border/80 underline-offset-4 transition-colors cursor-pointer ${className}`}
      >
        <ShieldCheck className="w-3.5 h-3.5 text-brand shrink-0" aria-hidden="true" />
        <span>
          {compact
            ? tx("EU Privacy Notice", "Aviso de Privacidad UE")
            : tx("EU GDPR Privacy & Data Rights", "Privacidad RGPD UE y Tus Derechos")}
        </span>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[520px] max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <ShieldCheck className="w-5 h-5 text-brand shrink-0" />
              <span>
                {tx("EU Privacy Notice & Data Rights (GDPR)", "Aviso de Privacidad UE y Derechos (RGPD)")}
              </span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              {tx(
                "Policy 2026-12-eu-v1 • Written in plain language for RcTraining • Verin FC athletes.",
                "Política 2026-12-eu-v1 • Redactada de forma clara para atletas de RcTraining • Verin FC."
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs leading-relaxed text-foreground">
            <div className="p-3 rounded-xl bg-secondary/40 border border-border flex items-start gap-2.5">
              <Globe className="w-4 h-4 text-brand shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {tx("EU Frankfurt Hosting & Zero Phone Storage", "Alojamiento UE Frankfurt y Sin Teléfonos")}
                </p>
                <p className="text-muted-foreground mt-0.5">
                  {tx(
                    "Your data is stored inside the EU (Frankfurt, fra1 / eu-central-1). We never collect phone numbers, sell profiles, or run third-party ad trackers.",
                    "Tus datos se alojan en la UE (Frankfurt, fra1 / eu-central-1). No recopilamos números de teléfono, no vendemos datos ni usamos rastreadores publicitarios."
                  )}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-secondary/40 border border-border flex items-start gap-2.5">
              <HeartPulse className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {tx("Special-Category Training & Recovery Data (Art. 9)", "Datos de Salud y Recuperación (Art. 9)")}
                </p>
                <p className="text-muted-foreground mt-0.5">
                  {tx(
                    "Readiness check-ins, sleep hours, soreness ratings, pain body-map locations, and logged workout weights are strictly isolated so only you and Head Coach Emilio Pazos can view them for training decisions.",
                    "Tus check-ins diarios, horas de sueño, fatiga, mapa de molestias y series completadas están aislados para que solo tú y el entrenador Emilio Pazos podáis verlos."
                  )}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-secondary/40 border border-border flex items-start gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">
                  {tx("Bonobo AI Privacy Safeguard", "Protección en Bonobo AI")}
                </p>
                <p className="text-muted-foreground mt-0.5">
                  {tx(
                    "When you ask Bonobo AI a question, only anonymized training metrics and general readiness numbers are sent — never your name, email, or club.",
                    "Al usar Bonobo AI solo se envían métricas numéricas anonimizadas de tu entrenamiento, nunca tu nombre, correo ni club."
                  )}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-secondary/40 border border-border space-y-2">
              <p className="font-semibold flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5 text-brand" />
                <span>
                  {tx("Your Portability & Erasure Rights (Art. 15, 17, 20)", "Tus Derechos de Exportación y Borrado (Art. 15, 17, 20)")}
                </span>
              </p>
              <p className="text-muted-foreground">
                {tx(
                  "Inside Profile -> Security & Account Settings you can download a complete JSON copy of your personal archive or permanently delete your account at any time.",
                  "En Perfil -> Seguridad y Cuenta puedes descargar una copia JSON completa de tus datos o eliminar tu cuenta de forma permanente cuando quieras."
                )}
              </p>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Trash2 className="w-3 h-3 shrink-0" />
                <span>
                  {tx(
                    "Account deletion cascades and erases your profile, check-ins, injuries, sets, sessions, and email — leaving only an anonymized security audit timestamp.",
                    "Al eliminar tu cuenta se borran perfil, check-ins, lesiones, series, sesiones y tu correo, dejando solo una huella anónima sin datos personales."
                  )}
                </span>
              </p>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <Button
              type="button"
              onClick={() => setOpen(false)}
              className="min-h-[40px] rounded-xl cursor-pointer"
            >
              {tx("Close", "Cerrar")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
