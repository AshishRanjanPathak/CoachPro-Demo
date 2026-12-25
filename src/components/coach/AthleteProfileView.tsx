"use client";

import React, { useState } from "react";
import { AthleteProfile, Program, ProgramDay, ExercisePrescription, WeekdayKey, ProgramFocus, ProgramSection } from "@/types";
import { useAuth } from "@/domains/auth/AuthContext";
import { resolveActiveSessionContext, resolveHistorySets } from "@/lib/store";
import { ALL_WEEKDAYS, extractProgramWeekdays, getWeekdayLabel, toCalendarDateIso } from "@/lib/coachSchedule";
import {
  PROGRAM_SECTIONS,
  PROGRAM_SECTION_META,
  PROGRAM_FOCUS_OPTIONS,
  getProgramFocusMeta,
  deriveProgramFocus,
  getPrescriptionSection,
  sortPrescriptionsBySection,
  groupPrescriptionsBySection,
  buildDefaultPrescriptionForSectionAndFocus,
  duplicateProgramWithNewIds,
} from "@/lib/programSections";
import {
  getExerciseIndex,
  resolveExerciseMeta,
  exerciseUsesLoad,
  formatPrescriptionTarget,
} from "@/lib/exercises";
import { useLanguage } from "@/lib/i18n";
import { soundController } from "@/lib/audio";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NumericField } from "@/components/shared/NumericField";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { ClientReportModal } from "@/components/coach/ClientReportModal";
import { IndividualProgressAnalytics } from "@/components/coach/IndividualProgressAnalytics";
import {
  ArrowLeft,
  FileText,
  Lock,
  Globe,
  Plus,
  Trash2,
  CheckCircle2,
  Sparkles,
  Copy,
  Dumbbell,
  Clock,
  X,
  Edit3
} from "lucide-react";

interface AthleteProfileViewProps {
  athlete: AthleteProfile;
  onBack: () => void;
}

