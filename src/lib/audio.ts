/**
 * Lightweight audio feedback controller combining Web Audio API micro-sounds with
 * an <audio> WAV fallback and `navigator.audioSession` so active workout chimes
 * and rest-timer alerts remain audible cleanly on iOS/Android.
 */

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: {
    type?: "auto" | "playback" | "transient" | "transient-solo" | "ambient" | "play-and-record";
  };
}

function buildChimeWavDataUrl(notesHz: number[], noteDurationSec = 0.14): string {
  const sampleRate = 22050;
  const samplesPerNote = Math.floor(sampleRate * noteDurationSec);
  const totalSamples = samplesPerNote * notesHz.length;
  const dataSize = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM header size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  let sampleIndex = 0;
  for (const freq of notesHz) {
    for (let i = 0; i < samplesPerNote; i += 1) {
      const t = i / sampleRate;
      const env = Math.min(1, i / (sampleRate * 0.015)) * Math.exp((-3.5 * i) / samplesPerNote);
      const val = Math.sin(2 * Math.PI * freq * t) * 0.25 * env;
      view.setInt16(44 + sampleIndex * 2, Math.max(-32767, Math.min(32767, Math.round(val * 32767))), true);
      sampleIndex += 1;
    }
  }

  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

class SoundController {
  private ctx: AudioContext | null = null;
  private htmlAudio: HTMLAudioElement | null = null;
  private isMuted: boolean = false;
  private cachedWavUrls: Record<string, string> = {};

  constructor() {
    if (typeof window !== "undefined") {
      try {
        const savedMute = localStorage.getItem("coachpro_audio_muted");
        this.isMuted = savedMute === "true";
      } catch {
        this.isMuted = false;
      }
      this.setAudioSessionType("ambient");
    }
  }

  private setAudioSessionType(type: "ambient" | "playback" | "transient"): void {
    if (typeof navigator === "undefined") return;
    const nav = navigator as NavigatorWithAudioSession;
    try {
      if (nav.audioSession) {
        nav.audioSession.type = type;
      }
    } catch {
      // AudioSession API unavailable on this browser
    }
  }

  private getWavUrl(key: string, notesHz: number[], noteDurationSec = 0.14): string {
    if (!this.cachedWavUrls[key]) {
      this.cachedWavUrls[key] = buildChimeWavDataUrl(notesHz, noteDurationSec);
    }
    return this.cachedWavUrls[key];
  }

  private playHtmlAudioFallback(key: string, notesHz: number[], noteDurationSec = 0.14, forcePlaybackSession = false): boolean {
    if (typeof window === "undefined") return false;
    try {
      if (forcePlaybackSession) {
        this.setAudioSessionType("playback");
      }
      if (!this.htmlAudio) {
        this.htmlAudio = new Audio();
        this.htmlAudio.preload = "auto";
      }
      this.htmlAudio.src = this.getWavUrl(key, notesHz, noteDurationSec);
      this.htmlAudio.currentTime = 0;
      const playPromise = this.htmlAudio.play();
      if (playPromise) {
        playPromise.catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  private initCtx(): AudioContext | null {
    if (!this.ctx && typeof window !== "undefined") {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("coachpro_audio_muted", String(muted));
      } catch {
        // Ignore storage write restriction
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  /**
   * Gentle, cheerful chime when Bonobo eats or completes a micro-win.
   */
  public playChime() {
    if (this.isMuted) return;
    this.setAudioSessionType("ambient");
    try {
      const ctx = this.initCtx();
      if (!ctx || ctx.state !== "running" || document.hidden) {
        this.playHtmlAudioFallback("chime", [523.25, 659.25, 783.99], 0.11);
        return;
      }

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.08);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.16);

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.4);
    } catch {
      this.playHtmlAudioFallback("chime", [523.25, 659.25, 783.99], 0.11);
    }
  }

  /**
   * Soft pop / bubble sound when tapping a button or item.
   */
  public playPop() {
    if (this.isMuted) return;
    this.setAudioSessionType("ambient");
    try {
      const ctx = this.initCtx();
      if (!ctx || ctx.state !== "running" || document.hidden) {
        this.playHtmlAudioFallback("pop", [480, 760], 0.05);
        return;
      }

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(400, now);
      osc.frequency.exponentialRampToValueAtTime(800, now + 0.06);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.1);
    } catch {
      this.playHtmlAudioFallback("pop", [480, 760], 0.05);
    }
  }

  /**
   * Rest-timer completion cue using `<audio>` + playback audioSession so locked screens
   * or backgrounded tabs still receive an audible cue when possible.
   */
  public playRestComplete() {
    if (this.isMuted) return;
    this.playHtmlAudioFallback("rest-complete", [659.25, 880, 1046.5], 0.13, true);
  }

  /**
   * Fanfare melody when leveling up or hitting a PR.
   */
  public playLevelUp() {
    if (this.isMuted) return;
    this.setAudioSessionType("ambient");
    try {
      const ctx = this.initCtx();
      if (!ctx || ctx.state !== "running" || document.hidden) {
        this.playHtmlAudioFallback("level-up", [440, 554.37, 659.25, 880], 0.11);
        return;
      }

      const now = ctx.currentTime;
      const notes = [440, 554.37, 659.25, 880]; // A4, C#5, E5, A5

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        const startTime = now + idx * 0.1;
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, startTime);

        gain.gain.setValueAtTime(0.15, startTime);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.25);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(startTime);
        osc.stop(startTime + 0.25);
      });
    } catch {
      this.playHtmlAudioFallback("level-up", [440, 554.37, 659.25, 880], 0.11);
    }
  }
}

export const soundController = new SoundController();
