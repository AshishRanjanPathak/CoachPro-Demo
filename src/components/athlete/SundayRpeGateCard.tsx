"use client";

import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { useLanguage } from "@/lib/i18n";
import { formatMadridCountdown } from "@/lib/sundayRpe";
import { clearFormDraft, readFormDraft, writeFormDraft } from "@/lib/formDraft";
import type {
  SundayRpeFineEntry,
  SundayRpeSessionType,
  SundayRpeSubmission,
} from "@/types";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Flame,
  ShieldAlert,
} from "lucide-react";

interface AthleteSundayRpeResponse {
  eligible: boolean;
  clubName: string;
  isSunday: boolean;
  todayIso: string;
  activeSundayDate: string;
  minutesUntilCutoff: number;
  submission: SundayRpeSubmission | null;
  pendingFines: SundayRpeFineEntry[];
}

const SESSION_TYPES: Array<{ id: SundayRpeSessionType; en: string; es: string }> = [
  { id: "match", en: "Match", es: "Partido" },
  { id: "training", en: "Training", es: "Entreno" },
  { id: "rest", en: "Rest / Rehab", es: "Descanso" },
];

/**
 * Displays the Verin FC Sunday RPE compliance gate & pending tax alert exclusively
 * for eligible active Verin FC players (including injured players). Non-Verin FC teams
 * render nothing.
 */
