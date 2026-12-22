// ===================================================================
//  volumen.ts  —  VISUALIZACION VOLUMETRICA POR RAY MARCHING
//  Reemplaza las flechas/esferas abstractas por un campo continuo
//  renderizado como gas: un ShaderMaterial marcha el rayo de camara a
//  traves de una caja que cubre el interior de la camara y acumula
//  color + densidad muestreando los campos analiticos.
//
//  Modos:
//   - "flujo": campo helicoidal F=(-(z-1),0.8,(x-1)). Color por velocidad
//              (laminar verde-azul -> turbulento naranja-rojo) y picos de
//              densidad roja en las zonas criticas (T>=30) integrados al gas.
//   - "temp":  T(x,y,z)=24+2x+y+xy+0.5z. Frio (abajo) -> calido (arriba).
//   - "hr":    HR(x,y)=90-1.5x-2y+0.5xy. Mas denso cerca del piso.
//
//  La matematica es la MISMA que en campo3D.ts / campoEscalar.ts; aca se
//  reescribe en GLSL (con los mismos coeficientes) para correr por pixel.
// ===================================================================

import * as THREE from "three";

export type ModoVolumen = "none" | "temp" | "hr" | "flujo";

export interface RegionVolumen {
  cx: number;
  cz: number;
  baseY: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
}

const MODE_ID: Record<Exclude<ModoVolumen, "none">, number> = {
  flujo: 0,
  temp: 1,
  hr: 2,
};

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vWorld;

  uniform float uTime;
  uniform int   uMode;
  uniform float uIntensidad;  // 0..1 fundido de entrada/salida
  uniform vec3  uBoxMin;
  uniform vec3  uBoxMax;
  uniform vec3  uRegCenter;   // (cx, baseY, cz)
  uniform vec3  uRegSize;     // (sizeX, sizeY, sizeZ)

  // --- ruido de valor 3D barato (sin texturas) ---
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.02; a *= 0.5; }
    return s;
  }

  // mundo -> coordenadas de grilla [0,2]^3 (igual que toWorld en overlay3D)
  vec3 toGrid(vec3 w) {
    return vec3(
      ((w.x - uRegCenter.x) / uRegSize.x + 0.5) * 2.0,
      (w.y - uRegCenter.y) / uRegSize.y * 2.0,
      ((w.z - uRegCenter.z) / uRegSize.z + 0.5) * 2.0
    );
  }

  // muestra el campo en coords de grilla: rgb = color, a = densidad
  vec4 sampleField(vec3 g) {
    if (any(lessThan(g, vec3(0.0))) || any(greaterThan(g, vec3(2.0))))
      return vec4(0.0);

    vec3 col;
    float dens;

    if (uMode == 0) {
      // --- flujo helicoidal: F = (-(z-1), 0.8, (x-1)) ---
      vec3 F = vec3(-(g.z - 1.0), 0.8, (g.x - 1.0));
      float sp = length(F);
      float k = clamp((sp - 0.8) / 0.9, 0.0, 1.0);         // velocidad normalizada
      col = mix(vec3(0.16, 0.86, 0.74), vec3(1.0, 0.42, 0.12), k); // laminar->turbulento
      // picos de densidad en zonas criticas (T>=30) integrados al gas.
      // T = cama CENTRAL (mat): caliente en el centro-base, decae a los bordes.
      float ax = g.x - 1.0;
      float az = g.z - 1.0;
      float horiz = exp(-(ax * ax) / 0.49 - (az * az) / 1.3225);
      float T = 24.0 + 11.0 * horiz * exp(-g.y / 1.4) + 2.5 * (g.y / 2.0);
      float crit = smoothstep(29.0, 33.0, T);
      col = mix(col, vec3(1.0, 0.12, 0.07), crit * 0.85);
      // turbulencia advectada por el flujo + ascenso (buoyancy)
      vec3 adv = g + F * uTime * 0.14 - vec3(0.0, uTime * 0.22, 0.0);
      float n = fbm(adv * 1.6);
      dens = (0.16 + 0.42 * k) * n + crit * 0.7;
    } else if (uMode == 1) {
      // --- temperatura: cama CENTRAL (mat 42x28). Caliente en el centro-base,
      //     decae hacia los bordes y con la altura. Centro ~35, bordes ~25.
      float ax = g.x - 1.0;
      float az = g.z - 1.0;
      float horiz = exp(-(ax * ax) / 0.49 - (az * az) / 1.3225);
      float T = 24.0 + 11.0 * horiz * exp(-g.y / 1.4) + 2.5 * (g.y / 2.0);
      float k = clamp((T - 24.0) / 11.0, 0.0, 1.0);
      col = mix(vec3(0.16, 0.55, 0.95), vec3(1.0, 0.40, 0.12), k);
      float n = fbm(g * 1.4 + vec3(0.0, -uTime * 0.16, uTime * 0.05));
      dens = (0.16 + 0.40 * k) * (0.6 + 0.5 * n);
    } else {
      // --- humedad: HR=90-1.5x-2y+0.5xy, mas densa cerca del piso ---
      float HR = 90.0 - 1.5 * g.x - 2.0 * g.y + 0.5 * g.x * g.y;
      float k = clamp((HR - 82.0) / 10.0, 0.0, 1.0);
      col = mix(vec3(0.95, 0.70, 0.20), vec3(0.30, 0.62, 0.98), k); // seco->humedo
      float floorBias = clamp(1.0 - g.y / 2.0, 0.0, 1.0);            // 1 piso, 0 techo
      float n = fbm(g * 1.5 + vec3(uTime * 0.05, uTime * 0.10, 0.0));
      dens = (0.12 + 0.45 * floorBias) * (0.6 + 0.5 * n);
    }
    return vec4(col, max(dens, 0.0));
  }

  void main() {
    vec3 ro = cameraPosition;
    vec3 rd = normalize(vWorld - ro);

    // interseccion rayo-caja (AABB)
    vec3 ta = (uBoxMin - ro) / rd;
    vec3 tb = (uBoxMax - ro) / rd;
    vec3 tmin = min(ta, tb);
    vec3 tmax = max(ta, tb);
    float tenter = max(max(tmin.x, tmin.y), tmin.z);
    float texit  = min(min(tmax.x, tmax.y), tmax.z);
    tenter = max(tenter, 0.0);
    if (texit <= tenter) discard;

    const int STEPS = 48;
    float dt = (texit - tenter) / float(STEPS);
    // jitter para romper el banding del muestreo
    float t = tenter + dt * hash(vWorld * 133.7);

    vec4 acc = vec4(0.0);
    for (int i = 0; i < STEPS; i++) {
      vec3 g = toGrid(ro + rd * t);
      vec4 s = sampleField(g);
      // densidad global mas baja: gas tenue que llena toda la caja
      float a = clamp(s.a * dt * 0.55, 0.0, 1.0);
      acc.rgb += (1.0 - acc.a) * s.rgb * a;   // premultiplicado
      acc.a   += (1.0 - acc.a) * a;
      if (acc.a > 0.97) break;
      t += dt;
    }

    acc *= uIntensidad;
    if (acc.a < 0.002) discard;
    gl_FragColor = vec4(acc.rgb, acc.a);
  }
