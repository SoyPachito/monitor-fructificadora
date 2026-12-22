// ===================================================================
//  overlay3D.ts  —  VISUALIZACION 3D DE LOS CAMPOS VECTORIALES
//  Dibuja, en una grilla volumetrica (n x n x n) dentro de la camara:
//   - el campo de FLUJO de aire (helicoidal) como flechas cian,
//   - el GRADIENTE termico 3D como flechas ambar (hacia mas calor),
//   - las ZONAS CRITICAS (T >= umbral) como marcadores rojos,
//   - PARTICULAS que fluyen advectadas por el campo (animacion),
//   - ETIQUETAS numericas (T y |F|) en cada nodo.
//  Solo este archivo importa three; la matematica 3D queda aparte.
// ===================================================================

import * as THREE from "three";
import type { CampoEscalar3D, CampoVectorial3D } from "./campo3D";
import { evaluarGradiente3D } from "./campo3D";
import { magnitud3, normalizar3, type Vec3 } from "./vec3";
import { makeTextSprite } from "./etiquetas";

export interface Region3D {
  cx: number; // centro X
  cz: number; // centro Z
  baseY: number; // altura del piso del volumen (la cama)
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

export interface Overlay3DOpts {
  region: Region3D;
  campo: CampoEscalar3D; // para gradiente y criticos
  flujo: CampoVectorial3D; // campo vectorial de aire
  umbralCritico: number; // T >= umbral -> zona critica
  n?: number; // nodos por eje (default 3)
}

interface ParticulaFlujo {
  g: Vec3; // posicion en coordenadas de grilla [0,2]^3
  vida: number;
}

export class CamposOverlay3D {
  readonly group = new THREE.Group();
  private flowArrows: { arrow: THREE.ArrowHelper; baseLen: number }[] = [];
  private criticos: THREE.Mesh[] = [];
  private readonly n: number;
  private tiempo = 0;

  // particulas advectadas por el campo de flujo
  private readonly NP = 260;
  private parts: ParticulaFlujo[] = [];
  private partPos!: Float32Array;
  private partGeo!: THREE.BufferGeometry;

  constructor(private readonly o: Overlay3DOpts) {
    this.n = o.n ?? 3;
    this.group.visible = false;
    this.buildGrid();
    this.buildParticulas();
  }

  private grid(idx: number): number {
    return this.n === 1 ? 1 : (idx / (this.n - 1)) * 2;
  }

  /** Coordenada de grilla [0,2]^3 -> mundo (x ancho, y alto, z fondo). */
  private toWorld(gx: number, gy: number, gz: number): THREE.Vector3 {
    const { cx, cz, baseY, sizeX, sizeY, sizeZ } = this.o.region;
    return new THREE.Vector3(
      cx + (gx / 2 - 0.5) * sizeX,
      baseY + (gy / 2) * sizeY,
      cz + (gz / 2 - 0.5) * sizeZ,
    );
  }

