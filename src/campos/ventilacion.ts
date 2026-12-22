// ===================================================================
//  ventilacion.ts  —  DETECCION DE ZONAS CRITICAS + AUTOMATIZACION IoT
//  Regla de control: si T >= umbral en un punto, activar ventilacion.
//  La direccion del aire frio se inyecta en sentido OPUESTO al gradiente
//  (∇T apunta hacia donde mas sube la temperatura), para empujar el calor
//  hacia afuera. Esta capa no sabe nada de la visualizacion.
// ===================================================================

import type { CampoEscalar } from "./campoEscalar";
import { evaluarGradiente } from "./gradiente";
import { opuesto, type Vec2 } from "./vec2";
import { detectarCriticos, describirZona, type Sensor } from "./sensores";

/** Estado de un ventilador asociado a una zona critica. */
export interface EstadoVentilador {
  zona: string; // id del sensor (p.ej. "F")
  x: number;
  y: number;
  valor: number; // lectura que disparo la alarma
  activo: boolean;
  gradiente: Vec2; // ∇T en la zona (hacia mas calor)
  inyeccion: Vec2; // direccion recomendada del aire frio (-∇T)
}

/** Informe completo de una evaluacion de la maqueta. */
export interface InformeVentilacion {
  criticos: Sensor[];
  zona: string; // descripcion (p.ej. "zona superior derecha")
  ventiladores: EstadoVentilador[];
}

/**
 * Controlador termico: cruza las lecturas de los sensores con el campo
 * escalar (para el gradiente) y decide que ventiladores encender.
 */
export class ControladorTermico {
  constructor(
    private readonly campo: CampoEscalar,
    private readonly umbral: number,
  ) {}

  /** Activa (simulado) el ventilador de una zona. Por ahora: log + estado. */
  activarVentilador(zona: string): void {
    // En el hardware real, aca se conmutaria el rele de esa zona.
    console.log(`[ventilacion] Activando ventilador en zona ${zona}`);
  }

  /** Evalua todos los sensores y arma el informe + acciona ventiladores. */
  evaluar(sensores: Sensor[]): InformeVentilacion {
    const criticos = detectarCriticos(sensores, this.umbral);

    const ventiladores: EstadoVentilador[] = criticos.map((s) => {
      // ∇T en la zona critica: hacia donde mas aumenta la temperatura.
      const g = evaluarGradiente(this.campo, s.x, s.y).vector;
      this.activarVentilador(s.id);
      return {
        zona: s.id,
        x: s.x,
        y: s.y,
        valor: s.valor,
        activo: true,
        gradiente: g,
        inyeccion: opuesto(g), // aire frio EN CONTRA del gradiente
      };
    });

    return { criticos, zona: describirZona(criticos), ventiladores };
  }
}
