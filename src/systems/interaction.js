import * as THREE from 'three';
import {
  HEX_RADIUS,
  LEVEL_HEIGHT,
  MAX_LEVELS,
  HEX_DIRS,
  HEX_DIR_NORMALS,
  axialToWorld,
  worldToAxial,
  isValidCell,
  levelCenterY,
} from '../world/hexGrid.js';
import { PALETTE_BY_ID, GARDEN_STYLE_BY_ID } from '../world/palette.js';

export class IslandInteraction {
  constructor({ domElement, camera, scene, store, builder, ocean, audio, getState, onAction }) {
    this.domElement = domElement;
    this.camera = camera;
    this.scene = scene;
    this.store = store;
    this.builder = builder;
    this.ocean = ocean;
    this.audio = audio;
    this.getState = getState;
    this.onAction = onAction;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2(-99, -99);
    this.hoverTarget = null; // { mode: 'build'|'erase', q, r, y }

    this.pointerDownPos = null;
    this.pointerDownButton = -1;
    this.activePointers = new Set();

    this._initGhostCursor();
    this._bindEvents();
  }

  _initGhostCursor() {
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.visible = false;

    const geoBase = new THREE.CylinderGeometry(HEX_RADIUS * 1.02, HEX_RADIUS * 1.04, 0.56, 6);
    const geoStory = new THREE.CylinderGeometry(HEX_RADIUS * 0.96, HEX_RADIUS * 0.96, LEVEL_HEIGHT, 6);

    this.ghostFillMat = new THREE.MeshBasicMaterial({
      color: 0xd8724e,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.ghostEdgeMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
    });

    this.ghostBaseMesh = new THREE.Mesh(geoBase, this.ghostFillMat);
    this.ghostBaseEdge = new THREE.LineSegments(new THREE.EdgesGeometry(geoBase), this.ghostEdgeMat);
    this.ghostBaseGroup = new THREE.Group();
    this.ghostBaseGroup.add(this.ghostBaseMesh, this.ghostBaseEdge);

    this.ghostStoryMesh = new THREE.Mesh(geoStory, this.ghostFillMat);
    this.ghostStoryEdge = new THREE.LineSegments(new THREE.EdgesGeometry(geoStory), this.ghostEdgeMat);
    this.ghostStoryGroup = new THREE.Group();
    this.ghostStoryGroup.add(this.ghostStoryMesh, this.ghostStoryEdge);

    this.ghostGroup.add(this.ghostBaseGroup, this.ghostStoryGroup);
    this.scene.add(this.ghostGroup);
  }

  _updateNDC(clientX, clientY) {
    const rect = this.domElement.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  }

  _pick(modeOverride = null) {
    const state = this.getState();
    const mode = modeOverride || state.tool;
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const targets = [...this.builder.proxyMeshes, this.ocean.raycastDisc];
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
    if (mode === 'erase') {
      if (hit.object === this.ocean.raycastDisc) return null;
      const { q, r, y } = hit.object.userData;
      return { mode: 'erase', q, r, y };
    }

    if (mode === 'paint') {
      if (hit.object === this.ocean.raycastDisc) return { mode: 'paint_empty' };
      const { q, r, y } = hit.object.userData;
      return { mode: 'paint', q, r, y };
    }

    if (mode === 'garden') {
      if (hit.object === this.ocean.raycastDisc) {
        const { q, r } = worldToAxial(hit.point.x, hit.point.z);
        if (!isValidCell(q, r)) return null;
        return { mode: 'garden', q, r, y: 0 };
      }
      const { q, r, y } = hit.object.userData;
      return { mode: 'garden', q, r, y };
    }

    // Build mode
    if (hit.object === this.ocean.raycastDisc) {
      const { q, r } = worldToAxial(hit.point.x, hit.point.z);
      if (!isValidCell(q, r)) return null;
      const colH = this.store.getColumnHeight(q, r);
      if (colH >= MAX_LEVELS) return null;
      return { mode: 'build', q, r, y: colH };
    }

    // Hit an existing block proxy
    const { q, r, y } = hit.object.userData;
    const worldNormal = hit.face
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
      : new THREE.Vector3(0, 1, 0);

    if (worldNormal.y > 0.55) {
      // Clicked top face -> stack vertically
      const colH = this.store.getColumnHeight(q, r);
      if (colH >= MAX_LEVELS) return null;
      return { mode: 'build', q, r, y: colH };
    }

    // Clicked side face -> extend into the adjacent hex cell facing that normal
    let bestDir = 0;
    let bestDot = -2;
    for (let i = 0; i < 6; i++) {
      const n = HEX_DIR_NORMALS[i];
      const dot = worldNormal.x * n.nx + worldNormal.z * n.nz;
      if (dot > bestDot) {
        bestDot = dot;
        bestDir = i;
      }
    }
    const nq = q + HEX_DIRS[bestDir].dq;
    const nr = r + HEX_DIRS[bestDir].dr;
    if (!isValidCell(nq, nr)) return null;
    const nColH = this.store.getColumnHeight(nq, nr);
    if (nColH >= MAX_LEVELS) return null;
    // Place grounded at min(clicked level, neighbor's current top)
    const targetY = Math.min(y, nColH);
    return { mode: 'build', q: nq, r: nr, y: targetY };
  }

