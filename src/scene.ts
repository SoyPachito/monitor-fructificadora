// ===================================================================
//  scene.ts  —  GEOMETRIA ESTATICA
//  Construye la escena: camara, humidificador, manguera, sustratos,
//  sensor DHT21 (pared derecha), compuerta. Estetica glow/holografica:
//  bordes neon, piso con reflejo y acentos emisivos que el bloom hace
//  florecer. Devuelve las referencias que se animan luego.
// ===================================================================

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { makeTag } from "./labels";
import { state } from "./state";
// (Se quito el Reflector: el piso ya no refleja la escena.)

// Dimensiones reales de la camara de fructificacion: 66 largo x 31 ancho x
// 40 alto (cm), a escala 1u = 10 cm. Ejes: w=largo (X), d=ancho (Z), h=alto (Y).
//   largo 66 -> w 6.6 ; ancho 31 -> d 3.1 ; alto 40 -> h 4.0 ; cy = h/2.
export const CH = { cx: 2.5, cy: 2.0, cz: 0, w: 6.6, h: 4.0, d: 3.1 };

// La caja se apoya sobre patitas que la separan de la cama calefactora.
// LIFT = cuanto sube la base de la caja respecto del piso.
export const LIFT = 0.42;

// Cama calefactora (heat mat 20 W, 42 x 28 cm) a escala 1u = 10 cm. Centrada
// en el piso bajo la caja; es mas chica que la base (no la cubre entera).
export const BED = { w: 4.2, d: 2.8, thk: 0.08 };

// Limites interiores (para confinar las particulas de niebla).
// y0/y1 suben con la caja: el piso interior queda elevado por las patitas.
export const INNER = {
  x0: CH.cx - CH.w / 2 + 0.2,
  x1: CH.cx + CH.w / 2 - 0.2,
  y0: LIFT + 0.12,
  y1: LIFT + CH.h - 0.2,
  z0: -CH.d / 2 + 0.2,
  z1: CH.d / 2 - 0.2,
};

// Humidificador ultrasonico 4L.
const HUM = { x: -6.6, h: 2.3, r: 1.0 };

export interface SceneRefs {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  vent: THREE.Object3D; // tapa parabolica de la entrada de aire (con bisagra)
  ventFan: THREE.Object3D; // aspas del ventilador de la escotilla (giran con el rele)
  warmLight: THREE.PointLight; // luz calida segun temperatura
  puff: THREE.Mesh; // nubecita del difusor
  inlet: THREE.Vector3; // punto donde entra la niebla a la camara
  target: THREE.Vector3; // centro de orbita de camara
  sensorLed: THREE.Mesh; // LED del DHT21 (late segun lectura)
  mistDisc: THREE.Mesh; // disco ultrasonico (brilla cuando humidifica)
  coldLight: THREE.PointLight; // luz cian del humidificador
  bedPanel: THREE.Mesh; // superficie caliente de la cama (brilla con la temp)
  statusLeds: THREE.Mesh[]; // LEDs de las placas (parpadean)
  relayLed: THREE.Mesh; // LED del rele (encendido cuando esta energizado)
  bags: BagRef[]; // mushbags (leve vaiven + aparicion de pins con la HR)
  sensorPos: THREE.Vector3; // posicion del DHT21
  mistVol: THREE.Mesh; // niebla volumetrica interior (opacidad ~ humidificador)
  droplets: THREE.InstancedMesh; // gotas de condensacion en las paredes
  dropletsMax: number; // total de gotas; count visible se anima con la HR
  sensorValueEl: HTMLElement; // valor en vivo dentro de la etiqueta DHT21
}

// ---- materiales de las mushbags (compartidos entre todas las bolsas) ----
/**
 * Textura del sustrato colonizado: base blanco-crema del micelio con motas
 * pardas del grano/paja y vetas verticales tenues (pliegues de la bolsa).
 * Hace que la columna se lea como un bloque de sustrato real y no liso.
 */
function makeSubstrateTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f1eee2";
  g.fillRect(0, 0, 256, 256);
  // motas del sustrato (grano/paja) en tonos pardos
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 0.6 + Math.random() * 2.4;
    const k = Math.random();
    g.fillStyle =
      k < 0.6
        ? `rgba(166,150,120,${0.1 + Math.random() * 0.22})` // paja clara
        : k < 0.9
          ? `rgba(120,98,70,${0.12 + Math.random() * 0.25})` // grano pardo
          : `rgba(250,249,244,${0.3 + Math.random() * 0.5})`; // micelio algodonoso
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // pliegues verticales de la funda plastica (vetas suaves de luz/sombra)
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 256;
    g.strokeStyle = `rgba(90,84,70,${0.04 + Math.random() * 0.06})`;
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + (Math.random() - 0.5) * 10, 256);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3); // se repite mas a lo largo de la columna
  return tex;
}
const substrateTex = makeSubstrateTexture();
const myceliumMat = new THREE.MeshStandardMaterial({
  color: 0xf2f0e7, // blanco-crema del sustrato colonizado por micelio
  map: substrateTex,
  bumpMap: substrateTex,
  bumpScale: 0.4,
  emissive: 0x0d0c0a,
  roughness: 0.95,
  metalness: 0,
});
const fuzzMat = new THREE.MeshStandardMaterial({ color: 0xfbfaf5, roughness: 1 });
const bagMat = new THREE.MeshStandardMaterial({
  color: 0xeaf2f0, // plastico translucido
  transparent: true,
  opacity: 0.16,
  roughness: 0.25,
  metalness: 0,
  side: THREE.DoubleSide,
  depthWrite: false,
});
const tieMat = new THREE.MeshStandardMaterial({ color: 0xbfc7c9, roughness: 0.6 });
const filterMat = new THREE.MeshStandardMaterial({ color: 0xf7f6f1, roughness: 0.9 });

// ---- hongos ostra (Pleurotus) realistas -----------------------------------
/** Sombrero: degradado pardo-gris en el centro -> crema en el borde. */
function makeCapTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createLinearGradient(0, 0, 0, 128);
  grd.addColorStop(0, "#6f6358");
  grd.addColorStop(0.6, "#a89a87");
  grd.addColorStop(1, "#e8e0cf");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  // moteado organico sutil
  for (let i = 0; i < 240; i++) {
    g.fillStyle = `rgba(60,52,44,${0.04 + Math.random() * 0.07})`;
    g.beginPath();
    g.arc(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Laminas (gills): lineas radiales crema bajo el sombrero. */
function makeGillTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#efe7d6";
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "rgba(150,130,105,0.55)";
  g.lineWidth = 1;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    g.beginPath();
    g.moveTo(64, 64);
    g.lineTo(64 + Math.cos(a) * 64, 64 + Math.sin(a) * 64);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const capMat = new THREE.MeshStandardMaterial({ map: makeCapTexture(), roughness: 0.62 });
const gillMat = new THREE.MeshStandardMaterial({
  map: makeGillTexture(),
  roughness: 0.95,
  side: THREE.DoubleSide,
});
const stemMat = new THREE.MeshStandardMaterial({ color: 0xece5d6, roughness: 0.9 });

/**
 * Un hongo ostra: tallo corto + sombrero aplastado con borde ondulado
 * (desplazamiento de vertices) y disco de laminas por debajo.
 */
function buildOyster(size: number): THREE.Group {
  const g = new THREE.Group();
  const stemH = size * (0.7 + Math.random() * 0.5);
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(size * 0.2, size * 0.32, stemH, 10),
    stemMat,
  );
  stem.position.y = stemH / 2;
  g.add(stem);

  const capGeo = new THREE.SphereGeometry(size, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const pos = capGeo.attributes.position as THREE.BufferAttribute;
  const ph = Math.random() * Math.PI * 2;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const a = Math.atan2(v.z, v.x);
    const rr = Math.sqrt(v.x * v.x + v.z * v.z) / size; // 0 centro .. 1 borde
    const wave = 1 + 0.09 * Math.sin(a * 3 + ph) + 0.05 * Math.sin(a * 7 + ph * 2);
    v.x *= wave;
    v.z *= wave;
    // aplana la cupula, ondula y deja caer el borde (silueta de ostra)
    v.y = v.y * (0.4 + 0.05 * Math.sin(a * 5 + ph)) - rr * rr * size * 0.16;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  capGeo.computeVertexNormals();
  const cap = new THREE.Mesh(capGeo, capMat);
  cap.position.y = stemH;
  g.add(cap);

  const gills = new THREE.Mesh(new THREE.CircleGeometry(size * 0.82, 24), gillMat);
  gills.rotation.x = Math.PI / 2;
  gills.position.y = stemH - size * 0.03;
  g.add(gills);
  return g;
}

/** Una mushbag construida: grupo 3D + control de aparicion de pins. */
export interface BagRef {
  group: THREE.Group;
  /**
   * Revela los racimos de orellanas segun el nivel de "pinning" (0..1),
   * que main.ts deriva del tiempo sostenido con HR en la banda 85-92%.
   */
  setPinLevel(level: number): void;
}

/** Primordio (pin temprano): bud crema alargado, hongo recien formandose. */
function buildPrimordium(size: number): THREE.Mesh {
  const bud = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 8), stemMat);
  bud.scale.y = 1.5; // bud apenas alargado hacia afuera
  return bud;
}

