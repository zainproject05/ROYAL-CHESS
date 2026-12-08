import * as THREE from 'three';
import type { BoardSpec, TableSpec } from '../shared/catalog';
import { coordsToSquare } from '../shared/chessRules';
import {
  getBrushedMetalBumpMap,
  getCoordinateLabelTexture,
  getMarbleTexture,
  getRadialShadowTexture,
  getWoodTexture,
} from './textures';

export const SQUARE_SIZE = 0.92;
export const BOARD_TOP_Y = 0.82;
export const TRAY_FLOOR_Y = BOARD_TOP_Y - 0.175;

export interface BuiltBoardResult {
  group: THREE.Group;
  squareMeshes: THREE.Mesh[];
  squareMap: Map<string, THREE.Mesh>;
  coordinateGroup: THREE.Group;
  coordinateLabels: THREE.Mesh[];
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

  // Flip X/Z mapping when camera looks from Black's side so "left" always matches screen-left!
  const orientSign = playerOrientation === 'w' ? 1 : -1;
  const trayCenterX = (side === 'left' ? -5.36 : 5.36) * orientSign;
  const colOffset = (col === 0 ? -0.44 : 0.44) * orientSign;
  const rowZ = (-2.62 + row * 0.74) * orientSign;

  return new THREE.Vector3(trayCenterX + colOffset, TRAY_FLOOR_Y, rowZ);
}

