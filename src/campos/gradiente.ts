// ===================================================================
//  gradiente.ts  —  GRADIENTE DE UN CAMPO ESCALAR
//  ∇T(x,y) = (∂T/∂x, ∂T/∂y) apunta hacia donde la magnitud (temperatura
//  o humedad) crece mas rapido. Su modulo dice "cuan empinada" es esa
//  subida. Aca van: gradiente numerico (cualquier campo) y el analisis
//  (vector, magnitud, direccion de maximo aumento).
// ===================================================================

import type { CampoEscalar, CampoEscalarDerivable } from "./campoEscalar";
import { magnitud, normalizar, type Vec2 } from "./vec2";

export interface ResultadoGradiente {
  vector: Vec2; // (∂/∂x, ∂/∂y)
  magnitud: number; // ||∇|| : pendiente de maximo aumento
  direccion: Vec2; // unitario hacia el maximo aumento termico
  anguloRad: number; // angulo de esa direccion (atan2)
}

/**
 * Gradiente NUMERICO por diferencias finitas centradas. Funciona para
 * cualquier CampoEscalar (no necesita derivada analitica):
 *   ∂T/∂x ≈ (T(x+h,y) - T(x-h,y)) / (2h)
 *   ∂T/∂y ≈ (T(x,y+h) - T(x,y-h)) / (2h)
 * h pequeno (1e-5) equilibra error de truncamiento y de redondeo.
 */
export function gradienteNumerico(
  campo: CampoEscalar,
  x: number,
  y: number,
  h = 1e-5,
): Vec2 {
  const dTdx = (campo.evaluar(x + h, y) - campo.evaluar(x - h, y)) / (2 * h);
  const dTdy = (campo.evaluar(x, y + h) - campo.evaluar(x, y - h)) / (2 * h);
  return { x: dTdx, y: dTdy };
}

/** Gradiente analitico si el campo lo provee. */
export function gradienteAnalitico(
  campo: CampoEscalarDerivable,
  x: number,
  y: number,
): Vec2 {
  return campo.gradienteAnalitico(x, y);
}

/** Empaqueta un vector gradiente en vector + magnitud + direccion + angulo. */
export function analizarGradiente(vector: Vec2): ResultadoGradiente {
  return {
    vector,
    magnitud: magnitud(vector),
    direccion: normalizar(vector), // direccion de MAXIMO aumento termico
    anguloRad: Math.atan2(vector.y, vector.x),
  };
}

/**
 * Evalua el gradiente en (x,y) prefiriendo la version analitica si el
 * campo es derivable, y devuelve el analisis completo.
 */
export function evaluarGradiente(
  campo: CampoEscalar,
  x: number,
  y: number,
): ResultadoGradiente {
  const esDerivable = typeof (campo as CampoEscalarDerivable).gradienteAnalitico === "function";
  const v = esDerivable
    ? (campo as CampoEscalarDerivable).gradienteAnalitico(x, y)
    : gradienteNumerico(campo, x, y);
  return analizarGradiente(v);
}
