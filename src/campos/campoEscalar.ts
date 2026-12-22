// ===================================================================
//  campoEscalar.ts  —  CAMPOS ESCALARES 2D
//  Un campo escalar asigna a cada punto (x,y) de la maqueta un numero:
//  temperatura (°C) o humedad relativa (%HR). Interpretacion fisica:
//  es el "mapa continuo" que interpola lo que miden los sensores.
//
//  Todo en `number` (double). Sin dependencias de la UI.
// ===================================================================

import type { Vec2 } from "./vec2";

/** Campo escalar: T(x,y) o HR(x,y). */
export interface CampoEscalar {
  evaluar(x: number, y: number): number;
}

/**
 * Campo escalar con gradiente analitico conocido.
 * (Para modelos polinomiales donde podemos derivar a mano.)
 */
export interface CampoEscalarDerivable extends CampoEscalar {
  gradienteAnalitico(x: number, y: number): Vec2;
}

// -------------------------------------------------------------------
//  TEMPERATURA
// -------------------------------------------------------------------

/**
 * Modelo de ejemplo (no ajustado a datos):
 *   T(x,y) = 25 + 2x - 0.5*y^2
 * Sirve para probar el motor de gradientes con una superficie curva.
 */
export class ModeloEjemplo implements CampoEscalarDerivable {
  evaluar(x: number, y: number): number {
    return 25 + 2 * x - 0.5 * y * y;
  }
  // ∂T/∂x = 2 ;  ∂T/∂y = -y
  gradienteAnalitico(_x: number, y: number): Vec2 {
    return { x: 2, y: -y };
  }
}

/**
 * Modelo AJUSTADO a las lecturas reales de los 9 sensores:
 *   T(x,y) = 24 + 2x + y + x*y
 * Verificacion: T(2,2) = 24 + 4 + 2 + 4 = 34 °C.
 * El termino cruzado x*y refleja que el calor se acumula mas rapido
 * hacia la esquina superior derecha (x e y altos a la vez).
 */
export class ModeloAjustado implements CampoEscalarDerivable {
  evaluar(x: number, y: number): number {
    return 24 + 2 * x + y + x * y;
  }
  // ∇T(x,y) = (∂T/∂x, ∂T/∂y) = (2 + y, 1 + x)
  // Verificacion: ∇T(2,2) = (4, 3)
  gradienteAnalitico(x: number, y: number): Vec2 {
    return { x: 2 + y, y: 1 + x };
  }
}

// -------------------------------------------------------------------
//  HUMEDAD  (mismo tratamiento que temperatura)
// -------------------------------------------------------------------

/**
 * Modelo ajustado de humedad relativa (%HR), analogo al de temperatura.
 *   HR(x,y) = 90 - 1.5x - 2y + 0.5*x*y
 * La humedad cae hacia la zona caliente (arriba-derecha), donde el aire
 * tibio retiene mas vapor y baja la HR relativa cerca de la ventilacion.
 */
export class ModeloHumedadAjustado implements CampoEscalarDerivable {
  evaluar(x: number, y: number): number {
    return 90 - 1.5 * x - 2 * y + 0.5 * x * y;
  }
  // ∇HR(x,y) = (-1.5 + 0.5y, -2 + 0.5x)
  gradienteAnalitico(x: number, y: number): Vec2 {
    return { x: -1.5 + 0.5 * y, y: -2 + 0.5 * x };
  }
}
