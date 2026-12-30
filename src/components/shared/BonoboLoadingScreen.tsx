"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { useLanguage } from "@/lib/i18n";

interface LoadingQuip {
  en: string;
  es: string;
}

export const BONOBO_LOADING_QUIPS: readonly LoadingQuip[] = [
  {
    en: "Hiding the 2.5 kg plates so nobody sees...",
    es: "Escondiendo los discos de 2,5 kg para que nadie los vea...",
  },
  {
    en: "Negotiating a peace treaty with your hamstrings...",
    es: "Negociando una tregua con tus isquios...",
  },
  {
    en: "Counting rest time (definitely not 5 minutes)...",
    es: "Contando el descanso (prometo que no son 5 minutos)...",
  },
  {
    en: "Convincing Coach that walking to the fridge is cardio...",
    es: "Convenciendo al coach de que ir a la nevera es cardio...",
  },
  {
    en: "Checking if your knees sound like popcorn today...",
    es: "Comprobando si tus rodillas suenan a palomitas hoy...",
  },
  {
    en: "Warming up the barbell with motivational quotes...",
    es: "Calentando la barra con frases motivacionales...",
  },
  {
    en: "Peeling bananas for emergency potassium...",
    es: "Pelando plátanos por emergencia de potasio...",
  },
  {
    en: "Pretending the warm-up weight was heavy...",
    es: "Fingiendo que la serie de calentamiento pesaba...",
  },
  {
    en: "Warning your quads about tomorrow's stairs...",
    es: "Avisando a tus cuádriceps de las escaleras de mañana...",
  },
  {
    en: "Hunting down whoever stole the good cable handle...",
    es: "Buscando quién se llevó el único agarre bueno...",
  },
  {
    en: "Verifying you didn't mysteriously skip leg day...",
    es: "Verificando que no te saltaste el día de pierna...",
  },
  {
    en: "Updating RPE from 'fine' to 'I saw the light'...",
    es: "Subiendo el RPE de 'bien' a 'vi la luz'...",
  },
  {
    en: "Adding +5 kg just to impress Barnaby...",
    es: "Metiendo +5 kg solo para impresionar a Barnaby...",
  },
  {
    en: "Stretching the Wi-Fi cables between sets...",
    es: "Estirando los cables del Wi-Fi entre series...",
  },
  {
    en: "Reracking imaginary dumbbells...",
    es: "Recogiendo mancuernas imaginarias...",
  },
  {
    en: "Drafting excuses for last night's sleep score...",
    es: "Preparando excusas para las horas de sueño...",
  },
];

const QUIP_INTERVAL_MS = 2200;

export function BonoboLoadingScreen() {
  const { isEs, tx } = useLanguage();
  // Deterministic index on initial render avoids SSR/client hydration mismatches
  const [quipIndex, setQuipIndex] = useState(0);

  useEffect(() => {
    const pickRandomOther = (current: number) => {
      if (BONOBO_LOADING_QUIPS.length <= 1) return 0;
      const offset = 1 + Math.floor(Math.random() * (BONOBO_LOADING_QUIPS.length - 1));
      return (current + offset) % BONOBO_LOADING_QUIPS.length;
    };

    const startTimer = window.setTimeout(() => {
      setQuipIndex((prev) => pickRandomOther(prev));
    }, 0);

    const interval = window.setInterval(() => {
      setQuipIndex((prev) => (prev + 1) % BONOBO_LOADING_QUIPS.length);
    }, QUIP_INTERVAL_MS);

    return () => {
      window.clearTimeout(startTimer);
      window.clearInterval(interval);
    };
  }, []);

  const handleShuffle = () => {
    setQuipIndex((prev) => (prev + 1) % BONOBO_LOADING_QUIPS.length);
  };

  const activeQuip = BONOBO_LOADING_QUIPS[quipIndex] || BONOBO_LOADING_QUIPS[0];

  return (
    <div
      className="min-h-dvh w-full bg-background text-foreground flex flex-col items-center justify-center p-6 safe-area-pt safe-area-pb select-none"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={tx("Loading BONOBO", "Cargando BONOBO")}
    >
      <div className="w-full max-w-xs flex flex-col items-center text-center gap-5">
        {/* Interactive Mascot */}
        <button
          type="button"
          onClick={handleShuffle}
          aria-label={tx("Tap Bonobo for another funny tip", "Toca a Bonobo para otra frase")}
          className="group relative flex flex-col items-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-3xl p-2 transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.95]"
        >
          <div className="relative bonobo-load-bob">
            <div className="w-28 h-28 rounded-3xl overflow-hidden bg-[#141414] border border-border shadow-md">
              <Image
                src="/companion/bonobo-pumped.png"
                alt="BONOBO Mascot"
                width={112}
                height={112}
                priority
                className="w-full h-full object-cover"
              />
            </div>
            <span
              aria-hidden="true"
              className="bonobo-load-badge absolute -bottom-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full bg-card border border-border shadow-sm text-lg"
            >
              🍌
            </span>
          </div>
          <div
            aria-hidden="true"
            className="bonobo-load-shadow mt-3.5 h-2 w-20 rounded-full bg-foreground/15"
          />
        </button>

        {/* Wordmark */}
        <div className="flex flex-col items-center gap-2.5 w-full">
          <span
            className="text-sm font-black font-mono uppercase tracking-[0.24em] text-foreground"
            translate="no"
          >
            BONOBO
          </span>

          {/* Indeterminate compositor-only progress bar */}
          <div
            className="relative h-1.5 w-44 rounded-full bg-secondary overflow-hidden"
            aria-hidden="true"
          >
            <div className="bonobo-load-bar absolute inset-y-0 left-0 w-2/5 rounded-full bg-foreground" />
          </div>
        </div>

        {/* Rotating funny gym status quip */}
        <div className="min-h-[2.75rem] flex items-center justify-center px-2">
          <p
            key={quipIndex}
            className="bonobo-quip-in text-sm font-medium text-muted-foreground leading-snug text-pretty"
          >
            {isEs ? activeQuip.es : activeQuip.en}
          </p>
        </div>

        <p className="text-[11px] text-muted-foreground/60">
          {tx("Tap Bonobo for another line", "Toca a Bonobo para otra frase")}
        </p>
      </div>
    </div>
  );
}
