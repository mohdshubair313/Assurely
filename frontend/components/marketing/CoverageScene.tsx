"use client";

import { useEffect, useRef, useState } from "react";
import type { CoveragePhase } from "./CoverageObservatory";
import styles from "./CoverageObservatory.module.css";

export type SceneStatus = "loading" | "ready" | "fallback";

type SceneRuntime = {
  setPhase: (phase: CoveragePhase, animate: boolean) => void;
  setRotation: (angle: number) => void;
  setAutoOrbit: (enabled: boolean) => void;
  resetView: () => void;
  dispose: () => void;
};

const phaseIndex: Record<CoveragePhase, number> = {
  uncertainty: 0,
  questions: 1,
  clarity: 2,
};

function SceneBlueprint({ phase }: { phase: CoveragePhase }) {
  return (
    <svg viewBox="0 0 620 460" className={styles.blueprint} aria-hidden="true">
      <defs>
        <linearGradient id="coverage-glass" x2="0" y2="1">
          <stop stopColor="#7fb0b2" stopOpacity=".35" />
          <stop offset="1" stopColor="#7fb0b2" stopOpacity=".04" />
        </linearGradient>
      </defs>
      <ellipse cx="310" cy="340" rx="225" ry="75" fill="#1b2542" stroke="#dfb169" strokeOpacity=".5" />
      <path
        d="M110 300Q110 95 310 95Q510 95 510 300"
        fill="url(#coverage-glass)"
        stroke="#9fc8ca"
        strokeWidth="2"
        strokeDasharray={phase === "clarity" ? "150 30" : "35 25"}
      />
      <path d="m237 250 73-58 73 58v93H237Z" fill="#f7efe0" />
      <path d="m225 250 85-69 85 69" fill="none" stroke="#2b3a67" strokeWidth="15" />
      <rect x="290" y="284" width="39" height="59" rx="3" fill="#2b3a67" />
      <rect x="248" y="271" width="24" height="30" rx="3" fill="#dfb169" />
      <rect x="348" y="271" width="24" height="30" rx="3" fill="#dfb169" />
      <g fill="#f7efe0" stroke="#c79246">
        {[155, 290, 425].map((x, i) => (
          <g
            key={x}
            transform={`translate(${x} ${phase === "questions" ? 110 + i * 25 : 330}) rotate(${phase === "uncertainty" ? (i - 1) * 14 : 0})`}
          >
            <rect width="84" height="65" rx="5" />
            <path d="M12 18h55M12 30h42M12 42h48" stroke="#2b3a6740" />
          </g>
        ))}
      </g>
    </svg>
  );
}

/** Calm architectural wireframe shimmer (zero cartoon flash before WebGL renders). */
function SceneLoadingStage() {
  return (
    <div className={styles.loadingStage} aria-hidden="true">
      <div className={styles.loadingGlow} />
      <svg viewBox="0 0 620 460" className={styles.loadingWire} fill="none">
        <ellipse cx="310" cy="336" rx="212" ry="66" stroke="rgba(223,177,105,0.34)" strokeWidth="1.25" />
        <ellipse cx="310" cy="322" rx="188" ry="56" stroke="rgba(127,176,178,0.22)" strokeWidth="1" strokeDasharray="6 8" />
        <path
          d="M136 300C136 168 214 102 310 102C406 102 484 168 484 300"
          stroke="rgba(159,200,202,0.24)"
          strokeWidth="1.25"
          strokeDasharray="10 10"
        />
        <circle cx="310" cy="252" r="52" stroke="rgba(247,239,224,0.12)" strokeWidth="1" />
        <circle cx="310" cy="102" r="4" fill="#dfb169" fillOpacity="0.85" />
      </svg>
      <span className={styles.loadingLabel}>Preparing HD 3D residence…</span>
    </div>
  );
}

type SceneModules = {
  THREE: typeof import("three");
  OrbitControls: typeof import("three/addons/controls/OrbitControls.js").OrbitControls;
  createCoverageHouse: typeof import("./createCoverageHouse").createCoverageHouse;
};

