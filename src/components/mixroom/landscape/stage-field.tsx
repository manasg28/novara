"use client";

// NOVARA MIXROOM — THE STAGE FIELD (D177): the three.js capability's first
// rendered surface. shaders.com's real capability is WebGL; sketchfab's is a
// 3D render stack — both land HERE, where a designed surface exists, not
// bolted on for tech's sake.
//
// The surface: a low, wide field of points behind the landscape Up Next
// carousel — the moment when music is on air and the DJ browses the next
// record. Each column of points maps to a MIRRORED band of the master-bus
// spectrum (readMasterSpectrum: the same post-limiter tap the meter reads —
// what is actually reaching the speakers, never a fabricated level). Quiet
// air is a calm graphite wave with a slow ambient drift; music makes columns
// rise and warm toward NOVARA red. Restraint laws:
//   · ~1,100 points, one draw call, low-power GL context, DPR capped —
//     a phone's battery is a design constraint.
//   · No audio (context uncreated) → spectrum reader returns null → the
//     field is the calm static wave. Honest absence, never fake motion.
//   · prefers-reduced-motion → frameloop "never": one static frame.
//   · Loaded via next/dynamic (ssr:false) from the Up Next stage only —
//     three stays tree-shaken out of every other route until this mounts.
//   · pointer-events-none: the carousel's swipes own every gesture.

import * as React from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useReducedMotion } from "framer-motion";
import { readMasterSpectrum } from "@/lib/mixroom/context";

/** Field geometry: COLS × ROWS points on a wide, low plane (world units). */
const COLS = 110;
const ROWS = 10;
const WIDTH = 30;
const DEPTH = 6;
/** Spectrum fold count — the reader collapses ~1024 bins into these bands. */
const BANDS = 56;
/** NOVARA red (#fa2d48) in linear RGB — the hue the loud columns warm to. */
const HOT_R = 0.98;
const HOT_G = 0.176;
const HOT_B = 0.282;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uSize;
uniform float uPixelRatio;
attribute float aRand;
attribute float aAmp;
varying float vAmp;
void main() {
  vec3 p = position;
  // Ambient drift: the field is never frozen, even in silence — but SLOW.
  float wave = sin(p.x * 0.55 + uTime * 0.6 + aRand * 6.2831) * 0.10
             + cos(p.z * 0.8 - uTime * 0.4 + aRand * 3.1416) * 0.06;
  // The music: mirrored spectrum columns rise, rows nearer the camera rise more.
  p.y += wave + aAmp * (0.9 + 0.5 * sin(aRand * 6.2831 + uTime * 2.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * uPixelRatio * clamp(6.0 / -mv.z, 0.35, 1.6);
  gl_Position = projectionMatrix * mv;
  vAmp = aAmp;
}
`;

const FRAG = /* glsl */ `
precision mediump float;
varying float vAmp;
uniform float uOpacity;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  float alpha = smoothstep(0.5, 0.1, d) * uOpacity;
  vec3 quiet = vec3(0.58, 0.60, 0.65);
  vec3 hot = vec3(${HOT_R}, ${HOT_G}, ${HOT_B});
  vec3 col = mix(quiet, hot, clamp(vAmp * 1.6, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
}
`;

/** One field's GPU-side store: geometry, shader material, scratch buffers. */
interface FieldStore {
  geometry: THREE.BufferGeometry;
  material: THREE.ShaderMaterial;
  target: Float32Array;
}

function createFieldStore(): FieldStore {
  const count = COLS * ROWS;
  const positions = new Float32Array(count * 3);
  const rands = new Float32Array(count);
  const amplitudes = new Float32Array(count);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      positions[i * 3] = (c / (COLS - 1) - 0.5) * WIDTH;
      positions[i * 3 + 1] = 0;
      positions[i * 3 + 2] = (r / (ROWS - 1) - 0.5) * DEPTH;
      rands[i] = Math.random();
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aRand", new THREE.BufferAttribute(rands, 1));
  geometry.setAttribute("aAmp", new THREE.BufferAttribute(amplitudes, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSize: { value: 3.1 },
      uPixelRatio: { value: 1 },
      uOpacity: { value: 0.5 },
    },
  });
  return { geometry, material, target: new Float32Array(COLS) };
}

function Field() {
  const reduced = useReducedMotion();
  const dpr = useThree((s) => s.viewport.dpr);
  const pointsRef = React.useRef<THREE.Points | null>(null);
  const storeRef = React.useRef<FieldStore | null>(null);

  // Imperative attach: the store is created (and disposed) in an effect and
  // reached only through refs — the lint law's sanctioned mutation channel.
  React.useEffect(() => {
    const store = createFieldStore();
    storeRef.current = store;
    const pts = pointsRef.current;
    if (pts) {
      pts.geometry = store.geometry;
      pts.material = store.material;
    }
    store.material.uniforms.uPixelRatio.value = dpr;
    return () => {
      storeRef.current = null;
      store.geometry.dispose();
      store.material.dispose();
    };
  }, [dpr]);

  // reduced-motion: Canvas renders frameloop="never" (one static frame), so
  // this never fires — the field stays the calm wave, honest by absence.
  useFrame((_, delta) => {
    const store = storeRef.current;
    if (!store || reduced) return;
    const { geometry, material, target } = store;
    material.uniforms.uTime.value += Math.min(delta, 0.05);
    const spec = readMasterSpectrum(BANDS);
    // Mirror the spectrum: bass at the center, highs at the wings — a
    // symmetric horizon reads as one living surface, not a bar graph.
    for (let c = 0; c < COLS; c++) {
      const t = 1 - Math.abs((2 * c) / (COLS - 1) - 1); // 1 center → 0 edges
      const bi = Math.min(BANDS - 1, Math.floor(t * (BANDS - 1)));
      target[c] = spec ? Math.min(1, spec[bi] * 1.25) : 0;
    }
    const attr = geometry.getAttribute("aAmp");
    const arr = attr.array as Float32Array;
    // Per-point attack/release smoothing (the analyser's own 0.4 smoothing
    // already tames jitter; this lerp keeps the field gliding, never stepping).
    const k = Math.min(1, 0.35 * Math.min(delta, 0.05) * 60);
    for (let r = 0; r < ROWS; r++) {
      const rowFactor = 1 - (r / (ROWS - 1)) * 0.45; // nearer rows rise more
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        arr[i] += (target[c] * rowFactor - arr[i]) * k;
      }
    }
    attr.needsUpdate = true;
  });

  return <points ref={pointsRef} />;
}

/** The mount point: a full-bleed, gesture-transparent canvas layer. */
export function StageField() {
  const reduced = useReducedMotion();
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden>
      <Canvas
        dpr={[1, 1.75]}
        frameloop={reduced ? "never" : "always"}
        gl={{ antialias: false, powerPreference: "low-power" }}
        camera={{ position: [0, 2.4, 7.6], fov: 42 }}
        style={{ position: "absolute", inset: 0 }}
      >
        <Field />
      </Canvas>
    </div>
  );
}

export default StageField;
