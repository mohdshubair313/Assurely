"use client";

import { useEffect, useRef } from "react";
import styles from "./VoiceOrbGlobe.module.css";

export type VoiceOrbState =
  | "idle"
  | "preparing"
  | "connecting"
  | "listening"
  | "micActive"
  | "speaking"
  | "muted"
  | "error"
  | "ended";

type RGB = [number, number, number];

interface StatePalette {
  c0: RGB;
  c1: RGB;
  c2: RGB;
  c3: RGB;
  c4: RGB;
  speed: number;
  rim: number;
}

function hex(value: string): RGB {
  const clean = value.replace("#", "");
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

// Strictly mapped to Assurely warm-obsidian, verdigris, antique gold, stone & terracotta palette
const STATE_PALETTES: Record<VoiceOrbState, StatePalette> = {
  idle: {
    c0: hex("#141311"),
    c1: hex("#2C5A5C"),
    c2: hex("#66999B"),
    c3: hex("#9ED3C5"),
    c4: hex("#F2EFE6"),
    speed: 0.38,
    rim: 0.62,
  },
  listening: {
    c0: hex("#141311"),
    c1: hex("#2C5A5C"),
    c2: hex("#66999B"),
    c3: hex("#9ED3C5"),
    c4: hex("#F2EFE6"),
    speed: 0.38,
    rim: 0.78,
  },
  preparing: {
    c0: hex("#1D2E2E"),
    c1: hex("#3D6B6D"),
    c2: hex("#66999B"),
    c3: hex("#DFB169"),
    c4: hex("#F2EFE6"),
    speed: 0.78,
    rim: 0.76,
  },
  connecting: {
    c0: hex("#1D2E2E"),
    c1: hex("#3D6B6D"),
    c2: hex("#66999B"),
    c3: hex("#DFB169"),
    c4: hex("#F2EFE6"),
    speed: 0.78,
    rim: 0.82,
  },
  speaking: {
    c0: hex("#3B2E1E"),
    c1: hex("#C79246"),
    c2: hex("#DFB169"),
    c3: hex("#F7EFE0"),
    c4: hex("#72BCA9"),
    speed: 1.05,
    rim: 1.0,
  },
  micActive: {
    c0: hex("#1C1A16"),
    c1: hex("#336869"),
    c2: hex("#72BCA9"),
    c3: hex("#DFB169"),
    c4: hex("#F7EFE0"),
    speed: 0.88,
    rim: 0.9,
  },
  muted: {
    c0: hex("#1A1916"),
    c1: hex("#2A2824"),
    c2: hex("#5F5C55"),
    c3: hex("#9A968C"),
    c4: hex("#C8C4BA"),
    speed: 0.06,
    rim: 0.25,
  },
  ended: {
    c0: hex("#1A1916"),
    c1: hex("#2A2824"),
    c2: hex("#5F5C55"),
    c3: hex("#9A968C"),
    c4: hex("#C8C4BA"),
    speed: 0.06,
    rim: 0.22,
  },
  error: {
    c0: hex("#2B1713"),
    c1: hex("#8E3D2E"),
    c2: hex("#C97A64"),
    c3: hex("#E5A996"),
    c4: hex("#F2E4DF"),
    speed: 0.3,
    rim: 0.72,
  },
};

const VERTEX_SHADER = `
attribute vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

// Single full-canvas triangle marbled silk sphere shader (pure GLSL ES 1.00)
const FRAGMENT_SHADER = `
precision mediump float;

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uRot;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec3 uC3;
uniform vec3 uC4;
uniform float uRim;

mat3 rotY(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
}

mat3 rotX(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
}

mat3 rotZ(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
}

void main() {
  float minDim = max(1.0, min(uResolution.x, uResolution.y));
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / (0.5 * minDim);
  float radius = 0.96;
  float dist = length(p);
  float px = 2.0 / minDim;

  float mask = 1.0 - smoothstep(radius - px * 1.4, radius + px * 0.5, dist);
  if (mask <= 0.001) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec2 sp = p / radius;
  float z = sqrt(max(0.0, 1.0 - dot(sp, sp)));
  vec3 n = normalize(vec3(sp.x, sp.y, z));

  // Base 3x3 rotation (0.22 rad/s scaled smoothly by accumulated state phase) + drag yaw/pitch
  mat3 basis = rotY(uRot.x + uTime * 0.22) * rotX(uRot.y + sin(uTime * 0.16) * 0.18) * rotZ(uTime * 0.07);
  vec3 q = basis * n;

  // Double domain warp with swizzled sine bends (0.42 and 0.24)
  vec3 w1 = q + 0.42 * vec3(
    sin(q.y * 2.4 + uTime * 0.55 + q.z * 1.65),
    sin(q.z * 2.3 - uTime * 0.46 + q.x * 1.55),
    sin(q.x * 2.5 + uTime * 0.39 - q.y * 1.6)
  );

  vec3 w2 = w1 + 0.24 * vec3(
    sin(w1.z * 3.7 - uTime * 0.61 + w1.x * 2.05),
    sin(w1.x * 3.5 + uTime * 0.53 - w1.y * 1.9),
    sin(w1.y * 3.8 - uTime * 0.42 + w1.z * 1.95)
  );

  // Three smooth marbled sine bands mapped strictly onto Assurely palette stops
  float b1 = 0.5 + 0.5 * sin(w2.x * 2.75 + w2.y * 1.85 + uTime * 0.24);
  float b2 = 0.5 + 0.5 * sin(w2.y * 3.05 - w2.z * 2.15 - uTime * 0.18);
  float b3 = 0.5 + 0.5 * sin((w2.z + w2.x) * 4.15 + sin(w2.y * 2.9) * 1.35);

  vec3 col = mix(uC0, uC1, smoothstep(0.08, 0.72, b1));
  col = mix(col, uC2, smoothstep(0.26, 0.84, b2) * 0.92);
  col = mix(col, uC3, smoothstep(0.56, 0.96, b1 * 0.6 + b2 * 0.45) * 0.86);
  float vein = smoothstep(0.84, 0.985, b3);
  col = mix(col, uC4, vein * 0.78);

  // Upper-left directional lighting; darken shaded side by squaring colour
  vec3 lightDir = normalize(vec3(-0.56, 0.66, 0.50));
  float diff = max(dot(n, lightDir), 0.0);
  vec3 shaded = mix(col * col * 0.86, col, smoothstep(0.06, 0.8, diff));

  // Soft rim glow & subtle bright highlight core
  float fres = pow(1.0 - max(n.z, 0.0), 2.7);
  shaded += mix(uC2, uC4, 0.42) * fres * (0.3 + 0.28 * uRim);

  vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
  float specBroad = pow(max(dot(n, halfVec), 0.0), 16.0) * 0.2;
  float specCore = pow(max(dot(n, halfVec), 0.0), 68.0) * 0.44;
  shaded += mix(uC3, vec3(0.97, 0.94, 0.88), 0.58) * (specBroad + specCore);

  // Gentle depth vignette inside circumference
  float innerShade = 1.0 - smoothstep(0.76, 1.0, length(sp)) * 0.16;
  shaded *= innerShade;

  gl_FragColor = vec4(clamp(shaded, 0.0, 1.0) * mask, mask);
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function lerpRGB(target: RGB, goal: RGB, t: number): void {
  target[0] += (goal[0] - target[0]) * t;
  target[1] += (goal[1] - target[1]) * t;
  target[2] += (goal[2] - target[2]) * t;
}

/**
 * Marbled fluid silk voice orb powered by a single-triangle WebGL fragment shader
 * with automatic CSS radial-gradient fallback. Purely decorative companion to text
 * status — never opens an audio device or accesses microphone APIs.
 */
export default function VoiceOrbGlobe({ state, size = 148 }: { state: VoiceOrbState; size?: number }) {
  const orbRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<VoiceOrbState>(state);
  const renderOnceRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    stateRef.current = state;
    renderOnceRef.current?.();
  }, [state]);

  useEffect(() => {
    const orb = orbRef.current;
    const canvas = canvasRef.current;
    if (!orb || !canvas) return;

    const gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
      powerPreference: "default",
    });

    if (!gl) {
      orb.removeAttribute("data-webgl");
      return;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      orb.removeAttribute("data-webgl");
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      orb.removeAttribute("data-webgl");
      return;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      orb.removeAttribute("data-webgl");
      return;
    }

    gl.useProgram(program);

    // Full-canvas single triangle covering NDC [-1, 1]^2
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );

    const aPos = gl.getAttribLocation(program, "aPos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uResolution = gl.getUniformLocation(program, "uResolution");
    const uTime = gl.getUniformLocation(program, "uTime");
    const uRot = gl.getUniformLocation(program, "uRot");
    const uC0 = gl.getUniformLocation(program, "uC0");
    const uC1 = gl.getUniformLocation(program, "uC1");
    const uC2 = gl.getUniformLocation(program, "uC2");
    const uC3 = gl.getUniformLocation(program, "uC3");
    const uC4 = gl.getUniformLocation(program, "uC4");
    const uRim = gl.getUniformLocation(program, "uRim");

    const reducedQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const finePointerQuery = window.matchMedia?.("(hover: hover) and (pointer: fine)");

    const initialPalette = STATE_PALETTES[stateRef.current];
    const current: StatePalette = {
      c0: [...initialPalette.c0],
      c1: [...initialPalette.c1],
      c2: [...initialPalette.c2],
      c3: [...initialPalette.c3],
      c4: [...initialPalette.c4],
      speed: initialPalette.speed,
      rim: initialPalette.rim,
    };

    let disposed = false;
    let contextLost = false;
    let visible = true;
    let hovered = false;
    let hoverBoost = 1;
    let dragging = false;
    let lastPtrX = 0;
    let lastPtrY = 0;
    let rotX = 0;
    let rotY = 0;
    let velX = 0;
    let velY = 0;
    let phaseTime = 1.4;
    let lastTs = 0;
    let rafId: number | null = null;

    const resize = () => {
      if (disposed || contextLost) return;
      const rect = orb.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(2, Math.round((rect.width || size) * dpr));
      const h = Math.max(2, Math.round((rect.height || size) * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    const drawFrame = () => {
      if (disposed || contextLost) return;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform2f(uResolution, canvas.width, canvas.height);
      gl.uniform1f(uTime, phaseTime);
      gl.uniform2f(uRot, rotX, rotY);
      gl.uniform3f(uC0, current.c0[0], current.c0[1], current.c0[2]);
      gl.uniform3f(uC1, current.c1[0], current.c1[1], current.c1[2]);
      gl.uniform3f(uC2, current.c2[0], current.c2[1], current.c2[2]);
      gl.uniform3f(uC3, current.c3[0], current.c3[1], current.c3[2]);
      gl.uniform3f(uC4, current.c4[0], current.c4[1], current.c4[2]);
      gl.uniform1f(uRim, current.rim);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const snapToState = () => {
      const target = STATE_PALETTES[stateRef.current];
      current.c0 = [...target.c0];
      current.c1 = [...target.c1];
      current.c2 = [...target.c2];
      current.c3 = [...target.c3];
      current.c4 = [...target.c4];
      current.speed = target.speed;
      current.rim = target.rim;
    };

    const shouldRun = () =>
      !disposed &&
      !contextLost &&
      visible &&
      !document.hidden &&
      !(reducedQuery?.matches ?? false);

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTs = 0;
    };

    const tick = (ts: number) => {
      rafId = null;
      if (!shouldRun()) return;

      const dt = lastTs > 0 ? Math.min(0.05, (ts - lastTs) / 1000) : 0.016;
      lastTs = ts;

      const target = STATE_PALETTES[stateRef.current];
      const blend = 1 - Math.exp(-dt * 4.5);
      lerpRGB(current.c0, target.c0, blend);
      lerpRGB(current.c1, target.c1, blend);
      lerpRGB(current.c2, target.c2, blend);
      lerpRGB(current.c3, target.c3, blend);
      lerpRGB(current.c4, target.c4, blend);
      current.speed += (target.speed - current.speed) * blend;
      current.rim += (target.rim - current.rim) * blend;

      const boostTarget = hovered ? 1.48 : 1.0;
      hoverBoost += (boostTarget - hoverBoost) * (1 - Math.exp(-dt * 5.0));

      phaseTime += dt * current.speed * hoverBoost;

      if (!dragging) {
        rotX += velX * dt;
        rotY += velY * dt;
        const damping = Math.exp(-dt * 3.8);
        velX *= damping;
        velY *= damping;
        const returnEase = Math.exp(-dt * 1.9);
        rotX *= returnEase;
        rotY *= returnEase;
      }

      drawFrame();
      rafId = window.requestAnimationFrame(tick);
    };

    const syncLoop = () => {
      if (shouldRun()) {
        if (rafId === null) rafId = window.requestAnimationFrame(tick);
      } else {
        stopLoop();
        if (reducedQuery?.matches && !disposed && !contextLost) {
          snapToState();
          drawFrame();
        }
      }
    };

    renderOnceRef.current = () => {
      if (disposed || contextLost) return;
      if (reducedQuery?.matches) {
        snapToState();
        drawFrame();
      } else {
        syncLoop();
      }
    };

    resize();
    drawFrame();
    orb.setAttribute("data-webgl", "ready");

    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (!shouldRun()) drawFrame();
    });
    resizeObserver.observe(orb);

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        visible = entry ? entry.isIntersecting : true;
        syncLoop();
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(orb);

    const handleVisibility = () => syncLoop();
    const handleReducedChange = () => syncLoop();
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      stopLoop();
      orb.removeAttribute("data-webgl");
    };

    const handlePointerEnter = () => {
      if (!finePointerQuery?.matches) return;
      hovered = true;
    };
    const handlePointerLeave = () => {
      hovered = false;
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || reducedQuery?.matches) return;
      if (event.pointerType === "touch") return; // keep mobile page scroll unobstructed
      dragging = true;
      lastPtrX = event.clientX;
      lastPtrY = event.clientY;
      velX = 0;
      velY = 0;
      orb.setPointerCapture?.(event.pointerId);
    };
    const handlePointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      const dx = event.clientX - lastPtrX;
      const dy = event.clientY - lastPtrY;
      lastPtrX = event.clientX;
      lastPtrY = event.clientY;
      rotX += dx * 0.011;
      rotY = Math.max(-1.25, Math.min(1.25, rotY + dy * 0.011));
      velX = dx * 0.48;
      velY = dy * 0.48;
    };
    const handlePointerUp = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      orb.releasePointerCapture?.(event.pointerId);
    };

    document.addEventListener("visibilitychange", handleVisibility);
    reducedQuery?.addEventListener("change", handleReducedChange);
    canvas.addEventListener("webglcontextlost", handleContextLost);
    orb.addEventListener("pointerenter", handlePointerEnter, { passive: true });
    orb.addEventListener("pointerleave", handlePointerLeave, { passive: true });
    orb.addEventListener("pointerdown", handlePointerDown);
    orb.addEventListener("pointermove", handlePointerMove);
    orb.addEventListener("pointerup", handlePointerUp);
    orb.addEventListener("pointercancel", handlePointerUp);

    syncLoop();

    return () => {
      disposed = true;
      renderOnceRef.current = null;
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener("visibilitychange", handleVisibility);
      reducedQuery?.removeEventListener("change", handleReducedChange);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      orb.removeEventListener("pointerenter", handlePointerEnter);
      orb.removeEventListener("pointerleave", handlePointerLeave);
      orb.removeEventListener("pointerdown", handlePointerDown);
      orb.removeEventListener("pointermove", handlePointerMove);
      orb.removeEventListener("pointerup", handlePointerUp);
      orb.removeEventListener("pointercancel", handlePointerUp);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [size]);

  return (
    <div
      ref={orbRef}
      className={styles.orb}
      data-state={state}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      <span className={styles.aura} />
      <div className={styles.shell}>
        <span className={styles.fallbackMarble} />
        <canvas ref={canvasRef} className={styles.canvas} />
        <span className={styles.specular} />
      </div>
    </div>
  );
}
