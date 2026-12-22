// ===================================================================
//  post.ts  —  POST-PROCESADO (resplandor holografico + pulido)
//  Pipeline: RenderPass -> Bloom -> Vineta/Aberracion -> SMAA -> Output.
//  - Bloom: hace florecer lo emisivo (bordes neon, LEDs, niebla, calor).
//  - Vineta + aberracion cromatica: enmarca y refuerza el look holografico.
//  - SMAA: antialias que limpia el "shimmer" que el bloom mete en bordes.
// ===================================================================

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

// Vineta radial + aberracion cromatica leve (un solo pase, barato).
const VignetteChromaticShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    chroma: { value: 0.0017 }, // desplazamiento RGB hacia los bordes
    darken: { value: 0.78 }, // oscurecimiento en las esquinas
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float chroma;
    uniform float darken;
    void main() {
      vec2 c = vUv - 0.5;
      vec2 dir = c * chroma;            // mas desplazamiento lejos del centro
      float r = texture2D(tDiffuse, vUv + dir).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - dir).b;
      vec3 col = vec3(r, g, b);
      float vig = 1.0 - smoothstep(0.45, 0.85, length(c));
      col *= mix(darken, 1.0, vig);
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostFX {
  readonly composer: EffectComposer;
  private bloom: UnrealBloomPass;

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    const w = window.innerWidth;
    const h = window.innerHeight;

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    // strength, radius, threshold: solo brilla lo mas luminoso (>threshold).
    // Bloom moderado: umbral mas alto -> florece menos; fuerza mas baja.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.45, 0.7, 0.78);
    this.composer.addPass(this.bloom);

    this.composer.addPass(new ShaderPass(VignetteChromaticShader));
    this.composer.addPass(new SMAAPass(w, h));

    // OutputPass: tone mapping (ACES, del renderer) + conversion a sRGB.
    this.composer.addPass(new OutputPass());

    this.resize();
  }

  /** El loop la modula con fogIntensity para que el glow "respire". */
  setStrength(s: number): void {
    this.bloom.strength = s;
  }

  resize(): void {
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.composer.setSize(window.innerWidth, window.innerHeight);
  }

  render(): void {
    this.composer.render();
  }
}
