// ===================================================================
//  campo3D.ts  —  CAMPOS ESCALARES Y VECTORIALES EN 3D
//  Extiende la matematica del hito 2 a tres dimensiones.
//  Convencion de ejes (igual que el mundo de la maqueta):
//    x = ancho,  y = altura (la cama esta abajo),  z = profundidad.
//  Sin dependencias de la UI: todo en `number` (double).
// ===================================================================

import type { Vec3 } from "./vec3";

// -------------------------------------------------------------------
//  CAMPO ESCALAR 3D (temperatura)
// -------------------------------------------------------------------

export interface CampoEscalar3D {
  evaluar(x: number, y: number, z: number): number;
}

export interface CampoEscalar3DDerivable extends CampoEscalar3D {
  gradienteAnalitico(x: number, y: number, z: number): Vec3;
}

/**
 * Temperatura 3D ajustada (extiende el modelo 2D con la profundidad z):
 *   T(x,y,z) = 24 + 2x + y + x*y + 0.5*z
 * El calor sube con la altura (y) y se acumula hacia (x,z) altos.
 * Verificacion: T(2,2,2) = 24 + 4 + 2 + 4 + 1 = 35 °C.
 */
export class ModeloTemperatura3D implements CampoEscalar3DDerivable {
  evaluar(x: number, y: number, z: number): number {
    return 24 + 2 * x + y + x * y + 0.5 * z;
  }
  // ∇T(x,y,z) = (2 + y, 1 + x, 0.5).  Verif: ∇T(2,2,2) = (4, 3, 0.5)
  gradienteAnalitico(x: number, y: number, _z: number): Vec3 {
    return { x: 2 + y, y: 1 + x, z: 0.5 };
  }
}

/**
 * Temperatura FISICA con cama calefactora CENTRAL (mat 42x28 cm). A diferencia
 * del modelo didactico lineal, el calor nace en el centro-base y decae hacia
 * los bordes (gaussiana en x,z) y con la altura (exp en y), mas un leve
 * calentamiento del aire que se eleva (termino W·y):
 *   T(x,y,z) = 24 + Q·exp(−(Δx²/sx² + Δz²/sz²))·exp(−y/hy) + W·(y/2)
 * con Δx=x−1, Δz=z−1 (centro de la grilla [0,2]). La mat es mas corta en x
 * (42 sobre 66) que en z (28 sobre 31), por eso sx<sz. Centro-base ~35 °C,
 * bordes ~25 °C: el centro "lee" mas caliente, como en la camara real.
 */
export class ModeloTemperaturaMat implements CampoEscalar3DDerivable {
  private readonly TA = 24;
  private readonly Q = 11;
  private readonly sx2 = 0.49; // (sx=0.7)^2  -> mas localizado en x
  private readonly sz2 = 1.3225; // (sz=1.15)^2 -> mas extendido en z
  private readonly hy = 1.4;
  private readonly W = 2.5;

  private horiz(x: number, z: number): number {
    const ax = x - 1;
    const az = z - 1;
    return Math.exp(-(ax * ax) / this.sx2 - (az * az) / this.sz2);
  }
  evaluar(x: number, y: number, z: number): number {
    return this.TA + this.Q * this.horiz(x, z) * Math.exp(-y / this.hy) + this.W * (y / 2);
  }
  // gradiente analitico de la expresion de arriba
  gradienteAnalitico(x: number, y: number, z: number): Vec3 {
    const ax = x - 1;
    const az = z - 1;
    const h = this.horiz(x, z);
    const vy = Math.exp(-y / this.hy);
    return {
      x: this.Q * vy * h * ((-2 * ax) / this.sx2),
      y: this.Q * h * (-vy / this.hy) + this.W / 2,
      z: this.Q * vy * h * ((-2 * az) / this.sz2),
    };
  }
}

/** Gradiente 3D por diferencias finitas centradas (cualquier campo). */
export function gradiente3DNumerico(
  campo: CampoEscalar3D,
  x: number,
  y: number,
  z: number,
  h = 1e-5,
): Vec3 {
  return {
    x: (campo.evaluar(x + h, y, z) - campo.evaluar(x - h, y, z)) / (2 * h),
    y: (campo.evaluar(x, y + h, z) - campo.evaluar(x, y - h, z)) / (2 * h),
    z: (campo.evaluar(x, y, z + h) - campo.evaluar(x, y, z - h)) / (2 * h),
  };
}

/** Usa el gradiente analitico si existe; si no, el numerico. */
export function evaluarGradiente3D(campo: CampoEscalar3D, x: number, y: number, z: number): Vec3 {
  const d = campo as CampoEscalar3DDerivable;
  return typeof d.gradienteAnalitico === "function"
    ? d.gradienteAnalitico(x, y, z)
    : gradiente3DNumerico(campo, x, y, z);
}

// -------------------------------------------------------------------
//  CAMPO VECTORIAL 3D (flujo de aire)
// -------------------------------------------------------------------

export interface CampoVectorial3D {
  evaluar(x: number, y: number, z: number): Vec3;
}

/**
 * Flujo helicoidal de conveccion: rota en el plano horizontal (x,z) en
 * torno al eje central y asciende en y. Modela el aire que circula y
 * sube con el calor de la cama.
 *   F(x,y,z) = ( -(z - cz),  ascenso,  (x - cx) )
 * La componente horizontal (-(z-cz), x-cx) es el giro antihorario; la
 * componente y es el empuje hacia arriba (buoyancy).
 */
export class FlujoHelicoidal implements CampoVectorial3D {
  constructor(
    private readonly cx = 1,
    private readonly cz = 1,
    private readonly ascenso = 0.8,
  ) {}
  evaluar(x: number, _y: number, z: number): Vec3 {
    return { x: -(z - this.cz), y: this.ascenso, z: x - this.cx };
  }
}
