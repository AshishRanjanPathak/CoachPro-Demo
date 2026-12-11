"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { UserRole, User, WorkoutSet, CoachNote, CheckIn, Program, Message, AthleteProfile, AuditEvent } from "@/types";
import {
  clearSavedState,
  createDefaultState,
  loadSavedState,
  normalizeCoachProState,
  saveState,
  CoachProState,
  resolveActiveSessionContext,
} from "@/lib/store";
import {
  addCompanionXp,
  awardEarnedBananas,
  clearCompanionState,
  loadCompanionState,
  recordCompletedWorkoutDate,
  recordProtectedRecoveryDate,
  saveCompanionState,
} from "@/lib/companion";
import { offlineSyncManager } from "@/lib/offlineSync";
import {
  normalizeCheckInInjuries,
  summarizeActiveInjuries,
} from "@/lib/injuryUtils";
import { getSavedLocale } from "@/lib/i18n";
import { getTodayIsoDate, recordCoachNudge, dismissCoachNudgeForAthlete } from "@/lib/coachSchedule";
import { createInitialsAvatarDataUrl } from "@/lib/accountSecurity";

export interface ServerSessionUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  athleteId?: string;
  squad?: string;
  organizationId: string;
  organizationName: string;
  locale?: "en" | "es";
  onboardingCompletedAt?: string | null;
}

interface AuthContextType {
  state: CoachProState;
  isAuthenticated: boolean;
  authLoading: boolean;
  needsOnboarding: boolean;
  isCoachEmilio: boolean;
  currentRole: UserRole;
  currentUser: User;
  login: (role: UserRole, email?: string) => void;
  applyServerSession: (
    serverUser: ServerSessionUser,
    needsOnboarding?: boolean,
    isCoachEmilioSession?: boolean
  ) => Promise<void>;
  completeOnboardingSession: (updates?: Partial<Pick<AthleteProfile, "name" | "age" | "heightCm" | "weightKg" | "trainingGoal">>) => void;
  logout: () => Promise<void>;
  setRole: (role: UserRole) => void;
  addWorkoutSet: (set: Omit<WorkoutSet, "id" | "completedAt">) => void;
  addWorkoutSets: (sets: Omit<WorkoutSet, "id" | "completedAt">[]) => string[];
  removeWorkoutSets: (setIds: string[]) => void;
  completeWorkoutSession: () => void;
  completeWorkoutAsPrescribed: () => number;
  resetWorkoutSession: () => void;
  addCoachNote: (athleteId: string, content: string, isPrivate: boolean) => void;
  addCheckIn: (checkInData: Omit<CheckIn, "id" | "date" | "athleteId" | "athleteName">) => void;
  resolveInjury: (params: {
    athleteId?: string;
    injuryId?: string;
    injuryLocation?: string;
    recoverAll?: boolean;
  }) => Promise<boolean>;
  sendMessage: (recipientId: string, content: string) => void;
  sendFriendlyNudge: (athleteId: string) => void;
  sendBulkFriendlyNudge: (athleteIds: string[]) => number;
  adjustPrescription: (programId: string, dayId: string, rxId: string, updates: Partial<{ exerciseId: string; exerciseName: string; targetLoadKg: number; repTarget: string; sets: number; notes: string }>) => void;
  addProgram: (program: Program) => void;
  deleteProgram: (programId: string) => void;
  updateAthleteStatus: (athleteId: string, status: 'active' | 'needs_attention' | 'inactive') => void;
  updateAthleteProfile: (athleteId: string, updates: Partial<AthleteProfile>) => Promise<boolean>;
  updateUserProfile: (userId: string, updates: Partial<Pick<User, "name" | "avatarUrl" | "email">>) => void;
  recordSecurityAudit: (action: string, target?: string) => void;
}

