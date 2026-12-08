import { memo, useEffect, useRef, useState } from 'react';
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
import {
  AdaptiveQualityController,
  computeMoveAnimationDurationSec,
  detectInitialAutoTier,
  normalizeGraphicsPreset,
  perfMonitor,
  resolveGraphicsTier,
  TIER_CONFIGS,
} from '../lib/perfMonitor';
import type {
  ArenaId,
  ArrowColorType,
  ArrowOverlay,
  BoardId,
  GraphicsQuality,
  PieceColor,
  PieceSetId,
  ResolvedGraphicsTier,
  TableId,
} from '../shared/chessTypes';
import { buildArenaEnvironment, type BuiltArenaResult } from './arenas';
import {
  buildChessPieceGroup,
  getCachedPieceMaterials,
  type PieceLodTier,
  type PieceMaterialBundle,
  type PieceTypeChar,
} from './pieces';
import {
  BOARD_TOP_Y,
  buildChessBoard,
  buildChessTable,
  getSquareFromWorldPoint,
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

interface PieceInstanceEntry {
  type: PieceTypeChar;
  color: PieceColor;
  group: THREE.Group;
}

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

  const portraitFactor =
    aspect < 1.15 ? Math.min(2.35, Math.max(1.0, 1.08 / Math.max(0.42, aspect))) : 1.0;

  return {
    pos: new THREE.Vector3(0, 8.35 * portraitFactor, 7.65 * sign * portraitFactor),
    target: new THREE.Vector3(0, BOARD_TOP_Y - 0.12, 0.08 * sign),
    fov: 40,
  };
}

