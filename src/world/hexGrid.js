import { PALETTE, PALETTE_BY_ID, GARDEN_STYLES, GARDEN_STYLE_BY_ID } from './palette.js';

export const HEX_RADIUS = 1.02;
export const HEX_APOTHEM = HEX_RADIUS * Math.sqrt(3) * 0.5;
export const LEVEL_HEIGHT = 1.12;
export const FOUNDATION_TOP = 0.34;
export const MAX_LEVELS = 6; // y = 0..5
export const BASIN_AXIAL_LIMIT = 8;
export const BASIN_WORLD_RADIUS = 13.85; // ~199 circular buildable hex cells

// Pointy-top axial directions matching unrotated THREE.CylinderGeometry(..., 6)
export const HEX_DIRS = [
  { dq: 1, dr: 0 },   // 0: East (+x)
  { dq: 1, dr: -1 },  // 1: NE
  { dq: 0, dr: -1 },  // 2: NW
  { dq: -1, dr: 0 },  // 3: West (-x)
  { dq: -1, dr: 1 },  // 4: SW
  { dq: 0, dr: 1 },   // 5: SE
];

export const HEX_DIR_NORMALS = HEX_DIRS.map(({ dq, dr }) => {
  const x = HEX_RADIUS * Math.sqrt(3) * (dq + dr * 0.5);
  const z = HEX_RADIUS * 1.5 * dr;
  const len = Math.hypot(x, z);
  const nx = x / len;
  const nz = z / len;
  return { nx, nz, rotY: Math.atan2(nx, nz) };
});

export function axialToWorld(q, r) {
  const x = HEX_RADIUS * Math.sqrt(3) * (q + r * 0.5);
  const z = HEX_RADIUS * 1.5 * r;
  return { x, z };
}

export function axialRound(fq, fr) {
  const fs = -fq - fr;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  let rs = Math.round(fs);
  const dq = Math.abs(rq - fq);
  const dr = Math.abs(rr - fr);
  const ds = Math.abs(rs - fs);
  if (dq > dr && dq > ds) {
    rq = -rr - rs;
  } else if (dr > ds) {
    rr = -rq - rs;
  }
  return { q: rq, r: rr };
}

export function worldToAxial(x, z) {
  const fq = ((Math.sqrt(3) / 3) * x - (1 / 3) * z) / HEX_RADIUS;
  const fr = ((2 / 3) * z) / HEX_RADIUS;
  return axialRound(fq, fr);
}

export function isValidCell(q, r) {
  if (Math.abs(q) > BASIN_AXIAL_LIMIT || Math.abs(r) > BASIN_AXIAL_LIMIT || Math.abs(q + r) > BASIN_AXIAL_LIMIT) {
    return false;
  }
  const { x, z } = axialToWorld(q, r);
  return Math.hypot(x, z) <= BASIN_WORLD_RADIUS;
}

let cachedBasinCells = null;
export function getBasinCells() {
  if (cachedBasinCells) return cachedBasinCells;
  const cells = [];
  for (let q = -BASIN_AXIAL_LIMIT; q <= BASIN_AXIAL_LIMIT; q++) {
    for (let r = -BASIN_AXIAL_LIMIT; r <= BASIN_AXIAL_LIMIT; r++) {
      if (isValidCell(q, r)) {
        cells.push({ q, r, ...axialToWorld(q, r) });
      }
    }
  }
  cachedBasinCells = cells;
  return cells;
}

export function cellKey(q, r) {
  return `${q},${r}`;
}

export function blockKey(q, r, y) {
  return `${q},${r},${y}`;
}

export function levelCenterY(y) {
  if (y === 0) return -0.18;
  return FOUNDATION_TOP + (y - 1) * LEVEL_HEIGHT + LEVEL_HEIGHT * 0.5;
}

export function levelBaseY(y) {
  if (y === 0) return -0.7;
  return FOUNDATION_TOP + (y - 1) * LEVEL_HEIGHT;
}

// Deterministic hash [0, 1) from integer coordinates
export function hashCoord(a, b, c = 0, d = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647 + d * 1274126177) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Signed distance to pointy-top hexagon centered at origin (negative inside)
export function sdPointyHex(px, pz, r) {
  const kx = -0.866025404;
  const kz = 0.5;
  const ky = 0.577350269;
  let x = Math.abs(px);
  let z = Math.abs(pz);
  // Swap x/z to match pointy-top orientation
  const t = x;
  x = z;
  z = t;
  const dot = 2.0 * Math.min(kx * x + kz * z, 0.0);
  x -= dot * kx;
  z -= dot * kz;
  x -= Math.max(-ky * r, Math.min(ky * r, x));
  z -= r;
  return Math.hypot(x, z) * Math.sign(z);
}

