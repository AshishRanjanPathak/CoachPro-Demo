"use client";

import React, { useState, useMemo, useRef, useCallback } from "react";
import { useAuth } from "@/domains/auth/AuthContext";
import { Program, ProgramDay, ExercisePrescription, AthleteProfile, WeekdayKey, ProgramFocus, ProgramSection } from "@/types";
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
  resolveExerciseThumbnail,
  ALL_MUSCLE_GROUPS,
  resolveExerciseMeta,
  exerciseUsesLoad,
  formatPrescriptionTarget,
} from "@/lib/exercises";
import { ALL_WEEKDAYS, extractProgramWeekdays, getWeekdayLabel } from "@/lib/coachSchedule";
import { soundController } from "@/lib/audio";
import { useVisualViewportModalBox } from "@/lib/useVisualViewportModalBox";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumericField } from "@/components/shared/NumericField";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { ExerciseDetailModal } from "@/components/exercise/ExerciseDetailModal";
import {
  Plus,
  Trash2,
  CheckCircle2,
  Layers,
  Eye,
  Dumbbell,
  Search,
  BookOpen,
  ChevronRight,
  ChevronDown,
  X,
  Users,
  UserPlus,
  Check,
  CheckSquare,
  Square,
  Sparkles,
  Calendar,
  Filter,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Clock,
  Copy,
  Edit3
} from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { reorderArray, useExerciseDragReorder } from "@/components/coach/useExerciseDragReorder";

