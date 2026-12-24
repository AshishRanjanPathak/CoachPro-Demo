"use client";

import React, { useRef } from "react";
import { AthleteProfile, Program } from "@/types";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveHistorySets } from "@/lib/store";
import { buildPersonalRecordsFromSets } from "@/lib/workoutAnalytics";
import { downloadAthleteReportPdf } from "@/lib/pdfExport";
import { Printer, Download, Award } from "lucide-react";

interface ClientReportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  athlete: AthleteProfile;
  program?: Program;
}

export function ClientReportModal({ open, onOpenChange, athlete, program }: ClientReportModalProps) {
  const { state } = useAuth();
  const reportRef = useRef<HTMLDivElement>(null);

  const historySets = resolveHistorySets(state);
  const athleteSets = React.useMemo(
    () =>
      historySets.filter(
        (s) => s.athleteId === athlete.id || (!s.athleteId && state.activeSession?.athleteId === athlete.id)
      ),
    [historySets, athlete.id, state.activeSession?.athleteId]
  );
  const topPrs = React.useMemo(
    () => buildPersonalRecordsFromSets(athleteSets).slice(0, 3),
    [athleteSets]
  );

  const activeProgram =
    program || state.programs.find((p) => p.id === athlete.assignedProgramId) || state.programs[0];
  const periodLabel = activeProgram?.targetWeeks
    ? `${activeProgram.targetWeeks} Weeks`
    : "Active Block";

  const activeInjurySummary = athlete.injuryStatus?.hasInjury
    ? athlete.injuryStatus.injuryLocation || "Active injury flagged"
    : "No active injuries";

  const assessmentLines = React.useMemo(() => {
    const lines: string[] = [];
    if (athlete.totalWorkoutsCompleted > 0) {
      lines.push(
        `${athlete.name} has completed ${athlete.totalWorkoutsCompleted} logged session(s) with ${athlete.adherencePercentage}% adherence under ${athlete.assignedProgramTitle || "the current program"}.`
      );
    } else {
      lines.push(
        `${athlete.name} has not yet completed logged sessions in the current tracking window.`
      );
    }
    if (topPrs.length > 0) {
      const best = topPrs[0];
      const bestStr =
        best.weight > 0
          ? `${best.exercise} (${best.weight} kg × ${best.reps} reps, est. 1RM ${best.est1Rm} kg)`
          : `${best.exercise} (${best.reps} reps)`;
      lines.push(`Highest recorded peak performance: ${bestStr}.`);
    }
    if (athlete.injuryStatus?.hasInjury) {
      lines.push(
        `Current medical flag: ${activeInjurySummary} (${athlete.injuryStatus.severity}). Continue load modification until cleared.`
      );
    } else if (athlete.readinessScore > 0) {
      lines.push(
        `Latest check-in readiness: ${athlete.readinessScore}/10 with ${athlete.fatigueLevel} fatigue.`
      );
    } else {
      lines.push("No recent wellness check-in submitted; request a check-in before adjusting peak loads.");
    }
    return lines;
  }, [athlete, topPrs, activeInjurySummary]);

  const reportDateStr = React.useMemo(
    () =>
      open
        ? new Date().toLocaleDateString(undefined, {
            year: "numeric",
            month: "long",
            day: "numeric",
          })
        : "",
    [open]
  );

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = () => {
    downloadAthleteReportPdf({
      athleteName: athlete.name,
      athleteEmail: athlete.email,
      coachName: athlete.assignedCoachName || "Head Coach",
      squad: athlete.squad || "Club Squad",
      programTitle: activeProgram?.title || athlete.assignedProgramTitle || "Active Program",
      periodLabel,
      generatedDate: reportDateStr || new Date().toISOString().slice(0, 10),
      adherencePct: athlete.adherencePercentage,
      workoutsCompleted: athlete.totalWorkoutsCompleted,
      activeInjurySummary,
      prs: topPrs,
      assessmentLines,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto p-5 sm:p-6 rounded-2xl">
        <DialogHeader className="no-print">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">Official Report</Badge>
            <span className="text-xs text-muted-foreground">Export Engine</span>
          </div>
          <DialogTitle className="mt-1">Athlete Performance & Progress Report</DialogTitle>
          <DialogDescription>
            Comprehensive executive progress summary formatted for client review and printing.
          </DialogDescription>
        </DialogHeader>

        {/* Printable Formal Report Body */}
        <div ref={reportRef} className="p-6 bg-card border border-border rounded-xl space-y-6 text-foreground print:border-none print:p-0">
          {/* Header & Branding */}
          <div className="flex justify-between items-start border-b border-border pb-4">
            <div>
              <div className="flex items-center gap-2">
                <div className="h-7 w-7 rounded bg-primary text-primary-foreground flex items-center justify-center font-bold text-xs">
                  CP
                </div>
                <span className="font-bold text-lg tracking-tight">CoachPRO</span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">High Performance Athletic Systems</p>
            </div>
            <div className="text-right">
              <Badge variant="outline" className="font-mono text-xs">CONFIDENTIAL REPORT</Badge>
              <div className="text-xs text-muted-foreground mt-1">
                Generated: {reportDateStr}
              </div>
            </div>
          </div>

          {/* Athlete & Assignment Meta */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-lg bg-secondary/50 border border-border text-xs">
            <div>
              <span className="text-muted-foreground uppercase tracking-wider block font-medium">Athlete</span>
              <span className="font-bold text-foreground text-sm mt-0.5 block">{athlete.name}</span>
              <span className="text-muted-foreground">{athlete.email}</span>
            </div>
            <div>
              <span className="text-muted-foreground uppercase tracking-wider block font-medium">Head Coach</span>
              <span className="font-bold text-foreground text-sm mt-0.5 block">{athlete.assignedCoachName}</span>
              <span className="text-muted-foreground">{athlete.squad || "RcTraining • Verin FC"}</span>
            </div>
            <div>
              <span className="text-muted-foreground uppercase tracking-wider block font-medium">Active Block</span>
              <span className="font-bold text-foreground text-sm mt-0.5 block">{activeProgram?.title || athlete.assignedProgramTitle}</span>
              <span className="text-muted-foreground">Period: {periodLabel}</span>
            </div>
            <div>
              <span className="text-muted-foreground uppercase tracking-wider block font-medium">Compliance Rate</span>
              <span className="font-bold text-success text-sm mt-0.5 block">{athlete.adherencePercentage}%</span>
              <span className="text-muted-foreground">{athlete.totalWorkoutsCompleted} Sessions Done</span>
            </div>
          </div>

          {/* Key Achievements & Personal Records */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Award className="w-4 h-4 text-brand" /> Verified Peak Performances this Period
            </h4>
            {topPrs.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {topPrs.map((pr) => (
                  <div key={pr.exercise} className="p-3 rounded-lg border border-border bg-card">
                    <span className="text-xs text-muted-foreground block truncate">{pr.exercise}</span>
                    <span className="text-lg font-bold text-brand tabular-nums block mt-0.5">
                      {pr.weight > 0 ? `${pr.weight} kg × ${pr.reps} reps` : `${pr.reps} reps`}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {pr.weight > 0 ? `Est. 1RM: ${pr.est1Rm} kg` : "Bodyweight"} • {pr.date}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-lg border border-dashed border-border bg-secondary/20 text-xs text-muted-foreground">
                No verified workout sets or personal records have been logged for {athlete.name} yet.
              </div>
            )}
          </div>

          {/* Head Coach Evaluation */}
          <div className="p-4 rounded-lg border border-border bg-card space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Coach Assessment & Periodization Outlook
            </h4>
            <div className="space-y-1.5 text-xs text-foreground leading-relaxed">
              {assessmentLines.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
            <div className="pt-2 text-[11px] text-muted-foreground flex justify-between items-center">
              <span>Evaluated by: {athlete.assignedCoachName}</span>
              <span className="font-mono">{athlete.squad || "Club Telemetry"}</span>
            </div>
          </div>
        </div>

        <DialogFooter className="no-print mx-0 mb-0 rounded-none bg-transparent border-t border-border pt-3 px-0 pb-0 sm:justify-between">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handlePrint} className="gap-1.5 min-h-[44px]">
              <Printer className="w-4 h-4" /> Print
            </Button>
            <Button variant="default" onClick={handleDownloadPdf} className="gap-1.5 min-h-[44px]">
              <Download className="w-4 h-4" /> Save PDF Report
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
