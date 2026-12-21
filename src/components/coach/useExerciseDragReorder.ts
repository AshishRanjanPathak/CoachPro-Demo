"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";

/**
 * Pure immutable array reorder helper used by ProgramBuilder exercise lists.
 * Returns the original array reference if indices are equal or out of range.
 */
export function reorderArray<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = items.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

interface UseExerciseDragReorderOptions {
  itemCount: number;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

interface DragSession {
  pointerId: number;
  fromIndex: number;
  targetIndex: number;
  startClientY: number;
  startScrollY: number;
  latestClientY: number;
  draggedHeight: number;
  shiftAmount: number;
  topLimit: number;
  bottomLimit: number;
  midpoints: number[];
  elements: Array<HTMLDivElement | null>;
  reducedMotion: boolean;
  rafId: number | null;
}

function triggerHapticTick() {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(8);
    } catch {
      // Safe fallback when vibration is unavailable or blocked
    }
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * 1:1 pointer-based vertical drag-to-reorder hook designed for mobile touch and desktop mice.
 * - Writes `transform` directly on row DOM elements during drag (zero React re-renders per frame).
 * - Uses `touch-action: none` on the dedicated drag handle so page scrolling works everywhere else.
 * - Applies gentle rubber-banding at list boundaries and auto-scrolls near viewport edges.
 */
export function useExerciseDragReorder({
  itemCount,
  onReorder,
}: UseExerciseDragReorderOptions) {
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const sessionRef = useRef<DragSession | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  const clearInlineStyles = useCallback((elements: Array<HTMLDivElement | null>) => {
    for (const el of elements) {
      if (!el) continue;
      el.style.transform = "";
      el.style.transition = "";
      el.style.zIndex = "";
      el.style.willChange = "";
    }
  }, []);

  const applyFrameTransforms = useCallback((session: DragSession) => {
    const scrollDelta = window.scrollY - session.startScrollY;
    const rawDy = session.latestClientY - session.startClientY + scrollDelta;

    // Gentle 0.2 elastic rubber-banding beyond the first/last slots
    let clampedDy = rawDy;
    if (rawDy < session.topLimit) {
      clampedDy = session.topLimit + (rawDy - session.topLimit) * 0.2;
    } else if (rawDy > session.bottomLimit) {
      clampedDy = session.bottomLimit + (rawDy - session.bottomLimit) * 0.2;
    }

    const draggedEl = session.elements[session.fromIndex];
    if (draggedEl) {
      draggedEl.style.transition = "none";
      draggedEl.style.zIndex = "30";
      draggedEl.style.willChange = "transform";
      draggedEl.style.transform = session.reducedMotion
        ? `translate3d(0, ${clampedDy}px, 0)`
        : `translate3d(0, ${clampedDy}px, 0) scale(1.015)`;
    }

    const draggedMidpointNow =
      session.midpoints[session.fromIndex] + clampedDy;

    let nextTarget = session.fromIndex;
    for (let i = 0; i < session.midpoints.length; i++) {
      if (i === session.fromIndex) continue;
      if (i < session.fromIndex && draggedMidpointNow < session.midpoints[i]) {
        nextTarget = i;
        break;
      }
      if (i > session.fromIndex && draggedMidpointNow > session.midpoints[i]) {
        nextTarget = i;
      }
    }

    if (nextTarget !== session.targetIndex) {
      session.targetIndex = nextTarget;
      triggerHapticTick();
    }

    const siblingTransition = session.reducedMotion
      ? "none"
      : "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)";

    for (let i = 0; i < session.elements.length; i++) {
      if (i === session.fromIndex) continue;
      const el = session.elements[i];
      if (!el) continue;

      let offset = 0;
      if (session.fromIndex < session.targetIndex) {
        if (i > session.fromIndex && i <= session.targetIndex) {
          offset = -session.shiftAmount;
        }
      } else if (session.fromIndex > session.targetIndex) {
        if (i >= session.targetIndex && i < session.fromIndex) {
          offset = session.shiftAmount;
        }
      }

      el.style.transition = siblingTransition;
      el.style.transform = offset === 0 ? "translate3d(0, 0, 0)" : `translate3d(0, ${offset}px, 0)`;
    }
  }, []);

  const stopAutoScroll = useCallback((session: DragSession) => {
    if (session.rafId !== null) {
      cancelAnimationFrame(session.rafId);
      session.rafId = null;
    }
  }, []);

  const startAutoScrollIfNeeded = useCallback(
    (session: DragSession) => {
      if (session.rafId !== null) return;
      const tick = () => {
        const current = sessionRef.current;
        if (!current || current !== session) return;

        const edgeZone = 72;
        const maxStep = 10;
        const vh = window.innerHeight;
        let delta = 0;

        if (current.latestClientY < edgeZone) {
          delta = -Math.ceil(((edgeZone - current.latestClientY) / edgeZone) * maxStep);
        } else if (current.latestClientY > vh - edgeZone) {
          delta = Math.ceil(((current.latestClientY - (vh - edgeZone)) / edgeZone) * maxStep);
        }

        if (delta !== 0) {
          const before = window.scrollY;
          window.scrollBy(0, delta);
          if (window.scrollY !== before) {
            applyFrameTransforms(current);
          }
          current.rafId = requestAnimationFrame(tick);
        } else {
          current.rafId = null;
        }
      };
      session.rafId = requestAnimationFrame(tick);
    },
    [applyFrameTransforms]
  );

  const finishDrag = useCallback(
    (commit: boolean) => {
      const session = sessionRef.current;
      if (!session) return;
      stopAutoScroll(session);
      clearInlineStyles(session.elements);
      sessionRef.current = null;
      setDraggingIndex(null);

      if (commit && session.fromIndex !== session.targetIndex) {
        onReorder(session.fromIndex, session.targetIndex);
      }
    },
    [clearInlineStyles, onReorder, stopAutoScroll]
  );

  // Clean up any dangling drag session on unmount
  useEffect(() => {
    return () => {
      if (sessionRef.current) {
        stopAutoScroll(sessionRef.current);
        clearInlineStyles(sessionRef.current.elements);
        sessionRef.current = null;
      }
    };
  }, [clearInlineStyles, stopAutoScroll]);

  const setRowRef = useCallback(
    (index: number) => (el: HTMLDivElement | null) => {
      rowRefs.current[index] = el;
    },
    []
  );

  const getHandleProps = useCallback(
    (index: number) => ({
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
        if (itemCount < 2) return;
        if (e.button !== 0 && e.pointerType === "mouse") return;
        if (sessionRef.current) return;

        const elements = rowRefs.current.slice(0, itemCount);
        const rects = elements.map((el) => el?.getBoundingClientRect() ?? null);
        const activeRect = rects[index];
        if (!activeRect) return;

        // Calculate actual gap between adjacent rows (fallback 10px matches space-y-2.5)
        let gap = 10;
        if (rects.length > 1) {
          for (let i = 0; i < rects.length - 1; i++) {
            const a = rects[i];
            const b = rects[i + 1];
            if (a && b) {
              gap = Math.max(0, Math.round(b.top - a.bottom));
              break;
            }
          }
        }

        const firstRect = rects[0];
        const lastRect = rects[rects.length - 1];
        const midpoints = rects.map((r) =>
          r ? r.top + r.height / 2 + window.scrollY : 0
        );

        const session: DragSession = {
          pointerId: e.pointerId,
          fromIndex: index,
          targetIndex: index,
          startClientY: e.clientY,
          startScrollY: window.scrollY,
          latestClientY: e.clientY,
          draggedHeight: activeRect.height,
          shiftAmount: activeRect.height + gap,
          topLimit: firstRect ? firstRect.top - activeRect.top : 0,
          bottomLimit: lastRect ? lastRect.bottom - activeRect.bottom : 0,
          midpoints,
          elements,
          reducedMotion: prefersReducedMotion(),
          rafId: null,
        };

        sessionRef.current = session;
        setDraggingIndex(index);

        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if synthetic event does not support pointer capture
        }
        e.preventDefault();
        triggerHapticTick();
      },
      onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
        const session = sessionRef.current;
        if (!session || session.pointerId !== e.pointerId) return;
        session.latestClientY = e.clientY;
        applyFrameTransforms(session);

        const vh = window.innerHeight;
        if ((e.clientY < 72 || e.clientY > vh - 72) && session.rafId === null) {
          startAutoScrollIfNeeded(session);
        }
      },
      onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
        const session = sessionRef.current;
        if (!session || session.pointerId !== e.pointerId) return;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        finishDrag(true);
      },
      onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
        const session = sessionRef.current;
        if (!session || session.pointerId !== e.pointerId) return;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        finishDrag(false);
      },
      onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
        if (itemCount < 2) return;
        if (e.key === "ArrowUp" && index > 0) {
          e.preventDefault();
          onReorder(index, index - 1);
        } else if (e.key === "ArrowDown" && index < itemCount - 1) {
          e.preventDefault();
          onReorder(index, index + 1);
        }
      },
      style: { touchAction: "none" } as React.CSSProperties,
    }),
    [applyFrameTransforms, finishDrag, itemCount, onReorder, startAutoScrollIfNeeded]
  );

  return {
    draggingIndex,
    setRowRef,
    getHandleProps,
  };
}
