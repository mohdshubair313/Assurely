import * as THREE from "three";

export type CoverageMaterialsHandle = {
  waterMaterial: THREE.MeshPhysicalMaterial;
  interiorGlowMaterials: THREE.MeshStandardMaterial[];
  sconceMaterials: THREE.MeshStandardMaterial[];
  brassRing: THREE.Mesh;
  canopyPanels: THREE.Group[];
  dossiers: THREE.Group[];
  motes: THREE.Points;
  disposeTextures: () => void;
};

/**
 * High-definition procedural architectural residence & policy diorama.
 * Zero external downloads or network textures — all PBR maps generated locally.
 */
export function createCoverageHouse(): {
  root: THREE.Group;
  house: THREE.Group;
  handles: CoverageMaterialsHandle;
} {
  const root = new THREE.Group();
  const house = new THREE.Group();
  root.add(house);

  const createdTextures: THREE.Texture[] = [];
  const track = <T extends THREE.Texture>(tex: T): T => {
    createdTextures.push(tex);
    return tex;
  };

  // Deterministic PRNG so lighting/grain/foliage look identical every load.
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  function makeCanvas(w: number, h: number) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return { canvas: c, ctx: c.getContext("2d")! };
  }

  function finishTexture(
    canvas: HTMLCanvasElement,
    repeatX: number,
    repeatY: number,
    isColor: boolean
  ) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return track(tex);
  }

  // ── PBR Texture Set 1: Travertine Lime Plaster (color + bump + roughness) ──
  function plasterTextures() {
    const col = makeCanvas(512, 512);
    const bmp = makeCanvas(512, 512);
    col.ctx.fillStyle = "#e6dcc8";
    col.ctx.fillRect(0, 0, 512, 512);
    bmp.ctx.fillStyle = "#828282";
    bmp.ctx.fillRect(0, 0, 512, 512);

    // Subtle trowel sweeps
    for (let i = 0; i < 420; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const w = 24 + rand() * 72;
      const h = 8 + rand() * 20;
      const a = 0.025 + rand() * 0.04;
      col.ctx.fillStyle = rand() > 0.5 ? `rgba(255,250,238,${a})` : `rgba(128,112,88,${a})`;
      col.ctx.fillRect(x, y, w, h);
      bmp.ctx.fillStyle = rand() > 0.5 ? "rgba(215,215,215,0.08)" : "rgba(55,55,55,0.08)";
      bmp.ctx.fillRect(x, y, w, h);
    }

    // Fine mineral speckle
    for (let i = 0; i < 24000; i++) {
      const x = (rand() * 512) | 0;
      const y = (rand() * 512) | 0;
      const light = rand() > 0.5;
      col.ctx.fillStyle = light ? "rgba(255,252,244,0.08)" : "rgba(92,79,61,0.07)";
      col.ctx.fillRect(x, y, 2, 2);
      bmp.ctx.fillStyle = light ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.1)";
      bmp.ctx.fillRect(x, y, 1, 1);
    }

    return {
      map: finishTexture(col.canvas, 2, 1.5, true),
      bumpMap: finishTexture(bmp.canvas, 2, 1.5, false),
    };
  }

  // ── PBR Texture Set 2: Ashlar Limestone Masonry Courses ────────────────────
  function stoneTextures(rx = 3, ry = 1.5) {
    const col = makeCanvas(512, 512);
    const bmp = makeCanvas(512, 512);
    col.ctx.fillStyle = "#5f5d57";
    col.ctx.fillRect(0, 0, 512, 512);
    bmp.ctx.fillStyle = "#2b2b2b";
    bmp.ctx.fillRect(0, 0, 512, 512);

    const rows = 8;
    const rowH = 512 / rows;
    for (let r = 0; r < rows; r++) {
      const cols = 3 + (r % 2);
      const offset = r % 2 === 0 ? 0 : 48;
      let cursor = -offset;
      for (let c = 0; c <= cols + 1; c++) {
        const bw = 512 / cols + (rand() - 0.5) * 24;
        const tone = 148 + ((rand() * 34) | 0);
        const warm = 8 + ((rand() * 10) | 0);
        col.ctx.fillStyle = `rgb(${tone + warm},${tone + 2},${tone - 9})`;
        col.ctx.fillRect(cursor + 3, r * rowH + 3, bw - 6, rowH - 6);
        const shade = 145 + ((rand() * 75) | 0);
        bmp.ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        bmp.ctx.fillRect(cursor + 3, r * rowH + 3, bw - 6, rowH - 6);
        cursor += bw;
      }
    }
    for (let i = 0; i < 16000; i++) {
      const x = (rand() * 512) | 0;
      const y = (rand() * 512) | 0;
      col.ctx.fillStyle = rand() > 0.5 ? "rgba(255,250,238,0.06)" : "rgba(32,30,26,0.08)";
      col.ctx.fillRect(x, y, 2, 2);
    }

    return {
      map: finishTexture(col.canvas, rx, ry, true),
      bumpMap: finishTexture(bmp.canvas, rx, ry, false),
    };
  }

  // ── PBR Texture Set 3: Rich Architectural Teak Timber ──────────────────────
  function woodTextures(rx = 2, ry = 1) {
    const col = makeCanvas(512, 512);
    const bmp = makeCanvas(512, 512);
    col.ctx.fillStyle = "#8a5c38";
    col.ctx.fillRect(0, 0, 512, 512);
    bmp.ctx.fillStyle = "#7a7a7a";
    bmp.ctx.fillRect(0, 0, 512, 512);

    const planks = 8;
    const ph = 512 / planks;
    for (let p = 0; p < planks; p++) {
      const y0 = p * ph;
      const delta = ((rand() - 0.5) * 26) | 0;
      col.ctx.fillStyle = `rgb(${132 + delta},${88 + (delta >> 1)},${52 + (delta >> 1)})`;
      col.ctx.fillRect(0, y0, 512, ph - 2);
      col.ctx.fillStyle = "#3e2716";
      col.ctx.fillRect(0, y0 + ph - 2, 512, 2);
      bmp.ctx.fillStyle = "#1f1f1f";
      bmp.ctx.fillRect(0, y0 + ph - 2, 512, 2);

      // Longitudinal wood fibers
      for (let g = 0; g < 64; g++) {
        const gy = y0 + rand() * (ph - 4);
        const alpha = 0.04 + rand() * 0.09;
        col.ctx.fillStyle = rand() > 0.45 ? `rgba(48,26,12,${alpha})` : `rgba(218,176,124,${alpha * 0.7})`;
        col.ctx.fillRect(0, gy, 512, 1 + rand() * 1.4);
        bmp.ctx.fillStyle = rand() > 0.5 ? `rgba(200,200,200,0.08)` : `rgba(45,45,45,0.08)`;
        bmp.ctx.fillRect(0, gy, 512, 1);
      }
    }

    return {
      map: finishTexture(col.canvas, rx, ry, true),
      bumpMap: finishTexture(bmp.canvas, rx, ry, false),
    };
  }

  // ── PBR Texture Set 4: Architectural Lawn & Subtle Ground Grain ────────────
  function lawnTextures() {
    const col = makeCanvas(512, 512);
    const bmp = makeCanvas(512, 512);
    col.ctx.fillStyle = "#5c6d56";
    col.ctx.fillRect(0, 0, 512, 512);
    bmp.ctx.fillStyle = "#808080";
    bmp.ctx.fillRect(0, 0, 512, 512);

    // Gentle lawn mower stripes + organic clover variation
    for (let s = 0; s < 8; s++) {
      col.ctx.fillStyle = s % 2 === 0 ? "rgba(255,250,225,0.035)" : "rgba(22,32,20,0.04)";
      col.ctx.fillRect(s * 64, 0, 64, 512);
    }
    for (let i = 0; i < 28000; i++) {
      const x = (rand() * 512) | 0;
      const y = (rand() * 512) | 0;
      const r = rand();
      col.ctx.fillStyle =
        r > 0.65
          ? "rgba(155,172,126,0.12)"
          : r > 0.3
            ? "rgba(46,58,40,0.13)"
            : "rgba(196,184,132,0.07)";
      col.ctx.fillRect(x, y, 2, 2);
      bmp.ctx.fillStyle = r > 0.5 ? "rgba(235,235,235,0.12)" : "rgba(25,25,25,0.12)";
      bmp.ctx.fillRect(x, y, 1, 2);
    }
    return {
      map: finishTexture(col.canvas, 3, 3, true),
      bumpMap: finishTexture(bmp.canvas, 3, 3, false),
    };
  }

  // ── PBR Texture Set 5: Slate Standing-Seam Roof ────────────────────────────
  function slateTextures() {
    const col = makeCanvas(512, 512);
    const bmp = makeCanvas(512, 512);
    col.ctx.fillStyle = "#2b3749";
    col.ctx.fillRect(0, 0, 512, 512);
    bmp.ctx.fillStyle = "#777777";
    bmp.ctx.fillRect(0, 0, 512, 512);
    for (let c = 0; c < 12; c++) {
      const x = (c * 512) / 12;
      col.ctx.fillStyle = "rgba(14,19,28,0.45)";
      col.ctx.fillRect(x, 0, 4, 512);
      col.ctx.fillStyle = "rgba(165,186,214,0.14)";
      col.ctx.fillRect(x + 4, 0, 2, 512);
      bmp.ctx.fillStyle = "#eaeaea";
      bmp.ctx.fillRect(x, 0, 5, 512);
    }
    for (let i = 0; i < 12000; i++) {
      col.ctx.fillStyle = rand() > 0.5 ? "rgba(255,255,255,0.035)" : "rgba(0,0,0,0.05)";
      col.ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
    }
    return {
      map: finishTexture(col.canvas, 2, 2, true),
      bumpMap: finishTexture(bmp.canvas, 2, 2, false),
    };
  }

  const plasterMaps = plasterTextures();
  const stoneMaps = stoneTextures(4, 1.2);
  const woodMaps = woodTextures(2, 1.5);
  const lawnMaps = lawnTextures();
  const slateMaps = slateTextures();

  // ── Shared Physically-Based Materials ──────────────────────────────────────
  const plasterMat = new THREE.MeshStandardMaterial({
    color: 0xeee5d3,
    map: plasterMaps.map,
    bumpMap: plasterMaps.bumpMap,
    bumpScale: 0.014,
    roughness: 0.88,
    metalness: 0.02,
  });

  const plasterDarkMat = new THREE.MeshStandardMaterial({
    color: 0xc8bfa9,
    map: plasterMaps.map,
    bumpMap: plasterMaps.bumpMap,
    bumpScale: 0.016,
    roughness: 0.9,
    metalness: 0.02,
  });

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xaba598,
    map: stoneMaps.map,
    bumpMap: stoneMaps.bumpMap,
    bumpScale: 0.028,
    roughness: 0.84,
    metalness: 0.04,
  });

  const plinthSlateMat = new THREE.MeshStandardMaterial({
    color: 0x1e2a45,
    roughness: 0.36,
    metalness: 0.48,
  });

  const plinthTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd5ad6c,
    roughness: 0.24,
    metalness: 0.9,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xa4744c,
    map: woodMaps.map,
    bumpMap: woodMaps.bumpMap,
    bumpScale: 0.022,
    roughness: 0.64,
    metalness: 0.03,
  });

  const slateRoofMat = new THREE.MeshStandardMaterial({
    color: 0x35465d,
    map: slateMaps.map,
    bumpMap: slateMaps.bumpMap,
    bumpScale: 0.02,
    roughness: 0.56,
    metalness: 0.28,
  });

  const bronzeFrameMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.3,
    metalness: 0.82,
  });

  const windowGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xaad4da,
    roughness: 0.05,
    metalness: 0.1,
    reflectivity: 0.95,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.28,
    envMapIntensity: 1.85,
    depthWrite: false,
  });

  const balustradeGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xb7dde1,
    roughness: 0.06,
    metalness: 0.05,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.32,
    envMapIntensity: 1.5,
    side: THREE.DoubleSide,
  });

  const waterMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x3e777d,
    roughness: 0.05,
    metalness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.96,
    envMapIntensity: 2.1,
  });

  const interiorWarmMat = new THREE.MeshStandardMaterial({
    color: 0xffd796,
    emissive: 0xffb357,
    emissiveIntensity: 0.75,
    roughness: 0.7,
  });

  const interiorAccentMat = new THREE.MeshStandardMaterial({
    color: 0xfff0ce,
    emissive: 0xffca7a,
    emissiveIntensity: 0.95,
    roughness: 0.6,
  });

  const sconceMat = new THREE.MeshStandardMaterial({
    color: 0xfff4d6,
    emissive: 0xffc46b,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });

  const lawnMat = new THREE.MeshStandardMaterial({
    color: 0x728466,
    map: lawnMaps.map,
    bumpMap: lawnMaps.bumpMap,
    bumpScale: 0.016,
    roughness: 0.94,
    metalness: 0.0,
  });

  const gravelMat = new THREE.MeshStandardMaterial({
    color: 0xc2b9a4,
    roughness: 0.96,
  });

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x5c4738,
    roughness: 0.92,
  });

  const foliageOliveMat = new THREE.MeshStandardMaterial({
    color: 0x4f684e,
    roughness: 0.88,
  });

  const interiorGlowMaterials = [interiorWarmMat, interiorAccentMat];
  const sconceMaterials = [sconceMat];

  // Utility block helper
  function addBox(
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    parent: THREE.Object3D = house,
    shadow = true
  ) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = shadow;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  // ── 1. Multi-Tier Floating Architectural Diorama Plinth ────────────────────
  const plinthBase = new THREE.Mesh(
    new THREE.CylinderGeometry(2.96, 2.74, 0.24, 96),
    plinthSlateMat
  );
  plinthBase.position.y = -0.06;
  plinthBase.receiveShadow = true;
  plinthBase.castShadow = true;
  root.add(plinthBase);

  const plinthDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(2.86, 2.92, 0.2, 96),
    stoneMat
  );
  plinthDrum.position.y = 0.14;
  plinthDrum.receiveShadow = true;
  plinthDrum.castShadow = true;
  root.add(plinthDrum);

  const brassRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.93, 0.018, 12, 128),
    plinthTrimMat
  );
  brassRing.rotation.x = Math.PI / 2;
  brassRing.position.y = 0.06;
  root.add(brassRing);

  const upperBrassRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.85, 0.012, 10, 128),
    plinthTrimMat
  );
  upperBrassRing.rotation.x = Math.PI / 2;
  upperBrassRing.position.y = 0.245;
  root.add(upperBrassRing);

  const lawnDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(2.82, 2.84, 0.05, 96),
    lawnMat
  );
  lawnDisc.position.y = 0.255;
  lawnDisc.receiveShadow = true;
  root.add(lawnDisc);

  // Subtle recessed architectural halo beneath the plinth
  const plinthGlow = new THREE.Mesh(
    new THREE.RingGeometry(2.6, 3.04, 96),
    new THREE.MeshBasicMaterial({
      color: 0xdfbe82,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  plinthGlow.rotation.x = -Math.PI / 2;
  plinthGlow.position.y = -0.185;
  root.add(plinthGlow);

  // ── 2. Ground Terrace, Gravel Border, Reflecting Pool & Stepping Pavers ────
  // Gravel apron under house footprint
  addBox(2.55, 0.04, 2.1, gravelMat, -0.08, 0.295, -0.05, root, false);

  // Raised limestone foundation podium
  addBox(2.14, 0.14, 1.56, stoneMat, -0.06, 0.36, -0.1, house);

  // Front timber deck
  addBox(1.52, 0.07, 0.56, woodMat, -0.12, 0.39, 0.78, house);

  // Shallow Verdigris Reflecting Pool (front-right architectural water court)
  addBox(1.06, 0.12, 0.74, stoneMat, 0.96, 0.32, 0.88, house);
  const waterMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.94, 0.62, 16, 16),
    waterMaterial
  );
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.set(0.96, 0.386, 0.88);
  waterMesh.receiveShadow = true;
  house.add(waterMesh);

  // Floating limestone stepping pavers leading from plinth edge to deck
  for (let i = 0; i < 4; i++) {
    addBox(
      0.56,
      0.04,
      0.24,
      stoneMat,
      -0.36,
      0.302,
      1.18 + i * 0.33,
      house
    );
  }

  // ── 3. Ground Floor Pavilion (with deep recessed glass & visible interior) ─
  // Solid core walls forming an L-shaped warm interior cavity
  addBox(1.96, 0.78, 0.18, plasterMat, -0.06, 0.82, -0.68, house); // Rear wall
  addBox(0.18, 0.78, 1.32, plasterMat, -0.95, 0.82, -0.1, house); // Left wall
  addBox(0.56, 0.78, 0.18, plasterMat, -0.66, 0.82, 0.48, house); // Front-left return
  addBox(0.18, 0.78, 0.72, stoneMat, 0.83, 0.82, -0.34, house); // Right stone feature wall
  addBox(0.14, 0.78, 0.14, bronzeFrameMat, 0.83, 0.82, 0.48, house); // Front-right corner column

  // Glowing interior room back-plane + subtle furniture silhouette
  addBox(1.56, 0.68, 0.04, interiorWarmMat, 0.06, 0.79, -0.56, house, false);
  addBox(1.56, 0.03, 0.96, woodMat, 0.06, 0.44, -0.08, house, false); // Interior floor
  addBox(0.52, 0.16, 0.24, plasterDarkMat, 0.22, 0.54, -0.26, house); // Minimalist sofa block
  addBox(0.28, 0.08, 0.18, woodMat, 0.22, 0.49, 0.02, house); // Coffee table block
  addBox(0.84, 0.025, 0.14, interiorAccentMat, 0.18, 1.15, -0.16, house, false); // Recessed ceiling cove light

  // Double-wide recessed floor-to-ceiling sliding glass bay
  addBox(1.18, 0.04, 0.08, bronzeFrameMat, 0.24, 1.19, 0.46, house); // Head rail
  addBox(1.18, 0.04, 0.08, bronzeFrameMat, 0.24, 0.44, 0.46, house); // Sill rail
  addBox(0.035, 0.74, 0.06, bronzeFrameMat, -0.33, 0.815, 0.46, house); // Left jamb
  addBox(0.035, 0.74, 0.06, bronzeFrameMat, 0.24, 0.815, 0.46, house); // Center mullion
  addBox(0.035, 0.74, 0.06, bronzeFrameMat, 0.81, 0.815, 0.46, house); // Right jamb
  const groundGlass = new THREE.Mesh(
    new THREE.BoxGeometry(1.13, 0.72, 0.022),
    windowGlassMat
  );
  groundGlass.position.set(0.24, 0.815, 0.45);
  house.add(groundGlass);

  // Side floor-to-ceiling living window (right facade)
  const rightGlass = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.68, 0.56),
    windowGlassMat
  );
  rightGlass.position.set(0.83, 0.8, 0.18);
  house.add(rightGlass);
  addBox(0.045, 0.035, 0.58, bronzeFrameMat, 0.83, 1.16, 0.18, house);
  addBox(0.045, 0.035, 0.58, bronzeFrameMat, 0.83, 0.44, 0.18, house);

  // Front recessed teak pivot door + brass pull + architectural sidelight
  addBox(0.42, 0.74, 0.07, bronzeFrameMat, -0.58, 0.8, 0.52, house); // Door frame
  addBox(0.35, 0.69, 0.055, woodMat, -0.58, 0.785, 0.545, house); // Solid teak leaf
  addBox(0.016, 0.3, 0.026, plinthTrimMat, -0.46, 0.82, 0.585, house); // Brass pull bar
  // Exterior architectural sconce beside door
  addBox(0.055, 0.14, 0.05, bronzeFrameMat, -0.84, 0.92, 0.59, house);
  addBox(0.042, 0.05, 0.055, sconceMat, -0.84, 0.97, 0.6, house, false);
  addBox(0.042, 0.05, 0.055, sconceMat, -0.84, 0.87, 0.6, house, false);

  // ── 4. Mid Floor Slab, Timber Soffit & Cantilevered Pergola ────────────────
  addBox(2.26, 0.1, 1.72, plasterMat, 0.02, 1.25, 0.02, house);
  addBox(2.22, 0.025, 1.68, woodMat, 0.02, 1.19, 0.02, house, false); // Warm timber soffit underside
  addBox(2.28, 0.025, 1.74, bronzeFrameMat, 0.02, 1.305, 0.02, house); // Crisp dark fascia lip

  // Architectural pergola slats over front deck
  for (let i = 0; i < 6; i++) {
    addBox(0.045, 0.05, 0.52, woodMat, -0.82 + i * 0.15, 1.22, 0.76, house);
  }
  addBox(0.92, 0.045, 0.06, bronzeFrameMat, -0.44, 1.22, 1.0, house);
  addBox(0.05, 0.84, 0.05, bronzeFrameMat, -0.88, 0.8, 0.98, house);

  // ── 5. Upper Cantilevered Suite + Glass Balcony Balustrade ─────────────────
  // Upper recessed rear/left/right core
  addBox(1.56, 0.68, 0.14, plasterMat, -0.22, 1.65, -0.64, house); // Rear
  addBox(0.14, 0.68, 1.18, plasterMat, -0.94, 1.65, -0.12, house); // Left
  addBox(0.14, 0.68, 1.18, plasterMat, 0.5, 1.65, -0.12, house); // Right
  addBox(0.62, 0.68, 0.14, plasterMat, -0.6, 1.65, 0.4, house); // Front-left wall

  // Upper warm interior glowing plane
  addBox(1.3, 0.58, 0.035, interiorWarmMat, -0.22, 1.64, -0.53, house, false);
  addBox(0.7, 0.025, 0.12, interiorAccentMat, 0.08, 1.93, -0.05, house, false);

  // Upper panoramic corner glazing
  const upperFrontGlass = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.62, 0.022),
    windowGlassMat
  );
  upperFrontGlass.position.set(0.08, 1.65, 0.4);
  house.add(upperFrontGlass);
  addBox(0.78, 0.035, 0.06, bronzeFrameMat, 0.08, 1.97, 0.4, house);
  addBox(0.78, 0.035, 0.06, bronzeFrameMat, 0.08, 1.33, 0.4, house);
  addBox(0.03, 0.64, 0.06, bronzeFrameMat, 0.08, 1.65, 0.4, house);

  // Vertical teak privacy louver screen along upper-left facade
  for (let i = 0; i < 7; i++) {
    addBox(0.032, 0.64, 0.08, woodMat, -0.86 + i * 0.082, 1.65, 0.5, house);
  }

  // Frameless glass terrace balustrade on right cantilevered balcony
  const balFront = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 0.28),
    balustradeGlassMat
  );
  balFront.position.set(0.68, 1.45, 0.85);
  house.add(balFront);
  const balSide = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 0.28),
    balustradeGlassMat
  );
  balSide.rotation.y = Math.PI / 2;
  balSide.position.set(1.13, 1.45, 0.26);
  house.add(balSide);
  addBox(0.94, 0.022, 0.032, plinthTrimMat, 0.68, 1.595, 0.85, house);
  addBox(0.032, 0.022, 1.2, plinthTrimMat, 1.13, 1.595, 0.26, house);

  // ── 6. Standing-Seam Architectural Gable Roof + Chimney ────────────────────
  // Subtle asymmetric modern pitched gable roof with timber soffit & ridge cap
  const slope = Math.atan2(0.42, 0.92);
  for (const side of [-1, 1]) {
    const plane = new THREE.Group();
    plane.position.set(-0.22 + side * 0.48, 2.21, -0.06);
    plane.rotation.z = -side * slope;
    addBox(1.18, 0.06, 1.68, slateRoofMat, 0, 0, 0, plane);
    addBox(1.16, 0.022, 1.64, woodMat, 0, -0.036, 0, plane, false); // Soffit underside
    // Instanced crisp standing-seam ribs
    const ribs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.18, 0.024, 0.022),
      bronzeFrameMat,
      9
    );
    const dummy = new THREE.Object3D();
    for (let r = 0; r < 9; r++) {
      dummy.position.set(0, 0.036, -0.74 + r * 0.185);
      dummy.updateMatrix();
      ribs.setMatrixAt(r, dummy.matrix);
    }
    ribs.castShadow = true;
    plane.add(ribs);
    house.add(plane);
  }
  addBox(0.09, 0.07, 1.7, bronzeFrameMat, -0.22, 2.45, -0.06, house); // Crisp ridge beam

  // Gable end infill triangles
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-0.78, 0);
  gableShape.lineTo(0, 0.36);
  gableShape.lineTo(0.78, 0);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
    depth: 1.16,
    bevelEnabled: false,
  });
  const gableMesh = new THREE.Mesh(gableGeo, plasterMat);
  gableMesh.position.set(-0.22, 1.99, -0.64);
  gableMesh.castShadow = true;
  gableMesh.receiveShadow = true;
  house.add(gableMesh);

  // Tall stone chimney stack with champagne brass collar & dark flue cap
  addBox(0.24, 0.72, 0.28, stoneMat, -0.72, 2.28, -0.34, house);
  addBox(0.29, 0.035, 0.33, bronzeFrameMat, -0.72, 2.65, -0.34, house);
  addBox(0.16, 0.08, 0.18, bronzeFrameMat, -0.72, 2.71, -0.34, house);

  // ── 7. Sculpted Trees, Hedge Planters & Warm Bollard Lights ────────────────
  function addTree(tx: number, tz: number, height: number, spread: number) {
    const tree = new THREE.Group();
    tree.position.set(tx, 0.28, tz);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.052, height, 10),
      barkMat
    );
    trunk.position.y = height / 2;
    trunk.castShadow = true;
    tree.add(trunk);

    const clusters = 24;
    const leaves = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(spread * 0.42, 1),
      foliageOliveMat,
      clusters
    );
    const dummy = new THREE.Object3D();
    for (let i = 0; i < clusters; i++) {
      const a = i * 2.39996;
      const rad = spread * (0.18 + rand() * 0.68);
      dummy.position.set(
        Math.cos(a) * rad,
        height * 0.85 + rand() * spread * 1.15,
        Math.sin(a) * rad
      );
      const s = 0.68 + rand() * 0.62;
      dummy.scale.set(s * 1.15, s * 0.8, s * 1.05);
      dummy.rotation.set(rand(), rand(), rand());
      dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
      leaves.setColorAt(
        i,
        new THREE.Color().setHSL(0.31 + (rand() - 0.5) * 0.04, 0.22, 0.34 + rand() * 0.14)
      );
    }
    leaves.castShadow = true;
    leaves.receiveShadow = true;
    tree.add(leaves);
    root.add(tree);
  }

  addTree(-1.72, 0.58, 0.72, 0.42);
  addTree(-1.62, -0.88, 0.94, 0.48);
  addTree(1.66, -0.78, 0.84, 0.44);

  // Low manicured hedge boxes along plinth terrace
  addBox(0.32, 0.18, 0.85, foliageOliveMat, 1.54, 0.36, 0.22, root);
  addBox(0.36, 0.12, 0.9, stoneMat, 1.54, 0.3, 0.22, root);
  addBox(0.84, 0.16, 0.28, foliageOliveMat, -1.24, 0.35, 1.04, root);

  // Warm path bollard lamps
  for (const [bx, bz] of [
    [-0.78, 1.32],
    [0.06, 1.55],
    [1.48, 1.18],
  ]) {
    addBox(0.055, 0.26, 0.055, bronzeFrameMat, bx, 0.4, bz, root);
    addBox(0.048, 0.065, 0.048, sconceMat, bx, 0.54, bz, root, false);
    addBox(0.068, 0.02, 0.068, plinthTrimMat, bx, 0.585, bz, root);
  }

  // ── 8. Beveled Architectural Glass Policy Canopy Shields (6 segments) ──────
  const canopyPanels: THREE.Group[] = [];
  for (let i = 0; i < 6; i++) {
    const panel = new THREE.Group();
    const angle = (i * Math.PI) / 3;
    const isOpenGold = i === 0;
    const radius = 2.42;

    const shell = new THREE.Mesh(
      new THREE.SphereGeometry(
        radius,
        36,
        24,
        angle + 0.04,
        Math.PI / 3 - 0.08,
        0.075,
        Math.PI / 2 - 0.095
      ),
      new THREE.MeshPhysicalMaterial({
        color: isOpenGold ? 0xdfb169 : 0x7fb0b2,
        transparent: true,
        opacity: isOpenGold ? 0.2 : 0.11,
        roughness: 0.1,
        metalness: 0.18,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        envMapIntensity: 1.6,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    panel.add(shell);

    const frameMat = new THREE.MeshStandardMaterial({
      color: isOpenGold ? 0xf2cf8a : 0xa6cbcd,
      roughness: 0.26,
      metalness: 0.78,
      transparent: true,
      opacity: isOpenGold ? 0.95 : 0.64,
    });

    // Crisp TubeGeometry ribs along both meridian edges & lower arc
    for (const phi of [angle + 0.04, angle + Math.PI / 3 - 0.04]) {
      const pts = Array.from({ length: 24 }, (_, j) => {
        const theta = 0.075 + ((Math.PI / 2 - 0.095) * j) / 23;
        return new THREE.Vector3(
          -radius * Math.cos(phi) * Math.sin(theta),
          radius * Math.cos(theta),
          radius * Math.sin(phi) * Math.sin(theta)
        );
      });
      const curve = new THREE.CatmullRomCurve3(pts);
      panel.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.012, 8, false), frameMat));
    }

    const basePts = Array.from({ length: 24 }, (_, j) => {
      const phi = angle + 0.04 + ((Math.PI / 3 - 0.08) * j) / 23;
      const theta = Math.PI / 2 - 0.02;
      return new THREE.Vector3(
        -radius * Math.cos(phi) * Math.sin(theta),
        radius * Math.cos(theta),
        radius * Math.sin(phi) * Math.sin(theta)
      );
    });
    const baseCurve = new THREE.CatmullRomCurve3(basePts);
    panel.add(new THREE.Mesh(new THREE.TubeGeometry(baseCurve, 24, 0.014, 8, false), frameMat));

    panel.userData.angle = angle + Math.PI / 6;
    root.add(panel);
    canopyPanels.push(panel);
  }

  // Architectural champagne-brass crown oculus ring anchoring the canopy apex
  const crownOculus = new THREE.Mesh(
    new THREE.TorusGeometry(0.18, 0.018, 12, 48),
    plinthTrimMat
  );
  crownOculus.rotation.x = Math.PI / 2;
  crownOculus.position.y = 2.73;
  root.add(crownOculus);

  // ── 9. High-Resolution Floating Parchment Clause Dossiers (768×960) ────────
  function makeDossier(title: string, subtitle: string, accentIndex: number) {
    const group = new THREE.Group();
    // Thin chamfered card backing
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 1.08, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xf7efe0, roughness: 0.55, metalness: 0.05 })
    );
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const frameRim = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 1.1, 0.022),
      plinthTrimMat
    );
    frameRim.position.z = -0.014;
    group.add(frameRim);

    const { canvas, ctx } = makeCanvas(768, 960);
    ctx.fillStyle = "#faf5ea";
    ctx.fillRect(0, 0, 768, 960);

    // Editorial border rule
    ctx.strokeStyle = "#d5c6a8";
    ctx.lineWidth = 4;
    ctx.strokeRect(32, 32, 704, 896);

    // Gold top bar
    ctx.fillStyle = "#c79246";
    ctx.fillRect(64, 72, 92, 6);

    ctx.fillStyle = "#496a81";
    ctx.font = "600 28px monospace";
    ctx.fillText("CLAUSE FILE", 64, 134);

    ctx.fillStyle = "#1b2542";
    ctx.font = "600 54px Georgia, serif";
    ctx.fillText(title, 64, 232);

    ctx.fillStyle = "#66999b";
    ctx.font = "500 30px sans-serif";
    ctx.fillText(subtitle, 64, 290);

    // Clean redacted lines representing wording to inspect
    for (let l = 0; l < 6; l++) {
      ctx.fillStyle = l === accentIndex ? "#dfb169" : "#dcd4c4";
      const lw = l % 3 === 0 ? 600 : l % 2 === 0 ? 520 : 440;
      ctx.fillRect(64, 376 + l * 62, lw, 20);
    }

    // Bottom verification stamp
    ctx.strokeStyle = "#d5c6a8";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(64, 796);
    ctx.lineTo(704, 796);
    ctx.stroke();

    ctx.fillStyle = "#8a5e1e";
    ctx.font = "600 28px monospace";
    ctx.fillText("SOURCE PENDING", 64, 858);

    const tex = track(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;

    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.84, 1.05),
      new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
    );
    face.position.z = 0.022;
    group.add(face);
    root.add(group);
    return group;
  }

  const dossiers = [
    makeDossier("Room limits", "Category & linked fees", 1),
    makeDossier("Waiting clock", "Initial & PED terms", 2),
    makeDossier("Cost sharing", "Co-pay & deductibles", 0),
  ];

  // ── 10. Subtle Floating Golden Atmospheric Motes ───────────────────────────
  const moteCount = 68;
  const motePositions = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const r = 1.9 + rand() * 1.9;
    const a = rand() * Math.PI * 2;
    motePositions[i * 3] = Math.cos(a) * r;
    motePositions[i * 3 + 1] = 0.55 + rand() * 2.55;
    motePositions[i * 3 + 2] = Math.sin(a) * r;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    color: 0xf2d399,
    size: 0.048,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  root.add(motes);

  return {
    root,
    house,
    handles: {
      waterMaterial,
      interiorGlowMaterials,
      sconceMaterials,
      brassRing,
      canopyPanels,
      dossiers,
      motes,
      disposeTextures: () => {
        createdTextures.forEach((t) => t.dispose());
      },
    },
  };
}
