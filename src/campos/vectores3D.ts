// ===================================================================
//  vectores3D.ts  —  CAPA DE VECTORES SOBRE EL VOLUMEN
//  Rejilla de flechas 3D que se dibuja ENCIMA del gas volumetrico para
//  leer la DIRECCION del campo. A diferencia de overlay3D, no trae
//  esferas ni etiquetas (eso ya lo cubre el volumen): solo flechas
//  limpias, con un campo distinto por modo y coherente con la fisica:
//
//   - "calor"   : el calor sube desde la cama (abajo) hacia el techo.
//   - "aire"    : conveccion helicoidal + chorro que ENTRA por la
//                 compuerta cuando se abre (ctx.ventOpen).
//   - "humedad" : la niebla NACE en la boca del humidificador (inlet),
//                 se derrama hacia adentro y cae (aire frio mas denso).
//
//  El contexto (ventOpen, fog, heat) llega por frame desde main.ts, asi
//  los chorros de entrada/fuente reaccionan al estado real.
// ===================================================================

import * as THREE from "three";
import { magnitud3, normalizar3, type Vec3 } from "./vec3";
import { ModeloTemperaturaMat, evaluarGradiente3D } from "./campo3D";
import { ModeloHumedadAjustado } from "./campoEscalar";

/** Valores estimados del campo en un punto, para mostrar al seleccionar. */
export interface ValoresPunto {
  titulo: string;
  accent: string;
  lineas: string[];
  wolframExpr: string; // expresion del MISMO modelo fisico del popover, para Wolfram
  punto: Vec3; // coords de grilla [0,2]^3 del nodo seleccionado
}

export type ModoVectores = "none" | "calor" | "aire" | "humedad" | "resultante";

export interface RegionVectores {
  cx: number;
  cz: number;
  baseY: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

/** Estado fisico que modula los chorros de entrada y la fuente de niebla. */
export interface ContextoVectores {
  ventOpen: number; // 0..1 apertura de la compuerta
  fog: number; // 0..1 intensidad del humidificador
  heat: number; // 0..1 nivel de calor de la cama
  relay: number; // 0..1 rele (ventilador + humidificador): empuja el aire de entrada
}

const COLOR: Record<Exclude<ModoVectores, "none">, number> = {
  calor: 0xff8a3c,
  aire: 0x9ad1ff,
  humedad: 0x4fd6cd,
  resultante: 0xc792ea,
};

interface Nodo {
  g: Vec3;
  arrow: THREE.ArrowHelper;
  pick: THREE.Mesh; // esfera invisible para el raycast
}

export class CamposVectores3D {
  readonly group = new THREE.Group();
  private readonly n = 4; // nodos por eje -> n^3 flechas
  private nodos: Nodo[] = [];
  private pickables: THREE.Mesh[] = [];
  private modo: ModoVectores = "none";
  private tiempo = 0;
  // ultimo contexto fisico recibido (para calcular valores en vivo al hacer clic)
  private ctx: ContextoVectores = { ventOpen: 0, fog: 0, heat: 0, relay: 0 };

  // modelos analiticos (misma matematica que el volumen / overlays)
  private modeloT = new ModeloTemperaturaMat();
  private modeloHR = new ModeloHumedadAjustado();

  // posiciones de referencia en coords de grilla [0,2]^3
  private inletG: Vec3;
  private ventGx: number;

  constructor(
    private readonly region: RegionVectores,
    inletWorld: THREE.Vector3,
    ventWorldX: number,
  ) {
    this.group.visible = false;
    this.group.renderOrder = 10; // se dibuja despues del gas
    this.inletG = this.toGrid(inletWorld.x, inletWorld.y, inletWorld.z);
    this.ventGx = this.toGrid(ventWorldX, 0, 0).x;
    this.build();
  }

  /** grilla [0,2]^3 -> mundo (x ancho, y alto, z fondo). */
  private toWorld(g: Vec3): THREE.Vector3 {
    const { cx, cz, baseY, sizeX, sizeY, sizeZ } = this.region;
    return new THREE.Vector3(
      cx + (g.x / 2 - 0.5) * sizeX,
      baseY + (g.y / 2) * sizeY,
      cz + (g.z / 2 - 0.5) * sizeZ,
    );
  }