  private buildGrid(): void {
    for (let i = 0; i < this.n; i++) {
      for (let j = 0; j < this.n; j++) {
        for (let k = 0; k < this.n; k++) {
          const gx = this.grid(i);
          const gy = this.grid(j);
          const gz = this.grid(k);
          const origin = this.toWorld(gx, gy, gz);

          // --- flujo de aire (helicoidal) ---
          const fv = this.o.flujo.evaluar(gx, gy, gz);
          const f = normalizar3(fv);
          const dirF = new THREE.Vector3(f.x, f.y, f.z);
          if (dirF.lengthSq() > 1e-9) {
            dirF.normalize();
            const baseLen = 0.5;
            const arrow = new THREE.ArrowHelper(dirF, origin, baseLen, 0x4fd6cd, 0.16, 0.12);
            this.group.add(arrow);
            this.flowArrows.push({ arrow, baseLen });
          }

          // --- gradiente termico 3D (hacia mas calor) ---
          const g = evaluarGradiente3D(this.o.campo, gx, gy, gz);
          const gu = normalizar3(g);
          const dirG = new THREE.Vector3(gu.x, gu.y, gu.z);
          const magG = magnitud3(g);
          if (dirG.lengthSq() > 1e-9) {
            dirG.normalize();
            const len = 0.22 + Math.min(magG, 6) * 0.05;
            this.group.add(
              new THREE.ArrowHelper(dirG, origin, len, 0xff7a3c, len * 0.4, len * 0.26),
            );
          }

          // --- etiqueta numerica del nodo: T y |F| ---
          const T = this.o.campo.evaluar(gx, gy, gz);
          const critico = T >= this.o.umbralCritico;
          const label = makeTextSprite(
            [`T ${T.toFixed(1)}°`, `|F| ${magnitud3(fv).toFixed(2)}`],
            critico ? "#ff7d72" : "#bfeff0",
            0.34,
          );
          label.position.copy(origin).add(new THREE.Vector3(0, 0.16, 0));
          this.group.add(label);

          // --- zona critica (T >= umbral) ---
          if (critico) {
            const marker = new THREE.Mesh(
              new THREE.SphereGeometry(0.1, 14, 14),
              new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.85 }),
            );
            marker.position.copy(origin);
            this.group.add(marker);
            this.criticos.push(marker);
          }
        }
      }
    }
  }

  // --- particulas que fluyen siguiendo el campo de flujo ---------------
  private buildParticulas(): void {
    this.partPos = new Float32Array(this.NP * 3);
    for (let i = 0; i < this.NP; i++) this.parts.push(this.nacer());
    this.sincronizar();
    this.partGeo = new THREE.BufferGeometry();
    this.partGeo.setAttribute("position", new THREE.BufferAttribute(this.partPos, 3));
    const tex = this.sprite();
    const pts = new THREE.Points(
      this.partGeo,
      new THREE.PointsMaterial({
        size: 0.16,
        map: tex,
        color: 0x9fffff,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        sizeAttenuation: true,
      }),
    );
    this.group.add(pts);
  }

  private nacer(): ParticulaFlujo {
    return {
      g: { x: Math.random() * 2, y: Math.random() * 2, z: Math.random() * 2 },
      vida: 1.5 + Math.random() * 2.5,
    };
  }

  private sincronizar(): void {
    for (let i = 0; i < this.NP; i++) {
      const w = this.toWorld(this.parts[i].g.x, this.parts[i].g.y, this.parts[i].g.z);
      this.partPos[i * 3] = w.x;
      this.partPos[i * 3 + 1] = w.y;
      this.partPos[i * 3 + 2] = w.z;
    }
  }

  private sprite(): THREE.CanvasTexture {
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

  setVisible(v: boolean): void {
    this.group.visible = v;
  }

  /** Avanza particulas (advectadas por F), "respira" flechas y late criticos. */
  update(dt: number): void {
    if (!this.group.visible) return;
    this.tiempo += dt;

    // advecccion: cada particula se mueve segun el campo de flujo en su punto
    for (let i = 0; i < this.NP; i++) {
      const p = this.parts[i];
      const f = this.o.flujo.evaluar(p.g.x, p.g.y, p.g.z);
      p.g.x += f.x * dt * 0.5;
      p.g.y += f.y * dt * 0.5;
      p.g.z += f.z * dt * 0.5;
      p.vida -= dt;
      const fuera =
        p.g.x < 0 || p.g.x > 2 || p.g.y < 0 || p.g.y > 2 || p.g.z < 0 || p.g.z > 2;
      if (p.vida <= 0 || fuera) this.parts[i] = this.nacer();
    }
    this.sincronizar();
    this.partGeo.attributes.position.needsUpdate = true;

    const pulse = 0.85 + 0.15 * Math.sin(this.tiempo * 2);
    for (const { arrow, baseLen } of this.flowArrows) arrow.setLength(baseLen * pulse, 0.16, 0.12);
    const blink = 0.9 + 0.4 * (0.5 + 0.5 * Math.sin(this.tiempo * 4));
    for (const m of this.criticos) m.scale.setScalar(blink);
  }
}
