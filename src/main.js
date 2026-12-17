import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './style.css';
import { PALETTE, PALETTE_BY_ID, GARDEN_STYLES, GARDEN_STYLE_BY_ID } from './world/palette.js';
import { createProceduralTextures } from './world/textures.js';
import { IslandStore } from './world/hexGrid.js';
import { createStarterVillage, createRandomIsland } from './world/presets.js';
import { IslandBuilder } from './world/islandBuilder.js';
import { CoastalOcean } from './world/ocean.js';
import { CoastalAtmosphere } from './world/atmosphere.js';
import { CoastalSeabirds } from './world/seabirds.js';
import { CoastalAudio } from './systems/audio.js';
import { IslandInteraction } from './systems/interaction.js';
import { track, trackFirstInteraction, bindGlobalSessionTracking, getDeviceType } from './systems/analytics.js';

// App state
const state = {
  tod: 'golden',
  color: PALETTE[0].id,
  gardenStyle: GARDEN_STYLES[0].id,
  eraseScope: 'block',
  tool: 'build',
};

// DOM references
const canvas = document.getElementById('scene');
const loader = document.getElementById('loader');
const loaderFill = document.getElementById('loader-fill');
const loaderStatus = document.getElementById('loader-status');
const statBlocks = document.getElementById('stat-blocks');
const statLighthouses = document.getElementById('stat-lighthouses');
const statGardens = document.getElementById('stat-gardens');
const swatchGroup = document.getElementById('swatch-group');
const swatchLabel = document.getElementById('swatch-label');
const gardenGroup = document.getElementById('garden-group');
const gardenLabel = document.getElementById('garden-label');
const slotPaint = document.getElementById('slot-paint');
const slotGarden = document.getElementById('slot-garden');
const slotErase = document.getElementById('slot-erase');
const eraseScopeGroup = document.getElementById('erase-scope-group');
const btnAudio = document.getElementById('btn-audio');
const btnHelp = document.getElementById('btn-help');
const guidePopover = document.getElementById('guide-popover');
const guideClose = document.getElementById('guide-close');
const audioLabel = document.getElementById('audio-label');
const toastEl = document.getElementById('toast');
const mobileHintEl = document.getElementById('mobile-hint');

let hintDismissed = false;
function dismissMobileHint() {
  if (hintDismissed || !mobileHintEl) return;
  hintDismissed = true;
  mobileHintEl.classList.add('dismissed');
}
setTimeout(dismissMobileHint, 10000);

let toastTimer = null;
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 2200);
}

// Renderer
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;

// Scene & Camera
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.25, 420);
// Inviting low-horizon golden-hour hero framing matching the lighthouse & sunset reflection
const introCamera = {
  active: false,
  t: 0,
  duration: 3.0,
  startPos: new THREE.Vector3(),
  endPos: new THREE.Vector3(),
  startTarget: new THREE.Vector3(),
  endTarget: new THREE.Vector3(),
};

function applyResponsiveCamera(resetPosition = false) {
  const aspect = window.innerWidth / window.innerHeight;
  const isPortrait = aspect < 0.78;
  camera.fov = isPortrait ? 52 : 42;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();

  if (resetPosition) {
    if (isPortrait) {
      // Portrait mobile framing: entire lighthouse + island + golden horizon uncropped with breathing room
      introCamera.startPos.set(22.4, 16.2, 29.8);
      introCamera.endPos.set(17.8, 7.6, 24.4);
      introCamera.startTarget.set(-0.65, 2.4, -0.2);
      introCamera.endTarget.set(-0.65, 1.85, -0.2);
    } else {
      introCamera.startPos.set(15.2, 12.8, 21.6);
      introCamera.endPos.set(10.6, 4.9, 14.5);
      introCamera.startTarget.set(-0.3, 2.1, -0.2);
      introCamera.endTarget.set(-0.3, 1.45, -0.2);
    }
    camera.position.copy(introCamera.startPos);
    controls.target.copy(introCamera.startTarget);
    controls.update();
  }
}

