import * as THREE from 'three';
import {
  HEX_RADIUS,
  HEX_APOTHEM,
  LEVEL_HEIGHT,
  FOUNDATION_TOP,
  HEX_DIRS,
  HEX_DIR_NORMALS,
  axialToWorld,
  levelBaseY,
  levelCenterY,
  blockKey,
  hashCoord,
} from './hexGrid.js';
import { PALETTE_BY_ID, GARDEN_STYLE_BY_ID } from './palette.js';

const MAX_INST = 900;
const DUMMY = new THREE.Object3D();
const COLOR_TMP = new THREE.Color();

function createBeaconBeamMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color('#ffda85') },
      uIntensity: { value: 0.25 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        // vUv.y = 1 at narrow lantern apex, 0 at wide far end
        float along = smoothstep(0.0, 0.85, vUv.y);
        float nearFade = smoothstep(1.0, 0.90, vUv.y);
        vec3 viewDir = normalize(vViewPos);
        float edge = pow(abs(dot(normalize(vNormalView), viewDir)), 1.35);
        float alpha = along * nearFade * edge * uIntensity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

export class IslandBuilder {
  constructor(store, textures) {
    this.store = store;
    this.textures = textures;
    this.root = new THREE.Group();
    this.root.name = 'IslandArchitecture';

    // Invisible raycast proxy meshes (one per block)
    this.proxyGroup = new THREE.Group();
    this.proxyGroup.name = 'BlockRaycastProxies';
    this.proxyMeshes = [];
    this.proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    this.proxyGeoFoundation = new THREE.CylinderGeometry(HEX_RADIUS * 1.01, HEX_RADIUS * 1.01, 0.95, 6);
    this.proxyGeoStory = new THREE.CylinderGeometry(HEX_RADIUS * 0.95, HEX_RADIUS * 0.95, LEVEL_HEIGHT, 6);

    // Dynamic groups
    this.lighthouseGroup = new THREE.Group();
    this.root.add(this.lighthouseGroup);
    this.lighthouseBeacons = [];
    this.lighthouseCount = 0;
    this.gardenCount = 0;
    this.currentBeaconLightIntensity = 1.4;

    // Pre-allocated fixed PointLight pool so NUM_POINT_LIGHTS never changes at runtime
    // (prevents Three.js from synchronously recompiling all 18 MeshStandardMaterials when a lighthouse spawns!)
    this.beaconLightPool = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffcb6e, 0, 18, 1.5);
      this.root.add(l);
      this.beaconLightPool.push(l);
    }

    // Boats bobbing in harbor
    this.boatsGroup = new THREE.Group();
    this.root.add(this.boatsGroup);
    this.boats = [];

    // Spring animation state: blockKey -> { t: 0..1, duration }
    this.springs = new Map();
    this.lighthouseIntro = null;
    this.blockInstances = new Map(); // blockKey -> Array<{ mesh, idx, basePos, baseRot, baseScale }>

    // Splash / dust particles
    this.particles = [];
    this.particleMesh = null;

    this._initMaterials();
    this._initInstancedMeshes();
    this._initParticles();
    this._initLighthouseSharedAssets();
    this._initSailboats();
  }

  _initMaterials() {
    const t = this.textures;
    this.mats = {
      stone: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: t.stoneMap,
        bumpMap: t.stoneBump,
        bumpScale: 0.04,
        roughness: 0.88,
        metalness: 0.02,
      }),
      stoneLight: new THREE.MeshStandardMaterial({
        color: 0xe8dfd0,
        roughness: 0.82,
        metalness: 0.02,
      }),
      cobble: new THREE.MeshStandardMaterial({
        color: 0xf4ede0,
        map: t.cobbleMap,
        roughness: 0.86,
        metalness: 0.02,
      }),
      plaster: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: t.plasterMap,
        bumpMap: t.plasterBump,
        bumpScale: 0.022,
        roughness: 0.78,
        metalness: 0.01,
      }),
      roof: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: t.roofMap,
        bumpMap: t.roofBump,
        bumpScale: 0.055,
        roughness: 0.72,
        metalness: 0.04,
      }),
      wood: new THREE.MeshStandardMaterial({
        color: 0xc99c72,
        map: t.woodMap,
        roughness: 0.85,
        metalness: 0.02,
      }),
      shutter: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.75,
        metalness: 0.04,
      }),
      iron: new THREE.MeshStandardMaterial({
        color: 0x2c343c,
        roughness: 0.55,
        metalness: 0.55,
      }),
      windowGlass: new THREE.MeshStandardMaterial({
        color: 0x263847,
        emissive: new THREE.Color(0xffbe5c),
        emissiveIntensity: 0.14,
        roughness: 0.18,
        metalness: 0.25,
      }),
      lanternGlow: new THREE.MeshStandardMaterial({
        color: 0xfff2cc,
        emissive: new THREE.Color(0xffca66),
        emissiveIntensity: 0.6,
        roughness: 0.2,
      }),
      grass: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.0,
      }),
      cypress: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.88,
        metalness: 0.0,
      }),
      blossom: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.82,
        metalness: 0.0,
      }),
      lighthouseDrum: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: t.lighthouseMap,
        bumpMap: t.plasterBump,
        bumpScale: 0.018,
        roughness: 0.68,
        metalness: 0.02,
      }),
      lighthouseCupola: new THREE.MeshStandardMaterial({
        color: 0xbd3e2f,
        roughness: 0.45,
        metalness: 0.25,
      }),
      lighthouseLantern: new THREE.MeshStandardMaterial({
        color: 0xfff8dc,
        emissive: new THREE.Color(0xffcf6e),
        emissiveIntensity: 1.2,
        roughness: 0.12,
      }),
      beaconBeam: createBeaconBeamMaterial(),
    };
  }

  _makeInst(geo, mat, maxCount = MAX_INST, castShadow = true, receiveShadow = true, useColor = false) {
    const mesh = new THREE.InstancedMesh(geo, mat, maxCount);
    mesh.count = 0;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;
    if (useColor) {
      // Pre-allocate instanceColor buffer cleanly
      mesh.setColorAt(0, COLOR_TMP.setHex(0xffffff));
    }
    this.root.add(mesh);
    return mesh;
  }

  _initInstancedMeshes() {
    const R = HEX_RADIUS;
    const H = LEVEL_HEIGHT;

    this.inst = {
      // Foundation & Seawall
      seawall: this._makeInst(new THREE.CylinderGeometry(R * 0.995, R * 1.075, 1.04, 6), this.mats.stone, 350, true, true, false),
      coping: this._makeInst(new THREE.CylinderGeometry(R * 1.03, R * 1.01, 0.11, 6), this.mats.stoneLight, 350, true, true, false),
      plaza: this._makeInst(new THREE.CylinderGeometry(R * 0.92, R * 0.92, 0.04, 6), this.mats.cobble, 300, false, true, false),

      // Waterfront details (piers, steps, parapets, lanterns)
      dockDeck: this._makeInst(new THREE.BoxGeometry(0.92, 0.09, 0.72), this.mats.wood, 300, true, true, false),
      dockPiling: this._makeInst(new THREE.CylinderGeometry(0.065, 0.075, 1.1, 7), this.mats.wood, 600, true, true, false),
      stoneStep: this._makeInst(new THREE.BoxGeometry(0.76, 0.14, 0.24), this.mats.stoneLight, 600, true, true, false),
      parapet: this._makeInst(new THREE.BoxGeometry(0.86, 0.22, 0.13), this.mats.stoneLight, 400, true, true, false),
      lanternPost: this._makeInst(new THREE.CylinderGeometry(0.028, 0.042, 0.78, 6), this.mats.iron, 200, true, false, false),
      lanternBulb: this._makeInst(new THREE.SphereGeometry(0.085, 8, 8), this.mats.lanternGlow, 200, false, false, false),

      // Gardens & Flora
      gardenLawn: this._makeInst(new THREE.CylinderGeometry(R * 0.87, R * 0.89, 0.14, 6), this.mats.grass, 250, false, true, true),
      cypressTrunk: this._makeInst(new THREE.CylinderGeometry(0.045, 0.07, 0.45, 6), this.mats.wood, 350, true, true, false),
      cypressFoliage: this._makeInst(new THREE.ConeGeometry(0.24, 1.15, 7), this.mats.cypress, 500, true, true, true),
      shrub: this._makeInst(new THREE.DodecahedronGeometry(0.22, 1), this.mats.cypress, 600, true, true, true),
      blossom: this._makeInst(new THREE.DodecahedronGeometry(0.11, 0), this.mats.blossom, 600, false, false, true),

      // Cottage Walls & Cornices
      wall: this._makeInst(new THREE.CylinderGeometry(R * 0.935, R * 0.945, H, 6), this.mats.plaster, 700, true, true, true),
      cornice: this._makeInst(new THREE.CylinderGeometry(R * 0.968, R * 0.955, 0.11, 6), this.mats.stoneLight, 700, true, true, false),

      // Windows, Shutters, Doors, Balconies
      winFrame: this._makeInst(new THREE.BoxGeometry(0.36, 0.46, 0.08), this.mats.stoneLight, 1800, false, true, false),
      winGlass: this._makeInst(new THREE.BoxGeometry(0.27, 0.37, 0.095), this.mats.windowGlass, 1800, false, false, false),
      shutter: this._makeInst(new THREE.BoxGeometry(0.11, 0.40, 0.04), this.mats.shutter, 3200, true, false, true),
      doorFrame: this._makeInst(new THREE.BoxGeometry(0.42, 0.68, 0.09), this.mats.stoneLight, 400, false, true, false),
      doorLeaf: this._makeInst(new THREE.BoxGeometry(0.31, 0.60, 0.105), this.mats.wood, 400, false, true, false),
      balconySlab: this._makeInst(new THREE.BoxGeometry(0.54, 0.07, 0.24), this.mats.stoneLight, 600, true, true, false),
      balconyRail: this._makeInst(new THREE.BoxGeometry(0.52, 0.18, 0.03), this.mats.iron, 600, false, false, false),

      // Roofs, Chimneys, Terrace Pergolas
      roof: this._makeInst(new THREE.ConeGeometry(R * 1.07, 0.72, 6), this.mats.roof, 400, true, true, true),
      roofFinial: this._makeInst(new THREE.SphereGeometry(0.08, 7, 7), this.mats.stoneLight, 400, false, false, false),
      chimney: this._makeInst(new THREE.BoxGeometry(0.22, 0.56, 0.22), this.mats.stoneLight, 300, true, true, false),
      chimneyPot: this._makeInst(new THREE.CylinderGeometry(0.065, 0.08, 0.14, 7), this.mats.roof, 300, false, false, true),
      terraceFloor: this._makeInst(new THREE.CylinderGeometry(R * 0.90, R * 0.90, 0.06, 6), this.mats.cobble, 250, false, true, false),
      pergolaBeam: this._makeInst(new THREE.BoxGeometry(0.07, 0.07, 1.2), this.mats.wood, 400, true, false, false),
    };
  }

  _initLighthouseSharedAssets() {
    this.lhGeo = {
      drum: new THREE.CylinderGeometry(0.54, 0.76, LEVEL_HEIGHT * 2.02, 16),
      gallery: new THREE.CylinderGeometry(0.78, 0.62, 0.18, 16),
      railing: new THREE.TorusGeometry(0.72, 0.028, 6, 18),
      lantern: new THREE.CylinderGeometry(0.45, 0.45, 0.58, 12),
      cupola: new THREE.SphereGeometry(0.48, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      finial: new THREE.CylinderGeometry(0.015, 0.045, 0.46, 6),
      beamCone: new THREE.ConeGeometry(2.3, 13.5, 18, 1, true),
    };
    // Shift cone so apex is at origin and extends along +Z
    this.lhGeo.beamCone.translate(0, -6.75, 0);
    this.lhGeo.beamCone.rotateX(-Math.PI / 2);
  }

  _initParticles() {
    const geo = new THREE.IcosahedronGeometry(0.11, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.6,
      metalness: 0.0,
    });
    this.particleMesh = new THREE.InstancedMesh(geo, mat, 96);
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;
    this.particleMesh.setColorAt(0, COLOR_TMP.setHex(0xffffff));
    this.root.add(this.particleMesh);
  }

  _initSailboats() {
    // Sculpted double-curved Mediterranean sailboat hull (Pointed bow + flared sheer + tucked transom)
    const hullGeo = this._createSculptedHullGeometry();
    const deckGeo = this._createSculptedDeckGeometry();
    const mainSailGeo = this._createBillowedSailGeometry(0.76, 1.38, -1);
    const jibSailGeo = this._createBillowedSailGeometry(0.48, 1.06, 1);

    const hullBaseMat = new THREE.MeshStandardMaterial({ color: 0xf6efe3, roughness: 0.48, metalness: 0.04 });
    const woodMat = this.mats.wood;
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xdab06a, roughness: 0.3, metalness: 0.72 });
    const sailMat = new THREE.MeshStandardMaterial({
      color: 0xfff8ed,
      emissive: 0xffd7a8,
      emissiveIntensity: 0.06,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const wakeMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const wakeGeo = new THREE.RingGeometry(0.42, 0.72, 18);
    wakeGeo.rotateX(-Math.PI / 2);
    wakeGeo.scale(0.85, 1, 1.75);

    const boatDefs = [
      { orbitR: 8.6, angle: 0.72, speed: 0.040, scale: 0.94, phase: 0.0, color: 0xc9523b },
      { orbitR: 9.2, angle: 2.38, speed: -0.034, scale: 0.88, phase: 2.1, color: 0x2f6089 },
      { orbitR: 9.8, angle: -0.45, speed: 0.030, scale: 0.84, phase: 4.3, color: 0x418273 },
    ];

    for (const def of boatDefs) {
      const g = new THREE.Group();

      const accentMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.45, metalness: 0.06 });

      // Curved hull + colored waterline sheer stripe
      const hull = new THREE.Mesh(hullGeo, hullBaseMat);
      hull.castShadow = true;
      hull.receiveShadow = true;
      g.add(hull);

      const keelStripe = new THREE.Mesh(hullGeo, accentMat);
      keelStripe.scale.set(1.015, 0.34, 1.004);
      keelStripe.position.y = -0.03;
      g.add(keelStripe);

      const deck = new THREE.Mesh(deckGeo, woodMat);
      deck.position.y = 0.145;
      deck.receiveShadow = true;
      g.add(deck);

      // Cozy coachroof cabin + glowing warm portholes
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.56), hullBaseMat);
      cabin.position.set(0, 0.21, -0.05);
      cabin.castShadow = true;
      g.add(cabin);

      const cabinRoof = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.04, 0.58), accentMat);
      cabinRoof.position.set(0, 0.29, -0.05);
      g.add(cabinRoof);

      const portGeo = new THREE.BoxGeometry(0.34, 0.045, 0.1);
      for (const pz of [-0.17, 0.04]) {
        const port = new THREE.Mesh(portGeo, this.mats.windowGlass);
        port.position.set(0, 0.21, pz);
        g.add(port);
      }

      // Tapered wooden mast + horizontal boom + brass cap
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 1.66, 8), woodMat);
      mast.position.set(0, 0.96, 0.08);
      mast.castShadow = true;
      g.add(mast);

      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.82, 6), woodMat);
      boom.rotation.x = Math.PI / 2;
      boom.position.set(0, 0.34, -0.32);
      g.add(boom);

      // Masthead pennant flag
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 3), accentMat);
      flag.rotation.x = -Math.PI / 2;
      flag.position.set(0, 1.76, -0.02);
      g.add(flag);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 6), brassMat);
      cap.position.set(0, 1.80, 0.08);
      g.add(cap);

      // Billowing cambered sails
      const mainSail = new THREE.Mesh(mainSailGeo, sailMat);
      mainSail.position.set(0, 0.35, 0.07);
      mainSail.castShadow = true;
      g.add(mainSail);

      const jibSail = new THREE.Mesh(jibSailGeo, sailMat);
      jibSail.position.set(0, 0.30, 0.14);
      jibSail.castShadow = true;
      g.add(jibSail);

      // Subtle animated water wake collar
      const wake = new THREE.Mesh(wakeGeo, wakeMat);
      wake.position.set(0, 0.02, -0.1);
      g.add(wake);

      const sx = Math.cos(def.angle) * def.orbitR;
      const sz = Math.sin(def.angle) * def.orbitR;
      g.position.set(sx, 0.0, sz);
      g.scale.setScalar(def.scale);
      this.boatsGroup.add(g);
      this.boats.push({
        group: g,
        wake,
        flag,
        orbitR: def.orbitR,
        angle: def.angle,
        speed: def.speed,
        dir: def.speed >= 0 ? 1 : -1,
        curSpeed: Math.abs(def.speed) * def.orbitR,
        flipCooldown: 0,
        phase: def.phase,
        x: sx,
        z: sz,
        heading: Math.atan2(-Math.sin(def.angle) * def.speed, Math.cos(def.angle) * def.speed),
      });
    }
    this.landObstacles = [];
    this.maxIslandRadius = 5.5;
  }

  _createSculptedHullGeometry() {
    // Lofted cross-sections from stern (z = -0.74) to pointed bow (z = +0.92)
    const sections = [
      { z: -0.74, w: 0.16, yTop: 0.16, yBot: -0.06 },
      { z: -0.45, w: 0.28, yTop: 0.14, yBot: -0.12 },
      { z: 0.00, w: 0.33, yTop: 0.14, yBot: -0.14 },
      { z: 0.42, w: 0.24, yTop: 0.16, yBot: -0.11 },
      { z: 0.74, w: 0.09, yTop: 0.20, yBot: -0.04 },
      { z: 0.94, w: 0.005, yTop: 0.24, yBot: 0.06 },
    ];
    const positions = [];
    const ringPts = (s) => [
      [-s.w, s.yTop, s.z],
      [-s.w * 0.76, s.yBot * 0.65, s.z],
      [0, s.yBot, s.z],
      [s.w * 0.76, s.yBot * 0.65, s.z],
      [s.w, s.yTop, s.z],
    ];
    const pushTri = (a, b, c) => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };
    const rings = sections.map(ringPts);
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i];
      const r1 = rings[i + 1];
      for (let j = 0; j < r0.length - 1; j++) {
        pushTri(r0[j], r1[j], r1[j + 1]);
        pushTri(r0[j], r1[j + 1], r0[j + 1]);
      }
    }
    // Stern transom cap
    const s0 = rings[0];
    pushTri(s0[0], s0[4], s0[2]);
    pushTri(s0[0], s0[2], s0[1]);
    pushTri(s0[2], s0[4], s0[3]);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }

  _createSculptedDeckGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(-0.15, -0.72);
    shape.quadraticCurveTo(-0.34, 0.0, 0.0, 0.90);
    shape.quadraticCurveTo(0.34, 0.0, 0.15, -0.72);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape, 10);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  _createBillowedSailGeometry(footLen, hoist, dirZ) {
    // Subdivided curved sail with gentle wind belly
    const segU = 6;
    const segV = 8;
    const positions = [];
    const pt = (u, v) => {
      const y = v * hoist;
      const zLen = footLen * (1.0 - v * 0.92);
      const z = u * zLen * dirZ;
      const belly = Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.13;
      return [belly, y, z];
    };
    const pushTri = (a, b, c) => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    };
    for (let iv = 0; iv < segV; iv++) {
      const v0 = iv / segV;
      const v1 = (iv + 1) / segV;
      for (let iu = 0; iu < segU; iu++) {
        const u0 = iu / segU;
        const u1 = (iu + 1) / segU;
        const a = pt(u0, v0), b = pt(u1, v0), c = pt(u1, v1), d = pt(u0, v1);
        pushTri(a, b, c);
        pushTri(a, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.computeVertexNormals();
    return geo;
  }

  spawnBurst(q, r, y, colorHex, isWater = false) {
    const { x, z } = axialToWorld(q, r);
    const cy = y === 0 ? 0.12 : levelCenterY(y);
    const count = isWater ? 14 : 10;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= 96) this.particles.shift();
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (isWater ? 1.8 : 1.3) + Math.random() * 1.4;
      this.particles.push({
        x: x + Math.cos(ang) * (isWater ? 0.72 : 0.45),
        y: cy + (Math.random() - 0.3) * 0.3,
        z: z + Math.sin(ang) * (isWater ? 0.72 : 0.45),
        vx: Math.cos(ang) * spd,
        vy: (isWater ? 2.4 : 2.1) + Math.random() * 1.5,
        vz: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.42 + Math.random() * 0.25,
        size: (isWater ? 0.85 : 0.7) + Math.random() * 0.55,
        color: isWater ? 0xf2fbff : colorHex,
      });
    }
  }

  triggerSpring(q, r, y) {
    this.springs.set(blockKey(q, r, y), { t: 0, duration: 0.42 });
  }

  triggerIntroCascade() {
    this.springs.clear();
    for (const b of this.store.blocks.values()) {
      const dist = Math.hypot(b.q, b.r);
      const delay = b.y * 0.11 + dist * 0.018;
      this.springs.set(blockKey(b.q, b.r, b.y), { t: -delay, duration: 0.46 });
    }
    this.lighthouseIntro = { t: -0.34, duration: 0.58 };
    this.lighthouseGroup.position.y = -0.85;
    this.lighthouseGroup.scale.set(1, 0.001, 1);
    this._applyAllSprings();
  }

  _push(mesh, key, px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, colorHex = null) {
    const idx = mesh.count;
    if (idx >= mesh.instanceMatrix.count) return;
    mesh.count = idx + 1;

    DUMMY.position.set(px, py, pz);
    DUMMY.rotation.set(rx, ry, rz);
    DUMMY.scale.set(sx, sy, sz);
    DUMMY.updateMatrix();
    mesh.setMatrixAt(idx, DUMMY.matrix);

    if (colorHex !== null) {
      COLOR_TMP.set(colorHex);
      mesh.setColorAt(idx, COLOR_TMP);
    }

    if (key) {
      let arr = this.blockInstances.get(key);
      if (!arr) {
        arr = [];
        this.blockInstances.set(key, arr);
      }
      arr.push({ mesh, idx, px, py, pz, rx, ry, rz, sx, sy, sz });
    }
  }

  rebuild() {
    // Reset all instanced mesh counters
    for (const mesh of Object.values(this.inst)) {
      mesh.count = 0;
    }
    this.blockInstances.clear();

    // Clear old lighthouses & mute pooled lights (zero scene light count change!)
    while (this.lighthouseGroup.children.length > 0) {
      this.lighthouseGroup.remove(this.lighthouseGroup.children[0]);
    }
    for (let i = 0; i < this.beaconLightPool.length; i++) {
      this.beaconLightPool[i].intensity = 0;
    }
    this.lighthouseBeacons = [];
    this.lighthouseCount = 0;
    this.gardenCount = 0;

    // Clear old raycast proxies
    while (this.proxyGroup.children.length > 0) {
      this.proxyGroup.remove(this.proxyGroup.children[0]);
    }
    this.proxyMeshes = [];

    const store = this.store;
    // Collect unique occupied columns
    const columns = new Map();
    for (const b of store.blocks.values()) {
      const ck = `${b.q},${b.r}`;
      if (!columns.has(ck)) {
        columns.set(ck, { q: b.q, r: b.r, height: store.getColumnHeight(b.q, b.r) });
      }
    }

    // Build raycast proxies for every block
    for (const b of store.blocks.values()) {
      const { x, z } = axialToWorld(b.q, b.r);
      const isBase = b.y === 0;
      const proxy = new THREE.Mesh(
        isBase ? this.proxyGeoFoundation : this.proxyGeoStory,
        this.proxyMat
      );
      proxy.position.set(x, isBase ? -0.12 : levelCenterY(b.y), z);
      proxy.userData = { q: b.q, r: b.r, y: b.y };
      this.proxyGroup.add(proxy);
      this.proxyMeshes.push(proxy);
    }

    // Build geometry per column with smart auto-tiling rules
    for (const col of columns.values()) {
      const { q, r, height } = col;
      const { x, z } = axialToWorld(q, r);
      const isLighthouse = store.isLighthouseColumn(q, r);
      const isGarden = store.isCourtyardGarden(q, r);

      // 1) GROUND LEVEL (y = 0): Stone seawall, coping, plaza or garden, piers/steps/lanterns
      const k0 = blockKey(q, r, 0);
      this._push(this.inst.seawall, k0, x, -0.22, z);
      this._push(this.inst.coping, k0, x, FOUNDATION_TOP - 0.04, z);

      if (height === 1) {
        if (isGarden) {
          this.gardenCount++;
          this._buildCourtyardGarden(q, r, x, z, k0);
        } else {
          this._push(this.inst.plaza, k0, x, FOUNDATION_TOP + 0.025, z);
          // Place a warm wrought-iron harbor lantern on select open waterfront plazas
          const waterEdges = 6 - store.countNeighbors(q, r, 0);
          if (waterEdges >= 1 && hashCoord(q, r, 91) < 0.42) {
            const lx = x + (hashCoord(q, r, 92) - 0.5) * 0.55;
            const lz = z + (hashCoord(q, r, 93) - 0.5) * 0.55;
            this._push(this.inst.lanternPost, k0, lx, FOUNDATION_TOP + 0.42, lz);
            this._push(this.inst.lanternBulb, k0, lx, FOUNDATION_TOP + 0.84, lz);
          }
        }
      }

      // Waterfront edges facing open water
      let waterSideCount = 0;
      for (let dir = 0; dir < 6; dir++) {
        const d = HEX_DIRS[dir];
        if (!store.hasBlock(q + d.dq, r + d.dr, 0)) waterSideCount++;
      }

      for (let dir = 0; dir < 6; dir++) {
        const d = HEX_DIRS[dir];
        if (store.hasBlock(q + d.dq, r + d.dr, 0)) continue;

        const { nx, nz, rotY } = HEX_DIR_NORMALS[dir];
        const edgeX = x + nx * HEX_APOTHEM;
        const edgeZ = z + nz * HEX_APOTHEM;
        const hEdge = hashCoord(q, r, dir, 17);

        if (height === 1 && !isGarden && waterSideCount >= 2 && hEdge < 0.28) {
          // Wooden timber dock jutting gently over water + pilings
          const dockX = edgeX + nx * 0.34;
          const dockZ = edgeZ + nz * 0.34;
          this._push(this.inst.dockDeck, k0, dockX, 0.14, dockZ, 0, rotY, 0);
          // Two timber pilings
          const tx = -nz;
          const tz = nx;
          this._push(this.inst.dockPiling, k0, dockX + nx * 0.25 + tx * 0.36, -0.18, dockZ + nz * 0.25 + tz * 0.36);
          this._push(this.inst.dockPiling, k0, dockX + nx * 0.25 - tx * 0.36, -0.18, dockZ + nz * 0.25 - tz * 0.36);
        } else if (height === 1 && !isGarden && hEdge >= 0.28 && hEdge < 0.50) {
          // Carved limestone stairs descending to the waterline
          for (let s = 0; s < 3; s++) {
            const sx = edgeX + nx * (0.12 + s * 0.19);
            const sz = edgeZ + nz * (0.12 + s * 0.19);
            this._push(this.inst.stoneStep, k0, sx, 0.24 - s * 0.13, sz, 0, rotY, 0);
          }
        } else if (height === 1 && !isGarden && hEdge >= 0.50 && hEdge < 0.74) {
          // Low coastal limestone promenade parapet
          this._push(this.inst.parapet, k0, edgeX - nx * 0.08, FOUNDATION_TOP + 0.12, edgeZ - nz * 0.08, 0, rotY, 0);
        }
      }

      // 2) UPPER STORIES (y = 1 .. height - 1)
      const topY = height - 1;
      for (let y = 1; y < height; y++) {
        const block = store.getBlock(q, r, y);
        const pal = PALETTE_BY_ID[block.color] || PALETTE_BY_ID.terracotta;
        const bk = blockKey(q, r, y);
        const cy = levelCenterY(y);
        const baseY = levelBaseY(y);

        // If this column is a Coastal Lighthouse, top 2 stories morph into striped tapered lighthouse tower!
        if (isLighthouse && y >= topY - 1) {
          if (y === topY) {
            this.lighthouseCount++;
            this._buildLighthouse(x, z, levelBaseY(topY - 1), q, r);
          }
          continue;
        }

        // Standard Pastel Plaster Wall Core + Limestone Cornice Band
        this._push(this.inst.wall, bk, x, cy, z, 0, 0, 0, 1, 1, 1, pal.hex);
        this._push(this.inst.cornice, bk, x, baseY + LEVEL_HEIGHT - 0.03, z);

        // Neighbor-aware facade openings (Windows, Shutters, Doors, Balconies)
        for (let dir = 0; dir < 6; dir++) {
          const d = HEX_DIRS[dir];
          const nq = q + d.dq;
          const nr = r + d.dr;
          // Skip interior faces touching another cottage at the same level
          if (store.hasBlock(nq, nr, y)) continue;

          const { nx, nz, rotY } = HEX_DIR_NORMALS[dir];
          const faceR = HEX_APOTHEM * 0.945;
          const fx = x + nx * faceR;
          const fz = z + nz * faceR;
          const tx = -nz;
          const tz = nx;
          const faceHash = hashCoord(q, r, y * 13 + dir, 43);

          // Ground floor doorway when facing an open plaza/quay/garden
          const facesOpenGround = y === 1 && store.hasBlock(nq, nr, 0) && !store.hasBlock(nq, nr, 1);
          if (facesOpenGround && faceHash < 0.58) {
            this._push(this.inst.doorFrame, bk, fx, baseY + 0.35, fz, 0, rotY, 0);
            this._push(this.inst.doorLeaf, bk, fx, baseY + 0.31, fz, 0, rotY, 0);
            continue;
          }

          // Recessed Glowing Window + Wooden Shutters
          if (faceHash < 0.78) {
            const wy = cy + 0.04;
            this._push(this.inst.winFrame, bk, fx, wy, fz, 0, rotY, 0);
            this._push(this.inst.winGlass, bk, fx, wy, fz, 0, rotY, 0);

            // Flanking louvered shutters
            const shutDist = 0.245;
            const sfx = fx + nx * 0.03;
            const sfz = fz + nz * 0.03;
            this._push(this.inst.shutter, bk, sfx + tx * shutDist, wy, sfz + tz * shutDist, 0, rotY, 0, 1, 1, 1, pal.shutterHex);
            this._push(this.inst.shutter, bk, sfx - tx * shutDist, wy, sfz - tz * shutDist, 0, rotY, 0, 1, 1, 1, pal.shutterHex);

            // Optional charming wrought-iron balcony + flower bloom on upper floors
            if (y >= 2 && faceHash > 0.45 && faceHash < 0.70) {
              const bx = fx + nx * 0.11;
              const bz = fz + nz * 0.11;
              this._push(this.inst.balconySlab, bk, bx, baseY + 0.14, bz, 0, rotY, 0);
              this._push(this.inst.balconyRail, bk, bx + nx * 0.09, baseY + 0.25, bz + nz * 0.09, 0, rotY, 0);
              // Tiny Mediterranean window-box blooms
              this._push(this.inst.blossom, bk, bx + tx * 0.12, baseY + 0.26, bz + tz * 0.12, 0, 0, 0, 0.75, 0.65, 0.75, '#e86f7c');
              this._push(this.inst.blossom, bk, bx - tx * 0.12, baseY + 0.25, bz - tz * 0.12, 0, 0, 0, 0.7, 0.6, 0.7, '#f2b857');
            }
          }
        }
      }

      // 3) TOP-MOST ROOF AUTO-TILING (for non-lighthouse buildings height >= 2)
      if (height >= 2 && !isLighthouse) {
        const topBlock = store.getBlock(q, r, topY);
        const pal = PALETTE_BY_ID[topBlock.color] || PALETTE_BY_ID.terracotta;
        const tk = blockKey(q, r, topY);
        const roofBaseY = levelBaseY(topY) + LEVEL_HEIGHT;

        // Check if nestled beside >= 2 taller buildings -> Mediterranean Rooftop Pergola Terrace!
        let tallerNeighbors = 0;
        for (const d of HEX_DIRS) {
          if (store.getColumnHeight(q + d.dq, r + d.dr) > height) tallerNeighbors++;
        }

        if (tallerNeighbors >= 2 && height <= 3 && hashCoord(q, r, 73) < 0.65) {
          this._buildRooftopTerrace(q, r, x, z, roofBaseY, tk);
        } else {
          // Pitched Terracotta / Coastal Slate Roof
          const pitchScale = 0.88 + hashCoord(q, r, 31) * 0.32;
          const roofH = 0.72 * pitchScale;
          this._push(
            this.inst.roof,
            tk,
            x,
            roofBaseY + roofH * 0.5 - 0.02,
            z,
            0,
            0,
            0,
            1,
            pitchScale,
            1,
            pal.roofHex
          );
          this._push(this.inst.roofFinial, tk, x, roofBaseY + roofH + 0.02, z);

          // Cozy coastal chimney on ~45% of roofs
          if (hashCoord(q, r, 59) < 0.46) {
            const ang = hashCoord(q, r, 61) * Math.PI * 2;
            const cx = x + Math.cos(ang) * 0.42;
            const cz = z + Math.sin(ang) * 0.42;
            this._push(this.inst.chimney, tk, cx, roofBaseY + 0.36, cz);
            this._push(this.inst.chimneyPot, tk, cx, roofBaseY + 0.68, cz, 0, 0, 0, 1, 1, 1, '#c45b3e');
          }
        }
      }
    }

    // Apply any active spring scales immediately
    this._applyAllSprings();

    // Flush GPU buffers
    for (const mesh of Object.values(this.inst)) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // Keep moored boats outside occupied ground tiles
    this._repositionBoats();
  }

  _buildCourtyardGarden(q, r, x, z, key) {
    const baseBlock = this.store.getBlock(q, r, 0);
    const style = GARDEN_STYLE_BY_ID[baseBlock?.gardenStyle] || GARDEN_STYLE_BY_ID.cypress;

    this._push(this.inst.gardenLawn, key, x, FOUNDATION_TOP + 0.06, z, 0, 0, 0, 1, 1, 1, style.lawn);

    // 1–2 sculpted trees in chosen garden flora theme
    const treeCount = hashCoord(q, r, 101) > 0.35 ? 2 : 1;
    for (let i = 0; i < treeCount; i++) {
      const ang = hashCoord(q, r, 110 + i) * Math.PI * 2;
      const dist = treeCount === 1 ? 0.12 : 0.32;
      const tx = x + Math.cos(ang) * dist;
      const tz = z + Math.sin(ang) * dist;
      const hScale = 0.85 + hashCoord(q, r, 120 + i) * 0.55;

      this._push(this.inst.cypressTrunk, key, tx, FOUNDATION_TOP + 0.25, tz);
      this._push(this.inst.cypressFoliage, key, tx, FOUNDATION_TOP + 0.36 + 0.52 * hScale, tz, 0, i * 0.9, 0, 1.0, hScale, 1.0, style.treeA);
      this._push(this.inst.cypressFoliage, key, tx, FOUNDATION_TOP + 0.66 + 0.52 * hScale, tz, 0, i * 1.6, 0, 0.68, hScale * 0.72, 0.68, style.treeB);
    }

    // 3 flowering shrubs & blossoms
    const blossomPalette = style.blossoms;
    for (let s = 0; s < 3; s++) {
      const ang = (s / 3) * Math.PI * 2 + hashCoord(q, r, 140 + s) * 0.9;
      const sx = x + Math.cos(ang) * 0.52;
      const sz = z + Math.sin(ang) * 0.52;
      const sc = 0.78 + hashCoord(q, r, 150 + s) * 0.45;
      this._push(this.inst.shrub, key, sx, FOUNDATION_TOP + 0.20, sz, 0, ang, 0, sc, sc * 0.85, sc, style.shrub);
      const bCol = blossomPalette[Math.floor(hashCoord(q, r, 160 + s) * blossomPalette.length)];
      this._push(this.inst.blossom, key, sx + Math.cos(ang) * 0.08, FOUNDATION_TOP + 0.33, sz + Math.sin(ang) * 0.08, 0, 0, 0, sc, sc, sc, bCol);
    }
  }

  _buildRooftopTerrace(q, r, x, z, roofBaseY, key) {
    this._push(this.inst.terraceFloor, key, x, roofBaseY + 0.03, z);
    // Low stone terrace parapets on open edges
    for (let dir = 0; dir < 6; dir++) {
      const { nx, nz, rotY } = HEX_DIR_NORMALS[dir];
      this._push(this.inst.parapet, key, x + nx * HEX_APOTHEM * 0.85, roofBaseY + 0.13, z + nz * HEX_APOTHEM * 0.85, 0, rotY, 0, 0.9, 0.8, 0.9);
    }
    // Timber pergola rafters
    const pRot = (Math.floor(hashCoord(q, r, 81) * 3) * Math.PI) / 3;
    for (let b = -1; b <= 1; b++) {
      const ox = Math.cos(pRot) * b * 0.34;
      const oz = -Math.sin(pRot) * b * 0.34;
      this._push(this.inst.pergolaBeam, key, x + ox, roofBaseY + 0.52, z + oz, 0, pRot, 0);
    }
    // Potted cypress/olive shrub on terrace
    this._push(this.inst.shrub, key, x + 0.25, roofBaseY + 0.22, z - 0.18, 0, 0, 0, 0.95, 0.9, 0.95, '#4b8a4b');
    this._push(this.inst.blossom, key, x + 0.28, roofBaseY + 0.35, z - 0.16, 0, 0, 0, 0.85, 0.85, 0.85, '#e86f7c');
  }

  _buildLighthouse(x, z, drumBaseY, q, r) {
    const g = new THREE.Group();
    g.position.set(x, drumBaseY, z);

    const drumH = LEVEL_HEIGHT * 2.02;
    const drum = new THREE.Mesh(this.lhGeo.drum, this.mats.lighthouseDrum);
    drum.position.y = drumH * 0.5;
    drum.castShadow = true;
    drum.receiveShadow = true;
    g.add(drum);

    const gallery = new THREE.Mesh(this.lhGeo.gallery, this.mats.stoneLight);
    gallery.position.y = drumH + 0.08;
    gallery.castShadow = true;
    g.add(gallery);

    const rail = new THREE.Mesh(this.lhGeo.railing, this.mats.iron);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = drumH + 0.31;
    g.add(rail);

    const lantern = new THREE.Mesh(this.lhGeo.lantern, this.mats.lighthouseLantern);
    lantern.position.y = drumH + 0.44;
    g.add(lantern);

    const cupola = new THREE.Mesh(this.lhGeo.cupola, this.mats.lighthouseCupola);
    cupola.position.y = drumH + 0.72;
    cupola.castShadow = true;
    g.add(cupola);

    const finial = new THREE.Mesh(this.lhGeo.finial, this.mats.iron);
    finial.position.y = drumH + 1.32;
    g.add(finial);

    // Twin opposed rotating volumetric beacon beams + warm local light
    const beaconPivot = new THREE.Group();
    beaconPivot.position.y = drumH + 0.48;
    beaconPivot.rotation.y = hashCoord(q, r, 211) * Math.PI * 2;

    const beamA = new THREE.Mesh(this.lhGeo.beamCone, this.mats.beaconBeam);
    beamA.rotation.x = 0.06; // subtle downward tilt toward the ocean waves
    beaconPivot.add(beamA);

    const beamB = new THREE.Mesh(this.lhGeo.beamCone, this.mats.beaconBeam);
    beamB.rotation.y = Math.PI;
    beamB.rotation.x = -0.06;
    beaconPivot.add(beamB);

    // Reuse pre-allocated warm point light from pool (avoids WebGL shader recompile hitch!)
    const poolIdx = this.lighthouseBeacons.length;
    const light = poolIdx < this.beaconLightPool.length ? this.beaconLightPool[poolIdx] : null;
    if (light) {
      light.position.set(x, drumBaseY + drumH + 0.58, z);
      light.intensity = this.currentBeaconLightIntensity;
    }

    g.add(beaconPivot);
    this.lighthouseGroup.add(g);
    this.lighthouseBeacons.push({ pivot: beaconPivot, light, speed: 0.72 });
  }

  _repositionBoats() {
    // Cache all y=0 island tiles as obstacle spheres so cruising boats always steer around them!
    this.landObstacles = [];
    let maxR = 4.5;
    for (const b of this.store.blocks.values()) {
      if (b.y !== 0) continue;
      const { x, z } = axialToWorld(b.q, b.r);
      this.landObstacles.push({ x, z });
      const r = Math.hypot(x, z);
      if (r > maxR) maxR = r;
    }
    this.maxIslandRadius = maxR;

    // If user just built directly on top of a boat, nudge it cleanly out into open water (clearing docks!)
    const MIN_CLEAR = 2.85;
    for (const boat of this.boats) {
      for (let pass = 0; pass < 3; pass++) {
        for (const obs of this.landObstacles) {
          const dx = boat.x - obs.x;
          const dz = boat.z - obs.z;
          const d = Math.hypot(dx, dz) || 0.01;
          if (d < MIN_CLEAR) {
            const push = MIN_CLEAR - d;
            boat.x += (dx / d) * push;
            boat.z += (dz / d) * push;
          }
        }
      }
      boat.group.position.x = boat.x;
      boat.group.position.z = boat.z;
    }
  }

  _applyAllSprings() {
    if (this.springs.size === 0) return;
    const touched = new Set();
    for (const [key, anim] of this.springs.entries()) {
      const items = this.blockInstances.get(key);
      if (!items) continue;

      if (anim.t <= 0) {
        for (const it of items) {
          DUMMY.position.set(it.px, it.py - 0.65, it.pz);
          DUMMY.rotation.set(it.rx, it.ry, it.rz);
          DUMMY.scale.set(0.001, 0.001, 0.001);
          DUMMY.updateMatrix();
          it.mesh.setMatrixAt(it.idx, DUMMY.matrix);
          touched.add(it.mesh);
        }
        continue;
      }

      // Snappy spring overshoot curve
      const u = Math.min(1, anim.t / anim.duration);
      const elastic = u >= 1 ? 1 : 1 - Math.exp(-7.5 * u) * Math.cos(11.5 * u);
      const sy = Math.max(0.05, elastic);
      const sxz = Math.max(0.05, 0.86 + 0.14 * elastic);
      const yLift = (1 - Math.min(1, u * 1.4)) * 0.22;

      for (const it of items) {
        DUMMY.position.set(it.px, it.py + yLift, it.pz);
        DUMMY.rotation.set(it.rx, it.ry, it.rz);
        DUMMY.scale.set(it.sx * sxz, it.sy * sy, it.sz * sxz);
        DUMMY.updateMatrix();
        it.mesh.setMatrixAt(it.idx, DUMMY.matrix);
        touched.add(it.mesh);
      }
    }
    for (const mesh of touched) {
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  setAtmosphereBlend(windowGlow, beaconIntensity, lightIntensity) {
    this.currentBeaconLightIntensity = lightIntensity;
    this.mats.windowGlass.emissiveIntensity = windowGlow;
    this.mats.lanternGlow.emissiveIntensity = 0.35 + windowGlow * 1.2;
    this.mats.lighthouseLantern.emissiveIntensity = 0.7 + windowGlow * 1.45;
    this.mats.beaconBeam.uniforms.uIntensity.value = beaconIntensity;
    for (const b of this.lighthouseBeacons) {
      if (b.light) b.light.intensity = lightIntensity;
    }
  }

  update(dt, elapsed) {
    // 1) Update spring pop-in animations
    if (this.springs.size > 0) {
      const done = [];
      for (const [key, anim] of this.springs.entries()) {
        anim.t += dt;
        if (anim.t >= anim.duration) {
          anim.t = anim.duration;
          done.push(key);
        }
      }
      this._applyAllSprings();
      for (const key of done) this.springs.delete(key);
    }

    // 1b) Update lighthouse intro rise
    if (this.lighthouseIntro) {
      this.lighthouseIntro.t += dt;
      if (this.lighthouseIntro.t <= 0) {
        this.lighthouseGroup.position.y = -0.85;
        this.lighthouseGroup.scale.set(1, 0.001, 1);
      } else {
        const u = Math.min(1, this.lighthouseIntro.t / this.lighthouseIntro.duration);
        const elastic = u >= 1 ? 1 : 1 - Math.exp(-7.0 * u) * Math.cos(10.5 * u);
        this.lighthouseGroup.position.y = (1 - Math.min(1, u * 1.35)) * -0.75;
        this.lighthouseGroup.scale.set(1, Math.max(0.01, elastic), 1);
        if (u >= 1) {
          this.lighthouseGroup.position.y = 0;
          this.lighthouseGroup.scale.set(1, 1, 1);
          this.lighthouseIntro = null;
        }
      }
    }

    // 2) Rotate lighthouse beacons smoothly
    for (const b of this.lighthouseBeacons) {
      b.pivot.rotation.y += dt * b.speed;
    }

    // 3) Cruise sailboats around the harbor: decelerate to a stop if an obstacle appears ahead, then turn & sail opposite!
    const MIN_CLEAR = 2.85;
    for (let i = 0; i < this.boats.length; i++) {
      const boat = this.boats[i];
      if (boat.flipCooldown > 0) boat.flipCooldown = Math.max(0, boat.flipCooldown - dt);

      const fwdX = Math.sin(boat.heading);
      const fwdZ = Math.cos(boat.heading);

      // Forward obstacle sensor: detect piers/gardens/docks ahead in boat's path
      let minAheadDist = 99;
      for (let o = 0; o < this.landObstacles.length; o++) {
        const obs = this.landObstacles[o];
        const toX = obs.x - boat.x;
        const toZ = obs.z - boat.z;
        const d = Math.hypot(toX, toZ);
        if (d < 4.8 && d > 0.001) {
          const ahead = (toX * fwdX + toZ * fwdZ) / d;
          if (ahead > 0.25 && d < minAheadDist) {
            minAheadDist = d;
          }
        }
      }

      // If an obstacle is built/detected in front, decelerate smoothly toward 0 and flip to opposite direction!
      const maxCruise = Math.abs(boat.speed) * boat.orbitR;
      let targetSpeed = maxCruise;
      if (minAheadDist < 4.6) {
        const brakeFactor = Math.max(0, Math.min(1, (minAheadDist - 3.0) / 1.6));
        targetSpeed = maxCruise * brakeFactor;
        if (minAheadDist < 3.65 && boat.flipCooldown <= 0) {
          boat.dir = -boat.dir;
          boat.flipCooldown = 2.4;
        }
      }

      // Smooth deceleration & acceleration
      const speedLerp = targetSpeed < boat.curSpeed ? 5.5 : 1.8;
      boat.curSpeed += (targetSpeed - boat.curSpeed) * Math.min(1, dt * speedLerp);

      const rNow = Math.hypot(boat.x, boat.z) || 1;
      const rx = boat.x / rNow;
      const rz = boat.z / rNow;
      const tx = -rz * boat.dir;
      const tz = rx * boat.dir;

      const targetR = Math.min(15.0, Math.max(boat.orbitR, this.maxIslandRadius + 2.8));
      const radialPull = (targetR - rNow) * 0.45;

      let steerX = tx * 0.48 + rx * radialPull;
      let steerZ = tz * 0.48 + rz * radialPull;

      // Smooth repulsion from every pier, dock, garden & seawall tile
      for (let o = 0; o < this.landObstacles.length; o++) {
        const obs = this.landObstacles[o];
        const dx = boat.x - obs.x;
        const dz = boat.z - obs.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < 12.96 && dSq > 0.0001) { // within 3.6 units
          const d = Math.sqrt(dSq);
          const rep = Math.pow((3.6 - d) / 3.6, 1.5) * 2.8;
          steerX += (dx / d) * rep;
          steerZ += (dz / d) * rep;
        }
      }

      // Gentle separation between sibling sailboats
      for (let j = 0; j < this.boats.length; j++) {
        if (i === j) continue;
        const other = this.boats[j];
        const dx = boat.x - other.x;
        const dz = boat.z - other.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < 6.76 && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          const rep = ((2.6 - d) / 2.6) * 1.2;
          steerX += (dx / d) * rep;
          steerZ += (dz / d) * rep;
        }
      }

      const steerLen = Math.hypot(steerX, steerZ) || 1;
      const desiredHeading = Math.atan2(steerX / steerLen, steerZ / steerLen);
      let diff = desiredHeading - boat.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      // Turn quickly when braking/reversing, smoothly when cruising
      const turnRate = boat.curSpeed < maxCruise * 0.4 ? 3.8 : 2.1;
      boat.heading += diff * Math.min(1, dt * turnRate);

      boat.x += Math.sin(boat.heading) * boat.curSpeed * dt;
      boat.z += Math.cos(boat.heading) * boat.curSpeed * dt;

      // Hard safety clamp so hulls/sails never clip into any pier, dock, or garden
      for (let o = 0; o < this.landObstacles.length; o++) {
        const obs = this.landObstacles[o];
        const dx = boat.x - obs.x;
        const dz = boat.z - obs.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < MIN_CLEAR * MIN_CLEAR && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          boat.x = obs.x + (dx / d) * MIN_CLEAR;
          boat.z = obs.z + (dz / d) * MIN_CLEAR;
        }
      }

      const p = elapsed * 1.25 + boat.phase;
      boat.group.position.set(boat.x, -0.01 + Math.sin(p) * 0.045, boat.z);
      boat.group.rotation.order = 'YXZ';
      boat.group.rotation.y = boat.heading;
      boat.group.rotation.z = -diff * 0.12 + Math.sin(p * 0.85) * 0.045;
      boat.group.rotation.x = Math.cos(p * 0.7) * 0.038;

      if (boat.flag) {
        boat.flag.rotation.y = Math.sin(elapsed * 5.2 + boat.phase) * 0.18;
      }
      if (boat.wake) {
        const speedRatio = Math.min(1, boat.curSpeed / Math.max(0.01, maxCruise));
        const pulse = (0.86 + 0.12 * speedRatio) + Math.sin(elapsed * 2.4 + boat.phase) * 0.06 * speedRatio;
        boat.wake.scale.set(pulse, 1, pulse);
        boat.wake.material.opacity = 0.12 + 0.18 * speedRatio;
      }
    }

    // 4) Update splash & plaster puff particles
    if (this.particles.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.particles.length; i++) {
        const pt = this.particles[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) continue;
        pt.vy -= 7.8 * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;

        const fade = 1 - pt.life / pt.maxLife;
        const sc = pt.size * fade;
        DUMMY.position.set(pt.x, pt.y, pt.z);
        DUMMY.rotation.set(pt.life * 4, pt.life * 3, 0);
        DUMMY.scale.setScalar(sc);
        DUMMY.updateMatrix();
        this.particleMesh.setMatrixAt(writeIdx, DUMMY.matrix);
        this.particleMesh.setColorAt(writeIdx, COLOR_TMP.setHex(pt.color));
        this.particles[writeIdx] = pt;
        writeIdx++;
      }
      this.particles.length = writeIdx;
      this.particleMesh.count = writeIdx;
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    } else if (this.particleMesh.count > 0) {
      this.particleMesh.count = 0;
    }
  }
}
