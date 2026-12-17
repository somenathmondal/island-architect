import * as THREE from 'three';

/**
 * Builds a single graceful, swept-back coastal gull geometry:
 * - Streamlined tapered fuselage + fanned tail
 * - Cambered, swept-back gull wings with wrist bend & tapered wingtips
 * - `aWingSpan` attribute (0 on body, 0..1 from shoulder to wingtip) for organic GPU wing flex
 */
function createGullGeometry() {
  const positions = [];
  const normals = [];
  const wingSpan = [];

  const pushTri = (a, b, c, sa, sb, sc) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    wingSpan.push(sa, sb, sc);

    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  };

  const pushQuad = (a, b, c, d, sa, sb, sc, sd) => {
    pushTri(a, b, c, sa, sb, sc);
    pushTri(a, c, d, sa, sc, sd);
  };

  // 1) Sleek streamlined body & fanned tail (forward is +Z)
  const nose = [0, 0.015, 0.24];
  const chest = [0, 0.025, 0.09];
  const belly = [0, -0.025, 0.06];
  const leftShoulder = [-0.042, 0.006, 0.05];
  const rightShoulder = [0.042, 0.006, 0.05];
  const tailRoot = [0, 0.004, -0.14];
  const tailLeft = [-0.065, 0.008, -0.25];
  const tailRight = [0.065, 0.008, -0.25];
  const tailMid = [0, 0.012, -0.23];

  // Upper & lower fuselage
  pushTri(nose, leftShoulder, chest, 0, 0, 0);
  pushTri(nose, chest, rightShoulder, 0, 0, 0);
  pushTri(nose, belly, leftShoulder, 0, 0, 0);
  pushTri(nose, rightShoulder, belly, 0, 0, 0);

  pushTri(chest, leftShoulder, tailRoot, 0, 0, 0);
  pushTri(chest, tailRoot, rightShoulder, 0, 0, 0);
  pushTri(belly, tailRoot, leftShoulder, 0, 0, 0);
  pushTri(belly, rightShoulder, tailRoot, 0, 0, 0);

  // Graceful fanned tail
  pushTri(tailRoot, tailLeft, tailMid, 0, 0, 0);
  pushTri(tailRoot, tailMid, tailRight, 0, 0, 0);

  // 2) Swept, arched gull wings (6 spanwise stations per side for smooth S-curve flex)
  const stations = [
    // [spanX, dihedralY, leadZ, trailZ, normSpan]
    [0.038, 0.006, 0.085, -0.055, 0.02],
    [0.145, 0.032, 0.098, -0.042, 0.24],
    [0.275, 0.046, 0.082, -0.048, 0.50],
    [0.410, 0.026, 0.038, -0.068, 0.74],
    [0.535, -0.006, -0.028, -0.092, 0.92],
    [0.625, -0.026, -0.095, -0.118, 1.00],
  ];

  for (const side of [-1, 1]) {
    for (let i = 0; i < stations.length - 1; i++) {
      const [x0, y0, lz0, tz0, s0] = stations[i];
      const [x1, y1, lz1, tz1, s1] = stations[i + 1];

      const a = [side * x0, y0, lz0];
      const b = [side * x1, y1, lz1];
      const c = [side * x1, y1, tz1];
      const d = [side * x0, y0, tz0];

      if (side === 1) {
        pushQuad(a, d, c, b, s0, s0, s1, s1);
      } else {
        pushQuad(a, b, c, d, s0, s1, s1, s0);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('aWingSpan', new THREE.Float32BufferAttribute(wingSpan, 1));
  return geo;
}

export class CoastalSeabirds {
  constructor(count = 9) {
    this.group = new THREE.Group();
    this.group.name = 'CoastalSeabirds';
    this.birds = [];

    const gullGeo = createGullGeometry();

    // Warm ivory-white plumage with subtle translucent rim glow in sunset/golden light
    const gullMat = new THREE.MeshStandardMaterial({
      color: 0xfff8ef,
      emissive: 0xffd7b0,
      emissiveIntensity: 0.14,
      roughness: 0.62,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    // GPU-driven organic wing-flexing shader (wave travels from shoulder to wingtip!)
    this._uniforms = {
      uTime: { value: 0 },
    };

    gullMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this._uniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aWingSpan;
          attribute float aPhase;
          attribute float aFlapAmp;
          uniform float uTime;`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if (aWingSpan > 0.01) {
            float wave = sin(uTime * 3.8 + aPhase - aWingSpan * 2.15);
            float bend = pow(aWingSpan, 1.25) * (wave * aFlapAmp + 0.045);
            transformed.y += bend;
            // Subtle spanwise tuck at peak downstroke
            transformed.x *= (1.0 - abs(bend) * 0.16);
          }`
        );
    };

    // Single InstancedMesh = 1 draw call for the entire flock!
    const phases = new Float32Array(count);
    const flapAmps = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const phase = (i / count) * Math.PI * 2 + (i % 3) * 0.7;
      phases[i] = phase * 2.3;
      flapAmps[i] = 0.09;

      this.birds.push({
        radiusX: 7.2 + (i % 4) * 2.4,
        radiusZ: 6.4 + ((i * 3) % 4) * 2.2,
        altitude: 7.6 + (i % 3) * 1.45,
        speed: (0.14 + (i % 3) * 0.032) * (i % 2 === 0 ? 1 : -1),
        phase,
        centerX: Math.sin(i * 1.9) * 2.8,
        centerZ: Math.cos(i * 1.4) * 2.8,
        scale: 0.74 + (i % 3) * 0.14,
      });
    }

    gullGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
    this.flapAmpAttr = new THREE.InstancedBufferAttribute(flapAmps, 1);
    this.flapAmpAttr.setUsage(THREE.DynamicDrawUsage);
    gullGeo.setAttribute('aFlapAmp', this.flapAmpAttr);

    this.mesh = new THREE.InstancedMesh(gullGeo, gullMat, count);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    this._dummy = new THREE.Object3D();
    this.update(0);
  }

  update(elapsed) {
    this._uniforms.uTime.value = elapsed;
    const flapArray = this.flapAmpAttr.array;

    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      const a = elapsed * b.speed + b.phase;

      // Wide sweeping figure-8-like thermal paths
      const x = b.centerX + Math.cos(a) * b.radiusX;
      const z = b.centerZ + Math.sin(a) * b.radiusZ;
      const y = b.altitude + Math.sin(a * 2.0 + b.phase) * 0.55;

      const vx = -Math.sin(a) * b.radiusX * b.speed;
      const vz = Math.cos(a) * b.radiusZ * b.speed;
      const vy = Math.cos(a * 2.0 + b.phase) * b.speed * 1.1;

      this._dummy.position.set(x, y, z);
      this._dummy.rotation.order = 'YXZ';
      this._dummy.rotation.y = Math.atan2(vx, vz);
      this._dummy.rotation.x = -Math.atan2(vy, Math.hypot(vx, vz)) * 0.5;
      this._dummy.rotation.z = b.speed > 0 ? -0.26 : 0.26; // graceful turn bank
      this._dummy.scale.setScalar(b.scale);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);

      // Alternate between calm soaring glides and gentle wingbeats
      const glideWave = Math.sin(elapsed * 0.48 + b.phase * 2.1);
      flapArray[i] = glideWave > 0.1 ? 0.14 : 0.025;
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.flapAmpAttr.needsUpdate = true;
  }
}