// Smooth OrbitControls clamped cleanly above water
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.minDistance = 7.5;
controls.maxDistance = 42.0;
controls.minPolarAngle = 0.18;
controls.maxPolarAngle = Math.PI * 0.455; // stays gracefully above ocean surface
controls.panSpeed = 0.7;
controls.rotateSpeed = 0.78;
applyResponsiveCamera(true);

// Clamp pan target inside coastal basin
const PAN_LIMIT = 11.5;
controls.addEventListener('start', () => {
  introCamera.active = false;
  trackFirstInteraction('orbit');
});
controls.addEventListener('change', () => {
  controls.target.x = Math.max(-PAN_LIMIT, Math.min(PAN_LIMIT, controls.target.x));
  controls.target.z = Math.max(-PAN_LIMIT, Math.min(PAN_LIMIT, controls.target.z));
  controls.target.y = Math.max(0.2, Math.min(5.5, controls.target.y));
});

// Core Systems
loaderFill.style.width = '45%';
loaderStatus.textContent = 'TEXTURING PLASTER & TERRACOTTA...';
const textures = createProceduralTextures();
const store = new IslandStore();

loaderFill.style.width = '72%';
loaderStatus.textContent = 'CRAFTING TURQUOISE OCEAN SHADER...';
const ocean = new CoastalOcean(store);
scene.add(ocean.mesh);
scene.add(ocean.raycastDisc);

const builder = new IslandBuilder(store, textures);
scene.add(builder.root);
scene.add(builder.proxyGroup);

const atmosphere = new CoastalAtmosphere(scene, renderer, ocean, builder);
const seabirds = new CoastalSeabirds(12);
scene.add(seabirds.group);
const audio = new CoastalAudio();

function updateStatsUI() {
  const n = store.size;
  statBlocks.textContent = `${n} ${n === 1 ? 'BLOCK' : 'BLOCKS'}`;
  const lh = builder.lighthouseCount;
  statLighthouses.textContent = `${lh} ${lh === 1 ? 'LIGHTHOUSE' : 'LIGHTHOUSES'}`;
  const gd = builder.gardenCount;
  if (statGardens) {
    statGardens.textContent = `${gd} ${gd === 1 ? 'GARDEN' : 'GARDENS'}`;
  }
}

// Rebuild architecture & shoreline SDF whenever store mutates
let nudgedPier = false;
let prevGardenCount = 0;
store.onChange((meta) => {
  builder.rebuild();
  if (!meta.block || meta.block.y === 0 || meta.type === 'load' || meta.type === 'clear' || meta.type === 'restore') {
    ocean.updateShorelineSDF();
  }
  renderer.shadowMap.needsUpdate = true;
  updateStatsUI();

  if (meta.type === 'add' || meta.type === 'remove' || meta.type === 'paint' || meta.type === 'garden') {
    dismissMobileHint();
  }

  if (meta.type === 'load' || meta.type === 'clear' || meta.type === 'restore') {
    prevGardenCount = builder.gardenCount;
  } else {
    const gd = builder.gardenCount;
    if (gd > prevGardenCount) {
      const gained = gd - prevGardenCount;
      showToast(gained > 1 ? `${gained} courtyard gardens sprouted!` : `Courtyard garden sprouted! (${gd} total)`);
    } else if (!nudgedPier && meta.type === 'add' && meta.block?.y === 0) {
      nudgedPier = true;
      const pal = PALETTE_BY_ID[state.color] || PALETTE_BY_ID.terracotta;
      showToast(`Stone pier laid — tap it again for a ${pal.name} cottage`);
    }
    prevGardenCount = gd;
  }
});

// Load from URL hash if present, else curated starter coastal village
loaderFill.style.width = '92%';
loaderStatus.textContent = 'RAISING COASTAL VILLAGE...';
const sharedBlocks = IslandStore.decodeFromHash(window.location.hash);
if (sharedBlocks) {
  store.loadBlocks(sharedBlocks, false);
  track('shared_island_loaded', { blocks: store.size, lighthouses: builder.lighthouseCount, gardens: builder.gardenCount });
} else {
  store.loadBlocks(createStarterVillage(), false);
}
track('app_loaded', {
  shared_island: Boolean(sharedBlocks),
  initial_blocks: store.size,
  viewport_width: window.innerWidth,
  viewport_height: window.innerHeight,
  device_type: getDeviceType(),
});

