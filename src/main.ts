// ===================================================================
//  main.ts  —  PUNTO DE ENTRADA
//  Arma la escena, los flujos, el loop y conecta todo.
// ===================================================================

import * as THREE from "three";
import "./style.css";
import { buildScene, CH, LIFT } from "./scene";
import { Flows } from "./particles";
import { CamposOverlay, rampaTemperatura, rampaHumedad } from "./campos/overlay";
import { CamposOverlay3D } from "./campos/overlay3D";
import { ModeloAjustado, ModeloHumedadAjustado } from "./campos/campoEscalar";
import { FlujoRotacional } from "./campos/campoVectorial";
import { ModeloTemperatura3D, FlujoHelicoidal } from "./campos/campo3D";
import { CamposVolumen } from "./campos/volumen";
import { CamposVectores3D } from "./campos/vectores3D";
import { SENSORES_TEMP, SENSORES_HUMEDAD, UMBRAL_CRITICO_TEMP } from "./campos/sensores";
import { verificar } from "./campos/verificacion";
import {
  initWolfram,
  medirPuntoWolfram,
  notaWolfram,
  mostrarPanelWolfram,
  mostrarCampoWolfram,
} from "./campos/wolfram";
import { OrbitCamera } from "./controls";
import { stepControl } from "./control";
import { state } from "./state";
import { initUI, updatePanel, setSource } from "./ui";
import { SensorSocket } from "./ws";
import { initReles } from "./reles";
import { PostFX } from "./post";
import { createLabelRenderer, openPopover } from "./labels";

const host = document.getElementById("scene")!;
const refs = buildScene(host);
const labels = createLabelRenderer(host);
const flows = new Flows(refs.scene, refs.inlet);
const orbit = new OrbitCamera(refs.camera, refs.target, refs.renderer.domElement);
const fx = new PostFX(refs.renderer, refs.scene, refs.camera);

initUI();

// ---- Hito 2: campos matematicos (mapa de calor, gradiente, flujo) ----------
// La grilla matematica [0,2]x[0,2] se mapea a un plano VERTICAL dentro de la
// maqueta: x -> ancho, y -> altura. Asi el calor sube de abajo hacia arriba.
// El campo arranca en la cama calefactora (~0.22) y sube hasta el techo,
// de modo que el calor "atraviesa" la cama hacia arriba.
const CAMA_TOP = 0.22;
const regionCampos = {
  cx: CH.cx,
  z: CH.cz,
  sizeX: CH.w * 0.72,
  sizeY: LIFT + CH.h - CAMA_TOP,
  baseY: CAMA_TOP,
};

const camposTemp = new CamposOverlay({
  region: regionCampos,
  campo: new ModeloAjustado(),
  sensores: SENSORES_TEMP,
  esCritico: (v) => v >= UMBRAL_CRITICO_TEMP, // T >= 30 °C -> ventilar
  rampa: rampaTemperatura,
  flujo: new FlujoRotacional(),
  colorGradiente: 0xff7a3c,
  colorFlujo: 0x4fd6cd,
  sufijo: "°C",
  etiqueta: "temp",
});
const camposHum = new CamposOverlay({
  region: regionCampos,
  campo: new ModeloHumedadAjustado(),
  sensores: SENSORES_HUMEDAD,
  esCritico: (v) => v <= 85, // HR <= 85% -> demasiado seco, humidificar
  rampa: rampaHumedad,
  flujo: new FlujoRotacional(),
  colorGradiente: 0x4fd6cd,
  colorFlujo: 0x9ad1ff,
  sufijo: "%",
  etiqueta: "humedad",
});
// Region volumetrica compartida (campos 3D + ray marching).
// Cubre casi TODO el interior de la caja fructificadora (antes solo el 66%).
const region3D = {
  cx: CH.cx,
  cz: CH.cz,
  baseY: LIFT + 0.05, // piso interior de la caja
  sizeX: CH.w - 0.5, // casi todo el ancho interior
  sizeY: CH.h - 0.15, // alto interior, justo bajo la tapa
  sizeZ: CH.d - 0.5, // casi toda la profundidad interior
};