  /** mundo -> grilla [0,2]^3 (inversa de toWorld). */
  private toGrid(x: number, y: number, z: number): Vec3 {
    const { cx, cz, baseY, sizeX, sizeY, sizeZ } = this.region;
    return {
      x: ((x - cx) / sizeX + 0.5) * 2,
      y: ((y - baseY) / sizeY) * 2,
      z: ((z - cz) / sizeZ + 0.5) * 2,
    };
  }

  private build(): void {
    // material invisible pero raycasteable para la esfera de seleccion
    const pickMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    const pickGeo = new THREE.SphereGeometry(0.22, 8, 6);
    const step = 2 / (this.n - 1);
    for (let i = 0; i < this.n; i++) {
      for (let j = 0; j < this.n; j++) {
        for (let k = 0; k < this.n; k++) {
          const g = { x: i * step, y: j * step, z: k * step };
          const origin = this.toWorld(g);
          const arrow = new THREE.ArrowHelper(
            new THREE.Vector3(0, 1, 0),
            origin,
            0.4,
            0xffffff,
            0.15,
            0.1,
          );
          // las flechas deben verse por encima del gas translucido
          for (const m of [arrow.line.material, arrow.cone.material]) {
            const mm = m as THREE.Material;
            mm.transparent = true;
            mm.depthWrite = false;
          }
          this.group.add(arrow);
          // esfera de seleccion en el origen de la flecha
          const pick = new THREE.Mesh(pickGeo, pickMat);
          pick.position.copy(origin);
          this.group.add(pick);
          const nodo: Nodo = { g, arrow, pick };
          pick.userData.nodo = nodo;
          this.nodos.push(nodo);
          this.pickables.push(pick);
        }
      }
    }
  }

  // --- campos por modo (Vec3 en ejes del mundo) -----------------------

  /**
   * Calor: sube desde la cama CENTRAL. El empuje vertical es mas fuerte sobre
   * la mat (centro) y se debilita hacia los bordes (gaussiana en x,z), por eso
   * las flechas del centro son mas largas. Se abre levemente al ascender.
   */
  private campoCalor(g: Vec3, ctx: ContextoVectores): Vec3 {
    const ax = g.x - 1;
    const az = g.z - 1;
    const matInfl = Math.exp(-(ax * ax) / 0.6 - (az * az) / 1.4); // calor sobre la mat
    const rise = (0.4 + 0.9 * ctx.heat) * (0.35 + matInfl) * (1.1 - 0.25 * (g.y / 2));
    const fan = 0.2 * (g.y / 2); // divergencia al ascender
    return { x: fan * ax, y: rise, z: fan * az };
  }

  /**
   * Aire: remolino de conveccion + chorro de aire FRIO que entra por la
   * escotilla. El chorro solo existe si la compuerta esta abierta y se
   * intensifica con el ventilador del rele (ctx.relay): hatch abierto deja
   * pasar algo de aire pasivo, y el ventilador lo empuja con fuerza.
   */
  private campoAire(g: Vec3, ctx: ContextoVectores): Vec3 {
    const swirl = { x: -(g.z - 1), y: 0, z: g.x - 1 }; // giro horizontal
    const rise = 0.45 + 0.7 * (1 - g.y / 2); // flotacion (mas abajo)
    // peso gaussiano cerca de la compuerta (arriba, en gx de la rejilla del vent)
    const dx = g.x - this.ventGx;
    const dy = g.y - 2;
    const w = Math.exp(-(dx * dx + dy * dy) / 0.5);
    // entrada = apertura * (algo pasivo + empuje del ventilador del rele)
    const jet = ctx.ventOpen * (0.35 + 0.95 * ctx.relay) * w;
    return {
      x: 0.5 * swirl.x - 0.4 * jet,
      y: rise - 1.4 * jet, // el aire frio entra y baja
      z: 0.5 * swirl.z,
    };
  }

