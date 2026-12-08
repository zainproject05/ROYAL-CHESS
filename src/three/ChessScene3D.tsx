import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Chess } from 'chess.js';
import { CHESS_ARENAS, CHESS_BOARDS, CHESS_TABLES, PIECE_SETS } from '../shared/catalog';
import {
  coordsToSquare,
  getCapturedPiecesFromFen,
  INITIAL_FEN,
  squareToCoords,
} from '../shared/chessRules';
import type {
  ArenaId,
  ArrowColorType,
  ArrowOverlay,
  BoardId,
  GraphicsQuality,
  PieceColor,
  PieceSetId,
  TableId,
} from '../shared/chessTypes';
import { buildArenaEnvironment, type BuiltArenaResult } from './arenas';
import {
  buildChessPieceGroup,
  createPieceMaterials,
  type PieceMaterialBundle,
  type PieceTypeChar,
} from './pieces';
import {
  BOARD_TOP_Y,
  buildChessBoard,
  buildChessTable,
  getTraySlotWorldPos,
  SQUARE_SIZE,
  squareToWorldPos,
  type BuiltBoardResult,
  type BuiltTableResult,
} from './tables';

export interface ChessScene3DProps {
  mode: 'hero' | 'studio' | 'game';
  fen?: string;
  pieceSetId: PieceSetId;
  boardId: BoardId;
  tableId: TableId;
  arenaId: ArenaId;
  playerOrientation?: PieceColor;
  graphicsQuality?: GraphicsQuality;
  showCoordinates?: boolean;
  showLegalMoves?: boolean;
  highContrastBoard?: boolean;
  reducedMotion?: boolean;
  animationSpeed?: number;
  selectedSquare?: string | null;
  legalDestinations?: Array<{ to: string; isCapture: boolean }>;
  lastMove?: { from: string; to: string } | null;
  hintMove?: { from: string; to: string } | null;
  arrowOverlays?: ArrowOverlay[];
  checkSquare?: string | null;
  onSquareClick?: (square: string) => void;
}

interface ActivePieceAnim {
  group: THREE.Group;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  progress: number;
  duration: number;
}

/**
 * Fixed Classic Grandmaster Perspective matching the luxury Royal Chess visual grammar:
 * ~46° overhead elevation, 40° FOV, 0 roll, auto-oriented to player's pieces,
 * and dynamically scaled on narrow mobile screens so all 64 squares & tray edges stay visible.
 */
function getCameraFraming(
  orientation: PieceColor,
  sceneMode: 'hero' | 'studio' | 'game',
  aspect = 1.6
): { pos: THREE.Vector3; target: THREE.Vector3; fov: number } {
  const sign = orientation === 'w' ? 1 : -1;

  if (sceneMode === 'hero') {
    return {
      pos: new THREE.Vector3(6.2, 5.4, 7.6),
      target: new THREE.Vector3(-0.8, BOARD_TOP_Y + 0.2, 0),
      fov: 40,
    };
  }

  if (sceneMode === 'studio') {
    return {
      pos: new THREE.Vector3(6.8, 5.6, 8.8),
      target: new THREE.Vector3(0, BOARD_TOP_Y + 0.1, 0),
      fov: 42,
    };
  }

  // Gameplay: Classic Grandmaster Perspective (~46 deg angle, centered board, trays visible)
  const portraitFactor =
    aspect < 1.15 ? Math.min(2.35, Math.max(1.0, 1.08 / Math.max(0.42, aspect))) : 1.0;

  return {
    pos: new THREE.Vector3(0, 8.35 * portraitFactor, 7.65 * sign * portraitFactor),
    target: new THREE.Vector3(0, BOARD_TOP_Y - 0.12, 0.08 * sign),
    fov: 40,
  };
}