// Campos vectoriales en 3D: grilla volumetrica de flujo + gradiente.
const campos3D = new CamposOverlay3D({
  region: region3D,
  campo: new ModeloTemperatura3D(),
  flujo: new FlujoHelicoidal(),
  umbralCritico: UMBRAL_CRITICO_TEMP,
  n: 3,
});

// Volumen por ray marching: campo continuo de gas (flujo / temp / HR).
// Es la visualizacion PRINCIPAL de los campos; reemplaza las flechas y
// esferas abstractas por gas volumetrico coloreado por velocidad/escalar.
const volumen = new CamposVolumen(region3D);

// Capa de vectores sobre el volumen: flechas con fisica por modo
// (calor sube, aire entra por la compuerta, humedad nace en el inlet).
// El inlet y la X de la compuerta vienen de la escena (CH.cx + 1.4 = vent).
const vectores = new CamposVectores3D(region3D, refs.inlet, CH.cx + 1.4);

refs.scene.add(
  camposTemp.group,
  camposHum.group,
  campos3D.group,
  volumen.group,
  vectores.group,
);

// Botones: cada campo se muestra solo (mutuamente excluyentes).
const btnTemp = document.getElementById("toggleCampos") as HTMLButtonElement;
const btnHum = document.getElementById("toggleCamposHum") as HTMLButtonElement;
const btn3D = document.getElementById("toggleCampos3D") as HTMLButtonElement;
const btnResult = document.getElementById("toggleCamposResult") as HTMLButtonElement;
const infoCard = document.getElementById("camposInfo") as HTMLElement;
const INFO: Record<string, string> = {
  temp:
    "<b>Temperatura · cama central</b>" +
    "<div>T = 24 + 11·e^−(Δx²/0.49+Δz²/1.32)·e^−y/1.4 + 1.25y</div>" +
    "<div>Δx,Δz: distancia al centro de la mat (42×28)</div>" +
    "<div>centro-base ≈ 35 °C · bordes ≈ 25 °C</div>" +
    "<div class='crit'>Críticos T≥30: núcleo central sobre la mat</div>",
  hum:
    "<b>Humedad · HR(x,y)</b>" +
    "<div>HR = 90 − 1.5x − 2y + 0.5x·y</div>" +
    "<div>La humedad es más alta cerca del piso y baja hacia la zona caliente " +
    "de arriba-derecha; el humidificador la sube mientras está por debajo de " +
    "85% y la deja caer por evaporación cuando pasa de 92%.</div>" +
    "<div class='crit'>Secos HR≤85: F,H,I</div>",
  "3d":
    "<b>Flujo aire · ventilación</b>" +
    "<div>El aire gira en torno al eje central de la cámara y sube (flotación).</div>" +
    "<div>Al abrir la compuerta con el ventilador entra un chorro de aire frío que baja.</div>" +
    "<div class='crit'>Reacciona a la compuerta y al relé en vivo</div>",
  result:
    "<b>Flujo resultante</b>" +
    "<div>Suma de los tres: calor que sube + niebla que cae + aire del ventilador.</div>" +
    "<div>v = v_calor + v_humedad + v_aire — el movimiento total del aire húmedo.</div>" +
    "<div class='crit'>Combinación en vivo de los tres campos</div>",
};
// Cada campo de la escena -> el id de su campo asociado en el catálogo Wolfram.
const WOLFRAM_ID: Record<string, string> = {
  temp: "flujo-temp",
  hum: "flujo-hum",
  "3d": "flujo-aire",
  result: "flujo-result",
};
let campoActivo: "none" | "temp" | "hum" | "3d" | "result" = "none";
function aplicarCampos(): void {
  // El volumen por ray marching es la viz principal de los campos.
  // Las flechas/esferas/heatmap abstractos quedan ocultos (reemplazados).
  camposTemp.setVisible(false);
  camposHum.setVisible(false);
  campos3D.setVisible(false);
  volumen.setMode(
    campoActivo === "temp"
      ? "temp"
      : campoActivo === "hum"
        ? "hr"
        : campoActivo === "3d"
          ? "flujo"
          : "none",
  );
  // Vectores fisicos sobre el gas: calor / aire / humedad segun el modo.
  vectores.setMode(
    campoActivo === "temp"
      ? "calor"
      : campoActivo === "hum"
        ? "humedad"
        : campoActivo === "3d"
          ? "aire"
          : campoActivo === "result"
            ? "resultante"
            : "none",
  );
  btnTemp.classList.toggle("on", campoActivo === "temp");
  btnHum.classList.toggle("on", campoActivo === "hum");
  btn3D.classList.toggle("on", campoActivo === "3d");
  btnResult.classList.toggle("on", campoActivo === "result");
  if (campoActivo === "none") {
    infoCard.classList.add("hidden");
    mostrarPanelWolfram(false);
  } else {
    infoCard.innerHTML = INFO[campoActivo];
    infoCard.classList.remove("hidden");
    // El panel ∂ Wolfram aparece mostrando SOLO el campo asociado.
    void mostrarCampoWolfram(WOLFRAM_ID[campoActivo]);
  }
}
btnTemp.onclick = () => {
  campoActivo = campoActivo === "temp" ? "none" : "temp";
  aplicarCampos();
};
btnHum.onclick = () => {
  campoActivo = campoActivo === "hum" ? "none" : "hum";
  aplicarCampos();
};
btn3D.onclick = () => {
  campoActivo = campoActivo === "3d" ? "none" : "3d";
  aplicarCampos();
};
btnResult.onclick = () => {
  campoActivo = campoActivo === "result" ? "none" : "result";
  aplicarCampos();
};