  _refreshGhost() {
    if (!this.hoverTarget) {
      this.ghostGroup.visible = false;
      return;
    }

    const { mode, q, r, y } = this.hoverTarget;
    const { x, z } = axialToWorld(q, r);
    const isBase = y === 0;

    this.ghostBaseGroup.visible = isBase;
    this.ghostStoryGroup.visible = !isBase;
    this.ghostGroup.position.set(x, isBase ? 0.14 : levelCenterY(y), z);

    if (mode === 'erase') {
      this.ghostFillMat.color.setHex(0xff5a52);
      this.ghostFillMat.opacity = 0.36;
      this.ghostEdgeMat.color.setHex(0xffc9c6);
    } else if (mode === 'paint') {
      const pal = PALETTE_BY_ID[this.getState().color] || PALETTE_BY_ID.terracotta;
      this.ghostFillMat.color.set(pal.hex);
      this.ghostFillMat.opacity = 0.45;
      this.ghostEdgeMat.color.set(pal.roofHex);
    } else if (mode === 'garden') {
      const gStyle = GARDEN_STYLE_BY_ID[this.getState().gardenStyle] || GARDEN_STYLE_BY_ID.cypress;
      this.ghostFillMat.color.set(gStyle.hex);
      this.ghostFillMat.opacity = 0.48;
      this.ghostEdgeMat.color.set(gStyle.accentHex);
    } else {
      const pal = PALETTE_BY_ID[this.getState().color] || PALETTE_BY_ID.terracotta;
      this.ghostFillMat.color.set(isBase ? '#ece2cf' : pal.hex);
      this.ghostFillMat.opacity = 0.36;
      this.ghostEdgeMat.color.setHex(0xffffff);
    }
    this.ghostGroup.visible = true;
  }