  /** Humedad: nace en el inlet del humidificador, se derrama hacia adentro y cae. */
  private campoHumedad(g: Vec3, ctx: ContextoVectores): Vec3 {
    const d = { x: g.x - this.inletG.x, y: g.y - this.inletG.y, z: g.z - this.inletG.z };
    const dist = magnitud3(d);
    const dir = normalizar3(d); // alejandose de la boca
    const src = (0.5 + 0.8 * ctx.fog) * Math.exp(-dist * dist * 0.4); // intenso cerca del inlet
    const v: Vec3 = {
      x: dir.x * src,
      y: dir.y * src - 0.45, // la niebla fria cae
      z: dir.z * src,
    };
    if (dist < 0.4) v.x += 0.6 * (0.5 + ctx.fog); // empuje inicial hacia adentro
    return v;
  }

  /** Flujo resultante: suma vectorial de calor + humedad + aire. */
  private campoResultante(g: Vec3, ctx: ContextoVectores): Vec3 {
    const a = this.campoCalor(g, ctx);
    const b = this.campoHumedad(g, ctx);
    const c = this.campoAire(g, ctx);
    return { x: a.x + b.x + c.x, y: a.y + b.y + c.y, z: a.z + b.z + c.z };
  }

  private evaluar(g: Vec3, ctx: ContextoVectores): Vec3 {
    if (this.modo === "calor") return this.campoCalor(g, ctx);
    if (this.modo === "aire") return this.campoAire(g, ctx);
    if (this.modo === "humedad") return this.campoHumedad(g, ctx);
    if (this.modo === "resultante") return this.campoResultante(g, ctx);
    return { x: 0, y: 0, z: 0 };
  }

  setMode(modo: ModoVectores): void {
    this.modo = modo;
    this.group.visible = modo !== "none";
    if (modo === "none") return;
    const col = COLOR[modo];
    for (const { arrow } of this.nodos) arrow.setColor(col);
  }

  /**
   * Expresion Wolfram del MISMO modelo fisico que evalua el popover, para que
   * la medicion en Wolfram cuadre con el valor local. x,y,z en grilla [0,2]^3.
   *  - calor:   ModeloTemperaturaMat (campo3D.ts), escalar T(x,y,z)
   *  - humedad: ModeloHumedadAjustado (campoEscalar.ts), escalar HR(x,y)
   *  - aire:    campoAire con el estado ACTUAL (ventOpen, relay) y la posicion
   *             del vent; por eso se arma con los numeros del ctx del momento.
   */
  private exprWolfram(): string {
    // El resultante es una suma de modelos (uno con normalización y rama
    // condicional): no se manda a Wolfram, solo se muestra el popover local.
    if (this.modo === "resultante") return "";
    if (this.modo === "calor") {
      return "24 + 11 exp(-((x-1)^2/0.49 + (z-1)^2/1.3225) - y/1.4) + 1.25 y";
    }
    if (this.modo === "humedad") {
      return "90 - 1.5 x - 2 y + 0.5 x y";
    }
    // aire: coeficiente del chorro = ventOpen * (0.35 + 0.95*relay), snapshot.
    const k = this.ctx.ventOpen * (0.35 + 0.95 * this.ctx.relay);
    const gx = this.ventGx;
    const jet = `(${k.toFixed(4)} exp(-((x-${gx.toFixed(3)})^2 + (y-2)^2)/0.5))`;
    return (
      `(-0.5 (z - 1) - 0.4 ${jet}, ` +
      `0.45 + 0.7 (1 - y/2) - 1.4 ${jet}, ` +
      `0.5 (x - 1))`
    );
  }

  /** Raycast contra las esferas de seleccion. Devuelve el nodo mas cercano. */
  pick(raycaster: THREE.Raycaster): Nodo | null {
    if (!this.group.visible) return null;
    const hits = raycaster.intersectObjects(this.pickables, false);
    return hits.length ? (hits[0].object.userData.nodo as Nodo) : null;
  }