// Panel de Wolfram Alpha: valida/resuelve simbólicamente los mismos campos y
// las EDO de primer orden de la cámara. Se desactiva solo si no hay AppID.
void initWolfram();

// ---- seleccion de vectores: clic en una flecha -> valores estimados --------
// Distingue clic de arrastre (la orbita usa el drag): solo si el puntero casi
// no se movio. Raycast contra las esferas de seleccion de la capa de vectores.
{
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const canvas = refs.renderer.domElement;
  let downX = 0;
  let downY = 0;
  let downT = 0;
  canvas.addEventListener("pointerdown", (e) => {
    downX = e.clientX;
    downY = e.clientY;
    downT = performance.now();
  });
  canvas.addEventListener("pointerup", (e) => {
    const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
    if (moved > 6 || performance.now() - downT > 500) return; // fue un arrastre
    const rect = canvas.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    ray.setFromCamera(ndc, refs.camera);
    const nodo = vectores.pick(ray);
    if (!nodo) return;
    const info = vectores.valoresEn(nodo);
    openPopover(e.clientX + 12, e.clientY + 12, info.accent, () => {
      const v = vectores.valoresEn(nodo); // recomputa en vivo
      return (
        `<div class="info-pop-ttl">${v.titulo}</div>` +
        v.lineas.map((l) => `<div class="info-pop-val">${l}</div>`).join("")
      );
    });
    // Además, abrir el panel ∂ Wolfram (aparece solo al seleccionar un vector).
    // Con expresión: mide ese punto. El resultante (sin expresión, por la
    // normalización del modelo de humedad) solo abre el panel con una nota
    // y deja a mano el campo 2D "flujo-result" para graficar / sacar su EDO.
    if (info.wolframExpr)
      void medirPuntoWolfram(info.wolframExpr, info.punto.x, info.punto.y, info.punto.z);
    else
      notaWolfram(
        "El flujo resultante es una suma de modelos; no se mide punto a punto. " +
          "Usa “Flujo resultante 2D” abajo para graficarlo o sacar su EDO.",
      );
  });
}

// Verificacion matematica en consola durante desarrollo.
if (import.meta.env.DEV) {
  const { ok, lineas } = verificar();
  console.log("== Verificacion campos (hito 2) ==\n" + lineas.join("\n") + `\n${ok ? "TODO OK" : "HAY FALLAS"}`);
}
// ----------------------------------------------------------------------------

