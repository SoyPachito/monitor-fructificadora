// ===================================================================
//  verificacion.ts  —  TESTS / MAIN DE VERIFICACION
//  Comprueba la matematica del hito 2 sin depender de la UI.
//  Se puede correr headless (ver scripts) o en el navegador (dev),
//  donde imprime el resultado en la consola.
// ===================================================================

import { ModeloAjustado, ModeloHumedadAjustado } from "./campoEscalar";
import { gradienteNumerico, evaluarGradiente } from "./gradiente";
import { FlujoRotacional } from "./campoVectorial";
import { SENSORES_TEMP, UMBRAL_CRITICO_TEMP } from "./sensores";
import { ControladorTermico } from "./ventilacion";
import { ModeloTemperatura3D, gradiente3DNumerico, FlujoHelicoidal } from "./campo3D";

export interface ResultadoVerificacion {
  ok: boolean;
  lineas: string[];
}

const casi = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol;

/** Corre todos los chequeos y devuelve un resumen. */
export function verificar(): ResultadoVerificacion {
  const lineas: string[] = [];
  let ok = true;
  const check = (nombre: string, cond: boolean) => {
    ok = ok && cond;
    lineas.push(`${cond ? "PASA" : "FALLA"}  ${nombre}`);
  };

  const T = new ModeloAjustado();

  // 1) Modelo ajustado: T(2,2) = 34
  check(`T(2,2) = 34  (=${T.evaluar(2, 2)})`, casi(T.evaluar(2, 2), 34));

  // 2) Gradiente analitico: ∇T(2,2) = (4,3)
  const gA = T.gradienteAnalitico(2, 2);
  check(`∇T(2,2) = (4,3)  (=(${gA.x},${gA.y}))`, casi(gA.x, 4) && casi(gA.y, 3));

  // 3) Gradiente numerico ≈ analitico en (2,2)
  const gN = gradienteNumerico(T, 2, 2);
  check(
    `∇T numerico ≈ (4,3)  (=(${gN.x.toFixed(4)},${gN.y.toFixed(4)}))`,
    casi(gN.x, 4, 1e-4) && casi(gN.y, 3, 1e-4),
  );

  // 4) Direccion de maximo aumento bien orientada (1er cuadrante en (2,2))
  const dir = evaluarGradiente(T, 2, 2).direccion;
  check("direccion de maximo aumento hacia arriba-derecha", dir.x > 0 && dir.y > 0);

  // 5) Campo vectorial F(x,y) = (-y, x)
  const F = new FlujoRotacional();
  const f = F.evaluar(1, 1);
  check(`F(1,1) = (-1,1)  (=(${f.x},${f.y}))`, f.x === -1 && f.y === 1);

  // 6) Deteccion de criticos: F, H, I  + zona superior derecha
  const ctrl = new ControladorTermico(T, UMBRAL_CRITICO_TEMP);
  const informe = ctrl.evaluar(SENSORES_TEMP);
  const ids = informe.criticos.map((s) => s.id).sort().join(",");
  check(`criticos = F,H,I  (=${ids})`, ids === "F,H,I");
  check(`zona reportada = superior derecha  (=${informe.zona})`, informe.zona === "zona superior derecha");

  // 7) Inyeccion de aire opuesta al gradiente en cada critico
  const opuestos = informe.ventiladores.every(
    (v) => casi(v.inyeccion.x, -v.gradiente.x) && casi(v.inyeccion.y, -v.gradiente.y),
  );
  check("inyeccion de aire = -∇T en cada zona critica", opuestos);

  // 8) Humedad: el modelo evalua y su gradiente numerico ≈ analitico
  const HR = new ModeloHumedadAjustado();
  const hgA = HR.gradienteAnalitico(2, 2);
  const hgN = gradienteNumerico(HR, 2, 2);
  check(
    "∇HR numerico ≈ analitico en (2,2)",
    casi(hgA.x, hgN.x, 1e-4) && casi(hgA.y, hgN.y, 1e-4),
  );

  // 9) Modelo 3D: T(2,2,2)=35 y ∇T3D(2,2,2)=(4,3,0.5) (analitico ≈ numerico)
  const T3 = new ModeloTemperatura3D();
  check(`T3D(2,2,2) = 35  (=${T3.evaluar(2, 2, 2)})`, casi(T3.evaluar(2, 2, 2), 35));
  const g3A = T3.gradienteAnalitico(2, 2, 2);
  const g3N = gradiente3DNumerico(T3, 2, 2, 2);
  check(
    "∇T3D(2,2,2) = (4,3,0.5) analitico ≈ numerico",
    casi(g3A.x, 4) && casi(g3A.y, 3) && casi(g3A.z, 0.5) &&
      casi(g3N.x, 4, 1e-4) && casi(g3N.y, 3, 1e-4) && casi(g3N.z, 0.5, 1e-4),
  );

  // 10) Flujo helicoidal: rota en horizontal y asciende (componente y > 0)
  const F3 = new FlujoHelicoidal();
  const f3 = F3.evaluar(2, 1, 1); // en (2,1,1): (-(1-1), 0.8, (2-1)) = (0, 0.8, 1)
  check(
    `F3D(2,1,1) = (0, 0.8, 1)  (=(${f3.x},${f3.y},${f3.z}))`,
    casi(f3.x, 0) && casi(f3.y, 0.8) && casi(f3.z, 1),
  );

  return { ok, lineas };
}
