import * as THREE from 'three';
import {
  HEX_RADIUS,
  HEX_DIRS,
  BASIN_WORLD_RADIUS,
  worldToAxial,
  axialToWorld,
  sdPointyHex,
} from './hexGrid.js';

const SDF_SIZE = 128;
const SDF_EXTENT = 17.5; // covers [-17.5, +17.5] in world X/Z

export class CoastalOcean {
  constructor(store) {
    this.store = store;

    // 128x128 single-channel SDF texture storing distance to nearest y=0 stone foundation
    this.sdfData = new Uint8Array(SDF_SIZE * SDF_SIZE * 4);
    this.sdfTexture = new THREE.DataTexture(this.sdfData, SDF_SIZE, SDF_SIZE, THREE.RGBAFormat);
    this.sdfTexture.minFilter = THREE.LinearFilter;
    this.sdfTexture.magFilter = THREE.LinearFilter;
    this.sdfTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.sdfTexture.wrapT = THREE.ClampToEdgeWrapping;

    this.uniforms = {
      uTime: { value: 0 },
      uSdfMap: { value: this.sdfTexture },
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
        varying vec3 vWorldPos;

        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          float dist = length(world.xz);
          float amp = mix(0.032, 0.13, smoothstep(4.0, 44.0, dist));
          float w1 = sin(world.x * 0.36 + uTime * 1.15 + world.z * 0.18);
          float w2 = cos(world.z * 0.44 - uTime * 0.92 + world.x * 0.14);
          world.y += (w1 * 0.6 + w2 * 0.4) * amp;
          vWorldPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uSdfMap;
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

          // Fast analytical multi-wave normal (zero finite-difference loops -> 60 FPS silky waves!)
          float t = uTime;
          float p1 = dot(xz, vec2(0.72, 0.34)) + t * 1.15;
          float p2 = dot(xz, vec2(-0.48, 0.82)) - t * 0.92;
          float p3 = dot(xz, vec2(1.35, -1.12)) + t * 1.65;
          float p4 = dot(xz, vec2(-1.62, -0.95)) - t * 1.42;

          float d1 = cos(p1) * 0.055;
          float d2 = cos(p2) * 0.048;
          float d3 = cos(p3) * 0.032;
          float d4 = cos(p4) * 0.026;

          float normalAtten = mix(1.0, 0.35, smoothstep(20.0, 95.0, camDist));
          float nx = (d1 * 0.72 - d2 * 0.48 + d3 * 1.35 - d4 * 1.62) * normalAtten;
          float nz = (d1 * 0.34 + d2 * 0.82 - d3 * 1.12 - d4 * 0.95) * normalAtten;
          vec3 N = normalize(vec3(-nx, 1.0, -nz));

          // Depth & shallow turquoise lagoon transition around island
          float shallowMask = 1.0 - smoothstep(-0.1, 2.8, islandDist);
          float radialDeep = smoothstep(7.0, 48.0, radialDist);
          vec3 waterCol = mix(uMidColor, uDeepColor, radialDeep);
          waterCol = mix(waterCol, uShallowColor, shallowMask * 0.92);

          // Single lightweight noise lookup reused for caustics & shoreline foam breakup
          float foamNoise = noise(xz * 1.45 + vec2(t * 0.22, -t * 0.16));
          float caust = foamNoise * foamNoise;
          waterCol += uShallowColor * caust * shallowMask * (0.28 - uNightFactor * 0.22);

          // Fresnel sky reflection
          float ndv = max(dot(N, viewDir), 0.0);
          float fresnel = pow(1.0 - ndv, 3.6);
          vec3 reflDir = reflect(-viewDir, N);
          vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, clamp(reflDir.y * 1.8, 0.0, 1.0));
          vec3 col = mix(waterCol, skyRefl, clamp(fresnel * 0.7 + 0.06, 0.0, 0.82));

          // Sun / Moon specular sparkle path
          vec3 H = normalize(uSunDir + viewDir);
          float ndh = max(dot(N, H), 0.0);
          float specBroad = pow(ndh, 48.0) * 0.28;
          float specCrisp = pow(ndh, 240.0) * 1.45;
          col += uSunColor * (specBroad + specCrisp * (0.7 + 0.5 * foamNoise)) * uSpecularStrength;

          // Animated Shoreline Foam Rings hugging every stone seawall & pier
          if (islandDist < 1.55) {
            float innerCollar = 1.0 - smoothstep(-0.06, 0.32 + foamNoise * 0.22, islandDist);
            float rippleWave = sin(islandDist * 10.5 - t * 2.5 + foamNoise * 4.0);
            float rippleBand = smoothstep(0.52, 0.88, rippleWave) * (1.0 - smoothstep(0.15, 1.35, islandDist)) * smoothstep(-0.15, 0.08, islandDist);
            float foamAlpha = clamp(innerCollar * 0.86 + rippleBand * 0.56, 0.0, 0.92);
            col = mix(col, uFoamColor, foamAlpha);
          }

          // Subtle circular coastal reef boundary ring hinting buildable basin edge
          float basinEdge = abs(radialDist - (uBasinRadius + 0.55));
          float ring = (1.0 - smoothstep(0.0, 0.22, basinEdge)) * 0.12;
          col = mix(col, uFoamColor, ring);

          // Soft atmospheric horizon fog blending seamlessly into Sky Dome
          float fogFactor = smoothstep(34.0, 114.0, radialDist);
          col = mix(col, uSkyHorizon, fogFactor);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = 0;
    this.mesh.receiveShadow = false;
    this.mesh.name = 'CoastalOcean';

    // Invisible flat water hit-disc for raycasting clicks on open water
    this.raycastDisc = new THREE.Mesh(
      new THREE.CircleGeometry(BASIN_WORLD_RADIUS + 0.9, 48),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.raycastDisc.rotation.x = -Math.PI / 2;
    this.raycastDisc.position.y = 0.02;
    this.raycastDisc.name = 'WaterRaycastDisc';

    this.updateShorelineSDF();
  }

  /**
   * Recomputes exact hex distance field for all occupied y=0 tiles in O(1) per pixel (~1ms)
   */
  updateShorelineSDF() {
    const store = this.store;
    const data = this.sdfData;
    const step = (2 * SDF_EXTENT) / SDF_SIZE;
    const hexR = HEX_RADIUS * 1.05;

    for (let iz = 0; iz < SDF_SIZE; iz++) {
      const wz = -SDF_EXTENT + (iz + 0.5) * step;
      for (let ix = 0; ix < SDF_SIZE; ix++) {
        const wx = -SDF_EXTENT + (ix + 0.5) * step;
        const { q, r } = worldToAxial(wx, wz);

        let minDist = 5.0;
        // Check nearest hex + 6 neighbors (and 2nd ring if needed? 1st ring covers up to ~2.8 units cleanly)
        if (store.hasBlock(q, r, 0)) {
          const c = axialToWorld(q, r);
          const d = sdPointyHex(wx - c.x, wz - c.z, hexR);
          if (d < minDist) minDist = d;
        }
        for (let i = 0; i < 6; i++) {
          const nq = q + HEX_DIRS[i].dq;
          const nr = r + HEX_DIRS[i].dr;
          if (store.hasBlock(nq, nr, 0)) {
            const c = axialToWorld(nq, nr);
            const d = sdPointyHex(wx - c.x, wz - c.z, hexR);
            if (d < minDist) minDist = d;
          }
        }
        // Check 2nd-ring cardinal hexes for smooth shallow turquoise glow up to ~3.2 units out
        if (minDist > 2.2) {
          for (let i = 0; i < 6; i++) {
            const nq = q + HEX_DIRS[i].dq * 2;
            const nr = r + HEX_DIRS[i].dr * 2;
            if (store.hasBlock(nq, nr, 0)) {
              const c = axialToWorld(nq, nr);
              const d = sdPointyHex(wx - c.x, wz - c.z, hexR);
              if (d < minDist) minDist = d;
            }
          }
        }

        // Encode [-1.0 .. 5.0] -> [0 .. 255]
        const norm = Math.max(0, Math.min(1, (minDist + 1.0) / 6.0));
        const v = Math.round(norm * 255);
        const idx = (iz * SDF_SIZE + ix) * 4;
        data[idx] = v;
        data[idx + 1] = v;
        data[idx + 2] = v;
        data[idx + 3] = 255;
      }
    }

    this.sdfTexture.needsUpdate = true;
  }

  update(elapsed) {
    this.uniforms.uTime.value = elapsed;
  }
}
