"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  ANATOMY_HOTSPOTS,
  AnatomyHotspot,
  AnatomyView,
  getAnatomyViewFromAngle,
  isSurroundingHotspot,
} from "@/lib/anatomyHotspots";
import { useLanguage } from "@/lib/i18n";

interface AnatomyPainSelectorProps {
  selectedHotspotId: string;
  onSelectHotspot: (hotspot: AnatomyHotspot) => void;
}

/**
 * Interactive 3D-illusion rotatable human anatomy selector with
 * Front (0 deg), Side (90 deg), and Back (180 deg) views, swipe/drag
 * rotation, and 44px+ pain/surrounding hotspots.
 */
export function AnatomyPainSelector({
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
  const activeSpot = useMemo(
    () => (selectedHotspotId ? ANATOMY_HOTSPOTS.find((h) => h.id === selectedHotspotId) : undefined),
    [selectedHotspotId]
  );

  // Sync cardinal angle smoothly if caller picks a hotspot from another view initially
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
    // Allow horizontal trackpad scrub or Shift+scroll without blocking vertical page scroll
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

      {/* 3D-Illusion Interactive Anatomy Heat Map Stage */}
      <div className="body-stage relative rounded-xl bg-[#131313] border border-border/80 p-3 overflow-hidden select-none">
        <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400 mb-1 relative z-20">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#4ae176] animate-pulse" aria-hidden="true" />
            <span>
              {tx("Drag or swipe to rotate • Tap any muscle", "Arrastra para girar • Toca un músculo")}
            </span>
          </span>
          <span className="font-mono tabular-nums text-zinc-300" aria-live="polite">
            {Math.round(angle)}°
          </span>
        </div>

        {/* Centered 330x420 interactive anatomy canvas so percentage hotspots align across all screen widths */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onWheel={handleWheel}
          className="relative mx-auto w-full max-w-[330px] h-[390px] sm:h-[420px] cursor-grab active:cursor-grabbing overflow-hidden"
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
            <div
              className="absolute inset-0 w-full h-full pointer-events-none select-none transition-opacity duration-150"
              style={{ opacity: frontOpacity }}
              aria-hidden="true"
            >
              <FrontAnatomySvg />
            </div>

            {/* Side Musculature Layer (90 deg) */}
            <div
              className="absolute inset-0 w-full h-full pointer-events-none select-none transition-opacity duration-150"
              style={{ opacity: sideOpacity }}
              aria-hidden="true"
            >
              <SideAnatomySvg />
            </div>

            {/* Back Musculature Layer (180 deg) */}
            <div
              className="absolute inset-0 w-full h-full pointer-events-none select-none transition-opacity duration-150"
              style={{ opacity: backOpacity }}
              aria-hidden="true"
            >
              <BackAnatomySvg />
            </div>

            {/* Touch-Friendly 44px+ Muscle/Joint Hotspots */}
            <div className="absolute inset-0 z-10">
              {visibleHotspots.map((spot) => {
                const isPrimary = Boolean(activeSpot && spot.id === activeSpot.id);
                const isSurrounding = isSurroundingHotspot(spot, activeSpot);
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
                      className={`hotspot-dot w-4 h-4 rounded-full border-2 ${
                        isPrimary
                          ? "hotspot-primary animate-pulse"
                          : isSurrounding
                          ? "hotspot-surrounding"
                          : "bg-zinc-800/80 border-zinc-400/60 group-hover:border-[#4ae176] group-hover:scale-110"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Compact Rotation Scrub Bar + Legend */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 relative z-20">
          <div className="bg-black/80 backdrop-blur-md border border-zinc-700/70 rounded-lg px-2.5 py-1.5 flex items-center gap-3 text-[11px] font-semibold text-zinc-300">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#ef4444] shadow-[0_0_8px_#ef4444]" aria-hidden="true" />
              <span>{tx("Primary Pain", "Dolor Principal")}</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#f59e0b] shadow-[0_0_8px_#f59e0b]" aria-hidden="true" />
              <span>{tx("Surrounding Area", "Zona Cercana")}</span>
            </span>
          </div>

          <label className="flex items-center gap-2 text-[10px] font-mono text-zinc-400 bg-black/70 border border-zinc-800 rounded-lg px-2 py-1">
            <span>{tx("Rotate", "Girar")}</span>
            <input
              type="range"
              min={0}
              max={180}
              step={1}
              value={Math.round(angle)}
              onChange={(e) => setTargetAngle(Number(e.target.value), false)}
              aria-label={tx("Rotate anatomy view angle", "Girar ángulo del cuerpo")}
              className="w-20 accent-[#4ae176] cursor-pointer"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * Self-contained high-contrast dark anatomical silhouettes (viewBox 330x420)
 * Engineered to match every hotspot coordinate across Front (0°), Side (90°),
 * and Back (180°) with crisp muscle contours and zero external asset dependencies.
 * ============================================================================ */

function AnatomyDefs() {
  return (
    <defs>
      <radialGradient id="bodySpotlight" cx="50%" cy="46%" r="52%">
        <stop offset="0%" stopColor="#2b332e" stopOpacity="0.45" />
        <stop offset="65%" stopColor="#1b1b1c" stopOpacity="0.25" />
        <stop offset="100%" stopColor="#131313" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="muscleFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#353739" />
        <stop offset="50%" stopColor="#26282a" />
        <stop offset="100%" stopColor="#1d1f21" />
      </linearGradient>
      <linearGradient id="muscleFiber" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#464a4d" stopOpacity="0.65" />
        <stop offset="100%" stopColor="#222426" stopOpacity="0.35" />
      </linearGradient>
    </defs>
  );
}

function FrontAnatomySvg() {
  return (
    <svg
      viewBox="0 0 330 420"
      className="w-full h-full"
      role="img"
      aria-label="Front muscular anatomy silhouette"
    >
      <AnatomyDefs />
      <ellipse cx="165" cy="205" rx="135" ry="185" fill="url(#bodySpotlight)" />
      {/* subtle platform ring */}
      <ellipse cx="165" cy="398" rx="68" ry="10" fill="none" stroke="#4ae176" strokeOpacity="0.22" strokeWidth="1.5" />

      {/* Head & Neck */}
      <ellipse cx="165" cy="39" rx="18" ry="22" fill="url(#muscleFill)" stroke="#5c6064" strokeWidth="1.4" />
      <path d="M153 58 L177 58 L182 77 L148 77 Z" fill="url(#muscleFill)" stroke="#5c6064" strokeWidth="1.3" />

      {/* Shoulders & Torso Outline */}
      <path
        d="M148 76 C126 78, 108 88, 106 108 L92 146 L76 196 C75 204, 83 206, 89 196 L106 156 L116 125 L122 178 C124 196, 122 208, 128 218 L124 275 C124 290, 128 304, 130 332 L134 374 C132 385, 136 392, 149 392 C156 392, 157 383, 155 372 L154 328 L158 274 L165 224 L172 274 L176 328 L175 372 C173 383, 174 392, 181 392 C194 392, 198 385, 196 374 L200 332 C202 304, 206 290, 206 275 L202 218 C208 208, 206 196, 208 178 L214 125 L224 156 L241 196 C247 206, 255 204, 254 196 L238 146 L224 108 C222 88, 204 78, 182 76 Z"
        fill="url(#muscleFill)"
        stroke="#62666b"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Pectorals */}
      <path d="M164 95 C148 92, 126 95, 120 112 C122 126, 146 130, 163 123 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />
      <path d="M166 95 C182 92, 204 95, 210 112 C208 126, 184 130, 167 123 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />

      {/* Deltoids */}
      <path d="M122 82 C108 86, 102 100, 107 115 C115 112, 123 102, 126 92 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />
      <path d="M208 82 C222 86, 228 100, 223 115 C215 112, 207 102, 204 92 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />

      {/* Ab / Core 6-pack Grid */}
      <path d="M148 134 L162 134 L162 150 L149 149 Z M168 134 L182 134 L181 149 L168 150 Z" fill="#2d3135" stroke="#53575c" strokeWidth="1" />
      <path d="M149 154 L162 154 L162 170 L150 169 Z M168 154 L181 154 L180 169 L168 170 Z" fill="#2d3135" stroke="#53575c" strokeWidth="1" />
      <path d="M150 174 L162 174 L162 194 L152 191 Z M168 174 L180 174 L178 191 L168 194 Z" fill="#2d3135" stroke="#53575c" strokeWidth="1" />

      {/* Quads & Kneecap Contours */}
      <path d="M132 218 C130 245, 134 268, 142 278 C150 268, 154 244, 152 222 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />
      <path d="M198 218 C200 245, 196 268, 188 278 C180 268, 176 244, 178 222 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />
      <ellipse cx="142" cy="290" rx="8" ry="10" fill="#2a2d30" stroke="#5d6268" strokeWidth="1.1" />
      <ellipse cx="188" cy="290" rx="8" ry="10" fill="#2a2d30" stroke="#5d6268" strokeWidth="1.1" />

      {/* Centerline */}
      <line x1="165" y1="62" x2="165" y2="215" stroke="#4ae176" strokeOpacity="0.12" strokeDasharray="3 4" />
    </svg>
  );
}

function SideAnatomySvg() {
  return (
    <svg
      viewBox="0 0 330 420"
      className="w-full h-full"
      role="img"
      aria-label="Side muscular anatomy silhouette"
    >
      <AnatomyDefs />
      <ellipse cx="165" cy="205" rx="115" ry="185" fill="url(#bodySpotlight)" />
      <ellipse cx="165" cy="398" rx="52" ry="9" fill="none" stroke="#4ae176" strokeOpacity="0.22" strokeWidth="1.5" />

      {/* Profile Head */}
      <path
        d="M150 24 C158 14, 178 16, 184 30 L187 40 L183 44 L184 53 C182 59, 174 60, 169 59 L169 72 L152 72 L151 54 C144 47, 143 32, 150 24 Z"
        fill="url(#muscleFill)"
        stroke="#5c6064"
        strokeWidth="1.4"
      />

      {/* Profile Torso, Arm & Legs (facing right) */}
      <path
        d="M150 72 C137 82, 134 104, 140 132 L144 176 C140 198, 138 220, 144 252 L146 294 L144 338 L149 376 C148 387, 152 392, 178 392 C188 392, 190 385, 177 378 L169 366 L174 334 C178 312, 178 290, 176 266 L184 234 C187 205, 185 186, 182 162 L187 128 C191 106, 184 84, 170 72 Z"
        fill="url(#muscleFill)"
        stroke="#62666b"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Side Arm & Deltoid Cap */}
      <path
        d="M158 84 C169 83, 176 92, 175 110 L170 144 L167 188 C166 198, 157 201, 154 191 L149 148 L147 110 C147 94, 150 86, 158 84 Z"
        fill="url(#muscleFiber)"
        stroke="#5f6469"
        strokeWidth="1.3"
      />

      {/* Obliques / Rib Serations & Quad/Glute Separation */}
      <path d="M174 134 C181 140, 181 162, 175 174" fill="none" stroke="#53575c" strokeWidth="1.2" />
      <path d="M144 198 C154 196, 164 206, 162 224 C150 226, 142 214, 144 198 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />
      <path d="M168 226 C178 232, 181 260, 175 278" fill="none" stroke="#5d6268" strokeWidth="1.2" />
    </svg>
  );
}

function BackAnatomySvg() {
  return (
    <svg
      viewBox="0 0 330 420"
      className="w-full h-full"
      role="img"
      aria-label="Back muscular anatomy silhouette"
    >
      <AnatomyDefs />
      <ellipse cx="165" cy="205" rx="135" ry="185" fill="url(#bodySpotlight)" />
      <ellipse cx="165" cy="398" rx="68" ry="10" fill="none" stroke="#4ae176" strokeOpacity="0.22" strokeWidth="1.5" />

      {/* Back of Head & Upper Traps */}
      <ellipse cx="165" cy="38" rx="18" ry="21" fill="url(#muscleFill)" stroke="#5c6064" strokeWidth="1.4" />
      <path d="M151 56 L179 56 L195 82 L135 82 Z" fill="url(#muscleFiber)" stroke="#5c6064" strokeWidth="1.3" />

      {/* Full Posterior Body */}
      <path
        d="M144 76 C122 80, 108 90, 105 110 L92 148 L77 196 C76 204, 84 206, 90 196 L106 156 L116 125 L125 172 C127 194, 124 208, 130 220 L126 276 C126 292, 130 308, 132 332 L135 374 C133 385, 137 392, 150 392 C157 392, 157 383, 155 372 L154 328 L158 274 L165 224 L172 274 L176 328 L175 372 C173 383, 173 392, 180 392 C193 392, 197 385, 195 374 L198 332 C200 308, 204 292, 204 276 L200 220 C206 208, 203 194, 205 172 L214 125 L224 156 L240 196 C246 206, 254 204, 253 196 L238 148 L225 110 C222 90, 208 80, 186 76 Z"
        fill="url(#muscleFill)"
        stroke="#62666b"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />

      {/* Lats & Rhomboid V-Taper */}
      <path d="M163 94 L126 112 L134 156 L163 166 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />
      <path d="M167 94 L204 112 L196 156 L167 166 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />

      {/* Glutes */}
      <path d="M132 198 C144 192, 161 196, 163 220 C150 228, 133 222, 132 198 Z" fill="url(#muscleFiber)" stroke="#585d62" strokeWidth="1.2" />
      <path d="M198 198 C186 192, 169 196, 167 220 C180 228, 197 222, 198 198 Z" fill="url(#muscleFiber)" stroke="#585d62" strokeWidth="1.2" />

      {/* Gastrocnemius / Calves */}
      <path d="M133 305 C137 298, 148 300, 152 318 C149 332, 136 334, 133 305 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />
      <path d="M197 305 C193 298, 182 300, 178 318 C181 332, 194 334, 197 305 Z" fill="url(#muscleFiber)" stroke="#555a5e" strokeWidth="1.1" />

      {/* Spine Channel */}
      <line x1="165" y1="62" x2="165" y2="195" stroke="#4ae176" strokeOpacity="0.16" strokeDasharray="3 3" />
    </svg>
  );
}
