import * as THREE from 'three';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function finalizeTexture(canvas, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures() {
  // 1. Weathered Limestone Masonry (Seawalls & Foundations)
  const stoneCanvas = makeCanvas(256, 256);
  const sCtx = stoneCanvas.getContext('2d');
  const sBumpCanvas = makeCanvas(256, 256);
  const sbCtx = sBumpCanvas.getContext('2d');
  const rand1 = seededRand(104729);

  sCtx.fillStyle = '#c8beae';
  sCtx.fillRect(0, 0, 256, 256);
  sbCtx.fillStyle = '#707070';
  sbCtx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const rowH = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const cols = 4 + (r % 2);
    const offset = (r % 2) * (256 / cols) * 0.5;
    for (let c = -1; c <= cols; c++) {
      const w = 256 / cols;
      const x = c * w + offset;
      const shade = 192 + Math.floor((rand1() - 0.5) * 34);
      const warm = Math.floor((rand1() - 0.5) * 14);
      // Slight darkening near waterline (bottom of texture)
      const wetFactor = r >= rows - 2 ? 0.82 : 1.0;
      const rr = Math.floor((shade + 12 + warm) * wetFactor);
      const gg = Math.floor((shade + 4 + warm * 0.5) * wetFactor);
      const bb = Math.floor((shade - 10) * wetFactor);
      sCtx.fillStyle = `rgb(${rr},${gg},${bb})`;
      sCtx.fillRect(x + 2, y + 2, w - 4, rowH - 4);

      const bVal = 175 + Math.floor((rand1() - 0.5) * 45);
      sbCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      sbCtx.fillRect(x + 2, y + 2, w - 4, rowH - 4);
    }
  }
  // Subtle coastal salt & grain speckle
  for (let i = 0; i < 1800; i++) {
    const x = rand1() * 256;
    const y = rand1() * 256;
    const a = rand1() * 0.1;
    sCtx.fillStyle = rand1() > 0.5 ? `rgba(255,250,240,${a})` : `rgba(60,55,48,${a})`;
    sCtx.fillRect(x, y, 2, 2);
  }

  // 2. White-Balanced Stucco Plaster (tinted per-instance via setColorAt)
  const plasterCanvas = makeCanvas(256, 256);
  const pCtx = plasterCanvas.getContext('2d');
  const pBumpCanvas = makeCanvas(256, 256);
  const pbCtx = pBumpCanvas.getContext('2d');
  const rand2 = seededRand(88213);

  pCtx.fillStyle = '#f8f6f2';
  pCtx.fillRect(0, 0, 256, 256);
  pbCtx.fillStyle = '#808080';
  pbCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 4200; i++) {
    const x = rand2() * 256;
    const y = rand2() * 256;
    const sz = 1 + rand2() * 4;
    const light = rand2() > 0.45;
    pCtx.fillStyle = light ? 'rgba(255,255,255,0.06)' : 'rgba(130,115,100,0.055)';
    pCtx.fillRect(x, y, sz, sz);
    const bv = light ? 148 : 112;
    pbCtx.fillStyle = `rgba(${bv},${bv},${bv},0.3)`;
    pbCtx.fillRect(x, y, sz, sz);
  }
  // Gentle vertical weathering gradient at bottom & top edge
  const grad = pCtx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(95,80,70,0.12)');
  grad.addColorStop(0.15, 'rgba(255,255,255,0.03)');
  grad.addColorStop(0.85, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(95,80,70,0.14)');
  pCtx.fillStyle = grad;
  pCtx.fillRect(0, 0, 256, 256);

  // 3. Curved Terracotta / Coastal Roof Shingles (white-balanced for per-instance tinting)
  const roofCanvas = makeCanvas(256, 256);
  const rCtx = roofCanvas.getContext('2d');
  const rBumpCanvas = makeCanvas(256, 256);
  const rbCtx = rBumpCanvas.getContext('2d');
  const rand3 = seededRand(55901);

  rCtx.fillStyle = '#efefef';
  rCtx.fillRect(0, 0, 256, 256);
  rbCtx.fillStyle = '#707070';
  rbCtx.fillRect(0, 0, 256, 256);

  const tileRows = 10;
  const tileCols = 12;
  const tw = 256 / tileCols;
  const th = 256 / tileRows;
  for (let r = 0; r < tileRows; r++) {
    for (let c = 0; c < tileCols; c++) {
      const x = c * tw;
      const y = r * th;
      const v = 228 + Math.floor((rand3() - 0.5) * 38);
      const tGrad = rCtx.createLinearGradient(x, y, x + tw, y);
      tGrad.addColorStop(0, `rgb(${v - 32},${v - 34},${v - 34})`);
      tGrad.addColorStop(0.45, `rgb(${Math.min(255, v + 14)},${Math.min(255, v + 12)},${Math.min(255, v + 10)})`);
      tGrad.addColorStop(1, `rgb(${v - 28},${v - 30},${v - 30})`);
      rCtx.fillStyle = tGrad;
      rCtx.fillRect(x, y, tw - 0.5, th - 1.5);

      // Horizontal lip shadow
      rCtx.fillStyle = 'rgba(40,25,20,0.22)';
      rCtx.fillRect(x, y + th - 2, tw, 2);

      const bGrad = rbCtx.createLinearGradient(x, y, x + tw, y);
      bGrad.addColorStop(0, '#555555');
      bGrad.addColorStop(0.5, '#dcdcdc');
      bGrad.addColorStop(1, '#555555');
      rbCtx.fillStyle = bGrad;
      rbCtx.fillRect(x, y, tw, th - 2);
      rbCtx.fillStyle = '#252525';
      rbCtx.fillRect(x, y + th - 2, tw, 2);
    }
  }

  // 4. Striped Coastal Lighthouse Drum Texture (crisp crimson & ivory horizontal bands)
  const lhCanvas = makeCanvas(256, 256);
  const lhCtx = lhCanvas.getContext('2d');
  const bands = 6;
  const bandH = 256 / bands;
  for (let b = 0; b < bands; b++) {
    lhCtx.fillStyle = b % 2 === 0 ? '#f6f0e4' : '#c94332';
    lhCtx.fillRect(0, b * bandH, 256, bandH + 1);
  }
  const rand4 = seededRand(4123);
  for (let i = 0; i < 1600; i++) {
    const x = rand4() * 256;
    const y = rand4() * 256;
    lhCtx.fillStyle = rand4() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(60,40,35,0.05)';
    lhCtx.fillRect(x, y, 2, 2);
  }

  // 5. Cobblestone Piazza / Promenade Texture
  const cobbleCanvas = makeCanvas(256, 256);
  const cCtx = cobbleCanvas.getContext('2d');
  const rand5 = seededRand(91827);
  cCtx.fillStyle = '#b4aa9a';
  cCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    const shift = ((y / 16) % 2) * 8;
    for (let x = -16; x < 272; x += 16) {
      const v = 205 + Math.floor((rand5() - 0.5) * 32);
      cCtx.fillStyle = `rgb(${v + 8},${v + 2},${v - 9})`;
      cCtx.beginPath();
      cCtx.roundRect(x + shift + 1.5, y + 1.5, 13, 13, 3);
      cCtx.fill();
    }
  }

  // 6. Weathered Harbor Timber Planks
  const woodCanvas = makeCanvas(256, 256);
  const wCtx = woodCanvas.getContext('2d');
  const rand6 = seededRand(77123);
  wCtx.fillStyle = '#8b684b';
  wCtx.fillRect(0, 0, 256, 256);
  const planks = 8;
  const pw = 256 / planks;
  for (let p = 0; p < planks; p++) {
    const shade = 128 + Math.floor((rand6() - 0.5) * 28);
    wCtx.fillStyle = `rgb(${shade + 22},${shade - 2},${shade - 24})`;
    wCtx.fillRect(p * pw + 1, 0, pw - 2, 256);
    for (let g = 0; g < 18; g++) {
      const gx = p * pw + 2 + rand6() * (pw - 4);
      wCtx.fillStyle = 'rgba(55,35,20,0.14)';
      wCtx.fillRect(gx, 0, 1, 256);
    }
  }

  return {
    stoneMap: finalizeTexture(stoneCanvas, 2, 1, true),
    stoneBump: finalizeTexture(sBumpCanvas, 2, 1, false),
    plasterMap: finalizeTexture(plasterCanvas, 2, 1, true),
    plasterBump: finalizeTexture(pBumpCanvas, 2, 1, false),
    roofMap: finalizeTexture(roofCanvas, 3, 2, true),
    roofBump: finalizeTexture(rBumpCanvas, 3, 2, false),
    lighthouseMap: finalizeTexture(lhCanvas, 1, 1, true),
    cobbleMap: finalizeTexture(cobbleCanvas, 2, 2, true),
    woodMap: finalizeTexture(woodCanvas, 1, 1, true),
  };
}
