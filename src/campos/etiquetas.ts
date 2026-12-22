// ===================================================================
//  etiquetas.ts  —  Sprites de texto para mostrar numeros en la escena.
//  (Pequena ayuda de UI compartida por los overlays de campos.)
// ===================================================================

import * as THREE from "three";

export function makeTextSprite(
  lines: string[],
  color = "#bfeff0",
  scale = 0.42,
  depthTest = true,
): THREE.Sprite {
  const lh = 30;
  const pad = 8;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const font = "600 26px ui-monospace, monospace";
  ctx.font = font;
  const w = Math.max(1, ...lines.map((l) => ctx.measureText(l).width));
  c.width = Math.ceil(w + pad * 2);
  c.height = lh * lines.length + pad * 2;

  // (al cambiar el tamano el canvas se resetea -> reconfigurar)
  ctx.font = font;
  ctx.fillStyle = "rgba(8,14,18,0.66)";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = "rgba(127,240,230,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, c.width - 2, c.height - 2);
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, pad, pad + lh * (i + 0.5)));

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest }),
  );
  spr.scale.set((c.width / c.height) * scale, scale, 1);
  return spr;
}