export function SundayRpeGateCard() {
  const { isAuthenticated, currentRole } = useAuth();
  const { locale, tx } = useLanguage();

  const [payload, setPayload] = useState<AthleteSundayRpeResponse | null>(null);
  const [rpeScore, setRpeScore] = useState<number>(7);
  const [sessionType, setSessionType] = useState<SundayRpeSessionType>("match");
  const [notes, setNotes] = useState("");
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const draftReadyRef = useRef(false);

  useEffect(() => {
    if (!isAuthenticated || currentRole !== "athlete") return;
    let cancelled = false;

    fetch("/api/sunday-rpe", { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && json?.success && json?.data) {
          const data = json.data as AthleteSundayRpeResponse;
          setPayload(data);
          const draft = readFormDraft<{
            rpeScore?: number;
            sessionType?: SundayRpeSessionType;
            notes?: string;
          }>(`coachpro_draft_sunday_rpe_${data.activeSundayDate}`);
          if (draft && !data.submission) {
            if (typeof draft.rpeScore === "number") setRpeScore(draft.rpeScore);
            if (draft.sessionType) setSessionType(draft.sessionType);
            if (typeof draft.notes === "string") setNotes(draft.notes);
          } else if (data.submission) {
            setRpeScore(data.submission.rpeScore);
            setSessionType(data.submission.sessionType);
            setNotes(data.submission.notes || "");
          }
          draftReadyRef.current = true;
        }
      })
      .catch(() => {
        // Silent fallback when offline
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, currentRole]);

  useEffect(() => {
    if (!draftReadyRef.current || !payload?.activeSundayDate) return;
    if (payload.submission && !editing) return;
    writeFormDraft(`coachpro_draft_sunday_rpe_${payload.activeSundayDate}`, {
      rpeScore,
      sessionType,
      notes,
    });
  }, [payload?.activeSundayDate, payload?.submission, editing, rpeScore, sessionType, notes]);

  if (!payload || !payload.eligible) {
    return null;
  }

  const showSundayGate = payload.isSunday;
  const hasPendingFines = payload.pendingFines.length > 0;
  if (!showSundayGate && !hasPendingFines) {
    return null;
  }

  const isSubmitted = Boolean(payload.submission) && !editing;
  const countdownText = formatMadridCountdown(payload.minutesUntilCutoff, locale);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/sunday-rpe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          rpeScore,
          sessionType,
          notes: notes.trim() || undefined,
          sundayDate: payload.activeSundayDate,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.success || !json?.data?.submission) {
        setErrorMsg(
          json?.error?.message ||
            tx("Could not submit Sunday RPE.", "No se pudo enviar el RPE del domingo.")
        );
        return;
      }

      setPayload((prev) =>
        prev
          ? {
              ...prev,
              submission: json.data.submission as SundayRpeSubmission,
            }
          : prev
      );
      clearFormDraft(`coachpro_draft_sunday_rpe_${payload.activeSundayDate}`);
      setEditing(false);
      window.dispatchEvent(new CustomEvent("coachpro_sunday_rpe_updated"));
    } catch {
      setErrorMsg(tx("Network error. Please retry.", "Error de red. Reintenta."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-3" data-testid="verin-sunday-rpe-region">
      {hasPendingFines && (
        <div
          role="alert"
          className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3.5 flex items-start gap-2.5 text-xs"
        >
          <ShieldAlert className="w-4 h-4 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-bold text-destructive">
              {tx(
                `Pending Verin FC Tax (${payload.pendingFines.length})`,
                `Multa pendiente en Verin FC (${payload.pendingFines.length})`
              )}
            </p>
            <p className="text-muted-foreground mt-0.5 leading-snug">
              {tx(
                `Missed Sunday RPE deadline on ${payload.pendingFines.map((f) => f.sundayDate).join(", ")}. Settle with Coach Emilio.`,
                `No enviaste el RPE del domingo el ${payload.pendingFines.map((f) => f.sundayDate).join(", ")}. Regulariza con Coach Emilio.`
              )}
            </p>
          </div>
        </div>
      )}

      {showSundayGate && isSubmitted && payload.submission && (
        <section
          aria-label={tx("Sunday RPE confirmed", "RPE del domingo confirmado")}
          className="rounded-2xl border border-[#4ae176]/40 bg-[#00b954]/10 p-3.5 sm:p-4 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#4ae176]/20 text-emerald-700 dark:text-[#4ae176] flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-emerald-700 dark:text-[#4ae176]">
                {tx(
                  "Sunday RPE Submitted ✓ — Tax Avoided",
                  "RPE del Domingo Enviado ✓ — Sin Multa"
                )}
              </p>
              <p className="text-[11px] text-muted-foreground truncate tabular-nums">
                Verin FC • RPE {payload.submission.rpeScore}/10 ·{" "}
                {tx(
                  SESSION_TYPES.find((t) => t.id === payload.submission?.sessionType)?.en || "Match",
                  SESSION_TYPES.find((t) => t.id === payload.submission?.sessionType)?.es || "Partido"
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEditing(true)}
            className="shrink-0 min-h-[44px] px-3 py-2 rounded-lg bg-card border border-border text-xs font-semibold text-foreground hover:bg-secondary flex items-center gap-1 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tx("Edit", "Editar")}</span>
          </button>
        </section>
      )}

      {showSundayGate && !isSubmitted && (
        <section
          aria-label={tx("Verin FC Sunday RPE Required", "RPE del Domingo Obligatorio — Verin FC")}
          className="rounded-2xl border-2 border-warning/60 bg-card p-4 shadow-sm space-y-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-warning/20 text-warning text-[10px] font-extrabold uppercase tracking-wider">
                  <Flame className="w-3 h-3" aria-hidden="true" />
                  <span>Verin FC • {tx("Sunday Mandatory", "Obligatorio Domingo")}</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary text-muted-foreground text-[10px] font-mono tabular-nums">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{countdownText}</span>
                </span>
              </div>
              <h3 className="text-sm sm:text-base font-extrabold text-foreground mt-1.5 leading-snug">
                {tx(
                  "Submit Sunday RPE — Avoid Club Tax",
                  "Envía tu RPE del Domingo — Evita la Multa"
                )}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {tx(
                  "Required for all Verin FC players (including rehab) before Sunday 23:59 CET.",
                  "Obligatorio para toda la plantilla de Verin FC (lesionados incluidos) antes del domingo 23:59."
                )}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            {/* Session Type */}
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={tx("Session type", "Tipo de sesión")}>
              {SESSION_TYPES.map((item) => {
                const selected = sessionType === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSessionType(item.id)}
                    className={`min-h-[44px] px-2 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                      selected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-secondary/60 text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {tx(item.en, item.es)}
                  </button>
                );
              })}
            </div>

            {/* 1-10 Borg RPE Tactile Scale */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                <span>{tx("Effort Level (1 = Easy, 10 = Max)", "Esfuerzo (1 = Suave, 10 = Máximo)")}</span>
                <span className="font-mono font-bold text-foreground tabular-nums">
                  RPE {rpeScore}/10
                </span>
              </div>
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5" role="group" aria-label="Sunday RPE score">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((val) => {
                  const active = rpeScore === val;
                  const tone =
                    val <= 4
                      ? active
                        ? "bg-[#4ae176] text-[#003915] border-[#005321]"
                        : "bg-secondary/70 text-foreground border-border"
                      : val <= 7
                        ? active
                          ? "bg-warning text-warning-foreground border-warning"
                          : "bg-secondary/70 text-foreground border-border"
                        : active
                          ? "bg-destructive text-destructive-foreground border-destructive"
                          : "bg-secondary/70 text-foreground border-border";

                  return (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRpeScore(val)}
                      className={`min-h-[44px] rounded-xl font-extrabold text-sm tabular-nums border transition-all active:scale-95 cursor-pointer ${tone}`}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
            </div>

            <input
              type="text"
              autoComplete="off"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={350}
              placeholder={tx(
                "Optional note for Coach Emilio (e.g. heavy calves after 90 mins)…",
                "Nota opcional para Emilio (ej. gemelos cargados tras el partido)…"
              )}
              className="w-full min-h-[44px] px-3 rounded-xl bg-secondary/60 border border-border text-base md:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand"
            />

            {errorMsg && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-destructive/15 border border-destructive/30 text-destructive text-xs flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex items-center gap-2">
              {editing && (
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-[46px] px-4 rounded-xl bg-secondary text-foreground text-xs font-bold border border-border cursor-pointer"
                >
                  {tx("Cancel", "Cancelar")}
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#4ae176] hover:bg-[#5ce885] text-[#003915] font-extrabold text-sm border-b-4 border-[#005321] active:translate-y-0.5 active:border-b-0 transition-all cursor-pointer disabled:opacity-60"
              >
                {submitting
                  ? tx("Submitting...", "Enviando...")
                  : tx("Submit Sunday RPE", "Enviar RPE del Domingo")}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
