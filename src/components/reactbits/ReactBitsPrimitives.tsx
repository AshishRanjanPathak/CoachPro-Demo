"use client";

import React, { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/performance";

interface CountUpProps {
  to: number;
  decimals?: number;
  durationMs?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
  animateOnMount?: boolean;
}

/**
 * React Bits-style ease-out numeric roll with tabular-nums stability.
 * Drops straight to target value when `prefers-reduced-motion` is enabled.
 */
export function CountUp({
  to,
  decimals = 0,
  durationMs = 460,
  prefix = "",
  suffix = "",
  className = "",
  animateOnMount = true,
}: CountUpProps) {
  const safeTarget = Number.isFinite(to) ? to : 0;
  const [displayValue, setDisplayValue] = useState<number>(safeTarget);
  const prevRef = useRef<number>(safeTarget);
  const hasMountedRef = useRef<boolean>(false);

  useEffect(() => {
    const isFirstMount = !hasMountedRef.current;
    hasMountedRef.current = true;
    const startVal = isFirstMount && animateOnMount ? 0 : prevRef.current;
    prevRef.current = safeTarget;

    if (typeof window === "undefined") {
      return;
    }

    if (prefersReducedMotion() || Math.abs(safeTarget - startVal) < 0.001) {
      const rafSync = window.requestAnimationFrame(() => {
        setDisplayValue(safeTarget);
      });
      return () => window.cancelAnimationFrame(rafSync);
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Strong ease-out matching --ease-out feel
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = startVal + (safeTarget - startVal) * eased;
      setDisplayValue(current);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplayValue(safeTarget);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [safeTarget, durationMs, animateOnMount]);

  const factor = Math.pow(10, decimals);
  const formatted =
    decimals > 0
      ? (Math.round(displayValue * factor) / factor).toFixed(decimals)
      : String(Math.round(displayValue));

  return (
    <span className={`tabular-nums ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

interface AnimatedContentProps {
  children: React.ReactNode;
  delayMs?: number;
  className?: string;
}

/**
 * React Bits-style composite-only viewport reveal (`transform` + `opacity`).
 * Uses IntersectionObserver once and respects `prefers-reduced-motion`.
 */
export function AnimatedContent({
  children,
  delayMs = 0,
  className = "",
}: AnimatedContentProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState<boolean>(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === "undefined") {
      setVisible(true);
      return;
    }
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -12px 0px" }
    );

    observer.observe(el);
    const safetyTimer = window.setTimeout(() => setVisible(true), 450);

    return () => {
      observer.disconnect();
      window.clearTimeout(safetyTimer);
    };
  }, []);

  return (
    <div
      ref={ref}
      style={{
        transitionDelay: visible && delayMs > 0 ? `${delayMs}ms` : "0ms",
      }}
      className={`rb-reveal ${visible ? "rb-reveal-visible" : ""} ${className}`}
    >
      {children}
    </div>
  );
}

interface SpotlightCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  spotlightColor?: string;
  innerClassName?: string;
}

/**
 * React Bits SpotlightCard tuned for CoachPRO:
 * - Zero React state updates per pointermove (writes directly to glow ref style)
 * - Gated cleanly via `.rb-spotlight-glow` under `@media (hover: hover) and (pointer: fine)`
 */
export function SpotlightCard({
  children,
  className = "",
  innerClassName = "",
  spotlightColor = "rgba(74, 225, 118, 0.14)",
  onPointerMove,
  onPointerLeave,
  ...rest
}: SpotlightCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerMove?.(e);
    if (e.pointerType !== "mouse" || prefersReducedMotion()) return;
    const card = cardRef.current;
    const glow = glowRef.current;
    if (!card || !glow) return;

    const rect = card.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    glow.style.opacity = "1";
    glow.style.background = `radial-gradient(240px circle at ${x}px ${y}px, ${spotlightColor}, transparent 70%)`;
  };

  const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    onPointerLeave?.(e);
    if (glowRef.current) {
      glowRef.current.style.opacity = "0";
    }
  };

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`relative overflow-hidden ${className}`}
      {...rest}
    >
      <div
        ref={glowRef}
        aria-hidden="true"
        className="rb-spotlight-glow pointer-events-none absolute inset-0 z-0 opacity-0 transition-opacity duration-200"
      />
      <div className={`relative z-10 h-full ${innerClassName}`}>{children}</div>
    </div>
  );
}

interface ShinyTextProps {
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

/**
 * React Bits ShinyText subtle sweep highlight.
 */
export function ShinyText({
  children,
  className = "",
  disabled = false,
}: ShinyTextProps) {
  return (
    <span className={`${disabled ? "" : "rb-shiny-text"} ${className}`}>
      {children}
    </span>
  );
}

interface BlurTextProps {
  text: string;
  className?: string;
}

/**
 * React Bits BlurText compact headline focus-in (keeps blur <= 5px for Safari perf).
 */
export function BlurText({ text, className = "" }: BlurTextProps) {
  return <span className={`rb-blur-text inline-block ${className}`}>{text}</span>;
}

interface StarBorderProps {
  children: React.ReactNode;
  className?: string;
}

/**
 * React Bits StarBorder subtle ambient rim accent using composite transform rotation.
 */
export function StarBorder({ children, className = "" }: StarBorderProps) {
  return (
    <div className={`relative rounded-2xl p-[1px] overflow-hidden ${className}`}>
      <div
        aria-hidden="true"
        className="rb-star-border-ring pointer-events-none absolute -inset-[100%]"
      />
      <div className="relative z-10 rounded-[15px] bg-card h-full">{children}</div>
    </div>
  );
}
