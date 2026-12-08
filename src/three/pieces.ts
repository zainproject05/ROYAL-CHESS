import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PieceSetSpec } from '../shared/catalog';
import { TIER_CONFIGS, type AdaptiveTierConfig } from '../lib/perfMonitor';
import type { ResolvedGraphicsTier } from '../shared/chessTypes';
import { getMarbleTexture, getWoodTexture } from './textures';

export type PieceTypeChar = 'p' | 'r' | 'n' | 'b' | 'q' | 'k';
export type PieceLodTier = 'low' | 'medium' | 'high';

export interface MergedPieceGeometryPair {
  bodyGeo: THREE.BufferGeometry;
  accentGeo: THREE.BufferGeometry | null;
}

const mergedGeometryCache = new Map<string, MergedPieceGeometryPair>();
const materialBundleCache = new Map<string, PieceMaterialBundle>();

function makeLathe(points: Array<[number, number]>, segments = 24): THREE.LatheGeometry {
  const vecs = points.map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(vecs, segments);
  geo.computeVertexNormals();
  return geo;
}

function normalizeForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  // Keep only standard attributes so mergeGeometries never rejects mismatched channels
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  raw.dispose();
  return g;
}

function createSculptedKnightParts(
  style: PieceSetSpec['styleVariant'],
  lod: PieceLodTier
): { geo: THREE.BufferGeometry; role: 'body' | 'accent' }[] {
  const isFaceted = style === 'obsidian' || style === 'diamond' || style === 'executive';
  const bevelSegs = isFaceted || lod === 'low' ? 1 : lod === 'medium' ? 2 : 4;
  const sphereW = isFaceted || lod === 'low' ? 8 : lod === 'medium' ? 12 : 16;
  const sphereH = isFaceted || lod === 'low' ? 6 : lod === 'medium' ? 10 : 12;

  const headShape = new THREE.Shape();
  headShape.moveTo(-0.15, 0.0);
  headShape.lineTo(0.14, 0.0);
  headShape.quadraticCurveTo(0.18, 0.11, 0.13, 0.22);
  headShape.quadraticCurveTo(0.11, 0.27, 0.17, 0.31);
  headShape.lineTo(0.24, 0.34);
  headShape.quadraticCurveTo(0.29, 0.38, 0.27, 0.44);
  headShape.lineTo(0.21, 0.51);
  headShape.quadraticCurveTo(0.12, 0.57, 0.05, 0.62);
  headShape.lineTo(0.06, 0.72);
  headShape.quadraticCurveTo(-0.04, 0.68, -0.1, 0.6);
  headShape.quadraticCurveTo(-0.22, 0.47, -0.23, 0.24);
  headShape.quadraticCurveTo(-0.21, 0.08, -0.15, 0.0);

  const bodyHead = new THREE.ExtrudeGeometry(headShape, {
    depth: 0.145,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.026,
    bevelSegments: bevelSegs,
    curveSegments: lod === 'low' ? 6 : lod === 'medium' ? 10 : 12,
  });
  bodyHead.translate(0, 0.19, -0.0725);
  bodyHead.rotateY(Math.PI / 2);
  bodyHead.computeVertexNormals();

  const cheekGeo = new THREE.SphereGeometry(0.115, sphereW, sphereH);
  cheekGeo.scale(0.86, 1.02, 1.25);
  cheekGeo.translate(0, 0.48, 0.06);

  const muzzleTip = new THREE.SphereGeometry(0.075, sphereW, sphereH);
  muzzleTip.scale(0.88, 0.82, 1.18);
  muzzleTip.translate(0, 0.62, 0.2);

  const earSegs = isFaceted || lod === 'low' ? 4 : 8;
  const earGeoL = new THREE.ConeGeometry(0.034, 0.115, earSegs);
  earGeoL.rotateX(-0.24);
  earGeoL.rotateZ(0.18);
  earGeoL.translate(-0.052, 0.89, -0.01);

  const earGeoR = new THREE.ConeGeometry(0.034, 0.115, earSegs);
  earGeoR.rotateX(-0.24);
  earGeoR.rotateZ(-0.18);
  earGeoR.translate(0.052, 0.89, -0.01);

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
    bevelSegments: lod === 'low' ? 1 : 2,
    curveSegments: lod === 'low' ? 6 : 10,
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

export function getPieceMergedGeometries(
  type: PieceTypeChar,
  style: PieceSetSpec['styleVariant'],
  lod: PieceLodTier = 'high'
): MergedPieceGeometryPair {
  const key = `${type}_${style}_${lod}`;
  const existing = mergedGeometryCache.get(key);
  if (existing) return existing;

  const isFaceted = style === 'obsidian' || style === 'diamond';
  const segs = isFaceted ? 10 : lod === 'low' ? 14 : lod === 'medium' ? 20 : 26;
  const torusTubular = lod === 'low' ? 6 : 9;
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
    const head = isFaceted
      ? new THREE.DodecahedronGeometry(0.128, 0)
      : new THREE.SphereGeometry(0.128, segs, lod === 'low' ? 10 : 16);
    head.translate(0, 0.595 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.116 * slim, 0.017, torusTubular, segs);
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

    const collar = new THREE.TorusGeometry(0.205 * slim, 0.018, torusTubular, segs);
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
    const collar = new THREE.TorusGeometry(0.185 * slim, 0.018, torusTubular, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.208, 0);

    parts.push(
      { geo: base, role: 'body' },
      ...createSculptedKnightParts(style, lod),
      { geo: collar, role: 'accent' }
    );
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
      : new THREE.SphereGeometry(0.05, lod === 'low' ? 10 : 14, lod === 'low' ? 8 : 12);
    finial.translate(0, 0.962 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.142 * slim, 0.018, torusTubular, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.61 * heightBoost, 0);

    const sash = new THREE.TorusGeometry(0.135 * slim, 0.011, 7, lod === 'low' ? 14 : 20);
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
        : new THREE.SphereGeometry(0.031, lod === 'low' ? 8 : 12, lod === 'low' ? 6 : 10);
      tip.translate(
        Math.cos(ang) * 0.182 * slim,
        0.98 * heightBoost,
        Math.sin(ang) * 0.182 * slim
      );
      parts.push({ geo: tip, role: 'accent' });
    }

    const crownBand = new THREE.TorusGeometry(0.185 * slim, 0.017, torusTubular, segs);
    crownBand.rotateX(Math.PI / 2);
    crownBand.translate(0, 0.935 * heightBoost, 0);

    const orb = isFaceted
      ? new THREE.OctahedronGeometry(0.068, 0)
      : new THREE.SphereGeometry(0.066, lod === 'low' ? 10 : 14, lod === 'low' ? 8 : 12);
    orb.translate(0, 1.035 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.165 * slim, 0.02, torusTubular, segs);
    collar.rotateX(Math.PI / 2);
    collar.translate(0, 0.73 * heightBoost, 0);

    parts.push(
      { geo: crownBand, role: 'accent' },
      { geo: orb, role: 'accent' },
      { geo: collar, role: 'accent' }
    );
  } else {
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
    const crownBand = new THREE.TorusGeometry(0.195 * slim, 0.019, torusTubular, segs);
    crownBand.rotateX(Math.PI / 2);
    crownBand.translate(0, 1.015 * heightBoost, 0);

    const crossV = new THREE.BoxGeometry(0.056, 0.21, 0.056);
    crossV.translate(0, 1.155 * heightBoost, 0);
    const crossH = new THREE.BoxGeometry(0.16, 0.054, 0.056);
    crossH.translate(0, 1.175 * heightBoost, 0);

    const collar = new THREE.TorusGeometry(0.175 * slim, 0.022, torusTubular, segs);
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

  const baseRing = new THREE.TorusGeometry(type === 'p' ? 0.22 : 0.255, 0.013, torusTubular, segs);
  baseRing.rotateX(Math.PI / 2);
  baseRing.translate(0, 0.052, 0);
  parts.push({ geo: baseRing, role: 'accent' });

  const bodyGeos = parts.filter((p) => p.role === 'body').map((p) => normalizeForMerge(p.geo));
  const accentGeos = parts.filter((p) => p.role === 'accent').map((p) => normalizeForMerge(p.geo));

  const bodyGeo =
    bodyGeos.length === 1 ? bodyGeos[0] : (mergeGeometries(bodyGeos, false) ?? bodyGeos[0]);
  if (bodyGeos.length > 1) {
    for (const g of bodyGeos) {
      if (g !== bodyGeo) g.dispose();
    }
  }

  let accentGeo: THREE.BufferGeometry | null = null;
  if (accentGeos.length === 1) {
    accentGeo = accentGeos[0];
  } else if (accentGeos.length > 1) {
    accentGeo = mergeGeometries(accentGeos, false) ?? accentGeos[0];
    for (const g of accentGeos) {
      if (g !== accentGeo) g.dispose();
    }
  }

  const merged: MergedPieceGeometryPair = { bodyGeo, accentGeo };
  mergedGeometryCache.set(key, merged);
  return merged;
}

