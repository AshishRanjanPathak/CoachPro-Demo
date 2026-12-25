"use client";

import React, { useState, useRef, useEffect } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import {
  parseBonoboNaturalLanguage,
  BonoboNlpResult,
  ParsedWorkoutExercise,
  ParsedInjuryTriage,
  ParsedProfileUpdate,
} from "@/lib/bonoboNlp";
import { mergeExerciseCatalog } from "@/lib/exercises";
import { AthleteProfile } from "@/types";
import { loadCompanionState, saveCompanionState, addCompanionXp, recordGrantedXpForSets, resolveDisplayStage, CompanionState, CompanionMode } from "@/lib/companion";
import { useLanguage } from "@/lib/i18n";
import { soundController } from "@/lib/audio";
import { speechController } from "@/lib/speech";
import {
  getDailyAiUsage,
  incrementDailyAiUsage,
  purgeLegacyClientApiKey,
  syncDailyAiUsageRemaining,
  DailyAiUsage
} from "@/lib/aiQuota";
import { BonoboAvatar } from "./BonoboAvatar";
import { Card, CardHeader, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Mic,
  Send,
  CheckCircle2,
  AlertTriangle,
  Dumbbell,
  Sliders,
  Volume2,
  VolumeX,
  ChevronDown,
  Info,
  ShieldCheck,
  Sparkles,
  Loader2,
  UserCheck
} from "lucide-react";

interface MessageItem {
  id: string;
  sender: "user" | "bonobo";
  text: string;
  nlpResult?: BonoboNlpResult;
  confirmed?: boolean;
  rejected?: boolean;
  timestamp: string;
  source?: "gemini_api" | "local_nlp" | "guardrail_intercept";
}

function getBonoboChatCacheKey(userId?: string): string {
  return `coachpro_bonobo_chat_${userId || "default"}`;
}

