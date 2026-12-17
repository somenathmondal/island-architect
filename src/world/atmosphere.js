import * as THREE from 'three';

export const TOD_PRESETS = {
  morning: {
    skyZenith: new THREE.Color('#4d8fd6'),
    skyMid: new THREE.Color('#9bc8eb'),
    skyHorizon: new THREE.Color('#f7d8c6'),
    sunPos: new THREE.Vector3(24, 14, -18),
    sunColor: new THREE.Color('#ffdec2'),
    sunIntensity: 2.35,
    hemiSky: new THREE.Color('#c6e3ff'),
    hemiGround: new THREE.Color('#5ba8a6'),
    hemiIntensity: 1.05,
    fillColor: new THREE.Color('#ffd3ba'),
    fillIntensity: 0.45,
    shallowWater: new THREE.Color('#49d5ca'),
    midWater: new THREE.Color('#1a8db3'),
    deepWater: new THREE.Color('#125782'),
    foamColor: new THREE.Color('#fff7f0'),
    specStrength: 1.05,
    windowGlow: 0.25,
    beaconIntensity: 0.14,
    lhLight: 0.35,
    starAlpha: 0.0,
    nightFactor: 0.0,
    cloudColor: new THREE.Color('#fff1e6'),
    exposure: 1.08,
  },
  midday: {
    skyZenith: new THREE.Color('#2d7fd1'),
    skyMid: new THREE.Color('#7bc1ee'),
    skyHorizon: new THREE.Color('#d6f1fa'),
    sunPos: new THREE.Vector3(16, 26, 15),
    sunColor: new THREE.Color('#fff8e6'),
    sunIntensity: 2.75,
    hemiSky: new THREE.Color('#b8e4ff'),
    hemiGround: new THREE.Color('#46b3b0'),
    hemiIntensity: 1.15,
    fillColor: new THREE.Color('#b6dcf5'),
    fillIntensity: 0.48,
    shallowWater: new THREE.Color('#34dcd0'),
    midWater: new THREE.Color('#0f8cb8'),
    deepWater: new THREE.Color('#0a4d7d'),
    foamColor: new THREE.Color('#f7feff'),
    specStrength: 1.0,
    windowGlow: 0.08,
    beaconIntensity: 0.08,
    lhLight: 0.0,
    starAlpha: 0.0,
    nightFactor: 0.0,
    cloudColor: new THREE.Color('#ffffff'),
    exposure: 1.08,
  },
  golden: {
    skyZenith: new THREE.Color('#2c4d84'),
    skyMid: new THREE.Color('#d67b66'),
    skyHorizon: new THREE.Color('#ffc27a'),
    sunPos: new THREE.Vector3(-24, 9.5, -15),
    sunColor: new THREE.Color('#ffb166'),
    sunIntensity: 2.55,
    hemiSky: new THREE.Color('#f5b48a'),
    hemiGround: new THREE.Color('#3b5f72'),
    hemiIntensity: 0.92,
    fillColor: new THREE.Color('#7997cc'),
    fillIntensity: 0.42,
    shallowWater: new THREE.Color('#3ca39c'),
    midWater: new THREE.Color('#1c6482'),
    deepWater: new THREE.Color('#133657'),
    foamColor: new THREE.Color('#ffe8cf'),
    specStrength: 1.45,
    windowGlow: 1.25,
    beaconIntensity: 0.34,
    lhLight: 1.4,
    starAlpha: 0.12,
    nightFactor: 0.25,
    cloudColor: new THREE.Color('#ffd0a3'),
    exposure: 1.05,
  },
  night: {
    skyZenith: new THREE.Color('#071229'),
    skyMid: new THREE.Color('#10274f'),
    skyHorizon: new THREE.Color('#21406e'),
    sunPos: new THREE.Vector3(-18, 18, -16),
    sunColor: new THREE.Color('#a8ccf7'),
    sunIntensity: 1.05,
    hemiSky: new THREE.Color('#4d6fa8'),
    hemiGround: new THREE.Color('#183652'),
    hemiIntensity: 0.82,
    fillColor: new THREE.Color('#5a7db8'),
    fillIntensity: 0.36,
    shallowWater: new THREE.Color('#1c6a7a'),
    midWater: new THREE.Color('#0e3759'),
    deepWater: new THREE.Color('#071d36'),
    foamColor: new THREE.Color('#95bfd9'),
    specStrength: 0.72,
    windowGlow: 2.25,
    beaconIntensity: 0.72,
    lhLight: 5.2,
    starAlpha: 1.0,
    nightFactor: 1.0,
    cloudColor: new THREE.Color('#2a456e'),
    exposure: 1.08,
  },
};

export class CoastalAtmosphere {
  constructor(scene, renderer, ocean, builder) {
    this.scene = scene;
    this.renderer = renderer;
    this.ocean = ocean;
    this.builder = builder;

    this.currentPreset = 'golden';
    this.targetPreset = 'golden';

    // Current interpolated state (cloned from golden)
    this.cur = this._clonePreset(TOD_PRESETS.golden);

    this._initLights();
    this._initSkyDome();
    this._initClouds();
    this._applyState();
  }