export function ProgramBuilder() {
  const { state, addProgram, updateProgram, deleteProgram, updateAthleteProfile, currentUser } = useAuth();
  const { locale, tx } = useLanguage();

  // Top-level Navigation: "library" (browse & assign) vs "create" (focused builder)
  const [activeView, setActiveView] = useState<"library" | "create">("library");

  // Notifications
  const [savedNotice, setSavedNotice] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);
  const [assignSuccessNotice, setAssignSuccessNotice] = useState<string | null>(null);

  // Expanded program breakdown accordion in library
  const [expandedProgramId, setExpandedProgramId] = useState<string | null>(null);

  // Program Assignment Modal State
  const [assigningProgram, setAssigningProgram] = useState<Program | null>(null);
  const [selectedAthleteIds, setSelectedAthleteIds] = useState<Set<string>>(new Set());
  const [squadFilter, setSquadFilter] = useState<string>("all");
  const [athleteSearchQuery, setAthleteSearchQuery] = useState("");

  // Program Deletion Confirmation Modal State
  const [confirmDeleteProg, setConfirmDeleteProg] = useState<Program | null>(null);

  // Exercise Poses Inspection Modal State
  const [previewExercise, setPreviewExercise] = useState<{ id: string; name: string } | null>(null);

  // Visual Exercise Picker Modal State (RepDB 708 catalog)
  const [visualPickerDayId, setVisualPickerDayId] = useState<string | null>(null);
  const [pickerTargetRxId, setPickerTargetRxId] = useState<string | null>(null);
  const [pickerTargetSection, setPickerTargetSection] = useState<ProgramSection>("main");
  const [collapsedSections, setCollapsedSections] = useState<Record<ProgramSection, boolean>>({
    warmup: false,
    activation: false,
    main: false,
  });
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerMuscle, setPickerMuscle] = useState<string>("all");
  const muscleStripRef = useRef<HTMLDivElement | null>(null);
  const modalViewportBox = useVisualViewportModalBox(
    Boolean(visualPickerDayId || assigningProgram)
  );

  // New Program Form State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [weeks, setWeeks] = useState(4);
  const [level, setLevel] = useState<"beginner" | "intermediate" | "advanced">("intermediate");
  const [targetAthleteId, setTargetAthleteId] = useState<string>("");
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null);

  // Days State for builder
  const [days, setDays] = useState<ProgramDay[]>([
    {
      id: "day-1",
      name: "Day 1: Lower Body Strength (Squat Focus)",
      dayNumber: 1,
      weekdays: ["mon", "thu"],
      prescriptions: [
        {
          id: "rx-1",
          exerciseId: "ex-1",
          exerciseName: "Barbell Back Squat",
          sets: 4,
          repTarget: "5",
          targetLoadKg: 140,
          targetRpe: 8,
          restSeconds: 180,
          notes: "Focus on speed out of the hole."
        },
        {
          id: "rx-2",
          exerciseId: "ex-2",
          exerciseName: "Romanian Deadlift",
          sets: 3,
          repTarget: "8-10",
          targetLoadKg: 100,
          targetRpe: 8,
          restSeconds: 120
        }
      ]
    },
    {
      id: "day-2",
      name: "Day 2: Upper Body Power (Bench Focus)",
      dayNumber: 2,
      weekdays: ["tue", "fri"],
      prescriptions: [
        {
          id: "rx-3",
          exerciseId: "ex-3",
          exerciseName: "Barbell Bench Press",
          sets: 4,
          repTarget: "6",
          targetLoadKg: 100,
          targetRpe: 8,
          restSeconds: 150
        }
      ]
    }
  ]);

  // Active day in builder to avoid vertical clutter
  const [activeDayId, setActiveDayId] = useState<string>("day-1");

  const fullExerciseCatalog = useMemo(() => {
    const repDb = getExerciseIndex();
    return [
      ...state.exercises,
      ...repDb.filter(r => !state.exercises.some(e => e.id === r.id || e.name === r.name))
    ];
  }, [state.exercises]);

  // Unique squads for filtering
  const allSquads = useMemo(() => {
    const squadSet = new Set<string>();
    state.athletes.forEach(a => {
      if (a.squad) squadSet.add(a.squad);
    });
    return Array.from(squadSet);
  }, [state.athletes]);

  // Filtered exercises for RepDB visual picker dialog
  const pickerFilteredExercises = useMemo(() => {
    const repDb = getExerciseIndex();
    const q = pickerSearch.trim().toLowerCase();
    return repDb.filter(ex => {
      if (q) {
        const match =
          ex.name.toLowerCase().includes(q) ||
          ex.equipment.toLowerCase().includes(q) ||
          ex.primaryMuscle.toLowerCase().includes(q);
        if (!match) return false;
      }
      if (pickerMuscle !== "all") {
        if (ex.primaryMuscle !== pickerMuscle && !ex.secondaryMuscles?.includes(pickerMuscle as any)) {
          return false;
        }
      }
      return true;
    }).slice(0, 40);
  }, [pickerSearch, pickerMuscle]);

  // Filtered athletes in assignment modal
  const modalFilteredAthletes = useMemo(() => {
    return state.athletes.filter(ath => {
      if (squadFilter !== "all" && ath.squad !== squadFilter) {
        return false;
      }
      if (athleteSearchQuery.trim()) {
        const q = athleteSearchQuery.toLowerCase();
        const matchesName = ath.name.toLowerCase().includes(q);
        const matchesSquad = ath.squad?.toLowerCase().includes(q);
        if (!matchesName && !matchesSquad) return false;
      }
      return true;
    });
  }, [state.athletes, squadFilter, athleteSearchQuery]);

  // Helper: Open assignment modal for a program
  const handleOpenAssignModal = (prog: Program) => {
    soundController.playPop();
    setAssigningProgram(prog);
    // Pre-populate with athletes currently assigned to this program
    const currentlyAssigned = new Set(
      state.athletes.filter(a => a.assignedProgramId === prog.id).map(a => a.id)
    );
    setSelectedAthleteIds(currentlyAssigned);
    setSquadFilter("all");
    setAthleteSearchQuery("");
  };

  // Helper: Toggle single athlete selection in modal
  const handleToggleAthlete = (athleteId: string) => {
    soundController.playPop();
    setSelectedAthleteIds(prev => {
      const next = new Set(prev);
      if (next.has(athleteId)) {
        next.delete(athleteId);
      } else {
        next.add(athleteId);
      }
      return next;
    });
  };

  // Helper: Select all currently filtered athletes
  const handleSelectAllFiltered = () => {
    soundController.playPop();
    setSelectedAthleteIds(prev => {
      const next = new Set(prev);
      modalFilteredAthletes.forEach(a => next.add(a.id));
      return next;
    });
  };

  // Helper: Deselect all currently filtered athletes
  const handleDeselectAllFiltered = () => {
    soundController.playPop();
    setSelectedAthleteIds(prev => {
      const next = new Set(prev);
      modalFilteredAthletes.forEach(a => next.delete(a.id));
      return next;
    });
  };

  // Helper: Confirm program assignment
  const handleConfirmAssignment = () => {
    if (!assigningProgram) return;
    const programWeekdays = extractProgramWeekdays(assigningProgram);
    const shouldSyncWeekdays =
      assigningProgram.id !== "prog-1" && programWeekdays.length > 0;

    // 1. Assign selected athletes to this program
    selectedAthleteIds.forEach(athId => {
      updateAthleteProfile(athId, {
        assignedProgramId: assigningProgram.id,
        assignedProgramTitle: assigningProgram.title,
        ...(shouldSyncWeekdays ? { scheduledWeekdays: programWeekdays } : {}),
      });
    });

    // 2. Unassign any athletes who previously had this program but were unselected
    state.athletes.forEach(ath => {
      if (ath.assignedProgramId === assigningProgram.id && !selectedAthleteIds.has(ath.id)) {
        updateAthleteProfile(ath.id, {
          assignedProgramId: "",
          assignedProgramTitle: "Unassigned"
        });
      }
    });

    soundController.playLevelUp();
    setAssignSuccessNotice(
      `Successfully assigned "${assigningProgram.title}" to ${selectedAthleteIds.size} athletes!`
    );
    setAssigningProgram(null);
    setTimeout(() => setAssignSuccessNotice(null), 4000);
  };

  // Builder: Add a new training day
  const handleAddDay = () => {
    soundController.playPop();
    const nextDayNum = days.length + 1;
    const newDayId = `day-${Date.now()}`;
    const defaultWeekday: WeekdayKey = ALL_WEEKDAYS[(nextDayNum - 1) % ALL_WEEKDAYS.length];
    const defaultEx = state.exercises[0];
    const defaults = buildDefaultPrescriptionForSectionAndFocus(defaultEx, "main");
    const newDay: ProgramDay = {
      id: newDayId,
      name: `Day ${nextDayNum}: Strength Focus`,
      dayNumber: nextDayNum,
      weekdays: [defaultWeekday],
      prescriptions: [
        {
          id: `rx-${Date.now()}`,
          ...defaults,
        }
      ]
    };
    setDays([...days, newDay]);
    setActiveDayId(newDayId);
  };

  // Builder: Remove a day
  const handleRemoveDay = (dayId: string) => {
    soundController.playPop();
    setDays(prevDays => {
      const remaining = prevDays.filter(d => d.id !== dayId);
      const renumbered = remaining.map((d, idx) => ({
        ...d,
        dayNumber: idx + 1,
        name: d.name.startsWith("Day ")
          ? `Day ${idx + 1}: ${d.name.split(": ")[1] || "Strength Session"}`
          : d.name
      }));
      if (activeDayId === dayId && renumbered.length > 0) {
        setActiveDayId(renumbered[0].id);
      }
      return renumbered;
    });
  };

  // Builder: Quick add exercise to active day section
  const handleAddExerciseToDay = (dayId: string, section: ProgramSection = "main") => {
    soundController.playPop();
    const defaultEx = state.exercises[1] || state.exercises[0];
    const targetDay = days.find((item) => item.id === dayId);
    const defaults = buildDefaultPrescriptionForSectionAndFocus(
      defaultEx,
      section,
      targetDay?.focus
    );
    setCollapsedSections((prev) => ({ ...prev, [section]: false }));
    setDays(prevDays =>
      prevDays.map(d => {
        if (d.id === dayId) {
          const newRx: ExercisePrescription = {
            id: `rx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
            ...defaults,
          };
          return { ...d, prescriptions: sortPrescriptionsBySection([...d.prescriptions, newRx]) };
        }
        return d;
      })
    );
  };

  // Builder: Move exercise cleanly between Warm-up / Activation / Main Set
  const handleMoveRxToSection = (dayId: string, rxId: string, nextSection: ProgramSection) => {
    soundController.playPop();
    setCollapsedSections((prev) => ({ ...prev, [nextSection]: false }));
    setDays((prevDays) =>
      prevDays.map((d) => {
        if (d.id !== dayId) return d;
        const updated = d.prescriptions.map((rx) =>
          rx.id === rxId ? { ...rx, section: nextSection } : rx
        );
        return { ...d, prescriptions: sortPrescriptionsBySection(updated) };
      })
    );
  };

  // Builder: Replace or append selected exercise from visual picker (with section/focus/timed-aware defaults)
  const handleSelectSpecificExercise = (dayId: string, ex: { id: string; name: string }) => {
    soundController.playPop();
    const targetDay = days.find((item) => item.id === dayId);
    const meta =
      resolveExerciseMeta(ex.id, state.exercises, ex.name) || {
        id: ex.id,
        name: ex.name,
        category: "barbell" as const,
        trackingMethod: "weight_reps" as const,
      };

    if (pickerTargetRxId) {
      setDays(prevDays =>
        prevDays.map(d => {
          if (d.id === dayId) {
            const nextList = d.prescriptions.map(rx => {
              if (rx.id !== pickerTargetRxId) return rx;
              const existingSec = getPrescriptionSection(rx);
              const defaults = buildDefaultPrescriptionForSectionAndFocus(
                meta,
                existingSec,
                d.focus
              );
              return { ...rx, ...defaults };
            });
            return { ...d, prescriptions: sortPrescriptionsBySection(nextList) };
          }
          return d;
        })
      );
      setPickerTargetRxId(null);
      setVisualPickerDayId(null);
    } else {
      const defaults = buildDefaultPrescriptionForSectionAndFocus(
        meta,
        pickerTargetSection,
        targetDay?.focus
      );
      const newRx: ExercisePrescription = {
        id: `rx-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        ...defaults,
      };
      setCollapsedSections((prev) => ({ ...prev, [pickerTargetSection]: false }));
      setDays(prevDays =>
        prevDays.map(d => {
          if (d.id === dayId) {
            return { ...d, prescriptions: sortPrescriptionsBySection([...d.prescriptions, newRx]) };
          }
          return d;
        })
      );
    }
  };

  // Builder: Remove single exercise prescription
  const handleRemoveRx = (dayId: string, rxId: string) => {
    soundController.playPop();
    setDays(prevDays =>
      prevDays.map(d => {
        if (d.id === dayId) {
          return { ...d, prescriptions: d.prescriptions.filter(rx => rx.id !== rxId) };
        }
        return d;
      })
    );
  };

  // Program Delete confirmation action
  const handleDeleteProgram = (prog: Program) => {
    soundController.playPop();
    deleteProgram(prog.id);
    setConfirmDeleteProg(null);
    setDeleteNotice(`Program "${prog.title}" was successfully deleted.`);
    setTimeout(() => setDeleteNotice(null), 3500);
  };

  // Helper: Open an existing program in the builder for in-place editing
  const handleEditProgram = (prog: Program) => {
    soundController.playPop();
    setEditingProgramId(prog.id);
    setTitle(prog.title);
    setDescription(prog.description);
    setWeeks(prog.targetWeeks);
    setLevel(prog.level);
    const editableDays: ProgramDay[] = prog.days.map((d) => ({
      ...d,
      prescriptions: sortPrescriptionsBySection(d.prescriptions.map((rx) => ({ ...rx }))),
    }));
    setDays(editableDays);
    if (editableDays.length > 0) {
      setActiveDayId(editableDays[0].id);
    }
    setTargetAthleteId("");
    setActiveView("create");
  };

  // Helper: Clone an existing program into the builder with fresh IDs (original stays untouched)
  const handleCloneAndCustomize = (prog: Program, athleteId?: string) => {
    soundController.playPop();
    setEditingProgramId(null);
    const targetAth = athleteId ? state.athletes.find(a => a.id === athleteId) : null;
    const cloned = duplicateProgramWithNewIds(prog, {
      title: targetAth ? `${targetAth.name} - ${prog.title}` : `${prog.title} (Variant)`,
      description: `Customized adaptation for ${targetAth ? targetAth.name : "athlete targets"}. ${prog.description}`,
    });
    setTitle(cloned.title);
    setDescription(cloned.description);
    setWeeks(cloned.targetWeeks);
    setLevel(cloned.level);
    setDays(cloned.days);
    if (cloned.days.length > 0) {
      setActiveDayId(cloned.days[0].id);
    }
    if (athleteId) {
      setTargetAthleteId(athleteId);
    }
    setActiveView("create");
  };

  // Publish / Save New Program OR Update Existing Program In Place
  const handlePublishProgram = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const normalizedDays: ProgramDay[] = days.map((d) => ({
      ...d,
      prescriptions: sortPrescriptionsBySection(d.prescriptions),
    }));
    const derivedFocus = deriveProgramFocus(normalizedDays);

    if (editingProgramId) {
      const updatedProg: Program = {
        id: editingProgramId,
        title: title.trim(),
        description: description.trim() || "Structured periodization block.",
        coachId: currentUser.id,
        coachName: currentUser.name,
        targetWeeks: weeks,
        level,
        focus: derivedFocus,
        days: normalizedDays,
      };
      updateProgram(updatedProg);
      soundController.playLevelUp();
      setSavedNotice(true);
      setTimeout(() => {
        setSavedNotice(false);
        setEditingProgramId(null);
        setActiveView("library");
        setAssignSuccessNotice(
          `Updated "${updatedProg.title}"! Assigned athletes now see the updated exercises and schedule.`
        );
        setTimeout(() => setAssignSuccessNotice(null), 4000);
      }, 800);
      return;
    }

    const newProg: Program = {
      id: `prog-${Date.now()}`,
      title: title.trim(),
      description: description.trim() || "Structured periodization block.",
      coachId: currentUser.id,
      coachName: currentUser.name,
      targetWeeks: weeks,
      level,
      focus: derivedFocus,
      days: normalizedDays,
    };

    addProgram(newProg);
    soundController.playLevelUp();
    setSavedNotice(true);

    if (targetAthleteId) {
      const targetAth = state.athletes.find(a => a.id === targetAthleteId);
      const programWeekdays = extractProgramWeekdays(newProg);
      updateAthleteProfile(targetAthleteId, {
        assignedProgramId: newProg.id,
        assignedProgramTitle: newProg.title,
        ...(programWeekdays.length > 0 ? { scheduledWeekdays: programWeekdays } : {}),
      });
      setTimeout(() => {
        setSavedNotice(false);
        setActiveView("library");
        setTargetAthleteId("");
        setAssignSuccessNotice(
          `Custom program "${newProg.title}" created and directly assigned to ${targetAth?.name || "the athlete"}!`
        );
        setTimeout(() => setAssignSuccessNotice(null), 4000);
      }, 1200);
    } else {
      setTimeout(() => {
        setSavedNotice(false);
        setActiveView("library");
        setAssignSuccessNotice(
          `Program "${newProg.title}" saved. Click "Assign" on the card when you are ready to assign athletes.`
        );
        setTimeout(() => setAssignSuccessNotice(null), 5000);
      }, 1200);
    }
  };

  // Current active day object
  const currentDay = days.find(d => d.id === activeDayId) || days[0];
  const [reorderAnnouncement, setReorderAnnouncement] = useState("");

  const handleReorderRx = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (!currentDay || fromIndex === toIndex) return;
      const ordered = sortPrescriptionsBySection(currentDay.prescriptions);
      const moved = ordered[fromIndex];
      if (!moved) return;
      const movedSection = getPrescriptionSection(moved);
      // Clamp reordering inside the dragged exercise's section so section order stays Warm-up -> Activation -> Main
      const sectionIndices = ordered
        .map((rx, idx) => (getPrescriptionSection(rx) === movedSection ? idx : -1))
        .filter((idx) => idx >= 0);
      const minIdx = sectionIndices[0] ?? fromIndex;
      const maxIdx = sectionIndices[sectionIndices.length - 1] ?? fromIndex;
      const clampedTo = Math.max(minIdx, Math.min(maxIdx, toIndex));
      if (clampedTo === fromIndex) return;
      setDays((prevDays) =>
        prevDays.map((d) =>
          d.id === currentDay.id
            ? { ...d, prescriptions: reorderArray(sortPrescriptionsBySection(d.prescriptions), fromIndex, clampedTo) }
            : d
        )
      );
      soundController.playPop();
      setReorderAnnouncement(
        tx(
          `Moved ${moved.exerciseName} inside ${PROGRAM_SECTION_META[movedSection].labelEn}`,
          `${moved.exerciseName} movido dentro de ${PROGRAM_SECTION_META[movedSection].labelEs}`
        )
      );
    },
    [currentDay, tx]
  );

  const { draggingIndex, setRowRef, getHandleProps } = useExerciseDragReorder({
    itemCount: currentDay?.prescriptions.length ?? 0,
    onReorder: handleReorderRx,
  });

  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Toast / Notification Banners */}
      {assignSuccessNotice && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl bg-success/15 border border-success/30 text-success text-xs font-semibold flex items-center justify-between shadow-xs animate-in fade-in slide-in-from-top-2 duration-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-success" />
            <span>{assignSuccessNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setAssignSuccessNotice(null)}
            className="text-success/80 hover:text-success p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {deleteNotice && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl bg-destructive/15 border border-destructive/30 text-destructive text-xs font-semibold flex items-center justify-between shadow-xs animate-in fade-in duration-200"
        >
          <div className="flex items-center gap-2">
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>{deleteNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setDeleteNotice(null)}
            className="text-destructive/80 hover:text-destructive p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Segmented Sub-Navigation: Clean, modern & simple for coaches */}
      <div className="flex items-center justify-between gap-3 p-1.5 bg-card border border-border rounded-2xl shadow-xs">
        <div className="flex items-center gap-1.5 flex-1 sm:flex-initial">
          <button
            type="button"
            onClick={() => {
              soundController.playPop();
              setActiveView("library");
            }}
            className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-bold transition-[background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer ${
              activeView === "library"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{tx("Program Library", "Biblioteca de Programas")}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                activeView === "library" ? "bg-primary-foreground/15 text-primary-foreground" : "bg-secondary text-muted-foreground"
              }`}
            >
              {state.programs.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              soundController.playPop();
              setEditingProgramId(null);
              setActiveView("create");
            }}
            className={`flex-1 sm:flex-initial px-4 py-2 rounded-xl text-xs font-bold transition-[background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] flex items-center justify-center gap-2 cursor-pointer ${
              activeView === "create"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>
              {editingProgramId
                ? tx("Editing Program", "Editando Programa")
                : tx("+ Create Program", "+ Crear Programa")}
            </span>
          </button>
        </div>

        {activeView === "library" && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              soundController.playPop();
              setEditingProgramId(null);
              setTitle("");
              setDescription("");
              setTargetAthleteId("");
              setActiveView("create");
            }}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer border-brand/30 text-brand hover:bg-brand/10"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{tx("New Program", "Nuevo Programa")}</span>
          </Button>
        )}
      </div>

      {/* ========================================================================= */}
      {/* VIEW 1: PROGRAM LIBRARY & ATHLETE ASSIGNMENT                             */}
      {/* ========================================================================= */}
      {activeView === "library" && (
        <div className="space-y-4 animate-in fade-in duration-200">
          {state.programs.length === 0 ? (
            <Card className="border-dashed border-2 border-border p-10 text-center rounded-2xl bg-card/50">
              <div className="max-w-md mx-auto space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-brand/10 text-brand flex items-center justify-center mx-auto">
                  <Layers className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-foreground">{tx("No Programs in Library Yet", "Aún No Hay Programas en la Biblioteca")}</h3>
                <p className="text-xs text-muted-foreground">
                  {tx(
                    "Build custom periodized templates with sets, reps, and target weights, then assign them directly to your athletes or squads.",
                    "Crea plantillas personalizadas con series, repeticiones y cargas, y asígnalas directamente a tus atletas o grupos."
                  )}
                </p>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  onClick={() => setActiveView("create")}
                  className="gap-2 font-bold cursor-pointer mt-2"
                >
                  <Plus className="w-4 h-4" /> {tx("Create Your First Program", "Crear Tu Primer Programa")}
                </Button>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-3.5">
              {state.programs.map(prog => {
                const assignedAthletes = state.athletes.filter(
                  a => a.assignedProgramId === prog.id
                );
                const isAssigned = assignedAthletes.length > 0;
                const isExpanded = expandedProgramId === prog.id;

                return (
                  <Card
                    key={prog.id}
                    className="border-border bg-card hover:border-brand/40 transition-colors duration-150 rounded-2xl overflow-hidden"
                  >
                    <div className="p-4 sm:p-5 space-y-3">
                      {/* Top Row: Title, Level, Duration Badges */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-bold text-base text-foreground">{prog.title}</h3>
                            <Badge variant="outline" className="capitalize text-[11px] font-semibold">
                              {prog.level}
                            </Badge>
                            {(() => {
                              const focusMeta = getProgramFocusMeta(prog.focus ?? deriveProgramFocus(prog.days));
                              if (!focusMeta) return null;
                              return (
                                <Badge variant="outline" className={`text-[11px] font-semibold border ${focusMeta.badgeClass}`}>
                                  {tx(focusMeta.labelEn, focusMeta.labelEs)}
                                </Badge>
                              );
                            })()}
                          </div>
                          <p className="text-xs text-muted-foreground line-clamp-2">{prog.description}</p>
                        </div>

                        {/* Quick Program Stats */}
                        <div className="flex items-center gap-2 shrink-0 text-xs text-muted-foreground flex-wrap">
                          <span className="inline-flex items-center gap-1 bg-secondary/60 px-2.5 py-1 rounded-lg">
                            <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                            <strong className="text-foreground">{prog.targetWeeks}</strong> {tx("wks", "sem")}
                          </span>
                          <span className="inline-flex items-center gap-1 bg-secondary/60 px-2.5 py-1 rounded-lg">
                            <Dumbbell className="w-3.5 h-3.5 text-muted-foreground" />
                            <strong className="text-foreground">{prog.days.length}</strong> {tx("days/wk", "días/sem")}
                          </span>
                        </div>
                      </div>

                      {/* Middle Row: Assigned Athletes Preview */}
                      <div className="pt-2 border-t border-border/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {isAssigned ? (
                            <Badge variant="outline" className="gap-1.5 font-semibold text-xs py-1 px-2.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                              <Users className="w-3.5 h-3.5" />
                              <span>{assignedAthletes.length} {tx("Athletes Assigned", "Atletas Asignados")}</span>
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-muted-foreground text-xs py-1 px-2.5">
                              {tx("Not assigned to any athlete", "Sin atletas asignados")}
                            </Badge>
                          )}

                          {isAssigned && (
                            <span className="text-[11px] text-muted-foreground truncate max-w-xs hidden md:inline">
                              {assignedAthletes.slice(0, 3).map(a => a.name).join(", ")}
                              {assignedAthletes.length > 3 && ` +${assignedAthletes.length - 3} ${tx("more", "más")}`}
                            </span>
                          )}
                        </div>

                        {/* Direct Action Buttons: Assign Athletes & Remove */}
                        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setExpandedProgramId(isExpanded ? null : prog.id)}
                            className="text-xs gap-1 text-muted-foreground hover:text-foreground h-9 px-2.5 cursor-pointer"
                          >
                            <span>{isExpanded ? tx("Hide Days", "Ocultar Días") : tx("View Days", "Ver Días")}</span>
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </Button>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleEditProgram(prog)}
                            className="text-xs gap-1 h-9 px-2.5 cursor-pointer border-border hover:bg-secondary text-foreground"
                            title={tx("Edit exercises, weights, or weekdays directly for assigned athletes", "Editar ejercicios, cargas o días directamente para atletas asignados")}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{tx("Edit", "Editar")}</span>
                          </Button>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleCloneAndCustomize(prog)}
                            className="text-xs gap-1 h-9 px-2.5 cursor-pointer border-border hover:bg-secondary text-muted-foreground hover:text-foreground"
                            title={tx("Clone this template into the builder to customize for an athlete", "Clonar esta plantilla en el constructor para personalizarla")}
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span className="hidden lg:inline">{tx("Clone & Tweak", "Clonar")}</span>
                          </Button>

                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={() => handleOpenAssignModal(prog)}
                            className="h-9 px-3.5 text-xs font-bold gap-1.5 shadow-xs cursor-pointer min-h-[36px]"
                            title={`${tx("Assign", "Asignar")} ${prog.title}`}
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>{tx("Assign Athletes", "Asignar Atletas")}</span>
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmDeleteProg(prog)}
                            className="h-9 w-9 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-xl cursor-pointer"
                            title={`${tx("Delete program", "Eliminar programa")} ${prog.title}`}
                            aria-label={`${tx("Delete program", "Eliminar programa")} ${prog.title}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>

                      {/* Collapsible Days & Exercise Prescriptions Breakdown */}
                      {isExpanded && (
                        <div className="pt-3 border-t border-border/80 space-y-2.5 animate-in fade-in duration-200">
                          <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block">
                            {tx("Training Schedule & Prescriptions", "Calendario y Prescripciones")} ({prog.days.length} {tx("Days", "Días")})
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {prog.days.map(d => {
                              const dayFocus = getProgramFocusMeta(d.focus);
                              const grouped = groupPrescriptionsBySection(d.prescriptions);
                              const hasSections = grouped.warmup.length > 0 || grouped.activation.length > 0;
                              return (
                                <div
                                  key={d.id}
                                  className="p-3 rounded-xl bg-secondary/40 border border-border/70 space-y-1.5 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-bold text-foreground block truncate">{d.name}</span>
                                    {dayFocus && (
                                      <Badge variant="outline" className={`text-[10px] shrink-0 border ${dayFocus.badgeClass}`}>
                                        {tx(dayFocus.labelEn, dayFocus.labelEs)}
                                      </Badge>
                                    )}
                                  </div>
                                  {hasSections ? (
                                    <div className="space-y-2">
                                      {PROGRAM_SECTIONS.map((sec) => {
                                        const items = grouped[sec];
                                        if (items.length === 0) return null;
                                        const meta = PROGRAM_SECTION_META[sec];
                                        return (
                                          <div key={sec} className="space-y-1">
                                            <span className={`inline-flex px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${meta.badgeClass}`}>
                                              {tx(meta.labelEn, meta.labelEs)}
                                            </span>
                                            {items.map(({ rx }) => (
                                              <div
                                                key={rx.id}
                                                className="flex items-center justify-between text-[11px] text-muted-foreground"
                                              >
                                                <span className="truncate max-w-[180px] font-medium text-foreground">
                                                  {rx.exerciseName}
                                                </span>
                                                <span className="font-mono text-muted-foreground shrink-0">
                                                  {formatPrescriptionTarget(
                                                    rx,
                                                    resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName),
                                                    locale
                                                  )}
                                                </span>
                                              </div>
                                            ))}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div className="space-y-1">
                                      {grouped.main.map(({ rx }) => (
                                        <div
                                          key={rx.id}
                                          className="flex items-center justify-between text-[11px] text-muted-foreground"
                                        >
                                          <span className="truncate max-w-[180px] font-medium text-foreground">
                                            {rx.exerciseName}
                                          </span>
                                          <span className="font-mono text-muted-foreground shrink-0">
                                            {formatPrescriptionTarget(
                                              rx,
                                              resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName),
                                              locale
                                            )}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 2: STREAMLINED PROGRAM BUILDER (Clean, No Clutter, One Day at a Time)*/}
      {/* ========================================================================= */}
      {activeView === "create" && (
        <form onSubmit={handlePublishProgram} className="space-y-4 animate-in fade-in duration-200">
          {/* Card 1: Program Essentials */}
          <Card className="border-border shadow-xs rounded-2xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Program Essentials</CardTitle>
                  <CardDescription className="text-xs">
                    Define block duration, target experience tier, and coaching rationale.
                  </CardDescription>
                </div>
                <Badge variant="secondary" className="text-xs">Step 1</Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="program-title-input"
                  className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block"
                >
                  Program Name
                </label>
                <Input
                  id="program-title-input"
                  name="programTitle"
                  type="text"
                  placeholder="e.g. Verin FC — Fuerza Block B"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  required
                  autoComplete="off"
                  className="min-h-[44px] text-sm font-semibold rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Duration Pills */}
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                    Duration (Weeks)
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[4, 6, 8, 12].map(numWeeks => (
                      <button
                        key={numWeeks}
                        type="button"
                        onClick={() => {
                          soundController.playPop();
                          setWeeks(numWeeks);
                        }}
                        className={`h-11 rounded-xl text-xs font-bold transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] border cursor-pointer ${
                          weeks === numWeeks
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card text-muted-foreground border-border hover:bg-secondary/60"
                        }`}
                      >
                        {numWeeks} Wks
                      </button>
                    ))}
                  </div>
                </div>

                {/* Level Pills */}
                <div className="space-y-1.5">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                    Experience Level
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["beginner", "intermediate", "advanced"] as const).map(lvl => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => {
                          soundController.playPop();
                          setLevel(lvl);
                        }}
                        className={`h-11 rounded-xl text-xs font-bold capitalize transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] border cursor-pointer ${
                          level === lvl
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card text-muted-foreground border-border hover:bg-secondary/60"
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Personalize for Specific Athlete (Optional) */}
              <div className="p-3.5 rounded-xl bg-brand/5 border border-brand/20 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-brand" />
                    <label htmlFor="target-athlete-select" className="text-xs font-bold text-foreground">
                      Personalize for Specific Athlete (Optional)
                    </label>
                  </div>
                  {targetAthleteId && (
                    <Badge variant="secondary" className="text-[10px]">
                      1-on-1 Custom Block
                    </Badge>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Building a tailored program for one athlete? Select them below to automatically assign this custom block upon saving.
                </p>
                <select
                  id="target-athlete-select"
                  value={targetAthleteId}
                  onChange={e => {
                    const athId = e.target.value;
                    setTargetAthleteId(athId);
                    const ath = state.athletes.find(a => a.id === athId);
                    if (ath && (!title || title.startsWith("Verin") || title.startsWith("RcTraining") || title === "")) {
                      setTitle(`${ath.name} - Personalized Block`);
                    }
                  }}
                  className="w-full text-xs bg-card text-foreground border border-border rounded-xl px-3 py-2 font-medium focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <option value="">None (Save to General Library)</option>
                  {state.athletes.map(ath => (
                    <option key={ath.id} value={ath.id}>
                      {ath.name} {ath.squad ? `(${ath.squad})` : ""} — Current: {ath.assignedProgramTitle || "Unassigned"}
                    </option>
                  ))}
                </select>
                {targetAthleteId && (
                  <div className="text-[11px] text-brand font-semibold flex items-center gap-1.5 pt-0.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      Will automatically assign directly to{" "}
                      {state.athletes.find(a => a.id === targetAthleteId)?.name} when saved.
                    </span>
                  </div>
                )}
              </div>

              {/* Rationale / Description */}
              <div className="space-y-1.5">
                <label
                  htmlFor="program-desc-input"
                  className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block"
                >
                  Block Focus &amp; Periodization Rationale
                </label>
                <Input
                  id="program-desc-input"
                  name="programDescription"
                  type="text"
                  placeholder="Target goals, volume ramps, and deload scheduling…"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  autoComplete="off"
                  className="min-h-[44px] text-xs rounded-xl"
                />
              </div>
            </CardContent>
          </Card>

          {/* Card 2: Training Days & Prescriptions (Tabbed to avoid vertical clutter) */}
          <Card className="border-border rounded-2xl">
            <CardHeader className="pb-3 border-b border-border/80">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Training Days &amp; Exercises</CardTitle>
                  <CardDescription className="text-xs">
                    Configure exercise targets, rep schemes, and rest intervals per day.
                  </CardDescription>
                </div>
                <Badge variant="secondary" className="text-xs">Step 2</Badge>
              </div>

              {/* Horizontal Day Tabs: Clean & uncluttered */}
              <div className="flex items-center gap-2 w-full min-w-0 overflow-x-auto touch-pan-x overscroll-x-contain pt-3 pb-1 no-scrollbar">
                {days.map((day, idx) => (
                  <button
                    key={day.id}
                    type="button"
                    onClick={() => {
                      soundController.playPop();
                      setActiveDayId(day.id);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 border transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] cursor-pointer flex items-center gap-1.5 touch-manipulation select-none ${
                      activeDayId === day.id
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-secondary/60 text-muted-foreground border-border hover:bg-secondary"
                    }`}
                  >
                    <span>Day {idx + 1}</span>
                    <span className="text-[10px] opacity-80 font-normal">
                      ({day.prescriptions.length} ex)
                    </span>
                  </button>
                ))}

                <button
                  type="button"
                  onClick={handleAddDay}
                  className="px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border border-dashed border-border hover:border-brand/60 text-brand bg-brand/5 hover:bg-brand/10 transition-[background-color,border-color] duration-150 ease-[var(--ease-out)] active:scale-[0.98] cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Day</span>
                </button>
              </div>
            </CardHeader>

            <CardContent className="space-y-4 pt-4">
              {currentDay && (
                <div className="space-y-4">
                  {/* Active Day Header & Actions */}
                  <div className="space-y-3 p-3 rounded-xl bg-secondary/40 border border-border">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex-1">
                        <Input
                          type="text"
                          value={currentDay.name}
                          onChange={e => {
                            const val = e.target.value;
                            setDays(d =>
                              d.map(item => (item.id === currentDay.id ? { ...item, name: val } : item))
                            );
                          }}
                          className="font-bold text-sm h-10 bg-card rounded-lg"
                          placeholder="e.g. Day 1: Heavy Lower Body"
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="default"
                        size="sm"
                        onClick={() => {
                          setVisualPickerDayId(currentDay.id);
                          setPickerTargetRxId(null);
                          setPickerTargetSection("main");
                          setPickerSearch("");
                          setPickerMuscle("all");
                        }}
                        className="text-xs gap-1.5 font-bold cursor-pointer shadow-xs h-9 px-3"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>Search 708 Exercises</span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleAddExerciseToDay(currentDay.id, "main")}
                        className="text-xs gap-1 h-9 px-3 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Quick Add
                      </Button>

                      {days.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveDay(currentDay.id)}
                          className="text-xs text-destructive hover:bg-destructive/10 h-9 px-2 cursor-pointer"
                          title="Remove this training day"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Weekday Selector Chips for Daily Coach Schedule */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
                      {tx("Runs on:", "Días:")}
                    </span>
                    {ALL_WEEKDAYS.map((wd) => {
                      const active = (currentDay.weekdays || []).includes(wd);
                      return (
                        <button
                          key={wd}
                          type="button"
                          onClick={() => {
                            soundController.playPop();
                            setDays((prev) =>
                              prev.map((item) => {
                                if (item.id !== currentDay.id) return item;
                                const list = item.weekdays || [];
                                const next = list.includes(wd)
                                  ? list.filter((d) => d !== wd)
                                  : [...list, wd];
                                return { ...item, weekdays: next };
                              })
                            );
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
                  {/* Day Focus Selector Chips (Strength, Hypertrophy, HIIT, Power, etc.) */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-border/60">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
                      {tx("Focus:", "Enfoque:")}
                    </span>
                    {PROGRAM_FOCUS_OPTIONS.map((opt) => {
                      const active = currentDay.focus === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            soundController.playPop();
                            setDays((prev) =>
                              prev.map((item) =>
                                item.id === currentDay.id
                                  ? { ...item, focus: active ? undefined : opt.id as ProgramFocus }
                                  : item
                              )
                            );
                          }}
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? opt.badgeClass
                              : "bg-card text-muted-foreground border-border hover:text-foreground"
                          }`}
                        >
                          {tx(opt.labelEn, opt.labelEs)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                  {/* Sectioned Prescriptions List: Warm-up -> Activation -> Main Set */}
                  <div className="space-y-3">
                    {currentDay.prescriptions.length > 1 && (
                      <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <GripVertical className="w-3.5 h-3.5 text-brand/80 shrink-0" aria-hidden="true" />
                          <span>
                            {tx(
                              "Drag or use arrows inside each section; use the section selector to move across blocks",
                              "Arrastra o usa las flechas dentro de cada bloque; usa el selector para cambiar de bloque"
                            )}
                          </span>
                        </span>
                        <span className="sr-only" role="status" aria-live="polite">
                          {reorderAnnouncement}
                        </span>
                      </div>
                    )}

                    {(() => {
                      const groupedSections = groupPrescriptionsBySection(currentDay.prescriptions);
                      return PROGRAM_SECTIONS.map((sec) => {
                        const secMeta = PROGRAM_SECTION_META[sec];
                        const secItems = groupedSections[sec];
                        const isCollapsed = collapsedSections[sec];
                        const canReorderInSec = secItems.length > 1;

                        return (
                          <div
                            key={sec}
                            data-program-section={sec}
                            className="rounded-2xl border border-border bg-secondary/20 overflow-hidden"
                          >
                            <div className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-secondary/40 border-b border-border/60">
                              <button
                                type="button"
                                aria-expanded={!isCollapsed}
                                onClick={() =>
                                  setCollapsedSections((prev) => ({
                                    ...prev,
                                    [sec]: !prev[sec],
                                  }))
                                }
                                className="flex items-center gap-2 min-h-[36px] text-left cursor-pointer"
                              >
                                {isCollapsed ? (
                                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
                                )}
                                <span
                                  className={`px-2 py-0.5 rounded-md border text-[11px] font-bold uppercase tracking-wider ${secMeta.badgeClass}`}
                                >
                                  {tx(secMeta.labelEn, secMeta.labelEs)}
                                </span>
                                <span className="text-[11px] font-mono text-muted-foreground tabular-nums">
                                  ({secItems.length})
                                </span>
                                <span className="hidden sm:inline text-[11px] text-muted-foreground">
                                  {tx(secMeta.hintEn, secMeta.hintEs)}
                                </span>
                              </button>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setVisualPickerDayId(currentDay.id);
                                    setPickerTargetRxId(null);
                                    setPickerTargetSection(sec);
                                    setPickerSearch("");
                                    setPickerMuscle("all");
                                  }}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-card border border-border text-[11px] font-semibold text-brand hover:bg-secondary cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Search className="w-3 h-3" aria-hidden="true" />
                                  <span>{tx("Search", "Buscar")}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleAddExerciseToDay(currentDay.id, sec)}
                                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-card border border-border text-[11px] font-semibold text-foreground hover:bg-secondary cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Plus className="w-3 h-3" aria-hidden="true" />
                                  <span>{tx("Add", "Añadir")}</span>
                                </button>
                              </div>
                            </div>

                            {!isCollapsed && (
                              <div className="p-2.5 space-y-2.5">
                                {secItems.length === 0 ? (
                                  <p className="text-[11px] text-muted-foreground text-center py-3">
                                    {tx(
                                      `No ${secMeta.labelEn.toLowerCase()} exercises yet.`,
                                      `Aún no hay ejercicios de ${secMeta.labelEs.toLowerCase()}.`
                                    )}
                                  </p>
                                ) : (
                                  secItems.map(({ rx, globalIndex: rxIndex, sectionIndex }) => {
                                    const rxThumb = resolveExerciseThumbnail(rx.exerciseId, rx.exerciseName);
                                    const rxMeta = resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName);
                                    const rxTm = rxMeta?.trackingMethod || "weight_reps";
                                    const rxUsesLoad = exerciseUsesLoad(rxMeta);
                                    const isDragging = draggingIndex === rxIndex;
                                    const canReorder = canReorderInSec;

                                    return (
                                      <div
                                        key={rx.id}
                                        ref={setRowRef(rxIndex)}
                                        data-rx-index={rxIndex}
                                        className={`relative p-3.5 rounded-xl border bg-card flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs shadow-xs ${
                                          isDragging
                                            ? "border-brand/70 ring-2 ring-brand/35 shadow-xl bg-card/95 select-none"
                                            : "border-border"
                                        }`}
                                      >
                                        {/* Drag Handle + Exercise Info & Thumbnail */}
                                        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                                          {canReorder && (
                                            <button
                                              type="button"
                                              {...getHandleProps(rxIndex)}
                                              aria-label={tx(
                                                `Drag to reorder ${rx.exerciseName} (${sectionIndex + 1} of ${secItems.length} in ${secMeta.labelEn})`,
                                                `Arrastrar para reordenar ${rx.exerciseName} (${sectionIndex + 1} de ${secItems.length} en ${secMeta.labelEs})`
                                              )}
                                              title={tx("Drag up or down to reorder", "Arrastra arriba o abajo para reordenar")}
                                              className={`-ml-1.5 min-h-[44px] w-9 sm:w-10 rounded-xl flex flex-col items-center justify-center shrink-0 select-none cursor-grab active:cursor-grabbing transition-colors ${
                                                isDragging
                                                  ? "bg-brand/15 text-brand"
                                                  : "text-muted-foreground hover:text-foreground hover:bg-secondary/80"
                                              }`}
                                            >
                                              <GripVertical className="w-4 h-4" aria-hidden="true" />
                                              <span className="text-[9px] font-mono font-bold leading-none tabular-nums opacity-75">
                                                {sectionIndex + 1}
                                              </span>
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            onClick={() => setPreviewExercise({ id: rx.exerciseId, name: rx.exerciseName })}
                                            className="w-11 h-11 rounded-xl bg-secondary/80 border border-border overflow-hidden shrink-0 group relative p-0.5 cursor-pointer hover:border-brand/60"
                                            title="Inspect 2-pose movement demonstration"
                                          >
                                            {rxThumb ? (
                                              <img
                                                src={rxThumb}
                                                alt={rx.exerciseName}
                                                loading="lazy"
                                                className="w-full h-full object-contain"
                                              />
                                            ) : (
                                              <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                                                <Dumbbell className="w-5 h-5" />
                                              </div>
                                            )}
                                            <div className="absolute inset-0 bg-background/75 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                              <Eye className="w-3.5 h-3.5 text-foreground" />
                                            </div>
                                          </button>

                                          <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="font-bold text-foreground text-xs truncate">
                                                {rx.exerciseName}
                                              </span>
                                              <button
                                                type="button"
                                                onClick={() => setPreviewExercise({ id: rx.exerciseId, name: rx.exerciseName })}
                                                className="text-[10px] font-medium text-brand hover:underline inline-flex items-center gap-0.5 cursor-pointer bg-brand/5 px-1.5 py-0.5 rounded border border-brand/20 shrink-0"
                                              >
                                                <Eye className="w-2.5 h-2.5 text-brand" />
                                                <span>Poses</span>
                                              </button>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-2 mt-1">
                                              <select
                                                aria-label="Change exercise"
                                                value={rx.exerciseId}
                                                onChange={e => {
                                                  const ex = fullExerciseCatalog.find(x => x.id === e.target.value);
                                                  if (!ex) return;
                                                  const defaults = buildDefaultPrescriptionForSectionAndFocus(
                                                    ex,
                                                    getPrescriptionSection(rx),
                                                    currentDay.focus
                                                  );
                                                  setDays(d =>
                                                    d.map(item =>
                                                      item.id === currentDay.id
                                                        ? {
                                                            ...item,
                                                            prescriptions: sortPrescriptionsBySection(
                                                              item.prescriptions.map(p =>
                                                                p.id === rx.id
                                                                  ? { ...p, ...defaults }
                                                                  : p
                                                              )
                                                            )
                                                          }
                                                        : item
                                                    )
                                                  );
                                                }}
                                                className="text-[11px] font-medium bg-secondary text-foreground border border-border rounded-lg px-2 py-1 truncate min-w-0 flex-1 max-w-[180px]"
                                              >
                                                {fullExerciseCatalog.slice(0, 50).map(ex => (
                                                  <option key={ex.id} value={ex.id}>
                                                    {ex.name}
                                                  </option>
                                                ))}
                                                {!fullExerciseCatalog.slice(0, 50).some(ex => ex.id === rx.exerciseId) && (
                                                  <option value={rx.exerciseId}>{rx.exerciseName}</option>
                                                )}
                                              </select>

                                              <select
                                                aria-label={tx(`Section for ${rx.exerciseName}`, `Bloque para ${rx.exerciseName}`)}
                                                value={sec}
                                                onChange={(e) =>
                                                  handleMoveRxToSection(
                                                    currentDay.id,
                                                    rx.id,
                                                    e.target.value as ProgramSection
                                                  )
                                                }
                                                className={`text-[10px] font-bold border rounded-lg px-2 py-1 cursor-pointer shrink-0 ${secMeta.badgeClass}`}
                                              >
                                                {PROGRAM_SECTIONS.map((optSec) => (
                                                  <option key={optSec} value={optSec} className="bg-card text-foreground">
                                                    {tx(
                                                      PROGRAM_SECTION_META[optSec].labelEn,
                                                      PROGRAM_SECTION_META[optSec].labelEs
                                                    )}
                                                  </option>
                                                ))}
                                              </select>

                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setVisualPickerDayId(currentDay.id);
                                                  setPickerTargetRxId(rx.id);
                                                  setPickerTargetSection(sec);
                                                  setPickerSearch("");
                                                  setPickerMuscle("all");
                                                }}
                                                className="text-[11px] font-semibold text-brand hover:underline cursor-pointer whitespace-nowrap shrink-0"
                                              >
                                                Search RepDB
                                              </button>
                                            </div>
                                          </div>
                                        </div>

                                        {/* Stepper Inputs: Sets, Reps/Hold/Time, and conditional Load */}
                                        <div className="flex flex-wrap items-center gap-2 shrink-0 self-stretch md:self-center">
                                          <div className="flex items-center gap-1 bg-secondary/50 px-2.5 py-1 rounded-xl border border-border/60">
                                            <span className="text-[10px] font-bold text-muted-foreground uppercase">Sets</span>
                                            <NumericField
                                              value={rx.sets}
                                              min={1}
                                              max={12}
                                              clearOnZero={false}
                                              emptyFallbackValue={1}
                                              aria-label={`${rx.exerciseName || "Exercise"} sets`}
                                              onValueChange={s => {
                                                setDays(d =>
                                                  d.map(item =>
                                                    item.id === currentDay.id
                                                      ? {
                                                          ...item,
                                                          prescriptions: item.prescriptions.map(p =>
                                                            p.id === rx.id ? { ...p, sets: s } : p
                                                          )
                                                        }
                                                      : item
                                                  )
                                                );
                                              }}
                                              className="w-10 h-8 px-1 py-0 text-center bg-card rounded font-bold text-xs md:text-xs tabular-nums border border-border focus:outline-brand"
                                            />
                                          </div>

                                          <div className="flex items-center gap-1 bg-secondary/50 px-2.5 py-1 rounded-xl border border-border/60">
                                            <span className="text-[10px] font-bold text-muted-foreground uppercase">
                                              {rxTm === "isometric"
                                                ? tx("Hold", "Tiempo")
                                                : rxTm === "distance_duration"
                                                  ? tx("Time", "Dur.")
                                                  : "Reps"}
                                            </span>
                                            <input
                                              type="text"
                                              value={rx.repTarget}
                                              placeholder={
                                                rxTm === "isometric"
                                                  ? "45s"
                                                  : rxTm === "distance_duration"
                                                    ? "15 min"
                                                    : "8-10"
                                              }
                                              onChange={e => {
                                                const r = e.target.value;
                                                setDays(d =>
                                                  d.map(item =>
                                                    item.id === currentDay.id
                                                      ? {
                                                          ...item,
                                                          prescriptions: item.prescriptions.map(p =>
                                                            p.id === rx.id ? { ...p, repTarget: r } : p
                                                          )
                                                        }
                                                      : item
                                                  )
                                                );
                                              }}
                                              className="w-14 h-8 text-center bg-card rounded font-bold text-xs tabular-nums border border-border focus:outline-brand"
                                            />
                                          </div>

                                          {rxUsesLoad || rxTm === "bodyweight_reps" ? (
                                            <div className="flex items-center gap-1 bg-secondary/50 px-2.5 py-1 rounded-xl border border-border/60">
                                              <span className="text-[10px] font-bold text-muted-foreground uppercase">
                                                {rxTm === "bodyweight_reps" ? "+kg" : "Load (kg)"}
                                              </span>
                                              <NumericField
                                                value={rx.targetLoadKg || 0}
                                                min={0}
                                                max={1000}
                                                allowDecimal
                                                aria-label={`${rx.exerciseName || "Exercise"} load kg`}
                                                onValueChange={l => {
                                                  setDays(d =>
                                                    d.map(item =>
                                                      item.id === currentDay.id
                                                        ? {
                                                            ...item,
                                                            prescriptions: item.prescriptions.map(p =>
                                                              p.id === rx.id ? { ...p, targetLoadKg: l } : p
                                                            )
                                                          }
                                                        : item
                                                    )
                                                  );
                                                }}
                                                className="w-14 h-8 px-1 py-0 text-center bg-card rounded font-bold text-xs md:text-xs tabular-nums border border-border focus:outline-brand"
                                              />
                                            </div>
                                          ) : (
                                            <Badge
                                              variant="secondary"
                                              className="h-8 px-2.5 text-[10px] font-mono text-muted-foreground"
                                            >
                                              {rxTm === "isometric"
                                                ? tx("Timed • No Load", "Tiempo • Sin Carga")
                                                : tx("Cardio • Timed", "Cardio • Tiempo")}
                                            </Badge>
                                          )}

                                          <div className="flex items-center gap-1 ml-auto md:ml-0">
                                            {canReorder && (
                                              <>
                                                <button
                                                  type="button"
                                                  disabled={sectionIndex === 0}
                                                  onClick={() => handleReorderRx(rxIndex, rxIndex - 1)}
                                                  aria-label={tx(`Move ${rx.exerciseName} up`, `Subir ${rx.exerciseName}`)}
                                                  title={tx("Move up", "Subir")}
                                                  className="w-9 h-9 rounded-lg border border-border/70 bg-secondary/40 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                                >
                                                  <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                                <button
                                                  type="button"
                                                  disabled={sectionIndex === secItems.length - 1}
                                                  onClick={() => handleReorderRx(rxIndex, rxIndex + 1)}
                                                  aria-label={tx(`Move ${rx.exerciseName} down`, `Bajar ${rx.exerciseName}`)}
                                                  title={tx("Move down", "Bajar")}
                                                  className="w-9 h-9 rounded-lg border border-border/70 bg-secondary/40 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary cursor-pointer transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                                >
                                                  <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                                                </button>
                                              </>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => handleRemoveRx(currentDay.id, rx.id)}
                                              aria-label={tx(`Remove ${rx.exerciseName}`, `Eliminar ${rx.exerciseName}`)}
                                              className="w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer transition-colors"
                                              title="Remove exercise"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      });
                    })()}

                    {/* Persistent Bottom Multi-Exercise Action Bar */}
                    {currentDay.prescriptions.length > 0 && (
                      <div className="p-3 rounded-xl border border-dashed border-brand/40 bg-brand/[0.03] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {tx(
                            `${currentDay.prescriptions.length} exercise(s) on this day`,
                            `${currentDay.prescriptions.length} ejercicio(s) en este día`
                          )}
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleAddExerciseToDay(currentDay.id)}
                            className="h-9 px-3 text-xs gap-1.5 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{tx("Quick Add Row", "Añadir Fila")}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={() => {
                              setVisualPickerDayId(currentDay.id);
                              setPickerTargetRxId(null);
                              setPickerTargetSection("main");
                              setPickerSearch("");
                              setPickerMuscle("all");
                            }}
                            className="h-9 px-3 text-xs gap-1.5 font-bold cursor-pointer shadow-xs"
                          >
                            <Search className="w-3.5 h-3.5" />
                            <span>{tx("Add More Exercises", "Añadir Más Ejercicios")}</span>
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>

            <CardFooter className="bg-card border-t border-border flex items-center justify-between p-4 rounded-b-2xl">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingProgramId(null);
                  setActiveView("library");
                }}
                className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Cancel
              </Button>

              <Button
                type="submit"
                variant="default"
                disabled={savedNotice}
                className="min-h-[44px] px-6 text-xs font-bold gap-2 cursor-pointer shadow-xs"
              >
                {savedNotice ? (
                  <span className="flex items-center gap-1.5" role="status" aria-live="polite">
                    <CheckCircle2 className="w-4 h-4" />{" "}
                    {editingProgramId ? tx("Program Updated!", "¡Programa Actualizado!") : tx("Program Saved!", "¡Programa Guardado!")}
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5">
                    {editingProgramId ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}{" "}
                    {editingProgramId ? tx("Save Changes to Program", "Guardar Cambios del Plan") : tx("Save & Assign Program", "Guardar y Asignar Programa")}
                  </span>
                )}
              </Button>
            </CardFooter>
          </Card>
        </form>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ASSIGN PROGRAM TO ATHLETES (Fast, multi-select, squad filters)    */}
      {/* ========================================================================= */}
      <Dialog
        open={!!assigningProgram}
        onOpenChange={open => {
          if (!open) setAssigningProgram(null);
        }}
      >
        <DialogContent
          style={
            modalViewportBox.maxHeightPx
              ? modalViewportBox.keyboardOpen
                ? {
                    maxHeight: `${modalViewportBox.maxHeightPx}px`,
                    top: `${modalViewportBox.topOffsetPx}px`,
                  }
                : { maxHeight: `${modalViewportBox.maxHeightPx}px` }
              : undefined
          }
          className={`w-[calc(100vw-0.75rem)] sm:w-full sm:max-w-xl max-h-[90dvh] !flex flex-col min-w-0 p-0 overflow-hidden rounded-2xl border-border bg-card shadow-xl gap-0 ${
            modalViewportBox.keyboardOpen ? "translate-y-0 sm:-translate-y-1/2" : ""
          }`}
        >
          {/* Modal Header */}
          <DialogHeader className="p-4 sm:p-5 pr-11 border-b border-border/80 bg-secondary/30 min-w-0 text-left shrink-0">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-brand" />
                  <DialogTitle className="text-base font-bold">Assign Program</DialogTitle>
                </div>
                <DialogDescription className="text-xs text-muted-foreground">
                  Select athletes or squads to assign to{" "}
                  <strong className="text-foreground">"{assigningProgram?.title}"</strong>
                </DialogDescription>
              </div>

              {assigningProgram && (
                <div className="text-right shrink-0">
                  <Badge variant="secondary" className="text-[11px] font-semibold capitalize">
                    {assigningProgram.level}
                  </Badge>
                  <span className="text-[10px] text-muted-foreground block mt-0.5">
                    {assigningProgram.targetWeeks} wks • {assigningProgram.days.length} days/wk
                  </span>
                </div>
              )}
            </div>

            {/* Search and Filter Row */}
            <div className="space-y-2 pt-3 min-w-0">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="text"
                  placeholder="Search athletes by name or squad…"
                  value={athleteSearchQuery}
                  onChange={e => setAthleteSearchQuery(e.target.value)}
                  className="pl-9 pr-8 h-10 text-base sm:text-xs rounded-xl bg-card border-border"
                />
                {athleteSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setAthleteSearchQuery("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Squad Filter Chips */}
              <div className="flex items-center gap-1.5 w-full min-w-0 overflow-x-auto touch-pan-x overscroll-x-contain pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => {
                    soundController.playPop();
                    setSquadFilter("all");
                  }}
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors cursor-pointer touch-manipulation select-none ${
                    squadFilter === "all"
                      ? "bg-primary text-primary-foreground border-primary shadow-xs"
                      : "bg-secondary text-muted-foreground border-border hover:bg-secondary/80"
                  }`}
                >
                  All ({state.athletes.length})
                </button>
                {allSquads.map(sq => (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => {
                      soundController.playPop();
                      setSquadFilter(sq);
                    }}
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors cursor-pointer touch-manipulation select-none ${
                      squadFilter === sq
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-secondary text-muted-foreground border-border hover:bg-secondary/80"
                    }`}
                  >
                    {sq}
                  </button>
                ))}
              </div>

              {/* Batch Action Bar */}
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[11px] text-muted-foreground font-medium">
                  Showing {modalFilteredAthletes.length} athletes
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSelectAllFiltered}
                    className="text-[11px] font-semibold text-brand hover:underline cursor-pointer"
                  >
                    Select All
                  </button>
                  <span className="text-muted-foreground">•</span>
                  <button
                    type="button"
                    onClick={handleDeselectAllFiltered}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>
            </div>
          </DialogHeader>

          {/* Athlete Checklist */}
          <div className="p-3 flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain space-y-2 divide-y divide-border/40">
            {modalFilteredAthletes.length === 0 ? (
              <div className="text-center py-8 text-xs text-muted-foreground">
                No athletes matching “{athleteSearchQuery}”.
              </div>
            ) : (
              modalFilteredAthletes.map(ath => {
                const isSelected = selectedAthleteIds.has(ath.id);
                const isAlreadyAssigned = ath.assignedProgramId === assigningProgram?.id;

                return (
                  <div
                    key={ath.id}
                    onClick={() => handleToggleAthlete(ath.id)}
                    className={`p-2.5 rounded-xl flex items-center justify-between gap-3 text-xs cursor-pointer transition-colors pt-2.5 ${
                      isSelected ? "bg-brand/10 border border-brand/30" : "hover:bg-secondary/50 border border-transparent"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="shrink-0 text-brand">
                        {isSelected ? (
                          <CheckSquare className="w-5 h-5 text-brand" />
                        ) : (
                          <Square className="w-5 h-5 text-muted-foreground/60" />
                        )}
                      </div>

                      <div className="w-8 h-8 rounded-full bg-secondary border border-border flex items-center justify-center font-bold text-xs text-foreground shrink-0 overflow-hidden">
                        {ath.avatarUrl ? (
                          <img src={ath.avatarUrl} alt="" className="w-full h-full object-cover" />
                        ) : (
                          ath.name.substring(0, 2).toUpperCase()
                        )}
                      </div>

                      <div className="min-w-0">
                        <span className="font-bold text-foreground block truncate">{ath.name}</span>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                          {ath.squad && <span className="bg-secondary px-1.5 py-0.2 rounded">{ath.squad}</span>}
                          {isAlreadyAssigned ? (
                            <span className="text-success font-semibold">Currently assigned to this program</span>
                          ) : (
                            <span className="truncate">
                              Current: {ath.assignedProgramTitle || "Unassigned"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isAlreadyAssigned && (
                        <Badge variant="outline" className="text-[10px] px-2 py-0.5 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          Active
                        </Badge>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Modal Footer */}
          <DialogFooter className="mx-0 mb-0 p-3 sm:p-4 border-t border-border/80 bg-secondary/30 flex items-center justify-between sm:justify-between shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <span className="text-xs font-semibold text-muted-foreground">
              <strong className="text-foreground">{selectedAthleteIds.size}</strong> athletes selected
            </span>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAssigningProgram(null)}
                className="text-xs"
              >
                Cancel
              </Button>

              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={handleConfirmAssignment}
                className="text-xs font-bold gap-1.5 shadow-xs cursor-pointer min-h-[38px] px-4"
              >
                <Check className="w-4 h-4" />
                <span>Confirm Assignment</span>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL: DELETE PROGRAM CONFIRMATION                                       */}
      {/* ========================================================================= */}
      <Dialog open={!!confirmDeleteProg} onOpenChange={open => !open && setConfirmDeleteProg(null)}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-full sm:max-w-md p-5 sm:p-6 rounded-2xl min-w-0">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-destructive flex items-center gap-2">
              <Trash2 className="w-5 h-5" />
              <span>Delete Training Program?</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1.5">
              Are you sure you want to permanently delete{" "}
              <strong className="text-foreground font-semibold">"{confirmDeleteProg?.title}"</strong>?
              This removes the periodization template from your coaching library.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mx-0 mb-0 bg-transparent border-t-0 px-0 pb-0 flex justify-end gap-2 pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmDeleteProg(null)}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => confirmDeleteProg && handleDeleteProgram(confirmDeleteProg)}
              className="text-xs gap-1.5 font-bold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Yes, Delete Program</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL: VISUAL EXERCISE PICKER (RepDB 708 catalog)                        */}
      {/* ========================================================================= */}
      <Dialog open={!!visualPickerDayId} onOpenChange={open => !open && setVisualPickerDayId(null)}>
        <DialogContent
          style={
            modalViewportBox.maxHeightPx
              ? modalViewportBox.keyboardOpen
                ? {
                    maxHeight: `${modalViewportBox.maxHeightPx}px`,
                    top: `${modalViewportBox.topOffsetPx}px`,
                  }
                : { maxHeight: `${modalViewportBox.maxHeightPx}px` }
              : undefined
          }
          className={`w-[calc(100vw-0.75rem)] sm:w-full sm:max-w-2xl max-h-[90dvh] !flex flex-col min-w-0 p-0 overflow-hidden rounded-2xl border-border bg-card gap-0 ${
            modalViewportBox.keyboardOpen ? "translate-y-0 sm:-translate-y-1/2" : ""
          }`}
        >
          <DialogHeader className="p-3.5 sm:p-4 pr-11 border-b border-border/80 bg-secondary/30 min-w-0 text-left shrink-0 gap-1.5">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-brand shrink-0" />
                <DialogTitle className="text-base font-bold truncate">
                  {pickerTargetRxId ? "Search & Replace Exercise" : "Search & Add Exercise"}
                </DialogTitle>
              </div>
              <Badge variant="secondary" className="text-[11px] font-mono shrink-0">
                708 Catalog
              </Badge>
            </div>
            <DialogDescription className="text-xs text-muted-foreground mt-0.5">
              {pickerTargetRxId
                ? tx("Select a replacement exercise below.", "Selecciona un ejercicio de reemplazo abajo.")
                : tx(
                    "Tap any exercises to add them to this day — stays open so you can add multiple in a row.",
                    "Toca los ejercicios que quieras añadir — permanece abierto para añadir varios seguidos."
                  )}
            </DialogDescription>

            {/* Search Box */}
            <div className="flex gap-2 items-center mt-1.5 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="program-builder-picker-search"
                  type="text"
                  placeholder="Search by name, muscle, equipment (e.g. Squat)…"
                  value={pickerSearch}
                  onChange={e => setPickerSearch(e.target.value)}
                  className="pl-9 pr-8 h-10 text-base sm:text-xs rounded-xl bg-card border-border"
                />
                {pickerSearch && (
                  <button
                    type="button"
                    onClick={() => setPickerSearch("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Muscle Filter Horizontal Scroll Strip (touch-pan-x + 1-tap scroll advance) */}
            <div className="flex items-center gap-1.5 w-full min-w-0 pt-1.5">
              <div
                ref={muscleStripRef}
                role="tablist"
                aria-label={tx("Filter by muscle group", "Filtrar por grupo muscular")}
                className="flex items-center gap-1.5 flex-1 min-w-0 overflow-x-auto overflow-y-hidden touch-pan-x overscroll-x-contain pb-1 no-scrollbar"
              >
                {ALL_MUSCLE_GROUPS.map(m => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={pickerMuscle === m.id}
                    onClick={e => {
                      setPickerMuscle(m.id);
                      e.currentTarget.scrollIntoView({
                        behavior: "smooth",
                        inline: "center",
                        block: "nearest",
                      });
                    }}
                    className={`min-h-[34px] text-[11px] font-semibold px-3 py-1 rounded-full border whitespace-nowrap shrink-0 transition-colors cursor-pointer touch-manipulation select-none ${
                      pickerMuscle === m.id
                        ? "bg-primary text-primary-foreground border-primary shadow-xs"
                        : "bg-secondary text-muted-foreground border-border hover:bg-secondary/80 hover:text-foreground"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  muscleStripRef.current?.scrollBy({ left: 160, behavior: "smooth" })
                }
                aria-label={tx("Scroll more muscle groups", "Ver más grupos musculares")}
                className="w-8 h-8 rounded-full bg-secondary border border-border text-muted-foreground hover:text-foreground flex items-center justify-center shrink-0 cursor-pointer touch-manipulation select-none mb-1"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </DialogHeader>

          <div className="p-3 flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain space-y-2">
            {pickerFilteredExercises.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-xs">
                <Dumbbell className="w-8 h-8 mx-auto mb-2 opacity-40" />
                No movements matching “{pickerSearch}”. Try another keyword or muscle filter.
              </div>
            ) : (
              pickerFilteredExercises.map(ex => (
                <div
                  key={ex.id}
                  className="p-2.5 sm:p-3 rounded-xl border border-border bg-card hover:border-brand/40 transition-colors flex items-center justify-between gap-2 sm:gap-3 text-xs shadow-xs min-w-0"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-lg bg-secondary/80 border border-border overflow-hidden shrink-0 p-0.5">
                      {ex.thumbUrl ? (
                        <img src={ex.thumbUrl} alt="" loading="lazy" className="w-full h-full object-contain" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                          <Dumbbell className="w-5 h-5" />
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-xs sm:text-sm text-foreground truncate">{ex.name}</h4>
                      <span className="text-[11px] text-muted-foreground capitalize block truncate mt-0.5">
                        {ex.category} • {ex.primaryMuscle} •{" "}
                        {ex.trackingMethod === "isometric"
                          ? tx("Timed Hold (sec)", "Tiempo (seg)")
                          : ex.trackingMethod === "distance_duration"
                            ? tx("Timed / Distance", "Cardio / Tiempo")
                            : ex.trackingMethod === "bodyweight_reps"
                              ? tx("Bodyweight Reps", "Peso Corporal")
                              : ex.equipment}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPreviewExercise({ id: ex.id, name: ex.name })}
                      aria-label={`Preview ${ex.name}`}
                      className="h-9 px-2.5 text-xs gap-1 font-semibold cursor-pointer touch-manipulation"
                    >
                      <Eye className="w-3.5 h-3.5 text-brand" />
                      <span className="hidden sm:inline">Preview Poses</span>
                    </Button>

                    <Button
                      type="button"
                      variant={
                        !pickerTargetRxId &&
                        days.find(d => d.id === visualPickerDayId)?.prescriptions.some(rx => rx.exerciseId === ex.id)
                          ? "secondary"
                          : "default"
                      }
                      size="sm"
                      onClick={() => {
                        if (visualPickerDayId) {
                          handleSelectSpecificExercise(visualPickerDayId, { id: ex.id, name: ex.name });
                        }
                      }}
                      className="h-9 px-2.5 sm:px-3 text-xs gap-1 font-bold cursor-pointer shadow-xs touch-manipulation"
                    >
                      {!pickerTargetRxId &&
                      days.find(d => d.id === visualPickerDayId)?.prescriptions.some(rx => rx.exerciseId === ex.id) ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-success" />
                          <span>{tx("Added", "Listo")}</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          <span className="sm:hidden">
                            {pickerTargetRxId ? tx("Swap", "Camb.") : tx("Add", "Añadir")}
                          </span>
                          <span className="hidden sm:inline">
                            {pickerTargetRxId ? tx("Replace", "Cambiar") : tx("Add to Day", "Añadir")}
                          </span>
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 p-3 border-t border-border/80 bg-secondary/30 flex items-center justify-between sm:justify-between gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <span className="text-xs font-semibold text-muted-foreground">
              {visualPickerDayId
                ? tx(
                    `${days.find(d => d.id === visualPickerDayId)?.prescriptions.length || 0} exercise(s) selected`,
                    `${days.find(d => d.id === visualPickerDayId)?.prescriptions.length || 0} ejercicio(s) en el día`
                  )
                : ""}
            </span>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setVisualPickerDayId(null);
                setPickerTargetRxId(null);
              }}
              className="h-9 px-4 text-xs font-bold cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
              {pickerTargetRxId ? tx("Cancel", "Cancelar") : tx("Done Adding", "Listo")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================================= */}
      {/* MODAL: MOVEMENT TECHNIQUE & 2-POSE DEMONSTRATION GUIDE                    */}
      {/* ========================================================================= */}
      <ExerciseDetailModal
        exerciseId={previewExercise?.id || null}
        open={!!previewExercise}
        onOpenChange={open => !open && setPreviewExercise(null)}
      />
    </div>
  );
}