function loadLocalBonoboChat(userId?: string): MessageItem[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(getBonoboChatCacheKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalBonoboChat(userId: string | undefined, items: MessageItem[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getBonoboChatCacheKey(userId), JSON.stringify(items.slice(-60)));
  } catch {
    // Ignore storage quota errors
  }
}

export function BonoboAssistantSheet({ onClose }: { onClose?: () => void }) {
  const {
    state,
    isAuthenticated,
    addWorkoutSets,
    addCheckIn,
    updateAthleteProfile,
    updateUserProfile,
    currentUser,
  } = useAuth();
  const { locale, tx } = useLanguage();
  const [companion, setCompanion] = useState<CompanionState>(loadCompanionState);
  const [inputText, setInputText] = useState("");
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isVoiceMuted, setIsVoiceMuted] = useState<boolean>(() => speechController.isMuted());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmingMsgId, setConfirmingMsgId] = useState<string | null>(null);
  const [showKeyModal, setShowKeyModal] = useState(false);
  const [aiUsage, setAiUsage] = useState<DailyAiUsage>(() => getDailyAiUsage(currentUser?.id));
  const [prevUsageUserId, setPrevUsageUserId] = useState(currentUser?.id);
  if (prevUsageUserId !== currentUser?.id) {
    setPrevUsageUserId(currentUser?.id);
    setAiUsage(getDailyAiUsage(currentUser?.id));
  }

  const buildWelcomeMessage = (): MessageItem => ({
    id: "welcome",
    sender: "bonobo",
    text:
      locale === "es"
        ? "¡Buenas! Soy Bonobo 🦍 Cuéntame tus series tras entrenar, actualiza tu perfil ('tengo 30 años, peso 78kg, mido 180cm'), reporta molestias o pídeme ayuda."
        : "Yo! I'm Bonobo 🦍 Tell me what you lifted, update your profile ('I am 30 years old, weight 78kg, height 180cm'), report soreness, or ask for help anytime.",
    timestamp: locale === "es" ? "Ahora" : "Just now",
  });

  const [messages, setMessages] = useState<MessageItem[]>(() => {
    const cached = loadLocalBonoboChat(currentUser?.id);
    return cached ?? [buildWelcomeMessage()];
  });
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const prevMessageCountRef = useRef<number>(messages.length);

  // Sync cached chat & quota cleanly when user identity changes
  useEffect(() => {
    const cached = loadLocalBonoboChat(currentUser?.id);
    if (cached && cached.length > 0) {
      setMessages(cached);
    } else {
      setMessages([buildWelcomeMessage()]);
    }
    setAiUsage(getDailyAiUsage(currentUser?.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  // Persist local cache only once real conversation turns exist (never clobber cache with initial welcome)
  useEffect(() => {
    if (messages.some((m) => m.id !== "welcome")) {
      saveLocalBonoboChat(currentUser?.id, messages);
    }
  }, [currentUser?.id, messages]);

  // Hydrate persisted Bonobo AI chat history & server daily quota
  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    fetch("/api/companion/chat", { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        if (!active || !res.ok) return;
        const json = await res.json();
        const serverMsgs = json?.data?.messages;
        const serverQuota = json?.data?.quota;
        if (serverQuota && typeof serverQuota.remaining === "number") {
          setAiUsage(syncDailyAiUsageRemaining(currentUser?.id, serverQuota.remaining));
        }
        if (Array.isArray(serverMsgs) && serverMsgs.length > 0) {
          const formatted: MessageItem[] = serverMsgs.map(
            (m: {
              id: string;
              sender: "user" | "bonobo";
              text: string;
              nlpResult?: BonoboNlpResult | null;
              confirmed?: boolean;
              rejected?: boolean;
              source?: "gemini_api" | "local_nlp" | "guardrail_intercept";
              timestamp: string;
            }) => ({
              id: m.id,
              sender: m.sender,
              text: m.text,
              nlpResult: m.nlpResult || undefined,
              confirmed: Boolean(m.confirmed),
              rejected: Boolean(m.rejected),
              source: m.source,
              timestamp: new Date(m.timestamp).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              }),
            })
          );
          const nextMessages = [
            {
              ...buildWelcomeMessage(),
              timestamp: locale === "es" ? "Anterior" : "Previous",
            },
            ...formatted,
          ];
          setMessages(nextMessages);
          saveLocalBonoboChat(currentUser?.id, nextMessages);
        }
      })
      .catch(() => {
        // Retain local cache when offline
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, currentUser?.id]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    if (messages.length > prevMessageCountRef.current) {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    }
    prevMessageCountRef.current = messages.length;
  }, [messages.length]);

  // Wipe any legacy browser-stored API keys on mount
  useEffect(() => {
    purgeLegacyClientApiKey();
  }, []);

  // Track speech synthesis speaking states and keep companion gear in sync
  useEffect(() => {
    const handleCompanionUpdated = (e: Event) => {
      const custom = e as CustomEvent<CompanionState>;
      if (custom.detail) setCompanion(custom.detail);
    };
    window.addEventListener("coachpro_bonobo_updated", handleCompanionUpdated);

    speechController.setSpeakingListener(speaking => {
      setIsSpeaking(speaking);
    });
    return () => {
      window.removeEventListener("coachpro_bonobo_updated", handleCompanionUpdated);
      speechController.stopSpeaking();
      speechController.stopListening();
    };
  }, []);

  // Toggle Pro Minimalist vs Gamified Mode
  const toggleMode = () => {
    soundController.playPop();
    const nextMode: CompanionMode = companion.mode === "gamified" ? "pro_minimalist" : "gamified";
    const updated = { ...companion, mode: nextMode };
    setCompanion(updated);
    saveCompanionState(updated);
  };

  // Toggle Voice TTS Mute
  const toggleVoiceMute = () => {
    soundController.playPop();
    const muted = speechController.toggleMute();
    setIsVoiceMuted(muted);
  };

  // Send message to Gemini AI (or fallback to local NLP)
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputText).trim();
    if (!text || isSubmitting) return;

    soundController.playPop();
    const userMsg: MessageItem = {
      id: `usr-${Date.now()}`,
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    };

    setMessages(prev => [...prev, userMsg]);
    setInputText("");
    setIsSubmitting(true);

    try {
      // Local fallback parser ready for immediate resilience (uses merged 708-exercise catalog)
      const fullCatalog = mergeExerciseCatalog(state.exercises);
      const localNlp = parseBonoboNaturalLanguage(text, fullCatalog, locale);

      // Check daily rate limit before dispatching
      const currentQuota = getDailyAiUsage(currentUser?.id);

      if (!currentQuota.canMakeRequest) {
        const rateLimitReply = `You've used all ${currentQuota.limit} daily AI queries! Great training session today. Rest up and we'll chat again tomorrow at reset. 🍌`;
        const limitMsg: MessageItem = {
          id: `bnb-${Date.now()}`,
          sender: "bonobo",
          text: rateLimitReply,
          nlpResult: localNlp,
          confirmed: false,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          source: "local_nlp"
        };
        setMessages(prev => [...prev, limitMsg]);
        if (!isVoiceMuted) {
          speechController.speak(rateLimitReply);
        }
        setIsSubmitting(false);
        return;
      }

      // Prepare request payload
      const chatHistory = messages.slice(-5).map(m => ({
        role: (m.sender === "user" ? "user" : "model") as "user" | "model",
        text: m.text
      }));

      const response = await fetch("/api/companion/chat", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: text,
          locale,
          history: chatHistory,
        })
      });

      if (response.ok) {
        const data = await response.json();
        const payload = data.data || data;

        const nextUsage =
          typeof payload?.quota?.remaining === "number"
            ? syncDailyAiUsageRemaining(currentUser?.id, payload.quota.remaining)
            : incrementDailyAiUsage(currentUser?.id);
        setAiUsage(nextUsage);

        const bonoboMsg: MessageItem = {
          id: payload.replyMessageId || `bnb-${Date.now()}`,
          sender: "bonobo",
          text: payload.reply || localNlp.chatResponse || localNlp.summary,
          nlpResult: payload.structuredAction || localNlp,
          confirmed: false,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          source: payload.source
        };

        setMessages((prev) => {
          const updated = [
            ...prev.map((m) =>
              m.id === userMsg.id && payload.userMessageId
                ? { ...m, id: payload.userMessageId }
                : m
            ),
            bonoboMsg,
          ];
          saveLocalBonoboChat(currentUser?.id, updated);
          return updated;
        });

        // Speak aloud if voice is unmuted
        if (!isVoiceMuted && payload.reply) {
          speechController.speak(payload.reply);
        }

        // Adjust Bonobo Mood
        if (payload.intent === "workout_log") {
          setCompanion(prev => ({ ...prev, mood: "focused" }));
        } else if (payload.intent === "recovery_report") {
          setCompanion(prev => ({ ...prev, mood: "caring" }));
        } else if (payload.intent === "out_of_context") {
          setCompanion(prev => ({ ...prev, mood: "content" }));
        }
      } else {
        const errJson = await response.json().catch(() => null);
        const serverErrMsg = errJson?.error?.message;
        if (response.status === 429) {
          setAiUsage(syncDailyAiUsageRemaining(currentUser?.id, 0));
        }
        const errorReply =
          response.status === 401
            ? tx(
                "Your session expired. Please sign in again so your AI chats save.",
                "Tu sesión caducó. Vuelve a iniciar sesión para guardar tus chats."
              )
            : response.status === 429
              ? serverErrMsg ||
                tx(
                  "Daily AI limit reached (15/15). Rest up and we'll continue tomorrow!",
                  "Límite diario de IA alcanzado (15/15). ¡Seguimos mañana!"
                )
              : serverErrMsg ||
                tx(
                  "Could not save that message to the server right now. Nothing was counted against your daily limit — please try again.",
                  "No se pudo guardar ese mensaje en el servidor ahora mismo. No consumió tu límite diario — inténtalo de nuevo."
                );

        const noticeMsg: MessageItem = {
          id: `bnb-err-${Date.now()}`,
          sender: "bonobo",
          text: errorReply,
          confirmed: false,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          source: "guardrail_intercept",
        };
        setMessages((prev) => [...prev, noticeMsg]);
      }
    } catch {
      // Offline / Network error fallback (visibly labeled as local offline)
      const fallbackNlp = parseBonoboNaturalLanguage(text, mergeExerciseCatalog(state.exercises), locale);
      const offlinePrefix =
        locale === "es"
          ? "[Sin conexión · No guardado en servidor] "
          : "[Offline mode · Not synced] ";
      const fallbackMsg: MessageItem = {
        id: `bnb-${Date.now()}`,
        sender: "bonobo",
        text: `${offlinePrefix}${fallbackNlp.chatResponse || fallbackNlp.summary}`,
        nlpResult: fallbackNlp,
        confirmed: false,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        source: "local_nlp"
      };
      setMessages(prev => [...prev, fallbackMsg]);
      if (!isVoiceMuted) {
        speechController.speak(fallbackMsg.text);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const syncAiCardStatus = (messageId: string, patch: { confirmed?: boolean; rejected?: boolean }) => {
    if (!isAuthenticated || messageId.startsWith("bnb-") || messageId === "welcome") return;
    void fetch("/api/companion/chat", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ messageId, ...patch }),
    }).catch(() => {
      // Retain local status offline
    });
  };

  const handleUpdateParsedReps = (msgId: string, exId: string, nextReps: string) => {
    const clean = nextReps.replace(/[^0-9-]/g, "");
    setMessages((prev) => {
      const next = prev.map((m) => {
        if (m.id !== msgId || !m.nlpResult?.workoutData) return m;
        return {
          ...m,
          nlpResult: {
            ...m.nlpResult,
            workoutData: {
              ...m.nlpResult.workoutData,
              exercises: m.nlpResult.workoutData.exercises.map((ex) =>
                ex.id === exId ? { ...ex, reps: clean } : ex
              ),
            },
          },
        };
      });
      saveLocalBonoboChat(currentUser?.id, next);
      return next;
    });
  };

  // Athlete Confirms Workout Logging
  const handleConfirmWorkout = (msgId: string, exercises: ParsedWorkoutExercise[]) => {
    const hasMissingReps = exercises.some((ex) => {
      const parsed = parseInt(String(ex.reps ?? "").trim(), 10);
      return !Number.isFinite(parsed) || parsed <= 0;
    });
    if (hasMissingReps) {
      return;
    }

    soundController.playLevelUp();

    const setsToCreate = exercises.flatMap((ex) => {
      const items = [];
      const numSets = ex.sets || 3;
      const parsedReps = parseInt(String(ex.reps).trim(), 10);
      for (let i = 1; i <= numSets; i++) {
        items.push({
          exerciseId: ex.exerciseId,
          exerciseName: ex.exerciseName,
          setNumber: i,
          completedWeightKg: ex.weightKg || 0,
          completedReps: parsedReps,
          rpe: 8,
        });
      }
      return items;
    });

    const createdIds = addWorkoutSets(setsToCreate);

    if (companion.mode === "gamified") {
      const xpGain = setsToCreate.length * 25;
      addCompanionXp(xpGain, "Completed workout sets");
      recordGrantedXpForSets(createdIds, xpGain);
    }

    setMessages((prev) => {
      const next = prev.map((m) => (m.id === msgId ? { ...m, confirmed: true } : m));
      saveLocalBonoboChat(currentUser?.id, next);
      return next;
    });
    syncAiCardStatus(msgId, { confirmed: true });
  };

  // Athlete Confirms Injury / Recovery Triage
  const handleConfirmInjury = (msgId: string, triage: ParsedInjuryTriage) => {
    soundController.playPop();

    const isActualInjury = triage.hasInjury !== false;
    addCheckIn({
      readinessScore: triage.readinessScore,
      sorenessScore: triage.sorenessScore,
      fatigueLevel: triage.fatigueLevel,
      sleepHours: triage.sleepHours || 7,
      hasInjury: isActualInjury,
      ...(isActualInjury
        ? {
            injuryLocation: triage.location,
            injurySeverity: triage.severity,
            injuryNotes: triage.details,
          }
        : {}),
      notes: `Reported via Bonobo AI: ${triage.details}`
    });

    setMessages((prev) => {
      const next = prev.map((m) => (m.id === msgId ? { ...m, confirmed: true } : m));
      saveLocalBonoboChat(currentUser?.id, next);
      return next;
    });
    syncAiCardStatus(msgId, { confirmed: true });
  };

  // Athlete Confirms Natural-Language Profile & Biometric Update
  const handleConfirmProfileUpdate = async (msgId: string, profile: ParsedProfileUpdate) => {
    if (!currentUser?.id || confirmingMsgId === msgId) return;
    setConfirmingMsgId(msgId);
    soundController.playLevelUp();

    try {
      const athleteUpdates: Partial<AthleteProfile> = {};
      if (profile.age !== undefined) athleteUpdates.age = profile.age;
      if (profile.weightKg !== undefined) athleteUpdates.weightKg = profile.weightKg;
      if (profile.heightCm !== undefined) athleteUpdates.heightCm = profile.heightCm;
      if (profile.trainingGoal) athleteUpdates.trainingGoal = profile.trainingGoal;

      const matchedAthlete = state.athletes.find(
        (ath) =>
          ath.id === currentUser.id ||
          ath.email.toLowerCase() === currentUser.email.toLowerCase()
      );

      let savedOk = true;
      if (Object.keys(athleteUpdates).length > 0 && (matchedAthlete || currentUser.role === "athlete")) {
        savedOk = await updateAthleteProfile(matchedAthlete?.id || currentUser.id, athleteUpdates);
      }

      if (profile.name) {
        updateUserProfile(currentUser.id, { name: profile.name });
      }

      if (savedOk) {
        setMessages((prev) => {
          const updated = [
            ...prev.map((m) => (m.id === msgId ? { ...m, confirmed: true } : m)),
            {
              id: `bnb-prof-ok-${Date.now()}`,
              sender: "bonobo" as const,
              text: tx(
                "Profile details saved & synced with CoachPRO! ✅",
                "¡Datos del perfil guardados y sincronizados con CoachPRO! ✅"
              ),
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
              source: "local_nlp" as const,
            },
          ];
          saveLocalBonoboChat(currentUser?.id, updated);
          return updated;
        });
        syncAiCardStatus(msgId, { confirmed: true });
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `bnb-prof-err-${Date.now()}`,
            sender: "bonobo",
            text: tx(
              "Could not save profile changes to the server right now. Check your connection and try confirming again.",
              "No se pudieron guardar los cambios de perfil ahora. Revisa tu conexión e inténtalo de nuevo."
            ),
            timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            source: "guardrail_intercept",
          },
        ]);
      }
    } finally {
      setConfirmingMsgId(null);
    }
  };

  // Discard parsed card
  const handleRejectCard = (msgId: string) => {
    soundController.playPop();
    setMessages((prev) => {
      const next = prev.map((m) => (m.id === msgId ? { ...m, rejected: true } : m));
      saveLocalBonoboChat(currentUser?.id, next);
      return next;
    });
    syncAiCardStatus(msgId, { rejected: true });
  };

  // Seamless Hands-Free Voice Input Toggle
  const handleVoiceToggle = () => {
    if (isListening) {
      speechController.stopListening();
      setIsListening(false);
      return;
    }

    soundController.playPop();
    setIsListening(true);

    const started = speechController.startListening(
      (transcript, isFinal) => {
        setInputText(transcript);
        if (isFinal) {
          setIsListening(false);
          handleSendMessage(transcript);
        }
      },
      (error) => {
        console.warn("[Voice] Error:", error);
        setIsListening(false);
      },
      () => {
        setIsListening(false);
      }
    );

    if (!started) {
      setIsListening(false);
    }
  };

  return (
    <div className="flex flex-col h-[75dvh] max-h-[800px] w-full bg-card rounded-t-2xl border-t border-border shadow-xl overflow-hidden animate-in fade-in slide-in-from-bottom-3 duration-200 ease-[var(--ease-drawer)]">
      {/* Mobile Sheet Handle */}
      <div className="sm:hidden sheet-handle drag-handle shrink-0" aria-hidden="true" />
      {/* Drawer Header */}
      <div className="px-3.5 py-3 border-b border-border bg-card flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {companion.mode === "gamified" && (
            <div className={`w-10 h-10 rounded-xl overflow-hidden flex items-center justify-center shrink-0 transition-transform duration-150 ease-[var(--ease-out)] ${
              isSpeaking ? "ring-2 ring-brand ring-offset-1" : ""
            }`}>
              <BonoboAvatar
                stage={resolveDisplayStage(companion)}
                level={companion.level}
                mood={companion.mood}
                headwear={companion.equippedHeadwear}
                prop={companion.equippedProp}
                size={40}
              />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-xs sm:text-sm text-foreground flex items-center gap-1.5 truncate">
                <span>{companion.mode === "gamified" ? "Bonobo AI" : "Bonobo Copilot"}</span>
                {isSpeaking && (
                  <span className="flex items-center gap-1 text-brand text-[10px] font-medium shrink-0">
                    <Sparkles className="w-3 h-3" />
                    <span>Speaking</span>
                  </span>
                )}
              </h3>
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-mono shrink-0">
                {companion.mode === "gamified" ? `Lv. ${companion.level}` : "Pro"}
              </Badge>
            </div>
            
            {/* Daily Limit Tracker */}
            <div className="flex items-center gap-1.5 mt-0.5 tabular-nums">
              <span className="text-[10px] text-muted-foreground">
                <strong className={aiUsage.remaining <= 3 ? "text-warning" : "text-brand"}>{aiUsage.remaining}</strong>/{aiUsage.limit} daily
              </span>
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-1">
          {/* Voice Mute / Unmute Toggle */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={toggleVoiceMute}
            className={`h-8 w-8 p-0 rounded-lg ${isVoiceMuted ? "text-muted-foreground" : "text-brand"}`}
            title={isVoiceMuted ? "Unmute Bonobo speech" : "Mute Bonobo speech"}
          >
            {isVoiceMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </Button>

          {/* Server AI Security Status Toggle */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setShowKeyModal((prev) => !prev)}
            className="h-8 w-8 p-0 rounded-lg text-success"
            title={tx("Server-side AI & Privacy Info", "Seguridad e IA en Servidor")}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
          </Button>

          {/* Mode Switch */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={toggleMode}
            className="text-[10px] h-8 px-2 font-semibold text-muted-foreground hover:text-foreground hidden sm:flex"
            title="Toggle between Pro Minimalist and Gamified Mode"
          >
            <Sliders className="w-3.5 h-3.5 mr-1" />
            <span>{companion.mode === "gamified" ? "Pro Mode" : "Game Mode"}</span>
          </Button>

          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="h-8 w-8 p-0 rounded-full text-muted-foreground hover:text-foreground ml-1"
            >
              <ChevronDown className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Server AI & Privacy Notice Drawer */}
      {showKeyModal && (
        <div className="p-3 bg-secondary/80 border-b border-border text-xs space-y-1.5 animate-in fade-in duration-150">
          <div className="flex items-center justify-between">
            <span className="font-bold text-foreground flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-success" />
              <span>{tx("Server-Managed AI & Privacy", "IA Protegida en Servidor")}</span>
            </span>
            <button
              type="button"
              onClick={() => setShowKeyModal(false)}
              className="text-[10px] text-muted-foreground hover:text-foreground"
            >
              {tx("Close", "Cerrar")}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            {tx(
              "All Gemini API credentials stay encrypted strictly on our EU server, requests are capped at 15/day per verified account, and your name, email, and clinical records are never sent to external AI models.",
              "Todas las claves de Gemini se protegen exclusivamente en nuestro servidor UE, las consultas están limitadas a 15/día por cuenta y nunca se envía tu nombre, correo ni historial médico a modelos externos."
            )}
          </p>
        </div>
      )}

      {/* Chat Messages Stream */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto overscroll-y-contain p-4 space-y-3 no-scrollbar"
      >
        {messages.map(msg => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.sender === "user" ? "items-end" : "items-start"}`}
          >
            <div
              className={`max-w-[88%] sm:max-w-[80%] rounded-2xl p-3 text-xs leading-relaxed ${
                msg.sender === "user"
                  ? "bg-primary text-primary-foreground rounded-br-xs shadow-xs"
                  : "bg-secondary/70 text-foreground border border-border/80 rounded-bl-xs"
              }`}
            >
              <p>{msg.text}</p>
              {msg.source === "gemini_api" && (
                <span className="block text-[9px] text-brand/80 mt-1 font-mono">
                  ✦ Powered by Gemini AI
                </span>
              )}
            </div>

            {/* INTERACTIVE WORKOUT CONFIRMATION CARD */}
            {msg.nlpResult?.intent === "workout_log" && msg.nlpResult.workoutData && !msg.rejected && (
              <div className="w-full max-w-[92%] sm:max-w-[85%] mt-2 animate-in fade-in zoom-in-95 duration-150">
                <Card className="border-border bg-card shadow-md rounded-2xl overflow-hidden">
                  <CardHeader className="p-3 bg-secondary/40 border-b border-border/70">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <Dumbbell className="w-4 h-4 text-brand" />
                        <span>Workout Sets Found</span>
                      </div>
                      <Badge variant="outline" className="text-[10px]">
                        {msg.nlpResult.workoutData.totalSets} Total Sets
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="p-3 space-y-2">
                    {msg.nlpResult.workoutData.exercises.map((ex) => {
                      const parsedReps = parseInt(String(ex.reps ?? "").trim(), 10);
                      const isMissingReps = !Number.isFinite(parsedReps) || parsedReps <= 0;
                      return (
                        <div
                          key={ex.id}
                          className="p-2.5 rounded-xl bg-secondary/30 border border-border/60 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-foreground block truncate">{ex.exerciseName}</span>
                            <span className="text-[10px] text-muted-foreground">
                              Prescription match: {ex.matchedFrom}
                            </span>
                          </div>
                          <div className="text-right font-mono font-bold text-xs text-foreground shrink-0">
                            {!msg.confirmed ? (
                              <label className="inline-flex items-center gap-1.5">
                                <span>{ex.sets} sets ×</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={String(ex.reps ?? "")}
                                  onChange={(e) => handleUpdateParsedReps(msg.id, ex.id, e.target.value)}
                                  placeholder="reps"
                                  aria-label={`Reps for ${ex.exerciseName}`}
                                  className={`w-14 h-7 px-1.5 rounded-md bg-background border text-center text-xs font-mono text-foreground focus:outline-none focus:ring-1 ${
                                    isMissingReps
                                      ? "border-amber-500/80 focus:ring-amber-500"
                                      : "border-border focus:ring-brand"
                                  }`}
                                />
                              </label>
                            ) : (
                              <span>
                                {ex.sets} sets × {ex.reps} reps
                              </span>
                            )}
                            {ex.weightKg > 0 && <span className="text-brand block">@ {ex.weightKg} kg</span>}
                          </div>
                        </div>
                      );
                    })}

                    <p className="text-[11px] text-muted-foreground flex items-center gap-1 pt-1">
                      <Info className="w-3 h-3 text-brand" />
                      {msg.nlpResult.workoutData.exercises.some((ex) => {
                        const parsed = parseInt(String(ex.reps ?? "").trim(), 10);
                        return !Number.isFinite(parsed) || parsed <= 0;
                      })
                        ? "Enter reps for every exercise before confirming."
                        : "Check the sets above, then tap Confirm to save them."}
                    </p>
                  </CardContent>

                  <CardFooter className="p-3 bg-secondary/30 border-t border-border/70 flex items-center justify-between">
                    {msg.confirmed ? (
                      <div className="flex items-center gap-1.5 text-xs text-success font-bold">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Sets Logged &amp; Verified!</span>
                      </div>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRejectCard(msg.id)}
                          className="text-xs text-muted-foreground hover:text-foreground"
                        >
                          Discard
                        </Button>

                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          disabled={msg.nlpResult!.workoutData!.exercises.some((ex) => {
                            const parsed = parseInt(String(ex.reps ?? "").trim(), 10);
                            return !Number.isFinite(parsed) || parsed <= 0;
                          })}
                          onClick={() =>
                            handleConfirmWorkout(msg.id, msg.nlpResult!.workoutData!.exercises)
                          }
                          className="text-xs font-bold gap-1.5 min-h-[38px] px-4 cursor-pointer shadow-xs disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirm &amp; Log to Workout</span>
                        </Button>
                      </>
                    )}
                  </CardFooter>
                </Card>
              </div>
            )}

            {/* INTERACTIVE PROFILE & BIOMETRICS CONFIRMATION CARD */}
            {msg.nlpResult?.intent === "profile_update" && msg.nlpResult.profileData && !msg.rejected && (
              <div className="w-full max-w-[92%] sm:max-w-[85%] mt-2 animate-in fade-in zoom-in-95 duration-150">
                <Card className="border-brand/40 bg-card shadow-md rounded-2xl overflow-hidden">
                  <CardHeader className="p-3 bg-brand/10 border-b border-brand/20">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <UserCheck className="w-4 h-4 text-brand shrink-0" />
                        <span>{tx("Profile Update Ready", "Actualización de Perfil Lista")}</span>
                      </div>
                      <Badge variant="outline" className="text-[10px]">
                        {tx("Confirm to save", "Confirma para guardar")}
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="p-3 space-y-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-secondary/30 border border-border/60 space-y-1.5">
                      {msg.nlpResult.profileData.name && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{tx("Name:", "Nombre:")}</span>
                          <strong className="text-foreground text-right">{msg.nlpResult.profileData.name}</strong>
                        </div>
                      )}
                      {msg.nlpResult.profileData.age !== undefined && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{tx("Age:", "Edad:")}</span>
                          <strong className="text-foreground">
                            {msg.nlpResult.profileData.age} {tx("yrs", "años")}
                          </strong>
                        </div>
                      )}
                      {msg.nlpResult.profileData.weightKg !== undefined && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{tx("Weight:", "Peso:")}</span>
                          <strong className="text-foreground">{msg.nlpResult.profileData.weightKg} kg</strong>
                        </div>
                      )}
                      {msg.nlpResult.profileData.heightCm !== undefined && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground">{tx("Height:", "Altura:")}</span>
                          <strong className="text-foreground">{msg.nlpResult.profileData.heightCm} cm</strong>
                        </div>
                      )}
                      {msg.nlpResult.profileData.trainingGoal && (
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground shrink-0">{tx("Goal:", "Objetivo:")}</span>
                          <strong className="text-foreground text-right">{msg.nlpResult.profileData.trainingGoal}</strong>
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-muted-foreground flex items-center gap-1 pt-0.5">
                      <Info className="w-3 h-3 text-brand shrink-0" />
                      <span>
                        {tx(
                          "Verify the extracted values above before updating your profile.",
                          "Verifica los valores detectados antes de actualizar tu perfil."
                        )}
                      </span>
                    </p>
                  </CardContent>

                  <CardFooter className="p-3 bg-secondary/30 border-t border-border/70 flex items-center justify-between">
                    {msg.confirmed ? (
                      <div className="flex items-center gap-1.5 text-xs text-success font-bold">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{tx("Profile Updated & Saved!", "¡Perfil Actualizado!")}</span>
                      </div>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRejectCard(msg.id)}
                          disabled={confirmingMsgId === msg.id}
                          className="text-xs text-muted-foreground hover:text-foreground min-h-[38px]"
                        >
                          {tx("Discard", "Descartar")}
                        </Button>

                        <Button
                          type="button"
                          variant="default"
                          size="sm"
                          onClick={() =>
                            handleConfirmProfileUpdate(msg.id, msg.nlpResult!.profileData!)
                          }
                          disabled={confirmingMsgId === msg.id}
                          className="text-xs font-bold gap-1.5 min-h-[38px] px-4 cursor-pointer shadow-xs"
                        >
                          {confirmingMsgId === msg.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          )}
                          <span>{tx("Confirm & Save Profile", "Confirmar y Guardar")}</span>
                        </Button>
                      </>
                    )}
                  </CardFooter>
                </Card>
              </div>
            )}

            {/* INTERACTIVE INJURY & RECOVERY TRIAGE CARD */}
            {msg.nlpResult?.intent === "injury_report" && msg.nlpResult.injuryData && !msg.rejected && (
              <div className="w-full max-w-[92%] sm:max-w-[85%] mt-2 animate-in fade-in zoom-in-95 duration-150">
                <Card
                  className={`bg-card shadow-md rounded-2xl overflow-hidden ${
                    msg.nlpResult.injuryData.hasInjury === false
                      ? "border-amber-500/35"
                      : "border-destructive/30"
                  }`}
                >
                  <CardHeader
                    className={`p-3 border-b ${
                      msg.nlpResult.injuryData.hasInjury === false
                        ? "bg-amber-500/10 border-amber-500/20"
                        : "bg-destructive/10 border-destructive/20"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div
                        className={`flex items-center gap-1.5 text-xs font-bold ${
                          msg.nlpResult.injuryData.hasInjury === false
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-destructive"
                        }`}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>
                          {msg.nlpResult.injuryData.hasInjury === false
                            ? tx("Recovery Check-In", "Chequeo de Recuperación")
                            : tx("Recovery Alert", "Alerta de Lesión / Molestia")}
                        </span>
                      </div>
                      <Badge
                        variant={msg.nlpResult.injuryData.hasInjury === false ? "outline" : "destructive"}
                        className="capitalize text-[10px]"
                      >
                        {msg.nlpResult.injuryData.severity}
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="p-3 space-y-2">
                    <div className="p-2.5 rounded-xl bg-destructive/5 border border-destructive/20 space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{tx("Focus:", "Zona / Estado:")}</span>
                        <strong className="text-foreground">{msg.nlpResult.injuryData.location}</strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">{tx("Fatigue:", "Fatiga:")}</span>
                        <strong className="text-foreground capitalize">
                          {msg.nlpResult.injuryData.fatigueLevel}
                        </strong>
                      </div>
                      {msg.nlpResult.injuryData.sleepHours && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{tx("Sleep Reported:", "Sueño:")}</span>
                          <strong className="text-foreground">
                            {msg.nlpResult.injuryData.sleepHours} hrs
                          </strong>
                        </div>
                      )}
                    </div>

                    <p className="text-[11px] text-muted-foreground font-medium">
                      {msg.nlpResult.injuryData.clinicalAlert}
                    </p>
                  </CardContent>

                  <CardFooter className="p-3 bg-secondary/30 border-t border-border/70 flex items-center justify-between">
                    {msg.confirmed ? (
                      <div className="flex items-center gap-1.5 text-xs text-success font-bold">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {msg.nlpResult.injuryData.hasInjury === false
                            ? tx("Recovery Check-In Saved!", "¡Chequeo Guardado!")
                            : tx("Escalated to Coach Review", "Enviado a Revisión del Coach")}
                        </span>
                      </div>
                    ) : (
                      <>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRejectCard(msg.id)}
                          className="text-xs text-muted-foreground hover:text-foreground min-h-[38px]"
                        >
                          {tx("Cancel", "Cancelar")}
                        </Button>

                        <Button
                          type="button"
                          variant={msg.nlpResult.injuryData.hasInjury === false ? "default" : "destructive"}
                          size="sm"
                          onClick={() =>
                            handleConfirmInjury(msg.id, msg.nlpResult!.injuryData!)
                          }
                          className="text-xs font-bold gap-1.5 min-h-[38px] px-4 cursor-pointer shadow-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {msg.nlpResult.injuryData.hasInjury === false
                              ? tx("Confirm & Save Check-In", "Confirmar Chequeo")
                              : tx("Confirm & Alert Coach", "Confirmar y Avisar Coach")}
                          </span>
                        </Button>
                      </>
                    )}
                  </CardFooter>
                </Card>
              </div>
            )}

            <span className="text-[10px] text-muted-foreground px-1 mt-0.5">{msg.timestamp}</span>
          </div>
        ))}
      </div>

      {/* 1-Tap Quick Action Prompt Chips */}
      <div className="px-3 pt-2 pb-1 border-t border-border/60 bg-secondary/20 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
        <button
          type="button"
          onClick={() => handleSendMessage(tx("I need help", "Necesito ayuda"))}
          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-secondary whitespace-nowrap cursor-pointer transition-colors"
        >
          {tx("❓ Help", "❓ Ayuda")}
        </button>
        <button
          type="button"
          onClick={() =>
            handleSendMessage(
              tx(
                "I am 28 years old, weight 75kg, height 178cm",
                "Tengo 28 años, peso 75kg, mido 178cm"
              )
            )
          }
          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-brand/35 text-brand bg-brand/5 hover:bg-brand/10 whitespace-nowrap cursor-pointer transition-colors"
        >
          {tx("🪪 Update profile", "🪪 Editar perfil")}
        </button>
        <button
          type="button"
          onClick={() => handleSendMessage(tx("Did 4 sets of barbell squats 140kg for 5 reps", "Hice 4 series sentadillas 140kg x 5 reps"))}
          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-secondary whitespace-nowrap cursor-pointer transition-colors"
        >
          {tx("🏋️ Squats 140kg × 5", "🏋️ Sentadillas 140kg × 5")}
        </button>
        <button
          type="button"
          onClick={() => handleSendMessage(tx("Did 3 sets bench press 90kg for 8 reps", "Hice 3 series press banca 90kg x 8 reps"))}
          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-secondary whitespace-nowrap cursor-pointer transition-colors"
        >
          {tx("💪 Bench 90kg × 8", "💪 Banca 90kg × 8")}
        </button>
        <button
          type="button"
          onClick={() => handleSendMessage(tx("Sharp pain on my right knee after squats", "Dolor agudo en mi rodilla derecha tras sentadillas"))}
          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-destructive/30 text-destructive bg-destructive/5 hover:bg-destructive/10 whitespace-nowrap cursor-pointer transition-colors"
        >
          {tx("🩹 Knee pain report", "🩹 Aviso dolor rodilla")}
        </button>
        <button
          type="button"
          onClick={() => handleSendMessage(tx("Slept 5 hours feeling super fatigued", "Dormí 5 horas y me siento muy cansado"))}
          className="text-[11px] font-semibold px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-secondary whitespace-nowrap cursor-pointer transition-colors"
        >
          {tx("💤 5 hrs sleep / fatigue", "💤 5h sueño / fatiga")}
        </button>
      </div>

      {/* Voice & Text Input Bar */}
      <div className="p-3 border-t border-border bg-card flex items-center gap-2 shrink-0 pb-safe">
        <Button
          type="button"
          variant={isListening ? "destructive" : "outline"}
          size="sm"
          onClick={handleVoiceToggle}
          className={`h-11 w-11 p-0 rounded-xl shrink-0 cursor-pointer min-h-[44px] transition-[border-color,background-color,box-shadow,transform] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
            isListening ? "ring-4 ring-destructive/25" : "hover:border-brand"
          }`}
          title={isListening ? tx("Listening... tap to stop", "Escuchando... toca para parar") : tx("Speak to Bonobo (Hands-free voice)", "Hablar con Bonobo")}
        >
          <Mic className={`w-5 h-5 ${isListening ? "animate-pulse" : "text-foreground"}`} />
        </Button>

        <Input
          type="text"
          placeholder={
            isListening
              ? tx("Listening... speak now", "Escuchando... habla ahora")
              : tx("Ask about training, workouts, or recovery…", "Pregunta sobre entreno, series o recuperación…")
          }
          value={inputText}
          onChange={e => setInputText(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter" && !isSubmitting) handleSendMessage();
          }}
          disabled={isSubmitting}
          className="h-11 rounded-xl text-base sm:text-sm bg-secondary/50 border-border flex-1"
        />

        <Button
          type="button"
          variant="default"
          size="sm"
          onClick={() => handleSendMessage()}
          disabled={!inputText.trim() || isSubmitting}
          className="h-11 px-4 rounded-xl font-bold cursor-pointer shrink-0 min-h-[44px] shadow-xs"
        >
          {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </Button>
      </div>
    </div>
  );
}