/**
 * Construye una mushbag (bolsa de cultivo) con sustrato colonizado:
 *  - columna de micelio BLANCO con textura de sustrato + pelusa algodonosa
 *  - funda plastica translucida, cuello atado y parche filtrante
 *  - pool de racimos de orellana (pins) repartidos por los costados que
 *    aparecen progresivamente con setPinLevel()
 * Origen en el centro; la altura total es bodyLen + 2*radius.
 */
function buildMushbag(radius: number, bodyLen: number): BagRef {
  const g = new THREE.Group();
  const total = bodyLen + radius * 2;

  // sustrato colonizado: cuerpo cilindrico dominante (columna) con tapas
  // redondeadas -> lee como bloque de sustrato y no como esfera.
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(radius, bodyLen, 8, 24), myceliumMat);
  body.scale.x = body.scale.z = 0.92; // apenas mas angosto: silueta de columna
  g.add(body);

  // pelusa algodonosa de micelio sobre la superficie
  for (let i = 0; i < 30; i++) {
    const a = Math.random() * Math.PI * 2;
    const y = (Math.random() - 0.5) * bodyLen;
    const f = new THREE.Mesh(
      new THREE.SphereGeometry(0.04 + Math.random() * 0.045, 6, 6),
      fuzzMat,
    );
    f.position.set(Math.cos(a) * (radius * 0.92 + 0.01), y, Math.sin(a) * (radius * 0.92 + 0.01));
    g.add(f);
  }

  // funda plastica translucida alrededor del sustrato
  const sleeve = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius + 0.06, bodyLen + 0.04, 8, 24),
    bagMat,
  );
  sleeve.scale.x = sleeve.scale.z = 0.92;
  g.add(sleeve);

  // cuello de la bolsa juntado + atadura arriba
  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.28, radius * 0.78, 0.5, 16, 1, true),
    bagMat,
  );
  neck.position.y = total / 2 + 0.18;
  g.add(neck);
  const tie = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.18, 0.05, 8, 16), tieMat);
  tie.position.y = total / 2 + 0.32;
  tie.rotation.x = Math.PI / 2;
  g.add(tie);

  // parche filtrante blanco en la cara frontal
  const filter = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 0.7, radius * 0.7),
    filterMat,
  );
  filter.position.set(0, total * 0.15, radius * 0.92 + 0.06);
  g.add(filter);

  // --- pool de racimos de orellana repartidos por los costados ----------
  // Se generan TODOS, escalados a 0, y aparecen al subir el nivel de pinning.
  // Mas abajo en la bolsa = umbral mas bajo (los primeros pins brotan abajo).
  const up = new THREE.Vector3(0, 1, 0);
  const pins: { group: THREE.Group; umbral: number }[] = [];
  const POOL = 7; // capacidad de racimos por bolsa
  for (let c = 0; c < POOL; c++) {
    const a = (c / POOL) * Math.PI * 2 + Math.random() * 0.6;
    const cy = (Math.random() - 0.42) * bodyLen * 0.82;
    const nx = Math.cos(a);
    const nz = Math.sin(a);
    const cluster = new THREE.Group();
    cluster.position.set(nx * radius * 0.9, cy, nz * radius * 0.9);
    const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      // tamaños variados -> distintos estados de madurez en el mismo racimo
      const m = buildOyster(0.09 + Math.random() * 0.15);
      // brota hacia afuera de la bolsa y gira el sombrero hacia arriba
      const dir = new THREE.Vector3(
        nx + (Math.random() - 0.5) * 0.7,
        0.55 + Math.random() * 0.5,
        nz + (Math.random() - 0.5) * 0.7,
      ).normalize();
      m.quaternion.setFromUnitVectors(up, dir);
      m.position.set(
        nx * (0.02 + Math.random() * 0.08) + (Math.random() - 0.5) * 0.12,
        (Math.random() - 0.3) * 0.14,
        nz * (0.02 + Math.random() * 0.08) + (Math.random() - 0.5) * 0.12,
      );
      cluster.add(m);
    }
    // primordios: bunch de pins tempranos asomando junto a los maduros
    const buds = 2 + Math.floor(Math.random() * 4);
    for (let b = 0; b < buds; b++) {
      const bud = buildPrimordium(0.028 + Math.random() * 0.03);
      bud.position.set(
        nx * 0.02 + (Math.random() - 0.5) * 0.18,
        -0.02 + (Math.random() - 0.3) * 0.1,
        nz * 0.02 + (Math.random() - 0.5) * 0.18,
      );
      cluster.add(bud);
    }
    cluster.scale.setScalar(0.001);
    cluster.visible = false;
    g.add(cluster);
    // umbral escalonado: el racimo c aparece cuando level supera ~c/POOL
    pins.push({ group: cluster, umbral: (c + 0.5) / POOL });
  }

  function setPinLevel(level: number): void {
    for (const p of pins) {
      // crecimiento suave: 0 por debajo del umbral, 1 una banda mas arriba
      const t = Math.max(0, Math.min(1, (level - p.umbral) / 0.16 + 0.5));
      p.group.visible = t > 0.01;
      p.group.scale.setScalar(Math.max(0.001, t));
    }
  }
  setPinLevel(0);

  return { group: g, setPinLevel };
}

/**
 * Textura de PCB: base de mascara de soldadura + pistas de cobre ruteadas
 * (tramos ortogonales/diagonales), vias/pads dorados y serigrafia blanca.
 * Da a las placas un aspecto de circuito real en vez de un bloque liso.
 */
