/**
 * Bonobo AI Natural Language Processing & Safety Engine.
 * Parses athlete natural language voice/text into structured workout sets
 * or clinical recovery triage reports with MANDATORY athlete confirmation.
 */

import { getExerciseIndex } from "@/lib/exercises";

export type BonoboIntent = "workout_log" | "hypothetical" | "injury_report" | "profile_update" | "chat";

export interface ParsedProfileUpdate {
  name?: string;
  age?: number;
  weightKg?: number;
  heightCm?: number;
  trainingGoal?: string;
}

export interface ParsedWorkoutExercise {
  id: string;
  exerciseId: string;
  exerciseName: string;
  sets: number;
  reps: number | string;
  weightKg: number;
  matchedFrom: string;
}

export interface ParsedInjuryTriage {
  hasInjury: boolean;
  location: string;
  severity: "mild" | "moderate" | "severe";
  fatigueLevel: "low" | "moderate" | "high" | "severe";
  sleepHours?: number;
  sorenessScore: number; // 1-5
  readinessScore: number; // 1-10
  details: string;
  clinicalAlert: string;
}

export interface BonoboNlpResult {
  intent: BonoboIntent;
  summary: string;
  rawInput: string;
  workoutData?: {
    exercises: ParsedWorkoutExercise[];
    totalSets: number;
  };
  injuryData?: ParsedInjuryTriage;
  profileData?: ParsedProfileUpdate;
  chatResponse?: string;
  requiresConfirmation: boolean;
}

// Common aliases for fast RepDB exercise resolution
const EXERCISE_SYNONYMS: Record<string, string> = {
  squat: "Barbell Back Squat",
  squats: "Barbell Back Squat",
  sentadilla: "Barbell Back Squat",
  sentadillas: "Barbell Back Squat",
  "back squat": "Barbell Back Squat",
  "front squat": "Front Squat",
  bench: "Barbell Bench Press",
  banca: "Barbell Bench Press",
  "press banca": "Barbell Bench Press",
  "bench press": "Barbell Bench Press",
  "incline bench": "Incline Barbell Bench Press",
  "dumbbell bench": "Dumbbell Bench Press",
  deadlift: "Conventional Deadlift",
  deadlifts: "Conventional Deadlift",
  "peso muerto": "Conventional Deadlift",
  rdl: "Romanian Deadlift",
  "romanian deadlift": "Romanian Deadlift",
  overhead: "Barbell Overhead Press",
  ohp: "Barbell Overhead Press",
  "shoulder press": "Dumbbell Shoulder Press",
  pullup: "Pull-Up",
  pullups: "Pull-Up",
  "pull-ups": "Pull-Up",
  "weighted pullup": "Weighted Pull-Up",
  "lat pulldown": "Lat Pulldown",
  row: "Bent Over Barbell Row",
  "barbell row": "Bent Over Barbell Row",
  "dumbbell row": "One-Arm Dumbbell Row",
  dip: "Chest Dip",
  dips: "Chest Dip",
  curl: "Dumbbell Bicep Curl",
  curls: "Dumbbell Bicep Curl",
  "bicep curl": "Dumbbell Bicep Curl",
  "leg press": "Leg Press",
  "leg extension": "Leg Extension",
  "hamstring curl": "Lying Leg Curl",
  plank: "Plank",
  pushup: "Push-Up",
  pushups: "Push-Up",
  "push-ups": "Push-Up",
  treadmill: "Treadmill Running"
};

// Hypothetical and future-tense trigger words (MUST NOT auto-log)
const HYPOTHETICAL_TRIGGERS = [
  "thinking of",
  "thinking about",
  "might",
  "planning to",
  "plan to",
  "want to",
  "can i",
  "should i",
  "tomorrow",
  "next week",
  "what if",
  "could i",
  "hoping to",
  "aiming to"
];

