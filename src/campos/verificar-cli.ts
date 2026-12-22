// Runner headless de la verificacion (node). Ver package.json -> "verificar".
import { verificar } from "./verificacion";

const { ok, lineas } = verificar();
console.log("== Verificacion matematica (hito 2) ==");
for (const l of lineas) console.log("  " + l);
console.log(ok ? "\nTODO OK" : "\nHAY FALLAS");
process.exit(ok ? 0 : 1);