function ChessScene3DImpl(props: ChessScene3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const propsRef = useRef(props);
  propsRef.current = props;

  const sceneSyncRef = useRef<{
    rebuildBoard: () => void;
    rebuildTable: () => void;
    rebuildArena: () => void;
    syncPieces: (animateMove?: { from: string; to: string }, forceFull?: boolean) => void;
    syncHighlights: () => void;
    syncArrows: () => void;
    applyCameraFraming: (instant?: boolean) => void;
    applyGraphics: () => void;
    syncCoordinatesVisibility: () => void;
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

    const initialAutoTier = detectInitialAutoTier({ isSoftwareGl });
    const adaptiveCtrl = new AdaptiveQualityController(initialAutoTier, 6000);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl && initialAutoTier !== 'low',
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
    renderer.shadowMap.autoUpdate = false;
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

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
    let currentResolvedTier: ResolvedGraphicsTier = initialAutoTier;
    let builtPieceSetId: PieceSetId | null = null;
    let builtPieceLod: PieceLodTier | null = null;
    let builtShadowState: boolean | null = null;
    let lastTraySignature = '';
    let lastArrowSignature = '';
    let needsShadowRefresh = true;

    const boardPieceMap = new Map<string, PieceInstanceEntry>();
    const activeAnims: ActivePieceAnim[] = [];

    // Pre-allocated Highlight Mesh Pool (zero per-click allocations!)
    const selGeo = new THREE.RingGeometry(0.32, 0.42, 24);
    const dotGeo = new THREE.CircleGeometry(0.135, 20);
    const capGeo = new THREE.RingGeometry(0.28, 0.39, 24);
    const sqFillGeo = new THREE.PlaneGeometry(SQUARE_SIZE * 0.94, SQUARE_SIZE * 0.94);

    const selMat = new THREE.MeshBasicMaterial({ color: '#D4AF37', side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    const dotMat = new THREE.MeshBasicMaterial({ color: '#82B9E6', side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
    const capMat = new THREE.MeshBasicMaterial({ color: '#EF4444', side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    const lastMoveMat = new THREE.MeshBasicMaterial({ color: '#D4AF37', side: THREE.DoubleSide, transparent: true, opacity: 0.25, depthWrite: false });
    const checkMat = new THREE.MeshBasicMaterial({ color: '#DC2626', side: THREE.DoubleSide, transparent: true, opacity: 0.58, depthWrite: false });
    const hintMat = new THREE.MeshBasicMaterial({ color: '#10B981', side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false });

    const createFlatPoolMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, yOff: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = BOARD_TOP_Y + yOff;
      m.visible = false;
      highlightsContainer.add(m);
      return m;
    };

    const lastMoveMeshA = createFlatPoolMesh(sqFillGeo, lastMoveMat, 0.004);
    const lastMoveMeshB = createFlatPoolMesh(sqFillGeo, lastMoveMat, 0.004);
    const checkSqMesh = createFlatPoolMesh(sqFillGeo, checkMat, 0.005);
    const hintFromMesh = createFlatPoolMesh(capGeo, hintMat, 0.008);
    const hintToMesh = createFlatPoolMesh(dotGeo, hintMat, 0.008);
    const selectedSqMesh = createFlatPoolMesh(selGeo, selMat, 0.009);
    const legalDotPool = Array.from({ length: 32 }, () => createFlatPoolMesh(dotGeo, dotMat, 0.01));
    const legalCapPool = Array.from({ length: 16 }, () => createFlatPoolMesh(capGeo, capMat, 0.01));

    // Shared Arrow Materials
    const ARROW_HEX: Record<ArrowColorType, string> = {
      gold: '#D4AF37',
      green: '#10B981',
      blue: '#3B82F6',
      red: '#EF4444',
      purple: '#A855F7',
    };
    const arrowMatCache = new Map<ArrowColorType, THREE.MeshBasicMaterial>();
    for (const [k, hex] of Object.entries(ARROW_HEX) as Array<[ArrowColorType, string]>) {
      arrowMatCache.set(
        k,
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        })
      );
    }

    const targetCamPos = new THREE.Vector3();
    const targetCamLook = new THREE.Vector3();
    let camTransitionActive = false;
    let controlsDragging = false;
    let pointerParallaxX = 0;
    let pointerParallaxY = 0;

    // On-demand render scheduler state
    let frameId = 0;
    let timeoutId = 0;
    let rAFPending = false;
    let pendingExtraFrames = 0;
    let disposed = false;
    let isContextLost = false;
    let lastRenderTimestampMs = 0;
    let heroTickToggle = false;

    const getActiveTierConfig = () => TIER_CONFIGS[currentResolvedTier];

    const requestRender = (frames = 1) => {
      if (disposed || isContextLost || document.hidden) return;
      pendingExtraFrames = Math.max(pendingExtraFrames, frames);
      if (rAFPending) return;
      rAFPending = true;
      if (isSoftwareGl) {
        timeoutId = window.setTimeout(() => {
          rAFPending = false;
          tick();
        }, 16);
      } else {
        frameId = requestAnimationFrame(() => {
          rAFPending = false;
          tick();
        });
      }
    };

    const syncLabelOrientation = () => {
      if (!currentBoard) return;
      currentBoard.setOrientation(propsRef.current.playerOrientation || 'w');
    };

    const applyCameraFraming = (instant = false) => {
      const p = propsRef.current;
      const isStudio = p.mode === 'studio';
      const isGame = p.mode === 'game';
      const cfg = getActiveTierConfig();

      controls.enabled = isStudio;
      controls.enableRotate = isStudio;
      controls.enableZoom = isStudio;
      controls.enablePan = false;
      controls.autoRotate = isStudio && !isSoftwareGl && !p.reducedMotion && cfg.tier !== 'low';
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
      requestRender(2);
    };

    const rebuildBoard = () => {
      const p = propsRef.current;
      const cfg = getActiveTierConfig();
      if (currentBoard) {
        boardContainer.remove(currentBoard.group);
        currentBoard.dispose();
      }
      const spec = CHESS_BOARDS.find((b) => b.id === p.boardId) || CHESS_BOARDS[0];
      currentBoard = buildChessBoard(
        spec,
        Boolean(p.highContrastBoard),
        Math.min(4, renderer.capabilities.getMaxAnisotropy()),
        !isSoftwareGl && cfg.shadowsEnabled,
        cfg
      );
      currentBoard.coordinateGroup.visible = p.showCoordinates !== false;
      boardContainer.add(currentBoard.group);
      syncLabelOrientation();
      needsShadowRefresh = true;
      requestRender(2);
    };

    const rebuildTable = () => {
      const p = propsRef.current;
      const cfg = getActiveTierConfig();
      if (currentTable) {
        tableContainer.remove(currentTable.group);
        currentTable.dispose();
      }
      const spec = CHESS_TABLES.find((t) => t.id === p.tableId) || CHESS_TABLES[0];
      currentTable = buildChessTable(
        spec,
        Math.min(4, renderer.capabilities.getMaxAnisotropy()),
        !isSoftwareGl && cfg.shadowsEnabled,
        cfg
      );
      tableContainer.add(currentTable.group);
      needsShadowRefresh = true;
      requestRender(2);
    };

    const rebuildArena = () => {
      const p = propsRef.current;
      const cfg = getActiveTierConfig();
      if (currentArena) {
        arenaContainer.remove(currentArena.group);
        currentArena.dispose();
      }
      const spec = CHESS_ARENAS.find((a) => a.id === p.arenaId) || CHESS_ARENAS[0];
      scene.background = new THREE.Color(spec.skyBottomHex);
      scene.fog = new THREE.FogExp2(spec.fogHex, 0.017);
      keyLight.color.set(spec.keyLightHex);
      keyLight.intensity = spec.keyIntensity;
      hemiLight.color.set(spec.ambientHex);
      hemiLight.groundColor.set(spec.skyBottomHex);
      rimLight.color.set(spec.rimLightHex);

      currentArena = buildArenaEnvironment(
        spec,
        cfg.particleScale,
        isSoftwareGl,
        cfg.shadowsEnabled && !isSoftwareGl
      );
      arenaContainer.add(currentArena.group);
      requestRender(2);
    };

    const rebuildTrayPieces = (fen: string) => {
      const p = propsRef.current;
      const cfg = getActiveTierConfig();
      const orient = p.playerOrientation || 'w';
      const setSpec = PIECE_SETS.find((s) => s.id === p.pieceSetId) || PIECE_SETS[0];
      const { capturedByWhite, capturedByBlack } = getCapturedPiecesFromFen(fen);
      const leftList = orient === 'w' ? capturedByWhite : capturedByBlack;
      const rightList = orient === 'w' ? capturedByBlack : capturedByWhite;

      const traySig = `${setSpec.id}|${cfg.pieceDetail}|${cfg.shadowsEnabled}|${orient}|${leftList.join('')}|${rightList.join('')}`;
      if (traySig === lastTraySignature) return;
      lastTraySignature = traySig;

      while (trayPiecesContainer.children.length > 0) {
        trayPiecesContainer.remove(trayPiecesContainer.children[0]);
      }

      if (!pieceMats) return;

      leftList.slice(0, 16).forEach((pieceCode, idx) => {
        const pieceColor: PieceColor = pieceCode === pieceCode.toUpperCase() ? 'w' : 'b';
        const pieceType = pieceCode.toLowerCase() as PieceTypeChar;
        const meshGroup = buildChessPieceGroup(
          pieceType,
          pieceColor,
          setSpec,
          pieceMats!,
          !isSoftwareGl && cfg.shadowsEnabled,
          cfg.pieceDetail,
          cfg.shadowsEnabled
        );
        meshGroup.scale.setScalar(0.72);
        meshGroup.position.copy(getTraySlotWorldPos('left', idx, orient));
        trayPiecesContainer.add(meshGroup);
      });

      rightList.slice(0, 16).forEach((pieceCode, idx) => {
        const pieceColor: PieceColor = pieceCode === pieceCode.toUpperCase() ? 'w' : 'b';
        const pieceType = pieceCode.toLowerCase() as PieceTypeChar;
        const meshGroup = buildChessPieceGroup(
          pieceType,
          pieceColor,
          setSpec,
          pieceMats!,
          !isSoftwareGl && cfg.shadowsEnabled,
          cfg.pieceDetail,
          cfg.shadowsEnabled
        );
        meshGroup.scale.setScalar(0.72);
        meshGroup.position.copy(getTraySlotWorldPos('right', idx, orient));
        trayPiecesContainer.add(meshGroup);
      });
    };

    const syncPieces = (animateMove?: { from: string; to: string }, forceFull = false) => {
      const p = propsRef.current;
      const cfg = getActiveTierConfig();
      const setSpec = PIECE_SETS.find((s) => s.id === p.pieceSetId) || PIECE_SETS[0];
      const fen = p.fen || INITIAL_FEN;
      const chess = new Chess(fen);
      const board = chess.board();
      const castShadow = !isSoftwareGl && cfg.shadowsEnabled;

      const mustRebuildAll =
        forceFull ||
        !pieceMats ||
        builtPieceSetId !== setSpec.id ||
        builtPieceLod !== cfg.pieceDetail ||
        builtShadowState !== castShadow;

      if (mustRebuildAll) {
        while (piecesContainer.children.length > 0) {
          piecesContainer.remove(piecesContainer.children[0]);
        }
        boardPieceMap.clear();
        activeAnims.length = 0;
        lastTraySignature = '';
        pieceMats = getCachedPieceMaterials(setSpec, cfg.tier, isSoftwareGl);
        builtPieceSetId = setSpec.id;
        builtPieceLod = cfg.pieceDetail;
        builtShadowState = castShadow;
      }

      // 1. Differential animation shortcut: relocate moved piece group (+ castled rook if applicable)
      let wasCaptureAnim = false;
      let wasCastleAnim = false;

      if (!mustRebuildAll && animateMove) {
        const { from, to } = animateMove;
        const movingEntry = boardPieceMap.get(from);
        const destCoords = squareToCoords(to);
        const targetCell = board[7 - destCoords.rank]?.[destCoords.file];

        if (
          movingEntry &&
          targetCell &&
          movingEntry.color === targetCell.color &&
          movingEntry.type === (targetCell.type as PieceTypeChar)
        ) {
          const capturedOnTarget = boardPieceMap.get(to);
          if (capturedOnTarget) {
            wasCaptureAnim = true;
            piecesContainer.remove(capturedOnTarget.group);
            boardPieceMap.delete(to);
          }

          boardPieceMap.delete(from);
          movingEntry.group.userData = {
            square: to,
            color: movingEntry.color,
            type: movingEntry.type,
          };
          boardPieceMap.set(to, movingEntry);

          const fromCoords = squareToCoords(from);
          const fromPos = squareToWorldPos(fromCoords.file, fromCoords.rank);
          const targetPos = squareToWorldPos(destCoords.file, destCoords.rank);

          // Handle castling rook slide concurrently
          let rookFrom: string | null = null;
          let rookTo: string | null = null;
          if (movingEntry.type === 'k' && Math.abs(destCoords.file - fromCoords.file) === 2) {
            wasCastleAnim = true;
            if (to === 'g1') { rookFrom = 'h1'; rookTo = 'f1'; }
            else if (to === 'c1') { rookFrom = 'a1'; rookTo = 'd1'; }
            else if (to === 'g8') { rookFrom = 'h8'; rookTo = 'f8'; }
            else if (to === 'c8') { rookFrom = 'a8'; rookTo = 'd8'; }
          }

          if (rookFrom && rookTo) {
            const rookEntry = boardPieceMap.get(rookFrom);
            if (rookEntry) {
              boardPieceMap.delete(rookFrom);
              rookEntry.group.userData = {
                square: rookTo,
                color: rookEntry.color,
                type: rookEntry.type,
              };
              boardPieceMap.set(rookTo, rookEntry);
              const rf = squareToCoords(rookFrom);
              const rt = squareToCoords(rookTo);
              const rFromPos = squareToWorldPos(rf.file, rf.rank);
              const rTargetPos = squareToWorldPos(rt.file, rt.rank);
              const rDur = computeMoveAnimationDurationSec(
                p.animationSpeed ?? 1.5,
                Boolean(p.reducedMotion) || isSoftwareGl,
                'castle'
              );
              if (rDur > 0) {
                rookEntry.group.position.copy(rFromPos);
                activeAnims.push({
                  group: rookEntry.group,
                  fromPos: rFromPos,
                  toPos: rTargetPos,
                  progress: 0,
                  duration: rDur,
                });
              } else {
                rookEntry.group.position.copy(rTargetPos);
              }
            }
          }

          const duration = computeMoveAnimationDurationSec(
            p.animationSpeed ?? 1.5,
            Boolean(p.reducedMotion) || isSoftwareGl,
            wasCastleAnim ? 'castle' : wasCaptureAnim ? 'capture' : 'normal'
          );

          if (duration > 0) {
            // Cancel any leftover animation on same group
            for (let i = activeAnims.length - 1; i >= 0; i--) {
              if (activeAnims[i].group === movingEntry.group) {
                activeAnims.splice(i, 1);
              }
            }
            movingEntry.group.position.copy(fromPos);
            activeAnims.push({
              group: movingEntry.group,
              fromPos,
              toPos: targetPos,
              progress: 0,
              duration,
            });
          } else {
            movingEntry.group.position.copy(targetPos);
          }
        }
      }

      // 2. Reconcile exact board diff so FEN & 3D pieces are always 100% consistent
      const desiredSquares = new Set<string>();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const sq = board[r][c];
          if (!sq) continue;
          const squareName = coordsToSquare(c, 7 - r);
          desiredSquares.add(squareName);

          const existing = boardPieceMap.get(squareName);
          if (existing && existing.type === sq.type && existing.color === sq.color) {
            continue;
          }

          if (existing) {
            piecesContainer.remove(existing.group);
            boardPieceMap.delete(squareName);
          }

          const group = buildChessPieceGroup(
            sq.type as PieceTypeChar,
            sq.color,
            setSpec,
            pieceMats!,
            castShadow,
            cfg.pieceDetail,
            cfg.shadowsEnabled
          );
          const { file, rank } = squareToCoords(squareName);
          const targetPos = squareToWorldPos(file, rank);
          group.position.copy(targetPos);
          group.userData = { square: squareName, color: sq.color, type: sq.type };
          piecesContainer.add(group);
          boardPieceMap.set(squareName, { type: sq.type as PieceTypeChar, color: sq.color, group });

          // Handle promotion animation smoothly on destination square
          if (
            !mustRebuildAll &&
            animateMove &&
            animateMove.to === squareName &&
            !p.reducedMotion &&
            !isSoftwareGl
          ) {
            const fromCoords = squareToCoords(animateMove.from);
            const fromPos = squareToWorldPos(fromCoords.file, fromCoords.rank);
            const duration = computeMoveAnimationDurationSec(
              p.animationSpeed ?? 1.5,
              false,
              'capture'
            );
            if (duration > 0) {
              group.position.copy(fromPos);
              activeAnims.push({
                group,
                fromPos,
                toPos: targetPos,
                progress: 0,
                duration,
              });
            }
          }
        }
      }

      for (const [sqName, entry] of boardPieceMap.entries()) {
        if (!desiredSquares.has(sqName)) {
          piecesContainer.remove(entry.group);
          boardPieceMap.delete(sqName);
        }
      }

      rebuildTrayPieces(fen);
      needsShadowRefresh = true;
      requestRender(2);
    };

    const positionFlatMesh = (mesh: THREE.Mesh, sq: string, yOff: number) => {
      const { file, rank } = squareToCoords(sq);
      const pos = squareToWorldPos(file, rank);
      mesh.position.set(pos.x, BOARD_TOP_Y + yOff, pos.z);
      mesh.visible = true;
    };

    const syncHighlights = () => {
      lastMoveMeshA.visible = false;
      lastMoveMeshB.visible = false;
      checkSqMesh.visible = false;
      hintFromMesh.visible = false;
      hintToMesh.visible = false;
      selectedSqMesh.visible = false;
      for (const m of legalDotPool) m.visible = false;
      for (const m of legalCapPool) m.visible = false;

      const p = propsRef.current;
      if (p.mode !== 'game') {
        requestRender(1);
        return;
      }

      if (p.lastMove) {
        positionFlatMesh(lastMoveMeshA, p.lastMove.from, 0.004);
        positionFlatMesh(lastMoveMeshB, p.lastMove.to, 0.004);
      }

      if (p.checkSquare) {
        positionFlatMesh(checkSqMesh, p.checkSquare, 0.005);
      }

      if (p.hintMove) {
        positionFlatMesh(hintFromMesh, p.hintMove.from, 0.008);
        positionFlatMesh(hintToMesh, p.hintMove.to, 0.008);
      }

      if (p.selectedSquare) {
        positionFlatMesh(selectedSqMesh, p.selectedSquare, 0.009);
      }

      if (p.showLegalMoves !== false && p.legalDestinations) {
        let dotIdx = 0;
        let capIdx = 0;
        for (const dest of p.legalDestinations) {
          if (dest.isCapture) {
            if (capIdx < legalCapPool.length) {
              positionFlatMesh(legalCapPool[capIdx++], dest.to, 0.01);
            }
          } else if (dotIdx < legalDotPool.length) {
            positionFlatMesh(legalDotPool[dotIdx++], dest.to, 0.01);
          }
        }
      }

      requestRender(1);
    };

    const clearArrows = () => {
      while (arrowsContainer.children.length > 0) {
        const child = arrowsContainer.children[0];
        child.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
          }
        });
        arrowsContainer.remove(child);
      }
    };

    const syncArrows = () => {
      const p = propsRef.current;
      if (p.mode !== 'game' || !p.arrowOverlays || p.arrowOverlays.length === 0) {
        if (lastArrowSignature !== '') {
          clearArrows();
          lastArrowSignature = '';
          requestRender(1);
        }
        return;
      }

      const sig = p.arrowOverlays
        .map((a) => `${a.from}-${a.to}-${a.color}-${a.opacity ?? 0.88}`)
        .join('|');
      if (sig === lastArrowSignature) return;
      lastArrowSignature = sig;

      clearArrows();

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

          const mat = arrowMatCache.get(arrow.color) ?? arrowMatCache.get('gold')!;

          const shaftGeo = new THREE.CylinderGeometry(0.046, 0.06, shaftLen, 10);
          shaftGeo.rotateX(Math.PI / 2);
          const shaftMesh = new THREE.Mesh(shaftGeo, mat);
          shaftMesh.position.set(0, 0, shaftLen / 2);

          const headGeo = new THREE.ConeGeometry(0.148, headLen, 12);
          headGeo.rotateX(Math.PI / 2);
          const headMesh = new THREE.Mesh(headGeo, mat);
          headMesh.position.set(0, 0, shaftLen + headLen * 0.44);

          group.add(shaftMesh, headMesh);
          arrowsContainer.add(group);
        } catch {
          // Ignore malformed squares
        }
      }
      requestRender(1);
    };

    const applyTierSettings = (nextTier: ResolvedGraphicsTier, forceSceneRebuild = false) => {
      const prevCfg = getActiveTierConfig();
      const tierChanged = nextTier !== currentResolvedTier;
      currentResolvedTier = nextTier;
      const cfg = TIER_CONFIGS[nextTier];
      const preset = normalizeGraphicsPreset(propsRef.current.graphicsQuality);
      perfMonitor.setGraphicsState(preset, nextTier);

      if (isSoftwareGl) {
        renderer.setPixelRatio(1);
        renderer.shadowMap.enabled = false;
        keyLight.castShadow = false;
      } else {
        const dpr = Math.min(window.devicePixelRatio || 1, cfg.maxDpr);
        renderer.setPixelRatio(dpr);
        renderer.shadowMap.enabled = cfg.shadowsEnabled;
        keyLight.castShadow = cfg.shadowsEnabled;

        if (cfg.shadowsEnabled && cfg.shadowMapSize > 0 && keyLight.shadow.mapSize.width !== cfg.shadowMapSize) {
          keyLight.shadow.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
          keyLight.shadow.map?.dispose();
          keyLight.shadow.map = null;
          needsShadowRefresh = true;
        }
      }

      controls.autoRotate =
        propsRef.current.mode === 'studio' &&
        !isSoftwareGl &&
        !propsRef.current.reducedMotion &&
        cfg.tier !== 'low';

      if (forceSceneRebuild || (tierChanged && prevCfg.pieceDetail !== cfg.pieceDetail)) {
        syncPieces(undefined, true);
      }
      if (forceSceneRebuild || (tierChanged && prevCfg.shadowsEnabled !== cfg.shadowsEnabled)) {
        rebuildBoard();
        rebuildTable();
      }
      if (forceSceneRebuild || (tierChanged && prevCfg.particleScale !== cfg.particleScale)) {
        rebuildArena();
      }

      needsShadowRefresh = true;
      requestRender(2);
    };

    const applyGraphics = () => {
      const preset = normalizeGraphicsPreset(propsRef.current.graphicsQuality);
      const nextTier = resolveGraphicsTier(preset, adaptiveCtrl.getCurrentTier(), isSoftwareGl);
      applyTierSettings(nextTier, false);
    };

    sceneSyncRef.current = {
      rebuildBoard,
      rebuildTable,
      rebuildArena,
      syncPieces,
      syncHighlights,
      syncArrows,
      applyCameraFraming,
      applyGraphics,
      syncCoordinatesVisibility: () => {
        if (currentBoard) {
          currentBoard.coordinateGroup.visible = propsRef.current.showCoordinates !== false;
          requestRender(1);
        }
      },
    };

    applyGraphics();
    rebuildArena();
    rebuildTable();
    rebuildBoard();
    syncPieces(undefined, true);
    syncHighlights();
    syncArrows();
    applyCameraFraming(true);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD_TOP_Y);
    const planeHit = new THREE.Vector3();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (propsRef.current.mode === 'hero' && !propsRef.current.reducedMotion) {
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

      // 1. Check elevated 3D piece meshes (at most 32 pieces * 2 merged meshes)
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

      // 2. O(1) mathematical board-plane intersection (zero 64-square raycast!)
      if (raycaster.ray.intersectPlane(boardPlane, planeHit)) {
        const sq = getSquareFromWorldPoint(planeHit.x, planeHit.z);
        if (sq) {
          propsRef.current.onSquareClick(sq);
        }
      }
    };

    const onControlsStart = () => {
      controlsDragging = true;
      requestRender(2);
    };
    const onControlsEnd = () => {
      controlsDragging = false;
      requestRender(2);
    };
    const onControlsChange = () => {
      requestRender(1);
    };

    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('end', onControlsEnd);
    controls.addEventListener('change', onControlsChange);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      rAFPending = false;
      setWebglFallback(true);
    };
    const onContextRestored = () => {
      isContextLost = false;
      setWebglFallback(false);
      needsShadowRefresh = true;
      requestRender(2);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (propsRef.current.mode === 'game') {
        applyCameraFraming(true);
      }
      requestRender(2);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    const clock = new THREE.Clock();
    const onVisibilityChange = () => {
      if (document.hidden) {
        cancelAnimationFrame(frameId);
        clearTimeout(timeoutId);
        rAFPending = false;
      } else {
        clock.getDelta();
        lastRenderTimestampMs = performance.now();
        requestRender(2);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const _arcVec = new THREE.Vector3();

    function tick() {
      if (disposed || isContextLost || document.hidden) return;
      const frameStartPerf = performance.now();
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.getElapsedTime();
      const p = propsRef.current;
      const cfg = getActiveTierConfig();

      if (p.mode === 'hero' && !isSoftwareGl && !p.reducedMotion) {
        heroTickToggle = !heroTickToggle;
        if (cfg.tier !== 'low' || heroTickToggle) {
          currentArena?.update(elapsed, dt);
          const angle = elapsed * 0.12 + pointerParallaxX * 0.22;
          const radius = 9.2;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, Math.sin(angle) * radius, 3, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, Math.cos(angle) * radius, 3, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, 5.4 + pointerParallaxY * 0.5, 3, dt);
          camera.lookAt(0, BOARD_TOP_Y + 0.2, 0);
        }
      } else if (camTransitionActive && p.mode === 'studio') {
        currentArena?.update(elapsed, dt);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCamPos.x, 6.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCamPos.y, 6.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamPos.z, 6.5, dt);
        controls.target.lerp(targetCamLook, Math.min(1, dt * 6.5));
        if (camera.position.distanceTo(targetCamPos) < 0.05) {
          camTransitionActive = false;
        }
      }

      // Piece glide & lift animation
      let animatingPieces = activeAnims.length > 0;
      for (let i = activeAnims.length - 1; i >= 0; i--) {
        const anim = activeAnims[i];
        anim.progress = Math.min(1, anim.progress + dt / anim.duration);
        const t = 1 - Math.pow(1 - anim.progress, 3);
        _arcVec.lerpVectors(anim.fromPos, anim.toPos, t);
        _arcVec.y += Math.sin(anim.progress * Math.PI) * 0.42;
        anim.group.position.copy(_arcVec);
        if (anim.progress >= 1) {
          anim.group.position.copy(anim.toPos);
          activeAnims.splice(i, 1);
        }
      }
      if (animatingPieces) {
        needsShadowRefresh = true;
      }

      let studioMoving = false;
      if (p.mode === 'studio') {
        studioMoving = controls.update() || controls.autoRotate || camTransitionActive || controlsDragging;
      }

      if (renderer.shadowMap.enabled && needsShadowRefresh) {
        renderer.shadowMap.needsUpdate = true;
        needsShadowRefresh = false;
      }

      renderer.render(scene, camera);
      const frameEndPerf = performance.now();

      // Record truthful active frame time (ignore multi-second idle pauses between static renders)
      const cadenceDelta = lastRenderTimestampMs > 0 ? frameStartPerf - lastRenderTimestampMs : 16.7;
      lastRenderTimestampMs = frameStartPerf;
      const effectiveFrameMs =
        cadenceDelta < 120 ? Math.max(frameEndPerf - frameStartPerf, cadenceDelta) : Math.max(1, frameEndPerf - frameStartPerf);

      const { p95Ms, sampleCount } = perfMonitor.recordFrame(
        effectiveFrameMs,
        {
          calls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
          dpr: renderer.getPixelRatio(),
        },
        normalizeGraphicsPreset(p.graphicsQuality),
        currentResolvedTier
      );

      if (normalizeGraphicsPreset(p.graphicsQuality) === 'auto' && !isSoftwareGl) {
        const adapted = adaptiveCtrl.evaluateSample(p95Ms, sampleCount, Date.now(), isSoftwareGl);
        if (adapted && adapted !== currentResolvedTier) {
          applyTierSettings(adapted, false);
        }
      }

      if (pendingExtraFrames > 0) {
        pendingExtraFrames -= 1;
      }

      // On-demand continuation decision: static game boards stop at 0 idle draw calls!
      const shouldContinueHero = p.mode === 'hero' && !isSoftwareGl && !p.reducedMotion;
      const shouldContinueStudio = p.mode === 'studio' && !isSoftwareGl && studioMoving;
      const shouldContinueAnims = activeAnims.length > 0 || camTransitionActive || pendingExtraFrames > 0;

      if (shouldContinueHero || shouldContinueStudio || shouldContinueAnims) {
        requestRender(1);
      }
    }

    // Initial render
    requestRender(2);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      controls.removeEventListener('change', onControlsChange);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      currentBoard?.dispose();
      currentTable?.dispose();
      currentArena?.dispose();
      clearArrows();
      for (const m of arrowMatCache.values()) m.dispose();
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
  }, [props.boardId, props.highContrastBoard]);

  useEffect(() => {
    sceneSyncRef.current?.syncCoordinatesVisibility();
  }, [props.showCoordinates]);

  useEffect(() => {
    sceneSyncRef.current?.rebuildTable();
  }, [props.tableId]);

  useEffect(() => {
    sceneSyncRef.current?.rebuildArena();
  }, [props.arenaId]);

  useEffect(() => {
    const nextFen = props.fen || INITIAL_FEN;
    const animateMove = prevFenRef.current !== nextFen && props.lastMove ? props.lastMove : undefined;
    prevFenRef.current = nextFen;
    sceneSyncRef.current?.syncPieces(animateMove, false);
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

export const ChessScene3D = memo(ChessScene3DImpl);
