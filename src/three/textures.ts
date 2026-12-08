import * as THREE from 'three';

const textureCache = new Map<string, THREE.CanvasTexture>();

export function getMarbleTexture(
  baseHex: string,
  veinHex: string,
  maxAnisotropy = 4,
  size: 128 | 256 | 512 = 256
): THREE.CanvasTexture {
  const key = `marble_${baseHex}_${veinHex}_${size}`;
  if (textureCache.has(key)) return textureCache.get(key)!;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const scale = size / 256;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = veinHex;
  ctx.globalAlpha = 0.22;
  const veinCount = size <= 128 ? 8 : 14;
  for (let v = 0; v < veinCount; v++) {
    ctx.beginPath();
    ctx.lineWidth = (0.8 + (v % 3) * 0.7) * scale;
    let x = ((v * 37) % 256) * scale;
    let y = 0;
    ctx.moveTo(x, y);
    for (let s = 0; s < 16; s++) {
      x += Math.sin(s * 0.7 + v) * 14 * scale;
      y += 16 * scale;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.globalAlpha = 0.08;
  const speckCount = size <= 128 ? 160 : 320;
  for (let i = 0; i < speckCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000';
    ctx.fillRect(((i * 73) % 256) * scale, ((i * 139) % 256) * scale, Math.max(1, 2 * scale), Math.max(1, 2 * scale));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  textureCache.set(key, tex);
  return tex;
}

export function getWoodTexture(
  baseHex: string,
  grainHex: string,
  maxAnisotropy = 4,
  size: 128 | 256 | 512 = 256
): THREE.CanvasTexture {
  const key = `wood_${baseHex}_${grainHex}_${size}`;
  if (textureCache.has(key)) return textureCache.get(key)!;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const scale = size / 256;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = grainHex;
  ctx.globalAlpha = 0.28;
  const stepY = size <= 128 ? 6 : 4;
  for (let y = 0; y < size; y += stepY) {
    ctx.beginPath();
    ctx.lineWidth = (1 + (y % 3 === 0 ? 0.8 : 0)) * scale;
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += Math.max(8, Math.round(16 * scale))) {
      ctx.lineTo(x, y + Math.sin((x / scale) * 0.04 + (y / scale) * 0.09) * 2.5 * scale);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  textureCache.set(key, tex);
  return tex;
}

export function getBrushedMetalBumpMap(
  maxAnisotropy = 4,
  size: 128 | 256 | 512 = 256
): THREE.CanvasTexture {
  const key = `bump_brushed_metal_${size}`;
  if (textureCache.has(key)) return textureCache.get(key)!;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  for (let y = 0; y < size; y++) {
    const lum = 110 + ((y * 19) % 36);
    ctx.fillStyle = `rgb(${lum},${lum},${lum})`;
    ctx.fillRect(0, y, size, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  textureCache.set(key, tex);
  return tex;
}

export function getRadialShadowTexture(): THREE.CanvasTexture {
  const key = 'radial_shadow';
  if (textureCache.has(key)) return textureCache.get(key)!;

  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.75)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(canvas);
  textureCache.set(key, tex);
  return tex;
}

// Single 4x4 atlas texture covering A-H and 1-8 so all 32 coordinate labels share 1 texture & 1 material!
export function getCoordinateAtlasTexture(
  colorHex: string,
  maxAnisotropy = 4
): THREE.CanvasTexture {
  const key = `coord_atlas_${colorHex}`;
  if (textureCache.has(key)) return textureCache.get(key)!;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = colorHex;
  ctx.font = '600 34px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', '1', '2', '3', '4', '5', '6', '7', '8'];
  for (let i = 0; i < 16; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    ctx.fillText(chars[i], col * 64 + 32, row * 64 + 34);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  textureCache.set(key, tex);
  return tex;
}

export function clearTextureCache(): void {
  for (const tex of textureCache.values()) {
    tex.dispose();
  }
  textureCache.clear();
}