let sceneModulesPromise: Promise<SceneModules> | null = null;
function loadSceneModules(): Promise<SceneModules> {
  if (!sceneModulesPromise) {
    sceneModulesPromise = Promise.all([
      import("three"),
      import("three/addons/controls/OrbitControls.js"),
      import("./createCoverageHouse"),
    ]).then(([THREE, orbit, house]) => ({
      THREE,
      OrbitControls: orbit.OrbitControls,
      createCoverageHouse: house.createCoverageHouse,
    }));
  }
  return sceneModulesPromise;
}

/** Build a custom studio HDR-like reflection environment locally (zero downloads). */
function buildStudioEnvironment(THREE: typeof import("three")) {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x16223e);

  const skyPanel = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: 0x89bad4, side: THREE.DoubleSide })
  );
  skyPanel.position.set(0, 10, 0);
  skyPanel.rotation.x = Math.PI / 2;
  envScene.add(skyPanel);

  // Warm golden-hour key softbox
  const keyBox = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 6),
    new THREE.MeshBasicMaterial({ color: 0xffe4b0 })
  );
  keyBox.position.set(-8, 6, 7);
  keyBox.lookAt(0, 0, 0);
  envScene.add(keyBox);

  // Cool verdigris rim softbox
  const rimBox = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 6),
    new THREE.MeshBasicMaterial({ color: 0x8fd2d4 })
  );
  rimBox.position.set(9, 4, -6);
  rimBox.lookAt(0, 0, 0);
  envScene.add(rimBox);

  // Warm stone ground bounce
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial({ color: 0x3b352d, side: THREE.DoubleSide })
  );
  ground.position.set(0, -6, 0);
  ground.rotation.x = -Math.PI / 2;
  envScene.add(ground);

  return envScene;
}