export function buildChessBoard(
  spec: BoardSpec,
  highContrast: boolean,
  maxAnisotropy: number,
  castShadow: boolean
): BuiltBoardResult {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const lightHex = highContrast ? '#F8FAFC' : spec.lightHex;
  const darkHex = highContrast ? '#111827' : spec.darkHex;

  let lightMap: THREE.Texture | null = null;
  let darkMap: THREE.Texture | null = null;
  let bumpMap: THREE.Texture | null = null;

  if (spec.finish === 'marble' || spec.finish === 'stone') {
    lightMap = getMarbleTexture(lightHex, spec.veinLightHex, maxAnisotropy);
    darkMap = getMarbleTexture(darkHex, spec.veinDarkHex, maxAnisotropy);
  } else if (spec.finish === 'wood') {
    lightMap = getWoodTexture(lightHex, spec.veinLightHex, maxAnisotropy);
    darkMap = getWoodTexture(darkHex, spec.veinDarkHex, maxAnisotropy);
  } else if (spec.finish === 'metal') {
    bumpMap = getBrushedMetalBumpMap(maxAnisotropy);
  }

  const lightMat = new THREE.MeshPhysicalMaterial({
    color: lightMap ? new THREE.Color('#ffffff') : new THREE.Color(lightHex),
    map: lightMap,
    bumpMap,
    bumpScale: bumpMap ? 0.004 : 0,
    roughness: spec.roughness,
    metalness: spec.metalness,
    clearcoat: spec.clearcoat,
    clearcoatRoughness: 0.14,
  });

  const darkMat = new THREE.MeshPhysicalMaterial({
    color: darkMap ? new THREE.Color('#ffffff') : new THREE.Color(darkHex),
    map: darkMap,
    bumpMap,
    bumpScale: bumpMap ? 0.005 : 0,
    roughness: spec.roughness,
    metalness: spec.finish === 'metal' ? Math.min(0.88, spec.metalness + 0.08) : spec.metalness,
    clearcoat: spec.clearcoat,
    clearcoatRoughness: 0.14,
  });

  const borderTex =
    spec.finish === 'wood'
      ? getWoodTexture(spec.borderHex, spec.veinDarkHex, maxAnisotropy)
      : spec.finish === 'marble' || spec.finish === 'stone'
        ? getMarbleTexture(spec.borderHex, spec.veinDarkHex, maxAnisotropy)
        : null;

  const borderMat = new THREE.MeshPhysicalMaterial({
    color: borderTex ? new THREE.Color('#ffffff') : new THREE.Color(spec.borderHex),
    map: borderTex,
    roughness: Math.min(0.55, spec.roughness + 0.08),
    metalness: spec.finish === 'metal' ? 0.72 : 0.12,
    clearcoat: 0.35,
  });

  const inlayMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.inlayHex),
    metalness: 0.88,
    roughness: 0.22,
  });

  disposables.push(lightMat, darkMat, borderMat, inlayMat);

  // 1. 64 Individual Playable Squares (micro-chamfered luxury tiles)
  const sqGeo = new THREE.BoxGeometry(SQUARE_SIZE * 0.996, 0.06, SQUARE_SIZE * 0.996);
  disposables.push(sqGeo);
  const squareMeshes: THREE.Mesh[] = [];
  const squareMap = new Map<string, THREE.Mesh>();

  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const isLight = (rank + file) % 2 === 1;
      const sqName = coordsToSquare(file, rank);
      const mesh = new THREE.Mesh(sqGeo, isLight ? lightMat : darkMat);
      const pos = squareToWorldPos(file, rank);
      mesh.position.set(pos.x, BOARD_TOP_Y - 0.03, pos.z);
      mesh.receiveShadow = true;
      mesh.userData = { square: sqName, isSquare: true };
      mesh.layers.enable(1);
      group.add(mesh);
      squareMeshes.push(mesh);
      squareMap.set(sqName, mesh);
    }
  }

  // 2. Luxury Outer Board Moulded Border & Metallic Inlay Fillet
  const boardSpan = SQUARE_SIZE * 8; // 7.36
  const outerSpan = boardSpan + 0.76; // 8.12

  const plinthGeo = new THREE.BoxGeometry(outerSpan, 0.14, outerSpan);
  const plinthMesh = new THREE.Mesh(plinthGeo, borderMat);
  plinthMesh.position.y = BOARD_TOP_Y - 0.085;
  plinthMesh.castShadow = castShadow;
  plinthMesh.receiveShadow = true;
  group.add(plinthMesh);
  disposables.push(plinthGeo);

  // Hairline metallic gold/platinum inlay rim around playing field
  const trimSpan = boardSpan + 0.08;
  const trimW = 0.036;
  const trimHGeo = new THREE.BoxGeometry(trimSpan + trimW, 0.025, trimW);
  const trimVGeo = new THREE.BoxGeometry(trimW, 0.025, trimSpan);
  disposables.push(trimHGeo, trimVGeo);

  const nTrim = new THREE.Mesh(trimHGeo, inlayMat);
  nTrim.position.set(0, BOARD_TOP_Y - 0.012, -boardSpan / 2 - trimW / 2);
  const sTrim = new THREE.Mesh(trimHGeo, inlayMat);
  sTrim.position.set(0, BOARD_TOP_Y - 0.012, boardSpan / 2 + trimW / 2);
  const wTrim = new THREE.Mesh(trimVGeo, inlayMat);
  wTrim.position.set(-boardSpan / 2 - trimW / 2, BOARD_TOP_Y - 0.012, 0);
  const eTrim = new THREE.Mesh(trimVGeo, inlayMat);
  eTrim.position.set(boardSpan / 2 + trimW / 2, BOARD_TOP_Y - 0.012, 0);
  group.add(nTrim, sTrim, wTrim, eTrim);

  // Subtle brass corner brackets on the outer rim
  const cornerGeo = new THREE.BoxGeometry(0.18, 0.035, 0.18);
  disposables.push(cornerGeo);
  const cOff = outerSpan / 2 - 0.11;
  [
    [-cOff, -cOff],
    [cOff, -cOff],
    [-cOff, cOff],
    [cOff, cOff],
  ].forEach(([cx, cz]) => {
    const c = new THREE.Mesh(cornerGeo, inlayMat);
    c.position.set(cx, BOARD_TOP_Y - 0.02, cz);
    group.add(c);
  });

  // 3. Algebraic Coordinates on All Four Sides (A-H, 1-8) matching Reference Images
  const coordinateGroup = new THREE.Group();
  const coordinateLabels: THREE.Mesh[] = [];
  const labelGeo = new THREE.PlaneGeometry(0.24, 0.24);
  disposables.push(labelGeo);

  for (let i = 0; i < 8; i++) {
    const fileChar = String.fromCharCode(65 + i);
    const rankChar = String(i + 1);
    const fTex = getCoordinateLabelTexture(fileChar, spec.coordColor, maxAnisotropy);
    const rTex = getCoordinateLabelTexture(rankChar, spec.coordColor, maxAnisotropy);

    const fMat = new THREE.MeshBasicMaterial({ map: fTex, transparent: true, depthWrite: false, opacity: 0.9 });
    const rMat = new THREE.MeshBasicMaterial({ map: rTex, transparent: true, depthWrite: false, opacity: 0.9 });
    disposables.push(fMat, rMat);

    // Bottom (White side) + Top (Black side) files
    const fBottom = new THREE.Mesh(labelGeo, fMat);
    fBottom.rotation.x = -Math.PI / 2;
    fBottom.position.set((i - 3.5) * SQUARE_SIZE, BOARD_TOP_Y - 0.012, boardSpan / 2 + 0.2);
    coordinateGroup.add(fBottom);
    coordinateLabels.push(fBottom);

    const fTop = new THREE.Mesh(labelGeo, fMat);
    fTop.rotation.x = -Math.PI / 2;
    fTop.position.set((i - 3.5) * SQUARE_SIZE, BOARD_TOP_Y - 0.012, -boardSpan / 2 - 0.2);
    coordinateGroup.add(fTop);
    coordinateLabels.push(fTop);

    // Left & Right ranks
    const rLeft = new THREE.Mesh(labelGeo, rMat);
    rLeft.rotation.x = -Math.PI / 2;
    rLeft.position.set(-boardSpan / 2 - 0.2, BOARD_TOP_Y - 0.012, (3.5 - i) * SQUARE_SIZE);
    coordinateGroup.add(rLeft);
    coordinateLabels.push(rLeft);

    const rRight = new THREE.Mesh(labelGeo, rMat);
    rRight.rotation.x = -Math.PI / 2;
    rRight.position.set(boardSpan / 2 + 0.2, BOARD_TOP_Y - 0.012, (3.5 - i) * SQUARE_SIZE);
    coordinateGroup.add(rRight);
    coordinateLabels.push(rRight);
  }
  group.add(coordinateGroup);

  return {
    group,
    squareMeshes,
    squareMap,
    coordinateGroup,
    coordinateLabels,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

export function buildChessTable(
  spec: TableSpec,
  maxAnisotropy: number,
  castShadow: boolean
): BuiltTableResult {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  const surfaceTex =
    spec.finish === 'wood'
      ? getWoodTexture(spec.surfaceHex, spec.surfaceGrainHex, maxAnisotropy)
      : spec.finish === 'marble' || spec.finish === 'stone'
        ? getMarbleTexture(spec.surfaceHex, spec.surfaceGrainHex, maxAnisotropy)
        : null;

  const surfaceMat = new THREE.MeshPhysicalMaterial({
    color: surfaceTex ? new THREE.Color('#ffffff') : new THREE.Color(spec.surfaceHex),
    map: surfaceTex,
    bumpMap: spec.finish === 'metal' ? getBrushedMetalBumpMap(maxAnisotropy) : null,
    bumpScale: 0.004,
    roughness: spec.roughness,
    metalness: spec.metalness,
    clearcoat: 0.28,
  });

  const frameTex =
    spec.finish === 'wood' ? getWoodTexture(spec.frameHex, spec.surfaceGrainHex, maxAnisotropy) : null;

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
    roughness: 0.86, // Matte felt / aniline leather tray interior
    metalness: 0.04,
  });

  const trayRimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.trayRimHex),
    roughness: 0.36,
    metalness: spec.finish === 'metal' ? 0.7 : 0.18,
  });

  disposables.push(surfaceMat, frameMat, trimMat, trayFloorMat, trayRimMat);

  // 1. Main Table Top Console Slab (supports board center + symmetrical tray wings)
  const deckW = 13.6;
  const deckD = 8.7;
  const deckY = BOARD_TOP_Y - 0.24; // 0.58 center

  const mainDeckGeo = new THREE.BoxGeometry(deckW, 0.2, deckD);
  const mainDeck = new THREE.Mesh(mainDeckGeo, surfaceMat);
  mainDeck.position.y = deckY;
  mainDeck.castShadow = castShadow;
  mainDeck.receiveShadow = true;
  group.add(mainDeck);
  disposables.push(mainDeckGeo);

  // Table Perimeter Apron & Trim Fillet
  const apronGeo = new THREE.BoxGeometry(deckW - 0.4, 0.22, deckD - 0.4);
  const apron = new THREE.Mesh(apronGeo, frameMat);
  apron.position.y = deckY - 0.18;
  apron.castShadow = castShadow;
  group.add(apron);

  const edgeFilletGeo = new THREE.BoxGeometry(deckW + 0.04, 0.04, deckD + 0.04);
  const edgeFillet = new THREE.Mesh(edgeFilletGeo, trimMat);
  edgeFillet.position.y = deckY - 0.09;
  group.add(edgeFillet);
  disposables.push(apronGeo, edgeFilletGeo);

  // 2. Symmetrical Left & Right 3D Captured-Piece Trays (matching reference screenshots!)
  const trayW = 2.15;
  const trayD = 6.9;
  const rimThickness = 0.11;
  const rimH = 0.13;

  const trayBedGeo = new THREE.BoxGeometry(trayW, 0.03, trayD);
  const trayWallLRGeo = new THREE.BoxGeometry(rimThickness, rimH, trayD + rimThickness * 2);
  const trayWallTBGeo = new THREE.BoxGeometry(trayW, rimH, rimThickness);
  disposables.push(trayBedGeo, trayWallLRGeo, trayWallTBGeo);

  [-5.36, 5.36].forEach((tx) => {
    const trayGroup = new THREE.Group();
    trayGroup.position.set(tx, TRAY_FLOOR_Y, 0);

    const bed = new THREE.Mesh(trayBedGeo, trayFloorMat);
    bed.position.y = -0.015;
    bed.receiveShadow = true;
    trayGroup.add(bed);

    const outerWall = new THREE.Mesh(trayWallLRGeo, trayRimMat);
    outerWall.position.set(tx < 0 ? -trayW / 2 - rimThickness / 2 : trayW / 2 + rimThickness / 2, rimH / 2 - 0.02, 0);
    outerWall.castShadow = castShadow;

    const innerWall = new THREE.Mesh(trayWallLRGeo, trayRimMat);
    innerWall.position.set(tx < 0 ? trayW / 2 + rimThickness / 2 : -trayW / 2 - rimThickness / 2, rimH / 2 - 0.02, 0);
    innerWall.castShadow = castShadow;

    const northWall = new THREE.Mesh(trayWallTBGeo, trayRimMat);
    northWall.position.set(0, rimH / 2 - 0.02, -trayD / 2 - rimThickness / 2);
    northWall.castShadow = castShadow;

    const southWall = new THREE.Mesh(trayWallTBGeo, trayRimMat);
    southWall.position.set(0, rimH / 2 - 0.02, trayD / 2 + rimThickness / 2);
    southWall.castShadow = castShadow;

    trayGroup.add(outerWall, innerWall, northWall, southWall);
    group.add(trayGroup);
  });

  // 3. Distinct Architectural Table Legs / Pedestal per TableSpec
  const legHeight = deckY - 0.18;
  if (spec.legStyle === 'pedestal' || spec.legStyle === 'turret') {
    const colGeo = new THREE.CylinderGeometry(1.15, 1.6, legHeight, spec.legStyle === 'turret' ? 8 : 20);
    const col = new THREE.Mesh(colGeo, frameMat);
    col.position.y = legHeight / 2;
    col.castShadow = castShadow;

    const baseGeo = new THREE.CylinderGeometry(2.6, 2.85, 0.12, 24);
    const base = new THREE.Mesh(baseGeo, trimMat);
    base.position.y = 0.06;
    base.receiveShadow = true;
    group.add(col, base);
    disposables.push(colGeo, baseGeo);
  } else if (spec.legStyle === 'column_carved') {
    const colGeo = new THREE.CylinderGeometry(0.45, 0.56, legHeight, 16);
    const footGeo = new THREE.BoxGeometry(1.3, 0.14, 1.3);
    disposables.push(colGeo, footGeo);
    [-3.4, 3.4].forEach((lx) => {
      const col = new THREE.Mesh(colGeo, frameMat);
      col.position.set(lx, legHeight / 2, 0);
      col.castShadow = castShadow;
      const foot = new THREE.Mesh(footGeo, trimMat);
      foot.position.set(lx, 0.07, 0);
      group.add(col, foot);
    });
  } else if (spec.legStyle === 'cantilever') {
    const beamGeo = new THREE.BoxGeometry(0.32, legHeight, deckD - 1.2);
    const footGeo = new THREE.BoxGeometry(1.4, 0.08, deckD - 0.8);
    disposables.push(beamGeo, footGeo);
    [-4.6, 4.6].forEach((lx) => {
      const beam = new THREE.Mesh(beamGeo, frameMat);
      beam.position.set(lx, legHeight / 2, 0);
      beam.castShadow = castShadow;
      const foot = new THREE.Mesh(footGeo, trimMat);
      foot.position.set(lx, 0.04, 0);
      group.add(beam, foot);
    });
  } else {
    // tapered_four or sabre
    const legGeo =
      spec.legStyle === 'sabre'
        ? new THREE.CylinderGeometry(0.22, 0.1, legHeight, 12)
        : new THREE.BoxGeometry(0.3, legHeight, 0.3);
    disposables.push(legGeo);
    [
      [-5.6, -3.5],
      [5.6, -3.5],
      [-5.6, 3.5],
      [5.6, 3.5],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, frameMat);
      leg.position.set(lx, legHeight / 2, lz);
      leg.castShadow = castShadow;
      group.add(leg);
    });
  }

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