const FALLBACK_GUEST_USER: User = {
  id: "guest",
  name: "",
  email: "",
  role: "athlete",
  organizationId: "",
  organizationName: "",
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CoachProState>(loadSavedState);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [needsOnboarding, setNeedsOnboarding] = useState<boolean>(false);
  const [serverCoachAuthority, setServerCoachAuthority] = useState<boolean>(false);
  const [activeUserId, setActiveUserId] = useState<string | null>(null);

  // Sync strictly scoped authenticated state to localStorage; never persist guest PII
  useEffect(() => {
    if (isAuthenticated && state.users.length > 0) {
      saveState(state);
    }
  }, [state, isAuthenticated]);

  const hydrateScopedBootstrap = async (serverUser: ServerSessionUser) => {
    try {
      const bootRes = await fetch("/api/bootstrap", { credentials: "same-origin" });
      if (!bootRes.ok) return;
      const bootJson = await bootRes.json();
      if (!bootJson?.success || !bootJson?.data?.state) return;

      const companionSeed = bootJson.data.companionSeed;
      if (companionSeed && serverUser.role === "athlete") {
        const currentComp = loadCompanionState();
        if (currentComp.xp === 0 && currentComp.level === 1 && currentComp.bananaInventory === 0) {
          saveCompanionState({
            ...currentComp,
            level: companionSeed.level,
            xp: companionSeed.xp,
            totalXp: companionSeed.xp,
            bananaInventory: companionSeed.bananas,
            totalBananasEarned: companionSeed.bananas,
            streakFreezeCount: companionSeed.streakShields,
          });
        }
      }

      const incoming = bootJson.data.state as Partial<CoachProState>;
      setState((prev) => {
        const preservedAvatars = new Map(
          prev.users.filter((u) => u.avatarUrl).map((u) => [u.email.toLowerCase(), u.avatarUrl!])
        );
        const mergedUsers = (incoming.users || []).map((u) => ({
          ...u,
          avatarUrl: preservedAvatars.get(u.email.toLowerCase()) || u.avatarUrl,
        }));
        const { state: normalized } = normalizeCoachProState({
          ...incoming,
          currentRole: serverUser.role,
          users: mergedUsers,
        });
        return normalized;
      });
    } catch {
      // Preserve provisional session state cleanly if offline
    }
  };

  const applyServerSession = async (
    serverUser: ServerSessionUser,
    onboardingPending = false,
    isCoachEmilioSession = false
  ) => {
    setState((prev) => {
      const existingUser = prev.users.find(
        (u) => u.id === serverUser.id || u.email.toLowerCase() === serverUser.email.toLowerCase()
      );
      const normalizedUser: User = {
        id: serverUser.id,
        name: serverUser.name,
        email: serverUser.email,
        role: serverUser.role,
        avatarUrl: existingUser?.avatarUrl,
        organizationId: serverUser.organizationId,
        organizationName: serverUser.organizationName,
      };
      const updatedUsers = existingUser
        ? prev.users.map((u) => (u.id === existingUser.id ? { ...u, ...normalizedUser } : u))
        : [...prev.users, normalizedUser];

      // Ensure invited athlete exists cleanly in provisional state before bootstrap completes
      let updatedAthletes = prev.athletes;
      if (serverUser.role === "athlete") {
        const athKey = serverUser.athleteId || serverUser.id;
        const hasAthlete = prev.athletes.some(
          (a) => a.id === athKey || a.id === serverUser.id || a.email.toLowerCase() === serverUser.email.toLowerCase()
        );
        if (!hasAthlete) {
          const newAthlete: AthleteProfile = {
            id: athKey,
            name: serverUser.name,
            email: serverUser.email,
            avatarUrl: createInitialsAvatarDataUrl(serverUser.name),
            status: "active",
            squad: serverUser.squad || "Verin FC",
            sleepHours: 0,
            age: 22,
            heightCm: 178,
            weightKg: 74,
            experienceLevel: `${serverUser.squad || "Verin FC"} • Athlete`,
            assignedCoachId: "usr-coach-1",
            assignedCoachName: "Emilio Pazos",
            assignedProgramId: prev.programs[0]?.id || "prog-1",
            assignedProgramTitle: prev.programs[0]?.title || "Block A — Strength & Conditioning",
            scheduledWeekdays: ["tue", "wed", "thu", "fri"],
            totalWorkoutsCompleted: 0,
            adherencePercentage: 0,
            currentStreakDays: 0,
            lastWorkoutDate: "",
            recentPrCount: 0,
            trainingGoal: "Fuerza y acondicionamiento",
            fatigueLevel: "low",
            readinessScore: 0,
            injuryStatus: { hasInjury: false, injuryLocation: "None", severity: "mild", details: "", flaggedAt: "" },
            priorityRank: 5,
          };
          updatedAthletes = [newAthlete, ...prev.athletes];
        }
      }

      return {
        ...prev,
        currentRole: serverUser.role,
        users: updatedUsers,
        athletes: updatedAthletes,
      };
    });
    setActiveUserId(serverUser.id);
    setNeedsOnboarding(Boolean(onboardingPending));
    setServerCoachAuthority(Boolean(isCoachEmilioSession));
    setIsAuthenticated(true);
    await hydrateScopedBootstrap(serverUser);
  };

  // Hydrate authenticated session + role-scoped DTO securely from HttpOnly cookie on mount
  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then(async (res) => {
        if (!active) return;
        if (!res.ok) {
          clearSavedState();
          setState(createDefaultState());
          setAuthLoading(false);
          return;
        }
        const json = await res.json();
        if (active && json?.success && json?.data?.user) {
          await applyServerSession(
            json.data.user,
            Boolean(json.data.needsOnboarding),
            Boolean(json.data.isCoachEmilio)
          );
        }
        if (active) setAuthLoading(false);
      })
      .catch(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const currentRole = state.currentRole;
  const currentUser =
    (activeUserId ? state.users.find((u) => u.id === activeUserId) : undefined) ||
    state.users.find((u) => u.role === currentRole) ||
    state.users[0] ||
    FALLBACK_GUEST_USER;

  const isCoachEmilio = Boolean(
    isAuthenticated &&
      currentUser?.role === "coach" &&
      serverCoachAuthority
  );

  const login = (role: UserRole, email?: string) => {
    if (email) {
      const match = state.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
      if (match) {
        setState((prev) => ({ ...prev, currentRole: match.role }));
        setActiveUserId(match.id);
        setIsAuthenticated(true);
        return;
      }
    }
    setState((prev) => ({ ...prev, currentRole: role }));
    setIsAuthenticated(true);
  };

  const completeOnboardingSession = (
    updates?: Partial<Pick<AthleteProfile, "name" | "age" | "heightCm" | "weightKg" | "trainingGoal">>
  ) => {
    if (updates && currentUser) {
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === currentUser.id && updates.name ? { ...u, name: updates.name } : u
        ),
        athletes: prev.athletes.map((a) =>
          a.id === currentUser.id || a.email.toLowerCase() === currentUser.email.toLowerCase()
            ? { ...a, ...updates }
            : a
        ),
      }));
    }
    setNeedsOnboarding(false);
  };

  const logout = async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // Clear local state cleanly even if offline
    }
    clearSavedState();
    clearCompanionState();
    setState(createDefaultState());
    setActiveUserId(null);
    setServerCoachAuthority(false);
    setNeedsOnboarding(false);
    setIsAuthenticated(false);
  };

  const setRole = (role: UserRole) => {
    setState(prev => ({ ...prev, currentRole: role }));
  };

  const addWorkoutSet = (setData: Omit<WorkoutSet, "id" | "completedAt">) => {
    addWorkoutSets([setData]);
  };

  const addWorkoutSets = (setsData: Omit<WorkoutSet, "id" | "completedAt">[]): string[] => {
    if (setsData.length === 0) return [];
    const now = Date.now();
    const createdSets: WorkoutSet[] = setsData.map((s, idx) => ({
      ...s,
      id: `set-${now}-${idx}`,
      completedAt: new Date(now + idx * 1000).toISOString()
    }));
    const createdIds = createdSets.map(s => s.id);

    setState(prev => {
      const updatedSets = [...prev.activeSession.sets, ...createdSets];
      const updatedSession = {
        ...prev.activeSession,
        status: "in_progress" as const,
        sets: updatedSets
      };

      const auditEvents = createdSets.map(set => ({
        id: `audit-${Date.now()}-${set.id}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (${currentUser.role})`,
        action: `Logged Set: ${set.exerciseName} (${set.completedWeightKg}kg x ${set.completedReps} reps)`,
        target: set.exerciseName,
        status: "success" as const
      }));

      return {
        ...prev,
        activeSession: updatedSession,
        auditLogs: [...auditEvents, ...prev.auditLogs]
      };
    });

    // Enqueue for resilient offline synchronization with idempotency
    offlineSyncManager.enqueue("batch_sets", createdSets);

    return createdIds;
  };

  const removeWorkoutSets = (setIds: string[]) => {
    if (setIds.length === 0) return;
    const idsSet = new Set(setIds);
    setState(prev => {
      const updatedSets = prev.activeSession.sets.filter(s => !idsSet.has(s.id));
      const removedSets = prev.activeSession.sets.filter(s => idsSet.has(s.id));
      const updatedSession = {
        ...prev.activeSession,
        sets: updatedSets
      };

      const undoAuditEvents = removedSets.map(set => ({
        id: `audit-undo-${Date.now()}-${set.id}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (${currentUser.role})`,
        action: `Undid Logged Set: ${set.exerciseName} (${set.completedWeightKg}kg x ${set.completedReps} reps)`,
        target: set.exerciseName,
        status: "warning" as const
      }));

      return {
        ...prev,
        activeSession: updatedSession,
        auditLogs: [...undoAuditEvents, ...prev.auditLogs]
      };
    });
  };

  const completeWorkoutSession = () => {
    const todayIso = getTodayIsoDate();
    // Award legitimate game rewards: +50 XP and +2 earned bananas
    addCompanionXp(50, "Completed Prescribed Workout");
    awardEarnedBananas(2, "Completed Prescribed Workout");
    recordCompletedWorkoutDate(todayIso);
    offlineSyncManager.enqueue("complete_session", { timestamp: Date.now() });

    setState(prev => {
      const completedSession = {
        ...prev.activeSession,
        status: "completed" as const,
        completedAt: new Date().toISOString()
      };

      const updatedAthletes = prev.athletes.map(ath => {
        if (ath.id === prev.activeSession.athleteId) {
          return {
            ...ath,
            totalWorkoutsCompleted: ath.totalWorkoutsCompleted + 1,
            currentStreakDays: ath.currentStreakDays + 1,
            lastWorkoutDate: todayIso,
            adherencePercentage: Math.min(100, ath.adherencePercentage + 2)
          };
        }
        return ath;
      });

      const auditEvent = {
        id: `audit-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (Athlete)`,
        action: `Completed Workout: ${prev.activeSession.dayName}`,
        target: prev.activeSession.programTitle,
        status: "success" as const
      };

      return {
        ...prev,
        activeSession: completedSession,
        athletes: updatedAthletes,
        auditLogs: [auditEvent, ...prev.auditLogs]
      };
    });
  };

  const completeWorkoutAsPrescribed = (): number => {
    const ctx = resolveActiveSessionContext(state);
    const existingSets = ctx.session.sets;
    const now = Date.now();
    const generatedSets: WorkoutSet[] = [];

    ctx.prescriptions.forEach((rx) => {
      const doneCount = existingSets.filter((s) => s.exerciseId === rx.exerciseId).length;
      const missingCount = Math.max(0, (rx.sets || 1) - doneCount);
      const parsedReps = parseInt(String(rx.repTarget || "8"), 10);
      const targetReps = Number.isFinite(parsedReps) && parsedReps > 0 ? parsedReps : 8;

      for (let i = 0; i < missingCount; i++) {
        generatedSets.push({
          id: `set-rx-${now}-${rx.exerciseId}-${doneCount + i + 1}`,
          exerciseId: rx.exerciseId,
          exerciseName: rx.exerciseName,
          setNumber: doneCount + i + 1,
          prescribedWeightKg: rx.targetLoadKg,
          prescribedReps: rx.repTarget,
          completedWeightKg: rx.targetLoadKg ?? 0,
          completedReps: targetReps,
          rpe: rx.targetRpe,
          isBodyweightOnly: !rx.targetLoadKg,
          weightUnit: "kg",
          completedAt: new Date(now + generatedSets.length * 250).toISOString(),
        });
      }
    });

    const todayIso = getTodayIsoDate();
    addCompanionXp(50, "Completed Workout As Planned");
    awardEarnedBananas(2, "Completed Workout As Planned");
    recordCompletedWorkoutDate(todayIso);
    offlineSyncManager.enqueue("complete_session", {
      mode: "prescribed",
      setsAdded: generatedSets.length,
      timestamp: now,
    });
    dismissCoachNudgeForAthlete(ctx.session.athleteId);

    setState((prev) => {
      const completedSession = {
        ...prev.activeSession,
        status: "completed" as const,
        completedAt: new Date().toISOString(),
        sets: [...prev.activeSession.sets, ...generatedSets],
      };

      const updatedAthletes = prev.athletes.map((ath) =>
        ath.id === prev.activeSession.athleteId
          ? {
              ...ath,
              totalWorkoutsCompleted: ath.totalWorkoutsCompleted + 1,
              currentStreakDays: ath.currentStreakDays + 1,
              lastWorkoutDate: todayIso,
              adherencePercentage: Math.min(100, ath.adherencePercentage + 3),
            }
          : ath
      );

      const auditEvent: AuditEvent = {
        id: `audit-rx-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (Athlete)`,
        action: `Quick-Completed Session as Planned (${generatedSets.length} sets filled)`,
        target: prev.activeSession.dayName,
        status: "success",
      };

      return {
        ...prev,
        activeSession: completedSession,
        athletes: updatedAthletes,
        auditLogs: [auditEvent, ...prev.auditLogs],
      };
    });

    return generatedSets.length;
  };

  const resetWorkoutSession = () => {
    setState(prev => ({
      ...prev,
      activeSession: {
        id: `session-${Date.now()}`,
        athleteId: "usr-athlete-1",
        programId: "prog-1",
        programTitle: "Verin FC & RcTraining — Fuerza Block A",
        dayName: "Day 1: Lower Body Strength (Squat Focus)",
        dayNumber: 1,
        status: "in_progress",
        startedAt: "2026-10-27T08:30:00.000Z",
        sets: []
      }
    }));
  };

  const addCoachNote = (athleteId: string, content: string, isPrivate: boolean) => {
    const newNote: CoachNote = {
      id: `note-${Date.now()}`,
      athleteId,
      coachId: currentUser.id,
      authorName: currentUser.name,
      content,
      isPrivate,
      createdAt: new Date().toISOString()
    };

    setState(prev => ({
      ...prev,
      notes: [newNote, ...prev.notes]
    }));
  };

  const addCheckIn = (data: Omit<CheckIn, "id" | "date" | "athleteId" | "athleteName">) => {
    const todayIso = getTodayIsoDate();
    // Award legitimate game rewards strictly for healthy check-ins (zero for injuries)
    if (!data.hasInjury) {
      addCompanionXp(25, "Daily Recovery Check-In");
      awardEarnedBananas(1, "Daily Recovery Check-In");
    } else {
      // Protect athlete's training streak ethically without granting XP when injured
      recordProtectedRecoveryDate(todayIso);
    }

    const normalizedNewInjuries = normalizeCheckInInjuries({
      hasInjury: data.hasInjury,
      injuryLocation: data.injuryLocation,
      injuryLocations: data.injuryLocations,
      injuries: data.injuries,
      injurySeverity: data.injurySeverity,
      injuryDetails: data.injuryNotes,
      notes: data.notes,
    });
    const summaryLocation =
      normalizedNewInjuries.length > 0
        ? normalizedNewInjuries.map((i) => i.location).join(" • ")
        : data.injuryLocation;

    const newCheckIn: CheckIn = {
      ...data,
      injuryLocation: summaryLocation,
      injuryLocations: normalizedNewInjuries.map((i) => i.location),
      injuries: normalizedNewInjuries,
      id: `chk-${Date.now()}`,
      athleteId: currentUser.id,
      athleteName: currentUser.name,
      date: todayIso,
    };

    const matchesCurrentAthlete = (ath: AthleteProfile) =>
      ath.id === currentUser.id ||
      ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
      (prevSingleAthleteFallback(ath));

    function prevSingleAthleteFallback(ath: AthleteProfile) {
      return currentUser.role === "athlete" && Boolean(ath.id);
    }

    setState((prev) => {
      const updatedAthletes = prev.athletes.map((ath) => {
        const isSelfMatch =
          ath.id === currentUser.id ||
          ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
          (currentUser.role === "athlete" && prev.athletes.length === 1);
        if (!isSelfMatch) return ath;

        const existingList =
          ath.activeInjuries && ath.activeInjuries.length > 0
            ? [...ath.activeInjuries]
            : ath.injuryStatus?.hasInjury && ath.injuryStatus.injuryLocation && ath.injuryStatus.injuryLocation !== "None"
              ? ath.injuryStatus.injuryLocation
                  .split(/[•,;]+/)
                  .map((loc, i) => ({
                    id: `inj-legacy-${i}`,
                    location: loc.trim(),
                    severity: ath.injuryStatus?.severity || ("mild" as const),
                    details: ath.injuryStatus?.details,
                    flaggedAt: ath.injuryStatus?.flaggedAt || todayIso,
                  }))
                  .filter((e) => e.location.length > 0)
              : [];

        for (const item of normalizedNewInjuries) {
          const existingIdx = existingList.findIndex(
            (e) => e.location.trim().toLowerCase() === item.location.toLowerCase()
          );
          const entry = {
            id: existingIdx >= 0 ? existingList[existingIdx].id : `inj-${Date.now()}-${existingList.length}`,
            location: item.location,
            view: item.view,
            severity: item.severity,
            details: item.details || undefined,
            flaggedAt: todayIso,
          };
          if (existingIdx >= 0) {
            existingList[existingIdx] = entry;
          } else {
            existingList.push(entry);
          }
        }

        const nextSummary = summarizeActiveInjuries(existingList);
        const hasAnyInjury = nextSummary.hasInjury;

        return {
          ...ath,
          readinessScore: data.readinessScore,
          sleepHours: data.sleepHours,
          fatigueLevel: data.fatigueLevel,
          status: hasAnyInjury ? ("needs_attention" as const) : ("active" as const),
          priorityRank: hasAnyInjury ? 1 : data.fatigueLevel === "high" || data.fatigueLevel === "severe" ? 2 : 3,
          activeInjuries: existingList,
          injuryStatus: nextSummary,
        };
      });

      const auditEvent = {
        id: `audit-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (Athlete)`,
        action:
          normalizedNewInjuries.length > 0
            ? `FLAGGED INJURY: ${summaryLocation}`
            : `Logged Recovery Check-In (Fatigue: ${data.fatigueLevel}, Soreness: ${data.sorenessScore}/5)`,
        target: "Coach Attention Queue",
        status: data.hasInjury ? ("warning" as const) : ("success" as const),
      };

      return {
        ...prev,
        checkIns: [newCheckIn, ...prev.checkIns],
        athletes: updatedAthletes,
        auditLogs: [auditEvent, ...prev.auditLogs],
      };
    });

    if (isAuthenticated) {
      void fetch("/api/check-ins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          readinessScore: data.readinessScore,
          sorenessScore: data.sorenessScore,
          fatigueLevel: data.fatigueLevel,
          sleepHours: data.sleepHours,
          hasInjury: data.hasInjury,
          injuryLocation: summaryLocation,
          injuryLocations: normalizedNewInjuries.map((i) => i.location),
          injuries: normalizedNewInjuries,
          injurySeverity: data.injurySeverity,
          injuryDetails: data.injuryNotes,
          notes: data.notes,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const json = await res.json();
          const serverInjuries = json?.data?.activeInjuries;
          if (!Array.isArray(serverInjuries)) return;
          const serverSummary = summarizeActiveInjuries(serverInjuries);
          setState((prev) => ({
            ...prev,
            athletes: prev.athletes.map((ath) => {
              const isSelfMatch =
                ath.id === currentUser.id ||
                ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
                (currentUser.role === "athlete" && prev.athletes.length === 1);
              if (!isSelfMatch) return ath;
              return {
                ...ath,
                status: serverSummary.hasInjury ? ("needs_attention" as const) : ("active" as const),
                activeInjuries: serverInjuries,
                injuryStatus: serverSummary,
              };
            }),
          }));
        })
        .catch(() => {
          // Retain local state when offline
        });
    }
    void matchesCurrentAthlete;
  };

  const resolveInjury = async (params: {
    athleteId?: string;
    injuryId?: string;
    injuryLocation?: string;
    recoverAll?: boolean;
  }): Promise<boolean> => {
    const cleanTargetLoc = params.injuryLocation?.trim().toLowerCase();
    const todayIso = getTodayIsoDate();

    setState((prev) => {
      const updatedAthletes = prev.athletes.map((ath) => {
        const isMatch = params.athleteId
          ? ath.id === params.athleteId
          : ath.id === currentUser.id ||
            ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
            (currentUser.role === "athlete" && prev.athletes.length === 1);
        if (!isMatch) return ath;

        const baseList =
          ath.activeInjuries && ath.activeInjuries.length > 0
            ? ath.activeInjuries
            : ath.injuryStatus?.hasInjury && ath.injuryStatus.injuryLocation && ath.injuryStatus.injuryLocation !== "None"
              ? ath.injuryStatus.injuryLocation
                  .split(/[•,;]+/)
                  .map((loc, i) => ({
                    id: `inj-legacy-${i}`,
                    location: loc.trim(),
                    severity: ath.injuryStatus?.severity || ("mild" as const),
                    details: ath.injuryStatus?.details,
                    flaggedAt: ath.injuryStatus?.flaggedAt || todayIso,
                  }))
                  .filter((e) => e.location.length > 0)
              : [];

        const nextActive = params.recoverAll
          ? []
          : baseList.filter((item) => {
              if (params.injuryId && item.id === params.injuryId) return false;
              if (cleanTargetLoc && item.location.trim().toLowerCase() === cleanTargetLoc) return false;
              return true;
            });

        const nextSummary = summarizeActiveInjuries(nextActive);
        return {
          ...ath,
          status: nextSummary.hasInjury ? ("needs_attention" as const) : ("active" as const),
          priorityRank: nextSummary.hasInjury ? 1 : 5,
          activeInjuries: nextActive,
          injuryStatus: nextSummary,
        };
      });

      const auditEvent: AuditEvent = {
        id: `aud-rec-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (${currentUser.role})`,
        action: params.recoverAll
          ? "Marked all active injuries as recovered"
          : `Recovered from injury: ${params.injuryLocation || params.injuryId || "selected zone"}`,
        target: "Recovery & Readiness",
        status: "success",
      };

      return {
        ...prev,
        athletes: updatedAthletes,
        auditLogs: [auditEvent, ...prev.auditLogs],
      };
    });

    if (!isAuthenticated) return true;

    try {
      const payload: Record<string, unknown> = {
        recoverAll: Boolean(params.recoverAll),
      };
      if (params.athleteId && currentUser.role === "coach") {
        payload.athleteId = params.athleteId;
      }
      if (params.injuryId) payload.injuryId = params.injuryId;
      if (params.injuryLocation) payload.injuryLocation = params.injuryLocation;

      const res = await fetch("/api/injuries/recover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      if (!res.ok) return false;
      const json = await res.json();
      const serverActive = json?.data?.activeInjuries;
      if (Array.isArray(serverActive) && !json?.data?.localFallback) {
        const nextSummary = summarizeActiveInjuries(serverActive);
        setState((prev) => ({
          ...prev,
          athletes: prev.athletes.map((ath) => {
            const isMatch = params.athleteId
              ? ath.id === params.athleteId
              : ath.id === currentUser.id ||
                ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
                (currentUser.role === "athlete" && prev.athletes.length === 1);
            if (!isMatch) return ath;
            return {
              ...ath,
              status: nextSummary.hasInjury ? ("needs_attention" as const) : ("active" as const),
              priorityRank: nextSummary.hasInjury ? 1 : 5,
              activeInjuries: serverActive,
              injuryStatus: nextSummary,
            };
          }),
        }));
      }
      return true;
    } catch {
      return false;
    }
  };

  const sendMessage = (recipientId: string, content: string) => {
    const newMsg: Message = {
      id: `msg-${Date.now()}`,
      conversationId: `conv-${currentUser.id}-${recipientId}`,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderRole: currentUser.role,
      recipientId,
      content,
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 16),
      isRead: false
    };

    setState(prev => ({
      ...prev,
      messages: [...prev.messages, newMsg]
    }));

    // Friendly instant Coach Emilio reply when athlete sends a quick chat in demo mode
    if (currentUser.role === "athlete" && recipientId === "usr-coach-1") {
      const lower = content.toLowerCase();
      const isEs = getSavedLocale() === "es";
      let coachReply = isEs
        ? "¡Buen reporte! No olvides registrar tus series después del entreno — Bonobo lleva la cuenta 🍌"
        : "Love the update! Don't forget to log your sets after your workout — Bonobo is keeping score 🍌";

      if (lower.includes("jelly") || lower.includes("gelatina") || lower.includes("pierna") || lower.includes("leg") || lower.includes("squat")) {
        coachReply = isEs
          ? "Si mañana las escaleras dan respeto, entrenaste bien pierna 😅 Bebe agua y descansa."
          : "If stairs feel slightly suspicious tomorrow, you did leg day right 😅 Drink some water and kick your feet up!";
      } else if (lower.includes("pr") || lower.includes("pumped") || lower.includes("survived") || lower.includes("sobreviví")) {
        coachReply = isEs
          ? "¡Vamosss!! Registra esos kilos ahora que sigues con el pump 🔥"
          : "Let's gooo! Smash 'Log After Workout' while the pump is still fresh 🔥";
      } else if (lower.includes("swap") || lower.includes("duda") || lower.includes("hurt") || lower.includes("pain") || lower.includes("dolor")) {
        coachReply = isEs
          ? "¡Bien hecho al preguntar! Entra en Recuperación y marca cómo se siente para ajustarlo al momento."
          : "Good call asking early! Tap Recovery to log what's bothering you and I'll swap the lift right away.";
      } else if (lower.includes("warmup") || lower.includes("calentamiento") || lower.includes("question")) {
        coachReply = isEs
          ? "El calentamiento suma carisma gratis — registra tus series efectivas al terminar la sesión 💪"
          : "Warmups count as bonus charisma — just log your working sets right after the session!";
      }

      const senderId = currentUser.id;
      setTimeout(() => {
        const replyMsg: Message = {
          id: `msg-reply-${Date.now()}`,
          conversationId: `conv-${senderId}-usr-coach-1`,
          senderId: "usr-coach-1",
          senderName: "Emilio Pazos",
          senderRole: "coach",
          recipientId: senderId,
          content: coachReply,
          timestamp: new Date().toISOString().replace("T", " ").substring(0, 16),
          isRead: false
        };
        setState(prev => ({
          ...prev,
          messages: [...prev.messages, replyMsg]
        }));
      }, 650);
    }
  };

  const buildNudgeMessage = (athlete: AthleteProfile): Message => {
    const firstName = athlete.name.split(" ")[0];
    const isEs = getSavedLocale() === "es";
    const coachFirst = currentUser.name.split(" ")[0] || "Emilio";
    return {
      id: `msg-nudge-${Date.now()}-${athlete.id}`,
      conversationId: `conv-${athlete.id}-${currentUser.id}`,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderRole: currentUser.role,
      recipientId: athlete.id,
      content: isEs
        ? `¡Hola ${firstName}! Aviso amable de ${coachFirst}: si terminaste el entreno y estás cansado, toca "Hecho Según Plan" para guardar tus series en 1 toque 💪🍌`
        : `Hey ${firstName}! Quick nudge from Coach ${coachFirst} — tired after lifting? Just tap "Done as Planned" to log today's workout in 1 tap 💪🍌`,
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 16),
      isRead: false,
    };
  };

  const sendFriendlyNudge = (athleteId: string) => {
    const targetAthlete = state.athletes.find((a) => a.id === athleteId);
    if (!targetAthlete) return;
    recordCoachNudge(athleteId, currentUser.name.split(",")[0]);
    const nudgeMsg = buildNudgeMessage(targetAthlete);
    const auditEvent: AuditEvent = {
      id: `aud-nudge-${Date.now()}-${athleteId}`,
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
      actorName: `${currentUser.name} (${currentUser.role})`,
      action: `Sent Friendly Workout Nudge to ${targetAthlete.name}`,
      target: targetAthlete.name,
      status: "success",
    };

    setState((prev) => ({
      ...prev,
      messages: [...prev.messages, nudgeMsg],
      auditLogs: [auditEvent, ...prev.auditLogs],
    }));
  };

  const sendBulkFriendlyNudge = (athleteIds: string[]): number => {
    const targets = state.athletes.filter((a) => athleteIds.includes(a.id));
    if (targets.length === 0) return 0;

    const coachLabel = currentUser.name.split(",")[0];
    const newMessages = targets.map((ath) => {
      recordCoachNudge(ath.id, coachLabel);
      return buildNudgeMessage(ath);
    });

    const auditEvent: AuditEvent = {
      id: `aud-nudge-bulk-${Date.now()}`,
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
      actorName: `${currentUser.name} (${currentUser.role})`,
      action: `Sent Friendly Workout Nudge to ${targets.length} Athletes`,
      target: "Daily Pending Athletes",
      status: "success",
    };

    setState((prev) => ({
      ...prev,
      messages: [...prev.messages, ...newMessages],
      auditLogs: [auditEvent, ...prev.auditLogs],
    }));

    return targets.length;
  };

  const adjustPrescription = (
    programId: string,
    dayId: string,
    rxId: string,
    updates: Partial<{ exerciseId: string; exerciseName: string; targetLoadKg: number; repTarget: string; sets: number; notes: string }>
  ) => {
    setState(prev => {
      const updatedPrograms = prev.programs.map(prog => {
        if (prog.id === programId) {
          return {
            ...prog,
            days: prog.days.map(day => {
              if (day.id === dayId) {
                return {
                  ...day,
                  prescriptions: day.prescriptions.map(rx => {
                    if (rx.id === rxId) {
                      return { ...rx, ...updates };
                    }
                    return rx;
                  })
                };
              }
              return day;
            })
          };
        }
        return prog;
      });

      const auditEvent = {
        id: `audit-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (Coach)`,
        action: `Adjusted Prescription: ${updates.exerciseName || "Exercise"} to ${updates.targetLoadKg}kg`,
        target: "Program Prescription",
        status: "success" as const
      };

      return {
        ...prev,
        programs: updatedPrograms,
        auditLogs: [auditEvent, ...prev.auditLogs]
      };
    });
  };

  const addProgram = (program: Program) => {
    setState(prev => ({
      ...prev,
      programs: [program, ...prev.programs]
    }));
  };

  const deleteProgram = (programId: string) => {
    setState(prev => {
      const remainingPrograms = prev.programs.filter(p => p.id !== programId);
      const auditEvent: AuditEvent = {
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actorName: `${currentUser.name} (Coach)`,
        action: "Deleted Program Template",
        target: `Program ${programId}`,
        status: "success"
      };

      const fallbackProgram = remainingPrograms[0];
      const updatedSession =
        prev.activeSession.programId === programId
          ? fallbackProgram
            ? {
                ...prev.activeSession,
                programId: fallbackProgram.id,
                programTitle: fallbackProgram.title
              }
            : {
                ...prev.activeSession,
                programId: "",
                programTitle: "No Active Program"
              }
          : prev.activeSession;

      return {
        ...prev,
        programs: remainingPrograms,
        activeSession: updatedSession,
        auditLogs: [auditEvent, ...prev.auditLogs]
      };
    });
  };

  const updateAthleteStatus = (athleteId: string, status: 'active' | 'needs_attention' | 'inactive') => {
    setState(prev => ({
      ...prev,
      athletes: prev.athletes.map(ath => ath.id === athleteId ? { ...ath, status } : ath)
    }));
  };

  const updateAthleteProfile = async (
    athleteId: string,
    updates: Partial<AthleteProfile>
  ): Promise<boolean> => {
    setState((prev) => {
      const updatedAthletes = prev.athletes.map((ath) => {
        const matches =
          ath.id === athleteId ||
          (currentUser.role === "athlete" &&
            (ath.id === currentUser.id ||
              ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
              prev.athletes.length === 1));
        return matches ? { ...ath, ...updates } : ath;
      });
      const isSessionAthlete = prev.activeSession.athleteId === athleteId;
      const updatedSession =
        isSessionAthlete && updates.assignedProgramId
          ? {
              ...prev.activeSession,
              programId: updates.assignedProgramId,
              programTitle: updates.assignedProgramTitle || prev.activeSession.programTitle,
            }
          : prev.activeSession;

      const auditEvent: AuditEvent = {
        id: `aud-${Date.now()}-${athleteId}`,
        timestamp: new Date().toISOString(),
        actorName: `${currentUser.name} (${currentUser.role})`,
        action: updates.assignedProgramTitle
          ? `Assigned Program: ${updates.assignedProgramTitle}`
          : `Updated Athlete Profile`,
        target: `Athlete ${athleteId}`,
        status: "success",
      };

      return {
        ...prev,
        athletes: updatedAthletes,
        activeSession: updatedSession,
        auditLogs: [auditEvent, ...prev.auditLogs],
      };
    });

    const hasServerFields =
      updates.weightKg !== undefined ||
      updates.heightCm !== undefined ||
      updates.age !== undefined ||
      updates.trainingGoal !== undefined ||
      updates.squad !== undefined;

    if (!isAuthenticated || !hasServerFields) return true;

    try {
      const payload: Record<string, unknown> = {};
      if (currentUser.role === "coach") payload.athleteId = athleteId;
      if (updates.weightKg !== undefined) payload.weightKg = Number(updates.weightKg);
      if (updates.heightCm !== undefined) payload.heightCm = Math.round(Number(updates.heightCm));
      if (updates.age !== undefined) payload.age = Math.round(Number(updates.age));
      if (updates.trainingGoal !== undefined) payload.trainingGoal = updates.trainingGoal;
      if (updates.squad !== undefined) payload.squad = updates.squad;

      const res = await fetch("/api/athlete/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      if (!res.ok) return false;
      const json = await res.json();
      const canonical = json?.data;
      if (canonical && typeof canonical === "object" && !canonical.localFallback) {
        setState((prev) => ({
          ...prev,
          athletes: prev.athletes.map((ath) => {
            const matches =
              ath.id === athleteId ||
              ath.id === canonical.id ||
              (currentUser.role === "athlete" &&
                (ath.id === currentUser.id ||
                  ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
                  prev.athletes.length === 1));
            if (!matches) return ath;
            return {
              ...ath,
              ...(typeof canonical.weightKg === "number" ? { weightKg: canonical.weightKg } : {}),
              ...(typeof canonical.heightCm === "number" ? { heightCm: canonical.heightCm } : {}),
              ...(typeof canonical.age === "number" ? { age: canonical.age } : {}),
              ...(typeof canonical.trainingGoal === "string" && canonical.trainingGoal
                ? { trainingGoal: canonical.trainingGoal }
                : {}),
              ...(typeof canonical.squad === "string" && canonical.squad
                ? { squad: canonical.squad }
                : {}),
            };
          }),
        }));
      }
      return true;
    } catch {
      return false;
    }
  };

  const updateUserProfile = (
    userId: string,
    updates: Partial<Pick<User, "name" | "avatarUrl" | "email">>
  ) => {
    setState(prev => {
      const updatedUsers = prev.users.map(u =>
        u.id === userId ? { ...u, ...updates } : u
      );

      // Sync matching athlete card avatar/name so Roster, Chat, and Athlete Card stay updated
      const updatedAthletes = prev.athletes.map(ath =>
        ath.id === userId
          ? {
              ...ath,
              ...(updates.name ? { name: updates.name } : {}),
              ...(updates.avatarUrl ? { avatarUrl: updates.avatarUrl } : {}),
            }
          : ath
      );

      const targetUser = updatedUsers.find(u => u.id === userId) || currentUser;
      const auditEvent: AuditEvent = {
        id: `aud-prof-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${targetUser.name} (${targetUser.role})`,
        action: updates.avatarUrl ? "Updated profile picture & account details" : "Updated account profile",
        target: targetUser.email,
        status: "success"
      };

      return {
        ...prev,
        users: updatedUsers,
        athletes: updatedAthletes,
        auditLogs: [auditEvent, ...prev.auditLogs]
      };
    });
  };

  const recordSecurityAudit = (action: string, target = currentUser.email) => {
    const auditEvent: AuditEvent = {
      id: `aud-sec-${Date.now()}`,
      timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
      actorName: `${currentUser.name} (${currentUser.role})`,
      action,
      target,
      status: "success"
    };
    setState(prev => ({
      ...prev,
      auditLogs: [auditEvent, ...prev.auditLogs]
    }));
  };

  return (
    <AuthContext.Provider
      value={{
        state,
        isAuthenticated,
        authLoading,
        needsOnboarding,
        isCoachEmilio,
        currentRole,
        currentUser,
        login,
        applyServerSession,
        completeOnboardingSession,
        logout,
        setRole,
        addWorkoutSet,
        addWorkoutSets,
        removeWorkoutSets,
        completeWorkoutSession,
        completeWorkoutAsPrescribed,
        resetWorkoutSession,
        addCoachNote,
        addCheckIn,
        resolveInjury,
        sendMessage,
        sendFriendlyNudge,
        sendBulkFriendlyNudge,
        adjustPrescription,
        addProgram,
        deleteProgram,
        updateAthleteStatus,
        updateAthleteProfile,
        updateUserProfile,
        recordSecurityAudit
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
