import { PALETTE } from './palette.js';
import { isValidCell, HEX_DIRS } from './hexGrid.js';

function pushColumn(out, q, r, height, colors) {
  for (let y = 0; y < height; y++) {
    const color = Array.isArray(colors) ? colors[Math.min(y, colors.length - 1)] : colors;
    out.push({ q, r, y, color });
  }
}

/**
 * Hand-crafted, picturesque Mediterranean / Nordic coastal village:
 * - Sheltered harbor cove on the +X / +Z side facing the opening camera
 * - Proud 5-story striped Coastal Lighthouse on the western headland (-2, 1)
 * - Terraced pastel cottages in Terracotta, Ochre, Ivory, Seafoam, Cobalt, Coral
 * - 3 enclosed ground-level courtyard gardens that automatically sprout cypress trees & blooms
 * - Stone quay promenade & wooden docks jutting into the turquoise basin
 */
export function createStarterVillage() {
  const blocks = [];

  // Headland Lighthouse Spire (height 5 -> auto-morphs into striped coastal lighthouse!)
  pushColumn(blocks, -3, 1, 5, ['ivory', 'ivory', 'ivory', 'terracotta', 'ivory']);
  // Lighthouse keeper's cottage & stone quay beside it
  pushColumn(blocks, -3, 2, 2, ['ivory', 'ivory']);
  pushColumn(blocks, -4, 2, 1, 'ivory'); // rocky breakwater quay
  pushColumn(blocks, -2, 2, 1, 'ivory'); // harbor promenade

  // Upper Village Acropolis (warm terracotta, ochre, coral, cobalt stepping down)
  pushColumn(blocks, -2, 0, 3, ['ochre', 'ochre', 'ochre']);
  pushColumn(blocks, -2, -1, 2, ['terracotta', 'terracotta']);
  pushColumn(blocks, -1, -2, 3, ['coral', 'coral', 'ivory']);
  pushColumn(blocks, 0, -2, 2, ['ivory', 'ivory']);
  pushColumn(blocks, 1, -2, 3, ['cobalt', 'cobalt', 'cobalt']);
  pushColumn(blocks, 2, -2, 2, ['ochre', 'ochre']);
  pushColumn(blocks, 2, -1, 3, ['terracotta', 'terracotta', 'terracotta']);
  pushColumn(blocks, 3, -1, 2, ['seafoam', 'seafoam']);

  // Mid-ring cottages framing TWO lush enclosed courtyard gardens!
  // Courtyard #1 at (-1, 0) surrounded by neighbors
  pushColumn(blocks, -1, 0, 1, 'ivory'); // Garden! (surrounded on all 6 sides)
  // Courtyard #2 at (1, -1) surrounded by neighbors
  pushColumn(blocks, 1, -1, 1, 'ivory'); // Garden! (surrounded on all 6 sides)

  // Surrounding ring around Courtyards #1 & #2
  pushColumn(blocks, -1, -1, 2, ['seafoam', 'seafoam']);
  pushColumn(blocks, 0, -1, 3, ['terracotta', 'ivory', 'terracotta']); // tall townhouse centerpiece
  pushColumn(blocks, 0, 0, 2, ['ochre', 'ochre']);
  pushColumn(blocks, -1, 1, 2, ['cobalt', 'cobalt']);
  pushColumn(blocks, -2, 1, 1, 'ivory'); // stone terrace linking lighthouse to village

  // Eastern Harbor Wing & Waterfront Promenade
  pushColumn(blocks, 1, 0, 2, ['coral', 'coral']);
  pushColumn(blocks, 2, 0, 1, 'ivory'); // Garden / Piazza!
  pushColumn(blocks, 3, 0, 2, ['ivory', 'ivory']);
  pushColumn(blocks, 3, -2, 1, 'ivory'); // north stone jetty

  // Harbor Cove Quays & Boat Pier (sheltered turquoise cove at (0, 2), (1, 1), (1, 2))
  pushColumn(blocks, 0, 1, 1, 'ivory'); // waterfront plaza with lantern
  pushColumn(blocks, -1, 2, 2, ['terracotta', 'terracotta']); // harbor customs house
  pushColumn(blocks, -1, 3, 1, 'ivory'); // south wooden pier jetty
  pushColumn(blocks, 2, 1, 2, ['seafoam', 'seafoam']); // east harbor cottage
  pushColumn(blocks, 2, 2, 1, 'ivory'); // east stone pier arm

  // Northern cliffside cottage for balanced 360° orbit silhouette
  pushColumn(blocks, 0, -3, 2, ['seafoam', 'seafoam']);
  pushColumn(blocks, 1, -3, 1, 'ivory');
  pushColumn(blocks, -1, -3, 1, 'ivory');

  return blocks;
}