export function AthleteProfileView({ athlete: athleteProp, onBack }: AthleteProfileViewProps) {
  const { state, addProgram, updateProgram, addCoachNote, updateAthleteStatus, updateAthleteProfile, resolveInjury, removeWorkoutSets, currentUser } = useAuth();
  const { locale } = useLanguage();
  const athlete = state.athletes.find((a) => a.id === athleteProp.id) || athleteProp;
  const fullExerciseOptions = React.useMemo(() => {
    const repDb = getExerciseIndex();
    return [
      ...state.exercises,
      ...repDb.filter((r) => !state.exercises.some((e) => e.id === r.id || e.name === r.name)),
    ];
  }, [state.exercises]);
  const [reportOpen, setReportOpen] = useState(false);
  const [noteContent, setNoteContent] = useState("");
  const [isPrivateNote, setIsPrivateNote] = useState(false);

  // Custom program builder modal state
  const [isCustomModalOpen, setIsCustomModalOpen] = useState(false);
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null);
  const [customTitle, setCustomTitle] = useState("");
  const [customDescription, setCustomDescription] = useState("");
  const [customWeeks, setCustomWeeks] = useState(4);
  const [customLevel, setCustomLevel] = useState<"beginner" | "intermediate" | "advanced">("intermediate");
  const [customDays, setCustomDays] = useState<ProgramDay[]>([]);
  const [activeCustomDayId, setActiveCustomDayId] = useState<string>("");
  const [customSuccessNotice, setCustomSuccessNotice] = useState<string | null>(null);
  const [pendingSwitchProgramId, setPendingSwitchProgramId] = useState<string>("");

  const program = state.programs.find(p => p.id === athlete.assignedProgramId);
  const notes = state.notes.filter(n => n.athleteId === athlete.id);

  const handleOpenEditAssigned = (assignedProg: Program) => {
    soundController.playPop();
    setEditingProgramId(assignedProg.id);
    setCustomTitle(assignedProg.title);
    setCustomDescription(assignedProg.description);
    setCustomWeeks(assignedProg.targetWeeks);
    setCustomLevel(assignedProg.level);
    const editableDays: ProgramDay[] = assignedProg.days.map((d) => ({
      ...d,
      prescriptions: sortPrescriptionsBySection(d.prescriptions).map((rx) => ({ ...rx })),
    }));
    setCustomDays(editableDays);
    if (editableDays.length > 0) setActiveCustomDayId(editableDays[0].id);
    setIsCustomModalOpen(true);
  };

  const handleOpenCustomBuilder = (baseProgram?: Program) => {
    soundController.playPop();
    setEditingProgramId(null);
    if (baseProgram) {
      const cloned = duplicateProgramWithNewIds(baseProgram, {
        title: `${athlete.name} - ${baseProgram.title}`,
        description: `Tailored for ${athlete.trainingGoal}. Adapted from ${baseProgram.title}.`,
      });
      setCustomTitle(cloned.title);
      setCustomDescription(cloned.description);
      setCustomWeeks(cloned.targetWeeks);
      setCustomLevel(cloned.level);
      setCustomDays(cloned.days);
      if (cloned.days.length > 0) setActiveCustomDayId(cloned.days[0].id);
    } else {
      setCustomTitle(`${athlete.name} - Custom Block`);
      setCustomDescription(`Tailored for ${athlete.trainingGoal}.`);
      setCustomWeeks(4);
      setCustomLevel("intermediate");
      const defaultDayId = `cday-${Date.now()}-1`;
      setCustomDays([
        {
          id: defaultDayId,
          name: "Day 1: Strength Focus",
          dayNumber: 1,
          weekdays: ["mon", "thu"],
          prescriptions: [
            {
              id: `crx-${Date.now()}-1`,
              exerciseId: state.exercises[0].id,
              exerciseName: state.exercises[0].name,
              sets: 3,
              repTarget: "8-10",
              targetLoadKg: 80,
              targetRpe: 8,
              restSeconds: 120
            }
          ]
        }
      ]);
      setActiveCustomDayId(defaultDayId);
    }
    setIsCustomModalOpen(true);
  };

  const handleAddCustomDay = () => {
    soundController.playPop();
    const nextNum = customDays.length + 1;
    const newDayId = `cday-${Date.now()}-${nextNum}`;
    const defaultWd: WeekdayKey = ALL_WEEKDAYS[(nextNum - 1) % ALL_WEEKDAYS.length];
    const newDay: ProgramDay = {
      id: newDayId,
      name: `Day ${nextNum}: Power & Technique`,
      dayNumber: nextNum,
      weekdays: [defaultWd],
      prescriptions: [
        {
          id: `crx-${Date.now()}`,
          exerciseId: state.exercises[1]?.id || state.exercises[0].id,
          exerciseName: state.exercises[1]?.name || state.exercises[0].name,
          sets: 3,
          repTarget: "6-8",
          targetLoadKg: 70,
          targetRpe: 8,
          restSeconds: 120
        }
      ]
    };
    setCustomDays([...customDays, newDay]);
    setActiveCustomDayId(newDayId);
  };

  const handleRemoveCustomDay = (dayId: string) => {
    soundController.playPop();
    setCustomDays(prev => {
      const remaining = prev.filter(d => d.id !== dayId);
      if (activeCustomDayId === dayId && remaining.length > 0) {
        setActiveCustomDayId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleAddRxToCustomDay = (dayId: string, section: ProgramSection = "main") => {
    soundController.playPop();
    const defEx = state.exercises[0];
    const targetDay = customDays.find((d) => d.id === dayId);
    const defaults = buildDefaultPrescriptionForSectionAndFocus(
      defEx,
      section,
      targetDay?.focus
    );
    setCustomDays(prev =>
      prev.map(d => {
        if (d.id === dayId) {
          const newRx: ExercisePrescription = {
            id: `crx-${Date.now()}`,
            ...defaults,
          };
          return { ...d, prescriptions: sortPrescriptionsBySection([...d.prescriptions, newRx]) };
        }
        return d;
      })
    );
  };

  const handleRemoveRxFromCustomDay = (dayId: string, rxId: string) => {
    soundController.playPop();
    setCustomDays(prev =>
      prev.map(d => {
        if (d.id === dayId) {
          return { ...d, prescriptions: d.prescriptions.filter(r => r.id !== rxId) };
        }
        return d;
      })
    );
  };

  const handleSaveAndAssignCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customTitle.trim()) return;

    const normalizedDays = customDays.map((d) => ({
      ...d,
      prescriptions: sortPrescriptionsBySection(d.prescriptions),
    }));
    const targetProg: Program = {
      id: editingProgramId || `prog-custom-${Date.now()}`,
      title: customTitle.trim(),
      description: customDescription.trim() || `Tailored custom program for ${athlete.name}.`,
      coachId: currentUser.id,
      coachName: currentUser.name,
      targetWeeks: customWeeks,
      level: customLevel,
      focus: deriveProgramFocus(normalizedDays),
      days: normalizedDays
    };
    const previousTitle = program?.title;
    const programWeekdays = extractProgramWeekdays(targetProg);

    if (editingProgramId) {
      updateProgram(targetProg);
    } else {
      addProgram(targetProg);
      updateAthleteProfile(athlete.id, {
        assignedProgramId: targetProg.id,
        assignedProgramTitle: targetProg.title,
        ...(programWeekdays.length > 0 ? { scheduledWeekdays: programWeekdays } : {}),
      });
    }

    soundController.playLevelUp();
    setIsCustomModalOpen(false);
    setEditingProgramId(null);
    setCustomSuccessNotice(
      editingProgramId
        ? `Updated "${targetProg.title}"! ${athlete.name}'s daily exercises now match the updated plan.`
        : previousTitle
          ? `Switched from "${previousTitle}" → "${targetProg.title}". Workout history, PRs & XP kept intact!`
          : `Custom program "${targetProg.title}" successfully created and assigned to ${athlete.name}!`
    );
    setTimeout(() => setCustomSuccessNotice(null), 4000);
  };

  const currentCustomDay = customDays.find(d => d.id === activeCustomDayId) || customDays[0];

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim()) return;
    addCoachNote(athlete.id, noteContent.trim(), isPrivateNote);
    setNoteContent("");
  };

  return (
    <div className="space-y-6">
      {/* Top Bar with Back & Report CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="ghost" onClick={onBack} className="gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="w-4 h-4" /> Back to Athlete Roster
        </Button>

        <div className="flex items-center gap-2">
          {/* Status selector */}
          <select
            value={athlete.status}
            onChange={(e) => updateAthleteStatus(athlete.id, e.target.value as any)}
            className="text-xs bg-card border border-border rounded-md px-2.5 py-1.5 text-foreground font-medium h-9"
          >
            <option value="active">Active Status</option>
            <option value="needs_attention">Needs Attention</option>
            <option value="inactive">Inactive</option>
          </select>

          <Button variant="default" onClick={() => setReportOpen(true)} className="gap-1.5 text-xs min-h-[44px]">
            <FileText className="w-4 h-4" /> Export Client PDF Report
          </Button>
        </div>
      </div>

      {/* Success Notification for Custom Program Assignment */}
      {customSuccessNotice && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl bg-success/15 border border-success/30 text-success text-xs font-semibold flex items-center justify-between shadow-xs animate-in fade-in slide-in-from-top-2 duration-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-success" />
            <span>{customSuccessNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setCustomSuccessNotice(null)}
            className="text-success/80 hover:text-success p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Athlete Header Card */}
      <Card className="p-5 border-border shadow-xs bg-card">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src={athlete.avatarUrl}
              alt={athlete.name}
              className="w-16 h-16 rounded-full object-cover border-2 border-border"
            />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-foreground">{athlete.name}</h2>
                <Badge
                  variant={athlete.status === "inactive" ? "secondary" : "outline"}
                  className={
                    athlete.status === "active"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : athlete.status === "needs_attention"
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : undefined
                  }
                >
                  {athlete.status.replace("_", " ")}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{athlete.email}</p>
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground mt-1.5">
                {athlete.age && <span>Age: <strong className="text-foreground">{athlete.age}y</strong></span>}
                {athlete.heightCm && <span>• Height: <strong className="text-foreground">{athlete.heightCm}cm</strong></span>}
                {athlete.weightKg && <span>• Weight: <strong className="text-foreground">{athlete.weightKg}kg</strong></span>}
                {athlete.experienceLevel && <Badge variant="outline" className="text-[10px] py-0 ml-1">{athlete.experienceLevel}</Badge>}
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                Goal: <span className="font-medium text-foreground">{athlete.trainingGoal}</span>
              </div>
              {((athlete.activeInjuries && athlete.activeInjuries.length > 0) || athlete.injuryStatus?.hasInjury) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  {(athlete.activeInjuries && athlete.activeInjuries.length > 0
                    ? athlete.activeInjuries
                    : [
                        {
                          id: "legacy-injury",
                          location: athlete.injuryStatus?.injuryLocation || "Reported Pain",
                          severity: athlete.injuryStatus?.severity || "mild",
                        },
                      ]
                  ).map((inj) => (
                    <span
                      key={inj.id}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-destructive/10 text-destructive border border-destructive/25"
                    >
                      <span>{inj.location} ({inj.severity})</span>
                      <button
                        type="button"
                        onClick={() =>
                          void resolveInjury({
                            athleteId: athlete.id,
                            injuryId: inj.id === "legacy-injury" ? undefined : inj.id,
                            injuryLocation: inj.location,
                          })
                        }
                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        Recovered
                      </button>
                    </span>
                  ))}
                  {athlete.activeInjuries && athlete.activeInjuries.length > 1 && (
                    <button
                      type="button"
                      onClick={() => void resolveInjury({ athleteId: athlete.id, recoverAll: true })}
                      className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
                    >
                      Clear All
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 border-t sm:border-t-0 sm:border-l border-border pt-3 sm:pt-0 sm:pl-6 text-center">
            <div>
              <div className="text-xs text-muted-foreground uppercase font-medium">Compliance</div>
              <div className="text-lg font-bold text-success tabular-nums mt-0.5">{athlete.adherencePercentage}%</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground uppercase font-medium">Workouts</div>
              <div className="text-lg font-bold text-foreground tabular-nums mt-0.5">{athlete.totalWorkoutsCompleted}</div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground uppercase font-medium">Streak</div>
              <div className="text-lg font-bold text-warning tabular-nums mt-0.5">{athlete.currentStreakDays}d</div>
            </div>
          </div>
        </div>
      </Card>

      {/* Tabbed Section */}
      <Tabs defaultValue="analytics" className="min-w-0">
        <TabsList className="w-full max-w-full overflow-x-auto overflow-y-hidden justify-start touch-pan-x overscroll-x-contain no-scrollbar h-auto min-h-[44px] p-1">
          <TabsTrigger value="analytics" className="shrink-0 min-h-[40px] px-3 text-xs sm:text-sm">
            Progress
          </TabsTrigger>
          <TabsTrigger value="training" className="shrink-0 min-h-[40px] px-3 text-xs sm:text-sm">
            Training Log
          </TabsTrigger>
          <TabsTrigger value="notes" className="shrink-0 min-h-[40px] px-3 text-xs sm:text-sm">
            Notes ({notes.length})
          </TabsTrigger>
          <TabsTrigger value="program" className="shrink-0 min-h-[40px] px-3 text-xs sm:text-sm">
            Assigned Program
          </TabsTrigger>
        </TabsList>

        {/* Progress Analytics Tab (Section 12 of PDF Spec) */}
        <TabsContent value="analytics" className="space-y-4">
          <IndividualProgressAnalytics athlete={athlete} />
        </TabsContent>

        {/* Training History Tab */}
        <TabsContent value="training" className="space-y-4">
          <Card className="border-border shadow-xs bg-card">
            <CardHeader>
              <CardTitle>Completed Workout Sessions</CardTitle>
              <CardDescription>
                Live log of completed lifts, performed sets, and athlete RPE feedback
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {(() => {
                const athleteSets = resolveHistorySets(state).filter(
                  (set) =>
                    set.athleteId === athlete.id ||
                    (!set.athleteId && state.activeSession.athleteId === athlete.id)
                );
                const setsByDate = new Map<string, typeof athleteSets>();
                for (const s of athleteSets) {
                  const dateKey = (s.completedAt ? toCalendarDateIso(s.completedAt) : "") || "Undated";
                  const group = setsByDate.get(dateKey) || [];
                  group.push(s);
                  setsByDate.set(dateKey, group);
                }
                const groupedDates = Array.from(setsByDate.entries()).sort(([a], [b]) =>
                  a === "Undated" ? 1 : b === "Undated" ? -1 : b.localeCompare(a)
                );
                return groupedDates.length > 0 ? (
                <div className="space-y-4">
                  {groupedDates.map(([dateKey, daySets]) => (
                    <div key={dateKey} className="border border-border rounded-lg overflow-hidden">
                      <div className="p-3 bg-secondary/60 border-b border-border flex justify-between items-center text-xs">
                        <span className="font-semibold text-foreground">
                          {dateKey === "Undated"
                            ? "Undated Session"
                            : new Date(`${dateKey}T12:00:00Z`).toLocaleDateString(undefined, {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                              })}
                        </span>
                        <span className="text-muted-foreground font-mono tabular-nums">
                          {daySets.length} set{daySets.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="divide-y divide-border">
                        {daySets.map((set) => (
                          <div key={set.id} className="p-3 flex items-center justify-between text-xs bg-card gap-2">
                            <div className="min-w-0">
                              <span className="font-semibold text-foreground">{set.exerciseName}</span>
                              <span className="text-muted-foreground ml-2">Set {set.setNumber}</span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              <span className="font-bold tabular-nums text-foreground">
                                {set.completedWeightKg > 0
                                  ? `${set.completedWeightKg} kg × ${set.completedReps} reps`
                                  : `${set.completedReps} reps`}
                              </span>
                              <span className="text-muted-foreground">RPE {set.rpe}</span>
                              {set.isPr && <Badge variant="outline" className="text-[10px] py-0 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">PR</Badge>}
                              <button
                                type="button"
                                onClick={() => removeWorkoutSets([set.id], athlete.id)}
                                aria-label={`Delete ${set.exerciseName} set`}
                                className="min-h-[44px] min-w-[44px] -mr-2 rounded-lg flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  No workout sets recorded by this athlete yet.
                </p>
              );
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Coach Notes Tab */}
        <TabsContent value="notes" className="space-y-4">
          {/* Add Note Form */}
          <Card className="border-border shadow-xs bg-card">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Add Coaching Note</CardTitle>
            </CardHeader>
            <form onSubmit={handleAddNote}>
              <CardContent className="space-y-3">
                <Input
                  type="text"
                  placeholder="Record coaching observations, technical feedback, or injury notes..."
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  className="text-xs"
                />
                <div className="flex items-center gap-2">
                  <label className="text-xs text-muted-foreground flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isPrivateNote}
                      onChange={(e) => setIsPrivateNote(e.target.checked)}
                      className="rounded accent-brand"
                    />
                    <Lock className="w-3.5 h-3.5" /> Keep Private (Coach Only)
                  </label>
                </div>
              </CardContent>
              <div className="px-5 pb-4 flex justify-end">
                <Button type="submit" variant="default" size="sm" className="gap-1 text-xs min-h-[36px]">
                  <Plus className="w-3.5 h-3.5" /> Post Note
                </Button>
              </div>
            </form>
          </Card>

          {/* Notes List */}
          <div className="space-y-3">
            {notes.map((n) => (
              <Card key={n.id} className="p-4 border-border shadow-xs bg-card">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-foreground">{n.authorName}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground text-[11px]">{n.createdAt.substring(0, 10)}</span>
                    {n.isPrivate ? (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Private
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-[10px] flex items-center gap-1">
                        <Globe className="w-3 h-3" /> Shared
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="text-xs text-foreground leading-relaxed">{n.content}</p>
              </Card>
            ))}
          </div>
        </TabsContent>

        {/* Assigned Program Tab with Custom Build & Clone Actions */}
        <TabsContent value="program" className="space-y-4">
          {program ? (
            <Card className="border-border shadow-xs bg-card">
              <CardHeader className="pb-3 border-b border-border/40">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-base font-bold">{program.title}</CardTitle>
                      <Badge variant="secondary" className="capitalize text-[10px]">{program.level}</Badge>
                      {(() => {
                        const pFocus = getProgramFocusMeta(program.focus ?? deriveProgramFocus(program.days));
                        if (!pFocus) return null;
                        return (
                          <Badge variant="outline" className={`text-[10px] ${pFocus.badgeClass}`}>
                            {locale === "es" ? pFocus.labelEs : pFocus.labelEn}
                          </Badge>
                        );
                      })()}
                    </div>
                    <CardDescription className="text-xs mt-0.5">{program.description}</CardDescription>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenEditAssigned(program)}
                      className="text-xs gap-1.5 h-8 font-semibold cursor-pointer"
                      title="Edit exercises, loads, sets, or weekdays directly"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>Edit Plan</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenCustomBuilder(program)}
                      className="text-xs gap-1.5 h-8 font-semibold cursor-pointer border-brand/30 text-brand hover:bg-brand/10"
                      title="Clone this program into a tailored version for this athlete"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Clone &amp; Tailor</span>
                    </Button>

                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => handleOpenCustomBuilder()}
                      className="text-xs gap-1.5 h-8 font-bold shadow-xs cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>+ New Custom</span>
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        updateAthleteProfile(athlete.id, {
                          assignedProgramId: "",
                          assignedProgramTitle: "Unassigned"
                        })
                      }
                      className="text-xs text-destructive hover:bg-destructive/10 hover:text-destructive h-8 px-2 font-semibold cursor-pointer"
                      title="Remove athlete's assigned program"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {state.programs.filter((p) => p.id !== program.id).length > 0 && (
                  <div className="mt-3 pt-3 border-t border-border/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-semibold text-muted-foreground">
                        {locale === "es" ? "Cambiar plan:" : "Switch plan:"}
                      </span>
                      <select
                        aria-label="Switch assigned program"
                        value={pendingSwitchProgramId}
                        onChange={(e) => setPendingSwitchProgramId(e.target.value)}
                        className="text-xs bg-secondary border border-border rounded-lg px-2.5 py-1.5 text-foreground font-medium cursor-pointer"
                      >
                        <option value="">
                          {locale === "es" ? "Elegir otro programa…" : "Select another program…"}
                        </option>
                        {state.programs
                          .filter((p) => p.id !== program.id)
                          .map((p) => {
                            const fMeta = getProgramFocusMeta(p.focus ?? deriveProgramFocus(p.days));
                            return (
                              <option key={p.id} value={p.id}>
                                {p.title}{fMeta ? ` (${locale === "es" ? fMeta.labelEs : fMeta.labelEn})` : ""}
                              </option>
                            );
                          })}
                      </select>
                    </div>
                    {pendingSwitchProgramId && (() => {
                      const nextProg = state.programs.find((p) => p.id === pendingSwitchProgramId);
                      if (!nextProg) return null;
                      return (
                        <div className="flex flex-wrap items-center gap-2 text-[11px] px-2.5 py-1.5 rounded-lg border border-brand/30 bg-brand/10">
                          <span className="text-foreground font-medium">
                            {locale === "es"
                              ? `Cambiar de "${program.title}" → "${nextProg.title}" (historial, PRs y XP conservados)`
                              : `Switching from "${program.title}" → "${nextProg.title}" (history, PRs & XP kept)`}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            className="h-7 px-2.5 text-[11px] font-bold cursor-pointer"
                            onClick={() => {
                              const progDays = extractProgramWeekdays(nextProg);
                              updateAthleteProfile(athlete.id, {
                                assignedProgramId: nextProg.id,
                                assignedProgramTitle: nextProg.title,
                                ...(progDays.length > 0 ? { scheduledWeekdays: progDays } : {}),
                              });
                              soundController.playLevelUp();
                              setPendingSwitchProgramId("");
                              setCustomSuccessNotice(
                                locale === "es"
                                  ? `Cambiado de "${program.title}" → "${nextProg.title}". Historial, PRs y XP conservados.`
                                  : `Switched from "${program.title}" → "${nextProg.title}". Workout history, PRs & XP kept intact!`
                              );
                              setTimeout(() => setCustomSuccessNotice(null), 4500);
                            }}
                          >
                            {locale === "es" ? "Confirmar" : "Confirm"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-[11px] cursor-pointer"
                            onClick={() => setPendingSwitchProgramId("")}
                          >
                            {locale === "es" ? "Cancelar" : "Cancel"}
                          </Button>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                {/* Per-Athlete Weekly Schedule Toggle (persisted to Postgres dias_sesion) */}
                <div className="p-3 rounded-xl border border-border bg-secondary/20 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Athlete Training Weekdays:
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ALL_WEEKDAYS.map((wd) => {
                      const currentDaysList =
                        athlete.scheduledWeekdays && athlete.scheduledWeekdays.length > 0
                          ? athlete.scheduledWeekdays
                          : [];
                      const active = currentDaysList.includes(wd);
                      return (
                        <button
                          key={wd}
                          type="button"
                          onClick={() => {
                            soundController.playPop();
                            const nextDays = active
                              ? currentDaysList.filter((d) => d !== wd)
                              : ALL_WEEKDAYS.filter(
                                  (d) => d === wd || currentDaysList.includes(d)
                                );
                            if (nextDays.length === 0) return;
                            void updateAthleteProfile(athlete.id, {
                              scheduledWeekdays: nextDays,
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-card text-muted-foreground border-border hover:text-foreground"
                          }`}
                        >
                          {getWeekdayLabel(wd, locale, "short")}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {program.days.map((day) => {
                  const dayFocus = getProgramFocusMeta(day.focus);
                  const hasSections = day.prescriptions.some(
                    (rx) => getPrescriptionSection(rx) !== "main"
                  );
                  const grouped = groupPrescriptionsBySection(day.prescriptions);
                  return (
                    <div key={day.id} className="p-3.5 rounded-xl border border-border bg-secondary/40 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">{day.name}</h4>
                          {dayFocus && (
                            <Badge variant="outline" className={`text-[10px] py-0 px-1.5 ${dayFocus.badgeClass}`}>
                              {locale === "es" ? dayFocus.labelEs : dayFocus.labelEn}
                            </Badge>
                          )}
                        </div>
                        {day.weekdays && day.weekdays.length > 0 && (
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {day.weekdays.map((wd) => getWeekdayLabel(wd, locale, "short")).join(" · ")}
                          </span>
                        )}
                      </div>
                      <div className="space-y-2">
                        {PROGRAM_SECTIONS.map((sec) => {
                          const items = grouped[sec];
                          if (items.length === 0) return null;
                          const secMeta = PROGRAM_SECTION_META[sec];
                          return (
                            <div key={sec} className="space-y-1">
                              {hasSections && (
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider ${secMeta.badgeClass}`}
                                >
                                  {locale === "es" ? secMeta.labelEs : secMeta.labelEn}
                                </span>
                              )}
                              <div className="space-y-1.5">
                                {items.map(({ rx }) => (
                                  <div key={rx.id} className="flex justify-between items-center text-xs p-2 rounded-lg bg-card border border-border">
                                    <span className="font-medium text-foreground">{rx.exerciseName}</span>
                                    <span className="text-muted-foreground font-mono">
                                      {formatPrescriptionTarget(
                                        rx,
                                        resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName),
                                        locale
                                      )}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          ) : (
            <Card className="border-border shadow-xs bg-card p-8 text-center space-y-4 rounded-2xl">
              <div className="max-w-md mx-auto space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-brand/10 text-brand flex items-center justify-center mx-auto">
                  <Sparkles className="w-6 h-6" />
                </div>
                <h4 className="text-base font-bold text-foreground">No Program Assigned to {athlete.name}</h4>
                <p className="text-xs text-muted-foreground">
                  Build a personalized training block tailored specifically for {athlete.name}'s goal ({athlete.trainingGoal}) or choose a template from your library.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => handleOpenCustomBuilder()}
                  className="gap-1.5 text-xs font-bold min-h-[40px] px-4 cursor-pointer shadow-xs"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Build Custom Program for {athlete.name}</span>
                </Button>

                {state.programs.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground font-semibold">Or template:</span>
                    <select
                      aria-label="Assign program template"
                      onChange={(e) => {
                        const selProg = state.programs.find(p => p.id === e.target.value);
                        if (selProg) {
                          const progDays = extractProgramWeekdays(selProg);
                          updateAthleteProfile(athlete.id, {
                            assignedProgramId: selProg.id,
                            assignedProgramTitle: selProg.title,
                            ...(selProg.id !== "prog-1" && progDays.length > 0
                              ? { scheduledWeekdays: progDays }
                              : {}),
                          });
                          soundController.playLevelUp();
                        }
                      }}
                      defaultValue=""
                      className="text-xs bg-secondary border border-border rounded-xl px-3 py-2 text-foreground font-medium h-10 cursor-pointer focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <option value="" disabled>Choose template...</option>
                      {state.programs.map((p) => (
                        <option key={p.id} value={p.id}>{p.title} ({p.targetWeeks}w)</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </Card>
          )}
        </TabsContent>
      </Tabs>

      {/* ========================================================================= */}
      {/* MODAL: BUILD CUSTOM PROGRAM FOR THIS ATHLETE                             */}
      {/* ========================================================================= */}
      <Dialog open={isCustomModalOpen} onOpenChange={setIsCustomModalOpen}>
        <DialogContent className="w-[calc(100vw-0.75rem)] sm:w-full sm:max-w-2xl max-h-[90dvh] !flex flex-col min-w-0 p-0 overflow-hidden rounded-2xl border-border bg-card shadow-xl gap-0">
          <form onSubmit={handleSaveAndAssignCustom} className="flex flex-col flex-1 min-h-0 min-w-0 overflow-hidden">
            <DialogHeader className="p-4 sm:p-5 pr-11 border-b border-border/80 bg-secondary/30 min-w-0 text-left shrink-0">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-brand" />
                    <DialogTitle className="text-base font-bold">
                      Build Custom Program for {athlete.name}
                    </DialogTitle>
                  </div>
                  <DialogDescription className="text-xs text-muted-foreground">
                    Create a dedicated 1-on-1 periodization block automatically assigned to this athlete.
                  </DialogDescription>
                </div>
                <Badge variant="secondary" className="text-xs font-semibold">1-on-1 Custom</Badge>
              </div>

              {/* Start from template selector */}
              {state.programs.length > 0 && (
                <div className="pt-2 flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-muted-foreground">Start from template:</span>
                  <select
                    onChange={(e) => {
                      const progToClone = state.programs.find(p => p.id === e.target.value);
                      if (progToClone) handleOpenCustomBuilder(progToClone);
                    }}
                    defaultValue=""
                    className="text-[11px] bg-card text-foreground border border-border rounded-lg px-2.5 py-1 font-medium"
                  >
                    <option value="" disabled>Pre-fill days from an existing program...</option>
                    {state.programs.map(p => (
                      <option key={p.id} value={p.id}>{p.title} ({p.targetWeeks}w)</option>
                    ))}
                  </select>
                </div>
              )}
            </DialogHeader>

            <div className="p-4 sm:p-5 flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain space-y-4">
              {/* Program Name & Duration */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                  Program Title
                </label>
                <Input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  required
                  className="text-sm font-semibold h-11 rounded-xl"
                  placeholder="e.g. Readaptación Muscular — Bloque B"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Duration */}
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                    Duration (Weeks)
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[4, 6, 8, 12].map(w => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => {
                          soundController.playPop();
                          setCustomWeeks(w);
                        }}
                        className={`h-10 rounded-xl text-xs font-bold border cursor-pointer ${
                          customWeeks === w
                            ? "bg-primary text-primary-foreground border-primary shadow-xs"
                            : "bg-card text-muted-foreground border-border hover:bg-secondary/60"
                        }`}
                      >
                        {w}w
                      </button>
                    ))}
                  </div>
                </div>

                {/* Level */}
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                    Level Tier
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["beginner", "intermediate", "advanced"] as const).map(lvl => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          soundController.playPop();
                          setCustomLevel(lvl);
                        }}
                        className={`h-10 rounded-xl text-xs font-bold capitalize border cursor-pointer ${
                          customLevel === lvl
                            ? "bg-primary text-primary-foreground border-primary shadow-xs"
                            : "bg-card text-muted-foreground border-border hover:bg-secondary/60"
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Rationale */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                  Athlete Goals &amp; Recovery Notes
                </label>
                <Input
                  type="text"
                  value={customDescription}
                  onChange={(e) => setCustomDescription(e.target.value)}
                  className="text-xs h-10 rounded-xl"
                  placeholder="Target milestones, volume thresholds, or return-to-play protocols…"
                />
              </div>

              {/* Training Days Tabs */}
              <div className="space-y-3 pt-2 border-t border-border/80">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                    Training Days ({customDays.length})
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddCustomDay}
                    className="text-xs gap-1 h-8 font-semibold cursor-pointer border-brand/30 text-brand hover:bg-brand/10"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Training Day</span>
                  </Button>
                </div>

                <div className="flex items-center gap-1.5 w-full min-w-0 overflow-x-auto touch-pan-x overscroll-x-contain pb-1 no-scrollbar">
                  {customDays.map((d, idx) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        soundController.playPop();
                        setActiveCustomDayId(d.id);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border cursor-pointer transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] touch-manipulation select-none ${
                        activeCustomDayId === d.id
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-secondary text-muted-foreground border-border hover:bg-secondary/80"
                      }`}
                    >
                      Day {idx + 1} ({d.prescriptions.length} ex)
                    </button>
                  ))}
                </div>

                {/* Active Day Prescriptions */}
                {currentCustomDay && (
                  <div className="p-3.5 rounded-xl bg-secondary/30 border border-border space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        type="text"
                        value={currentCustomDay.name}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomDays(days =>
                            days.map(d => (d.id === currentCustomDay.id ? { ...d, name: val } : d))
                          );
                        }}
                        className="font-bold text-xs h-9 bg-card rounded-lg flex-1"
                        placeholder="Day Name"
                      />

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleAddRxToCustomDay(currentCustomDay.id)}
                          className="text-xs gap-1 h-9 px-2.5 cursor-pointer font-semibold"
                        >
                          <Plus className="w-3 h-3" /> Exercise
                        </Button>

                        {customDays.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveCustomDay(currentCustomDay.id)}
                            className="text-xs text-destructive hover:bg-destructive/10 h-9 px-2 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
                        Runs on:
                      </span>
                      {ALL_WEEKDAYS.map((wd) => {
                        const active = (currentCustomDay.weekdays || []).includes(wd);
                        return (
                          <button
                            key={wd}
                            type="button"
                            onClick={() => {
                              soundController.playPop();
                              setCustomDays((prev) =>
                                prev.map((d) => {
                                  if (d.id !== currentCustomDay.id) return d;
                                  const list = d.weekdays || [];
                                  const next = list.includes(wd)
                                    ? list.filter((w) => w !== wd)
                                    : [...list, wd];
                                  return { ...d, weekdays: next };
                                })
                              );
                            }}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                              active
                                ? "bg-primary text-primary-foreground border-primary"
                                : "bg-card text-muted-foreground border-border hover:text-foreground"
                            }`}
                          >
                            {getWeekdayLabel(wd, locale, "short")}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
                        {locale === "es" ? "Enfoque:" : "Focus:"}
                      </span>
                      {PROGRAM_FOCUS_OPTIONS.map((opt) => {
                        const active = currentCustomDay.focus === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              soundController.playPop();
                              setCustomDays((prev) =>
                                prev.map((d) =>
                                  d.id === currentCustomDay.id
                                    ? { ...d, focus: active ? undefined : (opt.id as ProgramFocus) }
                                    : d
                                )
                              );
                            }}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                              active
                                ? opt.badgeClass
                                : "bg-card text-muted-foreground border-border hover:text-foreground"
                            }`}
                          >
                            {locale === "es" ? opt.labelEs : opt.labelEn}
                          </button>
                        );
                      })}
                    </div>

                    {/* Prescriptions List */}
                    <div className="space-y-2">
                      {sortPrescriptionsBySection(currentCustomDay.prescriptions).map((rx) => {
                        const rxMeta = resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName);
                        const rxTm = rxMeta?.trackingMethod || "weight_reps";
                        const rxUsesLoad = exerciseUsesLoad(rxMeta);
                        const rxSec = getPrescriptionSection(rx);
                        const rxSecMeta = PROGRAM_SECTION_META[rxSec];

                        return (
                        <div
                          key={rx.id}
                          className="p-2.5 rounded-lg border border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex-1 min-w-0 flex items-center gap-1.5">
                            <select
                              aria-label={`Section for ${rx.exerciseName}`}
                              value={rxSec}
                              onChange={(e) => {
                                const nextSec = e.target.value as ProgramSection;
                                setCustomDays(days =>
                                  days.map(d =>
                                    d.id === currentCustomDay.id
                                      ? {
                                          ...d,
                                          prescriptions: sortPrescriptionsBySection(
                                            d.prescriptions.map(p =>
                                              p.id === rx.id ? { ...p, section: nextSec } : p
                                            )
                                          )
                                        }
                                      : d
                                  )
                                );
                              }}
                              className={`text-[10px] font-bold border rounded-md px-1.5 py-1 cursor-pointer shrink-0 ${rxSecMeta.badgeClass}`}
                            >
                              {PROGRAM_SECTIONS.map((optSec) => (
                                <option key={optSec} value={optSec} className="bg-card text-foreground">
                                  {locale === "es"
                                    ? PROGRAM_SECTION_META[optSec].shortEs
                                    : PROGRAM_SECTION_META[optSec].shortEn}
                                </option>
                              ))}
                            </select>
                            <select
                              value={rx.exerciseId}
                              onChange={(e) => {
                                const ex = fullExerciseOptions.find(x => x.id === e.target.value);
                                if (!ex) return;
                                setCustomDays(days =>
                                  days.map(d =>
                                    d.id === currentCustomDay.id
                                      ? {
                                          ...d,
                                          prescriptions: sortPrescriptionsBySection(
                                            d.prescriptions.map(p =>
                                              p.id === rx.id
                                                ? { ...p, exerciseId: ex.id, exerciseName: ex.name }
                                                : p
                                            )
                                          )
                                        }
                                      : d
                                  )
                                );
                              }}
                              className="text-xs font-semibold bg-secondary text-foreground border border-border rounded-md px-2 py-1 flex-1 min-w-0 truncate"
                            >
                              {fullExerciseOptions.slice(0, 120).map(ex => (
                                <option key={ex.id} value={ex.id}>{ex.name}</option>
                              ))}
                              {!fullExerciseOptions.slice(0, 120).some(ex => ex.id === rx.exerciseId) && (
                                <option value={rx.exerciseId}>{rx.exerciseName}</option>
                              )}
                            </select>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end sm:self-center">
                            <span className="text-[10px] text-muted-foreground uppercase font-bold">Sets</span>
                            <NumericField
                              value={rx.sets}
                              min={1}
                              max={10}
                              clearOnZero={false}
                              emptyFallbackValue={1}
                              aria-label={`${rx.exerciseName || "Exercise"} sets`}
                              onValueChange={(s) => {
                                setCustomDays(days =>
                                  days.map(d =>
                                    d.id === currentCustomDay.id
                                      ? {
                                          ...d,
                                          prescriptions: d.prescriptions.map(p =>
                                            p.id === rx.id ? { ...p, sets: s } : p
                                          )
                                        }
                                      : d
                                  )
                                );
                              }}
                              className="w-10 h-7 px-1 py-0 text-center bg-secondary rounded font-bold text-xs md:text-xs tabular-nums border border-border"
                            />

                            <span className="text-[10px] text-muted-foreground uppercase font-bold ml-1">
                              {rxTm === "isometric" ? "Hold" : rxTm === "distance_duration" ? "Time" : "Reps"}
                            </span>
                            <input
                              type="text"
                              value={rx.repTarget}
                              placeholder={rxTm === "isometric" ? "45s" : rxTm === "distance_duration" ? "15 min" : "8-10"}
                              onChange={(e) => {
                                const r = e.target.value;
                                setCustomDays(days =>
                                  days.map(d =>
                                    d.id === currentCustomDay.id
                                      ? {
                                          ...d,
                                          prescriptions: d.prescriptions.map(p =>
                                            p.id === rx.id ? { ...p, repTarget: r } : p
                                          )
                                        }
                                      : d
                                  )
                                );
                              }}
                              className="w-14 h-7 text-center bg-secondary rounded font-bold text-xs tabular-nums border border-border"
                            />

                            {rxUsesLoad || rxTm === "bodyweight_reps" ? (
                              <>
                                <span className="text-[10px] text-muted-foreground uppercase font-bold ml-1">
                                  {rxTm === "bodyweight_reps" ? "+kg" : "Load"}
                                </span>
                                <NumericField
                                  value={rx.targetLoadKg || 0}
                                  min={0}
                                  max={1000}
                                  allowDecimal
                                  aria-label={`${rx.exerciseName || "Exercise"} load kg`}
                                  onValueChange={(l) => {
                                    setCustomDays(days =>
                                      days.map(d =>
                                        d.id === currentCustomDay.id
                                          ? {
                                              ...d,
                                              prescriptions: d.prescriptions.map(p =>
                                                p.id === rx.id ? { ...p, targetLoadKg: l } : p
                                              )
                                            }
                                          : d
                                      )
                                    );
                                  }}
                                  className="w-14 h-7 px-1 py-0 text-center bg-secondary rounded font-bold text-xs md:text-xs tabular-nums border border-border"
                                />
                              </>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-secondary/70 border border-border text-[10px] font-mono text-muted-foreground">
                                Timed
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => handleRemoveRxFromCustomDay(currentCustomDay.id, rx.id)}
                              className="text-muted-foreground hover:text-destructive p-1 cursor-pointer"
                              title="Remove exercise"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="mx-0 mb-0 p-3.5 sm:p-4 border-t border-border/80 bg-secondary/30 flex items-center justify-between sm:justify-between gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsCustomModalOpen(false)}
                className="text-xs"
              >
                Cancel
              </Button>

              <Button
                type="submit"
                variant="default"
                size="sm"
                className="text-xs font-bold gap-1.5 min-h-[38px] px-4 cursor-pointer shadow-xs"
              >
                <Sparkles className="w-4 h-4" />
                <span>Save &amp; Assign to {athlete.name}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Export Report Modal */}
      <ClientReportModal
        open={reportOpen}
        onOpenChange={setReportOpen}
        athlete={athlete}
        program={program}
      />
    </div>
  );
}
