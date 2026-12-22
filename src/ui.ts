// ===================================================================
//  ui.ts  —  PANEL DE CONTROL
//  Conecta los controles del HTML al estado y refresca los readouts.
// ===================================================================

import { state, setMode, applyReading, type Mode } from "./state";

const $ = (id: string) => document.getElementById(id) as HTMLElement;

export function initUI(): void {
  const mAuto = $("mAuto");
  const mMan = $("mMan");
  const manualCtl = $("manualCtl");
  const hRange = $("hRange") as HTMLInputElement;
  const tRange = $("tRange") as HTMLInputElement;

  function refreshMode(m: Mode): void {
    setMode(m);
    mAuto.classList.toggle("on", m === "auto");
    mMan.classList.toggle("on", m === "manual");
    manualCtl.classList.toggle("hidden", m !== "manual");
    if (m === "manual") {
      hRange.value = state.humidity.toFixed(1);
      tRange.value = state.temperature.toFixed(1);
      $("hSet").textContent = Math.round(state.humidity).toString();
      $("tSet").textContent = state.temperature.toFixed(1);
    }
  }

  mAuto.onclick = () => refreshMode("auto");
  mMan.onclick = () => refreshMode("manual");

  // minimizar / expandir el panel: colapsa todo menos el encabezado
  const panel = $("panel");
  const panelToggle = $("panelToggle");
  panelToggle.onclick = () => {
    const collapsed = panel.classList.toggle("collapsed");
    panelToggle.textContent = collapsed ? "+" : "−";
    panelToggle.title = collapsed ? "Expandir" : "Minimizar";
    panelToggle.setAttribute("aria-label", collapsed ? "Expandir panel" : "Minimizar panel");
  };

  hRange.oninput = () => {
    applyReading(state.temperature, parseFloat(hRange.value));
    $("hSet").textContent = Math.round(state.humidity).toString();
  };
  tRange.oninput = () => {
    applyReading(parseFloat(tRange.value), state.humidity);
    $("tSet").textContent = state.temperature.toFixed(1);
  };
}

// --- historial para el sparkline -------------------------------------------
const SPARK_N = 160; // muestras visibles
const histH: number[] = []; // humedad
const histT: number[] = []; // temperatura
let lastSample = 0;
const SAMPLE_MS = 400; // una muestra cada 0.4 s

function pushSample(): void {
  const now = performance.now();
  if (now - lastSample < SAMPLE_MS) return;
  lastSample = now;
  histH.push(state.humidity);
  histT.push(state.temperature);
  if (histH.length > SPARK_N) histH.shift();
  if (histT.length > SPARK_N) histT.shift();
}

function drawSpark(): void {
  const cv = document.getElementById("spark") as HTMLCanvasElement | null;
  if (!cv) return;
  const g = cv.getContext("2d");
  if (!g) return;
  const W = cv.width;
  const H = cv.height;
  g.clearRect(0, 0, W, H);

  // banda objetivo de humedad 85-92% (mapeada a la escala de HR 60-100)
  const hY = (v: number) => H - ((v - 60) / 40) * H;
  g.fillStyle = "rgba(94,224,138,0.10)";
  g.fillRect(0, hY(92), W, hY(85) - hY(92));

  const n = histH.length;
  if (n < 2) return;
  const x = (i: number) => (i / (SPARK_N - 1)) * W;

  // serie de temperatura (escala 8-30 °C)
  const tY = (v: number) => H - ((v - 8) / 22) * H;
  g.strokeStyle = "rgba(255,159,67,0.9)";
  g.lineWidth = 1.5;
  g.beginPath();
  histT.forEach((v, i) => (i ? g.lineTo(x(i), tY(v)) : g.moveTo(x(i), tY(v))));
  g.stroke();

  // serie de humedad (escala 60-100 %), por encima
  g.strokeStyle = "rgba(79,214,205,0.95)";
  g.lineWidth = 1.6;
  g.beginPath();
  histH.forEach((v, i) => (i ? g.lineTo(x(i), hY(v)) : g.moveTo(x(i), hY(v))));
  g.stroke();
}

/** Refresca los numeros y LEDs cada frame. */
export function updatePanel(): void {
  $("hVal").innerHTML = `${Math.round(state.humidity)}<span>%RH</span>`;
  $("tVal").innerHTML = `${state.temperature.toFixed(1)}<span>°C</span>`;

  const pct = Math.max(0, Math.min(1, (state.humidity - 60) / 40));
  $("needle").style.left = `${pct * 100}%`;

  $("relayLed").classList.toggle("on", state.humidifierOn);
  $("humLed").classList.toggle("on", state.humidifierOn);
  $("relayTxt").textContent = state.humidifierOn ? "Encendido" : "Apagado";
  $("humTxt").textContent = state.humidifierOn ? "On" : "Off";

  pushSample();
  drawSpark();
}

export function setSource(live: boolean): void {
  const tag = $("srcTag");
  tag.textContent = live ? "LIVE" : "SIM";
  tag.style.color = live ? "var(--on)" : "var(--cold)";
  $("connHint").textContent = live
    ? "Conectado a la Pi. Mostrando lecturas reales del DHT21."
    : "Datos simulados. Conecta la Pi por WebSocket para datos reales.";
}
