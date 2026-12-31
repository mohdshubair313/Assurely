"use client";

/**
 * GrassFooter — self-contained Three.js instanced grass + Motion SVG butterflies.
 *
 * Usage example:
 * ```tsx
 * <section className="relative min-h-[420px] overflow-hidden bg-[#f6f4ec]">
 *   <div className="relative z-10 px-6 pt-16 pb-48">
 *     <h2>Your content sits cleanly above the grass band.</h2>
 *   </div>
 *   <GrassFooter className="pointer-events-none" />
 * </section>
 * ```
 */

import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import * as THREE from "three";

export interface GrassFooterProps {
  /** Extra classes applied to the bottom-anchored container (do not override positioning if overlaying). */
  className?: string;
  /** Visible height of the scene container (CSS length). Defaults to "100%". */
  height?: string;
  /** Optional number of instanced grass blades. Defaults to 2200. */
  bladeCount?: number;
  /** Optional accessible label; scene is decorative by default. */
  ariaLabel?: string;
}

const LOOP_DURATION = 24; // seconds — every wind harmonic divides evenly for a seamless loop
const INITIAL_TIME = 3.2; // non-zero phase so frame 1 already reads alive & swayed

interface ButterflySpec {
  id: string;
  color: string;
  vein: string;
  size: number;
  leftPct: string;
  bottomPct: string;
  /** Closed path relative offsets in px (first === last for seamless loop) */
  pathX: number[];
  pathY: number[];
  rotate: number[];
  loopSeconds: number;
  flapSeconds: number;
  hideOnNarrow?: boolean;
  stillRotate: number;
}

const BUTTERFLIES: readonly ButterflySpec[] = [
  {
    id: "sun",
    color: "#f3d36b",
    vein: "#9a7a22",
    size: 26,
    leftPct: "16%",
    bottomPct: "56%",
    pathX: [0, 34, 62, 24, -18, 0],
    pathY: [0, -22, -6, -34, -14, 0],
    rotate: [10, 20, -4, -16, 4, 10],
    loopSeconds: 18,
    flapSeconds: 2.8,
    stillRotate: 12,
  },
  {
    id: "mint",
    color: "#9fd4c9",
    vein: "#3e786e",
    size: 22,
    leftPct: "44%",
    bottomPct: "68%",
    pathX: [0, -28, -56, -20, 22, 0],
    pathY: [0, -18, -4, 10, -12, 0],
    rotate: [-12, -22, -2, 14, 6, -12],
    loopSeconds: 21,
    flapSeconds: 3.1,
    stillRotate: -10,
  },
  {
    id: "lemon",
    color: "#e9e27a",
    vein: "#88832c",
    size: 20,
    leftPct: "74%",
    bottomPct: "62%",
    pathX: [0, 26, 44, 10, -22, 0],
    pathY: [0, 12, -16, -28, -8, 0],
    rotate: [8, 18, -8, -14, 4, 8],
    loopSeconds: 16,
    flapSeconds: 2.5,
    stillRotate: 14,
  },
  {
    id: "peach",
    color: "#f2b37a",
    vein: "#9c5b2a",
    size: 24,
    leftPct: "86%",
    bottomPct: "48%",
    pathX: [0, -22, -40, -14, 16, 0],
    pathY: [0, -20, -32, -12, -4, 0],
    rotate: [-8, -18, 6, 12, 2, -8],
    loopSeconds: 19,
    flapSeconds: 3.0,
    hideOnNarrow: true,
    stillRotate: -14,
  },
  {
    id: "mint-low",
    color: "#9fd4c9",
    vein: "#3e786e",
    size: 18,
    leftPct: "30%",
    bottomPct: "44%",
    pathX: [0, 18, 30, 6, -16, 0],
    pathY: [0, -16, -26, -8, 4, 0],
    rotate: [6, 16, -6, -12, 2, 6],
    loopSeconds: 15,
    flapSeconds: 2.6,
    hideOnNarrow: true,
    stillRotate: 8,
  },
];

