// ===================================================================
//  reles.ts  —  CONTROL MANUAL DE RELÉS
//  Botones Humidificador / Ventilador (ON / OFF / AUTO) que hablan con
//  el backend. El backend escribe el comando en un buzón que el logger
//  del Pi reenvía al Arduino por serial.
//    POST /api/rele/{hum|vent}?valor=on|off|auto
//    GET  /api/rele/estado  -> { hum: "...", vent: "..." }
// ===================================================================

// Mismo criterio que ws.ts / wolfram.ts: el backend escucha en :8000 del host.
const API_BASE = `http://${location.hostname || "localhost"}:8000`;

/** Marca visualmente el botón activo del grupo de un relé. */
function marcar(cont: HTMLElement, rele: string, valor: string): void {
  cont
    .querySelectorAll<HTMLElement>(`.rele-btns[data-rele="${rele}"] button`)
    .forEach((b) => b.classList.toggle("sel", b.dataset.val === valor));
}

/** Refresca los botones según el estado real que reporta el backend. */
async function sincronizar(cont: HTMLElement): Promise<void> {
  try {
    const r = await fetch(`${API_BASE}/api/rele/estado`);
    if (!r.ok) return;
    const est = (await r.json()) as Record<string, string>;
    for (const [rele, valor] of Object.entries(est)) marcar(cont, rele, valor);
  } catch {
    // backend no disponible: se dejan los botones en su estado por defecto (AUTO)
  }
}

export function initReles(): void {
  const cont = document.querySelector<HTMLElement>(".reles");
  if (!cont) return;

  cont.querySelectorAll<HTMLButtonElement>(".rele-btns button").forEach((btn) => {
    btn.onclick = async () => {
      const grupo = btn.closest<HTMLElement>(".rele-btns");
      const rele = grupo?.dataset.rele;
      const valor = btn.dataset.val;
      if (!rele || !valor) return;

      marcar(cont, rele, valor); // feedback inmediato
      try {
        const r = await fetch(`${API_BASE}/api/rele/${rele}?valor=${valor}`, {
          method: "POST",
        });
        if (!r.ok) throw new Error(String(r.status));
      } catch {
        // si el comando falla, volvemos a reflejar el estado real
        void sincronizar(cont);
      }
    };
  });

  void sincronizar(cont);
}
