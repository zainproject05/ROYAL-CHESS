import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { BoardSpec, TableSpec } from '../shared/catalog';
import { coordsToSquare } from '../shared/chessRules';
import { TIER_CONFIGS, type AdaptiveTierConfig } from '../lib/perfMonitor';
import {
  getBrushedMetalBumpMap,
  getCoordinateAtlasTexture,
  getMarbleTexture,
  getRadialShadowTexture,
  getWoodTexture,
} from './textures';

export const SQUARE_SIZE = 0.92;
export const BOARD_TOP_Y = 0.82;
export const TRAY_FLOOR_Y = BOARD_TOP_Y - 0.175;

export interface BuiltBoardResult {
  group: THREE.Group;
  coordinateGroup: THREE.Group;
  setOrientation: (orient: 'w' | 'b') => void;
  dispose: () => void;
}

export interface BuiltTableResult {
  group: THREE.Group;
  dispose: () => void;
}

export function squareToWorldPos(file: number, rank: number): THREE.Vector3 {
  const x = (file - 3.5) * SQUARE_SIZE;
  const z = (3.5 - rank) * SQUARE_SIZE;
  return new THREE.Vector3(x, BOARD_TOP_Y, z);
}

/**
 * O(1) mathematical board picking matching squareToWorldPos(file, rank).
 */
export function getSquareFromWorldPoint(worldX: number, worldZ: number): string | null {
  const file = Math.floor(worldX / SQUARE_SIZE + 4);
  const rank = Math.floor(4 - worldZ / SQUARE_SIZE);
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return coordsToSquare(file, rank);
}

/**
 * Returns deterministic 3D world position inside the left or right captured-piece tray.
 * Each tray arranges up to 16 captured pieces cleanly in a 2-column × 8-row formation.
 */
export function getTraySlotWorldPos(
  side: 'left' | 'right',
  index: number,
  playerOrientation: 'w' | 'b'
): THREE.Vector3 {
  const safeIdx = Math.max(0, Math.min(15, index));
  const col = safeIdx % 2;
  const row = Math.floor(safeIdx / 2);

  const orientSign = playerOrientation === 'w' ? 1 : -1;
  const trayCenterX = (side === 'left' ? -5.36 : 5.36) * orientSign;
  const colOffset = (col === 0 ? -0.44 : 0.44) * orientSign;
  const rowZ = (-2.62 + row * 0.74) * orientSign;

  return new THREE.Vector3(trayCenterX + colOffset, TRAY_FLOOR_Y, rowZ);
}

function mergeStaticGeometries(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = geos.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    raw.dispose();
    return g;
  });
  const merged = normalized.length === 1 ? normalized[0] : (mergeGeometries(normalized, false) ?? normalized[0]);
  if (normalized.length > 1) {
    for (const g of normalized) {
      if (g !== merged) g.dispose();
    }
  }
  return merged;
}

function createAtlasLabelQuad(atlasIdx: number, x: number, y: number, z: number, rotZ: number): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(0.24, 0.24);
  const col = atlasIdx % 4;
  const row = Math.floor(atlasIdx / 4);
  // Canvas row 0 is at top -> UV v starts at 1 - (row + 1) * 0.25
  const u0 = col * 0.25;
  const u1 = u0 + 0.25;
  const v1 = 1 - row * 0.25;
  const v0 = v1 - 0.25;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  // PlaneGeometry default UVs: (0,1), (1,1), (0,0), (1,0)
  uv.setXY(0, u0, v1);
  uv.setXY(1, u1, v1);
  uv.setXY(2, u0, v0);
  uv.setXY(3, u1, v0);
  uv.needsUpdate = true;

  geo.rotateX(-Math.PI / 2);
  if (rotZ !== 0) {
    geo.rotateY(rotZ);
  }
  geo.translate(x, y, z);
  return geo;
}