  _executeClick(clientX, clientY, button) {
    this._updateNDC(clientX, clientY);
    const modeOverride = button === 2 ? 'erase' : null;
    const target = this._pick(modeOverride);
    if (!target) return;

    if (target.mode === 'erase') {
      const eraseTower = this.getState().eraseScope === 'tower' && button !== 2;
      if (eraseTower) {
        const removed = this.store.removeColumn(target.q, target.r);
        if (removed.length > 0) {
          for (const b of removed) {
            const pal = PALETTE_BY_ID[b.color] || PALETTE_BY_ID.terracotta;
            this.builder.spawnBurst(b.q, b.r, b.y, new THREE.Color(pal.hex).getHex(), b.y === 0);
          }
          this.audio.playRemove(0);
          if (this.onAction) this.onAction('remove', removed[0]);
        }
      } else {
        const removed = this.store.removeBlock(target.q, target.r, target.y);
        if (removed) {
          const pal = PALETTE_BY_ID[removed.color] || PALETTE_BY_ID.terracotta;
          this.builder.spawnBurst(removed.q, removed.r, removed.y, new THREE.Color(pal.hex).getHex(), removed.y === 0);
          this.audio.playRemove(removed.y);
          if (this.onAction) this.onAction('remove', removed);
        }
      }
    } else if (target.mode === 'paint_empty') {
      if (this.onAction) this.onAction('paint_empty', target);
    } else if (target.mode === 'paint') {
      const colorId = this.getState().color;
      // If user taps a stone foundation (y=0) under a cottage, repaint story y=1 so it still feels responsive
      const paintY = target.y === 0 && this.store.hasBlock(target.q, target.r, 1) ? 1 : target.y;
      if (paintY === 0) {
        if (this.onAction) this.onAction('paint_foundation', target);
      } else {
        const painted = this.store.paintBlock(target.q, target.r, paintY, colorId);
        if (painted) {
          this.builder.triggerSpring(painted.q, painted.r, painted.y);
          const pal = PALETTE_BY_ID[painted.color] || PALETTE_BY_ID.terracotta;
          this.builder.spawnBurst(painted.q, painted.r, painted.y, new THREE.Color(pal.hex).getHex(), false);
          this.audio.playPlace(painted.y, false);
          if (this.onAction) this.onAction('paint', painted);
        }
      }
    } else if (target.mode === 'garden') {
      const gStyleId = this.getState().gardenStyle || 'cypress';
      const gStyle = GARDEN_STYLE_BY_ID[gStyleId] || GARDEN_STYLE_BY_ID.cypress;
      const res = this.store.toggleGarden(target.q, target.r, gStyleId, this.getState().color);
      if (res.status === 'blocked') {
        if (this.onAction) this.onAction('garden_blocked', target);
      } else if (res.block) {
        this.builder.triggerSpring(res.block.q, res.block.r, 0);
        this.builder.spawnBurst(res.block.q, res.block.r, 0, res.status === 'planted' ? new THREE.Color(gStyle.hex).getHex() : 0xe8dfd0, res.block.y === 0);
        if (res.status === 'planted') {
          this.audio.playPlace(1, false);
        } else {
          this.audio.playRemove(0);
        }
        if (this.onAction) this.onAction('garden', res);
      }
    } else {
      const colorId = this.getState().color;
      const added = this.store.addBlock(target.q, target.r, target.y, colorId);
      if (added) {
        const isLH = this.store.isLighthouseColumn(added.q, added.r);
        this.builder.triggerSpring(added.q, added.r, added.y);
        const pal = PALETTE_BY_ID[added.color] || PALETTE_BY_ID.terracotta;
        this.builder.spawnBurst(added.q, added.r, added.y, new THREE.Color(pal.hex).getHex(), added.y === 0);
        this.audio.playPlace(added.y, isLH);
        if (this.onAction) this.onAction('add', added);
      }
    }

    // Refresh hover cursor immediately for snappy rapid stacking!
    this.hoverTarget = this._pick();
    this._refreshGhost();
  }

  _bindEvents() {
    const el = this.domElement;

    el.addEventListener('contextmenu', (e) => e.preventDefault());

    el.addEventListener('pointerdown', (e) => {
      this.activePointers.add(e.pointerId);
      if (this.activePointers.size > 1) {
        this.pointerDownPos = null; // pinch zoom -> cancel tap
        return;
      }
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.pointerDownButton = e.button;
    });

    el.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      this._updateNDC(e.clientX, e.clientY);
      if (this.pointerDownPos) {
        const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        if (moved > 6) {
          this.ghostGroup.visible = false;
          return;
        }
      }
      this.hoverTarget = this._pick();
      this._refreshGhost();
    });

    el.addEventListener('pointerup', (e) => {
      this.activePointers.delete(e.pointerId);
      if (!this.pointerDownPos) return;
      const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      const maxMove = e.pointerType === 'touch' ? 9 : 6;
      const btn = this.pointerDownButton;
      this.pointerDownPos = null;
      this.pointerDownButton = -1;

      if (moved <= maxMove && (btn === 0 || btn === 2)) {
        this._executeClick(e.clientX, e.clientY, btn);
      }
    });

    el.addEventListener('pointerleave', () => {
      this.hoverTarget = null;
      this.ghostGroup.visible = false;
    });
  }

  update(elapsed) {
    if (this.ghostGroup.visible) {
      const pulse = 1 + Math.sin(elapsed * 5.0) * 0.022;
      this.ghostGroup.scale.set(pulse, 1, pulse);
    }
  }
}
