// ===================================================================
//  ws.ts  —  CLIENTE WEBSOCKET
//  Conecta al backend de la Pi. Reconecta solo si se cae.
//  Cada mensaje {temperature, humidity} pasa por applyReading().
// ===================================================================

import { applyReading, setMode } from "./state";

interface Reading {
  temperature: number;
  humidity: number;
}

type StatusListener = (connected: boolean) => void;

export class SensorSocket {
  private ws: WebSocket | null = null;
  private retry = 1000; // backoff inicial (ms)
  private readonly maxRetry = 15000;
  private listeners: StatusListener[] = [];

  constructor(private url: string) {}

  onStatus(fn: StatusListener): void {
    this.listeners.push(fn);
  }

  private emit(connected: boolean): void {
    this.listeners.forEach((fn) => fn(connected));
  }

  connect(): void {
    try {
      this.ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws.onopen = () => {
      this.retry = 1000;
      this.emit(true);
      setMode("manual"); // datos reales mandan, no el simulador
    };

    this.ws.onmessage = (ev) => {
      try {
        const d = JSON.parse(ev.data) as Reading;
        if (typeof d.temperature === "number" && typeof d.humidity === "number") {
          applyReading(d.temperature, d.humidity);
        }
      } catch {
        // mensaje malformado -> se ignora, no se cae
      }
    };

    this.ws.onclose = () => {
      this.emit(false);
      this.scheduleReconnect();
    };

    this.ws.onerror = () => {
      this.ws?.close();
    };
  }

  private scheduleReconnect(): void {
    setTimeout(() => this.connect(), this.retry);
    this.retry = Math.min(this.retry * 1.6, this.maxRetry);
  }
}
