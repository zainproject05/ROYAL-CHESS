import * as THREE from 'three';
import type { ArenaSpec } from '../shared/catalog';

export interface BuiltArenaResult {
  group: THREE.Group;
  hasParticles: boolean;
  update: (elapsed: number, delta: number) => void;
  dispose: () => void;
}

export function buildArenaEnvironment(
  spec: ArenaSpec,
  particleMultiplier: number,
  isSoftwareGl: boolean,
  shadowsEnabled = true
): BuiltArenaResult {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const updaters: ((elapsed: number, delta: number) => void)[] = [];
  let hasParticles = false;

  const floorColor =
    spec.themeType === 'royal_palace_hall' || spec.themeType === 'parisian_chess_salon'
      ? '#24201C'
      : spec.themeType === 'classical_garden_pavilion'
        ? '#1C261F'
        : spec.themeType === 'world_championship_hall'
          ? '#101319'
          : '#1A130F';

  const floorGeo = new THREE.CylinderGeometry(38, 38, 0.4, 32);
  const floorMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(floorColor),
    roughness: spec.themeType === 'royal_palace_hall' || spec.themeType === 'heritage_lounge' ? 0.25 : 0.68,
    metalness: 0.08,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.2;
  floor.receiveShadow = shadowsEnabled;
  group.add(floor);
  disposables.push(floorGeo, floorMat);

  const carpetColor =
    spec.themeType === 'victorian_mansion'
      ? '#10352A'
      : spec.themeType === 'royal_palace_hall' || spec.themeType === 'european_royal_castle'
        ? '#4E161B'
        : spec.themeType === 'gentlemans_study'
          ? '#4A1F1A'
          : spec.themeType === 'classical_garden_pavilion'
            ? '#333632'
            : '#2A221B';

  const carpetGeo = new THREE.BoxGeometry(17.5, 0.03, 13.5);
  const carpetMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(carpetColor),
    roughness: 0.9,
    metalness: 0.02,
  });
  const carpet = new THREE.Mesh(carpetGeo, carpetMat);
  carpet.position.y = 0.005;
  carpet.receiveShadow = shadowsEnabled;
  group.add(carpet);

  const trimGeo = new THREE.BoxGeometry(17.8, 0.02, 13.8);
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.rimLightHex),
    roughness: 0.35,
    metalness: 0.65,
  });
  const carpetTrim = new THREE.Mesh(trimGeo, trimMat);
  carpetTrim.position.y = 0.001;
  group.add(carpetTrim);
  disposables.push(carpetGeo, carpetMat, trimGeo, trimMat);

  const addWarmDustMotes = (count: number, colorHex: string, mode: 'drift' | 'rise' | 'fall') => {
    if (particleMultiplier <= 0 || isSoftwareGl) return;
    hasParticles = true;
    const actualCount = Math.max(6, Math.round(count * particleMultiplier));
    const pGeo = new THREE.OctahedronGeometry(0.035, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.48,
    });
    const inst = new THREE.InstancedMesh(pGeo, pMat, actualCount);
    inst.frustumCulled = false;

    const seeds: Array<{ x: number; y: number; z: number; speed: number; phase: number; scale: number }> = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < actualCount; i++) {
      const r = 6.5 + Math.random() * 14;
      const theta = Math.random() * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const y = 0.8 + Math.random() * 9;
      const scale = 0.5 + Math.random() * 0.7;
      seeds.push({ x, y, z, speed: 0.35 + Math.random() * 0.7, phase: Math.random() * Math.PI * 2, scale });
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
    disposables.push(pGeo, pMat);

    updaters.push((elapsed) => {
      for (let i = 0; i < actualCount; i++) {
        const s = seeds[i];
        let y = s.y;
        const x = s.x + Math.sin(elapsed * 0.3 + s.phase) * 0.25;
        if (mode === 'rise') {
          y = ((s.y + elapsed * s.speed * 0.6) % 9) + 0.6;
        } else if (mode === 'fall') {
          y = (((s.y - elapsed * s.speed * 0.65) % 9) + 9) % 9 + 0.5;
        } else {
          y = s.y + Math.sin(elapsed * 0.45 + s.phase) * 0.35;
        }
        dummy.position.set(x, y, s.z);
        dummy.scale.setScalar(s.scale);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
    });
  };

  const dummy = new THREE.Object3D();

  // Instanced Perimeter Architectural Elements
  switch (spec.themeType) {
    case 'grandmaster_club':
    case 'gentlemans_study': {
      const woodGeo = new THREE.BoxGeometry(6.2, 11, 0.8);
      const woodMat = new THREE.MeshStandardMaterial({ color: '#331F13', roughness: 0.55 });
      const brassMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', metalness: 0.85, roughness: 0.25 });
      const lampShadeGeo = new THREE.ConeGeometry(0.55, 0.45, 14);
      const lampMat = new THREE.MeshStandardMaterial({
        color: '#0D5C46',
        emissive: '#064E3B',
        emissiveIntensity: 0.5,
        roughness: 0.3,
      });
      const lampPostGeo = new THREE.CylinderGeometry(0.06, 0.14, 2.8, 10);
      disposables.push(woodGeo, woodMat, brassMat, lampShadeGeo, lampMat, lampPostGeo);

      const panelInst = new THREE.InstancedMesh(woodGeo, woodMat, 8);
      const postInst = new THREE.InstancedMesh(lampPostGeo, brassMat, 4);
      const shadeInst = new THREE.InstancedMesh(lampShadeGeo, lampMat, 4);
      let lampIdx = 0;

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const dist = 17.5;
        dummy.position.set(Math.cos(ang) * dist, 5.5, Math.sin(ang) * dist);
        dummy.lookAt(0, 5.5, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        panelInst.setMatrixAt(i, dummy.matrix);

        if (i % 2 === 1) {
          dummy.rotation.set(0, 0, 0);
          dummy.position.set(Math.cos(ang) * 12.2, 1.4, Math.sin(ang) * 12.2);
          dummy.updateMatrix();
          postInst.setMatrixAt(lampIdx, dummy.matrix);

          dummy.position.set(Math.cos(ang) * 12.2, 2.85, Math.sin(ang) * 12.2);
          dummy.updateMatrix();
          shadeInst.setMatrixAt(lampIdx, dummy.matrix);
          lampIdx += 1;
        }
      }
      panelInst.instanceMatrix.needsUpdate = true;
      postInst.instanceMatrix.needsUpdate = true;
      shadeInst.instanceMatrix.needsUpdate = true;
      group.add(panelInst, postInst, shadeInst);

      const mantelGeo = new THREE.BoxGeometry(4.4, 3.2, 1.2);
      const fireboxGeo = new THREE.BoxGeometry(2.4, 1.8, 0.8);
      const emberMat = new THREE.MeshBasicMaterial({ color: '#F59E0B' });
      const mantel = new THREE.Mesh(mantelGeo, woodMat);
      mantel.position.set(0, 1.6, -16.6);
      const firebox = new THREE.Mesh(fireboxGeo, emberMat);
      firebox.position.set(0, 0.95, -16.2);
      group.add(mantel, firebox);
      disposables.push(mantelGeo, fireboxGeo, emberMat);
      addWarmDustMotes(22, '#E8D5A3', 'drift');
      break;
    }

    case 'royal_palace_hall':
    case 'parisian_chess_salon': {
      const colGeo = new THREE.CylinderGeometry(0.62, 0.74, 14, 14);
      const capGeo = new THREE.BoxGeometry(1.7, 0.45, 1.7);
      const colMat = new THREE.MeshStandardMaterial({
        color: spec.themeType === 'parisian_chess_salon' ? '#EAE3D5' : '#EFE9DE',
        roughness: 0.25,
        metalness: 0.06,
      });
      const goldMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', metalness: 0.9, roughness: 0.2 });
      disposables.push(colGeo, capGeo, colMat, goldMat);

      const colInst = new THREE.InstancedMesh(colGeo, colMat, 8);
      const capInst = new THREE.InstancedMesh(capGeo, goldMat, 16);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = Math.cos(ang) * 16.5;
        const pz = Math.sin(ang) * 16.5;
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);

        dummy.position.set(px, 7, pz);
        dummy.updateMatrix();
        colInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(px, 0.22, pz);
        dummy.updateMatrix();
        capInst.setMatrixAt(i * 2, dummy.matrix);

        dummy.position.set(px, 14, pz);
        dummy.updateMatrix();
        capInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      }
      colInst.instanceMatrix.needsUpdate = true;
      capInst.instanceMatrix.needsUpdate = true;
      group.add(colInst, capInst);

      const haloGeo = new THREE.TorusGeometry(3.4, 0.08, 8, 36);
      const haloMat = new THREE.MeshStandardMaterial({
        color: '#D4AF37',
        emissive: '#FDE68A',
        emissiveIntensity: 0.85,
        metalness: 0.9,
        roughness: 0.16,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 10.5;
      group.add(halo);
      disposables.push(haloGeo, haloMat);
      addWarmDustMotes(24, '#F5E1B2', 'drift');
      break;
    }

    case 'oxford_private_library':
    case 'victorian_mansion': {
      const shelfGeo = new THREE.BoxGeometry(5.6, 11.5, 1.1);
      const oakMat = new THREE.MeshStandardMaterial({ color: '#2E1B11', roughness: 0.58 });
      const bookRowGeo = new THREE.BoxGeometry(5.0, 0.55, 0.35);
      const bookRowMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.72 });
      const bookColors = ['#7F1D1D', '#14532D', '#1E3A8A', '#78350F'].map((c) => new THREE.Color(c));
      disposables.push(shelfGeo, oakMat, bookRowGeo, bookRowMat);

      const cabinetInst = new THREE.InstancedMesh(shelfGeo, oakMat, 8);
      const bookInst = new THREE.InstancedMesh(bookRowGeo, bookRowMat, 40);
      const rowOffset = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const unitPos = new THREE.Vector3();

      let bookIdx = 0;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const dist = 16.8;
        unitPos.set(Math.cos(ang) * dist, 5.75, Math.sin(ang) * dist);
        dummy.position.copy(unitPos);
        dummy.lookAt(0, 5.75, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        cabinetInst.setMatrixAt(i, dummy.matrix);
        quat.copy(dummy.quaternion);

        for (let row = 0; row < 5; row++) {
          rowOffset.set(0, -3.5 + row * 1.75, 0.45).applyQuaternion(quat).add(unitPos);
          dummy.position.copy(rowOffset);
          dummy.quaternion.copy(quat);
          dummy.updateMatrix();
          bookInst.setMatrixAt(bookIdx, dummy.matrix);
          bookInst.setColorAt(bookIdx, bookColors[(i + row) % bookColors.length]);
          bookIdx += 1;
        }
      }
      cabinetInst.instanceMatrix.needsUpdate = true;
      bookInst.instanceMatrix.needsUpdate = true;
      if (bookInst.instanceColor) bookInst.instanceColor.needsUpdate = true;
      group.add(cabinetInst, bookInst);
      addWarmDustMotes(22, '#E8D5A3', 'drift');
      break;
    }

    case 'european_royal_castle': {
      const stoneGeo = new THREE.BoxGeometry(5.8, 12, 1.5);
      const stoneMat = new THREE.MeshStandardMaterial({ color: '#3C3732', roughness: 0.85 });
      const bannerGeo = new THREE.BoxGeometry(1.5, 5.4, 0.12);
      const bannerMat = new THREE.MeshStandardMaterial({ color: '#6E1418', roughness: 0.7 });
      const sconceGeo = new THREE.ConeGeometry(0.32, 0.8, 8);
      const flameMat = new THREE.MeshBasicMaterial({ color: '#FB923C' });
      disposables.push(stoneGeo, stoneMat, bannerGeo, bannerMat, sconceGeo, flameMat);

      const wallInst = new THREE.InstancedMesh(stoneGeo, stoneMat, 6);
      const bannerInst = new THREE.InstancedMesh(bannerGeo, bannerMat, 6);
      const flameInst = new THREE.InstancedMesh(sconceGeo, flameMat, 6);

      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const dist = 17;
        dummy.scale.setScalar(1);

        dummy.position.set(Math.cos(ang) * dist, 6, Math.sin(ang) * dist);
        dummy.lookAt(0, 6, 0);
        dummy.updateMatrix();
        wallInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(Math.cos(ang) * (dist - 0.9), 6.5, Math.sin(ang) * (dist - 0.9));
        dummy.lookAt(0, 6.5, 0);
        dummy.updateMatrix();
        bannerInst.setMatrixAt(i, dummy.matrix);

        dummy.rotation.set(0, 0, 0);
        dummy.position.set(Math.cos(ang + 0.25) * 12, 2.2, Math.sin(ang + 0.25) * 12);
        dummy.updateMatrix();
        flameInst.setMatrixAt(i, dummy.matrix);
      }
      wallInst.instanceMatrix.needsUpdate = true;
      bannerInst.instanceMatrix.needsUpdate = true;
      flameInst.instanceMatrix.needsUpdate = true;
      group.add(wallInst, bannerInst, flameInst);
      addWarmDustMotes(26, '#FDBA74', 'rise');
      break;
    }

    case 'classical_garden_pavilion': {
      const colGeo = new THREE.CylinderGeometry(0.45, 0.55, 8.5, 14);
      const stoneMat = new THREE.MeshStandardMaterial({ color: '#DEDAD0', roughness: 0.52 });
      const bushGeo = new THREE.DodecahedronGeometry(2.1, 1);
      const bushMat = new THREE.MeshStandardMaterial({ color: '#244A32', roughness: 0.78 });
      disposables.push(colGeo, stoneMat, bushGeo, bushMat);

      const colInst = new THREE.InstancedMesh(colGeo, stoneMat, 8);
      const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, 8);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
        dummy.position.set(Math.cos(ang) * 15.5, 4.25, Math.sin(ang) * 15.5);
        dummy.updateMatrix();
        colInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(Math.cos(ang + 0.22) * 19, 1.8, Math.sin(ang + 0.22) * 19);
        dummy.updateMatrix();
        bushInst.setMatrixAt(i, dummy.matrix);
      }
      colInst.instanceMatrix.needsUpdate = true;
      bushInst.instanceMatrix.needsUpdate = true;
      group.add(colInst, bushInst);
      addWarmDustMotes(28, '#E6F0D8', 'fall');
      break;
    }

    case 'heritage_lounge':
    case 'world_championship_hall':
    default: {
      const pilasterGeo = new THREE.BoxGeometry(1.4, 13, 1.4);
      const darkMarbleMat = new THREE.MeshStandardMaterial({ color: '#181C24', roughness: 0.3, metalness: 0.22 });
      const goldBandGeo = new THREE.BoxGeometry(1.5, 0.22, 1.5);
      const goldMat = new THREE.MeshStandardMaterial({ color: '#D4AF37', metalness: 0.88, roughness: 0.2 });
      disposables.push(pilasterGeo, darkMarbleMat, goldBandGeo, goldMat);

      const pilInst = new THREE.InstancedMesh(pilasterGeo, darkMarbleMat, 8);
      const bandInst = new THREE.InstancedMesh(goldBandGeo, goldMat, 8);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);

      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
        const px = Math.cos(ang) * 16.5;
        const pz = Math.sin(ang) * 16.5;
        dummy.position.set(px, 6.5, pz);
        dummy.updateMatrix();
        pilInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(px, 9.8, pz);
        dummy.updateMatrix();
        bandInst.setMatrixAt(i, dummy.matrix);
      }
      pilInst.instanceMatrix.needsUpdate = true;
      bandInst.instanceMatrix.needsUpdate = true;
      group.add(pilInst, bandInst);

      const stageRingGeo = new THREE.TorusGeometry(9.2, 0.05, 8, 48);
      const stageRing = new THREE.Mesh(stageRingGeo, goldMat);
      stageRing.rotation.x = Math.PI / 2;
      stageRing.position.y = 0.03;
      group.add(stageRing);
      disposables.push(stageRingGeo);
      addWarmDustMotes(18, '#E8D5A3', 'drift');
      break;
    }
  }

  return {
    group,
    hasParticles,
    update: (elapsed, delta) => {
      for (const fn of updaters) fn(elapsed, delta);
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
