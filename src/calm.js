// Photosensitivity. Two layers:
//  - always on: at most two full-screen flashes a second, light patterns step
//    once a beat (about 2 a second), and high-contrast detail rushing past
//    right next to the camera is softened (uSoft, used in tubes.js).
//  - "Reduce flashing": no screen flashes, faint beat pulses, dimmer bloom,
//    fewer fireworks, very little shake.
// localStorage "ss-calm" = "1" lets the intro (boot.html) know before we load.
export const CALM = { on: false };
export const SOFT = { uSoft: { value: 0.94 } };
const GAP = 0.55;                       // seconds between flashes
let last = -9, shown = 0;

export function setCalm(on) {
  CALM.on = !!on; SOFT.uSoft.value = on ? 1 : 0.94;
  try { if (on) localStorage.setItem('ss-calm', '1'); else localStorage.removeItem('ss-calm'); } catch {}
}
// What the player set, or their system's reduced-motion wish until they choose.
export const wantsCalm = (settings) => settings.calm ?? matchMedia('(prefers-reduced-motion:reduce)').matches;

// Screen flash (post pass): v is asked for, the answer is what may be shown.
export function safeFlash(v, t) {
  if (CALM.on) return (shown = 0);
  if (t < last) last = -9;
  if (v > shown + 0.01) { if (t - last < GAP) return (shown = Math.max(0, shown - 0.02)); last = t; }
  return (shown = Math.min(v, 0.3));
}
// Coloured edge flash (HUD). One gate per screen.
export function flashGate() {
  let at = -1e9;
  return () => { const n = performance.now(); if (CALM.on || n - at < GAP * 1000) return false; at = n; return true; };
}
