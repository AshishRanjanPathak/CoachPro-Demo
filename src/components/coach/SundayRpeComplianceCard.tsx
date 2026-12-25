"use client";

import React, { useEffect, useState } from "react";
import { useLanguage } from "@/lib/i18n";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { CoachSundayRpePayload } from "@/lib/server/sundayRpeService";
import type { SundayRpeFineStatus } from "@/types";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  RefreshCw,
  ShieldAlert,
  Users,
} from "lucide-react";

/**
 * Coach Emilio's Verin FC Sunday RPE Compliance & Club Fine ("Tax") Tracker.
 * Displays `[X] players completed the list`, `These players didn't complete:`,
 * 1-click Copy for WhatsApp sharing, manual cutoff audit trigger, fine status
 * controls (Pending / Paid / Excused), and per-player active/exempt toggles.
 */
export function SundayRpeComplianceCard() {
  const { isEs, tx } = useLanguage();
  const [data, setData] = useState<CoachSundayRpePayload | null>(null);
  const [selectedSunday, setSelectedSunday] = useState<string | undefined>(undefined);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showCompletedAndRoster, setShowCompletedAndRoster] = useState(false);

  useEffect(() => {
    let active = true;
    const query = selectedSunday ? `?sundayDate=${encodeURIComponent(selectedSunday)}` : "";
    fetch(`/api/sunday-rpe${query}`, { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json();
        if (active && json?.success && json?.data) {
          setData(json.data as CoachSundayRpePayload);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedSunday]);

  const sendPatch = async (body: Record<string, unknown>, actionKey: string) => {
    if (busyAction) return;
    setBusyAction(actionKey);
    try {
      const res = await fetch("/api/sunday-rpe", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body),
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json?.success && json?.data) {
        setData(json.data as CoachSundayRpePayload);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyWhatsApp = async () => {
    if (!data) return;
    const text = isEs ? data.whatsappTextEs : data.whatsappTextEn;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      // Fallback copy unavailable in restricted browser contexts
    }
  };

  if (!data) {
    return (
      <section className="bg-card rounded-2xl border border-border p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-muted-foreground">
            {tx("Loading Verin FC Sunday RPE Compliance…", "Cargando cumplimiento RPE de Verin FC…")}
          </span>
          <RefreshCw className="w-4 h-4 text-muted-foreground animate-spin" aria-hidden="true" />
        </div>
      </section>
    );
  }

  const { summary } = data;
  const pct =
    summary.totalEligibleCount > 0
      ? Math.round((summary.completedCount / summary.totalEligibleCount) * 100)
      : 0;
  const completedHeadline = isEs
    ? `${summary.completedCount} ${summary.completedCount === 1 ? "jugador completó" : "jugadores completaron"} la lista`
    : `${summary.completedCount} ${summary.completedCount === 1 ? "player" : "players"} completed the list`;

  return (
    <section
      aria-label={tx("Verin FC Sunday RPE Compliance", "Cumplimiento RPE Domingo Verin FC")}
      className="bg-card rounded-2xl border border-border p-4 sm:p-5 space-y-4 shadow-xs"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge
              variant="outline"
              className="text-[10px] font-bold uppercase tracking-wider border-brand/35 bg-brand/10 text-brand"
            >
              Verin FC Only
            </Badge>
            <span className="text-[11px] font-mono text-muted-foreground">
              {tx("Excludes RcTraining", "Excluye RcTraining")}
            </span>
          </div>
          <h3 className="text-base sm:text-lg font-extrabold text-foreground tracking-tight">
            {tx("Sunday RPE Compliance & Tax", "RPE Domingo y Multas")}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={tx("Select Sunday date", "Seleccionar domingo")}
            value={selectedSunday || data.selectedSundayDate}
            onChange={(e) => setSelectedSunday(e.target.value)}
            className="h-9 px-2.5 rounded-lg bg-secondary border border-border text-xs font-mono font-semibold text-foreground"
          >
            {data.recentSundays.map((sun) => (
              <option key={sun} value={sun}>
                {sun}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busyAction !== null}
            onClick={() =>
              sendPatch(
                { action: "run_audit", sundayDate: data.selectedSundayDate },
                "run_audit"
              )
            }
            className="h-9 px-3 text-xs font-semibold gap-1.5 cursor-pointer"
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
            <span>
              {busyAction === "run_audit"
                ? tx("Auditing…", "Auditando…")
                : tx("Run Cutoff Audit", "Auditar Corte")}
            </span>
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleCopyWhatsApp}
            className="h-9 px-3 text-xs font-bold gap-1.5 cursor-pointer bg-[#00b954] hover:bg-[#00a249] text-[#002109]"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tx("Copied for WhatsApp ✓", "Copiado para WhatsApp ✓")}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tx("Copy for WhatsApp", "Copiar para WhatsApp")}</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Headline Metric */}
      <div className="rounded-xl bg-secondary/40 border border-border p-3.5 space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-lg sm:text-xl font-extrabold text-foreground tabular-nums">
            {completedHeadline}
          </p>
          <span className="text-xs font-mono font-bold text-muted-foreground tabular-nums">
            {summary.completedCount}/{summary.totalEligibleCount} ({pct}%)
          </span>
        </div>
        <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
          <div
            className="h-full bg-[#4ae176] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
          <span>
            {tx(
              `Injured Verin FC players included · Cutoff Sun 23:59 CET`,
              `Lesionados de Verin FC incluidos · Corte Dom 23:59 CET`
            )}
          </span>
          {summary.auditedAt && (
            <span className="font-mono">
              {tx("Audited", "Auditado")} ✓
            </span>
          )}
        </div>
      </div>

      {/* Defaulters Section matching requested format */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-destructive flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {tx(
                `These players didn't complete (${summary.missingCount}):`,
                `Faltaron por completar (${summary.missingCount}):`
              )}
            </span>
          </h4>
        </div>

        {summary.missingPlayers.length === 0 ? (
          <div className="rounded-xl border border-[#4ae176]/30 bg-[#00b954]/10 p-3 text-xs font-semibold text-emerald-700 dark:text-[#4ae176] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {tx(
                "All eligible Verin FC players submitted their Sunday RPE. Zero fines!",
                "¡Todos los jugadores de Verin FC enviaron el RPE del domingo. Cero multas!"
              )}
            </span>
          </div>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border bg-secondary/20 overflow-hidden max-h-[320px] overflow-y-auto">
            {summary.missingPlayers.map((player) => {
              const isFinePending = player.fineStatus === "pending";
              const isFinePaid = player.fineStatus === "paid";
              const isFineExcused = player.fineStatus === "excused";

              const setFine = (nextStatus: SundayRpeFineStatus) =>
                sendPatch(
                  {
                    action: "update_fine_status",
                    athleteId: player.athleteId,
                    sundayDate: summary.sundayDate,
                    fineStatus: nextStatus,
                  },
                  `${player.athleteId}-${nextStatus}`
                );

              return (
                <div
                  key={player.athleteId}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldAlert
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isFinePaid || isFineExcused
                          ? "text-muted-foreground"
                          : "text-destructive"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-bold text-foreground truncate">
                      {player.name}
                    </span>
                    {player.status === "needs_attention" && (
                      <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-warning/40 text-warning">
                        {tx("Injured", "Lesión")}
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isFinePaid
                          ? "bg-[#00b954]/15 text-emerald-700 dark:text-[#4ae176]"
                          : isFineExcused
                            ? "bg-secondary text-muted-foreground"
                            : isFinePending
                              ? "bg-destructive/15 text-destructive"
                              : "bg-warning/15 text-warning"
                      }`}
                    >
                      {isFinePaid
                        ? tx("Paid ✓", "Pagado ✓")
                        : isFineExcused
                          ? tx("Excused", "Justificado")
                          : isFinePending
                            ? tx("Tax Pending", "Multa Pendiente")
                            : tx("Not Submitted", "Sin Enviar")}
                    </span>

                    {!isFinePaid && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setFine("paid")}
                        className="min-h-[44px] px-3 py-2 rounded-lg bg-secondary hover:bg-[#00b954]/20 text-[11px] font-bold text-foreground border border-border cursor-pointer touch-manipulation"
                      >
                        {tx("Mark Paid", "Pagada")}
                      </button>
                    )}
                    {!isFineExcused && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setFine("excused")}
                        className="min-h-[44px] px-3 py-2 rounded-lg bg-secondary hover:bg-secondary/80 text-[11px] font-semibold text-muted-foreground border border-border cursor-pointer touch-manipulation"
                      >
                        {tx("Excuse", "Eximir")}
                      </button>
                    )}
                    {(isFinePaid || isFineExcused) && (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setFine("pending")}
                        className="min-h-[44px] px-3 py-2 rounded-lg bg-secondary hover:bg-destructive/15 text-[11px] font-semibold text-muted-foreground cursor-pointer touch-manipulation"
                      >
                        {tx("Reopen", "Reabrir")}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Collapsible Completed List & Roster Active/Exempt Controls */}
      <div className="pt-1">
        <button
          type="button"
          onClick={() => setShowCompletedAndRoster((prev) => !prev)}
          className="text-xs font-semibold text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Users className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {tx(
              `Completed (${summary.completedCount}) & Verin FC Roster Status (${data.rosterControls.length})`,
              `Completados (${summary.completedCount}) y Plantilla Verin FC (${data.rosterControls.length})`
            )}
          </span>
          {showCompletedAndRoster ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>

        {showCompletedAndRoster && (
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Completed submissions */}
            <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-2 max-h-60 overflow-y-auto">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-[#4ae176]">
                {tx(`Submitted (${summary.completedCount})`, `Enviados (${summary.completedCount})`)}
              </p>
              {summary.completedPlayers.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {tx("No submissions recorded yet for this Sunday.", "Aún no hay envíos este domingo.")}
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {summary.completedPlayers.map((p) => (
                    <li
                      key={p.athleteId}
                      className="flex items-center justify-between text-xs border-b border-border/50 pb-1 last:border-b-0 last:pb-0"
                    >
                      <span className="font-semibold text-foreground truncate">{p.name}</span>
                      <span className="font-mono text-[11px] text-emerald-700 dark:text-[#4ae176] shrink-0">
                        RPE {p.rpeScore}/10 · {p.sessionType}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Active vs Exempt controls (injured remain Active unless Coach explicitly exempts) */}
            <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-2 max-h-60 overflow-y-auto">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {tx("Verin FC Sunday List Eligibility", "Elegibilidad Verin FC")}
              </p>
              <div className="space-y-1.5">
                {data.rosterControls.map((ath) => (
                  <div
                    key={ath.athleteId}
                    className="flex items-center justify-between gap-2 text-xs border-b border-border/50 pb-1 last:border-b-0 last:pb-0"
                  >
                    <span className="truncate text-foreground font-medium">{ath.name}</span>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        sendPatch(
                          {
                            action: "set_player_active",
                            athleteId: ath.athleteId,
                            isActive: !ath.isActive,
                          },
                          `toggle-${ath.athleteId}`
                        )
                      }
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer shrink-0 ${
                        ath.isActive
                          ? "bg-[#00b954]/15 border-[#00b954]/30 dark:border-[#4ae176]/30 text-emerald-700 dark:text-[#4ae176]"
                          : "bg-secondary border-border text-muted-foreground"
                      }`}
                    >
                      {ath.isActive ? tx("Included", "Incluido") : tx("Exempt", "Exento")}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