let prevLighthouseCount = builder.lighthouseCount;
// Interaction (click-to-build, paint, right-click erase, ghost cursor)
const interaction = new IslandInteraction({
  domElement: renderer.domElement,
  camera,
  scene,
  store,
  builder,
  ocean,
  audio,
  getState: () => state,
  onAction: (action, data) => {
    if (action === 'paint_foundation' || action === 'paint_empty') {
      showToast('Paint only recolors cottages — tap a wall or roof');
    } else if (action === 'garden_blocked') {
      showToast('Erase buildings on this tile first to plant a garden');
    } else if (action === 'add' && data) {
      trackFirstInteraction('build');
      const lhCount = builder.lighthouseCount;
      track('block_placed', {
        color: data.color,
        level: data.y,
        is_lighthouse: store.isLighthouseColumn(data.q, data.r),
        total_blocks: store.size,
        total_lighthouses: lhCount,
        total_gardens: builder.gardenCount,
      });
      if (lhCount > prevLighthouseCount) {
        track('lighthouse_created', { total_lighthouses: lhCount, total_blocks: store.size });
      }
      prevLighthouseCount = lhCount;
    } else if (action === 'garden' && data) {
      trackFirstInteraction('garden');
      track('garden_planted', {
        style: state.gardenStyle,
        status: data.status,
        total_gardens: builder.gardenCount,
      });
    } else if (action === 'paint' && data) {
      trackFirstInteraction('paint');
      track('block_painted', { color: data.color, level: data.y });
    } else if (action === 'remove') {
      trackFirstInteraction('erase');
      prevLighthouseCount = builder.lighthouseCount;
      track('block_erased', { scope: state.eraseScope, total_blocks: store.size });
    }
  },
});

// Build Two-Tone Cottage Swatches UI
function buildSwatches() {
  swatchGroup.innerHTML = '';
  for (const p of PALETTE) {
    const btn = document.createElement('button');
    btn.className = 'swatch-btn' + (p.id === state.color ? ' active' : '');
    btn.style.setProperty('--swatch-color', p.hex);
    btn.style.setProperty('--roof-color', p.roofHex);
    btn.dataset.color = p.id;
    btn.title = `Cottage Paint: ${p.name} (${p.key})`;
    btn.setAttribute('aria-label', `${p.name} cottage paint`);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(p.id === state.color));
    btn.addEventListener('click', () => {
      setColor(p.id, true);
      track('color_selected', { color: p.id, via: 'click' });
    });
    swatchGroup.appendChild(btn);
  }
}

