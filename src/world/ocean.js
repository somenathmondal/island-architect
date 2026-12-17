import * as THREE from 'three';
import {
  HEX_RADIUS,
  BASIN_WORLD_RADIUS,
  worldToAxial,
  axialToWorld,
  sdPointyHex,
} from './hexGrid.js';

const SDF_SIZE = 128;
const SDF_EXTENT = 17.5; // covers [-17.5, +17.5] in world X/Z

/**
 * Generates a tileable 256x256 multi-octave water normal map on an offscreen canvas
 * (matches Water.js micro-ripple sparkle with zero external image fetches).
 */
function createProceduralWaterNormalMap(size = 256) {
  const height = new Float32Array(size * size);
  const twoPi = Math.PI * 2;

  // Tileable multi-directional Gerstner/capillary wave sum (integer frequencies wrap seamlessly!)
  const waves = [
    [2, 1, 0.35, 0.4],
    [-1, 3, 0.28, 1.1],
    [3, -2, 0.22, 2.3],
    [-4, -1, 0.18, 0.8],
    [5, 3, 0.14, 1.9],
    [-3, 6, 0.11, 3.1],
    [7, -4, 0.08, 0.5],
    [-6, -7, 0.06, 2.7],
    [9, 5, 0.045, 1.4],
    [-8, 9, 0.035, 4.0],
  ];

  for (let y = 0; y < size; y++) {
    const v = (y / size) * twoPi;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * twoPi;
      let h = 0;
      for (let i = 0; i < waves.length; i++) {
        const [fx, fy, amp, ph] = waves[i];
        h += Math.sin(u * fx + v * fy + ph) * amp;
      }
      height[y * size + x] = h;
    }
  }

  const data = new Uint8Array(size * size * 4);
  const strength = 2.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
      const len = Math.hypot(dx, dy, 1.0);
      const nx = -dx / len;
      const ny = -dy / len;
      const nz = 1.0 / len;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export class CoastalOcean {
  constructor(store) {
    this.store = store;

    // 128x128 SDF texture storing distance to nearest y=0 stone foundation
    this.sdfData = new Uint8Array(SDF_SIZE * SDF_SIZE * 4);
    this.sdfTexture = new THREE.DataTexture(this.sdfData, SDF_SIZE, SDF_SIZE, THREE.RGBAFormat);
    this.sdfTexture.minFilter = THREE.LinearFilter;
    this.sdfTexture.magFilter = THREE.LinearFilter;
    this.sdfTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.sdfTexture.wrapT = THREE.ClampToEdgeWrapping;

    // Real-time planar reflection render target (like Water.js in seashore-archviz!)
    this.reflectionRT = new THREE.WebGLRenderTarget(512, 512, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
    });
    this.reflectionCamera = new THREE.PerspectiveCamera();
    this.textureMatrix = new THREE.Matrix4();
    this._mirrorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._reflPos = new THREE.Vector3();
    this._lookTarget = new THREE.Vector3();
    this._normalMap = createProceduralWaterNormalMap(256);

    this.uniforms = {
      uTime: { value: 0 },
      uSdfMap: { value: this.sdfTexture },
      uNormalMap: { value: this._normalMap },
      uReflectionMap: { value: this.reflectionRT.texture },
      uTextureMatrix: { value: this.textureMatrix },
      uSdfExtent: { value: SDF_EXTENT },
      uBasinRadius: { value: BASIN_WORLD_RADIUS },
      uShallowColor: { value: new THREE.Color('#39d5c8') },
      uMidColor: { value: new THREE.Color('#1387b3') },
      uDeepColor: { value: new THREE.Color('#0c4f7a') },
      uSkyHorizon: { value: new THREE.Color('#c8ecfa') },
      uSkyZenith: { value: new THREE.Color('#3b8fd4') },
      uSunDir: { value: new THREE.Vector3(0.5, 0.75, 0.45).normalize() },
      uSunColor: { value: new THREE.Color('#fff5dc') },
      uFoamColor: { value: new THREE.Color('#f7fdff') },
      uSpecularStrength: { value: 1.0 },
      uNightFactor: { value: 0.0 },
    };

    const geo = new THREE.PlaneGeometry(220, 220, 64, 64);
    geo.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform mat4 uTextureMatrix;
        varying vec3 vWorldPos;
        varying vec4 vMirrorCoord;

        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vMirrorCoord = uTextureMatrix * world;

          float dist = length(world.xz);
          float amp = mix(0.024, 0.11, smoothstep(5.0, 46.0, dist));
          float w1 = sin(world.x * 0.34 + uTime * 1.05 + world.z * 0.16);
          float w2 = cos(world.z * 0.41 - uTime * 0.85 + world.x * 0.13);
          world.y += (w1 * 0.6 + w2 * 0.4) * amp;
          vWorldPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uSdfMap;
        uniform sampler2D uNormalMap;
        uniform sampler2D uReflectionMap;
        uniform float uSdfExtent;
        uniform float uBasinRadius;
        uniform vec3 uShallowColor;
        uniform vec3 uMidColor;
        uniform vec3 uDeepColor;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSkyZenith;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uFoamColor;
        uniform float uSpecularStrength;
        uniform float uNightFactor;

        varying vec3 vWorldPos;
        varying vec4 vMirrorCoord;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        void main() {
          vec2 xz = vWorldPos.xz;
          float radialDist = length(xz);
          vec3 toCam = cameraPosition - vWorldPos;
          float camDist = length(toCam);
          vec3 viewDir = toCam / max(camDist, 0.001);

          // Sample island shoreline SDF
          vec2 sdfUv = (xz / (2.0 * uSdfExtent)) + 0.5;
          float islandDist = 6.0;
          if (sdfUv.x > 0.01 && sdfUv.x < 0.99 && sdfUv.y > 0.01 && sdfUv.y < 0.99) {
            islandDist = texture2D(uSdfMap, sdfUv).r * 6.0 - 1.0;
          }

          // Water.js-style dual-scrolling normal map ripples (eliminates corduroy sine stripes!)
          float t = uTime;
          vec2 uvA = xz * 0.042 + vec2(t * 0.018, t * 0.011);
          vec2 uvB = xz * 0.074 + vec2(-t * 0.014, t * 0.021);
          vec3 nA = texture2D(uNormalMap, uvA).xzy * 2.0 - 1.0;
          vec3 nB = texture2D(uNormalMap, uvB).xzy * 2.0 - 1.0;
          vec3 rippleN = normalize(vec3(
            (nA.x + nB.x) * 0.48,
            1.0,
            (nA.z + nB.z) * 0.48
          ));
          float normalAtten = mix(1.0, 0.28, smoothstep(18.0, 90.0, camDist));
          vec3 N = normalize(mix(vec3(0.0, 1.0, 0.0), rippleN, normalAtten));

          // Depth & shallow turquoise lagoon transition around island
          float shallowMask = 1.0 - smoothstep(-0.1, 2.8, islandDist);
          float radialDeep = smoothstep(7.0, 48.0, radialDist);
          vec3 waterCol = mix(uMidColor, uDeepColor, radialDeep);
          waterCol = mix(waterCol, uShallowColor, shallowMask * 0.9);

          // Caustics & foam breakup
          float foamNoise = noise(xz * 1.45 + vec2(t * 0.22, -t * 0.16));
          waterCol += uShallowColor * (foamNoise * foamNoise) * shallowMask * (0.24 - uNightFactor * 0.18);

          // Real-time Planar Reflection (mirrors lighthouse, glowing cottages, boats & sunset sky!)
          vec2 reflUv = vMirrorCoord.xy / max(vMirrorCoord.w, 0.0001);
          vec2 distortedUv = clamp(reflUv + N.xz * 0.045, vec2(0.002), vec2(0.998));
          vec3 planarRefl = texture2D(uReflectionMap, distortedUv).rgb;

          float ndv = max(dot(N, viewDir), 0.0);
          float fresnel = pow(1.0 - ndv, 3.2);
          float reflWeight = clamp(fresnel * 0.78 + 0.14, 0.0, 0.88);
          vec3 col = mix(waterCol, planarRefl, reflWeight * (1.0 - shallowMask * 0.35));

          // Crisp Sun / Moon specular path across organic ripples
          vec3 H = normalize(uSunDir + viewDir);
          float ndh = max(dot(N, H), 0.0);
          float specBroad = pow(ndh, 52.0) * 0.22;
          float specCrisp = pow(ndh, 280.0) * 1.75;
          col += uSunColor * (specBroad + specCrisp * (0.65 + 0.6 * foamNoise)) * uSpecularStrength;

          // Animated Shoreline Foam Rings hugging every stone seawall & pier
          if (islandDist < 1.55) {
            float innerCollar = 1.0 - smoothstep(-0.06, 0.30 + foamNoise * 0.22, islandDist);
            float rippleWave = sin(islandDist * 10.5 - t * 2.5 + foamNoise * 4.0);
            float rippleBand = smoothstep(0.54, 0.88, rippleWave) * (1.0 - smoothstep(0.15, 1.32, islandDist)) * smoothstep(-0.15, 0.08, islandDist);
            float foamAlpha = clamp(innerCollar * 0.85 + rippleBand * 0.52, 0.0, 0.90);
            col = mix(col, uFoamColor, foamAlpha);
          }

          // Subtle coastal reef boundary hint
          float basinEdge = abs(radialDist - (uBasinRadius + 0.55));
          float ring = (1.0 - smoothstep(0.0, 0.22, basinEdge)) * 0.06;
          col = mix(col, uFoamColor, ring);

          // Soft atmospheric horizon fog blending seamlessly into Sky Dome
          float fogFactor = smoothstep(38.0, 114.0, radialDist);
          col = mix(col, uSkyHorizon, fogFactor);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'CoastalOcean';

    // Invisible flat disc inside buildable basin for crisp water raycasting
    const discGeo = new THREE.CircleGeometry(BASIN_WORLD_RADIUS, 48);
    discGeo.rotateX(-Math.PI / 2);
    const discMat = new THREE.MeshBasicMaterial({ visible: false });
    this.raycastDisc = new THREE.Mesh(discGeo, discMat);
    this.raycastDisc.position.y = 0.0;
    this.raycastDisc.name = 'WaterRaycastDisc';

    this.updateShorelineSDF();
  }

  /**
   * Renders an inverted planar reflection of the island, lighthouse, sky & boats into reflectionRT.
   */
  renderReflection(renderer, scene, mainCamera) {
    this.mesh.visible = false;

    const cam = this.reflectionCamera;
    cam.fov = mainCamera.fov;
    cam.aspect = mainCamera.aspect;
    cam.near = mainCamera.near;
    cam.far = mainCamera.far;
    cam.updateProjectionMatrix();

    // Mirror camera position & look direction across y = 0 ocean plane
    cam.position.set(mainCamera.position.x, -mainCamera.position.y, mainCamera.position.z);
    mainCamera.getWorldDirection(this._lookTarget);
    this._lookTarget.y = -this._lookTarget.y;
    cam.up.set(0, 1, 0);
    cam.lookAt(
      cam.position.x + this._lookTarget.x,
      cam.position.y + this._lookTarget.y,
      cam.position.z + this._lookTarget.z
    );
    cam.updateMatrixWorld();

    // Standard projective texture matrix for sampling planar reflection in shader
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    this.textureMatrix.multiply(cam.projectionMatrix);
    this.textureMatrix.multiply(cam.matrixWorldInverse);

    const prevTarget = renderer.getRenderTarget();
    const prevAutoUpdate = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.reflectionRT);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevAutoUpdate;

    this.mesh.visible = true;
  }

  // Recomputes 128x128 SDF around all y=0 ground tiles in ~1-2ms whenever shoreline changes
  updateShorelineSDF() {
    const occupied = [];
    for (const b of this.store.blocks.values()) {
      if (b.y === 0) {
        const pos = axialToWorld(b.q, b.r);
        occupied.push({ q: b.q, r: b.r, x: pos.x, z: pos.z });
      }
    }

    const data = this.sdfData;
    const step = (SDF_EXTENT * 2) / SDF_SIZE;

    for (let iz = 0; iz < SDF_SIZE; iz++) {
      const wz = -SDF_EXTENT + (iz + 0.5) * step;
      for (let ix = 0; ix < SDF_SIZE; ix++) {
        const wx = -SDF_EXTENT + (ix + 0.5) * step;
        let minDist = 6.0;

        if (occupied.length > 0) {
          const approx = worldToAxial(wx, wz);
          for (let i = 0; i < occupied.length; i++) {
            const c = occupied[i];
            if (Math.abs(c.q - approx.q) > 3 || Math.abs(c.r - approx.r) > 3) continue;
            const d = sdPointyHex(wx - c.x, wz - c.z, HEX_RADIUS * 1.04);
            if (d < minDist) minDist = d;
          }
        }

        const encoded = Math.max(0, Math.min(255, Math.round(((minDist + 1.0) / 6.0) * 255)));
        const idx = (iz * SDF_SIZE + ix) * 4;
        data[idx] = encoded;
        data[idx + 1] = encoded;
        data[idx + 2] = encoded;
        data[idx + 3] = 255;
      }
    }

    this.sdfTexture.needsUpdate = true;
  }

  update(elapsed) {
    this.uniforms.uTime.value = elapsed;
  }
}