/** Deterministic PRNG so hydration, first frame, and reduced-motion snapshots stay consistent. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Single tapered curved blade geometry (11 triangles, root pinned cleanly at y = 0). */
function createBladeGeometry(segments = 6): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const width = Math.pow(1 - t, 1.25) * 0.5;
    if (i < segments) {
      positions.push(-width, t, 0, width, t, 0);
      uvs.push(0, t, 1, t);
    } else {
      // Sharp single tip vertex
      positions.push(0, t, 0);
      uvs.push(0.5, t);
    }
  }

  for (let i = 0; i < segments; i++) {
    const row = i * 2;
    if (i < segments - 1) {
      indices.push(row, row + 1, row + 2);
      indices.push(row + 1, row + 3, row + 2);
    } else {
      indices.push(row, row + 1, row + 2);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const VERTEX_SHADER = /* glsl */ `
  attribute float aXNorm;
  attribute float aZDepth;
  attribute float aHeight;
  attribute float aWidth;
  attribute float aYaw;
  attribute float aLean;
  attribute float aPhase;
  attribute float aShade;

  uniform float uTime;
  uniform float uSpanX;
  uniform float uBandHeight;
  uniform vec2 uPointer;
  uniform float uPointerStrength;
  uniform float uPointerRadius;

  varying float vT;
  varying float vU;
  varying float vShade;
  varying float vLight;

  const float TAU = 6.283185307179586;
  const float LOOP = ${LOOP_DURATION.toFixed(1)};

  void main() {
    float t = uv.y;
    vT = t;
    vU = uv.x;
    vShade = aShade;

    // World anchor pinned along the bottom edge with a slight negative tuck so roots never float.
    float baseX = aXNorm * uSpanX;
    float baseZ = aZDepth;
    float bladeH = aHeight * uBandHeight;
    float bladeW = aWidth * mix(0.92, 1.18, clamp(uBandHeight / 1.9, 0.0, 1.0));

    // Rotate local cross-section slightly around Y for organic volume in the narrow band.
    float c = cos(aYaw);
    float s = sin(aYaw);
    vec3 local = vec3(position.x * bladeW, position.y * bladeH, 0.0);
    vec3 rot = vec3(local.x * c, local.y, local.x * s);

    // Seamless periodic wind gusts (every wave frequency is an exact harmonic of LOOP).
    float gustWave = 0.5 + 0.5 * sin(uTime * (TAU / 12.0) - baseX * 0.42);
    float swell = sin(uTime * (TAU / 8.0) - baseX * 0.85 + aPhase * TAU);
    float flutter = sin(uTime * (TAU / 3.0) + aPhase * 11.0);
    float sway = (0.08 + 0.22 * gustWave) * swell + 0.045 * flutter;

    // Cursor parting field: pushes blades left/right around pointer and gently bows them down.
    float dx = baseX - uPointer.x;
    float dy = (t * bladeH) - uPointer.y;
    float radialX = exp(-(dx * dx) / max(0.08, uPointerRadius * uPointerRadius));
    float radialY = smoothstep(uBandHeight * 1.45, 0.0, abs(dy));
    float partAmt = uPointerStrength * radialX * radialY;
    float pushDir = dx / sqrt(dx * dx + 0.035);
    float partPush = pushDir * partAmt * 0.62;

    float bendFactor = t * t;
    float naturalCurve = aLean * bendFactor * bladeH;
    float totalBendX = naturalCurve + sway * bladeH * 0.52 * bendFactor + partPush * bladeH * bendFactor;
    float totalBendZ = sin(aPhase * TAU + uTime * (TAU / 12.0)) * 0.07 * bladeH * bendFactor;

    // Preserve approximate arc length when bent so blades droop softly instead of stretching.
    float bendDrop = (totalBendX * totalBendX + totalBendZ * totalBendZ) / max(0.25, bladeH * 1.85);

    vec3 worldPos = vec3(
      baseX + rot.x + totalBendX,
      -0.02 + rot.y - bendDrop,
      baseZ + rot.z + totalBendZ
    );

    // Subtle sunlit directional shading toward upper-right plus gust shimmer.
    vLight = clamp(0.42 + 0.36 * t + 0.14 * gustWave + 0.12 * pushDir * partAmt, 0.0, 1.0);

    gl_Position = projectionMatrix * modelViewMatrix * vec4(worldPos, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uDarkGreen;
  uniform vec3 uMidGreen;
  uniform vec3 uTipGreen;

  varying float vT;
  varying float vU;
  varying float vShade;
  varying float vLight;

  void main() {
    // Rich root-to-tip gradient using the exact fresh green palette.
    vec3 baseCol = mix(uDarkGreen, uMidGreen, smoothstep(0.0, 0.62, vT * 0.8 + vShade * 0.32));
    vec3 col = mix(baseCol, uTipGreen, smoothstep(0.44, 1.0, vT) * mix(0.48, 0.96, vShade));

    // Gentle center-rib highlight and subtle ambient darkening at the pinned roots.
    float centerRib = 1.0 - abs(vU - 0.5) * 2.0;
    col *= mix(0.76, 1.0, smoothstep(0.0, 0.28, vT));
    col += (centerRib * 0.035 + vLight * 0.06) * uTipGreen;

    gl_FragColor = vec4(col, 1.0);
  }
`;

function ButterflySvg({ color, vein, size }: { color: string; vein: string; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 36"
      fill="none"
      aria-hidden="true"
      style={{ overflow: "visible", display: "block" }}
    >
      {/* Left wing */}
      <g>
        <path
          d="M19.2 18C14.8 9.2 5.2 4.6 3.2 10.6C1.6 15.2 7.4 19.6 15.4 19.2C10.4 20.6 7.4 25.4 10.2 28.4C12.8 31.2 17.8 26.8 19.2 20.4Z"
          fill={color}
          fillOpacity={0.94}
        />
        <path
          d="M18.4 17.6C13.8 12.6 8.2 10.6 5.6 12.2M18.2 20C14.4 22.8 11.8 25.2 11.2 26.8"
          stroke={vein}
          strokeOpacity={0.42}
          strokeWidth={1.1}
          strokeLinecap="round"
        />
      </g>
      {/* Right wing */}
      <g>
        <path
          d="M20.8 18C25.2 9.2 34.8 4.6 36.8 10.6C38.4 15.2 32.6 19.6 24.6 19.2C29.6 20.6 32.6 25.4 29.8 28.4C27.2 31.2 22.2 26.8 20.8 20.4Z"
          fill={color}
          fillOpacity={0.94}
        />
        <path
          d="M21.6 17.6C26.2 12.6 31.8 10.6 34.4 12.2M21.8 20C25.6 22.8 28.2 25.2 28.8 26.8"
          stroke={vein}
          strokeOpacity={0.42}
          strokeWidth={1.1}
          strokeLinecap="round"
        />
      </g>
      {/* Slender body & antennae */}
      <ellipse cx="20" cy="19.5" rx="1.15" ry="6.2" fill={vein} fillOpacity={0.85} />
      <path
        d="M19.3 14.2C18 11.4 16.8 9.8 15.8 9.2M20.7 14.2C22 11.4 23.2 9.8 24.2 9.2"
        stroke={vein}
        strokeOpacity={0.7}
        strokeWidth={1}
        strokeLinecap="round"
      />
    </svg>
  );
}

function ButterflyItem({
  spec,
  reducedMotion,
}: {
  spec: ButterflySpec;
  reducedMotion: boolean;
}) {
  const responsiveClass = spec.hideOnNarrow ? "hidden sm:block" : "block";

  if (reducedMotion) {
    return (
      <div
        className={`pointer-events-none absolute ${responsiveClass}`}
        style={{
          left: spec.leftPct,
          bottom: spec.bottomPct,
          transform: `translate(-50%, 0) rotate(${spec.stillRotate}deg)`,
        }}
        aria-hidden="true"
      >
        <ButterflySvg color={spec.color} vein={spec.vein} size={spec.size} />
      </div>
    );
  }

  return (
    <motion.div
      className={`pointer-events-none absolute will-change-transform ${responsiveClass}`}
      style={{ left: spec.leftPct, bottom: spec.bottomPct, x: 0, y: 0 }}
      initial={{ x: spec.pathX[0], y: spec.pathY[0], rotate: spec.rotate[0] }}
      animate={{
        x: spec.pathX,
        y: spec.pathY,
        rotate: spec.rotate,
      }}
      transition={{
        duration: spec.loopSeconds,
        repeat: Infinity,
        ease: "easeInOut",
        times: [0, 0.2, 0.42, 0.65, 0.84, 1],
      }}
      aria-hidden="true"
    >
      {/* Rapid flap burst followed by a calm glide plateau */}
      <motion.div
        style={{ transformOrigin: "50% 50%" }}
        animate={{
          scaleX: [1, 0.34, 1, 0.38, 1, 0.48, 0.96, 1],
        }}
        transition={{
          duration: spec.flapSeconds,
          repeat: Infinity,
          ease: "easeInOut",
          times: [0, 0.08, 0.16, 0.24, 0.32, 0.42, 0.72, 1],
        }}
      >
        <ButterflySvg color={spec.color} vein={spec.vein} size={spec.size} />
      </motion.div>
    </motion.div>
  );
}

export default function GrassFooter({
  className = "",
  height = "100%",
  bladeCount = 2200,
  ariaLabel,
}: GrassFooterProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasHostRef = useRef<HTMLDivElement>(null);
  const prefersReduced = useReducedMotion() ?? false;

  useEffect(() => {
    const container = containerRef.current;
    const canvasHost = canvasHostRef.current;
    if (!container || !canvasHost) return;

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduced = motionQuery.matches;
    let isVisible = true;
    let isTabVisible = !document.hidden;
    let rafId = 0;
    let disposed = false;

    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.pointerEvents = "none";
    canvasHost.appendChild(canvas);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      canvas.remove();
      return;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
    const CAMERA_Z = 7.4;

    // Build instanced grass geometry across a narrow depth band with no ground plane.
    const bladeGeo = createBladeGeometry(6);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = bladeGeo.index;
    geo.attributes.position = bladeGeo.attributes.position;
    geo.attributes.uv = bladeGeo.attributes.uv;
    geo.instanceCount = bladeCount;

    const rand = mulberry32(20261229);
    const aXNorm = new Float32Array(bladeCount);
    const aZDepth = new Float32Array(bladeCount);
    const aHeight = new Float32Array(bladeCount);
    const aWidth = new Float32Array(bladeCount);
    const aYaw = new Float32Array(bladeCount);
    const aLean = new Float32Array(bladeCount);
    const aPhase = new Float32Array(bladeCount);
    const aShade = new Float32Array(bladeCount);

    for (let i = 0; i < bladeCount; i++) {
      // Stratified jittered spread across [-0.56, 0.56] so 400px–ultrawide stays gap-free.
      const baseU = (i + rand()) / bladeCount;
      aXNorm[i] = (baseU - 0.5) * 1.12;
      aZDepth[i] = -0.95 + rand() * 1.15;
      aHeight[i] = 0.34 + Math.pow(rand(), 0.72) * 0.66;
      aWidth[i] = 0.036 + rand() * 0.044;
      aYaw[i] = (rand() - 0.5) * 0.95;
      aLean[i] = (rand() - 0.5) * 0.42;
      aPhase[i] = rand();
      aShade[i] = rand();
    }

    geo.setAttribute("aXNorm", new THREE.InstancedBufferAttribute(aXNorm, 1));
    geo.setAttribute("aZDepth", new THREE.InstancedBufferAttribute(aZDepth, 1));
    geo.setAttribute("aHeight", new THREE.InstancedBufferAttribute(aHeight, 1));
    geo.setAttribute("aWidth", new THREE.InstancedBufferAttribute(aWidth, 1));
    geo.setAttribute("aYaw", new THREE.InstancedBufferAttribute(aYaw, 1));
    geo.setAttribute("aLean", new THREE.InstancedBufferAttribute(aLean, 1));
    geo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(aPhase, 1));
    geo.setAttribute("aShade", new THREE.InstancedBufferAttribute(aShade, 1));

    const uniforms = {
      uTime: { value: INITIAL_TIME },
      uSpanX: { value: 12 },
      uBandHeight: { value: 1.55 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uPointerStrength: { value: 0 },
      uPointerRadius: { value: 1.1 },
      uDarkGreen: { value: new THREE.Color("#2f5a2a") },
      uMidGreen: { value: new THREE.Color("#3d6e32") },
      uTipGreen: { value: new THREE.Color("#93ad86") },
    };

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      side: THREE.DoubleSide,
      transparent: false,
      depthWrite: true,
      depthTest: true,
    });

    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    scene.add(mesh);

    // Viewport & aspect sizing (no stretching across 400px phone → ultrawide).
    let visibleHalfW = 5;
    let visibleHeight = 3.2;
    let bottomAtCenterZ = 0;
    let heightAtCenterZ = 3.2;

    const updateSize = () => {
      if (disposed) return;
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      renderer.setPixelRatio(dpr);
      renderer.setSize(width, h, false);

      const aspect = width / h;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();

      // Anchor bottom edge at the backmost blade plane (z = -0.95) so nearer roots never float.
      const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const backHalfH = tanHalfFov * (CAMERA_Z + 0.95);
      visibleHeight = backHalfH * 2;
      visibleHalfW = backHalfH * aspect;

      heightAtCenterZ = 2 * tanHalfFov * CAMERA_Z;
      bottomAtCenterZ = backHalfH - tanHalfFov * CAMERA_Z;

      camera.position.set(0, backHalfH, CAMERA_Z);
      camera.lookAt(0, backHalfH, 0);

      uniforms.uSpanX.value = visibleHalfW * 2.12;
      // Keep blades clearly legible at 400px wide and leave room above for text/butterflies.
      uniforms.uBandHeight.value = THREE.MathUtils.clamp(visibleHeight * 0.62, 1.2, 3.1);
      uniforms.uPointerRadius.value = THREE.MathUtils.clamp(visibleHalfW * 0.22, 0.72, 1.35);

      renderer.render(scene, camera);
    };

    // Spring-based pointer state (lives strictly outside React state).
    let targetX = 0;
    let targetY = 0;
    let targetStrength = 0;
    let curX = 0;
    let curY = 0;
    let curStrength = 0;
    let velX = 0;
    let velY = 0;
    let velStrength = 0;

    const onPointerMove = (event: PointerEvent) => {
      if (reduced) return;
      const rect = container.getBoundingClientRect();
      if (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      ) {
        const nx = (event.clientX - rect.left) / Math.max(1, rect.width);
        const ny = 1 - (event.clientY - rect.top) / Math.max(1, rect.height);
        targetX = (nx - 0.5) * heightAtCenterZ * camera.aspect;
        targetY = bottomAtCenterZ + ny * heightAtCenterZ;
        targetStrength = 1;
      } else {
        targetStrength = 0;
      }
    };

    const onPointerLeave = () => {
      targetStrength = 0;
    };

    let elapsed = INITIAL_TIME;
    let lastNow = 0;

    const renderFrame = (now: number) => {
      rafId = 0;
      if (disposed || reduced || !isVisible || !isTabVisible) return;

      const dt = lastNow === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      elapsed = (elapsed + dt) % LOOP_DURATION;
      uniforms.uTime.value = elapsed;

      // Damped harmonic spring (frame-rate independent at 60Hz & 120Hz).
      const stiffness = 92;
      const damping = 13.5;
      velX += (stiffness * (targetX - curX) - damping * velX) * dt;
      velY += (stiffness * (targetY - curY) - damping * velY) * dt;
      velStrength += (stiffness * 0.72 * (targetStrength - curStrength) - damping * velStrength) * dt;

      curX += velX * dt;
      curY += velY * dt;
      curStrength = THREE.MathUtils.clamp(curStrength + velStrength * dt, 0, 1.35);

      uniforms.uPointer.value.set(curX, curY);
      uniforms.uPointerStrength.value = curStrength;

      renderer.render(scene, camera);
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const startLoopIfAllowed = () => {
      if (disposed || reduced || !isVisible || !isTabVisible || rafId !== 0) return;
      lastNow = 0;
      rafId = window.requestAnimationFrame(renderFrame);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isTabVisible) startLoopIfAllowed();
      else stopLoop();
    };

    const onMotionChange = (event: MediaQueryListEvent) => {
      reduced = event.matches;
      if (reduced) {
        stopLoop();
        targetStrength = 0;
        curStrength = 0;
        uniforms.uPointerStrength.value = 0;
        uniforms.uTime.value = INITIAL_TIME;
        renderer.render(scene, camera);
      } else {
        startLoopIfAllowed();
      }
    };

    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible) startLoopIfAllowed();
        else stopLoop();
      },
      { threshold: 0 }
    );
    intersectionObserver.observe(container);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery.addEventListener("change", onMotionChange);

    // Synchronous complete first frame before starting animation loop.
    updateSize();
    startLoopIfAllowed();

    return () => {
      disposed = true;
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery.removeEventListener("change", onMotionChange);
      geo.dispose();
      bladeGeo.dispose();
      material.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, [bladeCount]);

  return (
    <div
      ref={containerRef}
      className={`pointer-events-none relative w-full overflow-hidden ${className}`.trim()}
      style={{ height, background: "transparent" }}
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? undefined : true}
    >
      {/* Butterflies drift above the grass band */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {BUTTERFLIES.map((spec) => (
          <ButterflyItem key={spec.id} spec={spec} reducedMotion={prefersReduced} />
        ))}
      </div>
      {/* WebGL instanced grass canvas anchored flush to bottom edge */}
      <div ref={canvasHostRef} className="pointer-events-none absolute inset-0" aria-hidden="true" />
    </div>
  );
}