function setColor(colorId, announce = false) {
  state.color = colorId;
  const pal = PALETTE_BY_ID[colorId] || PALETTE_BY_ID.terracotta;
  if (swatchLabel) swatchLabel.textContent = pal.name;
  // Picking a swatch switches out of Erase into Build (keeps Paint if already painting!)
  if (state.tool === 'erase') setTool('build');
  swatchGroup.querySelectorAll('.swatch-btn').forEach((btn) => {
    const active = btn.dataset.color === colorId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  if (announce && window.innerWidth <= 680) {
    showToast(`${pal.name} cottage paint`);
  }
}

const todGroup = document.getElementById('tod-group');
const modeGroup = document.getElementById('mode-group');

function syncGlassSlider(groupEl, activeSelector, instant = false) {
  if (!groupEl) return;
  const thumb = groupEl.querySelector('.ios-glass-thumb');
  const activeBtn = groupEl.querySelector(activeSelector);
  if (!thumb || !activeBtn) return;

  if (instant) {
    thumb.style.transition = 'none';
  }
  thumb.style.width = `${activeBtn.offsetWidth}px`;
  thumb.style.transform = `translate3d(${activeBtn.offsetLeft}px, 0, 0)`;
  if (instant) {
    // Force layout flush before restoring spring transition
    thumb.offsetHeight;
    thumb.style.transition = '';
  }
}

function buildGardenSwatches() {
  if (!gardenGroup) return;
  gardenGroup.innerHTML = '';
  for (const g of GARDEN_STYLES) {
    const btn = document.createElement('button');
    btn.className = 'swatch-btn' + (g.id === state.gardenStyle ? ' active' : '');
    btn.style.setProperty('--swatch-color', g.hex);
    btn.style.setProperty('--roof-color', g.accentHex);
    btn.dataset.garden = g.id;
    btn.title = `Garden Flora: ${g.name}`;
    btn.setAttribute('aria-label', `${g.name} garden style`);
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(g.id === state.gardenStyle));
    btn.addEventListener('click', () => {
      setGardenStyle(g.id, true);
      track('garden_style_selected', { style: g.id });
    });
    gardenGroup.appendChild(btn);
  }
}

function setGardenStyle(styleId, announce = false) {
  state.gardenStyle = styleId;
  const g = GARDEN_STYLE_BY_ID[styleId] || GARDEN_STYLE_BY_ID.cypress;
  if (gardenLabel) gardenLabel.textContent = g.name;
  gardenGroup?.querySelectorAll('.swatch-btn').forEach((btn) => {
    const active = btn.dataset.garden === styleId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  if (announce && window.innerWidth <= 680) {
    showToast(`${g.name} garden flora`);
  }
}

function setEraseScope(scope, instant = false) {
  state.eraseScope = scope;
  eraseScopeGroup?.querySelectorAll('.scope-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.scope === scope);
  });
  syncGlassSlider(eraseScopeGroup, '.scope-btn.active', instant);
}

function setTool(tool, instant = false) {
  const prevTool = state.tool;
  state.tool = tool;
  if (modeGroup) modeGroup.dataset.activeTool = tool;
  document.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === tool);
  });

  // Morph left tray contextually for Build/Paint vs Garden vs Erase!
  slotPaint?.classList.toggle('is-hidden', tool === 'garden' || tool === 'erase');
  slotGarden?.classList.toggle('is-hidden', tool !== 'garden');
  slotErase?.classList.toggle('is-hidden', tool !== 'erase');

  if (tool === 'erase') {
    requestAnimationFrame(() => syncGlassSlider(eraseScopeGroup, '.scope-btn.active', true));
  }
  if (!instant && tool === 'paint' && prevTool !== 'paint') {
    showToast('Paint mode — tap any cottage wall or roof to recolor');
  }

  syncGlassSlider(modeGroup, '.mode-btn.active', instant);
  canvas.style.cursor = tool === 'erase' ? 'cell' : tool === 'paint' ? 'pointer' : 'crosshair';
}

function setTimeOfDay(tod, instant = false) {
  state.tod = tod;
  atmosphere.setTimeOfDay(tod, instant);
  document.querySelectorAll('[data-tod]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tod === tod);
  });
  syncGlassSlider(todGroup, '.pill-btn.active', instant);
}

buildSwatches();
buildGardenSwatches();
// Initialize Liquid Glass sliders without initial slide-in jump
requestAnimationFrame(() => {
  syncGlassSlider(todGroup, '.pill-btn.active', true);
  syncGlassSlider(modeGroup, '.mode-btn.active', true);
  syncGlassSlider(eraseScopeGroup, '.scope-btn.active', true);
});

// Bind HUD buttons
document.querySelectorAll('[data-tod]').forEach((btn) => {
  btn.addEventListener('click', () => {
    setTimeOfDay(btn.dataset.tod);
    trackFirstInteraction('ui');
    track('time_of_day_changed', { tod: btn.dataset.tod });
  });
});

document.querySelectorAll('.mode-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    setTool(btn.dataset.tool);
    trackFirstInteraction('ui');
    track('tool_selected', { tool: btn.dataset.tool, via: 'click' });
  });
});

