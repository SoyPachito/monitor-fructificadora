// ===================================================================
//  wolfram.ts  —  PANEL DE ANALISIS SIMBOLICO (Wolfram Alpha)
//  El panel aparece al SELECCIONAR UN CAMPO de la escena y muestra SOLO
//  el campo asociado (calor / humedad / aire / resultante) con su nombre,
//  su explicacion, sus consultas (graficar / div / rot) y su EDO pertinente.
//  Al hacer clic en un vector, mide ese punto. El AppID vive en el backend.
// ===================================================================

// Mismo criterio que ws.ts: el backend escucha en el puerto 8000 del host.
const API_BASE = `http://${location.hostname || "localhost"}:8000`;

interface Subpod {
  plaintext: string;
  img: string;
}
interface Pod {
  title: string;
  id: string;
  subpods: Subpod[];
}
interface Resultado {
  input: string;
  pods: Pod[];
  meta?: Record<string, unknown>;
}
interface Catalogo {
  configurado: boolean;
  campos: Record<string, CampoMeta>;
  edos: Record<string, EdoMeta>;
}
interface CampoMeta {
  tipo: string;
  titulo: string;
  expr: string;
  fuente: string;
  ops: string[];
  esperado: string;
  edo?: string; // id de la EDO derivable de este campo (si la hay)
  nombre?: string; // nombre físico (Ley de Fourier, etc.)
  explica?: string; // explicación en lenguaje natural
}
interface EdoMeta {
  titulo: string;
  ecuacion: string;
  inicial: string;
  fuente: string;
  nota: string;
}

const OP_LABEL: Record<string, string> = {
  grad: "∇ gradiente",
  div: "div ∇·F",
  curl: "rot ∇×F",
  plot: "graficar",
};

// Referencias y catálogo guardados por initWolfram.
let panelRef: HTMLElement | null = null;
let outRef: HTMLElement | null = null;
let bodyRef: HTMLElement | null = null;
let catGlobal: Catalogo | null = null;

async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) {
    let detalle = `HTTP ${r.status}`;
    try {
      const j = await r.json();
      if (j.detail) detalle = j.detail;
    } catch {
      /* respuesta sin cuerpo JSON */
    }
    throw new Error(detalle);
  }
  return r.json() as Promise<T>;
}