/**
 * Procedural organic coastal island generator
 */
export function createRandomIsland(seed = Date.now()) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  // Pick a harmonious 4-color coastal sub-palette + ivory
  const shuffled = [...PALETTE].sort(() => rand() - 0.5);
  const subPalette = ['ivory', shuffled[0].id, shuffled[1].id, shuffled[2].id, shuffled[3].id];

  // Build organic island footprint via random walk + radial lobes (22..32 ground tiles)
  const targetTiles = 24 + Math.floor(rand() * 10);
  const footprint = new Map(); // "q,r" -> { q, r }
  const addFoot = (q, r) => {
    if (!isValidCell(q, r)) return false;
    // Keep within radius 5 for a picturesque diorama composition
    if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) > 5) return false;
    const k = `${q},${r}`;
    if (footprint.has(k)) return false;
    footprint.set(k, { q, r });
    return true;
  };

  addFoot(0, 0);
  for (const d of HEX_DIRS) addFoot(d.dq, d.dr);

  // Carve a harbor cove direction so every random island has a scenic bay
  const coveDirIdx = Math.floor(rand() * 6);
  const coveDir = HEX_DIRS[coveDirIdx];

  let safety = 0;
  while (footprint.size < targetTiles && safety < 400) {
    safety++;
    const arr = [...footprint.values()];
    const pick = arr[Math.floor(rand() * arr.length)];
    const d = HEX_DIRS[Math.floor(rand() * 6)];
    const nq = pick.q + d.dq;
    const nr = pick.r + d.dr;
    // Avoid filling straight into the harbor bay
    const dotCove = nq * coveDir.dq + nr * coveDir.dr;
    if (dotCove > 2.2 && rand() < 0.78) continue;
    addFoot(nq, nr);
  }

  const cells = [...footprint.values()];
  // Pick a scenic outer headland tile for the Lighthouse!
  let lhCell = cells[0];
  let bestScore = -999;
  for (const c of cells) {
    let nCount = 0;
    for (const d of HEX_DIRS) {
      if (footprint.has(`${c.q + d.dq},${c.r + d.dr}`)) nCount++;
    }
    const dist = Math.hypot(c.q, c.r);
    const score = dist * 1.4 - nCount * 0.9 + rand() * 0.8;
    if (score > bestScore && nCount >= 1) {
      bestScore = score;
      lhCell = c;
    }
  }

  const blocks = [];
  let gardensLeft = 3;

  for (const c of cells) {
    const isLH = c.q === lhCell.q && c.r === lhCell.r;
    if (isLH) {
      const lhH = rand() > 0.4 ? 5 : 4;
      pushColumn(blocks, c.q, c.r, lhH, 'ivory');
      continue;
    }

    let nCount = 0;
    let nextToLH = false;
    for (const d of HEX_DIRS) {
      if (footprint.has(`${c.q + d.dq},${c.r + d.dr}`)) nCount++;
      if (c.q + d.dq === lhCell.q && c.r + d.dr === lhCell.r) nextToLH = true;
    }

    // Reserve 2–3 surrounded interior tiles as lush courtyard gardens!
    if (nCount >= 5 && gardensLeft > 0 && rand() < 0.65) {
      gardensLeft--;
      pushColumn(blocks, c.q, c.r, 1, 'ivory');
      continue;
    }

    // Outer jetty tiles stay as open stone quays/promenades
    if (nCount <= 2 && rand() < 0.55) {
      pushColumn(blocks, c.q, c.r, 1, 'ivory');
      continue;
    }

    // Cottage heights: 2..3 stories (never competing with lighthouse next door)
    let h = 1;
    if (nCount >= 4) {
      h = rand() < 0.55 ? 3 : 2;
    } else {
      h = rand() < 0.25 ? 3 : rand() < 0.78 ? 2 : 1;
    }
    if (nextToLH && h > 2) h = 2;

    const mainColor = subPalette[Math.floor(rand() * subPalette.length)];
    pushColumn(blocks, c.q, c.r, h, mainColor);
  }

  return blocks;
}