// ---- conexion a la Pi (opcional) -------------------------------------------
// Si sirves el front desde la misma Pi, esta URL apunta sola al backend.
// En desarrollo en tu PC, cambiala por ws://IP-DE-TU-PI:8000/ws
const WS_URL = `ws://${location.hostname || "localhost"}:8000/ws`;
const sock = new SensorSocket(WS_URL);
sock.onStatus((connected) => setSource(connected));
// Demo publicada (VITE_DEMO=1): solo simulacion, sin buscar el backend.
const DEMO = Boolean(import.meta.env.VITE_DEMO);
if (!DEMO) sock.connect();

// Botones de control manual de los relés (humidificador / ventilador).
if (!DEMO) initReles();
else {
  document.querySelector(".reles")?.remove();
  const wolfram = document.getElementById("wolframPanel");
  if (wolfram) wolfram.style.display = "none"; // necesita el backend
  const hint = document.getElementById("connHint");
  if (hint) hint.textContent = "Demo con datos simulados.";
}
// ----------------------------------------------------------------------------

// ---- lectura en vivo dentro de la etiqueta HTML del DHT21 -------------------
// La etiqueta (nombre + valores) es una sola pildora CSS2D: no se solapa
// con nada y queda nitida a cualquier zoom. Se refresca cada ~0.3 s.
let roLast = 0;
// Nivel de "pinning" (0..1): crece mientras la HR se mantiene en la banda
// 85-92% y decae lento fuera de ella. Controla cuantas orellanas brotan.
let pinLevel = 0;
// Velocidad angular del ventilador de la escotilla (rad/s), suavizada.
let fanSpeed = 0;
function drawReadout(): void {
  refs.sensorValueEl.textContent =
    `${Math.round(state.humidity)}% · ${state.temperature.toFixed(1)}°C`;
}
drawReadout();

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

