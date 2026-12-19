"use client";

import React, { useMemo, useRef, useState } from "react";
import Image from "next/image";
import {
  ANATOMY_HOTSPOTS,
  AnatomyHotspot,
  AnatomyView,
  getAnatomyViewFromAngle,
  isSurroundingHotspot,
} from "@/lib/anatomyHotspots";
import { useLanguage } from "@/lib/i18n";

interface AnatomyPainSelectorProps {
  selectedHotspotIds?: string[];
  selectedHotspotId?: string;
  onSelectHotspot: (hotspot: AnatomyHotspot) => void;
}

/**
 * Interactive 3D-illusion rotatable human anatomy selector backed by
 * studio-lit Front (0 deg), Side (90 deg), and Back (180 deg) musculature
 * renders in /public/anatomy/*.jpg with 48 precision touch hotspots.
 * Supports toggling multiple simultaneous pain/injury regions cleanly.
 */
export function AnatomyPainSelector({
  selectedHotspotIds,
  selectedHotspotId,
  onSelectHotspot,
}: AnatomyPainSelectorProps) {
  const { isEs, tx } = useLanguage();
  const [angle, setAngle] = useState<number>(0);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);
  const dragStateRef = useRef<{ active: boolean; startX: number; startAngle: number }>({
    active: false,
    startX: 0,
    startAngle: 0,
  });

  const activeView: AnatomyView = useMemo(() => getAnatomyViewFromAngle(angle), [angle]);
  const activeSpots = useMemo(() => {
    const ids =
      selectedHotspotIds && selectedHotspotIds.length > 0
        ? selectedHotspotIds
        : selectedHotspotId
          ? [selectedHotspotId]
          : [];
    const idSet = new Set(ids);
    return ANATOMY_HOTSPOTS.filter((h) => idSet.has(h.id));
  }, [selectedHotspotIds, selectedHotspotId]);
  const activeIdSet = useMemo(() => new Set(activeSpots.map((s) => s.id)), [activeSpots]);

  const setTargetAngle = (nextAngle: number, animate = false) => {
    setIsAnimating(animate);
    setAngle(Math.max(0, Math.min(180, nextAngle)));
  };

  const frontOpacity = Math.max(0, 1 - angle / 90);
  const sideOpacity =
    angle <= 90 ? angle / 90 : Math.max(0, 1 - (angle - 90) / 90);
  const backOpacity = Math.max(0, (angle - 90) / 90);

  const nearestCardinal = angle < 45 ? 0 : angle < 135 ? 90 : 180;
  const tiltY = (angle - nearestCardinal) * 0.35;

  const visibleHotspots = useMemo(
    () => ANATOMY_HOTSPOTS.filter((spot) => spot.view === activeView),
    [activeView]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startAngle: angle,
    };
    setIsAnimating(false);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const deltaX = e.clientX - dragStateRef.current.startX;
    setTargetAngle(dragStateRef.current.startAngle + deltaX * 0.65, false);
  };

  const handlePointerEnd = () => {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    if (angle < 20) setTargetAngle(0, true);
    else if (Math.abs(angle - 90) < 20) setTargetAngle(90, true);
    else if (angle > 160) setTargetAngle(180, true);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
      e.preventDefault();
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      setTargetAngle(angle + delta * 0.25, false);
    }
  };

  return (
    <div className="space-y-3 pt-2.5 border-t border-border">
      {/* Quick-View Controls (Front / Side / Back) */}
      <div
        className="bg-background/80 p-1 rounded-xl grid grid-cols-3 gap-1 border border-border"
        role="tablist"
        aria-label={tx("Anatomy body orientation", "Orientación del cuerpo")}
      >
        {(
          [
            { id: "front", angle: 0, en: "Front", es: "Frente" },
            { id: "side", angle: 90, en: "Side", es: "Perfil" },
            { id: "back", angle: 180, en: "Back", es: "Espalda" },
          ] as const
        ).map((viewBtn) => {
          const isSelected = activeView === viewBtn.id;
          return (
            <button
              key={viewBtn.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setTargetAngle(viewBtn.angle, true)}
              className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                isSelected
                  ? "bg-card text-foreground shadow-sm border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tx(viewBtn.en, viewBtn.es)}
            </button>
          );
        })}
      </div>

      {/* 3D Studio Anatomy Stage (Matches uploaded 764x1024 #111113 images seamlessly) */}
      <div className="body-stage relative rounded-2xl bg-[#111113] border border-zinc-800/80 p-3 overflow-hidden select-none">
        <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400 mb-1.5 relative z-20">
          <span>
            {tx("Swipe to rotate • Tap muscles (multi-select)", "Desliza • Toca uno o varios músculos")}
          </span>
          <div className="flex items-center gap-2">
            {activeSpots.length > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#ef4444]/20 border border-[#ef4444]/40 text-[#fecaca] font-semibold tabular-nums">
                {activeSpots.length} {tx(activeSpots.length === 1 ? "zone" : "zones", activeSpots.length === 1 ? "zona" : "zonas")}
              </span>
            )}
            <span className="font-mono tabular-nums text-zinc-300" aria-live="polite">
              {Math.round(angle)}°
            </span>
          </div>
        </div>

        {/* Exact 764:1024 aspect box so all 48 percentage coordinates align cleanly at every viewport size */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onWheel={handleWheel}
          className="relative mx-auto w-full max-w-[310px] aspect-[764/1024] cursor-grab active:cursor-grabbing overflow-hidden rounded-xl"
          style={{ touchAction: "pan-y" }}
        >
          <div
            className="anatomy-3d-stage relative w-full h-full"
            style={{
              transition: isAnimating ? "transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)" : "none",
              transform: `rotateY(${tiltY.toFixed(2)}deg)`,
            }}
          >
            {/* Front Musculature Layer (0 deg) */}
            <Image
              src="/anatomy/front.jpg"
              alt={tx("Front human muscular anatomy", "Anatomía muscular frontal")}
              fill
              sizes="310px"
              draggable={false}
              className="object-cover pointer-events-none select-none transition-opacity duration-150"
              style={{ opacity: frontOpacity }}
            />

            {/* Side Musculature Layer (90 deg) */}
            <Image
              src="/anatomy/side.jpg"
              alt={tx("Side human muscular anatomy", "Anatomía muscular lateral")}
              fill
              sizes="310px"
              draggable={false}
              className="object-cover pointer-events-none select-none transition-opacity duration-150"
              style={{ opacity: sideOpacity }}
            />

            {/* Back Musculature Layer (180 deg) */}
            <Image
              src="/anatomy/back.jpg"
              alt={tx("Back human muscular anatomy", "Anatomía muscular posterior")}
              fill
              sizes="310px"
              draggable={false}
              className="object-cover pointer-events-none select-none transition-opacity duration-150"
              style={{ opacity: backOpacity }}
            />

            {/* Soft edge vignette blending into #111113 stage */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 shadow-[inset_0_0_28px_12px_#111113]"
            />

            {/* Precision 44px+ Tap Targets with Minimal Unselected Pins */}
            <div className="absolute inset-0 z-10">
              {visibleHotspots.map((spot) => {
                const isPrimary = activeIdSet.has(spot.id);
                const isSurrounding =
                  !isPrimary &&
                  activeSpots.some((selected) => isSurroundingHotspot(spot, selected));
                const spotLabel = isEs ? spot.labelEs : spot.label;

                return (
                  <button
                    key={spot.id}
                    type="button"
                    aria-label={spotLabel}
                    aria-pressed={isPrimary}
                    title={spotLabel}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectHotspot(spot);
                    }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4ae176] group cursor-pointer"
                    style={{ left: `${spot.x}%`, top: `${spot.y}%` }}
                  >
                    <span
                      className={`hotspot-dot rounded-full transition-all ${
                        isPrimary
                          ? "w-4 h-4 border-2 hotspot-primary animate-pulse"
                          : isSurrounding
                          ? "w-3.5 h-3.5 border-2 hotspot-surrounding"
                          : "w-2.5 h-2.5 border border-white/65 bg-black/35 group-hover:w-3.5 group-hover:h-3.5 group-hover:border-[#4ae176] group-hover:bg-[#4ae176]/60"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Clean Single-Row Legend + Rotation Control */}
        <div className="mt-2.5 flex items-center justify-between gap-2 relative z-20 px-0.5">
          <div className="flex items-center gap-3 text-[11px] font-semibold text-zinc-300">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#ef4444] shadow-[0_0_6px_#ef4444]" aria-hidden="true" />
              <span>{tx("Primary", "Principal")}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#f59e0b] shadow-[0_0_6px_#f59e0b]" aria-hidden="true" />
              <span>{tx("Related", "Cercana")}</span>
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={180}
            step={1}
            value={Math.round(angle)}
            onChange={(e) => setTargetAngle(Number(e.target.value), false)}
            aria-label={tx("Rotate anatomy angle", "Girar ángulo")}
            className="w-28 h-11 accent-[#4ae176] cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
}