eraseScopeGroup?.querySelectorAll('.scope-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    setEraseScope(btn.dataset.scope);
    track('erase_scope_selected', { scope: btn.dataset.scope });
  });
});

if (btnHelp && guidePopover) {
  const toggleGuide = (force) => {
    const open = typeof force === 'boolean' ? force : !guidePopover.classList.contains('open');
    guidePopover.classList.toggle('open', open);
    guidePopover.setAttribute('aria-hidden', String(!open));
    btnHelp.setAttribute('aria-expanded', String(open));
    btnHelp.classList.toggle('active', open);
    if (open) track('guide_opened');
  };
  btnHelp.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleGuide();
  });
  guideClose?.addEventListener('click', () => toggleGuide(false));
  document.addEventListener('pointerdown', (e) => {
    if (guidePopover.classList.contains('open') && !guidePopover.contains(e.target) && e.target !== btnHelp) {
      toggleGuide(false);
    }
  });
}

btnAudio.addEventListener('click', () => {
  const on = audio.toggle();
  btnAudio.classList.toggle('active', on);
  btnAudio.setAttribute('aria-pressed', String(on));
  btnAudio.title = on ? 'Sound Effects On (M)' : 'Sound Effects Off (M)';
  track('audio_toggled', { enabled: on });
});

document.getElementById('btn-undo').addEventListener('click', () => {
  if (store.undo()) {
    audio.playRemove(1);
    showToast('Undid last change');
    prevLighthouseCount = builder.lighthouseCount;
    track('undo_used', { remaining_blocks: store.size });
  } else {
    showToast('Nothing to undo');
  }
});

document.getElementById('btn-random').addEventListener('click', () => {
  store.loadBlocks(createRandomIsland(Date.now() + Math.floor(Math.random() * 9999)), true);
  // Trigger a crisp wave of spring pops on newly generated top tiles
  for (const b of store.blocks.values()) {
    if (b.y === store.getColumnHeight(b.q, b.r) - 1) {
      builder.triggerSpring(b.q, b.r, b.y);
    }
  }
  audio.playPlace(3, true);
  showToast('Generated new coastal island');
  prevLighthouseCount = builder.lighthouseCount;
  track('island_randomized', {
    blocks: store.size,
    lighthouses: builder.lighthouseCount,
    gardens: builder.gardenCount,
  });
});

document.getElementById('btn-clear').addEventListener('click', () => {
  const prevBlocks = store.size;
  if (store.clear()) {
    audio.playRemove(0);
    showToast('Cleared island basin');
    prevLighthouseCount = 0;
    track('island_cleared', { prev_blocks: prevBlocks });
  }
});

document.getElementById('btn-share').addEventListener('click', async () => {
  const hash = store.encodeToHash();
  try {
    window.history.replaceState(null, '', hash);
  } catch {
    window.location.hash = hash;
  }
  const url = window.location.href;
  let clipboardCopied = false;
  try {
    await navigator.clipboard.writeText(url);
    clipboardCopied = true;
    showToast('Island URL copied — send it so anyone can explore & build!');
  } catch {
    showToast('Island encoded in page URL!');
  }
  track('island_shared', {
    blocks: store.size,
    lighthouses: builder.lighthouseCount,
    gardens: builder.gardenCount,
    clipboard_copied: clipboardCopied,
  });
});

// Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '6') {
    const idx = parseInt(k, 10) - 1;
    if (PALETTE[idx]) {
      setColor(PALETTE[idx].id);
      track('color_selected', { color: PALETTE[idx].id, via: 'shortcut' });
    }
  } else if (k === 'b') {
    setTool('build');
    track('tool_selected', { tool: 'build', via: 'shortcut' });
  } else if (k === 'g') {
    setTool('garden');
    track('tool_selected', { tool: 'garden', via: 'shortcut' });
  } else if (k === 'p') {
    setTool('paint');
    track('tool_selected', { tool: 'paint', via: 'shortcut' });
  } else if (k === 'e') {
    setTool('erase');
    track('tool_selected', { tool: 'erase', via: 'shortcut' });
  } else if (k === 'z') {
    if (store.undo()) {
      prevLighthouseCount = builder.lighthouseCount;
      track('undo_used', { remaining_blocks: store.size });
    }
  } else if (k === 'm') {
    btnAudio.click();
  }
});

