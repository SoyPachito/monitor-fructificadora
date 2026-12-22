// ===================================================================
//  control.ts  —  LOGICA DE CONTROL
//  Histeresis 85-92% del diagrama + fisica simplificada para el modo
//  simulacion. Deriva el estado del rele a partir de la humedad.
// ===================================================================

import { state, applyReading, HUMIDITY_LOW, HUMIDITY_HIGH } from "./state";

const AMBIENT_TEMP = 19; // °C aprox. del ambiente fuera de la camara

/** Aplica la histeresis: define si el humidificador debe estar prendido. */
function applyHysteresis(): void {
  if (state.humidity < HUMIDITY_LOW) {
    state.humidifierOn = true;
  } else if (state.humidity > HUMIDITY_HIGH) {
    state.humidifierOn = false;
  }
  // entremedio: mantiene el ultimo estado (eso es la histeresis)
}

/**
 * Fisica simplificada para el modo "auto" (sin sensor):
 *  - humidificador ON  -> sube HR y enfria un poco (niebla fria)
 *  - humidificador OFF -> la HR cae lento; la temp vuelve al ambiente
 */
function simulatePhysics(dt: number): void {
  if (state.humidifierOn) {
    const h = state.humidity + 4.2 * dt;
    const t = state.temperature + (AMBIENT_TEMP - 2.5 - state.temperature) * 0.4 * dt;
    applyReading(t, clamp(h, 55, 100));
  } else {
    const h = state.humidity - 1.6 * dt;
    const t = state.temperature + (AMBIENT_TEMP - state.temperature) * 0.25 * dt;
    applyReading(t, clamp(h, 55, 100));
  }
}

/** Paso de control por frame. dt en segundos. */
export function stepControl(dt: number): void {
  applyHysteresis();
  if (state.mode === "auto") {
    simulatePhysics(dt);
  }

  // intensidad de niebla suavizada: solo emite si el humidificador esta ON
  const target = state.humidifierOn ? 1 : 0;
  state.fogIntensity += (target - state.fogIntensity) * Math.min(1, dt * 3);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