export function buildChessBoard(
  spec: BoardSpec,
  highContrast: boolean,
  maxAnisotropy: number,
  castShadow: boolean,
  tierConfig: AdaptiveTierConfig = TIER_CONFIGS.high
): BuiltBoardResult {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const lightHex = highContrast ? '#F8FAFC' : spec.lightHex;
  const darkHex = highContrast ? '#111827' : spec.darkHex;

  let lightMap: THREE.Texture | null = null;
  let darkMap: THREE.Texture | null = null;
  let bumpMap: THREE.Texture | null = null;

  if (spec.finish === 'marble' || spec.finish === 'stone') {
    lightMap = getMarbleTexture(lightHex, spec.veinLightHex, maxAnisotropy, tierConfig.textureSize);
    darkMap = getMarbleTexture(darkHex, spec.veinDarkHex, maxAnisotropy, tierConfig.textureSize);
  } else if (spec.finish === 'wood') {
    lightMap = getWoodTexture(lightHex, spec.veinLightHex, maxAnisotropy, tierConfig.textureSize);
    darkMap = getWoodTexture(darkHex, spec.veinDarkHex, maxAnisotropy, tierConfig.textureSize);
  } else if (spec.finish === 'metal') {
    bumpMap = getBrushedMetalBumpMap(maxAnisotropy, tierConfig.textureSize);
  }

  const usePhysical = tierConfig.enableClearcoat;

  const lightMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: lightMap ? new THREE.Color('#ffffff') : new THREE.Color(lightHex),
        map: lightMap,
        bumpMap,
        bumpScale: bumpMap ? 0.004 : 0,
        roughness: spec.roughness,
        metalness: spec.metalness,
        clearcoat: spec.clearcoat,
        clearcoatRoughness: 0.14,
      })
    : new THREE.MeshStandardMaterial({
        color: lightMap ? new THREE.Color('#ffffff') : new THREE.Color(lightHex),
        map: lightMap,
        bumpMap,
        bumpScale: bumpMap ? 0.004 : 0,
        roughness: spec.roughness,
        metalness: spec.metalness,
      });

  const darkMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: darkMap ? new THREE.Color('#ffffff') : new THREE.Color(darkHex),
        map: darkMap,
        bumpMap,
        bumpScale: bumpMap ? 0.005 : 0,
        roughness: spec.roughness,
        metalness: spec.finish === 'metal' ? Math.min(0.88, spec.metalness + 0.08) : spec.metalness,
        clearcoat: spec.clearcoat,
        clearcoatRoughness: 0.14,
      })
    : new THREE.MeshStandardMaterial({
        color: darkMap ? new THREE.Color('#ffffff') : new THREE.Color(darkHex),
        map: darkMap,
        bumpMap,
        bumpScale: bumpMap ? 0.005 : 0,
        roughness: spec.roughness,
        metalness: spec.finish === 'metal' ? Math.min(0.88, spec.metalness + 0.08) : spec.metalness,
      });

  const borderTex =
    spec.finish === 'wood'
      ? getWoodTexture(spec.borderHex, spec.veinDarkHex, maxAnisotropy, tierConfig.textureSize)
      : spec.finish === 'marble' || spec.finish === 'stone'
        ? getMarbleTexture(spec.borderHex, spec.veinDarkHex, maxAnisotropy, tierConfig.textureSize)
        : null;

  const borderMat = new THREE.MeshStandardMaterial({
    color: borderTex ? new THREE.Color('#ffffff') : new THREE.Color(spec.borderHex),
    map: borderTex,
    roughness: Math.min(0.55, spec.roughness + 0.08),
    metalness: spec.finish === 'metal' ? 0.72 : 0.12,
  });

  const inlayMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.inlayHex),
    metalness: 0.88,
    roughness: 0.22,
  });

  disposables.push(lightMat, darkMat, borderMat, inlayMat);

  // 1. 64 Luxury Board Squares rendered via 2 InstancedMeshes (2 draw calls total instead of 64!)
  const sqGeo = new THREE.BoxGeometry(SQUARE_SIZE * 0.996, 0.06, SQUARE_SIZE * 0.996);
  const lightInst = new THREE.InstancedMesh(sqGeo, lightMat, 32);
  const darkInst = new THREE.InstancedMesh(sqGeo, darkMat, 32);
  lightInst.receiveShadow = tierConfig.shadowsEnabled;
  darkInst.receiveShadow = tierConfig.shadowsEnabled;
  disposables.push(sqGeo);

  const dummy = new THREE.Object3D();
  let lIdx = 0;
  let dIdx = 0;
  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const isLight = (rank + file) % 2 === 1;
      const pos = squareToWorldPos(file, rank);
      dummy.position.set(pos.x, BOARD_TOP_Y - 0.03, pos.z);
      dummy.updateMatrix();
      if (isLight) {
        lightInst.setMatrixAt(lIdx++, dummy.matrix);
      } else {
        darkInst.setMatrixAt(dIdx++, dummy.matrix);
      }
    }
  }
  lightInst.instanceMatrix.needsUpdate = true;
  darkInst.instanceMatrix.needsUpdate = true;
  group.add(lightInst, darkInst);

  // 2. Luxury Outer Board Moulded Border & Merged Metallic Inlay Fillet (1 draw call)
  const boardSpan = SQUARE_SIZE * 8;
  const outerSpan = boardSpan + 0.76;

  const plinthGeo = new THREE.BoxGeometry(outerSpan, 0.14, outerSpan);
  const plinthMesh = new THREE.Mesh(plinthGeo, borderMat);
  plinthMesh.position.y = BOARD_TOP_Y - 0.085;
  plinthMesh.castShadow = castShadow && tierConfig.shadowsEnabled;
  plinthMesh.receiveShadow = tierConfig.shadowsEnabled;
  group.add(plinthMesh);
  disposables.push(plinthGeo);

  const trimSpan = boardSpan + 0.08;
  const trimW = 0.036;
  const inlayParts: THREE.BufferGeometry[] = [];
  const nTrim = new THREE.BoxGeometry(trimSpan + trimW, 0.025, trimW);
  nTrim.translate(0, BOARD_TOP_Y - 0.012, -boardSpan / 2 - trimW / 2);
  const sTrim = new THREE.BoxGeometry(trimSpan + trimW, 0.025, trimW);
  sTrim.translate(0, BOARD_TOP_Y - 0.012, boardSpan / 2 + trimW / 2);
  const wTrim = new THREE.BoxGeometry(trimW, 0.025, trimSpan);
  wTrim.translate(-boardSpan / 2 - trimW / 2, BOARD_TOP_Y - 0.012, 0);
  const eTrim = new THREE.BoxGeometry(trimW, 0.025, trimSpan);
  eTrim.translate(boardSpan / 2 + trimW / 2, BOARD_TOP_Y - 0.012, 0);
  inlayParts.push(nTrim, sTrim, wTrim, eTrim);

  const cOff = outerSpan / 2 - 0.11;
  [
    [-cOff, -cOff],
    [cOff, -cOff],
    [-cOff, cOff],
    [cOff, cOff],
  ].forEach(([cx, cz]) => {
    const cg = new THREE.BoxGeometry(0.18, 0.035, 0.18);
    cg.translate(cx, BOARD_TOP_Y - 0.02, cz);
    inlayParts.push(cg);
  });

  const mergedInlayGeo = mergeStaticGeometries(inlayParts);
  const mergedInlayMesh = new THREE.Mesh(mergedInlayGeo, inlayMat);
  group.add(mergedInlayMesh);
  disposables.push(mergedInlayGeo);

  // 3. Algebraic Coordinates on All Four Sides via Single Atlas & 2 Merged Meshes (1 draw call!)
  const coordinateGroup = new THREE.Group();
  const atlasTex = getCoordinateAtlasTexture(spec.coordColor, maxAnisotropy);
  const coordMat = new THREE.MeshBasicMaterial({
    map: atlasTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });
  disposables.push(coordMat);

  const buildCoordMesh = (rotZ: number) => {
    const labelQuads: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 8; i++) {
      const fx = (i - 3.5) * SQUARE_SIZE;
      const rz = (3.5 - i) * SQUARE_SIZE;
      labelQuads.push(
        createAtlasLabelQuad(i, fx, BOARD_TOP_Y - 0.012, boardSpan / 2 + 0.2, rotZ),
        createAtlasLabelQuad(i, fx, BOARD_TOP_Y - 0.012, -boardSpan / 2 - 0.2, rotZ),
        createAtlasLabelQuad(8 + i, -boardSpan / 2 - 0.2, BOARD_TOP_Y - 0.012, rz, rotZ),
        createAtlasLabelQuad(8 + i, boardSpan / 2 + 0.2, BOARD_TOP_Y - 0.012, rz, rotZ)
      );
    }
    const mergedLabels = mergeStaticGeometries(labelQuads);
    disposables.push(mergedLabels);
    return new THREE.Mesh(mergedLabels, coordMat);
  };

  const coordMeshW = buildCoordMesh(0);
  const coordMeshB = buildCoordMesh(Math.PI);
  coordMeshB.visible = false;
  coordinateGroup.add(coordMeshW, coordMeshB);
  group.add(coordinateGroup);

  return {
    group,
    coordinateGroup,
    setOrientation: (orient) => {
      coordMeshW.visible = orient === 'w';
      coordMeshB.visible = orient === 'b';
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function buildChessTable(
  spec: TableSpec,
  maxAnisotropy: number,
  castShadow: boolean,
  tierConfig: AdaptiveTierConfig = TIER_CONFIGS.high
): BuiltTableResult {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const surfaceTex =
    spec.finish === 'wood'
      ? getWoodTexture(spec.surfaceHex, spec.surfaceGrainHex, maxAnisotropy, tierConfig.textureSize)
      : spec.finish === 'marble' || spec.finish === 'stone'
        ? getMarbleTexture(spec.surfaceHex, spec.surfaceGrainHex, maxAnisotropy, tierConfig.textureSize)
        : null;

  const surfaceMat = new THREE.MeshStandardMaterial({
    color: surfaceTex ? new THREE.Color('#ffffff') : new THREE.Color(spec.surfaceHex),
    map: surfaceTex,
    bumpMap: spec.finish === 'metal' ? getBrushedMetalBumpMap(maxAnisotropy, tierConfig.textureSize) : null,
    bumpScale: 0.004,
    roughness: spec.roughness,
    metalness: spec.metalness,
  });

  const frameTex =
    spec.finish === 'wood'
      ? getWoodTexture(spec.frameHex, spec.surfaceGrainHex, maxAnisotropy, tierConfig.textureSize)
      : null;

  const frameMat = new THREE.MeshStandardMaterial({
    color: frameTex ? new THREE.Color('#ffffff') : new THREE.Color(spec.frameHex),
    map: frameTex,
    roughness: Math.min(0.6, spec.roughness + 0.05),
    metalness: spec.finish === 'metal' ? 0.78 : 0.16,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.trimHex),
    metalness: 0.88,
    roughness: 0.22,
  });

  const trayFloorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.traySurfaceHex),
    roughness: 0.86,
    metalness: 0.04,
  });

  const trayRimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.trayRimHex),
    roughness: 0.36,
    metalness: spec.finish === 'metal' ? 0.7 : 0.18,
  });

  disposables.push(surfaceMat, frameMat, trimMat, trayFloorMat, trayRimMat);

  const deckW = 13.6;
  const deckD = 8.7;
  const deckY = BOARD_TOP_Y - 0.24;

  const mainDeckGeo = new THREE.BoxGeometry(deckW, 0.2, deckD);
  const mainDeck = new THREE.Mesh(mainDeckGeo, surfaceMat);
  mainDeck.position.y = deckY;
  mainDeck.castShadow = castShadow && tierConfig.shadowsEnabled;
  mainDeck.receiveShadow = tierConfig.shadowsEnabled;
  group.add(mainDeck);
  disposables.push(mainDeckGeo);

  // Batch frame parts (apron + legs) into 1 draw call
  const frameParts: THREE.BufferGeometry[] = [];
  const trimParts: THREE.BufferGeometry[] = [];

  const apronGeo = new THREE.BoxGeometry(deckW - 0.4, 0.22, deckD - 0.4);
  apronGeo.translate(0, deckY - 0.18, 0);
  frameParts.push(apronGeo);

  const edgeFilletGeo = new THREE.BoxGeometry(deckW + 0.04, 0.04, deckD + 0.04);
  edgeFilletGeo.translate(0, deckY - 0.09, 0);
  trimParts.push(edgeFilletGeo);

  // Symmetrical Left & Right 3D Captured-Piece Trays merged by material
  const trayW = 2.15;
  const trayD = 6.9;
  const rimThickness = 0.11;
  const rimH = 0.13;

  const trayBedParts: THREE.BufferGeometry[] = [];
  const trayWallParts: THREE.BufferGeometry[] = [];

  [-5.36, 5.36].forEach((tx) => {
    const bedGeo = new THREE.BoxGeometry(trayW, 0.03, trayD);
    bedGeo.translate(tx, TRAY_FLOOR_Y - 0.015, 0);
    trayBedParts.push(bedGeo);

    const outerGeo = new THREE.BoxGeometry(rimThickness, rimH, trayD + rimThickness * 2);
    outerGeo.translate(
      tx + (tx < 0 ? -trayW / 2 - rimThickness / 2 : trayW / 2 + rimThickness / 2),
      TRAY_FLOOR_Y + rimH / 2 - 0.02,
      0
    );
    const innerGeo = new THREE.BoxGeometry(rimThickness, rimH, trayD + rimThickness * 2);
    innerGeo.translate(
      tx + (tx < 0 ? trayW / 2 + rimThickness / 2 : -trayW / 2 - rimThickness / 2),
      TRAY_FLOOR_Y + rimH / 2 - 0.02,
      0
    );
    const northGeo = new THREE.BoxGeometry(trayW, rimH, rimThickness);
    northGeo.translate(tx, TRAY_FLOOR_Y + rimH / 2 - 0.02, -trayD / 2 - rimThickness / 2);
    const southGeo = new THREE.BoxGeometry(trayW, rimH, rimThickness);
    southGeo.translate(tx, TRAY_FLOOR_Y + rimH / 2 - 0.02, trayD / 2 + rimThickness / 2);

    trayWallParts.push(outerGeo, innerGeo, northGeo, southGeo);
  });

  const mergedTrayBedsGeo = mergeStaticGeometries(trayBedParts);
  const mergedTrayBeds = new THREE.Mesh(mergedTrayBedsGeo, trayFloorMat);
  mergedTrayBeds.receiveShadow = tierConfig.shadowsEnabled;
  group.add(mergedTrayBeds);
  disposables.push(mergedTrayBedsGeo);

  const mergedTrayWallsGeo = mergeStaticGeometries(trayWallParts);
  const mergedTrayWalls = new THREE.Mesh(mergedTrayWallsGeo, trayRimMat);
  mergedTrayWalls.castShadow = castShadow && tierConfig.shadowsEnabled;
  group.add(mergedTrayWalls);
  disposables.push(mergedTrayWallsGeo);

  // Table Legs / Pedestal merged into frameParts / trimParts
  const legHeight = deckY - 0.18;
  if (spec.legStyle === 'pedestal' || spec.legStyle === 'turret') {
    const colGeo = new THREE.CylinderGeometry(1.15, 1.6, legHeight, spec.legStyle === 'turret' ? 8 : 16);
    colGeo.translate(0, legHeight / 2, 0);
    frameParts.push(colGeo);

    const baseGeo = new THREE.CylinderGeometry(2.6, 2.85, 0.12, 20);
    baseGeo.translate(0, 0.06, 0);
    trimParts.push(baseGeo);
  } else if (spec.legStyle === 'column_carved') {
    [-3.4, 3.4].forEach((lx) => {
      const colGeo = new THREE.CylinderGeometry(0.45, 0.56, legHeight, 14);
      colGeo.translate(lx, legHeight / 2, 0);
      frameParts.push(colGeo);
      const footGeo = new THREE.BoxGeometry(1.3, 0.14, 1.3);
      footGeo.translate(lx, 0.07, 0);
      trimParts.push(footGeo);
    });
  } else if (spec.legStyle === 'cantilever') {
    [-4.6, 4.6].forEach((lx) => {
      const beamGeo = new THREE.BoxGeometry(0.32, legHeight, deckD - 1.2);
      beamGeo.translate(lx, legHeight / 2, 0);
      frameParts.push(beamGeo);
      const footGeo = new THREE.BoxGeometry(1.4, 0.08, deckD - 0.8);
      footGeo.translate(lx, 0.04, 0);
      trimParts.push(footGeo);
    });
  } else {
    [
      [-5.6, -3.5],
      [5.6, -3.5],
      [-5.6, 3.5],
      [5.6, 3.5],
    ].forEach(([lx, lz]) => {
      const legGeo =
        spec.legStyle === 'sabre'
          ? new THREE.CylinderGeometry(0.22, 0.1, legHeight, 10)
          : new THREE.BoxGeometry(0.3, legHeight, 0.3);
      legGeo.translate(lx, legHeight / 2, lz);
      frameParts.push(legGeo);
    });
  }

  const mergedFrameGeo = mergeStaticGeometries(frameParts);
  const mergedFrameMesh = new THREE.Mesh(mergedFrameGeo, frameMat);
  mergedFrameMesh.castShadow = castShadow && tierConfig.shadowsEnabled;
  group.add(mergedFrameMesh);
  disposables.push(mergedFrameGeo);

  const mergedTrimGeo = mergeStaticGeometries(trimParts);
  const mergedTrimMesh = new THREE.Mesh(mergedTrimGeo, trimMat);
  mergedTrimMesh.receiveShadow = tierConfig.shadowsEnabled;
  group.add(mergedTrimMesh);
  disposables.push(mergedTrimGeo);

  // Contact shadow disc beneath table
  const shadowGeo = new THREE.PlaneGeometry(deckW * 1.22, deckD * 1.45);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: getRadialShadowTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.015;
  group.add(shadowMesh);
  disposables.push(shadowGeo, shadowMat);

  return {
    group,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