// Resize handling
window.addEventListener('resize', () => {
  applyResponsiveCamera(false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  syncGlassSlider(todGroup, '.pill-btn.active', true);
  syncGlassSlider(modeGroup, '.mode-btn.active', true);
});

// Expose lightweight verification state
window.__ISLAND_STATE__ = {
  get blocks() { return store.size; },
  get tod() { return state.tod; },
  get color() { return state.color; },
  get tool() { return state.tool; },
  get calls() { return renderer.info.render.calls; },
  get tris() { return renderer.info.render.triangles; },
  get lighthouses() { return builder.lighthouseCount; },
  get gardens() { return builder.gardenCount; },
  setTimeOfDay: (tod, instant = true) => setTimeOfDay(tod, instant),
  setTool: (tool) => setTool(tool),
  setColor: (c) => setColor(c),
  addBlock: (q, r, y, c) => store.addBlock(q, r, y, c || state.color),
};

// Animation Loop
const clock = new THREE.Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  elapsed += dt;

  if (introCamera.active) {
    introCamera.t = Math.min(introCamera.duration, introCamera.t + dt);
    const u = introCamera.t / introCamera.duration;
    const ease = 1 - Math.pow(1 - u, 3);
    camera.position.lerpVectors(introCamera.startPos, introCamera.endPos, ease);
    controls.target.lerpVectors(introCamera.startTarget, introCamera.endTarget, ease);
    if (u >= 1) introCamera.active = false;
  }

  controls.update();
  ocean.update(elapsed);
  const sunMoved = atmosphere.update(dt, elapsed);
  const hasSprings = builder.springs.size > 0 || Boolean(builder.lighthouseIntro);
  builder.update(dt, elapsed);
  seabirds.update(elapsed);
  interaction.update(elapsed);

  if (sunMoved || hasSprings) {
    renderer.shadowMap.needsUpdate = true;
  }

  ocean.renderReflection(renderer, scene, camera);
  renderer.render(scene, camera);
}

// About Dev menu tap toggle (clean toggle on touch, zero sticky focus/hover!)
const devMenuWrap = document.getElementById('dev-menu-wrap');
const devBadgeBtn = document.getElementById('dev-badge-btn');
if (devMenuWrap && devBadgeBtn) {
  const closeDevMenu = () => {
    devMenuWrap.classList.remove('open');
    devBadgeBtn.setAttribute('aria-expanded', 'false');
    devBadgeBtn.blur();
  };
  devBadgeBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const isOpen = devMenuWrap.classList.toggle('open');
    devBadgeBtn.setAttribute('aria-expanded', String(isOpen));
    if (!isOpen) devBadgeBtn.blur();
    track('about_dev_toggled', { open: isOpen });
  });
  devMenuWrap.querySelectorAll('.dev-menu-item').forEach((link) => {
    link.addEventListener('click', () => {
      const label = link.querySelector('span > span')?.textContent?.trim().toLowerCase() || 'unknown';
      track('dev_link_clicked', { platform: label });
    });
  });
  document.addEventListener('pointerdown', (e) => {
    if (devMenuWrap.classList.contains('open') && !devMenuWrap.contains(e.target)) {
      closeDevMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && devMenuWrap.classList.contains('open')) closeDevMenu();
  });
}

canvas.addEventListener('webglcontextlost', () => {
  track('webgl_context_lost');
});

bindGlobalSessionTracking(() => ({
  blocks: store.size,
  lighthouses: builder.lighthouseCount,
  gardens: builder.gardenCount,
  tod: state.tod,
}));

// Fade out loader once first frame renders
loaderFill.style.width = '100%';
animate();
requestAnimationFrame(() => {
  setTimeout(() => {
    loader.classList.add('hidden');
    introCamera.active = true;
    introCamera.t = 0;
    builder.triggerIntroCascade();
  }, 180);
});
