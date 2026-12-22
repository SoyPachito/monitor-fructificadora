// ===================================================================
//  state.ts  —  CONTRATO DE DATOS
//  El modelo 3D entero reacciona SOLO a estos dos numeros.
//  Da igual si vienen del DHT real (WebSocket), del simulador o de
//  los sliders: todo pasa por applyReading().
// ===================================================================

export type Mode = "auto" | "manual";

export interface ChamberState {
  mode: Mode;
  humidity: number; // %RH  — lo que reportaria el DHT21
  temperature: number; // °C
  humidifierOn: boolean;
  fogIntensity: number; // 0..1, suavizado para la animacion
}

// Banda de histeresis tomada del diagrama del proyecto.
export const HUMIDITY_LOW = 85;
export const HUMIDITY_HIGH = 92;

export const state: ChamberState = {
  mode: "auto",
  humidity: 80,
  temperature: 18,
  humidifierOn: false,
  fogIntensity: 0,
};

/**
 * UNICO punto de entrada para una lectura del sensor.
 * La Pi llama a esto por WebSocket; los sliders llaman a esto;
 * el simulador llama a esto. Nada mas escribe humidity/temperature.
 */
export function applyReading(temperature: number, humidity: number): void {
  state.temperature = temperature;
  state.humidity = humidity;
}

export function setMode(mode: Mode): void {
  state.mode = mode;
}
