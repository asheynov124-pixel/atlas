import { useSyncExternalStore } from 'react';

const KEY = 'atlas-arcade-sound';
let on = true;
try {
  on = localStorage.getItem(KEY) !== 'off';
} catch {
  /* private mode */
}
const heard = new Set<() => void>();
let audio: AudioContext | null = null;

export function useSound(): [boolean, () => void] {
  const now = useSyncExternalStore((f) => (heard.add(f), () => heard.delete(f)), () => on);
  return [
    now,
    () => {
      on = !on;
      try {
        localStorage.setItem(KEY, on ? 'on' : 'off');
      } catch {
        /* private mode */
      }
      heard.forEach((f) => f());
      beep(600);
    },
  ];
}

/** Phones only allow sound after a tap, so this stays quiet until there has been one. */
export function beep(hz: number, seconds = 0.07, type: OscillatorType = 'square', loud = 0.04) {
  if (!on || !navigator.userActivation?.hasBeenActive) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type;
    o.frequency.value = hz;
    g.gain.setValueAtTime(loud, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + seconds);
    o.connect(g).connect(audio.destination);
    o.start();
    o.stop(audio.currentTime + seconds);
  } catch {
    /* no sound here */
  }
}
export const tune = (notes: number[]) => notes.forEach((hz, i) => window.setTimeout(() => beep(hz, 0.2, 'triangle', 0.1), i * 110));
export const WIN = [523, 659, 784, 1047];
export const JACKPOT = [523, 659, 784, 1047, 784, 1047, 1319];
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
