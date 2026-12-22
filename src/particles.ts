// ===================================================================
//  particles.ts  —  FLUJOS
//  Niebla: entra por la manguera y BAJA (aire frio mas denso),
//  se acumula en el fondo. Su color mapea la temperatura.
//  Aire: conveccion, sube por el lado tibio y sale por la compuerta.
// ===================================================================

import * as THREE from "three";
import { INNER, CH, BED } from "./scene";
import { state } from "./state";

// Huella de la cama calefactora (centrada en la caja). El calor solo nace
// dentro de esta zona: la mat es mas chica que la base de la caja.
const BED_X0 = CH.cx - BED.w / 2;
const BED_X1 = CH.cx + BED.w / 2;
const BED_Z0 = CH.cz - BED.d / 2;
const BED_Z1 = CH.cz + BED.d / 2;

const COLD = new THREE.Color(0x4fd6cd);
const WARM = new THREE.Color(0xff9f43);
const HOT = new THREE.Color(0xff4d2e); // calor intenso (cama muy caliente)

// El calor nace en el tope de la cama calefactora (debajo de la caja) y sube
// atravesando el hueco de las patitas hacia el interior.
const CALOR_BASE_Y = 0.12;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/** 0..1 segun temperatura: 16°C sin calor -> 26°C calor pleno. */
function heatLevel(t: number): number {
  return clamp01((t - 16) / 10);
}

/** Color de la niebla segun temperatura: 10°C frio -> 26°C calido. */
function tempColor(t: number): THREE.Color {
  const k = Math.max(0, Math.min(1, (t - 10) / 16));
  return COLD.clone().lerp(WARM, k);
}

/** Textura suave radial para que las particulas se vean como niebla. */
function softTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.4, "rgba(255,255,255,0.55)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

interface FogParticle {
  life: number;
  max: number;
  vx: number;
  vy: number;
  vz: number;
}

export class Flows {
  private inlet: THREE.Vector3;
  private sprite: THREE.CanvasTexture;

  // niebla
  private readonly N = 1400;
  private fogPos: Float32Array;
  private fogCol: Float32Array;
  private fog: FogParticle[] = [];
  private fogGeo: THREE.BufferGeometry;
  private spawnAcc = 0;

  // aire
  private readonly AN = 120;
  private airPos: Float32Array;
  private air: { a: number; r: number; y: number; sp: number }[] = [];
  private airGeo: THREE.BufferGeometry;

  // calor (sube desde la cama calefactora hacia la caja)
  private readonly HN = 460;
  private heatPos: Float32Array;
  private heatCol: Float32Array;
  private heat: { x: number; z: number; y: number; sp: number; ph: number }[] = [];
  private heatGeo: THREE.BufferGeometry;
  private heatMat: THREE.PointsMaterial;

