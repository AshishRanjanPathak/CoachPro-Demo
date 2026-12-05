"use client";

import React, { useState } from "react";
import { useLanguage } from "@/lib/i18n";
import { MessagingView } from "@/components/shared/MessagingView";
import { RecoveryInjuryCard } from "@/components/athlete/RecoveryInjuryCard";
import { BonoboAssistantSheet } from "@/components/companion/BonoboAssistantSheet";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { HeartPulse, MessageSquare, Sparkles } from "lucide-react";

interface AthleteCoachHubViewProps {
  initialSection?: "messages" | "recovery";
}

export function AthleteCoachHubView({ initialSection = "messages" }: AthleteCoachHubViewProps) {
  const { tx } = useLanguage();
  const [section, setSection] = useState<"messages" | "recovery">(initialSection);
  const [bonoboOpen, setBonoboOpen] = useState(false);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="bg-card border border-border rounded-2xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-secondary p-1 rounded-xl border border-border">
          <button
            type="button"
            onClick={() => setSection("messages")}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              section === "messages"
                ? "bg-[#00b954] text-[#002109]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tx("Coach Sarah Chat", "Chat con Sarah")}</span>
          </button>
          <button
            type="button"
            onClick={() => setSection("recovery")}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              section === "recovery"
                ? "bg-[#00b954] text-[#002109]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{tx("Recovery & Check-In", "Recuperación y Chequeo")}</span>
          </button>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setBonoboOpen(true)}
          className="h-9 px-3 text-xs font-semibold gap-1.5 rounded-xl cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5 text-warning" aria-hidden="true" />
          <span>{tx("Ask Bonobo AI", "Bonobo IA")}</span>
        </Button>
      </div>

      {section === "messages" ? (
        <MessagingView initialRecipientId="usr-coach-1" />
      ) : (
        <RecoveryInjuryCard />
      )}

      <Dialog open={bonoboOpen} onOpenChange={setBonoboOpen}>
        <DialogContent showCloseButton={false} className="p-0 border-0 bg-transparent sm:max-w-xl ring-0">
          <BonoboAssistantSheet onClose={() => setBonoboOpen(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