export class IslandStore {
  constructor() {
    this.blocks = new Map(); // "q,r,y" -> { q, r, y, color }
    this.history = [];
    this.maxHistory = 60;
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(meta = {}) {
    for (const fn of this.listeners) fn(meta);
  }

  snapshot() {
    const arr = [];
    for (const b of this.blocks.values()) {
      const entry = { q: b.q, r: b.r, y: b.y, color: b.color };
      if (b.garden) {
        entry.garden = true;
        if (b.gardenStyle) entry.gardenStyle = b.gardenStyle;
      }
      arr.push(entry);
    }
    return arr;
  }

  pushHistory() {
    this.history.push(this.snapshot());
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
  }

  get size() {
    return this.blocks.size;
  }

  hasBlock(q, r, y) {
    return this.blocks.has(blockKey(q, r, y));
  }

  getBlock(q, r, y) {
    return this.blocks.get(blockKey(q, r, y)) || null;
  }

  getColumnHeight(q, r) {
    let h = 0;
    while (h < MAX_LEVELS && this.hasBlock(q, r, h)) {
      h++;
    }
    return h;
  }

  countNeighbors(q, r, y) {
    let count = 0;
    for (const d of HEX_DIRS) {
      if (this.hasBlock(q + d.dq, r + d.dr, y)) count++;
    }
    return count;
  }

  isCourtyardGarden(q, r) {
    if (!this.hasBlock(q, r, 0)) return false;
    if (this.hasBlock(q, r, 1)) return false;
    if (this.getBlock(q, r, 0)?.garden) return true;
    const groundNeighbors = this.countNeighbors(q, r, 0);
    const wallNeighbors = this.countNeighbors(q, r, 1);
    return groundNeighbors >= 5 || (groundNeighbors >= 4 && wallNeighbors >= 2) || wallNeighbors >= 3;
  }

  isLighthouseColumn(q, r) {
    const h = this.getColumnHeight(q, r);
    if (h < 4) return false;
    const topY = h - 1;
    // Freestanding spire of >= 4 stories becomes a coastal lighthouse!
    return this.countNeighbors(q, r, topY) === 0;
  }

  addBlock(q, r, y, colorId = 'terracotta') {
    if (!isValidCell(q, r)) return null;
    const clampedY = Math.max(0, Math.min(MAX_LEVELS - 1, y));
    // Ensure grounded stack (fill to lowest empty level up to clampedY)
    const colH = this.getColumnHeight(q, r);
    const targetY = Math.min(clampedY, colH);
    if (targetY >= MAX_LEVELS) return null;
    if (this.hasBlock(q, r, targetY)) return null;

    this.pushHistory();
    const block = { q, r, y: targetY, color: PALETTE_BY_ID[colorId] ? colorId : 'terracotta' };
    this.blocks.set(blockKey(q, r, targetY), block);
    this.emit({ type: 'add', block, isLighthouse: this.isLighthouseColumn(q, r) });
    return block;
  }

  removeBlock(q, r, y) {
    if (!this.hasBlock(q, r, y)) return null;
    this.pushHistory();
    const removed = this.getBlock(q, r, y);
    const colH = this.getColumnHeight(q, r);
    // Shift blocks above down by 1 so buildings stay grounded cleanly
    for (let lv = y; lv < colH - 1; lv++) {
      const above = this.getBlock(q, r, lv + 1);
      this.blocks.set(blockKey(q, r, lv), { q, r, y: lv, color: above.color });
    }
    this.blocks.delete(blockKey(q, r, colH - 1));
    this.emit({ type: 'remove', block: removed });
    return removed;
  }

  removeColumn(q, r) {
    const colH = this.getColumnHeight(q, r);
    if (colH === 0) return [];
    this.pushHistory();
    const removed = [];
    for (let lv = 0; lv < colH; lv++) {
      const b = this.getBlock(q, r, lv);
      if (b) removed.push(b);
      this.blocks.delete(blockKey(q, r, lv));
    }
    this.emit({ type: 'remove', block: removed[0], removedCount: removed.length });
    return removed;
  }

  paintBlock(q, r, y, colorId) {
    const key = blockKey(q, r, y);
    const existing = this.blocks.get(key);
    if (!existing) return null;
    const validColor = PALETTE_BY_ID[colorId] ? colorId : 'terracotta';
    if (existing.color === validColor) return null;

    this.pushHistory();
    const updated = { ...existing, color: validColor };
    this.blocks.set(key, updated);
    this.emit({ type: 'paint', block: updated });
    return updated;
  }

  toggleGarden(q, r, gardenStyle = 'cypress', colorId = 'terracotta') {
    if (!isValidCell(q, r)) return { status: 'invalid' };
    if (this.hasBlock(q, r, 1)) return { status: 'blocked' };

    const validStyle = GARDEN_STYLE_BY_ID[gardenStyle] ? gardenStyle : 'cypress';
    const key = blockKey(q, r, 0);
    const existing = this.blocks.get(key);
    this.pushHistory();

    if (!existing) {
      const block = {
        q,
        r,
        y: 0,
        color: PALETTE_BY_ID[colorId] ? colorId : 'terracotta',
        garden: true,
        gardenStyle: validStyle,
      };
      this.blocks.set(key, block);
      this.emit({ type: 'garden', block, created: true });
      return { status: 'planted', block };
    }

    // If already a garden with a different flora style, switch its style instead of clearing!
    if (existing.garden && (existing.gardenStyle || 'cypress') !== validStyle) {
      const updated = { ...existing, gardenStyle: validStyle };
      this.blocks.set(key, updated);
      this.emit({ type: 'garden', block: updated, created: false });
      return { status: 'planted', block: updated };
    }

    const updated = { ...existing, garden: !existing.garden };
    if (updated.garden) {
      updated.gardenStyle = validStyle;
    } else {
      delete updated.garden;
      delete updated.gardenStyle;
    }
    this.blocks.set(key, updated);
    this.emit({ type: 'garden', block: updated, created: false });
    return { status: updated.garden ? 'planted' : 'cleared', block: updated };
  }

  undo() {
    if (this.history.length === 0) return false;
    const prev = this.history.pop();
    this.blocks.clear();
    for (const b of prev) {
      this.blocks.set(blockKey(b.q, b.r, b.y), { ...b });
    }
    this.emit({ type: 'restore' });
    return true;
  }

  clear() {
    if (this.blocks.size === 0) return false;
    this.pushHistory();
    this.blocks.clear();
    this.emit({ type: 'clear' });
    return true;
  }

  loadBlocks(list, pushUndo = false) {
    if (pushUndo) this.pushHistory();
    this.blocks.clear();
    for (const item of list) {
      if (!isValidCell(item.q, item.r)) continue;
      if (item.y < 0 || item.y >= MAX_LEVELS) continue;
      const color = PALETTE_BY_ID[item.color] ? item.color : PALETTE[0].id;
      const entry = {
        q: item.q,
        r: item.r,
        y: item.y,
        color,
      };
      if (item.y === 0 && item.garden) {
        entry.garden = true;
        if (item.gardenStyle && GARDEN_STYLE_BY_ID[item.gardenStyle]) {
          entry.gardenStyle = item.gardenStyle;
        }
      }
      this.blocks.set(blockKey(item.q, item.r, item.y), entry);
    }
    // Enforce no floating gaps
    for (const b of [...this.blocks.values()]) {
      for (let lv = 0; lv < b.y; lv++) {
        if (!this.hasBlock(b.q, b.r, lv)) {
          this.blocks.set(blockKey(b.q, b.r, lv), { q: b.q, r: b.r, y: lv, color: b.color });
        }
      }
    }
    this.emit({ type: 'load' });
  }

  // Compact base64url encoding: 2 bytes per block:
  // byte0 = ((q + 10) << 3) | (y & 7)   [5 bits for q in [-10..21], 3 bits for y in [0..7]]
  // byte1 = ((r + 10) << 3) | (colorIdx & 7)
  encodeToHash() {
    const list = this.snapshot();
    const bytes = new Uint8Array(list.length * 2);
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const ci = (b.y === 0 && b.garden) ? 7 : ((PALETTE_BY_ID[b.color]?.index ?? 0) & 7);
      bytes[i * 2] = (((b.q + 10) & 31) << 3) | (b.y & 7);
      bytes[i * 2 + 1] = (((b.r + 10) & 31) << 3) | ci;
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return `#i=${b64}`;
  }

  static decodeFromHash(hash) {
    if (!hash || !hash.startsWith('#i=')) return null;
    try {
      let b64 = hash.slice(3).replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      const bin = atob(b64);
      if (bin.length === 0 || bin.length % 2 !== 0) return null;
      const blocks = [];
      for (let i = 0; i < bin.length; i += 2) {
        const b0 = bin.charCodeAt(i);
        const b1 = bin.charCodeAt(i + 1);
        const q = (b0 >> 3) - 10;
        const y = b0 & 7;
        const r = (b1 >> 3) - 10;
        const ci = b1 & 7;
        if (!isValidCell(q, r) || y >= MAX_LEVELS) continue;
        const isGarden = y === 0 && ci === 7;
        const color = PALETTE[ci % PALETTE.length].id;
        blocks.push(isGarden ? { q, r, y, color, garden: true } : { q, r, y, color });
      }
      return blocks.length > 0 ? blocks : null;
    } catch {
      return null;
    }
  }
}