  constructor(scene: THREE.Scene, inlet: THREE.Vector3) {
    this.inlet = inlet;
    this.sprite = softTexture();

    // --- niebla ---
    this.fogPos = new Float32Array(this.N * 3);
    this.fogCol = new Float32Array(this.N * 3);
    for (let i = 0; i < this.N; i++) {
      this.fog.push({ life: 0, max: 1, vx: 0, vy: 0, vz: 0 });
      this.fogPos[i * 3 + 1] = -50; // fuera de vista hasta nacer
    }
    this.fogGeo = new THREE.BufferGeometry();
    this.fogGeo.setAttribute("position", new THREE.BufferAttribute(this.fogPos, 3));
    this.fogGeo.setAttribute("color", new THREE.BufferAttribute(this.fogCol, 3));
    const fogPts = new THREE.Points(
      this.fogGeo,
      new THREE.PointsMaterial({
        size: 0.52,
        map: this.sprite,
        vertexColors: true,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
    scene.add(fogPts);

    // --- aire ---
    this.airPos = new Float32Array(this.AN * 3);
    for (let i = 0; i < this.AN; i++) {
      this.air.push({
        a: Math.random() * Math.PI * 2,
        r: 0.6 + Math.random() * 1.0,
        y: Math.random() * CH.h,
        sp: 0.3 + Math.random() * 0.4,
      });
    }
    this.airGeo = new THREE.BufferGeometry();
    this.airGeo.setAttribute("position", new THREE.BufferAttribute(this.airPos, 3));
    const airPts = new THREE.Points(
      this.airGeo,
      new THREE.PointsMaterial({
        size: 0.16,
        map: this.sprite,
        color: 0xbfeef0,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    scene.add(airPts);

    // --- calor: columnas tibias que suben de la cama hacia la caja ---
    // Color por particula (vertexColors): brillante junto a la cama y se
    // apaga al subir, para que se lea claro el sentido del flujo.
    this.heatPos = new Float32Array(this.HN * 3);
    this.heatCol = new Float32Array(this.HN * 3);
    for (let i = 0; i < this.HN; i++) {
      this.heat.push({
        x: BED_X0 + Math.random() * (BED_X1 - BED_X0),
        z: BED_Z0 + Math.random() * (BED_Z1 - BED_Z0),
        y: CALOR_BASE_Y + Math.random() * (INNER.y1 - CALOR_BASE_Y),
        sp: 0.55 + Math.random() * 0.6,
        ph: Math.random() * Math.PI * 2, // fase del bamboleo lateral
      });
    }
    this.heatGeo = new THREE.BufferGeometry();
    this.heatGeo.setAttribute("position", new THREE.BufferAttribute(this.heatPos, 3));
    this.heatGeo.setAttribute("color", new THREE.BufferAttribute(this.heatCol, 3));
    this.heatMat = new THREE.PointsMaterial({
      size: 0.34,
      map: this.sprite,
      vertexColors: true,
      transparent: true,
      opacity: 0, // arranca invisible; sube con la temperatura
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    scene.add(new THREE.Points(this.heatGeo, this.heatMat));
  }

  update(dt: number): void {
    this.spawnFog(dt);
    this.stepFog(dt);
    this.stepAir(dt);
    this.stepHeat(dt);
  }

  private spawnFog(dt: number): void {
    const rate = state.fogIntensity * 700; // particulas/seg
    this.spawnAcc += rate * dt;
    let toSpawn = Math.floor(this.spawnAcc);
    this.spawnAcc -= toSpawn;
    const c = tempColor(state.temperature);
    for (let i = 0; i < this.N && toSpawn > 0; i++) {
      if (this.fog[i].life > 0) continue;
      this.fog[i].life = this.fog[i].max = 3.5 + Math.random() * 3;
      this.fogPos[i * 3] = this.inlet.x + (Math.random() - 0.5) * 0.3;
      this.fogPos[i * 3 + 1] = this.inlet.y + (Math.random() - 0.5) * 0.2;
      this.fogPos[i * 3 + 2] = this.inlet.z + (Math.random() - 0.5) * 0.4;
      this.fog[i].vx = 0.25 + Math.random() * 0.35;
      this.fog[i].vy = -0.15 - Math.random() * 0.15; // aire frio denso baja
      this.fog[i].vz = (Math.random() - 0.5) * 0.25;
      this.fogCol[i * 3] = c.r;
      this.fogCol[i * 3 + 1] = c.g;
      this.fogCol[i * 3 + 2] = c.b;
      toSpawn--;
    }
  }

  private stepFog(dt: number): void {
    const c = tempColor(state.temperature);
    for (let i = 0; i < this.N; i++) {
      const p = this.fog[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      let x = this.fogPos[i * 3];
      let y = this.fogPos[i * 3 + 1];
      let z = this.fogPos[i * 3 + 2];

      p.vy -= 0.45 * dt; // gravedad del aire frio
      if (y <= INNER.y0 + 0.1) {
        y = INNER.y0 + 0.1;
        p.vy = 0;
        p.vx *= 0.96; // se acumula y se desliza por el fondo
      }
      if (x < INNER.x0) {
        x = INNER.x0;
        p.vx = Math.abs(p.vx) * 0.4;
      }
      if (x > INNER.x1) {
        x = INNER.x1;
        p.vx = -Math.abs(p.vx) * 0.4;
      }
      if (z < INNER.z0 || z > INNER.z1) p.vz *= -0.5;

      x += p.vx * dt;
      y += p.vy * dt;
      z += p.vz * dt;
      this.fogPos[i * 3] = x;
      this.fogPos[i * 3 + 1] = y;
      this.fogPos[i * 3 + 2] = z;

      // deriva el color hacia la temperatura actual
      this.fogCol[i * 3] += (c.r - this.fogCol[i * 3]) * dt;
      this.fogCol[i * 3 + 1] += (c.g - this.fogCol[i * 3 + 1]) * dt;
      this.fogCol[i * 3 + 2] += (c.b - this.fogCol[i * 3 + 2]) * dt;

      if (p.life <= 0) this.fogPos[i * 3 + 1] = -50; // muere -> fuera de vista
    }
    this.fogGeo.attributes.position.needsUpdate = true;
    this.fogGeo.attributes.color.needsUpdate = true;
  }

  private stepAir(dt: number): void {
    for (let i = 0; i < this.AN; i++) {
      const p = this.air[i];
      p.a += p.sp * dt;
      p.y += p.sp * 0.5 * dt; // aire tibio sube
      if (p.y > CH.h) p.y = INNER.y0;
      this.airPos[i * 3] = CH.cx + 1.3 + Math.cos(p.a) * p.r;
      this.airPos[i * 3 + 1] = p.y;
      this.airPos[i * 3 + 2] = Math.sin(p.a) * p.r;
    }
    this.airGeo.attributes.position.needsUpdate = true;
  }

  private stepHeat(dt: number): void {
    const hl = heatLevel(state.temperature);

    // visibilidad escala con la temperatura, con un piso para que el flujo
    // se vea claro incluso a temperatura media. Sin calor (hl=0), invisible.
    this.heatMat.opacity = hl > 0.02 ? 0.35 + 0.55 * hl : 0;

    // color base: tibio (ambar) -> caliente (rojo) segun la temperatura.
    const base = WARM.clone().lerp(HOT, hl);
    const span = INNER.y1 - CALOR_BASE_Y;

    for (let i = 0; i < this.HN; i++) {
      const p = this.heat[i];
      // sube mas rapido cuanto mas caliente la cama
      p.y += p.sp * (0.5 + hl) * dt;
      if (p.y > INNER.y1) {
        // vuelve a nacer sobre la cama calefactora (zona central), no en todo el piso
        p.y = CALOR_BASE_Y;
        p.x = BED_X0 + Math.random() * (BED_X1 - BED_X0);
        p.z = BED_Z0 + Math.random() * (BED_Z1 - BED_Z0);
      }
      // bamboleo lateral suave (conveccion); se abre mas al subir
      const t01 = (p.y - CALOR_BASE_Y) / span;
      const wob = Math.sin(p.y * 2 + p.ph) * (0.1 + 0.18 * t01);
      this.heatPos[i * 3] = p.x + wob;
      this.heatPos[i * 3 + 1] = p.y;
      this.heatPos[i * 3 + 2] = p.z + wob * 0.6;

      // degradado vertical: intenso junto a la cama, se apaga arriba.
      const bright = 1.15 - 1.0 * t01;
      this.heatCol[i * 3] = base.r * bright;
      this.heatCol[i * 3 + 1] = base.g * bright;
      this.heatCol[i * 3 + 2] = base.b * bright;
    }
    this.heatGeo.attributes.position.needsUpdate = true;
    this.heatGeo.attributes.color.needsUpdate = true;
  }
}