export default function CoverageScene({
  phase,
  rotation,
  instant,
  autoOrbit = true,
  resetSignal = 0,
  onRotationChange,
  onStatusChange,
}: {
  phase: CoveragePhase;
  rotation: number;
  instant: boolean;
  autoOrbit?: boolean;
  resetSignal?: number;
  onRotationChange: (angle: number) => void;
  onStatusChange: (status: SceneStatus) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const runtime = useRef<SceneRuntime | null>(null);
  const latest = useRef({ phase, rotation, instant, autoOrbit, onRotationChange });
  const [status, setStatus] = useState<SceneStatus>("loading");

  useEffect(() => {
    onStatusChange(status);
  }, [onStatusChange, status]);

  useEffect(() => {
    latest.current.onRotationChange = onRotationChange;
  }, [onRotationChange]);

  useEffect(() => {
    latest.current.phase = phase;
    latest.current.instant = instant;
    runtime.current?.setPhase(phase, !instant);
  }, [phase, instant]);

  useEffect(() => {
    latest.current.rotation = rotation;
    runtime.current?.setRotation(rotation);
  }, [rotation]);

  useEffect(() => {
    latest.current.autoOrbit = autoOrbit;
    runtime.current?.setAutoOrbit(autoOrbit);
  }, [autoOrbit]);

  useEffect(() => {
    if (resetSignal > 0) runtime.current?.resetView();
  }, [resetSignal]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let cancelled = false;
    let started = false;
    let visible = false;
    let rafId = 0;
    let idleId: number | undefined;
    let visibilityUpdate: (() => void) | undefined;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");

    const preload = () => {
      if (!cancelled) void loadSceneModules().catch(() => {});
    };
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(preload, { timeout: 900 });
    } else {
      idleId = window.setTimeout(preload, 200);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        visibilityUpdate?.();
        if (!visible || started) return;
        started = true;
        void initialize();
      },
      { rootMargin: "900px 0px", threshold: 0.01 }
    );
    observer.observe(element);

    async function initialize() {
      let renderer: import("three").WebGLRenderer | undefined;
      let release: (() => void) | undefined;
      try {
        const { THREE, OrbitControls, createCoverageHouse } = await loadSceneModules();
        if (cancelled) return;

        const canvas = document.createElement("canvas");
        const context = canvas.getContext("webgl2", {
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
        });
        if (!context) {
          setStatus("fallback");
          return;
        }

        renderer = new THREE.WebGLRenderer({
          canvas,
          context,
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
          powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;

        canvas.setAttribute("aria-hidden", "true");
        canvas.dataset.coverageCanvas = "true";
        canvas.style.touchAction = "pan-y";
        element!.appendChild(canvas);

        const scene = new THREE.Scene();

        // Local studio PMREM reflections
        const studioScene = buildStudioEnvironment(THREE);
        const pmrem = new THREE.PMREMGenerator(renderer);
        const envTarget = pmrem.fromScene(studioScene, 0.035);
        scene.environment = envTarget.texture;
        scene.environmentIntensity = 0.85;
        studioScene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
        pmrem.dispose();

        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);
        const basePos = new THREE.Vector3(6.2, 4.35, 7.65);
        const targetVec = new THREE.Vector3(0, 1.02, 0);
        camera.position.copy(basePos);

        const controls = new OrbitControls(camera, canvas);
        controls.target.copy(targetVec);
        controls.enableDamping = true;
        controls.dampingFactor = 0.065;
        controls.enableZoom = false; // Never hijack page scroll
        controls.enablePan = false;
        controls.minPolarAngle = 0.42;
        controls.maxPolarAngle = Math.PI / 2 - 0.06;
        controls.autoRotate = latest.current.autoOrbit && !preference.matches;
        controls.autoRotateSpeed = 0.48;
        controls.update();

        // ── Studio Architectural Lighting Rig ─────────────────────────────────
        scene.add(new THREE.HemisphereLight(0xbde2f5, 0x26324d, 1.35));

        const keyLight = new THREE.DirectionalLight(0xffdfb0, 3.4);
        keyLight.position.set(-4.8, 7.6, 5.2);
        keyLight.castShadow = true;
        keyLight.shadow.mapSize.set(2048, 2048);
        keyLight.shadow.camera.left = -4.6;
        keyLight.shadow.camera.right = 4.6;
        keyLight.shadow.camera.top = 4.6;
        keyLight.shadow.camera.bottom = -4.6;
        keyLight.shadow.camera.near = 1;
        keyLight.shadow.camera.far = 22;
        keyLight.shadow.normalBias = 0.018;
        keyLight.shadow.bias = -0.00025;
        scene.add(keyLight);

        // Cool Verdigris rim light tracing roof seams & canopy glass
        const rimLight = new THREE.DirectionalLight(0x8bc9cc, 1.55);
        rimLight.position.set(5.4, 4.2, -5.8);
        scene.add(rimLight);

        // Warm interior practical fill spilling onto the front timber deck
        const interiorPoint = new THREE.PointLight(0xffb866, 2.2, 5.4, 1.8);
        interiorPoint.position.set(0.25, 0.9, 0.55);
        scene.add(interiorPoint);

        const porchPoint = new THREE.PointLight(0xffcc80, 1.2, 3.2, 2.0);
        porchPoint.position.set(-0.78, 0.95, 0.85);
        scene.add(porchPoint);

        // ── Procedural HD Residence & Diorama ─────────────────────────────────
        const { root, handles } = createCoverageHouse();
        scene.add(root);

        const { canopyPanels, dossiers, waterMaterial, interiorGlowMaterials, sconceMaterials, motes } = handles;
        const moving = [...canopyPanels, ...dossiers];

        let transitionStart = 0;
        let transitioning = false;
        let startPositions = moving.map((obj) => obj.position.clone());
        let startRotations = moving.map((obj) => obj.rotation.clone());
        let targets = moving.map((obj) => obj.position.clone());
        let targetRotations = moving.map((obj) => obj.rotation.clone());

        function easeOutCubic(t: number) {
          return 1 - Math.pow(1 - t, 3);
        }

        function setPhase(next: CoveragePhase, animate: boolean) {
          const mode = phaseIndex[next];
          startPositions = moving.map((obj) => obj.position.clone());
          startRotations = moving.map((obj) => obj.rotation.clone());

          targets = canopyPanels.map((panel, i) => {
            const angle = panel.userData.angle as number;
            const distance =
              mode === 0
                ? 0.22 + (i % 3) * 0.14
                : mode === 1
                  ? 0.84
                  : i === 0
                    ? 0.92
                    : 0;
            const lift =
              mode === 1 ? 0.24 : mode === 0 ? (i % 2) * 0.18 : i === 0 ? 0.16 : 0;
            return new THREE.Vector3(
              -Math.cos(angle) * distance,
              0.31 + lift,
              Math.sin(angle) * distance
            );
          });

          targetRotations = canopyPanels.map(
            (_, i) => new THREE.Euler(0, 0, mode === 0 ? (i % 2 ? -0.05 : 0.05) : 0)
          );

          dossiers.forEach((_, i) => {
            targets.push(
              new THREE.Vector3(
                mode === 0
                  ? (i - 1) * 2.55
                  : mode === 1
                    ? (i - 1) * 1.98
                    : (i - 1) * 1.48,
                mode === 0 ? 1.45 + (i % 2) * 0.42 : mode === 1 ? 1.38 : 0.92,
                mode === 0 ? -0.25 + i * 0.2 : mode === 1 ? 2.58 : 2.68
              )
            );
            targetRotations.push(
              new THREE.Euler(
                mode === 2 ? -0.14 : 0,
                mode === 0 ? 0.35 + (i - 1) * 0.2 : 0.48 + (i - 1) * -0.06,
                mode === 0 ? (i - 1) * 0.12 : 0
              )
            );
          });

          element!.dataset.scenePhase = next;
          if (!animate || preference.matches || !visible) {
            moving.forEach((obj, i) => {
              obj.position.copy(targets[i]);
              obj.rotation.copy(targetRotations[i]);
            });
            transitioning = false;
            element!.dataset.motionState = "still";
            renderer!.render(scene, camera);
            return;
          }

          transitioning = true;
          transitionStart = performance.now();
          element!.dataset.motionState = "transition";
        }

        function setRotation(angle: number) {
          root.rotation.y = angle;
          element!.dataset.sceneRotation = String(angle);
        }

        function setAutoOrbit(enabled: boolean) {
          controls.autoRotate = enabled && !preference.matches;
        }

        function resetView() {
          camera.position.copy(basePos);
          controls.target.copy(targetVec);
          root.rotation.y = 0;
          controls.update();
          latest.current.onRotationChange(0);
        }

        const resize = () => {
          const width = element!.clientWidth;
          const height = element!.clientHeight;
          if (!width || !height) return;
          renderer!.setSize(width, height, false);
          camera.aspect = width / height;
          const scale = Math.max(1, 1.18 / camera.aspect);
          const dist = basePos.clone().multiplyScalar(scale);
          if (Math.abs(camera.position.length() - dist.length()) > 0.2) {
            camera.position.copy(dist);
          }
          camera.updateProjectionMatrix();
        };

        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(element!);

        const startTime = performance.now();
        const renderLoop = () => {
          if (cancelled || !visible || document.visibilityState === "hidden") return;
          const elapsed = (performance.now() - startTime) * 0.001;

          if (transitioning) {
            const t = preference.matches
              ? 1
              : Math.min((performance.now() - transitionStart) / 760, 1);
            const eased = easeOutCubic(t);
            moving.forEach((obj, i) => {
              obj.position.lerpVectors(startPositions[i], targets[i], eased);
              obj.rotation.set(
                THREE.MathUtils.lerp(startRotations[i].x, targetRotations[i].x, eased),
                THREE.MathUtils.lerp(startRotations[i].y, targetRotations[i].y, eased),
                THREE.MathUtils.lerp(startRotations[i].z, targetRotations[i].z, eased)
              );
            });
            if (t >= 1) {
              transitioning = false;
              element!.dataset.motionState = "still";
            }
          }

          if (!preference.matches) {
            // Subtle architectural life: gentle mote drift, warm lighting breathe, calm water sheen
            motes.rotation.y = elapsed * 0.045;
            const pulse = 0.88 + Math.sin(elapsed * 1.45) * 0.1;
            interiorGlowMaterials.forEach((m, idx) => {
              m.emissiveIntensity = idx === 0 ? 0.95 * pulse : 1.15 * pulse;
            });
            sconceMaterials.forEach((m) => {
              m.emissiveIntensity = 2.0 + Math.sin(elapsed * 2.1) * 0.18;
            });
            waterMaterial.roughness = 0.045 + Math.sin(elapsed * 1.8) * 0.014;
            if (!transitioning) {
              dossiers.forEach((doc, idx) => {
                doc.position.y = targets[canopyPanels.length + idx].y + Math.sin(elapsed * 1.3 + idx * 1.7) * 0.032;
              });
            }
          }

          controls.update();
          renderer!.render(scene, camera);
        };

        const startLoop = () => {
          if (visible && document.visibilityState !== "hidden") {
            renderer!.setAnimationLoop(renderLoop);
          }
        };
        const stopLoop = () => renderer!.setAnimationLoop(null);

        visibilityUpdate = () => {
          if (!visible || document.visibilityState === "hidden") stopLoop();
          else startLoop();
        };
        document.addEventListener("visibilitychange", visibilityUpdate);

        const motionChange = () => {
          controls.autoRotate = latest.current.autoOrbit && !preference.matches;
          if (preference.matches) setPhase(latest.current.phase, false);
        };
        preference.addEventListener("change", motionChange);

        const contextLost = (event: Event) => {
          event.preventDefault();
          stopLoop();
          setStatus("fallback");
        };
        canvas.addEventListener("webglcontextlost", contextLost);

        release = () => {
          stopLoop();
          controls.dispose();
          resizeObserver.disconnect();
          preference.removeEventListener("change", motionChange);
          document.removeEventListener("visibilitychange", visibilityUpdate!);
          canvas.removeEventListener("webglcontextlost", contextLost);

          const geometries = new Set<import("three").BufferGeometry>();
          const materials = new Set<import("three").Material>();
          const textures = new Set<import("three").Texture>();
          scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
              geometries.add(obj.geometry);
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) {
                materials.add(m);
                for (const val of Object.values(m)) {
                  if (val instanceof THREE.Texture) textures.add(val);
                }
              }
            }
          });
          handles.disposeTextures();
          envTarget.dispose();
          textures.forEach((tex) => tex.dispose());
          geometries.forEach((geo) => geo.dispose());
          materials.forEach((mat) => mat.dispose());
          renderer!.dispose();
          renderer!.forceContextLoss();
          canvas.remove();
        };

        runtime.current = { setPhase, setRotation, setAutoOrbit, resetView, dispose: release };
        setRotation(latest.current.rotation);
        setPhase(latest.current.phase, false);
        resize();

        // Force first full-resolution shadow + PMREM frame before crossfade reveal.
        renderer.render(scene, camera);
        startLoop();
        rafId = window.requestAnimationFrame(() => {
          if (!cancelled) setStatus("ready");
        });
      } catch {
        release?.();
        if (!release) {
          renderer?.dispose();
          renderer?.forceContextLoss();
          renderer?.domElement.remove();
        }
        if (!cancelled) setStatus("fallback");
      }
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (idleId !== undefined) {
        if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idleId);
        else window.clearTimeout(idleId);
      }
      observer.disconnect();
      runtime.current?.dispose();
      runtime.current = null;
    };
  }, []);

  return (
    <div ref={host} className={styles.scene} data-scene-status={status}>
      {status === "fallback" && <SceneBlueprint phase={phase} />}
      {status === "loading" && <SceneLoadingStage />}
      <span className={styles.sceneStatus}>
        {status === "ready"
          ? "HD 3D · DRAG 360°"
          : status === "fallback"
            ? "ILLUSTRATED STUDY · 3D UNAVAILABLE"
            : "PREPARING HD 3D"}
      </span>
    </div>
  );
}
