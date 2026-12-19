"use client";

import React, { useState } from "react";
import Image from "next/image";
import {
  CompanionMood,
  CompanionHeadwear,
  CompanionProp,
  EvolutionStageNumber,
  getEvolutionStage,
} from "@/lib/companion";
import { soundController } from "@/lib/audio";

interface BonoboAvatarProps {
  mood?: CompanionMood;
  headwear?: CompanionHeadwear;
  prop?: CompanionProp;
  stage?: EvolutionStageNumber;
  level?: number;
  isEating?: boolean;
  lockedSilhouette?: boolean;
  evolveBurst?: boolean;
  size?: number;
  priority?: boolean;
  className?: string;
  onClick?: () => void;
}

const MOOD_IMAGE_MAP: Record<CompanionMood, string> = {
  happy: "/companion/bonobo-welcoming.png",
  content: "/companion/bonobo-welcoming.png",
  hungry: "/companion/bonobo-welcoming.png",
  focused: "/companion/bonobo-pumped.png",
  pumped: "/companion/bonobo-pumped.png",
  celebrating: "/companion/bonobo-celebration.png",
  caring: "/companion/bonobo-recovery.png",
  sleepy: "/companion/bonobo-recovery.png",
};

const HEADWEAR_ICON: Partial<Record<CompanionHeadwear, string>> = {
  beanie: "🧶",
  scouter: "🟢",
  gold_crown: "👑",
};

const PROP_ICON: Partial<Record<CompanionProp, string>> = {
  banana: "🍌",
  tiny_dumbbell: "🏋️",
  iced_coffee: "🥤",
  golden_banana: "⚡",
};

function getStageRingClass(stage: EvolutionStageNumber, locked: boolean): string {
  if (locked) return "border-zinc-700/80";
  switch (stage) {
    case 4:
      return "border-slate-200/80 shadow-[0_0_24px_rgba(226,232,240,0.22)]";
    case 3:
      return "border-amber-400/80 shadow-[0_0_22px_rgba(251,191,36,0.24)]";
    case 2:
      return "border-orange-500/75 shadow-[0_0_18px_rgba(249,115,22,0.2)]";
    default:
      return "border-zinc-700/80";
  }
}

/**
 * High-definition 3D studio Bonobo companion avatar backed by curated
 * /public/companion/bonobo-*.png artwork with evolution rings and gear badges.
 */
export function BonoboAvatar({
  mood = "happy",
  headwear = "red_headband",
  prop = "tiny_dumbbell",
  stage,
  level = 1,
  isEating = false,
  lockedSilhouette = false,
  evolveBurst = false,
  size = 140,
  priority = false,
  className = "",
  onClick,
}: BonoboAvatarProps) {
  const [bouncing, setBouncing] = useState(false);

  const resolvedStage: EvolutionStageNumber = stage ?? getEvolutionStage(level).stage;
  const imgSrc = MOOD_IMAGE_MAP[mood] || "/companion/bonobo-welcoming.png";
  const ringClass = getStageRingClass(resolvedStage, lockedSilhouette);

  const headwearEmoji = !lockedSilhouette ? HEADWEAR_ICON[headwear] : undefined;
  const propEmoji = !lockedSilhouette && prop !== "tiny_dumbbell" ? PROP_ICON[prop] : undefined;

  const zoomScale =
    resolvedStage === 4 ? "scale-110" : resolvedStage === 3 ? "scale-105" : "scale-100";

  const handleClick = () => {
    if (!onClick) return;
    setBouncing(true);
    soundController.playPop();
    setTimeout(() => setBouncing(false), 200);
    onClick();
  };

  const renderInteractiveWrapper = Boolean(onClick);

  return (
    <div
      onClick={onClick ? handleClick : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleClick();
              }
            }
          : undefined
      }
      role={renderInteractiveWrapper ? "button" : undefined}
      tabIndex={renderInteractiveWrapper ? 0 : undefined}
      aria-label={`Bonobo companion — ${getEvolutionStage(resolvedStage * 2 - 1).name}`}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#121214] border-2 ${ringClass} select-none transition-transform duration-150 ${
        renderInteractiveWrapper ? "cursor-pointer active:scale-[0.97]" : ""
      } ${bouncing ? "scale-[1.05]" : ""} ${evolveBurst ? "bonobo-evolve-burst" : ""} ${className}`}
      style={{ width: size, height: size }}
    >
      <Image
        src={imgSrc}
        alt="Barnaby the Bonobo"
        width={size}
        height={size}
        sizes={`${size}px`}
        priority={priority}
        draggable={false}
        className={`w-full h-full object-cover object-top transition-transform duration-300 ${zoomScale} ${
          lockedSilhouette ? "brightness-0 opacity-30" : ""
        }`}
      />

      {/* Equipped Headwear Badge (for unlockable gear) */}
      {headwearEmoji && size >= 64 && (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/80 border border-zinc-600/80 text-[11px] flex items-center justify-center shadow"
        >
          {headwearEmoji}
        </span>
      )}

      {/* Equipped Prop / Eating Snack Indicator */}
      {(isEating || (propEmoji && size >= 72)) && (
        <span
          aria-hidden="true"
          className="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-black/80 border border-amber-400/70 text-[11px] flex items-center justify-center shadow"
        >
          {isEating ? "🍌" : propEmoji}
        </span>
      )}

      {/* Sleepy Mood Indicator */}
      {mood === "sleepy" && !lockedSilhouette && size >= 64 && (
        <span
          aria-hidden="true"
          className="absolute top-1 left-1.5 px-1.5 py-0.5 rounded-full bg-black/75 border border-zinc-700 text-[9px] font-bold text-zinc-200"
        >
          Zzz
        </span>
      )}

      {/* Mystery Silhouette Question Mark */}
      {lockedSilhouette && (
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-8 h-8 rounded-full bg-zinc-900/90 border border-zinc-600 text-zinc-300 font-black text-base flex items-center justify-center">
            ?
          </span>
        </span>
      )}
    </div>
  );
}
