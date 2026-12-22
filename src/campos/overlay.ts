// ===================================================================
//  overlay.ts  —  VISUALIZACION DE LOS CAMPOS (capa de UI)
//  Traduce la matematica (campos, gradiente, flujo, criticos) a objetos
//  Three.js. Es lo UNICO de esta carpeta que importa three; los modelos
//  matematicos quedan independientes de la visualizacion.
//
//  Plano VERTICAL: la grilla (x,y in [0,2]) se mapea a XY del mundo:
//    x -> eje X,  y(grilla) -> eje Y (ALTURA).
//  Incluye: mapa de calor, flechas de gradiente y flujo, etiquetas con
//  los valores de los sensores, particulas que fluyen y zonas criticas.
// ===================================================================

import * as THREE from "three";
import type { CampoEscalar } from "./campoEscalar";
import type { CampoVectorial } from "./campoVectorial";
import { evaluarGradiente } from "./gradiente";
import { normalizar, type Vec2 } from "./vec2";
import { describirZona, type Sensor } from "./sensores";
import { makeTextSprite } from "./etiquetas";

export interface RegionMaqueta {
  cx: number;
  z: number;
  sizeX: number;
  sizeY: number;
  baseY: number;
}

export interface CamposOverlayOpts {
  region: RegionMaqueta;
  campo: CampoEscalar;
  sensores: Sensor[];
  esCritico: (valor: number) => boolean;
  rampa: (v: number) => [number, number, number];
  flujo: CampoVectorial;
  colorGradiente: number;
  colorFlujo: number;
  sufijo: string; // "°C" o "%" para las etiquetas numericas
  etiqueta: string;
}

export function rampaTemperatura(t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, (t - 24) / 12));
  return rampa4(k, [
    [40, 90, 200],
    [40, 200, 200],
    [235, 220, 60],
    [230, 60, 40],
  ]);
}

export function rampaHumedad(h: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, (h - 80) / 12));
  return rampa4(k, [
    [230, 150, 40],
    [220, 210, 90],
    [80, 200, 200],
    [60, 150, 230],
  ]);
}

