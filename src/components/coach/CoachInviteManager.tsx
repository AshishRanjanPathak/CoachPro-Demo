"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { useLanguage } from "@/lib/i18n";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  XCircle,
} from "lucide-react";

interface InviteItem {
  id: string;
  athleteId: string;
  athleteName: string;
  email: string;
  squad: string;
  channel: "whatsapp" | "email";
  status: "pending" | "accepted" | "expired" | "revoked";
  attemptsCount: number;
  maxAttempts: number;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface AthleteAccessItem {
  userId: string;
  athleteId: string;
  name: string;
  email: string;
  squad: string;
  accessStatus: "invited" | "active" | "suspended" | "revoked";
  onboardingCompletedAt: string | null;
}

interface IssuedInvite {
  inviteId: string;
  athleteId: string;
  athleteName: string;
  email: string;
  squad: string;
  otp: string;
  formattedOtp: string;
  rawToken: string;
  invitePath: string;
  expiresAt: string;
  whatsappMessageEn: string;
  whatsappMessageEs: string;
}

export function CoachInviteManager() {
  const { state, isCoachEmilio } = useAuth();
  const { tx, isEs } = useLanguage();

  const [panelOpen, setPanelOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const [mode, setMode] = useState<"new" | "existing">("new");
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>("");
  const [athleteName, setAthleteName] = useState("");
  const [email, setEmail] = useState("");
  const [squad, setSquad] = useState("Verin FC");

  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [athleteAccess, setAthleteAccess] = useState<AthleteAccessItem[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [issuedInvite, setIssuedInvite] = useState<IssuedInvite | null>(null);
  const [copiedKey, setCopiedKey] = useState<"otp" | "whatsapp" | "link" | null>(null);
  const [emailNotice, setEmailNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadInvites = useCallback(async () => {
    if (!isCoachEmilio) return;
    setLoading(true);
    try {
      const res = await fetch("/api/invites", { credentials: "same-origin" });
      const json = await res.json();
      if (res.ok && json?.success && json.data) {
        setInvites(json.data.invites || []);
        setAthleteAccess(json.data.athleteAccess || []);
        setEmailConfigured(Boolean(json.data.emailDeliveryConfigured));
      }
    } catch {
      // Ignore network hiccup cleanly
    } finally {
      setLoading(false);
    }
  }, [isCoachEmilio]);

  useEffect(() => {
    if (panelOpen || modalOpen) {
      loadInvites();
    }
  }, [panelOpen, modalOpen, loadInvites]);

  if (!isCoachEmilio) {
    return null;
  }

  const handleSelectExisting = (id: string) => {
    setSelectedAthleteId(id);
    const ath = state.athletes.find((a) => a.id === id);
    if (ath) {
      setAthleteName(ath.name);
      setEmail(ath.email);
      setSquad(ath.squad || "Verin FC");
    }
  };

  const parseJsonResponse = async (res: Response) => {
    const raw = await res.text();
    if (!raw) return null;
    try {
      return JSON.parse(raw) as {
        success?: boolean;
        data?: Record<string, unknown>;
        error?: { code?: string; message?: string };
      };
    } catch {
      return null;
    }
  };

  const handleGenerateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setEmailNotice(null);

    const cleanName = athleteName.trim();
    const cleanEmail = email.trim();
    if (cleanName.length < 2 || !cleanEmail.includes("@")) {
      setErrorMsg(
        tx(
          "Please type the athlete's full name and email address above.",
          "Escribe el nombre completo y el correo electrónico del atleta arriba."
        )
      );
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch("/api/invites/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          athleteId: mode === "existing" && selectedAthleteId ? selectedAthleteId : undefined,
          athleteName: cleanName,
          email: cleanEmail,
          squad: squad.trim() || "Verin FC",
          channel: "whatsapp",
        }),
      });
      const json = await parseJsonResponse(res);
      if (res.status === 401) {
        setErrorMsg(
          tx(
            "Session expired after update — tap Log Out in the top-right and sign back in as Emilio Pazos.",
            "La sesión caducó tras actualizar — cierra sesión arriba a la derecha y vuelve a entrar como Emilio Pazos."
          )
        );
        return;
      }
      if (!res.ok || !json?.success || !json.data?.invite) {
        setErrorMsg(
          json?.error?.message ||
            tx(
              `Could not create invitation (HTTP ${res.status}).`,
              `No se pudo crear la invitación (HTTP ${res.status}).`
            )
        );
        return;
      }
      setIssuedInvite(json.data.invite as IssuedInvite);
      setEmailConfigured(Boolean(json.data.emailConfigured));
      loadInvites();
    } catch (err) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : "";
      setErrorMsg(
        tx(
          `Connection interrupted while sending invite${detail}. Refresh the page and try again.`,
          `Se cortó la conexión al crear la invitación${detail}. Recarga la página e inténtalo otra vez.`
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeOrRestore = async (payload: {
    inviteId?: string;
    userId?: string;
    action: "revoke_invite" | "revoke_access" | "restore_access";
  }) => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/invites/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      const json = await parseJsonResponse(res);
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.error?.message || tx(`Action failed (HTTP ${res.status}).`, `Error al actualizar (HTTP ${res.status}).`));
        return;
      }
      loadInvites();
    } catch {
      setErrorMsg(tx("Connection interrupted. Please refresh and retry.", "Conexión interrumpida. Recarga e inténtalo de nuevo."));
    }
  };

  const handleRegenerate = async (inviteId: string) => {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/invites/regenerate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ inviteId }),
      });
      const json = await parseJsonResponse(res);
      if (!res.ok || !json?.success || !json.data?.invite) {
        setErrorMsg(
          json?.error?.message ||
            tx(`Failed to regenerate invite (HTTP ${res.status}).`, `No se pudo regenerar la invitación (HTTP ${res.status}).`)
        );
        return;
      }
      setIssuedInvite(json.data.invite as IssuedInvite);
      setModalOpen(true);
      loadInvites();
    } catch {
      setErrorMsg(tx("Connection interrupted. Please refresh and retry.", "Conexión interrumpida. Recarga e inténtalo de nuevo."));
    }
  };

  const copyText = async (text: string, key: "otp" | "whatsapp" | "link") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const getStatusBadge = (status: InviteItem["status"]) => {
    switch (status) {
      case "pending":
        return (
          <Badge className="bg-amber-500/15 text-amber-500 border-amber-500/30 text-[10px]">
            {tx("Pending", "Pendiente")}
          </Badge>
        );
      case "accepted":
        return (
          <Badge className="bg-success/15 text-success border-success/30 text-[10px]">
            {tx("Accepted", "Aceptada")}
          </Badge>
        );
      case "expired":
        return (
          <Badge className="bg-secondary text-muted-foreground border-border text-[10px]">
            {tx("Expired", "Caducada")}
          </Badge>
        );
      case "revoked":
        return (
          <Badge className="bg-destructive/15 text-destructive border-destructive/30 text-[10px]">
            {tx("Revoked", "Revocada")}
          </Badge>
        );
    }
  };

  const originDisplay =
    typeof window !== "undefined" ? window.location.host : "coachpro.com";

  return (
    <div className="bg-card rounded-xl p-3.5 sm:p-4 border border-border shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <ShieldCheck className="w-4 h-4 text-brand" aria-hidden="true" />
            <span className="text-xs sm:text-sm font-bold text-foreground tracking-tight">
              {tx("Private Athlete Invitations & Access Control", "Invitaciones Privadas y Control de Acceso")}
            </span>
            <Badge variant="outline" className="text-[10px] font-mono border-brand/30 text-brand">
              {tx("Emilio Only", "Solo Emilio")}
            </Badge>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {tx(
              "WhatsApp-first private 72h single-use invites with 6-digit OTP + email verification. Revoke athlete access anytime.",
              "Invitaciones privadas por WhatsApp (72h, 1 solo uso, código de 6 dígitos + correo). Revoca accesos cuando quieras."
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPanelOpen((v) => !v)}
            className="min-h-[40px] text-xs font-semibold cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            {panelOpen
              ? tx("Hide Invitation Manager", "Ocultar Gestión")
              : tx(`Manage Access (${invites.length})`, `Gestionar Accesos (${invites.length})`)}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setIssuedInvite(null);
              setErrorMsg(null);
              setEmailNotice(null);
              setModalOpen(true);
            }}
            className="min-h-[40px] bg-brand text-brand-foreground hover:opacity-90 text-xs font-bold cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
            {tx("Invite Athlete", "Invitar Atleta")}
          </Button>
        </div>
      </div>

      {/* Expandable Invitation & Access Management Table */}
      {panelOpen && (
        <div className="pt-3 border-t border-border space-y-4">
          {errorMsg && (
            <div role="alert" className="p-2.5 rounded-lg bg-destructive/15 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Invitations Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {tx("Invitation Log (Pending / Accepted / Expired / Revoked)", "Historial de Invitaciones")}
              </h4>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={loadInvites}
                disabled={loading}
                className="h-7 px-2 text-xs text-muted-foreground cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />
                {tx("Refresh", "Actualizar")}
              </Button>
            </div>

            {invites.length === 0 ? (
              <div className="p-4 rounded-xl bg-secondary/40 border border-border text-center text-xs text-muted-foreground">
                {tx(
                  'No invitations created yet. Click "Invite Athlete" to generate a WhatsApp-ready code & link.',
                  'Aún no has creado invitaciones. Pulsa "Invitar Atleta" para generar un enlace y código por WhatsApp.'
                )}
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3 rounded-xl bg-secondary/40 border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-foreground">{inv.athleteName}</span>
                        {getStatusBadge(inv.status)}
                        <span className="text-[10px] font-mono text-muted-foreground">{inv.squad}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                        {inv.email} • {tx("Attempts:", "Intentos:")} {inv.attemptsCount}/{inv.maxAttempts} •{" "}
                        {tx("Expires:", "Caduca:")} {new Date(inv.expiresAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {inv.status === "pending" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            handleRevokeOrRestore({ inviteId: inv.id, action: "revoke_invite" })
                          }
                          className="h-8 px-2.5 text-[11px] text-destructive border-destructive/30 hover:bg-destructive/10 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1" />
                          {tx("Revoke", "Revocar")}
                        </Button>
                      )}
                      {(inv.status === "expired" || inv.status === "revoked") && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleRegenerate(inv.id)}
                          className="h-8 px-2.5 text-[11px] text-brand border-brand/30 hover:bg-brand/10 cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5 mr-1" />
                          {tx("Regenerate", "Regenerar")}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Athlete Account Kill-Switch List */}
          {athleteAccess.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-border">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                {tx("Selected Athlete Access List (Kill-Switch)", "Acceso Activo de Atletas")}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
                {athleteAccess.map((item) => (
                  <div
                    key={item.userId}
                    className="p-2.5 rounded-lg bg-background/60 border border-border flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-foreground truncate">{item.name}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{item.email}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${
                          item.accessStatus === "active"
                            ? "border-success/40 text-success bg-success/10"
                            : item.accessStatus === "invited"
                            ? "border-amber-500/40 text-amber-500 bg-amber-500/10"
                            : "border-destructive/40 text-destructive bg-destructive/10"
                        }`}
                      >
                        {item.accessStatus}
                      </Badge>
                      {item.accessStatus === "revoked" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            handleRevokeOrRestore({ userId: item.userId, action: "restore_access" })
                          }
                          className="h-7 px-2 text-[11px] text-success hover:bg-success/10 cursor-pointer"
                        >
                          {tx("Restore", "Reactivar")}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            handleRevokeOrRestore({ userId: item.userId, action: "revoke_access" })
                          }
                          className="h-7 px-2 text-[11px] text-destructive hover:bg-destructive/10 cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5 mr-1" />
                          {tx("Revoke", "Revocar")}
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Invite Athlete Modal — Matches WhatsApp-First Design */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md bg-card border-border rounded-2xl p-5 max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <div className="flex items-center justify-between gap-2">
              <DialogTitle className="text-base font-bold flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-brand" />
                <span>{tx("Coach Dashboard — Invite Athlete", "Panel Coach — Invitar Atleta")}</span>
              </DialogTitle>
              <Badge variant="outline" className="text-[10px] font-mono border-brand/40 text-brand">
                {tx("Coach only", "Solo Coach")}
              </Badge>
            </div>
            <DialogDescription className="text-xs text-muted-foreground">
              {tx(
                "Generates a single-use 256-bit invitation link and 6-digit OTP valid for 72 hours.",
                "Genera un enlace privado de 256 bits de un solo uso y código OTP de 6 dígitos válido 72 horas."
              )}
            </DialogDescription>
          </DialogHeader>

          {!issuedInvite ? (
            <form onSubmit={handleGenerateInvite} className="space-y-4 mt-2">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-secondary border border-border">
                <button
                  type="button"
                  onClick={() => {
                    setMode("new");
                    setSelectedAthleteId("");
                    setAthleteName("");
                    setEmail("");
                    setErrorMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    mode === "new" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  {tx("New Athlete", "Nuevo Atleta")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("existing");
                    setErrorMsg(null);
                  }}
                  className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    mode === "existing" ? "bg-card text-foreground shadow-xs" : "text-muted-foreground"
                  }`}
                >
                  {tx("Existing Roster", "De Plantilla")}
                </button>
              </div>

              {mode === "existing" && (
                <div className="space-y-1.5">
                  <label htmlFor="invite-select-roster" className="text-xs font-semibold text-foreground block">
                    {tx("Select Roster Athlete", "Seleccionar Atleta")}
                  </label>
                  <select
                    id="invite-select-roster"
                    value={selectedAthleteId}
                    onChange={(e) => handleSelectExisting(e.target.value)}
                    className="w-full h-11 rounded-xl bg-background border border-border px-3 text-sm text-foreground"
                  >
                    <option value="">{tx("Choose athlete…", "Elige atleta…")}</option>
                    {state.athletes.map((ath) => (
                      <option key={ath.id} value={ath.id}>
                        {ath.name} ({ath.squad || "Verin FC"}) — {ath.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="invite-name" className="text-xs font-semibold text-foreground block">
                  {tx("Athlete Full Name", "Nombre del Atleta")}
                </label>
                <Input
                  id="invite-name"
                  type="text"
                  autoComplete="off"
                  required
                  value={athleteName}
                  onChange={(e) => setAthleteName(e.target.value)}
                  placeholder="Carlos Rodríguez"
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="invite-email" className="text-xs font-semibold text-foreground block">
                  {tx("Email Address", "Correo Electrónico")}
                </label>
                <Input
                  id="invite-email"
                  type="email"
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="none"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="carlos@example.com"
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="invite-squad" className="text-xs font-semibold text-foreground block">
                  {tx("Group / Squad", "Equipo / Grupo")}
                </label>
                <Input
                  id="invite-squad"
                  type="text"
                  autoComplete="organization"
                  value={squad}
                  onChange={(e) => setSquad(e.target.value)}
                  placeholder="Verin FC"
                  className="h-11 rounded-xl"
                />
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
                {submitting
                  ? tx("Generating encrypted invite…", "Generando invitación cifrada…")
                  : tx("Generate Single-Use Invitation", "Generar Invitación Única")}
              </Button>
            </form>
          ) : (
            <div className="space-y-4 mt-2">
              <div className="p-4 rounded-xl bg-secondary/60 border border-border space-y-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {tx("ATHLETE", "ATLETA")}
                </span>
                <p className="text-sm font-bold text-foreground">{issuedInvite.athleteName}</p>
                <p className="text-xs text-muted-foreground">{issuedInvite.email}</p>
              </div>

              <div className="p-4 rounded-xl bg-background border border-brand/30 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-brand">
                    {tx("INVITATION CODE", "CÓDIGO DE INVITACIÓN")}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(issuedInvite.otp, "otp")}
                    className="min-h-[44px] sm:min-h-[36px] h-11 sm:h-8 px-3 text-xs cursor-pointer"
                  >
                    {copiedKey === "otp" ? <Check className="w-3.5 h-3.5 mr-1 text-success" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                    {copiedKey === "otp" ? tx("Copied", "Copiado") : tx("Copy", "Copiar")}
                  </Button>
                </div>
                <p className="text-3xl font-extrabold font-mono tracking-[0.18em] text-foreground tabular-nums">
                  {issuedInvite.formattedOtp}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {tx("Expires in 72 hours · Single use · Max 3 wrong attempts", "Caduca en 72 horas · Un solo uso · Máx. 3 intentos")}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-secondary/40 border border-border space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                  {tx("PRIVATE INVITATION LINK", "ENLACE DE INVITACIÓN PRIVADO")}
                </span>
                <div className="flex items-center justify-between gap-2">
                  <code className="text-xs font-mono text-foreground truncate">
                    {originDisplay}/invite?token=••••••
                  </code>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      copyText(
                        `${window.location.origin}${issuedInvite.invitePath}`,
                        "link"
                      )
                    }
                    className="min-h-[44px] sm:min-h-[36px] h-11 sm:h-8 px-3 text-xs sm:text-[11px] cursor-pointer"
                  >
                    {copiedKey === "link" ? tx("Link Copied ✓", "Enlace Copiado ✓") : tx("Copy Link", "Copiar Enlace")}
                  </Button>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {tx(
                    "Link alone is not enough — athlete must enter matching email + OTP.",
                    "El enlace por sí solo no activa la cuenta: requiere correo + código."
                  )}
                </p>
              </div>

              <div className="space-y-2">
                <Button
                  type="button"
                  onClick={() =>
                    copyText(
                      isEs ? issuedInvite.whatsappMessageEs : issuedInvite.whatsappMessageEn,
                      "whatsapp"
                    )
                  }
                  className="w-full min-h-[48px] rounded-xl bg-[#00b954] hover:bg-[#00a64b] text-[#002109] font-extrabold text-sm cursor-pointer"
                >
                  {copiedKey === "whatsapp" ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                      {tx("WhatsApp Invitation Copied!", "¡Invitación para WhatsApp Copiada!")}
                    </>
                  ) : (
                    <>
                      <MessageCircle className="w-4 h-4 mr-2" />
                      {tx("Copy WhatsApp Invitation", "Copiar Invitación WhatsApp")}
                    </>
                  )}
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    setEmailNotice(
                      emailConfigured
                        ? tx("Email dispatch queued cleanly.", "Envío por correo en cola.")
                        : tx(
                            "SMTP / Resend API key not added yet — share the copied WhatsApp invitation directly with your athlete.",
                            "Falta configurar Resend / SMTP: usa 'Copiar Invitación WhatsApp' para enviárselo directo a tu atleta."
                          )
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <Mail className="w-4 h-4 mr-2 text-muted-foreground" />
                  {tx("Send Invitation by Email", "Enviar Invitación por Correo")}
                </Button>
              </div>

              {emailNotice && (
                <div className="p-2.5 rounded-lg bg-brand/10 border border-brand/20 text-brand text-[11px]">
                  {emailNotice}
                </div>
              )}

              <Button
                type="button"
                variant="ghost"
                onClick={() => setIssuedInvite(null)}
                className="w-full text-xs text-muted-foreground cursor-pointer"
              >
                {tx("Invite Another Athlete", "Invitar a Otro Atleta")}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