  _clonePreset(p) {
    return {
      skyZenith: p.skyZenith.clone(),
      skyMid: p.skyMid.clone(),
      skyHorizon: p.skyHorizon.clone(),
      sunPos: p.sunPos.clone(),
      sunColor: p.sunColor.clone(),
      sunIntensity: p.sunIntensity,
      hemiSky: p.hemiSky.clone(),
      hemiGround: p.hemiGround.clone(),
      hemiIntensity: p.hemiIntensity,
      fillColor: p.fillColor.clone(),
      fillIntensity: p.fillIntensity,
      shallowWater: p.shallowWater.clone(),
      midWater: p.midWater.clone(),
      deepWater: p.deepWater.clone(),
      foamColor: p.foamColor.clone(),
      specStrength: p.specStrength,
      windowGlow: p.windowGlow,
      beaconIntensity: p.beaconIntensity,
      lhLight: p.lhLight,
      starAlpha: p.starAlpha,
      nightFactor: p.nightFactor,
      cloudColor: p.cloudColor.clone(),
      exposure: p.exposure,
    };
  }

  _initLights() {
    this.sunLight = new THREE.DirectionalLight(0xfff8e6, 2.75);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 70;
    const d = 14.5;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0xb8e4ff, 0x46b3b0, 1.15);
    this.scene.add(this.hemiLight);