function rampa4(k: number, c: [number, number, number][]): [number, number, number] {
  const n = c.length - 1;
  const seg = Math.min(n - 1, Math.floor(k * n));
  const f = k * n - seg;
  const a = c[seg];
  const b = c[seg + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

interface Particula2D {
  x: number;
  y: number;
  vida: number;
}

export class CamposOverlay {
  readonly group = new THREE.Group();
  private fans: THREE.Object3D[] = [];
  private flowArrows: { arrow: THREE.ArrowHelper; baseLen: number }[] = [];
  private tiempo = 0;

  private readonly NP = 170;
  private parts: Particula2D[] = [];
  private partPos!: Float32Array;
  private partGeo!: THREE.BufferGeometry;

  constructor(private readonly o: CamposOverlayOpts) {
    this.group.visible = false;
    this.buildHeatmap();
    this.buildGradientArrows();
    this.buildFlowArrows();
    this.buildLabels();
    this.buildCriticos();
    this.buildParticulas();
  }

  private toWorld(gx: number, gy: number): THREE.Vector3 {
    const { cx, z, sizeX, sizeY, baseY } = this.o.region;
    return new THREE.Vector3(cx + (gx / 2 - 0.5) * sizeX, baseY + (gy / 2) * sizeY, z);
  }

  private buildHeatmap(): void {
    const N = 64;
    const cv = document.createElement("canvas");
    cv.width = cv.height = N;
    const g = cv.getContext("2d")!;
    const img = g.createImageData(N, N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const gx = (i / (N - 1)) * 2;
        const gy = (1 - j / (N - 1)) * 2; // fila 0 (arriba) = gy=2 (zona caliente)
        const [r, gg, b] = this.o.rampa(this.o.campo.evaluar(gx, gy));
        const idx = (j * N + i) * 4;
        img.data[idx] = r;
        img.data[idx + 1] = gg;
        img.data[idx + 2] = b;
        img.data[idx + 3] = 200;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;

    const { cx, z, sizeX, sizeY, baseY } = this.o.region;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(sizeX, sizeY),
      new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    plane.position.set(cx, baseY + sizeY / 2, z);
    this.group.add(plane);
  }

  private buildGradientArrows(): void {
    for (let gy = 0; gy <= 2; gy++) {
      for (let gx = 0; gx <= 2; gx++) {
        const grad = evaluarGradiente(this.o.campo, gx, gy);
        const dir = new THREE.Vector3(grad.direccion.x, grad.direccion.y, 0);
        if (dir.lengthSq() < 1e-9) continue;
        dir.normalize();
        const origin = this.toWorld(gx, gy).add(new THREE.Vector3(0, 0, 0.03));
        const len = 0.18 + grad.magnitud * 0.16;
        this.group.add(
          new THREE.ArrowHelper(dir, origin, len, this.o.colorGradiente, len * 0.4, len * 0.28),
        );
      }
    }
  }

  private buildFlowArrows(): void {
    for (let gy = 0; gy <= 2; gy++) {
      for (let gx = 0; gx <= 2; gx++) {
        const u = normalizar(this.o.flujo.evaluar(gx, gy));
        const dir = new THREE.Vector3(u.x, u.y, 0);
        if (dir.lengthSq() < 1e-9) continue;
        dir.normalize();
        const origin = this.toWorld(gx, gy).add(new THREE.Vector3(0, 0, 0.06));
        const baseLen = 0.42;
        const arrow = new THREE.ArrowHelper(dir, origin, baseLen, this.o.colorFlujo, 0.15, 0.11);
        this.group.add(arrow);
        this.flowArrows.push({ arrow, baseLen });
      }
    }
  }

  // Etiquetas con el valor medido en cada sensor + |∇| del campo.
  private buildLabels(): void {
    for (const s of this.o.sensores) {
      const grad = evaluarGradiente(this.o.campo, s.x, s.y);
      const critico = this.o.esCritico(s.valor);
      const label = makeTextSprite(
        [`${s.id}: ${s.valor}${this.o.sufijo}`, `|∇| ${grad.magnitud.toFixed(2)}`],
        critico ? "#ff7d72" : "#cfe7ea",
        0.34,
      );
      label.position.copy(this.toWorld(s.x, s.y)).add(new THREE.Vector3(0, 0, 0.12));
      this.group.add(label);
    }
  }

  private buildCriticos(): void {
    const criticos = this.o.sensores.filter((s) => this.o.esCritico(s.valor));
    console.log(
      `[campos:${this.o.etiqueta}] Criticos: ${criticos
        .map((s) => `${s.id}(${s.valor})`)
        .join(", ")} -> ${describirZona(criticos)}`,
    );

    for (const s of criticos) {
      const p = this.toWorld(s.x, s.y);
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 16, 16),
        new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
      );
      marker.position.copy(p).add(new THREE.Vector3(0, 0, 0.05));
      this.group.add(marker);

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.17, 0.23, 24),
        new THREE.MeshBasicMaterial({
          color: 0xff3b30,
          transparent: true,
          opacity: 0.6,
          side: THREE.DoubleSide,
        }),
      );
      ring.position.copy(p).add(new THREE.Vector3(0, 0, 0.03));
      this.group.add(ring);

      const fan = this.buildFan();
      fan.position.copy(p).add(new THREE.Vector3(0, 0, 0.5));
      this.group.add(fan);
      this.fans.push(fan);
    }
  }

  // --- particulas que fluyen siguiendo el campo de flujo (en el plano) ---
  private buildParticulas(): void {
    this.partPos = new Float32Array(this.NP * 3);
    for (let i = 0; i < this.NP; i++) this.parts.push(this.nacer());
    this.sincronizar();
    this.partGeo = new THREE.BufferGeometry();
    this.partGeo.setAttribute("position", new THREE.BufferAttribute(this.partPos, 3));
    const pts = new THREE.Points(
      this.partGeo,
      new THREE.PointsMaterial({
        size: 0.13,
        map: spriteTex(),
        color: this.o.colorFlujo,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
    this.group.add(pts);
  }

  private nacer(): Particula2D {
    return { x: Math.random() * 2, y: Math.random() * 2, vida: 1.5 + Math.random() * 2.5 };
  }

  private sincronizar(): void {
    for (let i = 0; i < this.NP; i++) {
      const w = this.toWorld(this.parts[i].x, this.parts[i].y);
      this.partPos[i * 3] = w.x;
      this.partPos[i * 3 + 1] = w.y;
      this.partPos[i * 3 + 2] = w.z + 0.05;
    }
  }

  private buildFan(): THREE.Group {
    const fan = new THREE.Group();
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.05, 12),
      new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.5 }),
    );
    hub.rotation.x = Math.PI / 2;
    fan.add(hub);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0x9ad1ff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.08), bladeMat);
      blade.position.x = 0.12;
      const pivot = new THREE.Group();
      pivot.rotation.z = (i * Math.PI) / 2;
      pivot.add(blade);
      fan.add(pivot);
    }
    return fan;
  }

  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  /** Advecta particulas, gira ventiladores y "respira" el flujo. */
  update(dt: number): void {
    if (!this.group.visible) return;
    this.tiempo += dt;

    for (let i = 0; i < this.NP; i++) {
      const p = this.parts[i];
      const f: Vec2 = this.o.flujo.evaluar(p.x, p.y);
      p.x += f.x * dt * 0.5;
      p.y += f.y * dt * 0.5;
      p.vida -= dt;
      if (p.vida <= 0 || p.x < 0 || p.x > 2 || p.y < 0 || p.y > 2) this.parts[i] = this.nacer();
    }
    this.sincronizar();
    this.partGeo.attributes.position.needsUpdate = true;

    for (const fan of this.fans) fan.rotation.z = this.tiempo * 6;
    const pulse = 0.85 + 0.15 * Math.sin(this.tiempo * 2);
    for (const { arrow, baseLen } of this.flowArrows) arrow.setLength(baseLen * pulse, 0.15, 0.11);
  }
}

/** Textura suave para las particulas. */
function spriteTex(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}
