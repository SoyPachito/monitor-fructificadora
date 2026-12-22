// ===================================================================
//  labels.ts  —  ETIQUETAS 2D ANCLADAS A LA ESCENA
//  Reemplaza los sprites de canvas por overlays HTML (CSS2DRenderer):
//  pildoras minimas con punto de anclaje + linea guia, siempre nitidas
//  a cualquier zoom y sin pelearse con el bloom.
// ===================================================================

import {
  CSS2DRenderer,
  CSS2DObject,
} from "three/examples/jsm/renderers/CSS2DRenderer.js";

export function createLabelRenderer(host: HTMLElement): CSS2DRenderer {
  const r = new CSS2DRenderer();
  r.setSize(window.innerWidth, window.innerHeight);
  r.domElement.id = "labels";
  host.appendChild(r.domElement);
  return r;
}

export interface Tag {
  object: CSS2DObject;
  /** Presente solo si la etiqueta lleva valor en vivo (value: true). */
  valueEl?: HTMLElement;
}

/** Info que se muestra en el popover al hacer clic en una etiqueta. */
export interface TagInfo {
  rol: string; // que hace el componente
  getValor: () => string; // valor relevante en vivo (se refresca abierto)
}

/**
 * Etiqueta anclada: punto luminoso sobre la pieza, linea guia vertical
 * y pildora con el nombre (y opcionalmente un valor en vivo). Si se pasa
 * `info`, la pildora es clicable y abre un popover con rol + valor.
 */
export function makeTag(
  title: string,
  opts: { accent?: string; value?: boolean; info?: TagInfo } = {},
): Tag {
  const wrap = document.createElement("div");
  wrap.className = "tag3d";
  if (opts.accent) wrap.style.setProperty("--tag-accent", opts.accent);

  const dot = document.createElement("div");
  dot.className = "tag3d-dot";
  const line = document.createElement("div");
  line.className = "tag3d-line";
  const pill = document.createElement("div");
  pill.className = "tag3d-pill";

  const name = document.createElement("span");
  name.className = "tag3d-name";
  name.textContent = title;
  pill.appendChild(name);

  let valueEl: HTMLElement | undefined;
  if (opts.value) {
    valueEl = document.createElement("span");
    valueEl.className = "tag3d-val";
    pill.appendChild(valueEl);
  }

  if (opts.info) {
    pill.classList.add("clickable");
    const info = opts.info;
    // pointerdown + stopPropagation: abre sin que el cierre-por-fuera lo tape
    pill.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      const r = pill.getBoundingClientRect();
      openPopover(r.left, r.bottom + 8, opts.accent, () =>
        `<div class="info-pop-ttl">${title}</div>` +
        `<div class="info-pop-rol">${info.rol}</div>` +
        `<div class="info-pop-val">${info.getValor()}</div>`,
      );
    });
  }

  wrap.append(dot, line, pill);
  return { object: new CSS2DObject(wrap), valueEl };
}

// --- popover de informacion compartido --------------------------------------
let pop: HTMLElement | null = null;
let popTimer: number | null = null;

function ensurePopover(): HTMLElement {
  if (pop) return pop;
  pop = document.createElement("div");
  pop.id = "infoPopover";
  pop.className = "info-pop hidden";
  document.body.appendChild(pop);
  // clic fuera -> cerrar
  document.addEventListener("pointerdown", (e) => {
    if (pop && !pop.classList.contains("hidden") && !pop.contains(e.target as Node)) {
      cerrarPopover();
    }
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") cerrarPopover();
  });
  return pop;
}

/**
 * Abre el popover compartido en (x,y) de pantalla. `render` devuelve el HTML
 * del cuerpo (sin el boton de cerrar) y se reejecuta cada 300 ms para
 * refrescar valores en vivo. Lo usan tanto las etiquetas como la seleccion
 * de vectores del campo.
 */
export function openPopover(
  x: number,
  y: number,
  accent: string | undefined,
  render: () => string,
): void {
  const el = ensurePopover();
  if (accent) el.style.setProperty("--pop-accent", accent);
  else el.style.removeProperty("--pop-accent");
  const draw = (): void => {
    el.innerHTML = `<button class="info-pop-x" aria-label="cerrar">×</button>` + render();
    const xb = el.querySelector(".info-pop-x") as HTMLElement | null;
    if (xb) xb.addEventListener("pointerdown", (e) => { e.stopPropagation(); cerrarPopover(); });
  };
  draw();
  el.classList.remove("hidden");
  // posiciona en (x,y) sin salirse de la pantalla
  const w = 230;
  el.style.left = `${Math.min(window.innerWidth - w - 8, Math.max(8, x))}px`;
  el.style.top = `${Math.min(window.innerHeight - 130, Math.max(8, y))}px`;
  if (popTimer) clearInterval(popTimer);
  popTimer = window.setInterval(draw, 300); // refresca valores en vivo
}

function cerrarPopover(): void {
  if (!pop) return;
  pop.classList.add("hidden");
  if (popTimer) {
    clearInterval(popTimer);
    popTimer = null;
  }
}