/** Lanza una consulta al backend y vuelca el resultado en #wolframOut. */
async function correr(url: string, btn: HTMLButtonElement): Promise<void> {
  if (!outRef) return;
  outRef.innerHTML = `<div class="wf-load">Consultando Wolfram…</div>`;
  btn.disabled = true;
  try {
    const res = await getJSON<Resultado>(url);
    outRef.innerHTML = podsHTML(res);
  } catch (e) {
    outRef.innerHTML = `<div class="wf-err">${escape((e as Error).message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}

/**
 * Mide un punto con Wolfram: evalúa la expresión `expr` (el modelo físico de la
 * escena) en (x,y,z) y muestra el resultado. La llama main.ts al hacer clic en
 * un vector. Se usa la consulta libre `expr where x=.., y=.., [z=..]` para que
 * el valor cuadre con el del popover. Solo se pasa z si la expresión la usa.
 */
export async function medirPuntoWolfram(
  expr: string,
  x: number,
  y: number,
  z: number,
): Promise<void> {
  if (!panelRef || !outRef) return;
  panelRef.classList.remove("hidden");
  outRef.innerHTML = `<div class="wf-load">Midiendo el punto con Wolfram…</div>`;
  let cond = `x = ${x.toFixed(4)}, y = ${y.toFixed(4)}`;
  if (expr.includes("z")) cond += `, z = ${z.toFixed(4)}`;
  const url = `${API_BASE}/api/wolfram/consulta?input=${encodeURIComponent(`${expr} where ${cond}`)}`;
  try {
    const res = await getJSON<Resultado>(url);
    outRef.innerHTML = podsHTML(res);
  } catch (e) {
    outRef.innerHTML = `<div class="wf-err">${escape((e as Error).message)}</div>`;
  }
}

/** Oculta el panel ∂ Wolfram (al quitar el campo). */
export function mostrarPanelWolfram(visible: boolean): void {
  if (!panelRef) return;
  panelRef.classList.toggle("hidden", !visible);
}

/** Abre el panel y muestra un mensaje en la salida (sin consultar Wolfram). */
export function notaWolfram(msg: string): void {
  if (!panelRef || !outRef) return;
  panelRef.classList.remove("hidden");
  outRef.innerHTML = `<div class="wf-load">${escape(msg)}</div>`;
}

/**
 * Abre el panel mostrando SOLO el campo `campoId` (el asociado al campo de la
 * escena seleccionado), con su explicación, consultas y EDO pertinente.
 */
export async function mostrarCampoWolfram(campoId: string): Promise<void> {
  if (!panelRef || !bodyRef) return;
  panelRef.classList.remove("hidden");

  if (!catGlobal) {
    try {
      catGlobal = await getJSON<Catalogo>(`${API_BASE}/api/wolfram/catalogo`);
    } catch (e) {
      bodyRef.innerHTML = `<div class="wf-err">No se pudo contactar el backend (${escape(
        (e as Error).message,
      )}). Arráncalo en :8000.</div>`;
      return;
    }
  }
  if (!catGlobal.configurado) {
    bodyRef.innerHTML =
      `<div class="wf-row">Falta <code>WOLFRAM_APP_ID</code> en el backend. ` +
      `Ponlo en <code>server/.env</code> y reinicia.</div>`;
    return;
  }
  const c = catGlobal.campos[campoId];
  if (!c) {
    bodyRef.innerHTML = "";
    return;
  }
  renderCampo(campoId, c);
}

/** Construye la ficha del campo (explicación + consultas + EDO pertinente). */
function renderCampo(id: string, c: CampoMeta): void {
  if (!bodyRef || !catGlobal) return;
  bodyRef.innerHTML = "";

  const row = document.createElement("div");
  row.className = "wf-row";
  row.innerHTML =
    `<div class="wf-ttl">${escape(c.titulo)}</div>` +
    `<div class="wf-expr">${escape(c.expr)}</div>` +
    (c.nombre ? `<div class="wf-name">${escape(c.nombre)}</div>` : "") +
    (c.explica ? `<div class="wf-explica">${escape(c.explica)}</div>` : "") +
    `<div class="wf-btns"></div>`;
  const btns = row.querySelector(".wf-btns")!;
  for (const op of c.ops) {
    const b = document.createElement("button");
    b.className = "wf-op";
    b.textContent = OP_LABEL[op] ?? op;
    b.onclick = () => correr(`${API_BASE}/api/wolfram/campo?id=${id}&op=${op}`, b);
    btns.appendChild(b);
  }
  bodyRef.appendChild(row);

  // EDO pertinente del campo (si la hay).
  if (c.edo && catGlobal.edos[c.edo]) {
    const e = catGlobal.edos[c.edo];
    const er = document.createElement("div");
    er.className = "wf-row";
    er.innerHTML =
      `<div class="wf-sec">Ecuación diferencial pertinente</div>` +
      `<div class="wf-ttl">${escape(e.titulo)}</div>` +
      `<div class="wf-expr">${escape(e.ecuacion)},&nbsp;${escape(e.inicial)}</div>` +
      (e.nota ? `<div class="wf-explica">${escape(e.nota)}</div>` : "") +
      `<div class="wf-btns"></div>`;
    const eb = document.createElement("button");
    eb.className = "wf-op";
    eb.textContent = "∂ resolver";
    eb.onclick = () => correr(`${API_BASE}/api/wolfram/edo?id=${c.edo}`, eb);
    er.querySelector(".wf-btns")!.appendChild(eb);
    bodyRef.appendChild(er);
  }
}

/** Inyecta el CSS del panel una sola vez (no toca style.css). */
function inyectarEstilos(): void {
  if (document.getElementById("wolfram-css")) return;
  const s = document.createElement("style");
  s.id = "wolfram-css";
  s.textContent = `
  #wolframPanel{position:fixed;top:14px;right:14px;width:340px;max-height:88vh;
    overflow:auto;background:rgba(14,18,22,.92);backdrop-filter:blur(6px);
    border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px 13px;
    color:#dfe7ec;font:12px/1.4 system-ui,sans-serif;z-index:50;
    box-shadow:0 8px 30px rgba(0,0,0,.45)}
  #wolframPanel.hidden{display:none}
  #wolframPanel h3{margin:0 0 8px;font-size:13px;letter-spacing:.3px}
  #wolframPanel h3 span{color:#ff7a3c}
  #wolframPanel .wf-close{float:right;cursor:pointer;border:0;background:none;
    color:#9fb0bb;font-size:16px;line-height:1}
  #wolframPanel .wf-sec{margin:10px 0 4px;color:#7fd6cd;font-weight:600;
    text-transform:uppercase;font-size:10px;letter-spacing:.6px}
  #wolframPanel .wf-row{margin:6px 0;padding:7px 8px;border-radius:8px;
    background:rgba(255,255,255,.04)}
  #wolframPanel .wf-row .wf-ttl{font-weight:600;color:#eef4f8}
  #wolframPanel .wf-row .wf-expr{color:#9ad1ff;font-family:ui-monospace,monospace;
    font-size:11px;margin:2px 0}
  #wolframPanel .wf-name{color:#7fd6cd;font-size:11px;font-weight:600;margin:2px 0}
  #wolframPanel .wf-explica{color:#aeb9c2;font-size:11px;line-height:1.45;margin:3px 0}
  #wolframPanel .wf-src{color:#71808a;font-size:10px}
  #wolframPanel .wf-btns{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}
  #wolframPanel button.wf-op{cursor:pointer;border:1px solid rgba(127,214,205,.4);
    background:rgba(127,214,205,.08);color:#bfeee8;border-radius:6px;
    padding:3px 8px;font-size:11px}
  #wolframPanel button.wf-op:hover{background:rgba(127,214,205,.2)}
  #wolframPanel button.wf-op:disabled{opacity:.5;cursor:wait}
  #wolframOut{margin-top:10px;border-top:1px solid rgba(255,255,255,.1);
    padding-top:8px}
  #wolframOut .wf-pod{margin:8px 0}
  #wolframOut .wf-pod b{color:#ff9f43;font-size:11px}
  #wolframOut .wf-pod pre{white-space:pre-wrap;margin:3px 0;color:#dfe7ec;
    font-family:ui-monospace,monospace;font-size:11px}
  #wolframOut img{max-width:100%;background:#fff;border-radius:6px;margin:3px 0}
  #wolframOut .wf-err{color:#ff8a8a}
  #wolframOut .wf-load{color:#9fb0bb}
  `;
  document.head.appendChild(s);
}

function podsHTML(res: Resultado): string {
  const esperado = res.meta?.esperado
    ? `<div class="wf-src">Esperado (hecho a mano): ${res.meta.esperado}</div>`
    : "";
  const cuerpo = res.pods
    .map((pod) => {
      const sub = pod.subpods
        .map(
          (sp) =>
            (sp.plaintext ? `<pre>${escape(sp.plaintext)}</pre>` : "") +
            (sp.img ? `<img src="${sp.img}" alt="${escape(pod.title)}" />` : ""),
        )
        .join("");
      return `<div class="wf-pod"><b>${escape(pod.title)}</b>${sub}</div>`;
    })
    .join("");
  return `<div class="wf-src">Wolfram · <code>${escape(res.input)}</code></div>${esperado}${cuerpo}`;
}

function escape(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** Inicializa el panel: guarda referencias y precarga el catálogo (no renderiza
 *  nada hasta que se selecciona un campo de la escena). */
export async function initWolfram(): Promise<void> {
  inyectarEstilos();

  const panel = document.getElementById("wolframPanel");
  const out = document.getElementById("wolframOut");
  const body = panel?.querySelector("#wolframBody") as HTMLElement | null;
  if (!panel || !out || !body) return;

  panelRef = panel;
  outRef = out;
  bodyRef = body;

  const closeBtn = panel.querySelector(".wf-close") as HTMLButtonElement | null;
  if (closeBtn) closeBtn.onclick = () => panel.classList.add("hidden");

  // Precarga del catálogo; si falla, se reintenta al seleccionar un campo.
  try {
    catGlobal = await getJSON<Catalogo>(`${API_BASE}/api/wolfram/catalogo`);
  } catch {
    /* reintento diferido en mostrarCampoWolfram */
  }
}