    this.fillLight = new THREE.DirectionalLight(0xb6dcf5, 0.48);
    this.fillLight.position.set(-14, 10, -16);
    this.scene.add(this.fillLight);
  }

  _initSkyDome() {
    this.skyUniforms = {
      uZenith: { value: this.cur.skyZenith.clone() },
      uMid: { value: this.cur.skyMid.clone() },
      uHorizon: { value: this.cur.skyHorizon.clone() },
      uSunDir: { value: this.cur.sunPos.clone().normalize() },
      uSunColor: { value: this.cur.sunColor.clone() },
      uStarAlpha: { value: 0.0 },
      uTime: { value: 0.0 },
    };

    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uStarAlpha;
        uniform float uTime;
        varying vec3 vDir;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }

        void main() {
          vec3 dir = normalize(vDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
          col = mix(col, uZenith, smoothstep(0.20, 0.78, h));

          // Sun / Moon disc & warm atmospheric Mie glow
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float halo = pow(sunDot, 10.0) * 0.32 + pow(sunDot, 64.0) * 0.45;
          float disc = smoothstep(0.9975, 0.9992, sunDot);
          col += uSunColor * (halo + disc * 1.4);

          // Twinkling stars at twilight/night
          if (uStarAlpha > 0.01 && h > 0.08) {
            vec3 cell = floor(dir * 190.0);
            float rnd = hash31(cell);
            if (rnd > 0.992) {
              float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + rnd * 120.0);
              float star = smoothstep(0.992, 0.999, rnd) * twinkle * smoothstep(0.08, 0.26, h);
              col += vec3(0.92, 0.95, 1.0) * star * uStarAlpha * 1.1;
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), skyMat);
    this.scene.add(this.skyDome);
  }

  _initClouds() {
    this.cloudsGroup = new THREE.Group();

    // Soft painted cumulus cloud texture with sunlit upper rim & wispy feathered edges
    const cCanvas = document.createElement('canvas');
    cCanvas.width = 256;
    cCanvas.height = 128;
    const ctx = cCanvas.getContext('2d');
    const blobs = [
      [128, 76, 68, 32, 0.42],
      [78, 82, 54, 26, 0.34],
      [178, 84, 52, 24, 0.32],
      [108, 56, 46, 26, 0.48],
      [148, 58, 42, 24, 0.44],
      [128, 46, 34, 20, 0.50],
    ];
    for (const [bx, by, rx, ry, a] of blobs) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, rx);
      g.addColorStop(0, `rgba(255, 252, 248, ${a})`);
      g.addColorStop(0.55, `rgba(255, 245, 236, ${a * 0.42})`);
      g.addColorStop(1, 'rgba(255, 245, 236, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    const cloudTex = new THREE.CanvasTexture(cCanvas);

    this.cloudMat = new THREE.MeshBasicMaterial({
      map: cloudTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const planeGeo = new THREE.PlaneGeometry(1, 0.5);
    this.clouds = [];
    const cloudDefs = [
      { angle: 0.35, dist: 88, y: 20, w: 38, h: 24, speed: 0.0055 },
      { angle: 1.25, dist: 96, y: 25, w: 46, h: 28, speed: 0.0042 },
      { angle: 2.25, dist: 82, y: 18, w: 34, h: 22, speed: 0.0062 },
      { angle: 3.15, dist: 94, y: 23, w: 44, h: 26, speed: 0.0048 },
      { angle: 4.10, dist: 86, y: 21, w: 36, h: 22, speed: 0.0058 },
      { angle: 5.05, dist: 102, y: 27, w: 50, h: 30, speed: 0.0038 },
      { angle: 5.80, dist: 84, y: 19, w: 32, h: 20, speed: 0.0064 },
    ];

    for (const def of cloudDefs) {
      const m = new THREE.Mesh(planeGeo, this.cloudMat);
      m.scale.set(def.w, def.h, 1);
      m.position.set(Math.cos(def.angle) * def.dist, def.y, Math.sin(def.angle) * def.dist);
      m.lookAt(0, def.y * 0.55, 0);
      this.cloudsGroup.add(m);
      this.clouds.push({ group: m, ...def });
    }
    this.scene.add(this.cloudsGroup);
  }

  setTimeOfDay(name, instant = false) {
    if (!TOD_PRESETS[name]) return;
    this.targetPreset = name;
    this.currentPreset = name;
    if (instant) {
      this.cur = this._clonePreset(TOD_PRESETS[name]);
      this._applyState();
    }
  }

  _applyState() {
    const c = this.cur;
    this.sunLight.position.copy(c.sunPos);
    this.sunLight.color.copy(c.sunColor);
    this.sunLight.intensity = c.sunIntensity;

    this.hemiLight.color.copy(c.hemiSky);
    this.hemiLight.groundColor.copy(c.hemiGround);
    this.hemiLight.intensity = c.hemiIntensity;

    this.fillLight.color.copy(c.fillColor);
    this.fillLight.intensity = c.fillIntensity;

    this.skyUniforms.uZenith.value.copy(c.skyZenith);
    this.skyUniforms.uMid.value.copy(c.skyMid);
    this.skyUniforms.uHorizon.value.copy(c.skyHorizon);
    this.skyUniforms.uSunDir.value.copy(c.sunPos).normalize();
    this.skyUniforms.uSunColor.value.copy(c.sunColor);
    this.skyUniforms.uStarAlpha.value = c.starAlpha;

    this.cloudMat.color.copy(c.cloudColor);
    this.cloudMat.opacity = 0.62 - c.nightFactor * 0.32;

    this.ocean.uniforms.uShallowColor.value.copy(c.shallowWater);
    this.ocean.uniforms.uMidColor.value.copy(c.midWater);
    this.ocean.uniforms.uDeepColor.value.copy(c.deepWater);
    this.ocean.uniforms.uSkyHorizon.value.copy(c.skyHorizon);
    this.ocean.uniforms.uSkyZenith.value.copy(c.skyZenith);
    this.ocean.uniforms.uSunDir.value.copy(c.sunPos).normalize();
    this.ocean.uniforms.uSunColor.value.copy(c.sunColor);
    this.ocean.uniforms.uFoamColor.value.copy(c.foamColor);
    this.ocean.uniforms.uSpecularStrength.value = c.specStrength;
    this.ocean.uniforms.uNightFactor.value = c.nightFactor;

    this.builder.setAtmosphereBlend(c.windowGlow, c.beaconIntensity, c.lhLight);
    this.renderer.toneMappingExposure = c.exposure;
  }

  update(dt, elapsed) {
    const target = TOD_PRESETS[this.targetPreset];
    const k = Math.min(1, dt * 3.8);
    const c = this.cur;

    c.skyZenith.lerp(target.skyZenith, k);
    c.skyMid.lerp(target.skyMid, k);
    c.skyHorizon.lerp(target.skyHorizon, k);
    c.sunPos.lerp(target.sunPos, k);
    c.sunColor.lerp(target.sunColor, k);
    c.sunIntensity += (target.sunIntensity - c.sunIntensity) * k;
    c.hemiSky.lerp(target.hemiSky, k);
    c.hemiGround.lerp(target.hemiGround, k);
    c.hemiIntensity += (target.hemiIntensity - c.hemiIntensity) * k;
    c.fillColor.lerp(target.fillColor, k);
    c.fillIntensity += (target.fillIntensity - c.fillIntensity) * k;
    c.shallowWater.lerp(target.shallowWater, k);
    c.midWater.lerp(target.midWater, k);
    c.deepWater.lerp(target.deepWater, k);
    c.foamColor.lerp(target.foamColor, k);
    c.specStrength += (target.specStrength - c.specStrength) * k;
    c.windowGlow += (target.windowGlow - c.windowGlow) * k;
    c.beaconIntensity += (target.beaconIntensity - c.beaconIntensity) * k;
    c.lhLight += (target.lhLight - c.lhLight) * k;
    c.starAlpha += (target.starAlpha - c.starAlpha) * k;
    c.nightFactor += (target.nightFactor - c.nightFactor) * k;
    c.cloudColor.lerp(target.cloudColor, k);
    c.exposure += (target.exposure - c.exposure) * k;

    this.skyUniforms.uTime.value = elapsed;
    const sunMoved = c.sunPos.distanceToSquared(target.sunPos) > 0.0004;
    this._applyState();

    // Gentle cloud drift
    for (const cl of this.clouds) {
      cl.angle += dt * cl.speed;
      cl.group.position.x = Math.cos(cl.angle) * cl.dist;
      cl.group.position.z = Math.sin(cl.angle) * cl.dist;
      cl.group.lookAt(0, cl.y, 0);
    }
    return sunMoved;
  }
}
