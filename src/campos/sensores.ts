// ===================================================================
//  sensores.ts  —  DATOS DE SENSORES (grilla 3x3, coords enteras 0..2)
//  Lecturas iniciales de la maqueta. La esquina (0,0) es el frente-
//  izquierdo; (2,2) es el fondo-derecho ("zona superior derecha").
// ===================================================================

export interface Sensor {
  id: string;
  x: number; // 0..2 (columna)
  y: number; // 0..2 (fila)
  valor: number; // °C  o  %HR segun la grilla
}

/**
 * Temperaturas medidas (°C):
 *   A(0,0)=24  B(1,0)=26  C(2,0)=29
 *   D(0,1)=25  E(1,1)=28  F(2,1)=32
 *   G(0,2)=26  H(1,2)=30  I(2,2)=35
 * Se ve el calor subiendo hacia la esquina (2,2).
 */
export const SENSORES_TEMP: Sensor[] = [
  { id: "A", x: 0, y: 0, valor: 24 },
  { id: "B", x: 1, y: 0, valor: 26 },
  { id: "C", x: 2, y: 0, valor: 29 },
  { id: "D", x: 0, y: 1, valor: 25 },
  { id: "E", x: 1, y: 1, valor: 28 },
  { id: "F", x: 2, y: 1, valor: 32 },
  { id: "G", x: 0, y: 2, valor: 26 },
  { id: "H", x: 1, y: 2, valor: 30 },
  { id: "I", x: 2, y: 2, valor: 35 },
];

/**
 * Humedad relativa medida (%HR), analoga (valores de ejemplo coherentes
 * con HR mas baja donde hace mas calor). Mismo tratamiento que la temp.
 */
export const SENSORES_HUMEDAD: Sensor[] = [
  { id: "A", x: 0, y: 0, valor: 90 },
  { id: "B", x: 1, y: 0, valor: 89 },
  { id: "C", x: 2, y: 0, valor: 87 },
  { id: "D", x: 0, y: 1, valor: 88 },
  { id: "E", x: 1, y: 1, valor: 87 },
  { id: "F", x: 2, y: 1, valor: 85 },
  { id: "G", x: 0, y: 2, valor: 86 },
  { id: "H", x: 1, y: 2, valor: 84 },
  { id: "I", x: 2, y: 2, valor: 82 },
];

/** Umbral de zona critica de temperatura: T >= 30 °C -> ventilar. */
export const UMBRAL_CRITICO_TEMP = 30;

/** Sensores cuyo valor alcanza o supera el umbral (zonas criticas). */
export function detectarCriticos(sensores: Sensor[], umbral: number): Sensor[] {
  return sensores.filter((s) => s.valor >= umbral);
}

/**
 * Describe en que region de la maqueta se concentran los criticos,
 * a partir del centroide de sus coordenadas (centro de la grilla = 1,1).
 */
export function describirZona(criticos: Sensor[]): string {
  if (criticos.length === 0) return "sin zonas criticas";
  const cx = criticos.reduce((a, s) => a + s.x, 0) / criticos.length;
  const cy = criticos.reduce((a, s) => a + s.y, 0) / criticos.length;
  const horiz = cx > 1.2 ? "derecha" : cx < 0.8 ? "izquierda" : "centro";
  const vert = cy > 1.2 ? "superior" : cy < 0.8 ? "inferior" : "media";
  return `zona ${vert} ${horiz}`;
}
