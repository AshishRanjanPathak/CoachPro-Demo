export type AnatomyView = "front" | "side" | "back";

export interface AnatomyHotspot {
  id: string;
  label: string;
  labelEs: string;
  view: AnatomyView;
  x: number;
  y: number;
  surrounding: string[];
  surroundingEs: string[];
}

// Calibrated to the 764x1024 front.jpg, side.jpg, and back.jpg studio anatomy images
export const ANATOMY_HOTSPOTS: AnatomyHotspot[] = [
  // 1. Front View (20 symmetrical spots)
  {
    id: "front-head-neck",
    label: "Head / Neck",
    labelEs: "Cabeza / Cuello",
    view: "front",
    x: 50,
    y: 16,
    surrounding: ["Right Shoulder", "Left Shoulder", "Right Chest", "Left Chest"],
    surroundingEs: ["Hombro Derecho", "Hombro Izquierdo", "Pecho Derecho", "Pecho Izquierdo"],
  },
  {
    id: "front-right-shoulder",
    label: "Right Shoulder",
    labelEs: "Hombro Derecho",
    view: "front",
    x: 37,
    y: 23,
    surrounding: ["Head / Neck", "Right Chest", "Right Bicep"],
    surroundingEs: ["Cabeza / Cuello", "Pecho Derecho", "Bíceps Derecho"],
  },
  {
    id: "front-left-shoulder",
    label: "Left Shoulder",
    labelEs: "Hombro Izquierdo",
    view: "front",
    x: 63,
    y: 23,
    surrounding: ["Head / Neck", "Left Chest", "Left Bicep"],
    surroundingEs: ["Cabeza / Cuello", "Pecho Izquierdo", "Bíceps Izquierdo"],
  },
  {
    id: "front-right-chest",
    label: "Right Chest",
    labelEs: "Pecho Derecho",
    view: "front",
    x: 44,
    y: 27,
    surrounding: ["Right Shoulder", "Core / Abs", "Head / Neck"],
    surroundingEs: ["Hombro Derecho", "Abdomen / Core", "Cabeza / Cuello"],
  },
  {
    id: "front-left-chest",
    label: "Left Chest",
    labelEs: "Pecho Izquierdo",
    view: "front",
    x: 56,
    y: 27,
    surrounding: ["Left Shoulder", "Core / Abs", "Head / Neck"],
    surroundingEs: ["Hombro Izquierdo", "Abdomen / Core", "Cabeza / Cuello"],
  },
  {
    id: "front-right-bicep",
    label: "Right Bicep",
    labelEs: "Bíceps Derecho",
    view: "front",
    x: 34,
    y: 33,
    surrounding: ["Right Shoulder", "Right Forearm / Wrist"],
    surroundingEs: ["Hombro Derecho", "Antebrazo / Muñeca Derecha"],
  },
  {
    id: "front-left-bicep",
    label: "Left Bicep",
    labelEs: "Bíceps Izquierdo",
    view: "front",
    x: 66,
    y: 33,
    surrounding: ["Left Shoulder", "Left Forearm / Wrist"],
    surroundingEs: ["Hombro Izquierdo", "Antebrazo / Muñeca Izquierda"],
  },
  {
    id: "front-right-forearm",
    label: "Right Forearm / Wrist",
    labelEs: "Antebrazo / Muñeca Derecha",
    view: "front",
    x: 30,
    y: 44,
    surrounding: ["Right Bicep"],
    surroundingEs: ["Bíceps Derecho"],
  },
  {
    id: "front-left-forearm",
    label: "Left Forearm / Wrist",
    labelEs: "Antebrazo / Muñeca Izquierda",
    view: "front",
    x: 70,
    y: 44,
    surrounding: ["Left Bicep"],
    surroundingEs: ["Bíceps Izquierdo"],
  },
  {
    id: "front-core",
    label: "Core / Abs",
    labelEs: "Abdomen / Core",
    view: "front",
    x: 50,
    y: 37,
    surrounding: ["Right Chest", "Left Chest", "Right Hip", "Left Hip"],
    surroundingEs: ["Pecho Derecho", "Pecho Izquierdo", "Cadera Derecha", "Cadera Izquierda"],
  },
  {
    id: "front-right-hip",
    label: "Right Hip",
    labelEs: "Cadera Derecha",
    view: "front",
    x: 42,
    y: 49,
    surrounding: ["Core / Abs", "Right Quad"],
    surroundingEs: ["Abdomen / Core", "Cuádriceps Derecho"],
  },
  {
    id: "front-left-hip",
    label: "Left Hip",
    labelEs: "Cadera Izquierda",
    view: "front",
    x: 58,
    y: 49,
    surrounding: ["Core / Abs", "Left Quad"],
    surroundingEs: ["Abdomen / Core", "Cuádriceps Izquierdo"],
  },
  {
    id: "front-right-quad",
    label: "Right Quad",
    labelEs: "Cuádriceps Derecho",
    view: "front",
    x: 43,
    y: 59,
    surrounding: ["Right Hip", "Right Knee"],
    surroundingEs: ["Cadera Derecha", "Rodilla Derecha"],
  },
  {
    id: "front-left-quad",
    label: "Left Quad",
    labelEs: "Cuádriceps Izquierdo",
    view: "front",
    x: 58,
    y: 59,
    surrounding: ["Left Hip", "Left Knee"],
    surroundingEs: ["Cadera Izquierda", "Rodilla Izquierda"],
  },
  {
    id: "right-knee",
    label: "Right Knee",
    labelEs: "Rodilla Derecha",
    view: "front",
    x: 44,
    y: 70,
    surrounding: ["Right Quad", "Right Shin / Calf"],
    surroundingEs: ["Cuádriceps Derecho", "Tibia / Gemelo Derecho"],
  },
  {
    id: "left-knee",
    label: "Left Knee",
    labelEs: "Rodilla Izquierda",
    view: "front",
    x: 57,
    y: 70,
    surrounding: ["Left Quad", "Left Shin / Calf"],
    surroundingEs: ["Cuádriceps Izquierdo", "Tibia / Gemelo Izquierdo"],
  },
  {
    id: "front-right-shin",
    label: "Right Shin / Calf",
    labelEs: "Tibia / Gemelo Derecho",
    view: "front",
    x: 44,
    y: 80,
    surrounding: ["Right Knee", "Right Ankle / Foot"],
    surroundingEs: ["Rodilla Derecha", "Tobillo / Pie Derecho"],
  },
  {
    id: "front-left-shin",
    label: "Left Shin / Calf",
    labelEs: "Tibia / Gemelo Izquierdo",
    view: "front",
    x: 58,
    y: 80,
    surrounding: ["Left Knee", "Left Ankle / Foot"],
    surroundingEs: ["Rodilla Izquierda", "Tobillo / Pie Izquierdo"],
  },
  {
    id: "front-right-ankle",
    label: "Right Ankle / Foot",
    labelEs: "Tobillo / Pie Derecho",
    view: "front",
    x: 44,
    y: 90,
    surrounding: ["Right Shin / Calf"],
    surroundingEs: ["Tibia / Gemelo Derecho"],
  },
  {
    id: "front-left-ankle",
    label: "Left Ankle / Foot",
    labelEs: "Tobillo / Pie Izquierdo",
    view: "front",
    x: 57,
    y: 90,
    surrounding: ["Left Shin / Calf"],
    surroundingEs: ["Tibia / Gemelo Izquierdo"],
  },

  // 2. Back View (16 symmetrical spots)
  {
    id: "back-neck-traps",
    label: "Neck / Traps",
    labelEs: "Cuello / Trapecios",
    view: "back",
    x: 50,
    y: 18,
    surrounding: [
      "Left Rear Shoulder",
      "Right Rear Shoulder",
      "Left Upper Back (Lat)",
      "Right Upper Back (Lat)",
    ],
    surroundingEs: [
      "Hombro Posterior Izquierdo",
      "Hombro Posterior Derecho",
      "Dorsal Izquierdo",
      "Dorsal Derecho",
    ],
  },
  {
    id: "back-left-shoulder",
    label: "Left Rear Shoulder",
    labelEs: "Hombro Posterior Izquierdo",
    view: "back",
    x: 37,
    y: 23,
    surrounding: ["Neck / Traps", "Left Upper Back (Lat)", "Left Tricep"],
    surroundingEs: ["Cuello / Trapecios", "Dorsal Izquierdo", "Tríceps Izquierdo"],
  },
  {
    id: "back-right-shoulder",
    label: "Right Rear Shoulder",
    labelEs: "Hombro Posterior Derecho",
    view: "back",
    x: 63,
    y: 23,
    surrounding: ["Neck / Traps", "Right Upper Back (Lat)", "Right Tricep"],
    surroundingEs: ["Cuello / Trapecios", "Dorsal Derecho", "Tríceps Derecho"],
  },
  {
    id: "back-left-lat",
    label: "Left Upper Back (Lat)",
    labelEs: "Dorsal Izquierdo",
    view: "back",
    x: 44,
    y: 31,
    surrounding: ["Neck / Traps", "Left Rear Shoulder", "Lower Back"],
    surroundingEs: ["Cuello / Trapecios", "Hombro Posterior Izquierdo", "Zona Lumbar"],
  },
  {
    id: "back-right-lat",
    label: "Right Upper Back (Lat)",
    labelEs: "Dorsal Derecho",
    view: "back",
    x: 56,
    y: 31,
    surrounding: ["Neck / Traps", "Right Rear Shoulder", "Lower Back"],
    surroundingEs: ["Cuello / Trapecios", "Hombro Posterior Derecho", "Zona Lumbar"],
  },
  {
    id: "back-left-tricep",
    label: "Left Tricep",
    labelEs: "Tríceps Izquierdo",
    view: "back",
    x: 34,
    y: 33,
    surrounding: ["Left Rear Shoulder"],
    surroundingEs: ["Hombro Posterior Izquierdo"],
  },
  {
    id: "back-right-tricep",
    label: "Right Tricep",
    labelEs: "Tríceps Derecho",
    view: "back",
    x: 66,
    y: 33,
    surrounding: ["Right Rear Shoulder"],
    surroundingEs: ["Hombro Posterior Derecho"],
  },
  {
    id: "back-lower-back",
    label: "Lower Back",
    labelEs: "Zona Lumbar",
    view: "back",
    x: 50,
    y: 41,
    surrounding: ["Left Upper Back (Lat)", "Right Upper Back (Lat)", "Left Glute", "Right Glute"],
    surroundingEs: ["Dorsal Izquierdo", "Dorsal Derecho", "Glúteo Izquierdo", "Glúteo Derecho"],
  },
  {
    id: "back-left-glute",
    label: "Left Glute",
    labelEs: "Glúteo Izquierdo",
    view: "back",
    x: 44,
    y: 50,
    surrounding: ["Lower Back", "Left Hamstring"],
    surroundingEs: ["Zona Lumbar", "Isquio Izquierdo"],
  },
  {
    id: "back-right-glute",
    label: "Right Glute",
    labelEs: "Glúteo Derecho",
    view: "back",
    x: 56,
    y: 50,
    surrounding: ["Lower Back", "Right Hamstring"],
    surroundingEs: ["Zona Lumbar", "Isquio Derecho"],
  },
  {
    id: "back-left-hamstring",
    label: "Left Hamstring",
    labelEs: "Isquio Izquierdo",
    view: "back",
    x: 44,
    y: 62,
    surrounding: ["Left Glute", "Left Calf"],
    surroundingEs: ["Glúteo Izquierdo", "Gemelo Izquierdo"],
  },
  {
    id: "back-right-hamstring",
    label: "Right Hamstring",
    labelEs: "Isquio Derecho",
    view: "back",
    x: 56,
    y: 62,
    surrounding: ["Right Glute", "Right Calf"],
    surroundingEs: ["Glúteo Derecho", "Gemelo Derecho"],
  },
  {
    id: "back-left-calf",
    label: "Left Calf",
    labelEs: "Gemelo Izquierdo",
    view: "back",
    x: 44,
    y: 76,
    surrounding: ["Left Hamstring", "Left Achilles / Ankle"],
    surroundingEs: ["Isquio Izquierdo", "Aquiles / Tobillo Izquierdo"],
  },
  {
    id: "back-right-calf",
    label: "Right Calf",
    labelEs: "Gemelo Derecho",
    view: "back",
    x: 56,
    y: 76,
    surrounding: ["Right Hamstring", "Right Achilles / Ankle"],
    surroundingEs: ["Isquio Derecho", "Aquiles / Tobillo Derecho"],
  },
  {
    id: "back-left-achilles",
    label: "Left Achilles / Ankle",
    labelEs: "Aquiles / Tobillo Izquierdo",
    view: "back",
    x: 44,
    y: 89,
    surrounding: ["Left Calf"],
    surroundingEs: ["Gemelo Izquierdo"],
  },
  {
    id: "back-right-achilles",
    label: "Right Achilles / Ankle",
    labelEs: "Aquiles / Tobillo Derecho",
    view: "back",
    x: 56,
    y: 89,
    surrounding: ["Right Calf"],
    surroundingEs: ["Gemelo Derecho"],
  },

  // 3. Side View (12 spots - facing right)
  {
    id: "side-neck",
    label: "Neck",
    labelEs: "Cuello",
    view: "side",
    x: 51,
    y: 17,
    surrounding: ["Shoulder"],
    surroundingEs: ["Hombro"],
  },
  {
    id: "side-shoulder",
    label: "Shoulder",
    labelEs: "Hombro",
    view: "side",
    x: 47,
    y: 24,
    surrounding: ["Neck", "Tricep / Elbow", "Obliques / Ribs"],
    surroundingEs: ["Cuello", "Tríceps / Codo", "Oblicuos / Costillas"],
  },
  {
    id: "side-tricep-elbow",
    label: "Tricep / Elbow",
    labelEs: "Tríceps / Codo",
    view: "side",
    x: 45,
    y: 34,
    surrounding: ["Shoulder", "Forearm / Wrist"],
    surroundingEs: ["Hombro", "Antebrazo / Muñeca"],
  },
  {
    id: "side-forearm-wrist",
    label: "Forearm / Wrist",
    labelEs: "Antebrazo / Muñeca",
    view: "side",
    x: 48,
    y: 45,
    surrounding: ["Tricep / Elbow"],
    surroundingEs: ["Tríceps / Codo"],
  },
  {
    id: "side-obliques",
    label: "Obliques / Ribs",
    labelEs: "Oblicuos / Costillas",
    view: "side",
    x: 54,
    y: 36,
    surrounding: ["Shoulder", "Lower Back", "Hip / Glute"],
    surroundingEs: ["Hombro", "Zona Lumbar", "Cadera / Glúteo"],
  },
  {
    id: "side-lower-back",
    label: "Lower Back",
    labelEs: "Zona Lumbar",
    view: "side",
    x: 45,
    y: 42,
    surrounding: ["Obliques / Ribs", "Hip / Glute"],
    surroundingEs: ["Oblicuos / Costillas", "Cadera / Glúteo"],
  },
  {
    id: "side-hip-glute",
    label: "Hip / Glute",
    labelEs: "Cadera / Glúteo",
    view: "side",
    x: 44,
    y: 50,
    surrounding: ["Lower Back", "Obliques / Ribs", "Quad", "Hamstring"],
    surroundingEs: ["Zona Lumbar", "Oblicuos / Costillas", "Cuádriceps", "Isquiotibial"],
  },
  {
    id: "side-quad",
    label: "Quad",
    labelEs: "Cuádriceps",
    view: "side",
    x: 54,
    y: 59,
    surrounding: ["Hip / Glute", "Knee"],
    surroundingEs: ["Cadera / Glúteo", "Rodilla"],
  },
  {
    id: "side-hamstring",
    label: "Hamstring",
    labelEs: "Isquiotibial",
    view: "side",
    x: 46,
    y: 61,
    surrounding: ["Hip / Glute", "Knee", "Calf"],
    surroundingEs: ["Cadera / Glúteo", "Rodilla", "Gemelo"],
  },
  {
    id: "side-knee",
    label: "Knee",
    labelEs: "Rodilla",
    view: "side",
    x: 51,
    y: 70,
    surrounding: ["Quad", "Hamstring", "Calf"],
    surroundingEs: ["Cuádriceps", "Isquiotibial", "Gemelo"],
  },
  {
    id: "side-calf",
    label: "Calf",
    labelEs: "Gemelo",
    view: "side",
    x: 45,
    y: 79,
    surrounding: ["Knee", "Hamstring", "Ankle / Achilles"],
    surroundingEs: ["Rodilla", "Isquiotibial", "Tobillo / Aquiles"],
  },
  {
    id: "side-ankle",
    label: "Ankle / Achilles",
    labelEs: "Tobillo / Aquiles",
    view: "side",
    x: 46,
    y: 89,
    surrounding: ["Calf"],
    surroundingEs: ["Gemelo"],
  },
];

