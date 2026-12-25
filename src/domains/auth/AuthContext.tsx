"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { UserRole, User, WorkoutSet, CoachNote, CheckIn, Program, Message, AthleteProfile, AuditEvent, ActiveInjuryEntry } from "@/types";
import {
  clearSavedState,
  createDefaultState,
  loadSavedState,
  normalizeCoachProState,
  saveState,
  CoachProState,
  resolveActiveSessionContext,
  resolveHistorySets,
} from "@/lib/store";
import {
  addCompanionXp,
  applyServerCompanionRewardSnapshot,
  awardEarnedBananas,
  clearCompanionState,
  clearGrantedSetXpMap,
  consumeGrantedXpForSets,
  hydrateCompanionFromSeed,
  loadCompanionState,
  recordCompletedWorkoutDate,
  recordProtectedRecoveryDate,
  registerCompanionEconomyHandlers,
  registerCompanionSyncHandler,
  subtractCompanionXp,
  type CompanionState,
} from "@/lib/companion";
import { offlineSyncManager } from "@/lib/offlineSync";
import { clearAllFormDrafts } from "@/lib/formDraft";
import {
  normalizeCheckInInjuries,
  summarizeActiveInjuries,
} from "@/lib/injuryUtils";
import { getSavedLocale } from "@/lib/i18n";
import {
  exerciseUsesLoad,
  parseHoldSecondsFromTarget,
  resolveExerciseMeta,
} from "@/lib/exercises";
import {
  computeScheduledStreakDays,
  extractProgramWeekdays,
  getMadridTodayIsoDate,
  getTodayIsoDate,
  toCalendarDateIso,
  recordCoachNudge,
  dismissCoachNudgeForAthlete,
} from "@/lib/coachSchedule";
import { createInitialsAvatarDataUrl } from "@/lib/accountSecurity";
import { calculateEstimated1RM } from "@/lib/utils";
import { buildPersonalRecordsFromSets } from "@/lib/workoutAnalytics";
import {
  encodePlannedModeInNotes,
  getExerciseIdentityKey,
  getMainSetPrescriptions,
  isPrEligibleSet,
  isXpEligibleSet,
} from "@/lib/programSections";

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
  removeWorkoutSets: (setIds: string[], targetAthleteId?: string) => void;
  updateWorkoutSet: (
    setId: string,
    updates: Partial<Pick<WorkoutSet, "completedWeightKg" | "completedReps" | "rpe">>,
    targetAthleteId?: string
  ) => Promise<boolean>;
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
  deleteMessage: (messageId: string) => Promise<boolean>;
  sendFriendlyNudge: (athleteId: string) => void;
  sendBulkFriendlyNudge: (athleteIds: string[]) => number;
  adjustPrescription: (programId: string, dayId: string, rxId: string, updates: Partial<{ exerciseId: string; exerciseName: string; targetLoadKg: number; repTarget: string; sets: number; notes: string }>) => void;
  addProgram: (program: Program) => void;
  updateProgram: (program: Program) => void;
  deleteProgram: (programId: string) => void;
  updateAthleteStatus: (athleteId: string, status: 'active' | 'needs_attention' | 'inactive') => void;
  updateAthleteProfile: (athleteId: string, updates: Partial<AthleteProfile>) => Promise<boolean>;
  updateUserProfile: (userId: string, updates: Partial<Pick<User, "name" | "avatarUrl" | "email">>) => void;
  refreshMessages: () => Promise<void>;
  markConversationAsRead: (partnerId: string) => void;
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

function createSetUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `set-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function computeLiveAthleteStats(
  ath: AthleteProfile,
  allSets: WorkoutSet[]
): Pick<
  AthleteProfile,
  | "totalWorkoutsCompleted"
  | "adherencePercentage"
  | "currentStreakDays"
  | "lastWorkoutDate"
  | "recentPrCount"
> {
  const athSets = allSets.filter((s) => !s.athleteId || s.athleteId === ath.id);
  if (athSets.length === 0) {
    return {
      totalWorkoutsCompleted: 0,
      adherencePercentage: 0,
      currentStreakDays: 0,
      lastWorkoutDate: "",
      recentPrCount: 0,
    };
  }
  const qualifyingSets = athSets.filter(isXpEligibleSet);
  const distinctDates = Array.from(
    new Set(qualifyingSets.map((s) => (s.completedAt ? toCalendarDateIso(s.completedAt) : "")).filter(Boolean))
  ).sort();
  const totalWorkoutsCompleted = distinctDates.length;
  const lastWorkoutDate =
    totalWorkoutsCompleted > 0 ? distinctDates[totalWorkoutsCompleted - 1] : "";
  const recentPrCount = Math.max(
    athSets.filter((s) => Boolean(s.isPr) && isPrEligibleSet(s)).length,
    buildPersonalRecordsFromSets(athSets).length
  );
  const currentStreakDays = computeScheduledStreakDays(distinctDates, ath.scheduledWeekdays);
  const weeklyTarget = Math.max(1, ath.scheduledWeekdays?.length || 3);
  const adherencePercentage = Math.min(
    100,
    Math.round((totalWorkoutsCompleted / weeklyTarget) * 100)
  );
  return {
    totalWorkoutsCompleted,
    adherencePercentage,
    currentStreakDays,
    lastWorkoutDate,
    recentPrCount,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<CoachProState>(loadSavedState);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [needsOnboarding, setNeedsOnboarding] = useState<boolean>(false);
  const [serverCoachAuthority, setServerCoachAuthority] = useState<boolean>(false);
  const [activeUserId, setActiveUserId] = useState<string | null>(null);

  const handleUnauthorizedResponse = React.useCallback((res: Response): boolean => {
    if (res.status !== 401) return false;
    clearSavedState();
    clearCompanionState();
    clearGrantedSetXpMap();
    clearAllFormDrafts();
    offlineSyncManager.clearQueue();
    setState(createDefaultState());
    setActiveUserId(null);
    setServerCoachAuthority(false);
    setNeedsOnboarding(false);
    setIsAuthenticated(false);
    return true;
  }, []);

  // Sync strictly scoped authenticated state to localStorage; never persist guest PII
  useEffect(() => {
    if (isAuthenticated && state.users.length > 0) {
      saveState(state);
    }
  }, [state, isAuthenticated]);

  const latestBatchSyncRef = React.useRef<Promise<void>>(Promise.resolve());

  // Persist Bonobo companion cosmetics / preferences & route rewards/spending to server
  useEffect(() => {
    if (!isAuthenticated || state.currentRole !== "athlete") {
      registerCompanionSyncHandler(null);
      registerCompanionEconomyHandlers({ claimReward: null, performAction: null });
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cancelSync = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const sendCompanionSync = (compState: CompanionState, immediate = false) => {
      void fetch("/api/companion/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        keepalive: immediate,
        body: JSON.stringify(compState),
      })
        .then(async (res) => {
          if (handleUnauthorizedResponse(res) || !res.ok) return;
          const json = await res.json();
          const serverComp = json?.data?.companion;
          if (immediate && serverComp && typeof serverComp === "object") {
            applyServerCompanionRewardSnapshot(serverComp);
          }
        })
        .catch(() => {
          // Retain local companion state offline
        });
    };
    registerCompanionSyncHandler(
      (compState: CompanionState, options?: { immediate?: boolean }) => {
        cancelSync();
        if (options?.immediate) {
          sendCompanionSync(compState, true);
          return;
        }
        timer = setTimeout(() => {
          timer = null;
          sendCompanionSync(compState, false);
        }, 350);
      },
      cancelSync
    );
    registerCompanionEconomyHandlers({
      claimReward: (rewardKey) => {
        void fetch("/api/companion/reward", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ rewardKey }),
        })
          .then(async (res) => {
            if (handleUnauthorizedResponse(res) || !res.ok) return;
            const json = await res.json();
            const d = json?.data;
            if (d?.companion && !d.localFallback) {
              applyServerCompanionRewardSnapshot(d.companion);
            } else if (d && !d.localFallback && typeof d.bananaInventory === "number") {
              applyServerCompanionRewardSnapshot({
                xp: d.xp,
                bananaInventory: d.bananaInventory,
                level: d.level,
              });
            }
          })
          .catch(() => {
            // Retain optimistic offline state
          });
      },
      performAction: (actionPayload) => {
        void fetch("/api/companion/state", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          keepalive: true,
          body: JSON.stringify(actionPayload),
        })
          .then(async (res) => {
            if (handleUnauthorizedResponse(res) || !res.ok) return;
            const json = await res.json();
            const d = json?.data;
            if (d?.companion && !d.localFallback) {
              applyServerCompanionRewardSnapshot(d.companion);
            }
          })
          .catch(() => {
            // Retain optimistic offline state
          });
      },
    });
    return () => {
      cancelSync();
      registerCompanionSyncHandler(null, null);
      registerCompanionEconomyHandlers({ claimReward: null, performAction: null });
    };
  }, [isAuthenticated, state.currentRole, handleUnauthorizedResponse]);

  const refreshMessages = React.useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await fetch("/api/messages", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (handleUnauthorizedResponse(res) || !res.ok) return;
      const json = await res.json();
      const serverMessages = json?.data?.messages;
      if (Array.isArray(serverMessages) && !json?.data?.localFallback) {
        setState((prev) => ({
          ...prev,
          messages: serverMessages,
        }));
      }
    } catch {
      // Retain cached messages when offline
    }
  }, [isAuthenticated, handleUnauthorizedResponse]);

  const markConversationAsRead = React.useCallback(
    (partnerId: string) => {
      if (!partnerId || !activeUserId) return;
      let hadUnread = false;
      setState((prev) => {
        const nextMessages = prev.messages.map((m) => {
          if (!m.isRead && m.recipientId === activeUserId && m.senderId === partnerId) {
            hadUnread = true;
            return { ...m, isRead: true };
          }
          return m;
        });
        return hadUnread ? { ...prev, messages: nextMessages } : prev;
      });

      if (!isAuthenticated) return;

      void fetch("/api/messages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(
          state.currentRole === "coach" ? { athleteId: partnerId } : {}
        ),
      })
        .then((res) => {
          handleUnauthorizedResponse(res);
        })
        .catch(() => {
          // Local read state remains updated when offline
        });
    },
    [activeUserId, isAuthenticated, state.currentRole, handleUnauthorizedResponse]
  );

  const hydrateScopedBootstrap = async (serverUser: ServerSessionUser) => {
    try {
      const bootRes = await fetch("/api/bootstrap", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!bootRes.ok) return;
      const bootJson = await bootRes.json();
      if (!bootJson?.success || !bootJson?.data?.state) return;

      const companionSeed = bootJson.data.companionSeed;
      if (companionSeed && serverUser.role === "athlete") {
        hydrateCompanionFromSeed(companionSeed);
      }

      const incoming = bootJson.data.state as Partial<CoachProState>;
      setState((prev) => {
        const preservedCustomAvatars = new Map(
          prev.users
            .filter((u) => u.avatarUrl && !u.avatarUrl.startsWith("data:image/svg+xml"))
            .map((u) => [u.email.toLowerCase(), u.avatarUrl!])
        );
        const mergedUsers = (incoming.users || []).map((u) => ({
          ...u,
          avatarUrl:
            u.avatarUrl && !u.avatarUrl.startsWith("data:image/svg+xml")
              ? u.avatarUrl
              : preservedCustomAvatars.get(u.email.toLowerCase()) || u.avatarUrl,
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
    fetch("/api/auth/me?optional=1", { credentials: "same-origin" })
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
        } else if (active) {
          clearSavedState();
          setState(createDefaultState());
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

  // Re-sync role-scoped plan & schedule when returning to foreground so coach edits appear promptly
  useEffect(() => {
    if (!isAuthenticated || !activeUserId) return;
    let lastSyncAt = Date.now();
    const resyncIfStale = () => {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastSyncAt < 20_000) return;
      lastSyncAt = Date.now();
      const targetUser = state.users.find((u) => u.id === activeUserId);
      if (targetUser) {
        void hydrateScopedBootstrap({
          id: targetUser.id,
          name: targetUser.name,
          email: targetUser.email,
          role: targetUser.role,
          organizationId: targetUser.organizationId,
          organizationName: targetUser.organizationName,
        });
      }
    };
    window.addEventListener("focus", resyncIfStale);
    document.addEventListener("visibilitychange", resyncIfStale);
    return () => {
      window.removeEventListener("focus", resyncIfStale);
      document.removeEventListener("visibilitychange", resyncIfStale);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, activeUserId]);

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
    clearGrantedSetXpMap();
    clearAllFormDrafts();
    offlineSyncManager.clearQueue();
    setState(createDefaultState());
    setActiveUserId(null);
    setServerCoachAuthority(false);
    setNeedsOnboarding(false);
    setIsAuthenticated(false);
  };

  const setRole = (role: UserRole) => {
    setState(prev => ({ ...prev, currentRole: role }));
  };

  const syncSetsBatchToServer = (setsToSync: WorkoutSet[], idempotencyKey: string) => {
    if (!isAuthenticated || setsToSync.length === 0) return;
    const payloadSets = setsToSync.map((s) => ({
      id: s.id,
      exerciseId: s.exerciseId,
      exerciseName: s.exerciseName,
      setNumber: s.setNumber,
      prescribedWeightKg: s.prescribedWeightKg,
      prescribedReps: s.prescribedReps,
      completedWeightKg: s.completedWeightKg,
      completedReps: s.completedReps,
      completedMinutes: s.completedMinutes,
      completedDistanceKm: s.completedDistanceKm,
      isBodyweightOnly: Boolean(s.isBodyweightOnly),
      rpe: s.rpe,
      isPr: Boolean(s.isPr),
      section: s.section,
      notes: s.notes,
    }));

    const reqPromise = fetch("/api/workouts/batch", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "idempotency-key": idempotencyKey,
      },
      credentials: "same-origin",
      body: JSON.stringify({
        athleteId: setsToSync[0]?.athleteId,
        idempotencyKey,
        sets: payloadSets,
      }),
    })
      .then(async (res) => {
        if (handleUnauthorizedResponse(res) || !res.ok) return;
        const json = await res.json();
        const serverSets = json?.data;
        if (!Array.isArray(serverSets) || serverSets.length === 0) return;
        const byId = new Map<string, WorkoutSet>(
          (serverSets as WorkoutSet[]).map((sv) => [sv.id, sv])
        );
        setState((prev) => {
          const reconciledSets = prev.activeSession.sets.map((localSet) =>
            byId.get(localSet.id) || localSet
          );
          const prevHistory = resolveHistorySets(prev);
          const reconciledHistory = prevHistory.map((localSet) =>
            byId.get(localSet.id) || localSet
          );
          return {
            ...prev,
            workoutHistory: reconciledHistory,
            activeSession: {
              ...prev.activeSession,
              sets: reconciledSets,
            },
            athletes: prev.athletes.map((ath) => ({
              ...ath,
              ...computeLiveAthleteStats(ath, reconciledHistory),
            })),
          };
        });
      })
      .catch(() => {
        // Offline queue retains payload
      });
    latestBatchSyncRef.current = reqPromise;
  };

  const addWorkoutSet = (setData: Omit<WorkoutSet, "id" | "completedAt">) => {
    addWorkoutSets([setData]);
  };

  const addWorkoutSets = (setsData: Omit<WorkoutSet, "id" | "completedAt">[]): string[] => {
    if (setsData.length === 0) return [];
    const now = Date.now();
    const fallbackAthleteId =
      state.activeSession.athleteId ||
      (currentUser.role === "athlete" ? state.athletes[0]?.id : undefined);

    // Compute local Epley PR flags against full athlete history (Main Set / Quick Log only, stable exerciseId key)
    const bestEstByExercise = new Map<string, number>();
    for (const prevSet of resolveHistorySets(state)) {
      if (fallbackAthleteId && prevSet.athleteId && prevSet.athleteId !== fallbackAthleteId) continue;
      if (!isPrEligibleSet(prevSet)) continue;
      const w = prevSet.completedWeightKg || 0;
      const r = prevSet.completedReps || 0;
      const est = !prevSet.isBodyweightOnly && w > 0 && r > 0 ? calculateEstimated1RM(w, r) : 0;
      const key = getExerciseIdentityKey(prevSet);
      if (est > (bestEstByExercise.get(key) ?? 0)) {
        bestEstByExercise.set(key, est);
      }
    }

    const createdSets: WorkoutSet[] = setsData.map((s, idx) => {
      const prEligible = isPrEligibleSet(s);
      const key = getExerciseIdentityKey(s);
      const est =
        prEligible && !s.isBodyweightOnly && (s.completedWeightKg || 0) > 0 && (s.completedReps || 0) > 0
          ? calculateEstimated1RM(s.completedWeightKg || 0, s.completedReps || 0)
          : 0;
      const prevBest = bestEstByExercise.get(key) ?? 0;
      const autoPr = prEligible && (Boolean(s.isPr) || (est > 0 && (prevBest === 0 || est > prevBest)));
      if (prEligible && est > prevBest) {
        bestEstByExercise.set(key, est);
      }

      return {
        ...s,
        id: createSetUuid(),
        athleteId: s.athleteId || fallbackAthleteId,
        isPr: autoPr,
        completedAt: new Date(now + idx * 1000).toISOString(),
      };
    });
    const createdIds = createdSets.map((s) => s.id);
    const todayIso = getMadridTodayIsoDate();
    if (createdSets.some(isXpEligibleSet)) {
      recordCompletedWorkoutDate(todayIso);
    }

    setState((prev) => {
      const updatedSets = [...prev.activeSession.sets, ...createdSets];
      const updatedHistory = [...resolveHistorySets(prev), ...createdSets];
      const updatedSession = {
        ...prev.activeSession,
        status: "in_progress" as const,
        sets: updatedSets,
      };
      const updatedAthletes = prev.athletes.map((ath) => ({
        ...ath,
        ...computeLiveAthleteStats(ath, updatedHistory),
      }));

      const auditEvents = createdSets.map((set) => ({
        id: `audit-${Date.now()}-${set.id}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (${currentUser.role})`,
        action: `Logged Set: ${set.exerciseName} (${set.completedWeightKg}kg x ${set.completedReps} reps)`,
        target: set.exerciseName,
        status: "success" as const,
      }));

      return {
        ...prev,
        workoutHistory: updatedHistory,
        activeSession: updatedSession,
        athletes: updatedAthletes,
        auditLogs: [...auditEvents, ...prev.auditLogs],
      };
    });

    const idempotencyKey = `idem-batch-${now}-${Math.random().toString(36).slice(2, 8)}`;
    offlineSyncManager.enqueue("batch_sets", createdSets, idempotencyKey);
    syncSetsBatchToServer(createdSets, idempotencyKey);

    return createdIds;
  };

  const removeWorkoutSets = (setIds: string[], targetAthleteId?: string) => {
    if (setIds.length === 0) return;
    const idsSet = new Set(setIds);
    const localXpToReverse = consumeGrantedXpForSets(setIds);
    if (currentUser.role === "athlete" && localXpToReverse > 0) {
      subtractCompanionXp(localXpToReverse, "Undid Logged Set");
    }
    setState((prev) => {
      const updatedSets = prev.activeSession.sets.filter((s) => !idsSet.has(s.id));
      const updatedHistory = resolveHistorySets(prev).filter((s) => !idsSet.has(s.id));
      const removedSets = resolveHistorySets(prev).filter((s) => idsSet.has(s.id));
      const updatedSession = {
        ...prev.activeSession,
        sets: updatedSets,
      };
      const updatedAthletes = prev.athletes.map((ath) => ({
        ...ath,
        ...computeLiveAthleteStats(ath, updatedHistory),
      }));

      const undoAuditEvents = removedSets.map((set) => ({
        id: `audit-undo-${Date.now()}-${set.id}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (${currentUser.role})`,
        action: `Undid Logged Set: ${set.exerciseName} (${set.completedWeightKg}kg x ${set.completedReps} reps)`,
        target: set.exerciseName,
        status: "warning" as const,
      }));

      return {
        ...prev,
        workoutHistory: updatedHistory,
        activeSession: updatedSession,
        athletes: updatedAthletes,
        auditLogs: [...undoAuditEvents, ...prev.auditLogs],
      };
    });

    if (isAuthenticated) {
      const pendingBatch = latestBatchSyncRef.current;
      void (pendingBatch ? pendingBatch.catch(() => undefined) : Promise.resolve())
        .then(() =>
          fetch("/api/workouts/undo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              setIds,
              ...(targetAthleteId ? { athleteId: targetAthleteId } : {}),
            }),
          })
        )
        .then(async (res) => {
          if (handleUnauthorizedResponse(res) || !res.ok) return;
          const json = await res.json();
          const telemetry = json?.data?.telemetry;
          const serverCompanion = json?.data?.companion;
          if (serverCompanion && typeof serverCompanion === "object") {
            applyServerCompanionRewardSnapshot(serverCompanion);
          }
          if (telemetry && typeof telemetry === "object") {
            setState((prev) => ({
              ...prev,
              athletes: prev.athletes.map((ath) => {
                const isTarget =
                  ath.id === prev.activeSession.athleteId ||
                  (currentUser.role === "athlete" && prev.athletes.length === 1);
                if (!isTarget) return ath;
                return {
                  ...ath,
                  totalWorkoutsCompleted: telemetry.totalWorkoutsCompleted ?? ath.totalWorkoutsCompleted,
                  currentStreakDays: telemetry.currentStreakDays ?? ath.currentStreakDays,
                  adherencePercentage: telemetry.adherencePercentage ?? ath.adherencePercentage,
                  recentPrCount: telemetry.recentPrCount ?? ath.recentPrCount,
                  lastWorkoutDate: telemetry.lastWorkoutDate || ath.lastWorkoutDate,
                };
              }),
            }));
          }
        })
        .catch(() => {
          // Offline undo handled locally
        });
    }
  };

  const updateWorkoutSet = async (
    setId: string,
    updates: Partial<Pick<WorkoutSet, "completedWeightKg" | "completedReps" | "rpe">>,
    targetAthleteId?: string
  ): Promise<boolean> => {
    setState((prev) => {
      const nextHistory = resolveHistorySets(prev).map((s) =>
        s.id === setId ? { ...s, ...updates } : s
      );
      const nextSessionSets = prev.activeSession.sets.map((s) =>
        s.id === setId ? { ...s, ...updates } : s
      );
      return {
        ...prev,
        workoutHistory: nextHistory,
        activeSession: { ...prev.activeSession, sets: nextSessionSets },
      };
    });

    if (!isAuthenticated) return true;
    try {
      const res = await fetch("/api/workouts/log", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          setId,
          athleteId:
            targetAthleteId ||
            (currentUser.role === "coach" ? state.activeSession.athleteId : undefined),
          ...updates,
        }),
      });
      if (handleUnauthorizedResponse(res)) return false;
      return res.ok;
    } catch {
      return false;
    }
  };

  const deleteMessage = async (messageId: string): Promise<boolean> => {
    const previous = state.messages.find((m) => m.id === messageId);
    if (!previous || previous.senderId !== currentUser.id) return false;
    if (messageId.startsWith("msg-")) {
      // Wait for POST /api/messages to swap tempId with the persisted DB UUID before deleting
      return false;
    }

    setState((prev) => ({
      ...prev,
      messages: prev.messages.filter((m) => m.id !== messageId),
    }));

    if (!isAuthenticated) return true;
    try {
      const res = await fetch("/api/messages", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ messageId }),
      });
      if (handleUnauthorizedResponse(res)) return false;
      if (!res.ok) {
        setState((prev) => ({
          ...prev,
          messages: prev.messages.some((m) => m.id === previous.id)
            ? prev.messages
            : [...prev.messages, previous],
        }));
        return false;
      }
      return true;
    } catch {
      setState((prev) => ({
        ...prev,
        messages: prev.messages.some((m) => m.id === previous.id)
          ? prev.messages
          : [...prev.messages, previous],
      }));
      return false;
    }
  };

  const completeWorkoutSession = () => {
    const todayIso = getMadridTodayIsoDate();
    const alreadyCompletedToday = (loadCompanionState().completedWorkoutDates || []).includes(todayIso);
    if (!alreadyCompletedToday) {
      addCompanionXp(50, "Completed Prescribed Workout");
      awardEarnedBananas(2, "Completed Prescribed Workout");
      recordCompletedWorkoutDate(todayIso);
    }
    offlineSyncManager.enqueue("complete_session", { timestamp: Date.now() });

    if (isAuthenticated && currentUser.role === "athlete") {
      // Wait for any in-flight workout batch write so server precondition check sees today's sets
      void latestBatchSyncRef.current
        .then(() =>
          fetch("/api/companion/reward", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({
              rewardKey: `workout_complete:${todayIso}`,
            }),
          })
        )
        .then(async (res) => {
          if (handleUnauthorizedResponse(res) || !res.ok) return;
          const json = await res.json();
          const data = json?.data;
          if (data?.companion && !data.localFallback) {
            applyServerCompanionRewardSnapshot(data.companion);
          } else if (data && !data.localFallback && typeof data.bananaInventory === "number") {
            applyServerCompanionRewardSnapshot({
              xp: data.xp,
              bananaInventory: data.bananaInventory,
              level: data.level,
            });
          }
        })
        .catch(() => {
          // Retain optimistic offline reward cleanly
        });
    }

    setState((prev) => {
      const completedSession = {
        ...prev.activeSession,
        status: "completed" as const,
        completedAt: new Date().toISOString(),
      };

      const updatedAthletes = prev.athletes.map((ath) => {
        const isTarget =
          ath.id === prev.activeSession.athleteId ||
          (currentUser.role === "athlete" && prev.athletes.length === 1);
        if (!isTarget) return ath;
        const live = computeLiveAthleteStats(ath, resolveHistorySets(prev));
        return {
          ...ath,
          totalWorkoutsCompleted: Math.max(live.totalWorkoutsCompleted, ath.totalWorkoutsCompleted + (live.lastWorkoutDate === todayIso ? 0 : 1)),
          currentStreakDays: Math.max(1, live.currentStreakDays || ath.currentStreakDays + 1),
          lastWorkoutDate: todayIso,
          adherencePercentage: Math.max(live.adherencePercentage, Math.min(100, ath.adherencePercentage + 2)),
          recentPrCount: live.recentPrCount,
        };
      });

      const auditEvent = {
        id: `audit-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (Athlete)`,
        action: `Completed Workout: ${prev.activeSession.dayName}`,
        target: prev.activeSession.programTitle,
        status: "success" as const,
      };

      return {
        ...prev,
        activeSession: completedSession,
        athletes: updatedAthletes,
        auditLogs: [auditEvent, ...prev.auditLogs],
      };
    });
  };

  const completeWorkoutAsPrescribed = (): number => {
    const ctx = resolveActiveSessionContext(state);
    const existingSets = ctx.session.sets;
    const now = Date.now();
    const fallbackAthleteId =
      ctx.session.athleteId ||
      (currentUser.role === "athlete" ? state.athletes[0]?.id : undefined);
    const generatedSets: WorkoutSet[] = [];

    // Done as Planned logs Main Set prescriptions only; warm-up & activation stay optional
    getMainSetPrescriptions(ctx.prescriptions).forEach((rx) => {
      const doneCount = existingSets.filter(
        (s) => s.exerciseId === rx.exerciseId && isXpEligibleSet(s)
      ).length;
      const missingCount = Math.max(0, (rx.sets || 1) - doneCount);
      const exMeta = resolveExerciseMeta(rx.exerciseId, state.exercises, rx.exerciseName);
      const tm = exMeta?.trackingMethod || "weight_reps";
      const usesLoad = exerciseUsesLoad(exMeta);
      const parsedReps = parseInt(String(rx.repTarget || "8"), 10);
      const targetReps =
        tm === "isometric"
          ? parseHoldSecondsFromTarget(rx.repTarget, rx.targetDurationMinutes)
          : tm === "distance_duration"
            ? rx.targetDurationMinutes || Math.max(1, Math.round(parseHoldSecondsFromTarget(rx.repTarget, 15) / 60))
            : Number.isFinite(parsedReps) && parsedReps > 0
              ? parsedReps
              : 8;
      const resolvedLoad = usesLoad
        ? rx.targetLoadKg ?? 0
        : tm === "bodyweight_reps"
          ? rx.targetLoadKg ?? 0
          : 0;

      for (let i = 0; i < missingCount; i++) {
        generatedSets.push({
          id: createSetUuid(),
          athleteId: fallbackAthleteId,
          exerciseId: rx.exerciseId,
          exerciseName: rx.exerciseName,
          setNumber: doneCount + i + 1,
          prescribedWeightKg: usesLoad ? rx.targetLoadKg : undefined,
          prescribedReps: rx.repTarget,
          prescribedMinutes: rx.targetDurationMinutes,
          completedWeightKg: resolvedLoad,
          completedReps: targetReps,
          completedMinutes:
            tm === "distance_duration"
              ? targetReps
              : tm === "isometric"
                ? Math.round((targetReps / 60) * 100) / 100
                : undefined,
          rpe: rx.targetRpe,
          isBodyweightOnly: !usesLoad && resolvedLoad === 0,
          section: "main",
          notes: encodePlannedModeInNotes(undefined),
          weightUnit: "kg",
          completedAt: new Date(now + generatedSets.length * 250).toISOString(),
        });
      }
    });

    if (ctx.session.status === "completed" && generatedSets.length === 0) {
      return 0;
    }

    const todayIso = getMadridTodayIsoDate();
    const alreadyCompletedToday = (loadCompanionState().completedWorkoutDates || []).includes(todayIso);
    if (!alreadyCompletedToday) {
      addCompanionXp(50, "Completed Workout As Planned");
      awardEarnedBananas(2, "Completed Workout As Planned");
      recordCompletedWorkoutDate(todayIso);
    }
    const idempotencyKey = `idem-rx-${ctx.session.id || fallbackAthleteId || "athlete"}-${todayIso}`;
    offlineSyncManager.enqueue("complete_session", {
      mode: "prescribed",
      setsAdded: generatedSets.length,
      timestamp: now,
    }, idempotencyKey);
    dismissCoachNudgeForAthlete(ctx.session.athleteId);

    setState((prev) => {
      const allSets = [...prev.activeSession.sets, ...generatedSets];
      const allHistory = [...resolveHistorySets(prev), ...generatedSets];
      const completedSession = {
        ...prev.activeSession,
        status: "completed" as const,
        completedAt: new Date().toISOString(),
        sets: allSets,
      };

      const updatedAthletes = prev.athletes.map((ath) => {
        const isTarget =
          ath.id === prev.activeSession.athleteId ||
          (currentUser.role === "athlete" && prev.athletes.length === 1);
        if (!isTarget) return ath;
        const live = computeLiveAthleteStats(ath, allHistory);
        return {
          ...ath,
          totalWorkoutsCompleted: Math.max(1, live.totalWorkoutsCompleted),
          currentStreakDays: Math.max(1, live.currentStreakDays),
          lastWorkoutDate: todayIso,
          adherencePercentage: Math.max(live.adherencePercentage, Math.min(100, ath.adherencePercentage + 3)),
          recentPrCount: live.recentPrCount,
        };
      });

      const auditEvent: AuditEvent = {
        id: `audit-rx-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (Athlete)`,
        action: `Quick-Completed Session as Planned (${generatedSets.length} sets filled)`,
        target: ctx.session.dayName,
        status: "success",
      };

      return {
        ...prev,
        workoutHistory: allHistory,
        activeSession: completedSession,
        athletes: updatedAthletes,
        auditLogs: [auditEvent, ...prev.auditLogs],
      };
    });

    syncSetsBatchToServer(generatedSets, idempotencyKey);

    return generatedSets.length;
  };

  const resetWorkoutSession = () => {
    const todaySetIds = (state.activeSession.sets || []).map((s) => s.id).filter(Boolean);
    if (todaySetIds.length > 0) {
      removeWorkoutSets(todaySetIds);
    }
    setState(prev => {
      const ctx = resolveActiveSessionContext(prev);
      return {
        ...prev,
        activeSession: {
          id: `session-${Date.now()}`,
          athleteId: prev.activeSession.athleteId || "usr-athlete-1",
          programId: ctx.program?.id || prev.programs[0]?.id || "prog-1",
          programTitle: ctx.program?.title || prev.programs[0]?.title || "Verin FC & RcTraining — Fuerza Block A",
          dayName: ctx.isRestDay
            ? "Rest & Recovery Day"
            : ctx.currentDay?.name || prev.programs[0]?.days[0]?.name || "Day 1: Lower Body Strength (Squat Focus)",
          dayNumber: ctx.isRestDay ? 0 : ctx.currentDay?.dayNumber || 1,
          status: "in_progress",
          startedAt: new Date().toISOString(),
          sets: []
        }
      };
    });
  };

  const addCoachNote = (athleteId: string, content: string, isPrivate: boolean) => {
    const tempId = `note-${Date.now()}`;
    const newNote: CoachNote = {
      id: tempId,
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

    if (isAuthenticated && currentUser.role === "coach") {
      void fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ athleteId, content, isPrivate }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const json = await res.json();
          const saved = json?.data as CoachNote | undefined;
          if (!saved?.id || saved.id === tempId) return;
          setState((prev) => ({
            ...prev,
            notes: prev.notes.map((n) => (n.id === tempId ? saved : n)),
          }));
        })
        .catch(() => {
          // Retain note offline
        });
    }
  };

  const addCheckIn = (data: Omit<CheckIn, "id" | "date" | "athleteId" | "athleteName">) => {
    const todayIso = getTodayIsoDate();
    const alreadyCheckedInToday = state.checkIns.some(
      (c) =>
        c.date === todayIso &&
        (c.athleteId === currentUser.id || currentUser.role === "athlete")
    );
    // Award legitimate game rewards strictly once per day for healthy check-ins (zero for injuries)
    if (!data.hasInjury) {
      if (!alreadyCheckedInToday) {
        addCompanionXp(25, "Daily Recovery Check-In");
        awardEarnedBananas(1, "Daily Recovery Check-In");
      }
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
          const serverCheckIn = json?.data as
            | (CheckIn & { activeInjuries?: ActiveInjuryEntry[]; companion?: CompanionState })
            | undefined;
          // Apply atomic companion reward returned directly by POST /api/check-ins (no 2nd round-trip wait)
          if (serverCheckIn?.companion && typeof serverCheckIn.companion === "object") {
            applyServerCompanionRewardSnapshot(serverCheckIn.companion);
          } else if (!data.hasInjury && currentUser.role === "athlete") {
            void fetch("/api/companion/reward", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "same-origin",
              body: JSON.stringify({
                rewardKey: `daily_checkin:${todayIso}`,
              }),
            })
              .then(async (r) => {
                if (handleUnauthorizedResponse(r) || !r.ok) return;
                const rJson = await r.json();
                const d = rJson?.data;
                if (d?.companion && !d.localFallback) {
                  applyServerCompanionRewardSnapshot(d.companion);
                } else if (d && !d.localFallback && typeof d.bananaInventory === "number") {
                  applyServerCompanionRewardSnapshot({
                    xp: d.xp,
                    bananaInventory: d.bananaInventory,
                    level: d.level,
                  });
                }
              })
              .catch(() => {
                // Retain offline reward state
              });
          }
          const serverInjuries = serverCheckIn?.activeInjuries;
          setState((prev) => ({
            ...prev,
            checkIns: serverCheckIn?.id
              ? prev.checkIns.map((c) =>
                  c.id === newCheckIn.id
                    ? {
                        ...c,
                        id: serverCheckIn.id,
                        athleteId: serverCheckIn.athleteId || c.athleteId,
                        injuryLocation: serverCheckIn.injuryLocation ?? c.injuryLocation,
                        injuryLocations: serverCheckIn.injuryLocations ?? c.injuryLocations,
                        injuries: serverCheckIn.injuries ?? c.injuries,
                        injurySeverity: serverCheckIn.injurySeverity ?? c.injurySeverity,
                        notes: serverCheckIn.notes ?? c.notes,
                      }
                    : c
                )
              : prev.checkIns,
            athletes: Array.isArray(serverInjuries)
              ? prev.athletes.map((ath) => {
                  const isSelfMatch =
                    ath.id === currentUser.id ||
                    ath.email.toLowerCase() === currentUser.email.toLowerCase() ||
                    (currentUser.role === "athlete" && prev.athletes.length === 1);
                  if (!isSelfMatch) return ath;
                  const serverSummary = summarizeActiveInjuries(serverInjuries);
                  return {
                    ...ath,
                    status: serverSummary.hasInjury ? ("needs_attention" as const) : ("active" as const),
                    activeInjuries: serverInjuries,
                    injuryStatus: serverSummary,
                  };
                })
              : prev.athletes,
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
      if (handleUnauthorizedResponse(res) || !res.ok) return false;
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
    const tempId = `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newMsg: Message = {
      id: tempId,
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

    if (isAuthenticated) {
      void fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          recipientId,
          athleteId: currentUser.role === "coach" ? recipientId : undefined,
          content,
          isNudge: false,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const json = await res.json();
          const saved = json?.data as Message | undefined;
          if (!saved?.id || saved.id === tempId) return;
          setState((prev) => ({
            ...prev,
            messages: prev.messages.map((m) => (m.id === tempId ? saved : m)),
          }));
        })
        .catch(() => {
          // Retain local message if offline
        });
      return;
    }

    // Friendly instant Coach Emilio reply only in unauthenticated offline preview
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

  const persistNudgeToServer = (athleteId: string, msg: Message) => {
    if (!isAuthenticated || currentUser.role !== "coach") return;
    void fetch("/api/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        recipientId: athleteId,
        athleteId,
        content: msg.content,
        isNudge: true,
      }),
    })
      .then(async (res) => {
        if (handleUnauthorizedResponse(res) || !res.ok) return;
        const json = await res.json();
        const saved = json?.data as Message | undefined;
        if (!saved?.id || saved.id === msg.id) return;
        setState((prev) => ({
          ...prev,
          messages: prev.messages.map((m) => (m.id === msg.id ? saved : m)),
        }));
      })
      .catch(() => {
        // Retain local nudge offline
      });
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

    persistNudgeToServer(athleteId, nudgeMsg);
  };

  const sendBulkFriendlyNudge = (athleteIds: string[]): number => {
    const targets = state.athletes.filter((a) => athleteIds.includes(a.id));
    if (targets.length === 0) return 0;

    const coachLabel = currentUser.name.split(",")[0];
    const newMessages = targets.map((ath) => {
      recordCoachNudge(ath.id, coachLabel);
      return { athId: ath.id, msg: buildNudgeMessage(ath) };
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
      messages: [...prev.messages, ...newMessages.map((x) => x.msg)],
      auditLogs: [auditEvent, ...prev.auditLogs],
    }));

    newMessages.forEach((x) => persistNudgeToServer(x.athId, x.msg));

    return targets.length;
  };

  const syncProgramToServer = (program: Program, method: "POST" | "PATCH") => {
    if (!isAuthenticated || currentUser.role !== "coach") return;
    void fetch("/api/programs", {
      method,
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        id: program.id,
        title: program.title,
        description: program.description,
        targetWeeks: program.targetWeeks,
        level: program.level,
        focus: program.focus,
        days: program.days,
      }),
    })
      .then(async (res) => {
        if (handleUnauthorizedResponse(res) || !res.ok) return;
        const json = await res.json();
        const serverProg = json?.data as Program | undefined;
        if (!serverProg?.id) return;
        setState((prev) => ({
          ...prev,
          programs: prev.programs.map((p) => (p.id === program.id ? serverProg : p)),
        }));
      })
      .catch(() => {
        // Retain local program offline
      });
  };

  const adjustPrescription = (
    programId: string,
    dayId: string,
    rxId: string,
    updates: Partial<{ exerciseId: string; exerciseName: string; targetLoadKg: number; repTarget: string; sets: number; notes: string }>
  ) => {
    const targetProg = state.programs.find((p) => p.id === programId);
    const updatedTargetProg = targetProg
      ? {
          ...targetProg,
          days: targetProg.days.map((day) =>
            day.id === dayId
              ? {
                  ...day,
                  prescriptions: day.prescriptions.map((rx) =>
                    rx.id === rxId ? { ...rx, ...updates } : rx
                  ),
                }
              : day
          ),
        }
      : null;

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

    if (updatedTargetProg) {
      syncProgramToServer(updatedTargetProg, "PATCH");
    }
  };

  const addProgram = (program: Program) => {
    setState(prev => ({
      ...prev,
      programs: [program, ...prev.programs]
    }));
    syncProgramToServer(program, "POST");
  };

  const updateProgram = (program: Program) => {
    const programWeekdays = extractProgramWeekdays(program);
    const shouldSyncWeekdays = program.id !== "prog-1" && programWeekdays.length > 0;
    const affectedAthleteIds = shouldSyncWeekdays
      ? state.athletes
          .filter((ath) => ath.assignedProgramId === program.id)
          .map((ath) => ath.id)
      : [];

    setState((prev) => {
      const exists = prev.programs.some((p) => p.id === program.id);
      const updatedPrograms = exists
        ? prev.programs.map((p) => (p.id === program.id ? program : p))
        : [program, ...prev.programs];

      const updatedAthletes = prev.athletes.map((ath) =>
        ath.assignedProgramId === program.id
          ? {
              ...ath,
              assignedProgramTitle: program.title,
              ...(shouldSyncWeekdays ? { scheduledWeekdays: programWeekdays } : {}),
            }
          : ath
      );

      const updatedSession =
        prev.activeSession.programId === program.id
          ? { ...prev.activeSession, programTitle: program.title }
          : prev.activeSession;

      const auditEvent: AuditEvent = {
        id: `aud-upd-${Date.now()}`,
        timestamp: new Date().toISOString().replace("T", " ").substring(0, 19),
        actorName: `${currentUser.name} (Coach)`,
        action: `Updated Program Plan: ${program.title}`,
        target: `${program.days.length} days`,
        status: "success",
      };

      return {
        ...prev,
        programs: updatedPrograms,
        athletes: updatedAthletes,
        activeSession: updatedSession,
        auditLogs: [auditEvent, ...prev.auditLogs],
      };
    });

    syncProgramToServer(program, "PATCH");

    if (isAuthenticated && currentUser.role === "coach" && shouldSyncWeekdays) {
      affectedAthleteIds.forEach((athId) => {
        void fetch("/api/athlete/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            athleteId: athId,
            scheduledWeekdays: programWeekdays,
          }),
        }).catch(() => {
          // Retain local schedule offline
        });
      });
    }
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

    if (isAuthenticated && currentUser.role === "coach") {
      void fetch(`/api/programs?id=${encodeURIComponent(programId)}`, {
        method: "DELETE",
        credentials: "same-origin",
      }).catch(() => {
        // Retain local delete offline
      });
    }
  };

  const updateAthleteStatus = (athleteId: string, status: 'active' | 'needs_attention' | 'inactive') => {
    setState(prev => ({
      ...prev,
      athletes: prev.athletes.map(ath => ath.id === athleteId ? { ...ath, status } : ath)
    }));

    if (isAuthenticated && currentUser.role === "coach") {
      void fetch("/api/athlete/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ athleteId, status }),
      }).catch(() => {
        // Retain status offline
      });
    }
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
      updates.squad !== undefined ||
      updates.status !== undefined ||
      updates.assignedProgramId !== undefined ||
      updates.scheduledWeekdays !== undefined;

    if (!isAuthenticated || !hasServerFields) return true;

    try {
      const payload: Record<string, unknown> = {};
      if (currentUser.role === "coach") {
        payload.athleteId = athleteId;
        if (updates.status !== undefined) payload.status = updates.status;
        if (updates.assignedProgramId !== undefined) payload.assignedProgramId = updates.assignedProgramId;
        if (updates.scheduledWeekdays !== undefined) payload.scheduledWeekdays = updates.scheduledWeekdays;
      }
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
      if (handleUnauthorizedResponse(res) || !res.ok) return false;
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
              ...(typeof canonical.assignedProgramId === "string"
                ? { assignedProgramId: canonical.assignedProgramId }
                : {}),
              ...(Array.isArray(canonical.scheduledWeekdays) && canonical.scheduledWeekdays.length > 0
                ? { scheduledWeekdays: canonical.scheduledWeekdays }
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
      const updatedAthletes = prev.athletes.map((ath) => {
        const isMatch =
          ath.id === userId ||
          (currentUser.role === "athlete" &&
            (ath.email.toLowerCase() === currentUser.email.toLowerCase() || prev.athletes.length === 1));
        return isMatch
          ? {
              ...ath,
              ...(updates.name ? { name: updates.name } : {}),
              ...(updates.avatarUrl ? { avatarUrl: updates.avatarUrl } : {}),
            }
          : ath;
      });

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

    if (isAuthenticated && (updates.name || updates.avatarUrl)) {
      void fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          ...(updates.name ? { name: updates.name } : {}),
          ...(updates.avatarUrl ? { avatarUrl: updates.avatarUrl } : {}),
        }),
      }).catch(() => {
        // Retain avatar/name locally when offline
      });
    }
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
        updateWorkoutSet,
        completeWorkoutSession,
        completeWorkoutAsPrescribed,
        resetWorkoutSession,
        addCoachNote,
        addCheckIn,
        resolveInjury,
        sendMessage,
        deleteMessage,
        sendFriendlyNudge,
        sendBulkFriendlyNudge,
        adjustPrescription,
        addProgram,
        updateProgram,
        deleteProgram,
        updateAthleteStatus,
        updateAthleteProfile,
        updateUserProfile,
        refreshMessages,
        markConversationAsRead,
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