export function ChessScene3D(props: ChessScene3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const propsRef = useRef(props);
  propsRef.current = props;

  const sceneSyncRef = useRef<{
    rebuildBoard: () => void;
    rebuildTable: () => void;
    rebuildArena: () => void;
    rebuildPieces: (animateMove?: { from: string; to: string }) => void;
    syncHighlights: () => void;
    syncArrows: () => void;
    applyCameraFraming: (instant?: boolean) => void;
    applyGraphics: () => void;
  } | null>(null);

  const prevFenRef = useRef<string>(props.fen || INITIAL_FEN);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    const onContextRestored = () => setWebglFallback(false);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.78;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 1280) / (container.clientHeight || 720),
      0.1,
      140
    );

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4.2;
    controls.maxDistance = 26;
    controls.maxPolarAngle = Math.PI / 2 - 0.1;
    controls.minPolarAngle = 0.16;

    // Warm 3-point Royal Salon Lighting Rig
    const hemiLight = new THREE.HemisphereLight('#E6D6B8', '#151210', 0.68);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#FFF0D6', 2.35);
    keyLight.position.set(6.5, 13.5, 6.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 34;
    const d = 8;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#D4AF37', 0.72);
    rimLight.position.set(-7.5, 7, -7.5);
    scene.add(rimLight);

    const fillPoint = new THREE.PointLight('#FFE7BD', 1.05, 24, 1.4);
    fillPoint.position.set(0, 5.2, 0);
    scene.add(fillPoint);

    // Scene Hierarchy
    const arenaContainer = new THREE.Group();
    const tableContainer = new THREE.Group();
    const boardContainer = new THREE.Group();
    const piecesContainer = new THREE.Group();
    const trayPiecesContainer = new THREE.Group();
    const highlightsContainer = new THREE.Group();
    const arrowsContainer = new THREE.Group();
    scene.add(
      arenaContainer,
      tableContainer,
      boardContainer,
      piecesContainer,
      trayPiecesContainer,
      highlightsContainer,
      arrowsContainer
    );

    let currentBoard: BuiltBoardResult | null = null;
    let currentTable: BuiltTableResult | null = null;
    let currentArena: BuiltArenaResult | null = null;
    let pieceMats: PieceMaterialBundle | null = null;
    const activeAnims: ActivePieceAnim[] = [];

    // Highlight Overlays
    const selGeo = new THREE.RingGeometry(0.32, 0.42, 28);
    const dotGeo = new THREE.CircleGeometry(0.135, 24);
    const capGeo = new THREE.RingGeometry(0.28, 0.39, 28);
    const sqFillGeo = new THREE.PlaneGeometry(SQUARE_SIZE * 0.94, SQUARE_SIZE * 0.94);

    const selMat = new THREE.MeshBasicMaterial({ color: '#D4AF37', side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    const dotMat = new THREE.MeshBasicMaterial({ color: '#82B9E6', side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
    const capMat = new THREE.MeshBasicMaterial({ color: '#EF4444', side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    const lastMoveMat = new THREE.MeshBasicMaterial({ color: '#D4AF37', side: THREE.DoubleSide, transparent: true, opacity: 0.25, depthWrite: false });
    const checkMat = new THREE.MeshBasicMaterial({ color: '#DC2626', side: THREE.DoubleSide, transparent: true, opacity: 0.58, depthWrite: false });
    const hintMat = new THREE.MeshBasicMaterial({ color: '#10B981', side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false });

    const targetCamPos = new THREE.Vector3();
    const targetCamLook = new THREE.Vector3();
    let camTransitionActive = false;
    let pointerParallaxX = 0;
    let pointerParallaxY = 0;

    const syncLabelOrientation = () => {
      if (!currentBoard) return;
      const orient = propsRef.current.playerOrientation || 'w';
      const zRot = orient === 'b' ? Math.PI : 0;
      for (const lbl of currentBoard.coordinateLabels) {
        lbl.rotation.z = zRot;
      }
    };

    const applyCameraFraming = (instant = false) => {
      const p = propsRef.current;
      const isStudio = p.mode === 'studio';
      const isGame = p.mode === 'game';

      // OrbitControls strictly enabled ONLY in Customisation Studio
      controls.enabled = isStudio;
      controls.enableRotate = isStudio;
      controls.enableZoom = isStudio;
      controls.enablePan = false;
      controls.autoRotate = isStudio && !isSoftwareGl;
      controls.autoRotateSpeed = 0.75;

      const framing = getCameraFraming(p.playerOrientation || 'w', p.mode, camera.aspect || 1.6);
      if (camera.fov !== framing.fov) {
        camera.fov = framing.fov;
        camera.updateProjectionMatrix();
      }

      targetCamPos.copy(framing.pos);
      targetCamLook.copy(framing.target);
      syncLabelOrientation();

      if (instant || p.reducedMotion || isSoftwareGl || isGame) {
        camera.position.copy(targetCamPos);
        controls.target.copy(targetCamLook);
        camera.lookAt(targetCamLook);
        controls.update();
        camTransitionActive = false;
      } else {
        camTransitionActive = true;
      }
    };

    const rebuildBoard = () => {
      const p = propsRef.current;
      if (currentBoard) {
        boardContainer.remove(currentBoard.group);
        currentBoard.dispose();
      }
      const spec = CHESS_BOARDS.find((b) => b.id === p.boardId) || CHESS_BOARDS[0];
      currentBoard = buildChessBoard(
        spec,
        Boolean(p.highContrastBoard),
        renderer.capabilities.getMaxAnisotropy(),
        !isSoftwareGl
      );
      currentBoard.coordinateGroup.visible = p.showCoordinates !== false;
      boardContainer.add(currentBoard.group);
      syncLabelOrientation();
    };

    const rebuildTable = () => {
      const p = propsRef.current;
      if (currentTable) {
        tableContainer.remove(currentTable.group);
        currentTable.dispose();
      }
      const spec = CHESS_TABLES.find((t) => t.id === p.tableId) || CHESS_TABLES[0];
      currentTable = buildChessTable(
        spec,
        renderer.capabilities.getMaxAnisotropy(),
        !isSoftwareGl
      );
      tableContainer.add(currentTable.group);
    };

    const rebuildArena = () => {
      const p = propsRef.current;
      if (currentArena) {
        arenaContainer.remove(currentArena.group);
        currentArena.dispose();
      }
      const spec = CHESS_ARENAS.find((a) => a.id === p.arenaId) || CHESS_ARENAS[0];
      const q = p.graphicsQuality || 'high';
      const particleMult = q === 'low' ? 0.25 : q === 'medium' ? 0.55 : q === 'high' ? 1 : 1.35;

      scene.background = new THREE.Color(spec.skyBottomHex);
      scene.fog = new THREE.FogExp2(spec.fogHex, 0.017);
      keyLight.color.set(spec.keyLightHex);
      keyLight.intensity = spec.keyIntensity;
      hemiLight.color.set(spec.ambientHex);
      hemiLight.groundColor.set(spec.skyBottomHex);
      rimLight.color.set(spec.rimLightHex);

      currentArena = buildArenaEnvironment(spec, particleMult, isSoftwareGl);
      arenaContainer.add(currentArena.group);
    };

    const rebuildPieces = (animateMove?: { from: string; to: string }) => {
      const p = propsRef.current;
      while (piecesContainer.children.length > 0) {
        piecesContainer.remove(piecesContainer.children[0]);
      }
      while (trayPiecesContainer.children.length > 0) {
        trayPiecesContainer.remove(trayPiecesContainer.children[0]);
      }
      activeAnims.length = 0;

      if (pieceMats) {
        pieceMats.dispose();
      }

      const setSpec = PIECE_SETS.find((s) => s.id === p.pieceSetId) || PIECE_SETS[0];
      pieceMats = createPieceMaterials(setSpec, isSoftwareGl);

      const fen = p.fen || INITIAL_FEN;
      const chess = new Chess(fen);
      const board = chess.board();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const sq = board[r][c];
          if (!sq) continue;
          const squareName = coordsToSquare(c, 7 - r);
          const group = buildChessPieceGroup(
            sq.type as PieceTypeChar,
            sq.color,
            setSpec,
            pieceMats,
            !isSoftwareGl
          );
          const { file, rank } = squareToCoords(squareName);
          const targetPos = squareToWorldPos(file, rank);
          group.position.copy(targetPos);
          group.userData = { square: squareName, color: sq.color, type: sq.type };
          piecesContainer.add(group);

          if (animateMove && animateMove.to === squareName && !p.reducedMotion && !isSoftwareGl) {
            const fromCoords = squareToCoords(animateMove.from);
            const fromPos = squareToWorldPos(fromCoords.file, fromCoords.rank);
            group.position.copy(fromPos);
            activeAnims.push({
              group,
              fromPos,
              toPos: targetPos,
              progress: 0,
              duration: 0.25 / (p.animationSpeed || 1),
            });
          }
        }
      }

      // Render actual 3D captured chess pieces inside symmetrical left & right table trays
      const { capturedByWhite, capturedByBlack } = getCapturedPiecesFromFen(fen);
      const orient = p.playerOrientation || 'w';
      const leftList = orient === 'w' ? capturedByWhite : capturedByBlack;
      const rightList = orient === 'w' ? capturedByBlack : capturedByWhite;

      leftList.slice(0, 16).forEach((pieceCode, idx) => {
        const pieceColor: PieceColor = pieceCode === pieceCode.toUpperCase() ? 'w' : 'b';
        const pieceType = pieceCode.toLowerCase() as PieceTypeChar;
        const meshGroup = buildChessPieceGroup(pieceType, pieceColor, setSpec, pieceMats!, !isSoftwareGl);
        meshGroup.scale.setScalar(0.72);
        meshGroup.position.copy(getTraySlotWorldPos('left', idx, orient));
        trayPiecesContainer.add(meshGroup);
      });

      rightList.slice(0, 16).forEach((pieceCode, idx) => {
        const pieceColor: PieceColor = pieceCode === pieceCode.toUpperCase() ? 'w' : 'b';
        const pieceType = pieceCode.toLowerCase() as PieceTypeChar;
        const meshGroup = buildChessPieceGroup(pieceType, pieceColor, setSpec, pieceMats!, !isSoftwareGl);
        meshGroup.scale.setScalar(0.72);
        meshGroup.position.copy(getTraySlotWorldPos('right', idx, orient));
        trayPiecesContainer.add(meshGroup);
      });
    };

    const syncHighlights = () => {
      while (highlightsContainer.children.length > 0) {
        highlightsContainer.remove(highlightsContainer.children[0]);
      }
      const p = propsRef.current;
      if (p.mode !== 'game') return;

      const addSqOverlay = (sq: string, geo: THREE.BufferGeometry, mat: THREE.Material, yOff = 0.006) => {
        const { file, rank } = squareToCoords(sq);
        const pos = squareToWorldPos(file, rank);
        const m = new THREE.Mesh(geo, mat);
        m.rotation.x = -Math.PI / 2;
        m.position.set(pos.x, BOARD_TOP_Y + yOff, pos.z);
        highlightsContainer.add(m);
      };

      if (p.lastMove) {
        addSqOverlay(p.lastMove.from, sqFillGeo, lastMoveMat, 0.004);
        addSqOverlay(p.lastMove.to, sqFillGeo, lastMoveMat, 0.004);
      }

      if (p.checkSquare) {
        addSqOverlay(p.checkSquare, sqFillGeo, checkMat, 0.005);
      }

      if (p.hintMove) {
        addSqOverlay(p.hintMove.from, capGeo, hintMat, 0.008);
        addSqOverlay(p.hintMove.to, dotGeo, hintMat, 0.008);
      }

      if (p.selectedSquare) {
        addSqOverlay(p.selectedSquare, selGeo, selMat, 0.009);
      }

      if (p.showLegalMoves !== false && p.legalDestinations) {
        for (const dest of p.legalDestinations) {
          addSqOverlay(dest.to, dest.isCapture ? capGeo : dotGeo, dest.isCapture ? capMat : dotMat, 0.01);
        }
      }
    };

    const ARROW_HEX: Record<ArrowColorType, string> = {
      gold: '#D4AF37',
      green: '#10B981',
      blue: '#3B82F6',
      red: '#EF4444',
      purple: '#A855F7',
    };

    const clearArrows = () => {
      while (arrowsContainer.children.length > 0) {
        const child = arrowsContainer.children[0];
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
            else obj.material.dispose();
          }
        });
        arrowsContainer.remove(child);
      }
    };

    const syncArrows = () => {
      clearArrows();
      const p = propsRef.current;
      if (p.mode !== 'game' || !p.arrowOverlays || p.arrowOverlays.length === 0) return;

      for (const arrow of p.arrowOverlays) {
        if (!arrow.from || !arrow.to || arrow.from === arrow.to) continue;
        try {
          const fc = squareToCoords(arrow.from);
          const tc = squareToCoords(arrow.to);
          const fromPos = squareToWorldPos(fc.file, fc.rank);
          const toPos = squareToWorldPos(tc.file, tc.rank);
          const dx = toPos.x - fromPos.x;
          const dz = toPos.z - fromPos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.05) continue;

          const headLen = Math.min(0.42, dist * 0.35);
          const shaftLen = Math.max(0.08, dist - headLen * 0.92);
          const yLevel = BOARD_TOP_Y + 0.048;

          const group = new THREE.Group();
          group.position.set(fromPos.x, yLevel, fromPos.z);
          group.rotation.y = Math.atan2(dx, dz);

          const mat = new THREE.MeshBasicMaterial({
            color: ARROW_HEX[arrow.color] || '#D4AF37',
            transparent: true,
            opacity: arrow.opacity ?? 0.88,
            depthWrite: false,
          });

          const shaftGeo = new THREE.CylinderGeometry(0.046, 0.06, shaftLen, 10);
          shaftGeo.rotateX(Math.PI / 2);
          const shaftMesh = new THREE.Mesh(shaftGeo, mat);
          shaftMesh.position.set(0, 0, shaftLen / 2);

          const headGeo = new THREE.ConeGeometry(0.148, headLen, 12);
          headGeo.rotateX(Math.PI / 2);
          const headMesh = new THREE.Mesh(headGeo, mat.clone());
          headMesh.position.set(0, 0, shaftLen + headLen * 0.44);

          group.add(shaftMesh, headMesh);
          arrowsContainer.add(group);
        } catch {
          // Ignore malformed squares
        }
      }
    };

    const applyGraphics = () => {
      const q = propsRef.current.graphicsQuality || 'high';
      if (isSoftwareGl) {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = false;
      } else {
        const maxDpr = q === 'low' ? 1 : q === 'medium' ? 1.25 : q === 'high' ? 1.75 : 2;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
        renderer.shadowMap.enabled = q !== 'low';
      }
    };

    sceneSyncRef.current = {
      rebuildBoard: () => {
        rebuildBoard();
        if (isSoftwareGl) renderer.render(scene, camera);
      },
      rebuildTable: () => {
        rebuildTable();
        if (isSoftwareGl) renderer.render(scene, camera);
      },
      rebuildArena: () => {
        rebuildArena();
        if (isSoftwareGl) renderer.render(scene, camera);
      },
      rebuildPieces: (anim) => {
        rebuildPieces(anim);
        if (isSoftwareGl) renderer.render(scene, camera);
      },
      syncHighlights: () => {
        syncHighlights();
        if (isSoftwareGl) renderer.render(scene, camera);
      },
      syncArrows: () => {
        syncArrows();
        if (isSoftwareGl) renderer.render(scene, camera);
      },
      applyCameraFraming: (instant) => {
        applyCameraFraming(instant);
        if (isSoftwareGl) renderer.render(scene, camera);
      },
      applyGraphics: () => {
        applyGraphics();
        if (isSoftwareGl) renderer.render(scene, camera);
      },
    };

    applyGraphics();
    rebuildArena();
    rebuildTable();
    rebuildBoard();
    rebuildPieces();
    syncHighlights();
    syncArrows();
    applyCameraFraming(true);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (propsRef.current.mode === 'hero') {
        const rect = canvas.getBoundingClientRect();
        pointerParallaxX = ((ev.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
        pointerParallaxY = ((ev.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (propsRef.current.mode !== 'game' || !propsRef.current.onSquareClick) return;
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist > 10) return;

      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      // 1. Check 3D pieces on layer 0 first
      raycaster.layers.set(0);
      const pieceHits = raycaster.intersectObjects(piecesContainer.children, true);
      if (pieceHits.length > 0) {
        let node: THREE.Object3D | null = pieceHits[0].object;
        while (node && node !== piecesContainer) {
          if (typeof node.userData?.square === 'string') {
            propsRef.current.onSquareClick(node.userData.square);
            return;
          }
          node = node.parent;
        }
      }

      // 2. Fallback to board squares on layer 1
      raycaster.layers.set(1);
      const squareTargets = currentBoard?.squareMeshes || [];
      const hits = raycaster.intersectObjects(squareTargets, false);
      if (hits.length > 0) {
        const sq = hits[0].object.userData.square as string | undefined;
        if (sq) propsRef.current.onSquareClick(sq);
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (propsRef.current.mode === 'game') {
        applyCameraFraming(true);
      }
      renderer.render(scene, camera);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const _arcVec = new THREE.Vector3();

    function tick() {
      if (disposed) return;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.getElapsedTime();
      const p = propsRef.current;

      currentArena?.update(elapsed, dt);

      if (p.mode === 'hero' && !isSoftwareGl) {
        const angle = elapsed * 0.12 + pointerParallaxX * 0.22;
        const radius = 9.2;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, Math.sin(angle) * radius, 3, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, Math.cos(angle) * radius, 3, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, 5.4 + pointerParallaxY * 0.5, 3, dt);
        camera.lookAt(0, BOARD_TOP_Y + 0.2, 0);
      } else if (camTransitionActive && p.mode === 'studio') {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 6.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 6.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 6.5, dt);
        controls.target.lerp(targetCamLook, Math.min(1, dt * 6.5));
        if (camera.position.distanceTo(targetCamPos) < 0.05) {
          camTransitionActive = false;
        }
      }

      // Piece glide & lift animation
      for (let i = activeAnims.length - 1; i >= 0; i--) {
        const anim = activeAnims[i];
        anim.progress = Math.min(1, anim.progress + dt / anim.duration);
        const t = 1 - Math.pow(1 - anim.progress, 3);
        _arcVec.lerpVectors(anim.fromPos, anim.toPos, t);
        _arcVec.y += Math.sin(anim.progress * Math.PI) * 0.45;
        anim.group.position.copy(_arcVec);
        if (anim.progress >= 1) {
          anim.group.position.copy(anim.toPos);
          activeAnims.splice(i, 1);
        }
      }

      if (p.mode === 'studio') {
        controls.update();
      }
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      currentBoard?.dispose();
      currentTable?.dispose();
      currentArena?.dispose();
      clearArrows();
      pieceMats?.dispose();
      selGeo.dispose();
      dotGeo.dispose();
      capGeo.dispose();
      sqFillGeo.dispose();
      selMat.dispose();
      dotMat.dispose();
      capMat.dispose();
      lastMoveMat.dispose();
      checkMat.dispose();
      hintMat.dispose();
      envRT.dispose();
      controls.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  useEffect(() => {
    sceneSyncRef.current?.rebuildBoard();
  }, [props.boardId, props.highContrastBoard, props.showCoordinates]);

  useEffect(() => {
    sceneSyncRef.current?.rebuildTable();
  }, [props.tableId]);

  useEffect(() => {
    sceneSyncRef.current?.rebuildArena();
  }, [props.arenaId, props.graphicsQuality]);

  useEffect(() => {
    const nextFen = props.fen || INITIAL_FEN;
    const animateMove = prevFenRef.current !== nextFen && props.lastMove ? props.lastMove : undefined;
    prevFenRef.current = nextFen;
    sceneSyncRef.current?.rebuildPieces(animateMove);
  }, [props.fen, props.pieceSetId, props.playerOrientation]);

  useEffect(() => {
    sceneSyncRef.current?.syncHighlights();
  }, [
    props.mode,
    props.selectedSquare,
    props.legalDestinations,
    props.lastMove,
    props.hintMove,
    props.checkSquare,
    props.showLegalMoves,
  ]);

  useEffect(() => {
    sceneSyncRef.current?.syncArrows();
  }, [props.mode, props.arrowOverlays]);

  useEffect(() => {
    sceneSyncRef.current?.applyCameraFraming(props.mode === 'game');
  }, [props.playerOrientation, props.mode]);

  useEffect(() => {
    sceneSyncRef.current?.applyGraphics();
  }, [props.graphicsQuality]);

  if (webglFallback) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#08090D] text-[#E8D5A3]">
        <div className="text-center max-w-md px-6">
          <p className="font-display text-2xl tracking-wider text-[#D4AF37]">ROYAL CHESS</p>
          <p className="mt-2 text-sm text-[#9297A3]">
            WebGL 3D context is temporarily unavailable in this browser session.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-testid="chess-3d-viewport"
      className="w-full h-full relative select-none touch-none"
    />
  );
}
