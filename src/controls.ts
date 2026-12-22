// ===================================================================
//  controls.ts  —  CAMARA ORBIT
//  Orbit propio (sin OrbitControls externo). Arrastrar para girar,
//  rueda/pellizco para zoom. Mouse y touch. Con inercia (damping),
//  auto-giro suave en reposo y encuadre de entrada (intro).
// ===================================================================

import * as THREE from "three";

export class OrbitCamera {
  private theta = 0.85;
  private phi = 1.12;
  private radius = 26; // arranca alejado: encuadre de intro
  private targetRadius = 17; // destino al que se acerca suave
  private vTheta = 0; // velocidad angular (inercia)
  private vPhi = 0;
  private drag = false;
  private px = 0;
  private py = 0;
  private idle = 0; // segundos sin interaccion -> auto-giro
  autoRotate = false; // auto-giro en reposo: APAGADO por defecto

  constructor(
    private camera: THREE.PerspectiveCamera,
    private target: THREE.Vector3,
    canvas: HTMLCanvasElement,
  ) {
    canvas.addEventListener("mousedown", (e) => this.down(e.clientX, e.clientY));
    window.addEventListener("mousemove", (e) => this.move(e.clientX, e.clientY));
    window.addEventListener("mouseup", () => (this.drag = false));
    canvas.addEventListener("wheel", (e) => this.zoom(e), { passive: false });

    canvas.addEventListener("touchstart", (e) => this.down(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    canvas.addEventListener("touchmove", (e) => this.move(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
    canvas.addEventListener("touchend", () => (this.drag = false));

    this.place();
  }

  private down(x: number, y: number): void {
    this.drag = true;
    this.idle = 0;
    this.vTheta = 0;
    this.vPhi = 0;
    this.px = x;
    this.py = y;
  }

  private move(x: number, y: number): void {
    if (!this.drag) return;
    const dTheta = (x - this.px) * 0.006;
    const dPhi = (y - this.py) * 0.006;
    this.theta -= dTheta;
    this.phi -= dPhi;
    this.phi = Math.max(0.25, Math.min(Math.PI - 0.25, this.phi));
    this.vTheta = -dTheta; // recuerda el ultimo movimiento como inercia
    this.vPhi = -dPhi;
    this.px = x;
    this.py = y;
    this.idle = 0;
  }

  private zoom(e: WheelEvent): void {
    e.preventDefault();
    this.targetRadius = Math.max(7, Math.min(34, this.targetRadius * (1 + e.deltaY * 0.001)));
    this.idle = 0;
  }

  /** Avanza la camara cada frame: inercia + auto-giro + zoom suave. */
  update(dt: number): void {
    // acercamiento suave (intro + rueda)
    this.radius += (this.targetRadius - this.radius) * Math.min(1, dt * 3);

    if (!this.drag) {
      // inercia: sigue girando con lo ultimo y decae
      this.theta += this.vTheta;
      this.phi += this.vPhi;
      this.phi = Math.max(0.25, Math.min(Math.PI - 0.25, this.phi));
      this.vTheta *= 0.9;
      this.vPhi *= 0.9;

      // auto-giro lento tras unos segundos quieto (solo si está habilitado)
      if (this.autoRotate) {
        this.idle += dt;
        if (this.idle > 4) this.theta += dt * 0.1;
      }
    }

    this.place();
  }

  place(): void {
    this.camera.position.set(
      this.target.x + this.radius * Math.sin(this.phi) * Math.cos(this.theta),
      this.target.y + this.radius * Math.cos(this.phi),
      this.target.z + this.radius * Math.sin(this.phi) * Math.sin(this.theta),
    );
    this.camera.lookAt(this.target);
  }
}