export interface PieceMaterialBundle {
  whiteMat: THREE.Material;
  blackMat: THREE.Material;
  whiteAccentMat: THREE.Material;
  blackAccentMat: THREE.Material;
  dispose: () => void;
}

export function getCachedPieceMaterials(
  pieceSet: PieceSetSpec,
  tier: ResolvedGraphicsTier,
  isSoftwareGl: boolean
): PieceMaterialBundle {
  const key = `${pieceSet.id}_${tier}_${isSoftwareGl ? 'sw' : 'hw'}`;
  const existing = materialBundleCache.get(key);
  if (existing) return existing;

  const cfg: AdaptiveTierConfig = TIER_CONFIGS[tier];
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
    ? getMarbleTexture(pieceSet.whitePrimary, '#C9BFAD', 4, cfg.textureSize)
    : isWood
      ? getWoodTexture(pieceSet.whitePrimary, '#B89E74', 4, cfg.textureSize)
      : null;

  const blackTex = isStone
    ? getMarbleTexture(pieceSet.blackPrimary, '#14171D', 4, cfg.textureSize)
    : isWood
      ? getWoodTexture(pieceSet.blackPrimary, '#0E0A08', 4, cfg.textureSize)
      : null;

  const isCrystal = Boolean(pieceSet.transmission && pieceSet.transmission > 0);
  const usePhysical = cfg.enableClearcoat && !isSoftwareGl;

  const whiteMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: whiteTex ? new THREE.Color('#ffffff') : new THREE.Color(pieceSet.whitePrimary),
        map: whiteTex,
        roughness: pieceSet.roughness,
        metalness: pieceSet.metalness,
        clearcoat: pieceSet.clearcoat,
        clearcoatRoughness: 0.14,
        transparent: isCrystal,
        opacity: isCrystal ? 0.9 : 1,
        transmission: isCrystal && cfg.enableTransmission ? pieceSet.transmission : 0,
        ior: 1.54,
      })
    : new THREE.MeshStandardMaterial({
        color: whiteTex ? new THREE.Color('#ffffff') : new THREE.Color(pieceSet.whitePrimary),
        map: whiteTex,
        roughness: pieceSet.roughness,
        metalness: pieceSet.metalness,
        transparent: isCrystal,
        opacity: isCrystal ? 0.8 : 1,
      });

  const blackMat = usePhysical
    ? new THREE.MeshPhysicalMaterial({
        color: blackTex ? new THREE.Color('#ffffff') : new THREE.Color(pieceSet.blackPrimary),
        map: blackTex,
        roughness: Math.min(0.65, pieceSet.roughness + 0.04),
        metalness: pieceSet.metalness,
        clearcoat: pieceSet.clearcoat,
        clearcoatRoughness: 0.16,
        transparent: isCrystal,
        opacity: isCrystal ? 0.92 : 1,
        transmission: isCrystal && cfg.enableTransmission ? (pieceSet.transmission ?? 0) * 0.7 : 0,
        ior: 1.54,
      })
    : new THREE.MeshStandardMaterial({
        color: blackTex ? new THREE.Color('#ffffff') : new THREE.Color(pieceSet.blackPrimary),
        map: blackTex,
        roughness: Math.min(0.65, pieceSet.roughness + 0.04),
        metalness: pieceSet.metalness,
        transparent: isCrystal,
        opacity: isCrystal ? 0.84 : 1,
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

  const bundle: PieceMaterialBundle = {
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
  materialBundleCache.set(key, bundle);
  return bundle;
}

export function clearPieceCaches(): void {
  for (const pair of mergedGeometryCache.values()) {
    pair.bodyGeo.dispose();
    pair.accentGeo?.dispose();
  }
  mergedGeometryCache.clear();
  for (const bundle of materialBundleCache.values()) {
    bundle.dispose();
  }
  materialBundleCache.clear();
}

export function buildChessPieceGroup(
  type: PieceTypeChar,
  color: 'w' | 'b',
  pieceSet: PieceSetSpec,
  mats: PieceMaterialBundle,
  castShadow: boolean,
  lod: PieceLodTier = 'high',
  receiveShadow = true
): THREE.Group {
  const group = new THREE.Group();
  const { bodyGeo, accentGeo } = getPieceMergedGeometries(type, pieceSet.styleVariant, lod);
  const bodyMat = color === 'w' ? mats.whiteMat : mats.blackMat;
  const accentMat = color === 'w' ? mats.whiteAccentMat : mats.blackAccentMat;

  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = castShadow;
  bodyMesh.receiveShadow = receiveShadow;
  group.add(bodyMesh);

  if (accentGeo) {
    const accentMesh = new THREE.Mesh(accentGeo, accentMat);
    accentMesh.castShadow = castShadow;
    accentMesh.receiveShadow = receiveShadow;
    group.add(accentMesh);
  }

  // Knights face toward opponent
  if (type === 'n') {
    group.rotation.y = color === 'w' ? Math.PI : 0;
  }

  return group;
}
