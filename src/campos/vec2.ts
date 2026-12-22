// ===================================================================
//  vec2.ts  —  Vector 2D plano (sin dependencias de Three.js)
//  La capa matematica usa este tipo; la visualizacion lo traduce a
//  THREE.Vector cuando hace falta. Asi la matematica queda aislada.
// ===================================================================

export interface Vec2 {
  x: number;
  y: number;
}

/** Magnitud euclidiana ||v||. */
export function magnitud(v: Vec2): number {
  return Math.hypot(v.x, v.y);
}

/** Devuelve el vector unitario (direccion). Vector nulo -> (0,0). */
export function normalizar(v: Vec2): Vec2 {
  const m = magnitud(v);
  return m > 1e-12 ? { x: v.x / m, y: v.y / m } : { x: 0, y: 0 };
}

/** Vector opuesto -v (usado para inyectar aire en contra del gradiente). */
export function opuesto(v: Vec2): Vec2 {
  return { x: -v.x, y: -v.y };
}
