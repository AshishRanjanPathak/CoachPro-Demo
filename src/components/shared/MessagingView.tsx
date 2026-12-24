"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Send, MessageSquare, CheckCheck, ChevronLeft, ChevronDown, Trash2 } from "lucide-react";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import { useLanguage } from "@/lib/i18n";
import { buildCoachThreadSummaries, formatThreadPreview } from "@/lib/messagingUtils";

interface MessagingViewProps {
  initialRecipientId?: string;
}

const ATHLETE_QUICK_REPLIES_EN = [
  "Done! Survived today's session 🏋️",
  "Legs are officially jelly 🦵",
  "Do I have to log warmups too? 😅",
  "Quick exercise swap question 🤔",
];

const ATHLETE_QUICK_REPLIES_ES = [
  "¡Listo! Sobreviví al entreno 🏋️",
  "Las piernas son gelatina 🦵",
  "¿También registro el calentamiento? 😅",
  "Duda rápida sobre un ejercicio 🤔",
];

export function MessagingView({ initialRecipientId }: MessagingViewProps) {
  const { state, currentUser, sendMessage, deleteMessage, refreshMessages, markConversationAsRead } = useAuth();
  const { isEs, tx } = useLanguage();
  const [inputText, setInputText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const quickReplies = isEs ? ATHLETE_QUICK_REPLIES_ES : ATHLETE_QUICK_REPLIES_EN;

  useEffect(() => {
    void refreshMessages();
  }, [refreshMessages]);

  const isCoach = currentUser?.role === "coach";
  const coachThreads = useMemo(
    () =>
      isCoach
        ? buildCoachThreadSummaries(state.athletes || [], state.messages || [], currentUser?.id)
        : [],
    [isCoach, state.athletes, state.messages, currentUser?.id]
  );

  const defaultRecipient = isCoach
    ? (initialRecipientId || coachThreads[0]?.athlete.id || state.athletes[0]?.id || "usr-athlete-1")
    : "usr-coach-1";

  const [activeRecipientId, setActiveRecipientId] = useState<string>(defaultRecipient);
  const [mobileView, setMobileView] = useState<"list" | "chat">(
    initialRecipientId ? "chat" : "list"
  );

  // Active recipient info
  const activeRecipient = isCoach
    ? state.athletes.find(a => a.id === activeRecipientId) || coachThreads[0]?.athlete || state.athletes[0]
    : state.users.find(u => u.id === "usr-coach-1") || state.users[1] || state.users[0];

  const { isKeyboardVisible, keyboardHeight } = useKeyboardViewport();
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef<number>(0);
  const prevRecipientRef = useRef<string>(activeRecipientId);

  // Filter messages between currentUser and activeRecipient
  const conversationMessages = useMemo(
    () =>
      (state.messages || []).filter(
        (m) =>
          (m.senderId === currentUser?.id && m.recipientId === activeRecipientId) ||
          (m.senderId === activeRecipientId && m.recipientId === currentUser?.id)
      ),
    [state.messages, currentUser?.id, activeRecipientId]
  );

  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const [seenCountAtScroll, setSeenCountAtScroll] = useState(conversationMessages.length);
  const [trackedRecipient, setTrackedRecipient] = useState(activeRecipientId);
  if (trackedRecipient !== activeRecipientId) {
    setTrackedRecipient(activeRecipientId);
    setIsScrolledUp(false);
    setSeenCountAtScroll(conversationMessages.length);
  }

  const unreadBelowCount = isScrolledUp
    ? Math.max(0, conversationMessages.length - seenCountAtScroll)
    : 0;

  const handleMessagesScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const away = distanceFromBottom > 120;
    if (!away) {
      if (isScrolledUp) setIsScrolledUp(false);
      if (seenCountAtScroll !== conversationMessages.length) {
        setSeenCountAtScroll(conversationMessages.length);
      }
      return;
    }
    if (!isScrolledUp) {
      setIsScrolledUp(true);
      setSeenCountAtScroll(conversationMessages.length);
    }
  };

  const scrollToLatestMessages = () => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    }
    setIsScrolledUp(false);
    setSeenCountAtScroll(conversationMessages.length);
  };

  // Automatically clear unread badges in local state & Postgres once this thread is visible
  const hasUnreadInActiveThread = useMemo(
    () =>
      conversationMessages.some(
        (m) => !m.isRead && m.recipientId === currentUser?.id && m.senderId === activeRecipientId
      ),
    [conversationMessages, currentUser?.id, activeRecipientId]
  );

  useEffect(() => {
    if (!hasUnreadInActiveThread) return;
    if (isCoach && mobileView === "list" && typeof window !== "undefined" && window.innerWidth < 768) {
      return;
    }
    markConversationAsRead(activeRecipientId);
  }, [hasUnreadInActiveThread, activeRecipientId, isCoach, mobileView, markConversationAsRead]);

  // Scroll only the inner chat container when opening a thread or receiving/sending a new message.
  // Never use document-level scrollIntoView or run on scroll/viewport jitter, so scrolling up stays put.
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const recipientChanged = prevRecipientRef.current !== activeRecipientId;
    const messageCountIncreased = conversationMessages.length > prevCountRef.current;
    const lastMessage = conversationMessages[conversationMessages.length - 1];
    const sentByMe = lastMessage?.senderId === currentUser?.id;

    if (recipientChanged || prevCountRef.current === 0) {
      container.scrollTop = container.scrollHeight;
    } else if (messageCountIncreased) {
      const distanceFromBottom =
        container.scrollHeight - container.scrollTop - container.clientHeight;
      if (sentByMe || distanceFromBottom < 140) {
        container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
      }
    }

    prevRecipientRef.current = activeRecipientId;
    prevCountRef.current = conversationMessages.length;
  }, [activeRecipientId, conversationMessages.length, conversationMessages, currentUser?.id]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    sendMessage(activeRecipientId, inputText.trim());
    setInputText("");
    setIsScrolledUp(false);
    setSeenCountAtScroll(conversationMessages.length + 1);
  };

  const handleQuickReply = (preset: string) => {
    sendMessage(activeRecipientId, preset);
    setIsScrolledUp(false);
    setSeenCountAtScroll(conversationMessages.length + 1);
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 max-w-5xl mx-auto h-[calc(100dvh-285px)] min-h-[340px] sm:h-[calc(100dvh-180px)] sm:min-h-[480px]">
      {/* Sidebar: In Coach View, list of athletes to chat with */}
      {isCoach && (
        <Card 
          className={`border-border shadow-xs bg-card h-full flex-col p-0 overflow-hidden md:col-span-1 ${
            mobileView === "list" ? "flex" : "hidden md:flex"
          }`}
        >
          <div className="p-3.5 sm:p-4 border-b border-border bg-secondary/30">
            <h3 className="font-bold text-sm text-foreground">
              {tx(`Athlete Chats (${state.athletes.length})`, `Chats de Atletas (${state.athletes.length})`)}
            </h3>
            <p className="text-xs text-muted-foreground">{tx("Tap an athlete to message", "Toca un atleta para escribir")}</p>
          </div>

          <div className="divide-y divide-border overflow-y-auto flex-1 no-scrollbar" role="tablist" aria-label="Athlete threads">
            {coachThreads.map(({ athlete: ath, unreadCount: threadUnreadCount, latestMessage }) => {
              const isSelected = ath.id === activeRecipientId;
              const hasInjury = ath.injuryStatus?.hasInjury;
              const previewText = formatThreadPreview(
                latestMessage,
                ath.squad || ath.trainingGoal,
                currentUser?.id,
                isEs
              );
              const timeSnippet = latestMessage?.timestamp?.slice(11, 16);

              return (
                <button
                  key={ath.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setActiveRecipientId(ath.id);
                    setMobileView("chat");
                    markConversationAsRead(ath.id);
                  }}
                  className={`w-full text-left p-3.5 flex items-center gap-3 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none min-h-[56px] touch-manipulation active:scale-[0.99] ${
                    isSelected ? "bg-brand/10 border-l-4 border-l-brand" : "hover:bg-secondary/60"
                  }`}
                >
                  <img
                    src={ath.avatarUrl}
                    alt={ath.name}
                    width={40}
                    height={40}
                    loading="lazy"
                    className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1.5">
                      <h4 className="font-semibold text-xs text-foreground truncate">{ath.name}</h4>
                      <div className="flex items-center gap-1 shrink-0">
                        {timeSnippet && (
                          <span className="text-[10px] text-muted-foreground tabular-nums">
                            {timeSnippet}
                          </span>
                        )}
                        {threadUnreadCount > 0 && (
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center tabular-nums">
                            {threadUnreadCount}
                          </span>
                        )}
                        {hasInjury && (
                          <Badge variant="destructive" className="text-[9px] py-0 px-1">
                            {tx("Review", "Revisar")}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <p
                      className={`text-[11px] truncate mt-0.5 ${
                        threadUnreadCount > 0 ? "text-foreground font-semibold" : "text-muted-foreground"
                      }`}
                    >
                      {previewText}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Main Chat Box */}
      <Card
        className={`border-border shadow-xs bg-card h-full flex-col overflow-hidden ${
          isCoach ? "md:col-span-2" : "md:col-span-3"
        } ${isCoach && mobileView === "list" ? "hidden md:flex" : "flex"}`}
      >
        {/* Chat Header */}
        <div className="p-3.5 sm:p-4 border-b border-border flex items-center justify-between bg-card">
          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Mobile Back Button to Thread List */}
            {isCoach && (
              <button
                type="button"
                onClick={() => setMobileView("list")}
                aria-label="Back to athlete threads"
                className="md:hidden p-1.5 -ml-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary min-h-[36px] min-w-[36px] flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {activeRecipient?.avatarUrl ? (
              <img
                src={activeRecipient.avatarUrl}
                alt={activeRecipient.name}
                width={40}
                height={40}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-full object-cover border border-border shrink-0"
              />
            ) : (
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-secondary flex items-center justify-center font-bold text-xs text-foreground shrink-0">
                {(activeRecipient?.name || "CH").substring(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <h3 className="font-bold text-sm text-foreground">{activeRecipient?.name || tx("Coach", "Entrenador")}</h3>
              <p className="text-[11px] text-muted-foreground">
                {isCoach
                  ? (activeRecipient && "squad" in activeRecipient && activeRecipient.squad) || tx("Athlete", "Atleta")
                  : tx("Coach • Replies fast (mostly between coffee sips)", "Coach • Responde rápido (entre sorbos de café)")}
              </p>
            </div>
          </div>
        </div>

        {/* Message History */}
        <div className="relative flex-1 min-h-0 flex flex-col">
          <CardContent
            ref={messagesContainerRef}
            onScroll={handleMessagesScroll}
            aria-label={tx("Conversation messages", "Mensajes de la conversación")}
            className="flex-1 overflow-y-auto overscroll-y-contain p-4 space-y-3 bg-secondary/15"
          >
            {conversationMessages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-muted-foreground space-y-2">
                <MessageSquare className="w-8 h-8 opacity-40" />
                <p className="text-xs font-medium">
                  {tx(
                    `No messages yet with ${activeRecipient?.name || "Coach"}.`,
                    `Aún no hay mensajes con ${activeRecipient?.name || "Coach"}.`
                  )}
                </p>
                <p className="text-[11px]">
                  {tx(
                    "Drop a quick workout update, PR brag, or question below.",
                    "Envía un resumen del entreno, un récord o una duda abajo."
                  )}
                </p>
              </div>
            ) : (
              conversationMessages.map((msg) => {
                const isMine = msg.senderId === currentUser.id;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] sm:max-w-[80%] min-w-0 overflow-hidden rounded-2xl px-3.5 py-2 sm:px-4 sm:py-2.5 text-xs shadow-xs ${
                        isMine
                          ? "bg-brand text-brand-foreground rounded-br-xs font-medium"
                          : "bg-card border border-border text-foreground rounded-bl-xs"
                      }`}
                    >
                      <p className="leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                        {msg.content}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground mt-1 px-1">
                      <span>{msg.timestamp}</span>
                      {isMine && <CheckCheck className="w-3 h-3 text-brand" />}
                      {isMine &&
                        (msg.id.startsWith("msg-") ? (
                          <span className="ml-1 text-muted-foreground/60">
                            {tx("Sending…", "Enviando…")}
                          </span>
                        ) : confirmDeleteId === msg.id ? (
                          <span className="inline-flex items-center gap-1 ml-1">
                            <button
                              type="button"
                              onClick={async () => {
                                setDeleteError(null);
                                setConfirmDeleteId(null);
                                const ok = await deleteMessage(msg.id);
                                if (!ok) {
                                  setDeleteError(
                                    tx(
                                      "Could not delete that message. Please try again.",
                                      "No se pudo borrar el mensaje. Inténtalo de nuevo."
                                    )
                                  );
                                }
                              }}
                              className="text-destructive font-semibold underline cursor-pointer"
                            >
                              {tx("Delete", "Borrar")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              {tx("Cancel", "No")}
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setConfirmDeleteId(msg.id);
                            }}
                            aria-label={tx("Delete message", "Borrar mensaje")}
                            className="ml-1 text-muted-foreground/70 hover:text-destructive transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" aria-hidden="true" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>

          {(unreadBelowCount > 0 || (isScrolledUp && conversationMessages.length > 0)) && (
            <button
              type="button"
              onClick={scrollToLatestMessages}
              aria-label={tx("Scroll to latest messages", "Ir a los últimos mensajes")}
              className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary text-primary-foreground shadow-lg text-[11px] font-bold cursor-pointer hover:opacity-95 active:scale-95 transition-all border border-border/30"
            >
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {unreadBelowCount > 0
                  ? tx(
                      unreadBelowCount === 1 ? "1 new message" : `${unreadBelowCount} new messages`,
                      unreadBelowCount === 1 ? "1 mensaje nuevo" : `${unreadBelowCount} mensajes nuevos`
                    )
                  : tx("Jump to latest", "Ir al final")}
              </span>
            </button>
          )}
        </div>

        {/* Input Bar pinned cleanly above mobile keyboard */}
        <CardFooter
          className="p-2.5 sm:p-3 bg-card border-t border-border keyboard-smooth-shift flex-col items-stretch gap-2"
          style={{
            paddingBottom: isKeyboardVisible ? `${keyboardHeight}px` : undefined,
          }}
        >
          {!isCoach && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {quickReplies.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleQuickReply(preset)}
                  className="text-[11px] font-medium px-2.5 py-1 rounded-full border border-border bg-secondary/50 hover:bg-secondary text-foreground whitespace-nowrap transition-colors active:scale-[0.97] cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          )}

          {deleteError && (
            <p role="alert" className="text-[11px] font-semibold text-destructive px-0.5">
              {deleteError}
            </p>
          )}
          <form onSubmit={handleSend} className="flex gap-2 w-full">
            <Input
              type="text"
              name="chatMessage"
              autoComplete="off"
              enterKeyHint="send"
              maxLength={2000}
              aria-label={tx(
                `Message to ${activeRecipient?.name || "Coach"}`,
                `Mensaje para ${activeRecipient?.name || "Coach"}`
              )}
              placeholder={tx(
                `Message ${activeRecipient?.name || "Coach"}…`,
                `Escribe a ${activeRecipient?.name || "Coach"}…`
              )}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              className="text-base sm:text-xs h-11 flex-1 min-h-[44px]"
            />
            <Button
              type="submit"
              variant="default"
              disabled={!inputText.trim()}
              aria-label={tx("Send message", "Enviar mensaje")}
              className="gap-1.5 h-11 px-3.5 sm:px-4 shrink-0 font-semibold min-h-[44px] min-w-[44px] cursor-pointer shadow-xs disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">{tx("Send", "Enviar")}</span>
            </Button>
          </form>
          {inputText.length >= 1800 && (
            <p className="text-[10px] font-mono text-muted-foreground text-right tabular-nums">
              {inputText.length}/2000
            </p>
          )}
        </CardFooter>
      </Card>
    </div>
  );
}