`;

/**
 * Volumen de campos: una sola caja con un ShaderMaterial que marcha el
 * rayo. setMode cambia el campo mostrado y hace un fundido suave.
 */
export class CamposVolumen {
  readonly group = new THREE.Group();
  private mat: THREE.ShaderMaterial;
  private mesh: THREE.Mesh;
  private modo: ModoVolumen = "none";
  private intensidad = 0; // fundido 0..1

  constructor(region: RegionVolumen) {
    const { cx, cz, baseY, sizeX, sizeY, sizeZ } = region;
    const boxMin = new THREE.Vector3(cx - sizeX / 2, baseY, cz - sizeZ / 2);
    const boxMax = new THREE.Vector3(cx + sizeX / 2, baseY + sizeY, cz + sizeZ / 2);

    this.mat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        uTime: { value: 0 },
        uMode: { value: 0 },
        uIntensidad: { value: 0 },
        uBoxMin: { value: boxMin },
        uBoxMax: { value: boxMax },
        uRegCenter: { value: new THREE.Vector3(cx, baseY, cz) },
        uRegSize: { value: new THREE.Vector3(sizeX, sizeY, sizeZ) },
      },
      transparent: true,
      depthWrite: false,
      // sin depthTest: el gas llena el volumen de la camara sin que los
      // sustratos lo recorten. La acumulacion solo ocurre dentro del AABB,
      // asi que el gas queda confinado al interior de la camara igualmente.
      depthTest: false,
      side: THREE.BackSide, // siempre hay fragmento, aun con la camara cerca
      premultipliedAlpha: true,
    });

    this.mesh = new THREE.Mesh(
      new THREE.BoxGeometry(sizeX, sizeY, sizeZ),
      this.mat,
    );
    this.mesh.position.set(cx, baseY + sizeY / 2, cz);
    this.mesh.visible = false;
    this.group.add(this.mesh);
  }

  setMode(modo: ModoVolumen): void {
    this.modo = modo;
    if (modo !== "none") this.mat.uniforms.uMode.value = MODE_ID[modo];
  }

  update(dt: number): void {
    this.mat.uniforms.uTime.value += dt;
    // fundido suave al entrar/salir
    const objetivo = this.modo === "none" ? 0 : 1;
    this.intensidad += (objetivo - this.intensidad) * Math.min(1, dt * 4);
    this.mat.uniforms.uIntensidad.value = this.intensidad;
    this.mesh.visible = this.intensidad > 0.01;
  }
}