let last = performance.now();
function loop(now: number): void {
  let dt = (now - last) / 1000;
  last = now;
  dt = Math.min(dt, 0.05);

  stepControl(dt);
  if (!reduceMotion) flows.update(dt);

  const tNow = now / 1000;

  // efectos visuales derivados del estado
  refs.puff.material instanceof THREE.MeshBasicMaterial &&
    (refs.puff.material.opacity = 0.5 * state.fogIntensity);
  refs.puff.scale.setScalar(1 + state.fogIntensity * 0.5);
  const heatLevel = Math.max(0, Math.min(1, (state.temperature - 16) / 10));
  refs.warmLight.intensity = heatLevel * 0.38; // calor mas contenido en el fondo

  // tapa de la entrada de aire: lamina plana que pivota en la bisagra lateral
  // (eje Z) y se levanta cuando hace calor; pegada al tapper cuando esta templado.
  const ventTarget = state.temperature > 22 ? -0.9 : -0.04;
  refs.vent.rotation.z += (ventTarget - refs.vent.rotation.z) * Math.min(1, dt * 2.5);

  // ventilador de la escotilla: gira con el rele (mismo que el humidificador).
  // fanSpeed se suaviza para que arranque/frene sin saltos.
  fanSpeed += ((state.humidifierOn ? 16 : 0) - fanSpeed) * Math.min(1, dt * 3);
  refs.ventFan.rotation.y += fanSpeed * dt;

  // cama calefactora: el panel brilla mas cuando sube la temperatura,
  // con un leve parpadeo tipo resistencia. Asi se "ve" el calor entrando.
  if (refs.bedPanel.material instanceof THREE.MeshStandardMaterial) {
    const flick = 0.92 + 0.08 * Math.sin(tNow * 7);
    // brillo de la cama mas bajo: el calor se ve sin lavar el piso interior
    refs.bedPanel.material.emissiveIntensity = (0.12 + heatLevel * 0.8) * flick;
  }

  // luz cian del humidificador: sigue a la niebla
  refs.coldLight.intensity = 1.4 * state.fogIntensity;

  // niebla volumetrica interior: respira con el humidificador
  if (refs.mistVol.material instanceof THREE.MeshBasicMaterial) {
    refs.mistVol.material.opacity =
      state.fogIntensity * (0.07 + 0.02 * Math.sin(tNow * 1.3));
  }

  // condensacion: cuanto mas humedo, mas gotas visibles en las paredes
  const wet = Math.max(0, Math.min(1, (state.humidity - 60) / 38));
  refs.droplets.count = Math.round(refs.dropletsMax * wet * wet);

  // disco ultrasonico: pulso rapido cuando humidifica
  if (refs.mistDisc.material instanceof THREE.MeshBasicMaterial) {
    const pulse = 0.55 + 0.45 * Math.sin(tNow * 9);
    refs.mistDisc.material.opacity = state.fogIntensity * pulse * 0.85;
    refs.mistDisc.scale.setScalar(1 + state.fogIntensity * 0.4 * pulse);
  }

  // LED del DHT21: verde dentro de la banda 85-92%, ambar fuera; latido suave
  if (refs.sensorLed.material instanceof THREE.MeshBasicMaterial) {
    const enBanda = state.humidity >= 85 && state.humidity <= 92;
    refs.sensorLed.material.color.setHex(enBanda ? 0x5ee08a : 0xff9f43);
    const blink = 0.7 + 0.3 * Math.sin(tNow * 3);
    refs.sensorLed.scale.setScalar(blink);
  }

  // bloom que "respira" con la niebla (mas glow al humidificar)
  fx.setStrength(0.35 + 0.25 * state.fogIntensity);

  // microanimaciones: LEDs de las placas parpadean a distinto ritmo
  refs.statusLeds.forEach((led, i) => {
    const mat = led.material as THREE.MeshBasicMaterial;
    mat.opacity = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(tNow * (3 + i) + i * 2));
  });

  // LED del rele: encendido cuando esta energizado (cargas ON), tenue si no
  if (refs.relayLed.material instanceof THREE.MeshBasicMaterial) {
    refs.relayLed.material.opacity = state.humidifierOn ? 1 : 0.18;
  }

  // pinning: la HR sostenida en la banda 85-92% hace brotar mas orellanas.
  const enBanda = state.humidity >= 85 && state.humidity <= 92;
  pinLevel = Math.max(0, Math.min(1, pinLevel + (enBanda ? 0.05 : -0.02) * dt));

  // leve vaiven de las mushbags (vida organica) + aparicion de pins
  refs.bags.forEach((bag, i) => {
    bag.group.rotation.z = 0.022 * Math.sin(tNow * 0.7 + i * 1.7);
    bag.setPinLevel(pinLevel);
  });

  // readout 3D flotante: refresca el texto cada ~0.3 s
  if (now - roLast > 300) {
    roLast = now;
    drawReadout();
  }

  // overlays de campos: advectan particulas y animan flechas si visibles
  camposTemp.update(dt);
  camposHum.update(dt);
  campos3D.update(dt);
  volumen.update(dt);
  // vectores fisicos: la apertura de la compuerta sale de la rotacion del
  // vent (-0.04 cerrado .. -0.9 abierto); fog y heat del estado.
  const ventOpen = Math.max(0, Math.min(1, (Math.abs(refs.vent.rotation.z) - 0.04) / 0.86));
  const relay = state.humidifierOn ? 1 : 0;
  vectores.update(dt, { ventOpen, fog: state.fogIntensity, heat: heatLevel, relay });

  updatePanel();
  orbit.update(dt);
  fx.render();
  labels.render(refs.scene, refs.camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

window.addEventListener("resize", () => {
  refs.camera.aspect = window.innerWidth / window.innerHeight;
  refs.camera.updateProjectionMatrix();
  refs.renderer.setSize(window.innerWidth, window.innerHeight);
  labels.setSize(window.innerWidth, window.innerHeight);
  fx.resize();
});
