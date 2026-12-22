// ===================================================================
//  vec3.ts  —  Vector 3D plano (sin dependencias de Three.js)
//  Ejes alineados con el mundo: x = ancho, y = altura, z = profundidad.
// ===================================================================

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function magnitud3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function normalizar3(v: Vec3): Vec3 {
  const m = magnitud3(v);
  return m > 1e-12 ? { x: v.x / m, y: v.y / m, z: v.z / m } : { x: 0, y: 0, z: 0 };
}

export function opuesto3(v: Vec3): Vec3 {
  return { x: -v.x, y: -v.y, z: -v.z };
}