export function getAnatomyViewFromAngle(angle: number): AnatomyView {
  const clamped = Math.max(0, Math.min(180, angle));
  if (clamped < 45) return "front";
  if (clamped < 135) return "side";
  return "back";
}

export function getHotspotsByView(view: AnatomyView): AnatomyHotspot[] {
  return ANATOMY_HOTSPOTS.filter((spot) => spot.view === view);
}

export function findAnatomyHotspot(idOrLabel?: string): AnatomyHotspot {
  const defaultSpot = ANATOMY_HOTSPOTS.find((h) => h.id === "right-knee") || ANATOMY_HOTSPOTS[0];
  if (!idOrLabel) return defaultSpot;
  const query = idOrLabel.trim().toLowerCase();
  if (!query) return defaultSpot;

  const exact = ANATOMY_HOTSPOTS.find(
    (h) =>
      h.id.toLowerCase() === query ||
      h.label.toLowerCase() === query ||
      h.labelEs.toLowerCase() === query
  );
  if (exact) return exact;

  const partial = ANATOMY_HOTSPOTS.find(
    (h) =>
      query.includes(h.label.toLowerCase()) ||
      h.label.toLowerCase().includes(query) ||
      query.includes(h.labelEs.toLowerCase())
  );
  return partial || defaultSpot;
}

export function isSurroundingHotspot(
  candidate: AnatomyHotspot,
  activeSpot: AnatomyHotspot | undefined
): boolean {
  if (!activeSpot || candidate.id === activeSpot.id) return false;
  return activeSpot.surrounding.some(
    (s) => s.toLowerCase() === candidate.label.toLowerCase()
  );
}