// Injury, pain and fatigue symptom trigger words (strictly symptoms, NOT body parts)
const INJURY_TRIGGERS = [
  "pain",
  "hurt",
  "hurts",
  "sore",
  "soreness",
  "injured",
  "injury",
  "tweak",
  "strain",
  "sprain",
  "sharp",
  "discomfort",
  "ache",
  "aching",
  "stiff",
  "clicking",
  "throbbing",
  "exhausted",
  "destroyed",
  "dolor",
  "duele",
  "molestia",
  "agujetas",
  "cansado"
];

// Body parts mapping
const BODY_PARTS = [
  "right knee",
  "left knee",
  "knee",
  "rodilla",
  "patellar",
  "left shoulder",
  "right shoulder",
  "shoulder",
  "hombro",
  "lower back",
  "lumbar",
  "upper back",
  "back",
  "espalda",
  "hamstring",
  "glute",
  "quad",
  "elbow",
  "wrist",
  "ankle",
  "hip",
  "neck"
];

/**
 * Extract structured athlete profile & body measurement changes from natural language (EN/ES).
 * Returns null unless the message carries explicit profile intent and at least one valid field.
 */
function extractProfileUpdates(cleanInput: string, lower: string): ParsedProfileUpdate | null {
  const hasExplicitProfileSignal =
    /\b(years?\s*old|yrs?\s*old|y\.?o\.?|a[ñn]os|edad|height|altura|estatura|mido|my\s+weight|body\s*weight|peso\s*(?:corporal|actual)?|my\s+name\s+is|call\s+me|change\s+(?:my\s+)?name|me\s+llamo|mi\s+nombre|update\s+(?:my\s+)?profile|set\s+(?:my\s+)?profile|editar\s+perfil|cambia(?:r)?\s+(?:mi\s+)?perfil|training\s+goal|my\s+goal|mi\s+objetivo)\b/i.test(
      lower
    ) ||
    /^(?:i\s*am|i['’]?m|soy|tengo)\s+\d{2}\b/i.test(lower) ||
    (/\bname\s*[:=]?\s*[A-Za-zÀ-ÿ]/i.test(cleanInput) &&
      /\b(weight|height|age|peso|altura|edad|kg|cm|lbs)\b/i.test(lower));

  if (!hasExplicitProfileSignal) {
    return null;
  }

  const updates: ParsedProfileUpdate = {};

  // 1. Age (10..120)
  const agePatterns = [
    /\b(\d{2,3})\s*(?:years?\s*old|yrs?\s*old|y\.?o\.?|a[ñn]os)\b/i,
    /\b(?:age|edad|tengo)\s*(?:is|es|:|=)?\s*(\d{2,3})\b/i,
    /\b(?:i\s*am|i['’]?m)\s+(\d{2})(?=\s*(?:,|and|with|years?|yrs?|name|weight|height|kg|cm|$))/i,
  ];
  for (const pat of agePatterns) {
    const m = cleanInput.match(pat);
    if (m) {
      const parsedAge = parseInt(m[1], 10);
      if (parsedAge >= 10 && parsedAge <= 120) {
        updates.age = parsedAge;
        break;
      }
    }
  }

  // 2. Weight (20..300 kg) — avoid grabbing barbell/working set weights
  const isEquipmentWeight =
    /\b(?:barbell|dumbbell|kettlebell|working|lifting|warm[- ]?up|squat|bench|deadlift)\s+weight\b/i.test(
      lower
    );
  if (!isEquipmentWeight) {
    const wtMatch =
      cleanInput.match(
        /\b(?:my\s+)?(?:body\s*)?(?:weight|wt|weigh|peso)(?:\s*(?:is|es|of|de|at|to|:|=))?\s*(\d{2,3}(?:[.,]\d{1,2})?)\s*(kg|kgs|kilos|kilograms|kilogramos|lbs|lb|pounds|libras)?\b/i
      ) ||
      (updates.age !== undefined || /\b(?:height|altura|estatura|mido|name|llamo)\b/i.test(lower)
        ? cleanInput.match(/\b(\d{2,3}(?:[.,]\d{1,2})?)\s*(kg|kgs|kilos|lbs|lb|pounds)\b/i)
        : null);

    if (wtMatch) {
      const rawNum = parseFloat(wtMatch[1].replace(",", "."));
      const unit = (wtMatch[2] || "kg").toLowerCase();
      const weightKg =
        unit.startsWith("lb") || unit.startsWith("p") || unit.startsWith("lib")
          ? Math.round(rawNum * 0.453592 * 10) / 10
          : Math.round(rawNum * 10) / 10;
      if (Number.isFinite(weightKg) && weightKg >= 20 && weightKg <= 300) {
        updates.weightKg = weightKg;
      }
    }
  }

  // 3. Height (100..250 cm) — handles cm, meters ("1.80m"), and feet/inches ("5'11\"", "5ft 10in")
  const ftInMatch = cleanInput.match(
    /(?:height|tall|altura|estatura|mido)?(?:\s*(?:is|es|of|de|at|to|:|=))?\s*([4-7])\s*(?:ft|feet|foot|')\s*(\d{1,2})?\s*(?:in|inches|")?\b/i
  );
  if (ftInMatch && /\b(height|tall|altura|estatura|mido|ft|feet|foot|'|in|inches)\b/i.test(lower)) {
    const feet = parseInt(ftInMatch[1], 10);
    const inches = ftInMatch[2] ? parseInt(ftInMatch[2], 10) : 0;
    const cm = Math.round((feet * 12 + Math.min(inches, 11)) * 2.54);
    if (cm >= 100 && cm <= 250) {
      updates.heightCm = cm;
    }
  }

  if (updates.heightCm === undefined) {
    const metersMatch = cleanInput.match(
      /(?:height|tall|altura|estatura|mido)?(?:\s*(?:is|es|of|de|at|to|:|=))?\s*(1[.,]\d{1,2}|2[.,][0-4]\d?)\s*m(?:eters?|etros?)?\b/i
    );
    if (metersMatch) {
      const meters = parseFloat(metersMatch[1].replace(",", "."));
      const cm = Math.round(meters * 100);
      if (cm >= 100 && cm <= 250) {
        updates.heightCm = cm;
      }
    }
  }

  if (updates.heightCm === undefined) {
    const cmMatch =
      cleanInput.match(
        /(?:height|tall|altura|estatura|mido)(?:\s*(?:is|es|of|de|at|to|:|=))?\s*(\d{3}(?:[.,]\d+)?)\s*(?:cm|cms|centimeters|centímetros)?\b/i
      ) || cleanInput.match(/\b(1\d{2}|2[0-4]\d)\s*(?:cm|cms|centimeters|centímetros)\b/i);
    if (cmMatch) {
      const cm = Math.round(parseFloat(cmMatch[1].replace(",", ".")));
      if (cm >= 100 && cm <= 250) {
        updates.heightCm = cm;
      }
    }
  }

  // 4. Name
  const nameMatch = cleanInput.match(
    /(?:my\s+name\s+is|change\s+(?:my\s+)?name\s+to|set\s+(?:my\s+)?name\s+to|call\s+me|me\s+llamo|mi\s+nombre\s+es|nombre(?:\s+es|\s*[:=])?|\bname(?:\s+is|\s*[:=])?)\s+["']?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-\s]{0,60}?)["']?(?=\s+(?:weight|wt|weigh|peso|height|altura|estatura|mido|age|edad|years?|yrs?|tengo|goal|objetivo|i\s*am|i['’]?m|and\s+(?:my|i|weight|height|age|goal)|y\s+(?:peso|altura|estatura|edad|mido|tengo|objetivo)|\d)|[,.;!\n]|$)/i
  );
  if (nameMatch) {
    const candidateName = nameMatch[1].replace(/\s+/g, " ").trim();
    const isPlaceholder = /^(?:x|xx|xxx|na|n\/a|none|test|unknown)$/i.test(candidateName);
    if (!isPlaceholder && candidateName.length >= 2 && candidateName.length <= 120) {
      updates.name = candidateName;
    }
  }

  // 5. Training goal
  const goalMatch = cleanInput.match(
    /(?:my\s+)?(?:training\s+)?(?:goal|objetivo)(?:\s*(?:is|es|to|:|=))?\s+([^.;\n]+?)(?=\s*(?:,|weight|height|age|name|peso|altura|edad|mido|y\s+(?:peso|altura|edad)|$))/i
  );
  if (goalMatch) {
    const goalText = goalMatch[1].replace(/\s+/g, " ").trim();
    if (goalText.length >= 3 && !/^(?:x|na|n\/a|none)$/i.test(goalText)) {
      updates.trainingGoal = goalText.slice(0, 200);
    }
  }

  const hasAnyField =
    updates.name !== undefined ||
    updates.age !== undefined ||
    updates.weightKg !== undefined ||
    updates.heightCm !== undefined ||
    updates.trainingGoal !== undefined;

  return hasAnyField ? updates : null;
}

/**
 * Main NLP Parsing Function
 */
export function parseBonoboNaturalLanguage(
  input: string,
  catalog: Array<{ id: string; name: string; category?: string }> = getExerciseIndex(),
  locale: "en" | "es" = "en"
): BonoboNlpResult {
  const cleanInput = input.trim();
  const lower = cleanInput.toLowerCase();

  // 1. Check for Athlete Profile / Biometrics Update input FIRST (never treated as hypothetical)
  const parsedProfile = extractProfileUpdates(cleanInput, lower);
  if (parsedProfile) {
    const partsEn: string[] = [];
    const partsEs: string[] = [];
    if (parsedProfile.name) {
      partsEn.push(`Name: ${parsedProfile.name}`);
      partsEs.push(`Nombre: ${parsedProfile.name}`);
    }
    if (parsedProfile.age !== undefined) {
      partsEn.push(`Age: ${parsedProfile.age}`);
      partsEs.push(`Edad: ${parsedProfile.age} años`);
    }
    if (parsedProfile.weightKg !== undefined) {
      partsEn.push(`Weight: ${parsedProfile.weightKg} kg`);
      partsEs.push(`Peso: ${parsedProfile.weightKg} kg`);
    }
    if (parsedProfile.heightCm !== undefined) {
      partsEn.push(`Height: ${parsedProfile.heightCm} cm`);
      partsEs.push(`Altura: ${parsedProfile.heightCm} cm`);
    }
    if (parsedProfile.trainingGoal) {
      partsEn.push(`Goal: ${parsedProfile.trainingGoal}`);
      partsEs.push(`Objetivo: ${parsedProfile.trainingGoal}`);
    }

    const summaryText =
      locale === "es"
        ? `Datos listos para tu perfil: ${partsEs.join(" · ")}. Confirma abajo para guardarlos.`
        : `Ready to update your profile: ${partsEn.join(" · ")}. Tap Confirm below to save!`;

    return {
      intent: "profile_update",
      rawInput: cleanInput,
      summary: summaryText,
      chatResponse: summaryText,
      profileData: parsedProfile,
      requiresConfirmation: true,
    };
  }

  // 2. Check for Help / How-to questions before hypothetical triggers ("can i" / "how do i")
  const isHelpOrSetupQuery =
    /\b(i\s+need\s+help|need\s+help|help\s+me|necesito\s+ayuda|ayúdame|ayudame|what\s+can\s+you\s+do|qu[eé]\s+puedes\s+hacer|how\s+(?:do|does)\s+(?:this|bonobo|coachpro|it)\s+work|c[oó]mo\s+(?:se\s+usa|funciona))\b/i.test(
      lower
    ) || /^(help|ayuda|guide|gu[ií]a)[\s!?.]*$/i.test(lower);

  if (isHelpOrSetupQuery) {
    const helpReply = generateChatResponse(lower, locale);
    return {
      intent: "chat",
      rawInput: cleanInput,
      summary: locale === "es" ? "Guía rápida de Bonobo" : "Bonobo Quick Guide",
      requiresConfirmation: false,
      chatResponse: helpReply,
    };
  }

  // 2b. Check for PR / workout history questions (MUST NOT offer to log sets)
  const hasExplicitLogVerb =
    /\b(log|logged|did|done|completed|finished|hit|hice|registr[aeo]|complet[eé]|saqu[eé]|termin[eé])\b/i.test(
      lower
    );
  const isHistoryOrPrQuestion =
    /\b(what\s+(?:was|is|are|were)|what['’]s\s+my|how\s+much\s+did\s+i|how\s+many|my\s+best|personal\s+record|\bpr\b|\b1rm\b|last\s+time\s+i|when\s+did\s+i|cu[aá]l\s+(?:fue|es)|mi\s+mejor|cu[aá]nto\s+(?:levant[eé]|hice|tir[eé])|r[eé]cord\s+personal)\b/i.test(
      lower
    ) ||
    (cleanInput.trim().endsWith("?") && !hasExplicitLogVerb);

  if (isHistoryOrPrQuestion) {
    return {
      intent: "chat",
      rawInput: cleanInput,
      summary: locale === "es" ? "Consulta de récords y progreso" : "PR & Progress Question",
      requiresConfirmation: false,
      chatResponse:
        locale === "es"
          ? "Para consultar tu mejor marca exacta (PR / 1RM estimado) y todo tu historial por ejercicio, abre la pestaña Perfil y Récords. Cuando quieras registrar una serie nueva, escríbela con series y repeticiones (ej: '3 series sentadilla 100kg x 5 reps')."
          : "To check your exact best lift (PR / estimated 1RM) and full exercise history, open the Profile & PRs tab. When you want to log a new set, include sets and reps (e.g. '3 sets squat 100kg x 5 reps').",
    };
  }

  // 3. Check for Hypothetical / Planning input
  const isHypothetical = HYPOTHETICAL_TRIGGERS.some(trigger => lower.includes(trigger));
  if (isHypothetical) {
    return {
      intent: "hypothetical",
      rawInput: cleanInput,
      summary:
        locale === "es"
          ? "¡Entendido! Suena a un plan sólido."
          : "Understood! That sounds like a solid plan.",
      chatResponse:
        locale === "es"
          ? "¡Anotado! Es un gran objetivo. Cuando termines tus series reales, dímelo y las revisamos y registramos juntos. 🦍"
          : "Got it! That's a great target. When you finish your actual sets, just let me know and we'll review and log them together! 🦍",
      requiresConfirmation: false
    };
  }

  // 4. Check for Injury / Recovery / Sleep & Fatigue Triage input
  const hasInjuryKeywords = INJURY_TRIGGERS.some(trigger => lower.includes(trigger));
  const hasBodyPart = BODY_PARTS.some(part => lower.includes(part));
  const sleepMatchGeneral = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:hours|hour|hrs|hr|h|horas|hora)\b/);
  const hasSleepOrFatigueReport =
    /\b(slept|dorm[ií]|fatigued|fatiga|exhausted|agotado|tired|cansado|sore|soreness|agujetas)\b/i.test(
      lower
    ) && (Boolean(sleepMatchGeneral) || /\b(super|very|really|extremely|muy|mucha|bastante|feeling|siento)\b/i.test(lower));

  if ((hasInjuryKeywords && hasBodyPart) || hasSleepOrFatigueReport) {
    const matchedPart = BODY_PARTS.find(part => lower.includes(part));
    const hasSpecificInjury = Boolean(hasInjuryKeywords && matchedPart);
    const formattedLocation = matchedPart
      ? matchedPart
          .split(" ")
          .map(w => w.charAt(0).toUpperCase() + w.slice(1))
          .join(" ")
      : locale === "es"
        ? "Fatiga y Sueño General"
        : "General Fatigue & Sleep";

    const isSevere =
      lower.includes("severe") ||
      lower.includes("sharp") ||
      lower.includes("really bad") ||
      lower.includes("can't walk") ||
      lower.includes("cannot walk") ||
      lower.includes("acute") ||
      lower.includes("agudo");

    const isModerate =
      lower.includes("moderate") ||
      lower.includes("stiff") ||
      lower.includes("clicking") ||
      lower.includes("throbbing") ||
      lower.includes("fatigued") ||
      lower.includes("cansado");

    const severity: "mild" | "moderate" | "severe" = isSevere
      ? "severe"
      : isModerate
      ? "moderate"
      : "mild";

    const isExhausted =
      lower.includes("exhausted") ||
      lower.includes("destroyed") ||
      lower.includes("super tired") ||
      lower.includes("fatigued") ||
      lower.includes("drained") ||
      lower.includes("muy cansado") ||
      lower.includes("agotado");

    const fatigueLevel: "low" | "moderate" | "high" | "severe" = isExhausted
      ? "high"
      : severity === "severe"
      ? "high"
      : "moderate";

    // Extract sleep hours if mentioned (e.g., "5 hours", "7.5 hrs", "slept 6h")
    const sleepMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:hours|hour|hrs|hr|h|horas|hora)\b/);
    const sleepHours = sleepMatch ? parseFloat(sleepMatch[1].replace(",", ".")) : undefined;

    const sorenessScore = severity === "severe" ? 5 : severity === "moderate" ? 3 : 2;
    const readinessScore = severity === "severe" ? 3 : severity === "moderate" ? 5 : 7;

    return {
      intent: "injury_report",
      rawInput: cleanInput,
      summary: hasSpecificInjury
        ? locale === "es"
          ? `Se detectó dolor (${severity}) en ${formattedLocation}.`
          : `Flagged ${severity} pain in ${formattedLocation}.`
        : locale === "es"
          ? `Chequeo de recuperación detectado${sleepHours !== undefined ? ` (${sleepHours}h sueño)` : ""}.`
          : `Recovery check-in ready${sleepHours !== undefined ? ` (${sleepHours}h sleep)` : ""}.`,
      requiresConfirmation: true,
      injuryData: {
        hasInjury: hasSpecificInjury,
        location: formattedLocation,
        severity,
        fatigueLevel,
        sleepHours,
        sorenessScore,
        readinessScore,
        details: cleanInput,
        clinicalAlert: hasSpecificInjury
          ? locale === "es"
            ? severity === "severe"
              ? "⚠️ Dolor severo detectado. Al confirmar, se avisará de inmediato a tu entrenador Emilio Pazos."
              : "ℹ️ Molestia reportada. Al confirmar, se registrará en tu recuperación y se notificará a tu coach."
            : severity === "severe"
              ? "⚠️ Severe pain detected. Confirming will immediately flag your profile on Coach Emilio Pazos's Attention Queue."
              : "ℹ️ Pain reported. Confirming will log your recovery check-in and alert your coach."
          : locale === "es"
            ? "💤 Al confirmar, guardaremos tus horas de sueño y nivel de fatiga para ajustar la carga con Coach Emilio."
            : "💤 Confirming will save your sleep and fatigue status so Coach Emilio can adjust today's load."
      }
    };
  }

  // 3. Check for Workout Logging (e.g., "4 sets squats 140kg x 5 reps and 3 sets bench press 90kg")
  const parsedExercises = extractWorkoutExercises(lower, catalog);

  if (parsedExercises.length > 0) {
    const totalSets = parsedExercises.reduce((sum, ex) => sum + ex.sets, 0);
    return {
      intent: "workout_log",
      rawInput: cleanInput,
      summary:
        locale === "es"
          ? `¡Encontré ${parsedExercises.length} ${parsedExercises.length === 1 ? "ejercicio" : "ejercicios"} en tu registro!`
          : `Found ${parsedExercises.length} ${
              parsedExercises.length === 1 ? "exercise" : "exercises"
            } in your update!`,
      requiresConfirmation: true,
      workoutData: {
        exercises: parsedExercises,
        totalSets
      }
    };
  }

  // 4. Fallback: Friendly AI Coaching Chat
  return {
    intent: "chat",
    rawInput: cleanInput,
    summary: locale === "es" ? "Respuesta de chat" : "Chat response",
    requiresConfirmation: false,
    chatResponse: generateChatResponse(lower, locale)
  };
}

/**
 * Helper: Extract structured workout exercises, sets, reps, weight
 */
function extractWorkoutExercises(
  text: string,
  catalog: Array<{ id: string; name: string; category?: string }>
): ParsedWorkoutExercise[] {
  const results: ParsedWorkoutExercise[] = [];

  // Split by common separators ("and", "y", ",", ";", "\n", "then", "+")
  const segments = text.split(/(?:,|\band\b|\by\b|;|\n|\bthen\b|\+)/i);

  segments.forEach((seg, idx) => {
    const s = seg.trim();
    if (!s) return;

    // 1. Resolve exercise
    let matchedExName: string | null = null;
    let matchedFromKey = "";

    // Check synonym dictionary first
    for (const [key, fullName] of Object.entries(EXERCISE_SYNONYMS)) {
      const reg = new RegExp(`\\b${key}\\b`, "i");
      if (reg.test(s)) {
        matchedExName = fullName;
        matchedFromKey = key;
        break;
      }
    }

    // Fallback: check 708 RepDB catalog names
    if (!matchedExName) {
      for (const ex of catalog) {
        if (s.includes(ex.name.toLowerCase())) {
          matchedExName = ex.name;
          matchedFromKey = ex.name;
          break;
        }
      }
    }

    if (!matchedExName) return;

    // Find actual ID from catalog
    const resolvedEx = catalog.find(
      e => e.name.toLowerCase() === matchedExName!.toLowerCase()
    ) || catalog.find(
      e => e.name.toLowerCase().includes(matchedFromKey.toLowerCase())
    ) || { id: `ex-${matchedFromKey || "custom"}`, name: matchedExName };

    // 2. Extract Sets (e.g. "4 sets", "4 series", "4x", "4 sets of")
    let sets = 3;
    const setsMatch = s.match(/(\d+)\s*(?:series|serie|sets|set|x\s*\d)/i);
    if (setsMatch) {
      sets = parseInt(setsMatch[1]);
    } else {
      const standaloneX = s.match(/(\d+)\s*x/i);
      if (standaloneX) sets = parseInt(standaloneX[1]);
    }

    // 3. Extract Weight in kg or lbs (e.g. "140kg", "140 kg", "225lbs", "@ 140")
    let weightKg = 0;
    const weightMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:kg|kilos|kgs|@|\bload\b)/i);
    if (weightMatch) {
      weightKg = parseFloat(weightMatch[1]);
    } else {
      const lbsMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:lbs|lb|pounds)/i);
      if (lbsMatch) {
        weightKg = Math.round(parseFloat(lbsMatch[1]) * 0.453592 * 2) / 2;
      }
    }

    // 4. Extract Reps (e.g. "5 reps", "for 5 reps", "5r", "8-10 reps") — never guess 8 when omitted
    let reps: number | string = "";
    const repsMatch = s.match(/(\d+(?:-\d+)?)\s*(?:reps|rep|r\b)/i);
    if (repsMatch) {
      reps = repsMatch[1];
    } else {
      // Check pattern like "140kg for 5" or "4x5"
      const forRepsMatch = s.match(/(?:for|x)\s*(\d+)\b/i);
      if (forRepsMatch) {
        reps = parseInt(forRepsMatch[1], 10);
      }
    }

    results.push({
      id: `parsed-ex-${Date.now()}-${idx}`,
      exerciseId: resolvedEx.id,
      exerciseName: matchedExName || resolvedEx.name,
      sets: Math.min(sets, 12),
      reps: String(reps),
      weightKg,
      matchedFrom: matchedFromKey
    });
  });

  return results;
}

