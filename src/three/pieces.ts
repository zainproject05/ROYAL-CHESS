import * as THREE from 'three';
import type { PieceSetSpec } from '../shared/catalog';
import { getMarbleTexture, getWoodTexture } from './textures';

export type PieceTypeChar = 'p' | 'r' | 'n' | 'b' | 'q' | 'k';

const geometryCache = new Map<string, { geo: THREE.BufferGeometry; role: 'body' | 'accent' }[]>();

function makeLathe(points: Array<[number, number]>, segments = 28): THREE.LatheGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically sculpted multi-part Knight head:
 * - Curved horse neck & chest muscle contour
 * - Sculpted muzzle, nostrils flare, lower jaw & brow ridge
 * - Sculpted twin pointed ears
 * - Separate raised arched mane crest ridge (rendered with gold/accent material when appropriate)
 */
function createSculptedKnightParts(
  style: PieceSetSpec['styleVariant']
): { geo: THREE.BufferGeometry; role: 'body' | 'accent' }[] {
  const isFaceted = style === 'obsidian' || style === 'diamond' || style === 'executive';
  const bevelSegs = isFaceted ? 1 : 4;

  // Main head & arched neck silhouette (profile in X-Y plane extruded symmetrically on Z)
  const headShape = new THREE.Shape();
  headShape.moveTo(-0.15, 0.0);
  headShape.lineTo(0.14, 0.0);
  headShape.quadraticCurveTo(0.18, 0.11, 0.13, 0.22); // Muscular chest curve
  headShape.quadraticCurveTo(0.11, 0.27, 0.17, 0.31); // Throat hollow into jaw
  headShape.lineTo(0.24, 0.34); // Lower jaw & chin
  headShape.quadraticCurveTo(0.29, 0.38, 0.27, 0.44); // Broad muzzle flare
  headShape.lineTo(0.21, 0.51); // Nostril & upper bridge
  headShape.quadraticCurveTo(0.12, 0.57, 0.05, 0.62); // Forehead crest
  headShape.lineTo(0.06, 0.72); // Crown peak
  headShape.quadraticCurveTo(-0.04, 0.68, -0.1, 0.6); // Occiput
  headShape.quadraticCurveTo(-0.22, 0.47, -0.23, 0.24); // Swooping arched neck
  headShape.quadraticCurveTo(-0.21, 0.08, -0.15, 0.0);

  const bodyHead = new THREE.ExtrudeGeometry(headShape, {
    depth: 0.145,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.026,
    bevelSegments: bevelSegs,
  });
  bodyHead.translate(0, 0.19, -0.0725);
  bodyHead.rotateY(Math.PI / 2);
  bodyHead.computeVertexNormals();

  // Snout / Cheek fullness cushion for anatomical 3D relief (avoid flat plank appearance)
  const cheekGeo = new THREE.SphereGeometry(0.115, isFaceted ? 8 : 16, 12);
  cheekGeo.scale(0.86, 1.02, 1.25);
  cheekGeo.translate(0, 0.48, 0.06);

  const muzzleTip = new THREE.SphereGeometry(0.075, isFaceted ? 8 : 14, 12);
  muzzleTip.scale(0.88, 0.82, 1.18);
  muzzleTip.translate(0, 0.62, 0.2);

  // Twin pointed horse ears
  const earGeoL = new THREE.ConeGeometry(0.034, 0.115, isFaceted ? 4 : 8);
  earGeoL.rotateX(-0.24);
  earGeoL.rotateZ(0.18);
  earGeoL.translate(-0.052, 0.89, -0.01);

  const earGeoR = new THREE.ConeGeometry(0.034, 0.115, isFaceted ? 4 : 8);
  earGeoR.rotateX(-0.24);
  earGeoR.rotateZ(-0.18);
  earGeoR.translate(0.052, 0.89, -0.01);

  // Arched sculpted mane crest running along the back of neck up to forelock (accent!)
  const maneShape = new THREE.Shape();
  maneShape.moveTo(-0.19, 0.04);
  maneShape.quadraticCurveTo(-0.25, 0.28, -0.14, 0.56);
  maneShape.quadraticCurveTo(-0.04, 0.67, 0.04, 0.69);
  maneShape.lineTo(0.01, 0.63);
  maneShape.quadraticCurveTo(-0.08, 0.56, -0.16, 0.28);
  maneShape.quadraticCurveTo(-0.19, 0.12, -0.14, 0.04);
  maneShape.closePath();

  const maneCrest = new THREE.ExtrudeGeometry(maneShape, {
    depth: 0.062,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  maneCrest.translate(0, 0.19, -0.031);
  maneCrest.rotateY(Math.PI / 2);
  maneCrest.computeVertexNormals();

  return [
    { geo: bodyHead, role: 'body' },
    { geo: cheekGeo, role: 'body' },
    { geo: muzzleTip, role: 'body' },
    { geo: earGeoL, role: 'body' },
    { geo: earGeoR, role: 'body' },
    { geo: maneCrest, role: 'accent' },
  ];
}

function getPieceParts(
  type: PieceTypeChar,
  style: PieceSetSpec['styleVariant']
): { geo: THREE.BufferGeometry; role: 'body' | 'accent' }[] {
  const key = `${type}_${style}`;
  const existing = geometryCache.get(key);
  if (existing) return existing;

  const isFaceted = style === 'obsidian' || style === 'diamond';
  const segs = isFaceted ? 10 : 28;
  const slim = style === 'aristocrat' || style === 'executive' ? 0.92 : style === 'roman' ? 1.05 : 1;
  const heightBoost = style === 'aristocrat' ? 1.08 : style === 'renaissance' ? 1.05 : 1;

  const parts: { geo: THREE.BufferGeometry; role: 'body' | 'accent' }[] = [];

  if (type === 'p') {
    const body = makeLathe(
      [
        [0.0, 0.0],
        [0.245 * slim, 0.0],
        [0.245 * slim, 0.048],
        [0.205 * slim, 0.08],
        [0.185 * slim, 0.135],
        [0.115 * slim, 0.24],
        [0.082 * slim, 0.43 * heightBoost],
        [0.135 * slim, 0.465 * heightBoost],
        [0.088 * slim, 0.5 * heightBoost],
        [0.0, 0.5 * heightBoost],
      ],
      segs
    );
    const head =
      isFaceted
        ? new THREE.DodecahedronGeometry(0.128, 0)
        : new THREE.SphereGeometry(0.128, segs, 18);
    head.translate(0, 0.595 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.116 * slim, 0.017, 10, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.465 * heightBoost, 0);

    parts.push({ geo: body, role: 'body' }, { geo: head, role: 'body' }, { geo: collar, role: 'accent' });
  } else if (type === 'r') {
    const body = makeLathe(
      [
        [0.0, 0.0],
        [0.275 * slim, 0.0],
        [0.275 * slim, 0.055],
        [0.23 * slim, 0.095],
        [0.205 * slim, 0.175],
        [0.16 * slim, 0.54 * heightBoost],
        [0.22 * slim, 0.6 * heightBoost],
        [0.22 * slim, 0.72 * heightBoost],
        [0.145 * slim, 0.72 * heightBoost],
        [0.145 * slim, 0.65 * heightBoost],
        [0.0, 0.65 * heightBoost],
      ],
      segs
    );
    parts.push({ geo: body, role: 'body' });

    const merlonCount = style === 'roman' ? 8 : 6;
    for (let i = 0; i < merlonCount; i++) {
      const ang = (i / merlonCount) * Math.PI * 2;
      const merlon = new THREE.BoxGeometry(0.078, 0.088, 0.072);
      merlon.rotateY(-ang);
      merlon.translate(
        Math.cos(ang) * 0.178 * slim,
        0.758 * heightBoost,
        Math.sin(ang) * 0.178 * slim
      );
      parts.push({
        geo: merlon,
        role: style === 'sovereign' || style === 'dynasty' || style === 'renaissance' ? 'accent' : 'body',
      });
    }

    const collar = new THREE.TorusGeometry(0.205 * slim, 0.018, 10, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.6 * heightBoost, 0);
    parts.push({ geo: collar, role: 'accent' });
  } else if (type === 'n') {
    const base = makeLathe(
      [
        [0.0, 0.0],
        [0.278 * slim, 0.0],
        [0.278 * slim, 0.055],
        [0.232 * slim, 0.095],
        [0.21 * slim, 0.165],
        [0.165 * slim, 0.215],
        [0.0, 0.215],
      ],
      segs
    );
    const collar = new THREE.TorusGeometry(0.185 * slim, 0.018, 10, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.208, 0);

    parts.push({ geo: base, role: 'body' }, ...createSculptedKnightParts(style), {
      geo: collar,
      role: 'accent',
    });
  } else if (type === 'b') {
    const body = makeLathe(
      [
        [0.0, 0.0],
        [0.268 * slim, 0.0],
        [0.268 * slim, 0.055],
        [0.22 * slim, 0.095],
        [0.19 * slim, 0.16],
        [0.125 * slim, 0.37 * heightBoost],
        [0.092 * slim, 0.56 * heightBoost],
        [0.15 * slim, 0.61 * heightBoost],
        [0.112 * slim, 0.64 * heightBoost],
        [0.162 * slim, 0.74 * heightBoost],
        [0.118 * slim, 0.86 * heightBoost],
        [0.042 * slim, 0.92 * heightBoost],
        [0.0, 0.93 * heightBoost],
      ],
      segs
    );
    const finial = isFaceted
      ? new THREE.OctahedronGeometry(0.052, 0)
      : new THREE.SphereGeometry(0.05, 16, 12);
    finial.translate(0, 0.962 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.142 * slim, 0.018, 10, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.61 * heightBoost, 0);

    // Signature diagonal mitre band on Bishop crown
    const sash = new THREE.TorusGeometry(0.135 * slim, 0.011, 8, 20);
    sash.rotateZ(0.45);
    sash.translate(0, 0.78 * heightBoost, 0);

    parts.push(
      { geo: body, role: 'body' },
      { geo: finial, role: 'accent' },
      { geo: collar, role: 'accent' },
      { geo: sash, role: 'accent' }
    );
  } else if (type === 'q') {
    const body = makeLathe(
      [
        [0.0, 0.0],
        [0.295 * slim, 0.0],
        [0.295 * slim, 0.06],
        [0.242 * slim, 0.11],
        [0.212 * slim, 0.18],
        [0.14 * slim, 0.43 * heightBoost],
        [0.102 * slim, 0.68 * heightBoost],
        [0.172 * slim, 0.73 * heightBoost],
        [0.132 * slim, 0.77 * heightBoost],
        [0.202 * slim, 0.92 * heightBoost],
        [0.16 * slim, 0.965 * heightBoost],
        [0.0, 0.925 * heightBoost],
      ],
      segs
    );
    parts.push({ geo: body, role: 'body' });

    const points = style === 'dynasty' ? 10 : 8;
    for (let i = 0; i < points; i++) {
      const ang = (i / points) * Math.PI * 2;
      const tip = isFaceted
        ? new THREE.OctahedronGeometry(0.032, 0)
        : new THREE.SphereGeometry(0.031, 12, 10);
      tip.translate(
        Math.cos(ang) * 0.182 * slim,
        0.98 * heightBoost,
        Math.sin(ang) * 0.182 * slim
      );
      parts.push({ geo: tip, role: 'accent' });
    }

    const crownBand = new THREE.TorusGeometry(0.185 * slim, 0.017, 10, segs);
    crownBand.rotateX(Math.PI / 2);
    crownBand.translate(0, 0.935 * heightBoost, 0);

    const orb = isFaceted
      ? new THREE.OctahedronGeometry(0.068, 0)
      : new THREE.SphereGeometry(0.066, 16, 14);
    orb.translate(0, 1.035 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.165 * slim, 0.02, 10, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.73 * heightBoost, 0);

    parts.push({ geo: crownBand, role: 'accent' }, { geo: orb, role: 'accent' }, { geo: collar, role: 'accent' });
  } else {
    // King
    const body = makeLathe(
      [
        [0.0, 0.0],
        [0.312 * slim, 0.0],
        [0.312 * slim, 0.065],
        [0.252 * slim, 0.115],
        [0.222 * slim, 0.19],
        [0.148 * slim, 0.46 * heightBoost],
        [0.112 * slim, 0.74 * heightBoost],
        [0.184 * slim, 0.79 * heightBoost],
        [0.144 * slim, 0.84 * heightBoost],
        [0.214 * slim, 1.0 * heightBoost],
        [0.165 * slim, 1.05 * heightBoost],
        [0.0, 1.05 * heightBoost],
      ],
      segs
    );
    const crownBand = new THREE.TorusGeometry(0.195 * slim, 0.019, 10, segs);
    crownBand.rotateX(Math.PI / 2);
    crownBand.translate(0, 1.015 * heightBoost, 0);

    const crossV = new THREE.BoxGeometry(0.056, 0.21, 0.056);
    crossV.translate(0, 1.155 * heightBoost, 0);
    const crossH = new THREE.BoxGeometry(0.16, 0.054, 0.056);
    crossH.translate(0, 1.175 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.175 * slim, 0.022, 10, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.79 * heightBoost, 0);

    parts.push(
      { geo: body, role: 'body' },
      { geo: crownBand, role: 'accent' },
      { geo: crossV, role: 'accent' },
      { geo: crossH, role: 'accent' },
      { geo: collar, role: 'accent' }
    );
  }

  // Base pedestal fillet ring for signature Royal Chess contrast
  const baseRing = new THREE.TorusGeometry(type === 'p' ? 0.22 : 0.255, 0.013, 8, segs);
  baseRing.rotateX(Math.PI / 2);
  baseRing.translate(0, 0.052, 0);
  parts.push({ geo: baseRing, role: 'accent' });

  geometryCache.set(key, parts);
  return parts;
}

export interface PieceMaterialBundle {
  whiteMat: THREE.Material;
  blackMat: THREE.Material;
  whiteAccentMat: THREE.Material;
  blackAccentMat: THREE.Material;
  dispose: () => void;
}

export function createPieceMaterials(pieceSet: PieceSetSpec, isSoftwareGl: boolean): PieceMaterialBundle {
  const isStone =
    pieceSet.styleVariant === 'sovereign' ||
    pieceSet.styleVariant === 'emerald' ||
    pieceSet.styleVariant === 'obsidian';
  const isWood =
    pieceSet.styleVariant === 'heritage' ||
    pieceSet.styleVariant === 'aristocrat' ||
    pieceSet.styleVariant === 'renaissance' ||
    pieceSet.styleVariant === 'tournament';

  const whiteTex = isStone
    ? getMarbleTexture(pieceSet.whitePrimary, '#C9BFAD', 4)
    : isWood
      ? getWoodTexture(pieceSet.whitePrimary, '#B89E74', 4)
      : null;

  const blackTex = isStone
    ? getMarbleTexture(pieceSet.blackPrimary, '#14171D', 4)
    : isWood
      ? getWoodTexture(pieceSet.blackPrimary, '#0E0A08', 4)
      : null;

  const isCrystal = Boolean(pieceSet.transmission && pieceSet.transmission > 0);

  const whiteMat = new THREE.MeshPhysicalMaterial({
    color: whiteTex ? new THREE.Color('#ffffff') : new THREE.Color(pieceSet.whitePrimary),
    map: whiteTex,
    roughness: pieceSet.roughness,
    metalness: pieceSet.metalness,
    clearcoat: pieceSet.clearcoat,
    clearcoatRoughness: 0.14,
    transparent: isCrystal,
    opacity: isCrystal ? (isSoftwareGl ? 0.78 : 0.9) : 1,
    transmission: isCrystal && !isSoftwareGl ? pieceSet.transmission : 0,
    ior: 1.54,
  });

  const blackMat = new THREE.MeshPhysicalMaterial({
    color: blackTex ? new THREE.Color('#ffffff') : new THREE.Color(pieceSet.blackPrimary),
    map: blackTex,
    roughness: Math.min(0.65, pieceSet.roughness + 0.04),
    metalness: pieceSet.metalness,
    clearcoat: pieceSet.clearcoat,
    clearcoatRoughness: 0.16,
    transparent: isCrystal,
    opacity: isCrystal ? (isSoftwareGl ? 0.82 : 0.92) : 1,
    transmission: isCrystal && !isSoftwareGl ? (pieceSet.transmission ?? 0) * 0.7 : 0,
    ior: 1.54,
  });

  const whiteAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(pieceSet.whiteAccent),
    metalness: 0.88,
    roughness: 0.22,
  });

  const blackAccentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(pieceSet.blackAccent),
    metalness: 0.88,
    roughness: 0.22,
  });

  return {
    whiteMat,
    blackMat,
    whiteAccentMat,
    blackAccentMat,
    dispose: () => {
      whiteMat.dispose();
      blackMat.dispose();
      whiteAccentMat.dispose();
      blackAccentMat.dispose();
    },
  };
}

export function buildChessPieceGroup(
  type: PieceTypeChar,
  color: 'w' | 'b',
  pieceSet: PieceSetSpec,
  mats: PieceMaterialBundle,
  castShadow: boolean
): THREE.Group {
  const group = new THREE.Group();
  const parts = getPieceParts(type, pieceSet.styleVariant);
  const bodyMat = color === 'w' ? mats.whiteMat : mats.blackMat;
  const accentMat = color === 'w' ? mats.whiteAccentMat : mats.blackAccentMat;

  parts.forEach((part) => {
    const mesh = new THREE.Mesh(part.geo, part.role === 'accent' ? accentMat : bodyMat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  });

  // Knights face toward opponent
  if (type === 'n') {
    group.rotation.y = color === 'w' ? Math.PI : 0;
  }

  return group;
}