function makePcbTexture(base: string, trace: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  // pistas de cobre: caminos quebrados ortogonales/diagonales
  g.strokeStyle = trace;
  g.lineWidth = 2;
  g.globalAlpha = 0.5;
  for (let i = 0; i < 70; i++) {
    let x = Math.random() * 256;
    let y = Math.random() * 256;
    g.beginPath();
    g.moveTo(x, y);
    const segs = 2 + Math.floor(Math.random() * 3);
    for (let s = 0; s < segs; s++) {
      const dir = Math.floor(Math.random() * 4);
      const len = 18 + Math.random() * 56;
      if (dir === 0) x += len;
      else if (dir === 1) x -= len;
      else if (dir === 2) y += len;
      else y -= len;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // pads y vias (cobre / dorado HASL)
  g.globalAlpha = 0.85;
  for (let i = 0; i < 130; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 2.2;
    g.fillStyle = Math.random() < 0.5 ? trace : "#caa14a";
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // serigrafia blanca (marcas/leyendas)
  g.globalAlpha = 0.45;
  g.fillStyle = "#dfe7e3";
  for (let i = 0; i < 44; i++) {
    g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 15, 1.5);
  }
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Placa Arduino Mega estilizada (PCB + USB, jack, chip, headers, LED). */
function buildArduino(): { group: THREE.Group; led: THREE.Mesh } {
  const g = new THREE.Group();
  const pcbTex = makePcbTexture("#0a8c99", "#12b3c2");
  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(1.7, 0.08, 1.05),
    new THREE.MeshStandardMaterial({
      color: 0x0a8c99,
      map: pcbTex,
      bumpMap: pcbTex,
      bumpScale: 0.02,
      roughness: 0.55,
      metalness: 0.2,
    }),
  );
  pcb.position.y = 0.04;
  g.add(pcb);

  const metal = new THREE.MeshStandardMaterial({ color: 0xc7ccd0, roughness: 0.35, metalness: 0.8 });
  const black = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.6 });

  // USB tipo B (metal) y jack de poder (negro) en el extremo -X
  const usb = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.22, 0.3), metal);
  usb.position.set(-0.78, 0.13, 0.3);
  g.add(usb);
  const jack = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.3), black);
  jack.position.set(-0.78, 0.12, -0.3);
  g.add(jack);

  // chip principal y tiras de pines (headers) a los costados
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.3), black);
  chip.position.set(0.1, 0.11, 0);
  g.add(chip);
  for (const z of [0.45, -0.45]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 0.08), black);
    h.position.set(0.1, 0.12, z);
    g.add(h);
  }

  // LED de encendido
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.04, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0x5ee08a, transparent: true }),
  );
  led.position.set(-0.4, 0.1, 0.2);
  g.add(led);
  return { group: g, led };
}

/** Placa Raspberry Pi 5 estilizada (PCB verde + SoC, USB, GPIO, LED). */
function buildRaspberryPi(): { group: THREE.Group; led: THREE.Mesh } {
  const g = new THREE.Group();
  const pcbTex = makePcbTexture("#0f7a3a", "#16a352");
  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(1.3, 0.07, 0.9),
    new THREE.MeshStandardMaterial({
      color: 0x0f7a3a,
      map: pcbTex,
      bumpMap: pcbTex,
      bumpScale: 0.02,
      roughness: 0.55,
      metalness: 0.2,
    }),
  );
  pcb.position.y = 0.035;
  g.add(pcb);

  // SoC con disipador (metal)
  const soc = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.12, 0.4),
    new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.7 }),
  );
  soc.position.set(-0.05, 0.12, 0.05);
  g.add(soc);

  // puertos USB (metal) en el extremo +X
  const usbMat = new THREE.MeshStandardMaterial({ color: 0xc7ccd0, roughness: 0.35, metalness: 0.8 });
  for (const z of [0.22, -0.18]) {
    const u = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.34), usbMat);
    u.position.set(0.62, 0.12, z);
    g.add(u);
  }

  // header GPIO (negro)
  const gpio = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.12, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.6 }),
  );
  gpio.position.set(0, 0.12, 0.38);
  g.add(gpio);

  // LED de actividad
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xf0607a, transparent: true }),
  );
  led.position.set(-0.55, 0.09, -0.35);
  g.add(led);
  return { group: g, led };
}

/**
 * Mancha de sombra de contacto (AO falso): degradado radial negro->transparente
 * en un plano horizontal pegado al piso. Da peso visual a los objetos que se
 * apoyan (caja, humidificador) sin depender del shadow map, que con materiales
 * translucidos casi no proyecta.
 */
function makeShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(0,0,0,0.5)");
  grd.addColorStop(0.5, "rgba(0,0,0,0.28)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const shadowTex = makeShadowTexture();

/** Plano de sombra de contacto, centrado en (x,z), apenas sobre el piso. */
function buildContactShadow(w: number, d: number, opacity: number): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity,
      depthWrite: false,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Modulo rele (1 canal, estilo HW-482): PCB + bloque azul + bornera + LED. */
function buildRelay(): { group: THREE.Group; led: THREE.Mesh } {
  const g = new THREE.Group();
  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.07, 0.55),
    new THREE.MeshStandardMaterial({ color: 0x1f6b3a, roughness: 0.6 }),
  );
  pcb.position.y = 0.035;
  g.add(pcb);
  // bloque del rele (azul)
  const relay = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.34, 0.46),
    new THREE.MeshStandardMaterial({ color: 0x2b5cc4, roughness: 0.5 }),
  );
  relay.position.set(-0.16, 0.07 + 0.17, 0);
  g.add(relay);
  // bornera de potencia (verde, 3 tornillos) en el extremo de la red/cargas
  const term = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.18, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x2f9e44, roughness: 0.6 }),
  );
  term.position.set(0.22, 0.07 + 0.09, -0.1);
  g.add(term);
  const screwMat = new THREE.MeshStandardMaterial({ color: 0xc7ccd0, roughness: 0.3, metalness: 0.8 });
  for (const sx of [-0.13, 0, 0.13]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 8), screwMat);
    s.position.set(0.22 + sx, 0.07 + 0.2, -0.1);
    g.add(s);
  }
  // tira de pines de control (lado del micro)
  const pins = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.08, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.6 }),
  );
  pins.position.set(-0.05, 0.11, 0.24);
  g.add(pins);
  // LED de actividad: se enciende cuando el rele esta energizado (main.ts)
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 8, 8),
    new THREE.MeshBasicMaterial({ color: 0xff5a4d, transparent: true }),
  );
  led.position.set(-0.34, 0.17, 0.18);
  g.add(led);
  return { group: g, led };
}

/** Enchufe de red: caja de toma + plug insertado del que sale el cable. */
function buildEnchufe(): { group: THREE.Group; cablePoint: THREE.Vector3 } {
  const g = new THREE.Group();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.7, 0.22),
    new THREE.MeshStandardMaterial({ color: 0xeef1f0, roughness: 0.7 }),
  );
  box.position.y = 0.35;
  g.add(box);
  // dos tomas (huecos oscuros)
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x14181a, roughness: 0.8 });
  for (const sy of [0.46, 0.24]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.04), holeMat);
    h.position.set(0, sy, 0.11);
    g.add(h);
  }
  // plug insertado en la toma de arriba
  const plug = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.2, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x202428, roughness: 0.6 }),
  );
  plug.position.set(0, 0.46, 0.2);
  g.add(plug);
  return { group: g, cablePoint: new THREE.Vector3(0, 0.46, 0.3) };
}

/** Cable como tubo suave que pasa por una lista de puntos. */
function makeCable(pts: THREE.Vector3[], radius: number, color: number): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.Mesh(
    new THREE.TubeGeometry(curve, 48, radius, 8, false),
    new THREE.MeshStandardMaterial({ color, roughness: 0.6 }),
  );
}

/**
 * Textura de manguera flexo corrugada + trenzado metalico: base metalica,
 * anillos oscuros del corrugado (a lo largo) y dos juegos de lineas
 * diagonales cruzadas que simulan la malla trenzada.
 */
function makeCorrugatedTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  // base metalica con realce central (reflejo del tubo)
  const grd = g.createLinearGradient(0, 0, 64, 0);
  grd.addColorStop(0, "#7c878c");
  grd.addColorStop(0.5, "#cfd6d9");
  grd.addColorStop(1, "#7c878c");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  // corrugado: bandas oscuras periodicas a lo largo del tubo
  for (let x = 0; x < 64; x += 8) {
    const lg = g.createLinearGradient(x, 0, x + 8, 0);
    lg.addColorStop(0, "rgba(40,46,50,0)");
    lg.addColorStop(0.5, "rgba(40,46,50,0.5)");
    lg.addColorStop(1, "rgba(40,46,50,0)");
    g.fillStyle = lg;
    g.fillRect(x, 0, 8, 64);
  }
  // trenzado: dos familias de diagonales cruzadas (hilos claros y oscuros)
  g.lineWidth = 1.5;
  g.strokeStyle = "rgba(232,238,240,0.18)";
  for (let i = -64; i < 64; i += 6) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 64, 64);
    g.stroke();
  }
  g.strokeStyle = "rgba(38,44,48,0.20)";
  for (let i = -64; i < 64; i += 6) {
    g.beginPath();
    g.moveTo(i, 64);
    g.lineTo(i + 64, 0);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(60, 3);
  return tex;
}