  /** Valores estimados del campo en el nodo, segun el modo y el estado actual. */
  valoresEn(nodo: Nodo): ValoresPunto {
    const g = nodo.g;
    const v = this.evaluar(g, this.ctx);
    const mag = magnitud3(v);
    const f = (x: number): string => x.toFixed(2);

    // Expresion Wolfram del MISMO modelo fisico que muestra el popover, para
    // que la medicion en Wolfram cuadre con el valor estimado local.
    const wolframExpr = this.exprWolfram();
    const punto: Vec3 = { x: g.x, y: g.y, z: g.z };

    // posicion en cm reales (grilla [0,2] -> 66 largo x 40 alto x 31 ancho)
    const cmX = Math.round((g.x / 2) * 66);
    const cmY = Math.round((g.y / 2) * 40);
    const cmZ = Math.round((g.z / 2) * 31);
    const posCm = `x ${cmX} · alto ${cmY} · fondo ${cmZ} cm`;
    // descripcion cualitativa de la zona
    const hx = g.x < 0.67 ? "izquierda" : g.x > 1.33 ? "derecha" : "centro";
    const hy = g.y < 0.67 ? "abajo (cama)" : g.y > 1.33 ? "arriba (techo)" : "media altura";
    const hz = g.z < 0.67 ? "frente" : g.z > 1.33 ? "fondo" : "centro";
    const zona = `${hy} · ${hx}${hz === "centro" ? "" : " " + hz}`;

    if (this.modo === "calor") {
      const T = this.modeloT.evaluar(g.x, g.y, g.z);
      const grad = evaluarGradiente3D(this.modeloT, g.x, g.y, g.z);
      return {
        wolframExpr,
        punto,
        titulo: "Calor · punto estimado",
        accent: "#ff8a3c",
        lineas: [
          posCm,
          zona,
          `T ≈ ${T.toFixed(1)} °C`,
          `∇T = (${f(grad.x)}, ${f(grad.y)}, ${f(grad.z)})`,
          `flujo de calor ↑ |v| = ${f(mag)}`,
        ],
      };
    }
    if (this.modo === "humedad") {
      const HR = this.modeloHR.evaluar(g.x, g.y);
      return {
        wolframExpr,
        punto,
        titulo: "Humedad · punto estimado",
        accent: "#4fd6cd",
        lineas: [
          posCm,
          zona,
          `HR ≈ ${HR.toFixed(1)} %`,
          `niebla |v| = ${f(mag)} (cae desde la boca)`,
          `v = (${f(v.x)}, ${f(v.y)}, ${f(v.z)})`,
        ],
      };
    }
    if (this.modo === "resultante") {
      return {
        wolframExpr, // "" -> main.ts no consulta Wolfram para el resultante
        punto,
        titulo: "Flujo resultante · punto estimado",
        accent: "#c792ea",
        lineas: [
          posCm,
          zona,
          `velocidad total |v| = ${f(mag)}`,
          `v = (${f(v.x)}, ${f(v.y)}, ${f(v.z)})`,
          "suma de calor + humedad + aire",
        ],
      };
    }
    // aire
    const T = this.modeloT.evaluar(g.x, g.y, g.z);
    return {
      wolframExpr,
      punto,
      titulo: "Aire · punto estimado",
      accent: "#9ad1ff",
      lineas: [
        posCm,
        zona,
        `velocidad |v| = ${f(mag)}`,
        `v = (${f(v.x)}, ${f(v.y)}, ${f(v.z)})`,
        `T ≈ ${T.toFixed(1)} °C`,
      ],
    };
  }

  update(dt: number, ctx: ContextoVectores): void {
    this.ctx = ctx; // guarda el estado para el popover de seleccion
    if (!this.group.visible) return;
    this.tiempo += dt;
    const pulse = 0.9 + 0.1 * Math.sin(this.tiempo * 2);
    const dir = new THREE.Vector3();
    for (const { g, arrow } of this.nodos) {
      const v = this.evaluar(g, ctx);
      const mag = magnitud3(v);
      if (mag < 1e-4) {
        arrow.visible = false;
        continue;
      }
      arrow.visible = true;
      dir.set(v.x, v.y, v.z).normalize();
      arrow.setDirection(dir);
      const len = Math.max(0.12, Math.min(0.7, 0.16 + mag * 0.2)) * pulse;
      arrow.setLength(len, len * 0.38, len * 0.26);
    }
  }
}
