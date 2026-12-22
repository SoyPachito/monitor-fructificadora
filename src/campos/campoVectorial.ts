// ===================================================================
//  campoVectorial.ts  —  CAMPO VECTORIAL DE FLUJO DE AIRE
//  F(x,y) = (P(x,y), Q(x,y)) asigna a cada punto un vector velocidad
//  del aire. Sirve para visualizar la circulacion dentro de la maqueta.
// ===================================================================

import type { Vec2 } from "./vec2";

/** Campo vectorial 2D: F(x,y) = (P, Q). */
export interface CampoVectorial {
  evaluar(x: number, y: number): Vec2;
}

/**
 * Flujo rotacional antihorario: F(x,y) = (-y, x).
 * Interpretacion fisica: el aire circula en torno al centro (vortice),
 * util para modelar la conveccion/recirculacion dentro de la camara.
 * Su divergencia es 0 (incompresible) y su rotacional es constante (2k).
 */
export class FlujoRotacional implements CampoVectorial {
  evaluar(x: number, y: number): Vec2 {
    return { x: -y, y: x };
  }
}

/**
 * Flujo dirigido: campo constante en una direccion dada.
 * Lo usa la ventilacion para "inyectar" aire frio en un sentido
 * (por ejemplo, opuesto al gradiente termico).
 */
export class FlujoDirigido implements CampoVectorial {
  constructor(private readonly dir: Vec2) {}
  evaluar(_x: number, _y: number): Vec2 {
    return { x: this.dir.x, y: this.dir.y };
  }
}