/**
 * Helper: Contextual funny & simple chat replies (EN / ES)
 */
function generateChatResponse(lower: string, locale: "en" | "es" = "en"): string {
  const isEs = locale === "es" || /\b(hola|buenas|ayuda|agua|cansado|plátano|entreno|sentadilla|perfil)\b/i.test(lower);
  if (
    lower.includes("help") ||
    lower.includes("ayuda") ||
    lower.includes("how does this") ||
    lower.includes("what can you") ||
    lower.includes("cómo funciona") ||
    lower.includes("qué puedes hacer")
  ) {
    return isEs
      ? "Aquí estoy para ayudarte! Puedes decirme: 1) Series terminadas ('4 series sentadillas 100kg x 5 reps'), 2) Tu perfil ('Tengo 28 años, me llamo Carlos, peso 78kg, mido 180cm'), o 3) Cómo te sientes ('Dormí 6 horas y me duele la rodilla'). ¿Qué quieres hacer primero?"
      : "I've got you! You can tell me: 1) Finished sets ('4 sets squats 100kg x 5 reps'), 2) Your profile details ('I am 28 years old, name Carlos, weight 78kg, height 180cm'), or 3) Soreness & sleep ('Slept 5 hours and my knee hurts'). What would you like to do first?";
  }
  if (lower.includes("profile") || lower.includes("perfil") || lower.includes("age") || lower.includes("height") || lower.includes("edad") || lower.includes("altura")) {
    return isEs
      ? "Puedo actualizar tu perfil al instante. Escríbeme por ejemplo: 'Me llamo Carlos, tengo 30 años, peso 78kg, mido 180cm' y te mostraré una tarjeta para confirmarlo."
      : "I can update your profile right here! Send something like: 'I am 30 years old, name Carlos, weight 78kg, height 180cm' and I'll build a confirmation card for you to save.";
  }
  if (/^(hello|hi|hey|hola|buenas|yo)[\s!?.]*$/i.test(lower) || lower.includes("hello") || lower.includes("hola") || lower.includes("buenas")) {
    return isEs
      ? "¡Buenas! 👋 Soy Bonobo. Puedo registrar tus series, actualizar tu peso/edad/altura o guardar tu chequeo de recuperación. ¿Qué hacemos hoy? 🦍"
      : "Hey! 👋 I'm Bonobo. I can log your workout sets, update your profile (age, weight, height, name), or check your recovery & soreness. What are we tackling today? 🦍";
  }
  if (lower.includes("how are you") || lower.includes("cómo estás")) {
    return isEs
      ? "¡Al 100% de potasio y motivación de gimnasio! Dime tus series o si necesitas ayuda con tu perfil."
      : "Operating on 100% potassium and pure gym hype! Tell me what you trained or ask if you need help updating your profile.";
  }
  if (lower.includes("water") || lower.includes("hydrate") || lower.includes("agua") || lower.includes("hidrata")) {
    return isEs
      ? "¡Tómate un buen vaso de agua! Un músculo deshidratado es invitación directa a los calambres."
      : "Go chug a glass of water! If your muscles are dehydrated, cramps get invited to the party.";
  }
  if (lower.includes("eat") || lower.includes("food") || lower.includes("protein") || lower.includes("banana") || lower.includes("comer") || lower.includes("plátano")) {
    return isEs
      ? "Proteína y carbohidratos tras entrenar para los atletas; ¡Bonobo acepta plátanos por XP de Evolución! 🍌"
      : "Real athletes eat protein + carbs after training. Bonobos accept earned bananas for Evolution XP 🍌";
  }
  if (lower.includes("evolve") || lower.includes("evolution") || lower.includes("evoluc") || lower.includes("saiyan") || lower.includes("level") || lower.includes("nivel")) {
    return isEs
      ? "¡Registra entrenos y chequeos para subir de XP! Espera a ver mi forma Súper Bonobo al Nivel 5 ⚡"
      : "Log workouts and daily check-ins to stack XP! Wait till you see my Super Bonobo form at Level 5 ⚡";
  }
  if (lower.includes("motivation") || lower.includes("motivate") || lower.includes("tired") || lower.includes("cansado") || lower.includes("motivac")) {
    return isEs
      ? "Presentarte medio dormido ya le gana al sofá por goleada. ¡Dos buenas series hoy y a presumir!"
      : "Even showing up half-awake beats the couch by 100%. Two honest sets and you can brag about it all day!";
  }
  return isEs
    ? "Puedes pedirme ayuda ('ayuda'), actualizar tu perfil ('tengo 30 años, peso 78kg, mido 180cm'), registrar series ('4 series sentadillas 100kg x 5 reps') o reportar fatiga/dolor."
    : "Try asking for help ('I need help'), updating your profile ('I am 30 years old, weight 78kg, height 180cm'), logging sets ('4 sets squats 100kg x 5 reps'), or sharing soreness/sleep!";
}