/** Textura de cinta porosa (micropore): blanco con poros punteados. */
function makePorousTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#eef2f0";
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 520; i++) {
    const x = Math.random() * 128;
    const y = Math.random() * 128;
    const r = 0.5 + Math.random() * 1.3;
    g.fillStyle = `rgba(120,140,140,${0.22 + Math.random() * 0.4})`;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

/**
 * Tapa de la entrada de aire: lamina PLANA cuyo CONTORNO es una parabola
 * (no se arquea verticalmente; la forma vive solo en el plano horizontal).
 * Bisagra: borde recto en x=0 (a lo largo de Z). Se extiende hacia -X,
 * angostandose como parabola. La rotacion en Z (en main.ts) la abre.
 */
function parabolicLidGeometry(length: number, depth: number): THREE.BufferGeometry {
  const steps = 40;
  const verts: number[] = [];
  const uvs: number[] = [];
  const half = depth / 2;
  const push = (x: number, z: number) => {
    verts.push(x, 0, z);
    uvs.push(-x / length, z / depth + 0.5); // UVs para mapear la cinta porosa
  };
  for (let i = 0; i < steps; i++) {
    const z0 = -half + (depth * i) / steps;
    const z1 = -half + (depth * (i + 1)) / steps;
    // extension parabolica: maxima (length) en el centro, 0 en los bordes de Z
    const x0 = -length * (1 - (z0 / half) ** 2);
    const x1 = -length * (1 - (z1 / half) ** 2);
    // dos triangulos por franja, entre el borde de bisagra (x=0) y el libre
    push(0, z0); push(0, z1); push(x1, z1);
    push(0, z0); push(x1, z1); push(x0, z0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Unidad de ventilacion externa montada sobre la TAPA de la caja, parada
 * en VERTICAL (no plana sobre la escotilla). Estructura:
 *   group (origen en la base, apoyado en la superficie)
 *    ├─ brida + rejilla circular  -> marco de montaje sobre la tapa
 *    ├─ 2 postes                  -> soporte que levanta el ventilador
 *    └─ fanCore (eje LOCAL Y)     -> rotado 90° para quedar vertical
 *         └─ blades               -> giran sobre su Y local (animacion intacta)
 *
 * Clave: el nucleo se construye con su eje en +Y (como un ventilador plano) y
 * se para con fanCore.rotation.x = 90°. Las aspas siguen girando en su Y local,
 * que tras la rotacion apunta en +Z (normal del disco), asi main.ts puede
 * seguir animando blades.rotation.y sin saber nada de la orientacion.
 */
function buildVentFan(): { group: THREE.Group; blades: THREE.Group } {
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0x2a3034,
    roughness: 0.5,
    metalness: 0.55,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0c1012, roughness: 0.85 });
  const ringR = 0.4;

  // --- marco de montaje + rejilla/cutout, planos sobre la tapa -----------
  const flange = new THREE.Mesh(new THREE.TorusGeometry(ringR * 0.95, 0.045, 10, 30), frameMat);
  flange.rotation.x = Math.PI / 2; // anillo horizontal sobre la superficie
  flange.position.y = 0.015;
  group.add(flange);
  const grille = new THREE.Mesh(new THREE.CircleGeometry(ringR * 0.86, 28), darkMat);
  grille.rotation.x = -Math.PI / 2;
  grille.position.y = 0.016;
  group.add(grille);
  // barras de la rejilla sobre el cutout
  for (let i = -2; i <= 2; i++) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(ringR * 1.6, 0.012, 0.03), frameMat);
    bar.position.set(0, 0.022, i * 0.12);
    group.add(bar);
  }

  // --- soporte que para el ventilador en vertical ------------------------
  const standH = ringR + 0.12; // el centro del aro queda a ~ringR de la base
  for (const sx of [-ringR * 0.72, ringR * 0.72]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, standH, 10), frameMat);
    post.position.set(sx, standH / 2, 0);
    group.add(post);
  }

  // --- nucleo del ventilador (eje LOCAL Y, como uno plano) ---------------
  const fanCore = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ringR, 0.06, 10, 28), frameMat);
  ring.rotation.x = Math.PI / 2; // disco en plano XZ -> eje local +Y
  fanCore.add(ring);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 16), frameMat);
  fanCore.add(hub);
  const blades = new THREE.Group();
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xbfd0d6,
    roughness: 0.4,
    metalness: 0.3,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < 5; i++) {
    const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.17), bladeMat);
    blade.position.x = 0.2;
    blade.rotation.x = 0.5; // paso de la helice
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 5) * Math.PI * 2;
    pivot.add(blade);
    blades.add(pivot);
  }
  fanCore.add(blades);

  // parar el nucleo VERTICAL: +90° en X lleva el eje local Y a +Z (horizontal)
  fanCore.rotation.x = Math.PI / 2;
  fanCore.position.set(0, standH, 0);
  group.add(fanCore);

  return { group, blades };
}

function buildParabolicLid(length: number, depth: number): THREE.Mesh {
  return new THREE.Mesh(
    parabolicLidGeometry(length, depth),
    new THREE.MeshStandardMaterial({
      color: 0xbfeef0,
      emissive: 0x1a4a4a,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.25,
    }),
  );
}

export function buildScene(host: HTMLElement): SceneRefs {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x070b0e, 0.018); // profundidad atmosferica

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // look filmico, mas contraste
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap; // sombras suaves
  host.appendChild(renderer.domElement);

  // Entorno IBL: da reflejos realistas a metales (USB, bisagras, disipador)
  // y al plastico del tupper, sin necesidad de cargar un HDRI externo.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(
    46,
    window.innerWidth / window.innerHeight,
    0.1,
    200,
  );

  // --- luces ---
  // Hemisferica (cielo frio / piso oscuro) + ambiente bajo: da volumen sin
  // lavar las sombras. La key calida contrasta con el fill cian.
  scene.add(new THREE.HemisphereLight(0x9fc4cf, 0x0a0e12, 0.5));
  scene.add(new THREE.AmbientLight(0x6f8a92, 0.22));
  const key = new THREE.DirectionalLight(0xfff1e0, 1.05);
  key.position.set(8, 12, 8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 60;
  key.shadow.camera.left = -22;
  key.shadow.camera.right = 22;
  key.shadow.camera.top = 22;
  key.shadow.camera.bottom = -22;
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x4fd6cd, 0.35);
  fill.position.set(-8, 4, -6);
  scene.add(fill);
  const warmLight = new THREE.PointLight(0xff9f43, 0, 18);
  warmLight.position.set(2.5, 1.4 + LIFT, 0);
  scene.add(warmLight);
  // luz cian que acompaña al humidificador (se enciende con la niebla)
  const coldLight = new THREE.PointLight(0x4fd6cd, 0, 14);
  coldLight.position.set(HUM.x, 1.4, 0);
  scene.add(coldLight);

  // --- piso mate (sin reflejo) ---
  // Plano oscuro que recibe sombras; sobre el va una rejilla neon tenue.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: 0x0a1014, roughness: 0.95, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(40, 40, 0x2bd0c8, 0x123030);
  (grid.material as THREE.Material).transparent = true;
  (grid.material as THREE.Material).opacity = 0.22;
  grid.position.y = 0.012;
  scene.add(grid);

  // --- sombras de contacto (AO falso) bajo los objetos apoyados ---------
  // Van sobre la rejilla para que la caja y el humidificador no "floten".
  const chamberShadow = buildContactShadow(CH.w + 1.8, CH.d + 1.8, 0.85);
  chamberShadow.position.set(CH.cx, 0.02, CH.cz);
  scene.add(chamberShadow);
  const humShadow = buildContactShadow(HUM.r * 3.4, HUM.r * 3.4, 0.8);
  humShadow.position.set(HUM.x, 0.02, 0);
  scene.add(humShadow);

  // --- cama calefactora (heat mat 20 W, 42 x 28 cm) -------------------
  // Va CENTRADA en el piso, debajo de la caja, pero es MAS CHICA que la base
  // (42x28 vs 66x31): no cubre toda la superficie, solo la zona central. La
  // caja se apoya en sus 4 patitas (que llegan al piso, no sobre la cama).
  // El panel superior es emisivo y brilla mas con la temperatura (main.ts).
  const bedW = BED.w; // 42 cm (largo, X)
  const bedD = BED.d; // 28 cm (ancho, Z)
  const bedThk = BED.thk; // mat delgada apoyada en el piso

  const bedBody = new THREE.Mesh(
    new THREE.BoxGeometry(bedW, bedThk, bedD),
    new THREE.MeshStandardMaterial({ color: 0x1b1414, roughness: 0.7, metalness: 0.3 }),
  );
  bedBody.position.set(CH.cx, bedThk / 2, CH.cz);
  scene.add(bedBody);

  const bedPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(bedW - 0.2, bedD - 0.2),
    new THREE.MeshStandardMaterial({
      color: 0x3a1410,
      emissive: 0xff5a2a, // rojo-naranja de resistencia caliente
      emissiveIntensity: 0.18, // tenue: que no lave el fondo de la camara
      roughness: 0.5,
      side: THREE.DoubleSide,
    }),
  );
  bedPanel.rotation.x = -Math.PI / 2;
  bedPanel.position.set(CH.cx, bedThk + 0.004, CH.cz);
  scene.add(bedPanel);

  // --- patitas en las 4 esquinas: apoyan la caja en el PISO -----------
  // (la cama es mas chica y no sostiene la caja; las patas van del piso a
  // la base de la caja, dejando el hueco de aire por donde sube el calor).
  const footH = LIFT; // del piso (0) a la base de la caja (LIFT)
  const footMat = new THREE.MeshStandardMaterial({ color: 0x14181a, roughness: 0.85 });
  const footDX = CH.w / 2 - 0.35;
  const footDZ = CH.d / 2 - 0.35;
  [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].forEach(([sx, sz]) => {
    const foot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.15, footH, 16),
      footMat,
    );
    foot.position.set(CH.cx + sx * footDX, footH / 2, sz * footDZ);
    scene.add(foot);
  });

  // --- camara de fructificacion (tapper translucido de bordes redondeados) ---
  // RoundedBoxGeometry para que se vea como un tupper plastico real.
  const boxRadius = 0.3; // radio del redondeo de los bordes
  const boxGeo = new RoundedBoxGeometry(CH.w, CH.h, CH.d, 4, boxRadius);
  // Acrilico fisico: clearcoat + IOR del PMMA dan reflejos especulares del
  // entorno IBL sin transmission (que ocultaria las particulas interiores).
  const boxMat = new THREE.MeshPhysicalMaterial({
    color: 0xbfe3e4,
    transparent: true,
    opacity: 0.12,
    roughness: 0.06,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.15,
    ior: 1.49,
    envMapIntensity: 1.3,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const chamber = new THREE.Mesh(boxGeo, boxMat);
  chamber.position.set(CH.cx, CH.cy + LIFT, CH.cz);
  scene.add(chamber);

  // Bordes neon redondeados: thresholdAngle alto evita las lineas internas
  // del fileteado y deja solo el contorno suave. El bloom lo hace florecer.
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(boxGeo, 20),
    new THREE.LineBasicMaterial({ color: 0x6ffcf0, transparent: true, opacity: 0.5 }),
  );
  edges.position.copy(chamber.position);
  scene.add(edges);

  // --- niebla volumetrica interior -------------------------------------
  // Caja blanda apenas mas chica que la camara; su opacidad sube con el
  // humidificador (animada en main.ts) y crea la sensacion de aire saturado.
  const mistVol = new THREE.Mesh(
    new RoundedBoxGeometry(CH.w - 0.55, CH.h - 0.5, CH.d - 0.55, 2, 0.25),
    new THREE.MeshBasicMaterial({
      color: 0xd6f2ef,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  mistVol.position.copy(chamber.position);
  mistVol.position.y -= 0.1;
  scene.add(mistVol);

  // --- condensacion: gotitas en las paredes interiores ------------------
  // InstancedMesh (1 draw call); main.ts anima cuantas se ven segun la HR.
  const DROP_MAX = 520;
  const dropMat = new THREE.MeshPhysicalMaterial({
    color: 0xeafcfb,
    roughness: 0.04,
    clearcoat: 1,
    transparent: true,
    opacity: 0.55,
    envMapIntensity: 1.8,
  });
  const droplets = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 8),
    dropMat,
    DROP_MAX,
  );
  {
    const wx0 = CH.cx - CH.w / 2 + 0.1;
    const wx1 = CH.cx + CH.w / 2 - 0.1;
    const wz0 = -CH.d / 2 + 0.1;
    const wz1 = CH.d / 2 - 0.1;
    const wyTop = LIFT + CH.h - 0.12;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const zAxis = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < DROP_MAX; i++) {
      const wall = Math.floor(Math.random() * 5);
      const sc = 0.016 + Math.random() * 0.034;
      const y = LIFT + 0.35 + Math.random() * (CH.h - 0.7);
      const x = wx0 + 0.3 + Math.random() * (wx1 - wx0 - 0.6);
      const z = wz0 + 0.3 + Math.random() * (wz1 - wz0 - 0.6);
      if (wall === 0) { p.set(wx0, y, z); nrm.set(1, 0, 0); }
      else if (wall === 1) { p.set(wx1, y, z); nrm.set(-1, 0, 0); }
      else if (wall === 2) { p.set(x, y, wz0); nrm.set(0, 0, 1); }
      else if (wall === 3) { p.set(x, y, wz1); nrm.set(0, 0, -1); }
      else { p.set(x, wyTop, z); nrm.set(0, -1, 0); }
      q.setFromUnitVectors(zAxis, nrm);
      // ~20% son regueros: gotas alargadas que escurren por la pared
      if (wall !== 4 && Math.random() < 0.2) {
        s.set(sc * 0.6, sc * (2.5 + Math.random() * 2), sc * 0.4);
      } else {
        s.set(sc, sc, sc * 0.45); // gota achatada contra la pared
      }
      m.compose(p, q, s);
      droplets.setMatrixAt(i, m);
    }
    droplets.instanceMatrix.needsUpdate = true;
    droplets.count = 0; // arranca seco; la humedad las hace aparecer
  }
  scene.add(droplets);

  // --- entrada de aire: ranura con cinta porosa + tapa parabolica -----
  const ventW = 1.8; // largo de la lengua (en X)
  const ventD = 2.1; // ancho de la base/parabola (en Z) — mas ancha
  const ventTopY = LIFT + CH.h; // borde superior de la caja
  const ventCX = CH.cx + 1.4;
  const ventHingeX = ventCX + ventW / 2; // bisagra al lado opuesto (+X); la lamina va hacia -X

  // Geometria parabolica compartida: ranura, cinta y tapa miden lo mismo.
  const ventGeo = parabolicLidGeometry(ventW, ventD);

  // ranura (abertura) en la tapa del tupper
  const slot = new THREE.Mesh(
    ventGeo,
    new THREE.MeshStandardMaterial({
      color: 0x0c1416,
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  slot.position.set(ventHingeX, ventTopY + 0.005, 0);
  scene.add(slot);

  // cinta porosa (micropore) con las MISMAS dimensiones que la tapa
  const tape = new THREE.Mesh(
    ventGeo,
    new THREE.MeshStandardMaterial({
      map: makePorousTexture(),
      color: 0xffffff,
      transparent: true,
      opacity: 0.93,
      roughness: 0.95,
      side: THREE.DoubleSide,
    }),
  );
  tape.position.set(ventHingeX, ventTopY + 0.016, 0);
  scene.add(tape);

  // bisagras (visagras) metalicas en el borde lateral (a lo largo de Z) + pasador
  const hingeMat = new THREE.MeshStandardMaterial({
    color: 0x9aa0a6,
    roughness: 0.4,
    metalness: 0.8,
  });
  for (const hz of [-ventD * 0.32, 0, ventD * 0.32]) {
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.18, 12),
      hingeMat,
    );
    barrel.rotation.x = Math.PI / 2; // eje del cilindro a lo largo de Z
    barrel.position.set(ventHingeX, ventTopY + 0.045, hz);
    scene.add(barrel);
  }
  const pin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.022, ventD * 0.92, 8),
    hingeMat,
  );
  pin.rotation.x = Math.PI / 2;
  pin.position.set(ventHingeX, ventTopY + 0.045, 0);
  scene.add(pin);

  // tapa parabolica (vent): lamina plana, bisagra al lado opuesto, pegada al tapper
  const vent = buildParabolicLid(ventW, ventD);
  vent.position.set(ventHingeX, ventTopY + 0.02, 0);
  scene.add(vent);

  // Unidad de ventilacion externa: parada en vertical sobre la tapa, en el
  // fondo-centro, despejada del barrido de la escotilla. Gira con el rele.
  const { group: ventFanGroup, blades: ventFan } = buildVentFan();
  const fanX = CH.cx;
  const fanZ = -CH.d / 2 + 0.7;
  ventFanGroup.position.set(fanX, ventTopY, fanZ);
  // apunta a la escotilla: el frente del ventilador es +Z, asi que el yaw
  // necesario es atan2(dx, dz) hacia el centro de la boca (ventCX, 0).
  ventFanGroup.rotation.y = Math.atan2(ventCX - fanX, 0 - fanZ);
  scene.add(ventFanGroup);

  // --- mushbags con sustrato colonizado (micelio blanco) --------------
  // Reemplazan las esferas: bolsas de cultivo verticales paradas en el
  // piso interior, con micelio blanco visible a traves del plastico.
  // Columnas mas altas y angostas: silueta de bolsa de sustrato, no esfera.
  const bagSpecs = [
    { dx: -1.5, dz: -0.2, r: 0.42, len: 1.5 },
    { dx: 0.2, dz: 0.4, r: 0.46, len: 1.8 },
    { dx: 1.9, dz: -0.3, r: 0.4, len: 1.35 },
  ];
  const bags: BagRef[] = [];
  for (const spec of bagSpecs) {
    const mb = buildMushbag(spec.r, spec.len);
    const total = spec.len + spec.r * 2;
    mb.group.position.set(CH.cx + spec.dx, LIFT + total / 2, spec.dz);
    mb.group.rotation.y = Math.random() * Math.PI;
    scene.add(mb.group);
    bags.push(mb);
  }

  // --- humidificador ---
  const humBody = new THREE.Mesh(
    new THREE.CylinderGeometry(HUM.r, HUM.r * 1.05, HUM.h, 32),
    new THREE.MeshStandardMaterial({
      color: 0xf2f5f6,
      roughness: 0.35,
      transparent: true,
      opacity: 0.85,
    }),
  );
  humBody.position.set(HUM.x, HUM.h / 2, 0);
  scene.add(humBody);

  // Agua con leve emision cian (brilla apenas con el bloom).
  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(HUM.r * 0.86, HUM.r * 0.86, 1.3, 32),
    new THREE.MeshStandardMaterial({
      color: 0x4fd6cd,
      emissive: 0x1f9c93,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.5,
      roughness: 0.1,
    }),
  );
  water.position.set(HUM.x, 0.85, 0);
  scene.add(water);

  // Disco ultrasonico: anillo emisivo en la superficie del agua que
  // pulsa cuando el humidificador esta activo (se anima en main.ts).
  const mistDisc = new THREE.Mesh(
    new THREE.CircleGeometry(HUM.r * 0.5, 28),
    new THREE.MeshBasicMaterial({
      color: 0xaffff7,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  mistDisc.rotation.x = -Math.PI / 2;
  mistDisc.position.set(HUM.x, 1.51, 0);
  scene.add(mistDisc);

  const spout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.34, 0.5, 24),
    new THREE.MeshStandardMaterial({ color: 0xdfe6e8, roughness: 0.4 }),
  );
  spout.position.set(HUM.x, HUM.h + 0.2, 0);
  scene.add(spout);

  const humTag = makeTag("Humidificador 4L", {
    accent: "#4fd6cd",
    info: {
      rol: "Humidificador ultrasónico 4 L. Genera la niebla fría que se inyecta a la cámara.",
      getValor: () =>
        state.humidifierOn
          ? `Encendido · niebla ${Math.round(state.fogIntensity * 100)} %`
          : "Apagado",
    },
  });
  humTag.object.position.set(HUM.x + 0.3, HUM.h + 0.55, 0);
  scene.add(humTag.object);

  // --- manguera conductora de niebla (con codo de 90°) ---
  const inlet = new THREE.Vector3(INNER.x0 + 0.1, CH.h - 0.35 + LIFT, 0);
  // Sube en vertical desde el humidificador y gira ~90° para correr en
  // horizontal hasta la entrada de la cámara (el codo queda redondeado).
  const tubeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(HUM.x, HUM.h + 0.45, 0), // sale del humidificador, hacia arriba
    new THREE.Vector3(HUM.x, inlet.y - 0.45, 0), // tramo vertical
    new THREE.Vector3(HUM.x + 0.5, inlet.y, 0), // codo ~90°
    new THREE.Vector3(inlet.x - 0.8, inlet.y, 0), // tramo horizontal
    inlet.clone(), // entra al inlet
  ]);
  // Manguera corrugada opaca (plastico mate): los anillos vienen de la
  // textura (map + bump), sin glow. Abrazaderas metalicas en los extremos.
  const tubeTex = makeCorrugatedTexture();
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(tubeCurve, 96, 0.17, 12, false),
    new THREE.MeshStandardMaterial({
      color: 0xd3dadd,
      map: tubeTex,
      bumpMap: tubeTex,
      bumpScale: 0.6,
      roughness: 0.5, // mas pulido -> sheen metalico del trenzado
      metalness: 0.55,
      envMapIntensity: 1.1,
    }),
  );
  scene.add(tube);

  const clampMat = new THREE.MeshStandardMaterial({
    color: 0xb9c0c4,
    roughness: 0.3,
    metalness: 0.9,
  });
  for (const t of [0.015, 0.985]) {
    const cp = tubeCurve.getPoint(t);
    const tan = tubeCurve.getTangent(t);
    // collar/fitting metalico del racor en cada extremo de la manguera
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.2, 0.2, 0.16, 18),
      clampMat,
    );
    collar.position.copy(cp);
    collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
    scene.add(collar);
    // abrazadera (tornillo) sobre el collar
    const abraz = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.03, 8, 20), clampMat);
    abraz.position.copy(cp);
    abraz.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
    scene.add(abraz);
  }

  // --- boquilla de entrada: union creible entre manguera y pared ---------
  // La niebla ya nace en `inlet` (0.3 dentro de la pared); aca dibujamos el
  // pasamuros: la manguera atraviesa la pared y termina en una boquilla
  // conica que apunta al interior, justo donde brotan las particulas.
  const wallX = CH.cx - CH.w / 2; // cara interior izquierda de la camara
  const nozzleMat = new THREE.MeshStandardMaterial({
    color: 0xc8d0d3,
    roughness: 0.45,
    metalness: 0.4,
  });
  // brida/grommet de goma sobre la pared (pasamuros)
  const grommet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.08, 20),
    new THREE.MeshStandardMaterial({ color: 0x2a3034, roughness: 0.85 }),
  );
  grommet.rotation.z = Math.PI / 2; // eje a lo largo de X (atraviesa la pared)
  grommet.position.set(wallX, inlet.y, 0);
  scene.add(grommet);
  // boquilla conica: ancha en la pared, angosta en la punta (hacia +X interior)
  const nozzleLen = inlet.x - wallX; // tramo desde la pared hasta el inlet
  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.17, nozzleLen, 18, 1, true),
    nozzleMat,
  );
  nozzle.rotation.z = -Math.PI / 2; // base (radio mayor) hacia la pared
  nozzle.position.set(wallX + nozzleLen / 2, inlet.y, 0);
  scene.add(nozzle);
  // aro de la punta de la boquilla, alrededor del punto de emision
  const nozzleRim = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 18), nozzleMat);
  nozzleRim.rotation.y = Math.PI / 2; // plano del aro perpendicular a X
  nozzleRim.position.set(inlet.x, inlet.y, 0);
  scene.add(nozzleRim);

  // --- nubecita del difusor (se anima segun fogIntensity) ---
  const puff = new THREE.Mesh(
    new THREE.SphereGeometry(0.4, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xeafdfb, transparent: true, opacity: 0 }),
  );
  puff.position.set(HUM.x, HUM.h + 0.7, 0);
  scene.add(puff);

  // --- sensor DHT21 (pared FRONTAL +Z de la camara) -------------------
  // Va montado en el interior de la cara frontal; mira hacia adentro (-Z).
  const sensorZ = CH.d / 2 - 0.12;
  const sensorGroup = new THREE.Group();
  sensorGroup.position.set(CH.cx, 2.1 + LIFT, sensorZ);

  // cuerpo del modulo (delgado a lo largo de Z, contra la pared)
  const sensorBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.74, 0.16),
    new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.55, metalness: 0.2 }),
  );
  sensorGroup.add(sensorBody);

  // rejilla blanca del DHT21 (cara que mira al interior, hacia -z)
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.5, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xeef3f4, roughness: 0.8 }),
  );
  grille.position.z = -0.1;
  sensorGroup.add(grille);

  // LED de estado: emisivo, late con la lectura (animado en main.ts)
  const sensorLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0x5ee08a }),
  );
  sensorLed.position.set(0.12, 0.28, -0.08);
  sensorGroup.add(sensorLed);

  // etiqueta HTML anclada: nombre + lectura en vivo en una sola pildora
  // (evita el solapamiento que tenian el rotulo y el readout por separado)
  const sensorTag = makeTag("DHT21", {
    accent: "#5ee08a",
    value: true,
    info: {
      rol: "Sensor digital de temperatura y humedad relativa, montado mirando al interior de la cámara.",
      getValor: () =>
        `${state.temperature.toFixed(1)} °C · ${Math.round(state.humidity)} %RH`,
    },
  });
  sensorTag.object.position.set(0, 0.42, 0);
  sensorGroup.add(sensorTag.object);

  scene.add(sensorGroup);
  // --------------------------------------------------------------------

  // --- electronica sobre una bandeja junto a la camara -----------------
  // Bandeja acrilica oscura con separadores: ordena las placas (antes
  // estaban sueltas en el piso) y les da una sombra de contacto creible.
  // El Mega lee el DHT (cable de 3 hilos) y manda los datos a la Pi por USB.
  const trayPos = new THREE.Vector3(CH.cx, 0.21, CH.d / 2 + 2.0);
  const tray = new THREE.Mesh(
    new RoundedBoxGeometry(4.6, 0.1, 1.8, 2, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x12181d, roughness: 0.45, metalness: 0.25 }),
  );
  tray.position.copy(trayPos);
  tray.receiveShadow = true;
  scene.add(tray);
  const standMat = new THREE.MeshStandardMaterial({
    color: 0x2a3238,
    roughness: 0.5,
    metalness: 0.6,
  });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 12), standMat);
    st.position.set(trayPos.x + sx * 2.05, 0.08, trayPos.z + sz * 0.7);
    scene.add(st);
  }

  const ardPos = new THREE.Vector3(trayPos.x - 1.2, 0.26, trayPos.z);
  const piPos = new THREE.Vector3(trayPos.x + 1.25, 0.26, trayPos.z);

  const { group: arduino, led: ardLed } = buildArduino();
  arduino.position.copy(ardPos);
  arduino.rotation.y = -0.06;
  scene.add(arduino);
  const ardTag = makeTag("Arduino Mega", {
    accent: "#7fe6c8",
    info: {
      rol: "Lee el DHT21 y aplica la histéresis 85–92 % %RH para conmutar el relé del humidificador.",
      getValor: () => `Relé ${state.humidifierOn ? "ON" : "OFF"}`,
    },
  });
  ardTag.object.position.set(ardPos.x, ardPos.y + 0.22, ardPos.z);
  scene.add(ardTag.object);

  const { group: pi, led: piLed } = buildRaspberryPi();
  pi.position.copy(piPos);
  pi.rotation.y = 0.06;
  scene.add(pi);
  const piTag = makeTag("Raspberry Pi 5", {
    accent: "#9ad1ff",
    info: {
      rol: "Sirve el panel 3D y reenvía las lecturas del sensor por WebSocket (:8000).",
      getValor: () =>
        state.mode === "auto" ? "Modo simulación local" : "Lecturas en vivo / manual",
    },
  });
  piTag.object.position.set(piPos.x, piPos.y + 0.22, piPos.z);
  scene.add(piTag.object);

  // Puntos de conexion en coordenadas de mundo (respetan la rotacion).
  arduino.updateMatrixWorld(true);
  pi.updateMatrixWorld(true);
  const ardHeader = arduino.localToWorld(new THREE.Vector3(0.7, 0.14, 0.2));
  const ardUSB = arduino.localToWorld(new THREE.Vector3(-0.78, 0.13, 0.3));
  const piUSB = pi.localToWorld(new THREE.Vector3(0.62, 0.12, 0.22));

  // Cable DHT -> Arduino: 3 hilos (VCC rojo, DATA amarillo, GND negro).
  // Sale de la cara frontal junto al sensor y baja hasta el header.
  const dhtExit = new THREE.Vector3(CH.cx, 2.1 + LIFT - 0.1, CH.d / 2 + 0.05);
  const wires = [
    { dx: -0.05, color: 0xd23b3b }, // rojo (VCC)
    { dx: 0.0, color: 0xe8c84b }, // amarillo (DATA)
    { dx: 0.05, color: 0x141414 }, // negro (GND)
  ];
  for (const w of wires) {
    const pts = [
      new THREE.Vector3(dhtExit.x + w.dx, dhtExit.y, dhtExit.z),
      new THREE.Vector3(dhtExit.x + w.dx, dhtExit.y - 0.6, dhtExit.z + 0.5),
      new THREE.Vector3((dhtExit.x + ardHeader.x) / 2 + w.dx, 0.55, (dhtExit.z + ardHeader.z) / 2 + 0.25),
      new THREE.Vector3(ardHeader.x + w.dx, ardHeader.y, ardHeader.z),
    ];
    scene.add(makeCable(pts, 0.025, w.color));
  }

  // Cable USB: Arduino -> Raspberry Pi (negro). Sale por el extremo -X del
  // Mega y bordea la bandeja por delante, con descuelgue natural.
  const usbMid = new THREE.Vector3(
    (ardUSB.x + piUSB.x) / 2,
    0.16,
    trayPos.z + 1.25,
  );
  scene.add(makeCable([ardUSB, usbMid, piUSB], 0.05, 0x1c1f22));

  // --- rele + enchufe: cadena de potencia -----------------------------
  // El Arduino conmuta el rele (señal); el rele cierra/abre la red (220V)
  // que llega del ENCHUFE y alimenta el HUMIDIFICADOR y el VENTILADOR.
  //   enchufe --(red)--> rele --(carga)--> humidificador
  //                           \-(carga)--> ventilador
  //   arduino --(señal)--> rele
  // tablero donde se MONTAN el rele y el enchufe, apartado de la
  // electronica de control (van fijados juntos, no sueltos en el piso).
  const mountPos = new THREE.Vector3(trayPos.x + 0.4, 0.03, trayPos.z + 2.6);
  const mountBoard = new THREE.Mesh(
    new RoundedBoxGeometry(2.8, 0.08, 1.1, 2, 0.04),
    new THREE.MeshStandardMaterial({ color: 0x161b1f, roughness: 0.5, metalness: 0.3 }),
  );
  mountBoard.position.copy(mountPos);
  mountBoard.receiveShadow = true;
  scene.add(mountBoard);
  const mountTop = mountPos.y + 0.04;

  const relayUnit = buildRelay();
  const relayPos = new THREE.Vector3(mountPos.x - 0.85, mountTop, mountPos.z - 0.1);
  relayUnit.group.position.copy(relayPos);
  relayUnit.group.rotation.y = -0.2;
  scene.add(relayUnit.group);
  const relayLed = relayUnit.led;
  const relayTag = makeTag("Relé", {
    accent: "#ff8a5c",
    info: {
      rol: "Conmuta el humidificador y el ventilador (cargas de red) según la orden del Arduino.",
      getValor: () => (state.humidifierOn ? "Energizado · cargas ON" : "Abierto · cargas OFF"),
    },
  });
  relayTag.object.position.set(relayPos.x, 0.5, relayPos.z);
  scene.add(relayTag.object);

  const ench = buildEnchufe();
  const enchPos = new THREE.Vector3(mountPos.x + 0.85, mountTop, mountPos.z + 0.1);
  ench.group.position.copy(enchPos);
  ench.group.rotation.y = -0.7;
  scene.add(ench.group);
  const enchTag = makeTag("Enchufe 220V", {
    accent: "#e8c84b",
    info: {
      rol: "Toma de red. Alimenta el relé y, a través de él, el humidificador y el ventilador.",
      getValor: () => "Red 220 V",
    },
  });
  enchTag.object.position.set(enchPos.x, 0.85, enchPos.z);
  scene.add(enchTag.object);

  // puntos de conexion en mundo (respetan posicion/rotacion)
  relayUnit.group.updateMatrixWorld(true);
  ench.group.updateMatrixWorld(true);
  const relayMains = relayUnit.group.localToWorld(new THREE.Vector3(0.32, 0.18, -0.1));
  const relayCtrl = relayUnit.group.localToWorld(new THREE.Vector3(-0.05, 0.13, 0.26));
  const enchCable = ench.group.localToWorld(ench.cablePoint.clone());
  const ardCtrl = arduino.localToWorld(new THREE.Vector3(0.4, 0.14, -0.3));

  const MAINS = 0x202428; // cable de red (gris oscuro)
  // enchufe -> rele (entrada de red)
  scene.add(
    makeCable(
      [
        enchCable,
        new THREE.Vector3((enchCable.x + relayMains.x) / 2, 0.12, (enchCable.z + relayMains.z) / 2 + 0.25),
        relayMains,
      ],
      0.05,
      MAINS,
    ),
  );
  // rele -> humidificador (carga): corre por el frente del piso hasta el tanque
  scene.add(
    makeCable(
      [
        relayMains,
        new THREE.Vector3(0, 0.12, CH.d / 2 + 1.9),
        new THREE.Vector3(HUM.x + 1.5, 0.12, 1.1),
        new THREE.Vector3(HUM.x, 0.2, HUM.r * 0.55),
      ],
      0.05,
      MAINS,
    ),
  );
  // rele -> ventilador (carga): el cable queda PEGADO a la pared derecha de
  // la caja (a 0.12 de la cara, sin atravesarla) y sube por ella hasta la
  // tapa. Llega por el frente (despejado de la cama) y recien sobre el techo
  // se mete hacia el ventilador.
  const fanWallX = CH.cx + CH.w / 2 + 0.12; // apenas por fuera de la cara derecha (5.85)
  const yFloor = 0.09; // centro del cable apoyado en el piso (radio 0.045 -> base ~0.045)
  const boardEdgeX = mountPos.x + 1.5; // apenas pasando el borde derecho del tablero
  // sale del rele por encima del tablero (top ~0.07); no baja al piso hasta
  // pasar el borde del tablero, asi no se mete por debajo de el.
  const relayFanExit = relayUnit.group.localToWorld(new THREE.Vector3(0.36, 0.07, 0.18));
  scene.add(
    makeCable(
      [
        relayFanExit,
        new THREE.Vector3(boardEdgeX, 0.13, relayFanExit.z - 0.1), // al borde del tablero, aun elevado
        new THREE.Vector3(fanWallX, yFloor, mountPos.z - 0.3), // ya fuera del tablero, baja al piso
        new THREE.Vector3(fanWallX, yFloor, CH.d / 2 + 0.45), // esquina frontal-derecha (delante de la cama)
        new THREE.Vector3(fanWallX, 1.4, CH.d / 2 - 0.4), // ya pegado a la pared, subiendo
        new THREE.Vector3(fanWallX, 3.0, 0.0), // sigue pegado a la pared, hacia el medio
        new THREE.Vector3(fanWallX, ventTopY + 0.13, fanZ), // por encima del borde superior
        new THREE.Vector3(fanX + 0.5, ventTopY + 0.07, fanZ - 0.45), // sobre la tapa hacia el ventilador
        new THREE.Vector3(fanX + 0.28, ventTopY + 0.06, fanZ - 0.28), // base del ventilador
      ],
      0.045,
      MAINS,
    ),
  );
  // arduino -> rele (señal de control): par fino (IN azul + GND negro)
  for (const w of [{ dx: -0.03, color: 0x2b6cff }, { dx: 0.03, color: 0x141414 }]) {
    scene.add(
      makeCable(
        [
          new THREE.Vector3(ardCtrl.x + w.dx, ardCtrl.y, ardCtrl.z),
          new THREE.Vector3((ardCtrl.x + relayCtrl.x) / 2 + w.dx, 0.35, (ardCtrl.z + relayCtrl.z) / 2),
          new THREE.Vector3(relayCtrl.x + w.dx, relayCtrl.y, relayCtrl.z),
        ],
        0.022,
        w.color,
      ),
    );
  }
  // --------------------------------------------------------------------

  // Sombras: proyectan solo los objetos opacos (no el tupper translucido,
  // la tapa, la cinta ni las particulas). La cama tambien recibe sombra.
  bedBody.receiveShadow = true;
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && o !== floor) {
      const mat = m.material as THREE.Material;
      if (!Array.isArray(mat) && !mat.transparent) m.castShadow = true;
    }
  });

  const target = new THREE.Vector3(CH.cx - 1, 1.5 + LIFT, 0);

  return {
    scene,
    camera,
    renderer,
    vent,
    ventFan,
    warmLight,
    puff,
    inlet,
    target,
    sensorLed,
    mistDisc,
    coldLight,
    bedPanel,
    statusLeds: [ardLed, piLed],
    relayLed,
    bags,
    sensorPos: sensorGroup.position.clone(),
    mistVol,
    droplets,
    dropletsMax: DROP_MAX,
    sensorValueEl: sensorTag.valueEl!,
  };
}
