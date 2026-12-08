import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Bot,
  Camera,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Crosshair,
  Eye,
  Flag,
  GitBranch,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Scan,
  Shield,
  Sliders,
  Sparkles,
  Square as StopIcon,
  Swords,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { getAccessToken } from '../lib/supabase';
import { stockfishService } from '../lib/stockfishService';
import {
  DEFAULT_CORNERS,
  fenToRows,
  LiveBoardTracker,
  type NormalizedCorner,
  parsePgnToPosition,
  rowsToFen,
  type VisionPieceCode,
  warpBoardCanvas,
} from '../lib/visionPipeline';
import { voiceAssistant } from '../lib/voiceAssistant';
import { saveAiProSettings } from '../services/supabaseService';
import { AI_PRO_LEVELS, ENDGAME_DRILLS, VERIFIED_OPENINGS } from '../shared/catalog';
import { INITIAL_FEN } from '../shared/chessRules';
import type {
  AiProGuidanceLevel,
  AiProLevelId,
  AiProModuleTab,
  AiProOperationMode,
  AiProPacing,
  ArrowOverlay,
  OpponentThreatReport,
  PieceColor,
  StrategicProfile,
} from '../shared/chessTypes';
import {
  analyzeEndgamePosition,
  analyzePositionalMetrics,
  detectTacticalPatterns,
  identifyOpening,
  validateFenStrict,
} from '../shared/tacticsAndPositional';
import { useGameStore } from '../store/useGameStore';

interface AiProPanelProps {
  isPermitted: boolean;
  blockedReason?: string;
  onRunAnalysis: (fenOverride?: string) => void;
}

interface TablebaseLookupState {
  available: boolean;
  category?: string;
  wdl?: number;
  dtm?: number | null;
  dtz?: number | null;
  bestMoveSan?: string;
  bestMoveUci?: string;
  note?: string;
}

const PIECE_UNICODE: Record<string, string> = {
  wP: '♙',
  wN: '♘',
  wB: '♗',
  wR: '♖',
  wQ: '♕',
  wK: '♔',
  bP: '♟',
  bN: '♞',
  bB: '♝',
  bR: '♜',
  bQ: '♛',
  bK: '♚',
  P: '♙',
  N: '♘',
  B: '♗',
  R: '♖',
  Q: '♕',
  K: '♔',
  p: '♟',
  n: '♞',
  b: '♝',
  r: '♜',
  q: '♛',
  k: '♚',
};

const TABS: Array<{ id: AiProModuleTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'best_move', label: 'Best Move', icon: Crosshair },
  { id: 'mate_hunter', label: 'Mate Hunter', icon: Swords },
  { id: 'opponent', label: 'Opponent', icon: AlertTriangle },
  { id: 'simulator', label: 'Simulator', icon: GitBranch },
  { id: 'vision', label: 'AI Vision', icon: Camera },
  { id: 'evaluation', label: 'Position', icon: Layers },
  { id: 'openings', label: 'Openings', icon: BookOpen },
  { id: 'endgame', label: 'Endgame', icon: Flag },
  { id: 'settings', label: 'Settings', icon: Sliders },
];

const OPERATION_MODES: Array<{ id: AiProOperationMode; label: string; desc: string }> = [
  { id: 'analysis_only', label: 'Analysis Only', desc: 'Silent evaluation without board arrows' },
  { id: 'smart_assist', label: 'Smart Assist', desc: 'Visual move arrows & tactical coaching' },
  { id: 'mate_hunter', label: 'Mate Hunter', desc: 'Forced checkmate radar & sequence player' },
  { id: 'autonomous_play', label: 'Autonomous Play', desc: 'Engine executes moves on board' },
];

const STRATEGIC_PROFILES: Array<{ id: StrategicProfile; label: string }> = [
  { id: 'maximum_strength', label: 'Maximum Strength (Pure Top Line)' },
  { id: 'tactical_dominator', label: 'Tactical Dominator' },
  { id: 'positional_master', label: 'Positional Master' },
  { id: 'defensive_specialist', label: 'Defensive Specialist' },
  { id: 'aggressive_attacker', label: 'Aggressive Attacker' },
  { id: 'endgame_expert', label: 'Endgame Expert' },
];

function MiniBoard2D({
  fen,
  selectedSq,
  highlightSquares = [],
  uncertainSquares = [],
  flipped = false,
  onSquareClick,
}: {
  fen: string;
  selectedSq?: string | null;
  highlightSquares?: string[];
  uncertainSquares?: string[];
  flipped?: boolean;
  onSquareClick?: (sq: string, rIdx: number, cIdx: number) => void;
}) {
  const rows = useMemo(() => fenToRows(fen), [fen]);
  const rankIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const fileIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="aspect-square w-full max-w-[300px] mx-auto rounded-xl overflow-hidden border border-[#D4AF37]/40 grid grid-cols-8 select-none">
      {rankIndices.map((r) =>
        fileIndices.map((c) => {
          const sq = `${String.fromCharCode(97 + c)}${8 - r}`;
          const code = rows[r][c];
          const isLight = (r + c) % 2 === 0;
          const isSel = selectedSq === sq;
          const isHl = highlightSquares.includes(sq);
          const isUnc = uncertainSquares.includes(sq);
          return (
            <button
              key={sq}
              type="button"
              onClick={() => onSquareClick?.(sq, r, c)}
              className={`aspect-square flex items-center justify-center text-lg sm:text-xl leading-none relative cursor-pointer transition-colors ${
                isSel
                  ? 'bg-[#D4AF37]/70'
                  : isUnc
                    ? 'bg-red-500/50'
                    : isHl
                      ? 'bg-emerald-500/35'
                      : isLight
                        ? 'bg-[#EAE3D2] text-[#141720]'
                        : 'bg-[#2A3342] text-[#F4F4F5]'
              }`}
              title={sq}
            >
              <span
                className={
                  code.startsWith('w')
                    ? 'text-[#FFFFFF] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                    : 'text-[#0B0D14] drop-shadow-[0_1px_1px_rgba(255,255,255,0.4)]'
                }
              >
                {code !== 'empty' ? PIECE_UNICODE[code] || '' : ''}
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}

export function AiProPanel({ isPermitted, blockedReason, onRunAnalysis }: AiProPanelProps) {
  const {
    uid,
    activeGame,
    aiProUnlocked,
    aiProToken,
    aiProExpiresAtMs,
    aiProPanelOpen,
    aiProPanelLayout,
    aiProActiveTab,
    aiProSettings,
    aiProAnalysis,
    aiProAnalyzing,
    aiProManualFen,
    aiProAutonomous,
    setAiProPanelOpen,
    setAiProPanelLayout,
    setAiProActiveTab,
    setAiProSettings,
    setAiProManualFen,
    setAiProArrowOverlays,
    setAiProAutonomous,
    clearAiProSession,
    showToast,
  } = useGameStore();

  const currentFen = aiProManualFen || activeGame?.fen || INITIAL_FEN;

  // Mate Hunter step state
  const [mateStepIdx, setMateStepIdx] = useState(0);
  const [mateAutoPlay, setMateAutoPlay] = useState(false);

  // Best Move explanation state
  const [explanations, setExplanations] = useState<Record<string, string>>({});
  const [explainingKey, setExplainingKey] = useState<string | null>(null);

  // Opponent intelligence state
  const [threatReport, setThreatReport] = useState<OpponentThreatReport | null>(null);
  const [loadingThreats, setLoadingThreats] = useState(false);

  // Simulator state
  const [simHistory, setSimHistory] = useState<string[]>([currentFen]);
  const [simIdx, setSimIdx] = useState(0);
  const [simSelectedSq, setSimSelectedSq] = useState<string | null>(null);
  const [simFlipped, setSimFlipped] = useState(false);
  const [savedBranches, setSavedBranches] = useState<
    Array<{ id: string; label: string; fen: string; evalText: string }>
  >([]);

  // Vision state
  const [visionTurn, setVisionTurn] = useState<PieceColor>('w');
  const [visionRows, setVisionRows] = useState<VisionPieceCode[][]>(() => fenToRows(currentFen));
  const [visionBrush, setVisionBrush] = useState<VisionPieceCode>('wQ');
  const [visionUncertain, setVisionUncertain] = useState<string[]>([]);
  const [visionConfidence, setVisionConfidence] = useState<number | null>(null);
  const [visionLoading, setVisionLoading] = useState(false);
  const [visionFenInput, setVisionFenInput] = useState(currentFen);
  const [visionPgnInput, setVisionPgnInput] = useState('');
  const [corners, setCorners] = useState<
    [NormalizedCorner, NormalizedCorner, NormalizedCorner, NormalizedCorner]
  >(DEFAULT_CORNERS);
  const [activeCornerIdx, setActiveCornerIdx] = useState<number | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [rearCamera, setRearCamera] = useState(true);
  const [liveTracking, setLiveTracking] = useState(false);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [warpedPreviewUrl, setWarpedPreviewUrl] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef(new LiveBoardTracker());

  // Openings & Endgame
  const [openingSearch, setOpeningSearch] = useState('');
  const [tablebaseData, setTablebaseData] = useState<TablebaseLookupState | null>(null);
  const [loadingTb, setLoadingTb] = useState(false);

  // Sync Simulator when live game FEN advances
  useEffect(() => {
    setSimHistory([currentFen]);
    setSimIdx(0);
    setSimSelectedSq(null);
  }, [currentFen]);

  // Mate sequence playback timer
  useEffect(() => {
    if (!mateAutoPlay || !aiProAnalysis?.mateSequence.found) return;
    const total = aiProAnalysis.mateSequence.lines.length;
    if (total === 0) return;
    const id = window.setInterval(() => {
      setMateStepIdx((prev) => {
        if (prev >= total) {
          setMateAutoPlay(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1100);
    return () => window.clearInterval(id);
  }, [mateAutoPlay, aiProAnalysis?.mateSequence]);

  // Camera stream cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  // Live Physical Board Tracking loop
  useEffect(() => {
    if (!liveTracking || !cameraActive || !videoRef.current) return;
    const id = window.setInterval(() => {
      if (!videoRef.current || videoRef.current.readyState < 2) return;
      const warped = warpBoardCanvas(videoRef.current, corners, 384);
      const res = trackerRef.current.processFrame(warped, currentFen);
      if (res.detectedMoveSan && res.nextFen) {
        setVisionRows(fenToRows(res.nextFen));
        setAiProManualFen(res.nextFen);
        onRunAnalysis(res.nextFen);
        showToast(`Live Vision Tracked Move: ${res.detectedMoveSan}`, 'success');
      }
    }, 950);
    return () => window.clearInterval(id);
  }, [liveTracking, cameraActive, corners, currentFen, onRunAnalysis, setAiProManualFen, showToast]);

  const tacticalPatterns = useMemo(() => detectTacticalPatterns(currentFen), [currentFen]);
  const positionalMetrics = useMemo(() => {
    const valid = validateFenStrict(currentFen).valid;
    const turn: PieceColor = valid ? (new Chess(currentFen).turn() as PieceColor) : 'w';
    return analyzePositionalMetrics(currentFen, turn);
  }, [currentFen]);

  const detectedOpening = useMemo(
    () => identifyOpening((activeGame?.moves || []).map((m) => m.san)),
    [activeGame?.moves]
  );

  const endgameAnalysis = useMemo(() => analyzeEndgamePosition(currentFen), [currentFen]);

  if (!aiProUnlocked || !aiProPanelOpen) return null;

  const simFen = simHistory[simIdx] || currentFen;
  const visionFen = rowsToFen(visionRows, visionTurn);

  const matePreviewFen = (() => {
    const seq = aiProAnalysis?.mateSequence;
    if (!seq || !seq.found || mateStepIdx <= 0) return currentFen;
    return seq.lines[Math.min(mateStepIdx - 1, seq.lines.length - 1)]?.fen || currentFen;
  })();

  const handleApplyLevel = (lvlId: AiProLevelId) => {
    const spec = AI_PRO_LEVELS.find((l) => l.id === lvlId) || AI_PRO_LEVELS[1];
    setAiProSettings({
      level: lvlId,
      multiPv: spec.multiPv,
      customDepth: spec.targetDepth,
      customTimeMs: spec.maxTimeMs,
    });
  };

  const handleSelectOperationMode = (mode: AiProOperationMode) => {
    setAiProSettings({ operationMode: mode });
    if (mode !== 'autonomous_play' && aiProAutonomous.active) {
      setAiProAutonomous({ active: false, paused: false, busy: false });
    }
    if (mode === 'mate_hunter') {
      setAiProActiveTab('mate_hunter');
      setAiProSettings({ showPurpleArrow: true });
    }
  };

  const handleExplainCandidate = async (candIdx: number, mode: 'quick' | 'gm') => {
    const cand = aiProAnalysis?.candidates[candIdx];
    if (!cand) return;
    const key = `${cand.uci}_${mode}_${aiProSettings.explanationLanguage}`;
    setExplainingKey(key);
    const res = await stockfishService.fetchExplanation({
      fen: currentFen,
      candidate: cand,
      lang: aiProSettings.explanationLanguage,
      mode,
      aiProToken,
    });
    setExplanations((prev) => ({ ...prev, [key]: res.explanation }));
    setExplainingKey(null);
  };

  const handleSimSquareClick = (sq: string) => {
    if (!validateFenStrict(simFen).valid) return;
    const chess = new Chess(simFen);
    if (simSelectedSq) {
      try {
        const move = chess.move({ from: simSelectedSq, to: sq, promotion: 'q' });
        if (move) {
          const next = [...simHistory.slice(0, simIdx + 1), chess.fen()];
          setSimHistory(next);
          setSimIdx(next.length - 1);
          setSimSelectedSq(null);
          return;
        }
      } catch {
        // Fall through to select piece
      }
    }
    const piece = chess.get(sq as Square);
    if (piece && piece.color === chess.turn()) {
      setSimSelectedSq(simSelectedSq === sq ? null : sq);
    } else {
      setSimSelectedSq(null);
    }
  };

  const startCamera = async (useRear = rearCamera) => {
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: useRear ? 'environment' : 'user', width: { ideal: 1280 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      showToast('Camera permission denied or unavailable.', 'error');
    }
  };

  const stopCamera = () => {
    setLiveTracking(false);
    setCameraActive(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const handleWarpAndScanVision = async () => {
    let dataUrl = '';
    if (cameraActive && videoRef.current && videoRef.current.readyState >= 2) {
      const warped = warpBoardCanvas(videoRef.current, corners, 512);
      dataUrl = warped.toDataURL('image/jpeg', 0.88);
      setWarpedPreviewUrl(dataUrl);
    } else if (sourcePreviewUrl) {
      const img = new Image();
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error('Image load failed'));
        img.src = sourcePreviewUrl;
      });
      const warped = warpBoardCanvas(img, corners, 512);
      dataUrl = warped.toDataURL('image/jpeg', 0.88);
      setWarpedPreviewUrl(dataUrl);
    } else {
      showToast('Open camera or upload a chessboard photo first.', 'info');
      return;
    }

    if (!aiProToken) {
      showToast('Unlocked AI PRO session required.', 'error');
      return;
    }

    setVisionLoading(true);
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/ai-pro/vision', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-AI-Pro-Token': aiProToken,
        },
        body: JSON.stringify({ imageDataUrl: dataUrl, turn: visionTurn }),
      });
      const data = (await res.json()) as {
        rows?: VisionPieceCode[][];
        fen?: string;
        uncertainSquares?: string[];
        confidence?: number;
        error?: string;
      };
      if (!res.ok || !data.rows) {
        showToast(data.error || 'Vision scan failed.', 'error');
        return;
      }
      setVisionRows(data.rows);
      setVisionUncertain(data.uncertainSquares || []);
      setVisionConfidence(typeof data.confidence === 'number' ? data.confidence : 0.8);
      if (data.fen) setVisionFenInput(data.fen);
      showToast('Chessboard position scanned. Verify any highlighted squares.', 'success');
    } catch {
      showToast('Network error during Vision scan.', 'error');
    } finally {
      setVisionLoading(false);
    }
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeCornerIdx === null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const y = Math.max(0.02, Math.min(0.98, (e.clientY - rect.top) / Math.max(1, rect.height)));
    setCorners((prev) => {
      const next = [...prev] as [NormalizedCorner, NormalizedCorner, NormalizedCorner, NormalizedCorner];
      next[activeCornerIdx] = { x, y };
      return next;
    });
  };

  const handleLockNow = async () => {
    if (aiProToken) {
      try {
        const token = await getAccessToken();
        await fetch('/api/ai-pro/lock', {
          method: 'POST',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'X-AI-Pro-Token': aiProToken,
          },
        });
      } catch {
        // Ignore network errors on lock
      }
    }
    voiceAssistant.stop();
    stockfishService.stopCurrent();
    clearAiProSession();
    showToast('ROYAL CHESS AI PRO session locked.', 'info');
  };

  const containerClasses =
    aiProPanelLayout === 'fullscreen'
      ? 'fixed inset-3 z-40'
      : aiProPanelLayout === 'floating'
        ? 'fixed bottom-4 right-4 z-40 w-[min(95vw,560px)] h-[min(84vh,680px)]'
        : 'fixed top-16 right-3 bottom-3 z-40 w-[min(96vw,540px)]';

  const remainingMin = aiProExpiresAtMs
    ? Math.max(0, Math.ceil((aiProExpiresAtMs - Date.now()) / 60_000))
    : 30;

  return (
    <aside
      aria-label="ROYAL INTELLIGENCE CORE V8.1"
      className={`${containerClasses} rc-surface-panel rc-ai-scanner rounded-2xl border border-[#D4AF37]/50 flex flex-col overflow-hidden shadow-2xl`}
    >
      {/* Workstation Header */}
      <header className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#0A0C12]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
            <Cpu className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xs sm:text-sm font-bold tracking-[0.12em] text-[#E8D5A3] truncate">
                ROYAL CHESS AI PRO
              </h2>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                NNUE V8
              </span>
            </div>
            <p className="text-[10px] text-[#9297A3] truncate">ROYAL INTELLIGENCE CORE V8.1</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setAiProPanelLayout(aiProPanelLayout === 'fullscreen' ? 'docked' : 'fullscreen')
            }
            aria-label="Toggle workstation size"
            className="rc-btn-neu p-1.5 rounded-lg text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
          >
            {aiProPanelLayout === 'fullscreen' ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => void handleLockNow()}
            aria-label="Lock AI PRO"
            className="rc-btn-neu px-2 py-1.5 rounded-lg text-[11px] text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Lock Session Immediately"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock</span>
          </button>
          <button
            type="button"
            onClick={() => setAiProPanelOpen(false)}
            aria-label="Minimize AI PRO"
            className="rc-btn-neu p-1.5 rounded-lg text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Engine Status & Level Control Strip */}
      <div className="px-4 py-2 border-b border-white/10 bg-[#08090D]/90 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 font-mono tabular-nums text-[#9297A3]">
          <span className={aiProAnalyzing ? 'text-emerald-400 font-semibold' : 'text-[#D4AF37]'}>
            {aiProAnalyzing ? 'ANALYZING' : 'READY'}
          </span>
          <span>·</span>
          <span>D{aiProAnalysis?.achievedDepth ?? 0}</span>
          <span>·</span>
          <span>{((aiProAnalysis?.nodes ?? 0) / 1000).toFixed(0)}kN</span>
          <span>·</span>
          <span>{aiProAnalysis?.elapsedMs ?? 0}ms</span>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            aria-label="AI PRO Engine Level"
            value={aiProSettings.level}
            onChange={(e) => handleApplyLevel(Number(e.target.value) as AiProLevelId)}
            className="bg-[#10131C] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-[#E8D5A3] focus:outline-none"
          >
            {AI_PRO_LEVELS.map((lvl) => (
              <option key={lvl.id} value={lvl.id}>
                {lvl.code}: {lvl.name}
              </option>
            ))}
          </select>

          {aiProAnalyzing ? (
            <button
              type="button"
              onClick={() => stockfishService.stopCurrent()}
              className="rc-btn-neu px-2.5 py-1 rounded-lg text-[11px] text-amber-300 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <StopIcon className="w-3 h-3" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!isPermitted}
              onClick={() => onRunAnalysis()}
              className="rc-btn-gold px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="w-3 h-3" />
              <span>Analyze</span>
            </button>
          )}
        </div>
      </div>

      {/* Fair Play Guard Banner */}
      {!isPermitted ? (
        <div className="p-6 text-center space-y-3 my-auto">
          <Shield className="w-10 h-10 text-amber-400 mx-auto" />
          <h3 className="font-display text-base font-semibold text-[#F4F4F5]">
            Fair Play Guard Active
          </h3>
          <p className="text-xs text-[#9297A3] max-w-sm mx-auto leading-relaxed">
            {blockedReason ||
              'Live Stockfish recommendations and autonomous play are disabled during standard human-vs-human matches. Use AI PRO in Practice vs Computer, Local 2-Player, Training Mode, Studio, Completed Match Review, or mutually consented AI-Assisted rooms.'}
          </p>
        </div>
      ) : (
        <>
          {/* 10-Module Scrollable Tab Rail */}
          <div className="px-2 py-2 border-b border-white/10 flex items-center gap-1 overflow-x-auto shrink-0 bg-[#0A0C12]">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const active = aiProActiveTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAiProActiveTab(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#D4AF37] text-[#08090D]'
                      : 'text-[#9297A3] hover:text-[#F4F4F5] hover:bg-white/5'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Active Tab Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
            {/* TAB 1: OVERVIEW + OPERATION MODES */}
            {aiProActiveTab === 'overview' && (
              <div className="space-y-4">
                {aiProManualFen && (
                  <div className="rc-neu-recessed rounded-xl p-3 border border-[#D4AF37]/40 flex items-center justify-between gap-2">
                    <span className="text-[#E8D5A3]">Analyzing custom Vision/Simulator position</span>
                    <button
                      type="button"
                      onClick={() => setAiProManualFen(null)}
                      className="text-xs text-[#D4AF37] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Return to Match FEN
                    </button>
                  </div>
                )}

                {/* 4 Operation Modes */}
                <div className="rc-neu-recessed rounded-xl p-3.5 space-y-2.5">
                  <span className="text-[10px] uppercase tracking-wider text-[#9297A3] font-semibold">
                    Operation Mode
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {OPERATION_MODES.map((m) => {
                      const active = aiProSettings.operationMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSelectOperationMode(m.id)}
                          className={`text-left p-2.5 rounded-xl border cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#E8D5A3]'
                              : 'bg-[#0D1017] border-white/10 text-[#9297A3] hover:text-[#F4F4F5]'
                          }`}
                        >
                          <p className="font-semibold text-[11px]">{m.label}</p>
                          <p className="text-[10px] opacity-80 mt-0.5 leading-snug">{m.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Smart Assist Guidance Level */}
                  {aiProSettings.operationMode === 'smart_assist' && (
                    <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9297A3]">Guidance Detail:</span>
                      <div className="flex gap-1">
                        {(['minimal', 'standard', 'professional'] as AiProGuidanceLevel[]).map(
                          (lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setAiProSettings({ guidanceLevel: lvl })}
                              className={`px-2 py-1 rounded-lg text-[10px] capitalize cursor-pointer ${
                                aiProSettings.guidanceLevel === lvl
                                  ? 'bg-[#D4AF37] text-[#08090D] font-semibold'
                                  : 'bg-[#08090D] text-[#9297A3]'
                              }`}
                            >
                              {lvl}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {/* Autonomous Play Controls */}
                  {aiProSettings.operationMode === 'autonomous_play' && (
                    <div className="pt-2.5 border-t border-white/10 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                          <Bot className="w-3.5 h-3.5" />
                          <span>Autonomous Board Pilot</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#9297A3]">
                          {aiProAutonomous.active
                            ? aiProAutonomous.paused
                              ? 'PAUSED'
                              : 'PILOTING'
                            : 'STANDBY'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="text-[10px] text-[#9297A3]">
                          Controlled Side
                          <select
                            value={aiProAutonomous.side}
                            onChange={(e) =>
                              setAiProAutonomous({ side: e.target.value as PieceColor | 'both' })
                            }
                            className="mt-1 w-full bg-[#08090D] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-[#F4F4F5]"
                          >
                            <option value="w">White</option>
                            <option value="b">Black</option>
                            {activeGame?.mode === 'local' && (
                              <option value="both">Both Sides (Local)</option>
                            )}
                          </select>
                        </label>

                        <label className="text-[10px] text-[#9297A3]">
                          Execution Pacing
                          <select
                            value={aiProAutonomous.pacing}
                            onChange={(e) => {
                              const pacing = e.target.value as AiProPacing;
                              setAiProAutonomous({ pacing });
                              setAiProSettings({ pacing });
                            }}
                            className="mt-1 w-full bg-[#08090D] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-[#F4F4F5]"
                          >
                            <option value="relaxed">Relaxed (1.7s)</option>
                            <option value="standard">Standard (0.8s)</option>
                            <option value="fast">Fast (0.26s)</option>
                          </select>
                        </label>
                      </div>

                      <label className="block text-[10px] text-[#9297A3]">
                        Grandmaster Strategic Profile
                        <select
                          value={aiProSettings.strategicProfile}
                          onChange={(e) =>
                            setAiProSettings({
                              strategicProfile: e.target.value as StrategicProfile,
                            })
                          }
                          className="mt-1 w-full bg-[#08090D] border border-white/10 rounded-lg px-2 py-1 text-[11px] text-[#F4F4F5]"
                        >
                          {STRATEGIC_PROFILES.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {!aiProAutonomous.active ? (
                          <button
                            type="button"
                            disabled={!activeGame || activeGame.status !== 'active'}
                            onClick={() =>
                              setAiProAutonomous({ active: true, paused: false, busy: false })
                            }
                            className="rc-btn-gold flex-1 py-2 rounded-lg text-[11px] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Play className="w-3.5 h-3.5" />
                            <span>Start Autonomous Play</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setAiProAutonomous({ paused: !aiProAutonomous.paused })
                              }
                              className="rc-btn-neu flex-1 py-2 rounded-lg text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                            >
                              {aiProAutonomous.paused ? (
                                <Play className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Pause className="w-3.5 h-3.5 text-amber-300" />
                              )}
                              <span>{aiProAutonomous.paused ? 'Resume' : 'Pause'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAiProAutonomous({ active: false, paused: false, busy: false });
                                setAiProSettings({ operationMode: 'smart_assist' });
                              }}
                              className="rc-btn-neu flex-1 py-2 rounded-lg text-[11px] text-red-300 flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <StopIcon className="w-3.5 h-3.5" />
                              <span>Stop & Return Manual</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Win / Draw / Loss Probability Bar */}
                <div className="rc-neu-recessed rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[#9297A3] uppercase tracking-wider text-[10px]">
                      Win / Draw / Loss Probability
                    </span>
                    <span className="font-mono font-bold text-sm text-[#E8D5A3]">
                      {aiProAnalysis?.mateSequence.found
                        ? `MATE IN ${aiProAnalysis.mateSequence.mateIn}`
                        : `${(aiProAnalysis?.evalCpWhite ?? 0) >= 0 ? '+' : ''}${((aiProAnalysis?.evalCpWhite ?? 0) / 100).toFixed(2)}`}
                    </span>
                  </div>
                  <div className="h-3 rounded-full overflow-hidden flex border border-white/10">
                    <div
                      className="bg-[#EAE3D2] transition-all duration-300"
                      style={{ width: `${aiProAnalysis?.winChanceWhite ?? 40}%` }}
                    />
                    <div
                      className="bg-[#64748B] transition-all duration-300"
                      style={{ width: `${aiProAnalysis?.drawChance ?? 20}%` }}
                    />
                    <div
                      className="bg-[#181B24] transition-all duration-300"
                      style={{ width: `${aiProAnalysis?.winChanceBlack ?? 40}%` }}
                    />
                  </div>
                  <div className="flex justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-[#EAE3D2]">
                      White {aiProAnalysis?.winChanceWhite ?? 40}%
                    </span>
                    <span className="text-[#9297A3]">Draw {aiProAnalysis?.drawChance ?? 20}%</span>
                    <span className="text-[#94A3B8]">
                      Black {aiProAnalysis?.winChanceBlack ?? 40}%
                    </span>
                  </div>
                </div>

                {/* Top Recommendation Summary */}
                {aiProAnalysis?.candidates[0] && (
                  <div className="rc-neu-surface rounded-xl p-4 border border-[#D4AF37]/40 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase tracking-wider text-[#D4AF37] font-semibold">
                        Grandmaster Top Move
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          voiceAssistant.announceAnalysis(
                            aiProAnalysis,
                            aiProSettings.explanationLanguage,
                            aiProSettings.voiceVolume,
                            aiProSettings.voiceRate
                          )
                        }
                        className="rc-btn-neu px-2 py-1 rounded-lg text-[10px] flex items-center gap-1 cursor-pointer"
                      >
                        <Volume2 className="w-3 h-3 text-[#D4AF37]" />
                        <span>Speak</span>
                      </button>
                    </div>
                    <div className="flex items-baseline gap-3">
                      <span className="font-mono text-2xl font-bold text-[#F4F4F5]">
                        {aiProAnalysis.candidates[0].san}
                      </span>
                      <span className="font-mono text-[#E8D5A3]">
                        ({aiProAnalysis.candidates[0].winProbability}% win chance)
                      </span>
                    </div>
                    <p className="text-[#9297A3] font-mono">
                      PV: {aiProAnalysis.candidates[0].pvSan.slice(0, 6).join(' ')}
                    </p>
                  </div>
                )}

                {/* Quick Tactical Alerts */}
                <div className="rc-neu-recessed rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#E8D5A3]">
                      Live Tactical Alerts ({tacticalPatterns.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setAiProActiveTab('evaluation')}
                      className="text-[11px] text-[#D4AF37] hover:underline cursor-pointer"
                    >
                      Inspect All
                    </button>
                  </div>
                  {tacticalPatterns.length === 0 ? (
                    <p className="text-[#9297A3]">No immediate hanging pieces or pins detected.</p>
                  ) : (
                    tacticalPatterns.slice(0, 3).map((pat) => (
                      <div key={pat.id} className="p-2 rounded-lg bg-white/5 flex justify-between gap-2">
                        <span className="text-[#F4F4F5]">
                          {aiProSettings.explanationLanguage === 'id' ? pat.labelId : pat.label}
                        </span>
                        <span className="font-mono uppercase text-[10px] text-[#D4AF37]">
                          {pat.severity}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                {/* Quick 3D Arrow Visibility */}
                <div className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between">
                  <span className="text-[#F4F4F5] flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[#D4AF37]" />
                    <span>3D Tactical Arrows on Board</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={aiProSettings.showArrows}
                    onChange={(e) => setAiProSettings({ showArrows: e.target.checked })}
                    className="accent-[#D4AF37] w-4 h-4"
                  />
                </div>
              </div>
            )}

            {/* TAB 2: BEST MOVE & MULTIPV */}
            {aiProActiveTab === 'best_move' && (
              <div className="space-y-3">
                <div className="rc-neu-recessed rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#9297A3]">3D Arrow Channels:</span>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ['showGoldArrow', 'Best (Gold)', 'text-[#D4AF37]'],
                        ['showGreenArrow', 'Alt (Green)', 'text-emerald-400'],
                        ['showBlueArrow', 'Defense (Blue)', 'text-blue-400'],
                        ['showRedArrow', 'Risk/Threat (Red)', 'text-red-400'],
                        ['showPurpleArrow', 'Mate Line (Purple)', 'text-purple-400'],
                      ] as const
                    ).map(([key, label, cls]) => (
                      <label key={key} className={`flex items-center gap-1 cursor-pointer ${cls}`}>
                        <input
                          type="checkbox"
                          checked={Boolean(aiProSettings[key])}
                          onChange={(e) => setAiProSettings({ [key]: e.target.checked })}
                          className="accent-[#D4AF37]"
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {(aiProAnalysis?.candidates || []).length === 0 ? (
                  <p className="text-center text-[#9297A3] py-6">
                    Click Analyze to compute MultiPV Stockfish NNUE candidate moves.
                  </p>
                ) : (
                  aiProAnalysis!.candidates.map((cand, idx) => {
                    const badgeCls =
                      cand.classification === 'best'
                        ? 'bg-[#D4AF37]/20 text-[#E8D5A3] border-[#D4AF37]/50'
                        : cand.classification === 'excellent'
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : cand.classification === 'safe_defensive'
                            ? 'bg-blue-500/20 text-blue-300 border-blue-500/40'
                            : cand.classification === 'risky'
                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                              : 'bg-red-500/20 text-red-300 border-red-500/40';
                    const qKey = `${cand.uci}_quick_${aiProSettings.explanationLanguage}`;
                    const gKey = `${cand.uci}_gm_${aiProSettings.explanationLanguage}`;
                    return (
                      <div key={cand.uci} className="rc-neu-recessed rounded-xl p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-base font-bold text-[#F4F4F5]">
                              #{cand.multipv} {cand.san}
                            </span>
                            <span className={`px-2 py-0.5 rounded border text-[10px] uppercase ${badgeCls}`}>
                              {cand.classification.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <span className="font-mono font-semibold text-[#E8D5A3]">
                            {cand.mate !== null
                              ? `#${cand.mate}`
                              : `${cand.cp >= 0 ? '+' : ''}${(cand.cp / 100).toFixed(2)}`}{' '}
                            ({cand.winProbability}%)
                          </span>
                        </div>

                        <p className="font-mono text-[11px] text-[#9297A3]">
                          {cand.pvSan.slice(0, 7).join(' ')}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => void handleExplainCandidate(idx, 'quick')}
                            className="rc-btn-neu px-2.5 py-1 rounded-lg text-[11px] text-[#E8D5A3] cursor-pointer"
                          >
                            {explainingKey === qKey ? 'Thinking...' : 'Quick Why'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExplainCandidate(idx, 'gm')}
                            className="rc-btn-neu px-2.5 py-1 rounded-lg text-[11px] text-[#D4AF37] flex items-center gap-1 cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>{explainingKey === gKey ? 'Explaining...' : 'GM Breakdown'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const arrow: ArrowOverlay = {
                                id: `preview_${cand.uci}`,
                                from: cand.from,
                                to: cand.to,
                                color: idx === 0 ? 'gold' : 'green',
                              };
                              setAiProArrowOverlays([arrow]);
                            }}
                            className="text-[11px] text-[#9297A3] hover:text-[#F4F4F5] ml-auto cursor-pointer"
                          >
                            Focus 3D Arrow
                          </button>
                        </div>

                        {(explanations[qKey] || explanations[gKey]) && (
                          <p className="text-[11px] text-[#E8D5A3] bg-white/5 rounded-lg p-2.5 leading-relaxed">
                            {explanations[gKey] || explanations[qKey]}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* TAB 3: MATE HUNTER PRO */}
            {aiProActiveTab === 'mate_hunter' && (
              <div className="space-y-4">
                <div className="rc-neu-surface rounded-xl p-4 border border-purple-500/40">
                  <p className="text-[10px] font-mono uppercase tracking-widest text-purple-300">
                    MATE HUNTER PRO
                  </p>
                  <h3 className="font-display text-base font-semibold text-[#F4F4F5] mt-1">
                    {aiProAnalysis?.mateSequence.found
                      ? aiProAnalysis.mateSequence.message
                      : 'No forced checkmate found within the current search limits.'}
                  </h3>
                </div>

                {aiProAnalysis?.mateSequence.found && (
                  <>
                    <MiniBoard2D fen={matePreviewFen} />

                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMateAutoPlay(false);
                          setMateStepIdx(0);
                        }}
                        className="rc-btn-neu px-3 py-1.5 rounded-lg cursor-pointer"
                      >
                        Reset
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMateAutoPlay(false);
                          setMateStepIdx((i) => Math.max(0, i - 1));
                        }}
                        className="rc-btn-neu p-1.5 rounded-lg cursor-pointer"
                        aria-label="Previous ply"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMateAutoPlay((v) => !v)}
                        className="rc-btn-gold px-4 py-1.5 rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        {mateAutoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        <span>{mateAutoPlay ? 'Pause' : 'Play Mate'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMateAutoPlay(false);
                          setMateStepIdx((i) =>
                            Math.min(aiProAnalysis.mateSequence.lines.length, i + 1)
                          );
                        }}
                        className="rc-btn-neu p-1.5 rounded-lg cursor-pointer"
                        aria-label="Next ply"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="rc-neu-recessed rounded-xl p-3 space-y-1.5">
                      {aiProAnalysis.mateSequence.lines.map((line, i) => (
                        <button
                          key={line.ply}
                          type="button"
                          onClick={() => setMateStepIdx(i + 1)}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between cursor-pointer ${
                            mateStepIdx === i + 1 ? 'bg-purple-500/25 text-[#F4F4F5]' : 'hover:bg-white/5'
                          }`}
                        >
                          <span className="font-mono">
                            {line.ply}. {line.san}
                          </span>
                          <span className="text-[10px] text-[#9297A3]">
                            {line.isForcedReply ? 'Forced Reply' : 'Attacking Move'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 4: OPPONENT INTELLIGENCE */}
            {aiProActiveTab === 'opponent' && (
              <div className="space-y-4">
                <button
                  type="button"
                  disabled={loadingThreats}
                  onClick={async () => {
                    setLoadingThreats(true);
                    const rep = await stockfishService.analyzeOpponentThreats(currentFen, aiProToken);
                    setThreatReport(rep);
                    setLoadingThreats(false);
                  }}
                  className="rc-btn-gold w-full py-2.5 rounded-xl font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Scan className="w-4 h-4" />
                  <span>
                    {loadingThreats ? 'Computing Reply Trees...' : 'Scan Opponent Threats & Reply Tree'}
                  </span>
                </button>

                {threatReport && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rc-neu-recessed rounded-xl p-3">
                        <p className="text-[10px] text-[#9297A3] uppercase">Checks Available</p>
                        <p className="font-mono text-[#E8D5A3] mt-1">
                          {threatReport.checksAvailable.join(', ') || 'None'}
                        </p>
                      </div>
                      <div className="rc-neu-recessed rounded-xl p-3">
                        <p className="text-[10px] text-[#9297A3] uppercase">Captures Available</p>
                        <p className="font-mono text-[#E8D5A3] mt-1">
                          {threatReport.capturesAvailable.join(', ') || 'None'}
                        </p>
                      </div>
                    </div>

                    {threatReport.hangingPieces.length > 0 && (
                      <div className="rc-neu-recessed rounded-xl p-3 border border-red-500/40">
                        <p className="text-red-300 font-semibold mb-1">Hanging / Undefended Pieces</p>
                        {threatReport.hangingPieces.map((h) => (
                          <p key={h.square} className="font-mono text-[#F4F4F5]">
                            {h.piece} on {h.square}
                          </p>
                        ))}
                      </div>
                    )}

                    <div className="space-y-2">
                      <p className="text-[10px] uppercase tracking-wider text-[#9297A3]">
                        Predicted Opponent Replies & Countermeasures
                      </p>
                      {threatReport.opponentBestReplies.map((br, idx) => (
                        <div key={idx} className="rc-neu-recessed rounded-xl p-3 space-y-1">
                          <p className="text-[#F4F4F5] font-medium">{br.threatSummary}</p>
                          {br.bestCounterSan && (
                            <p className="text-emerald-300 font-mono">
                              Countermeasure: {br.bestCounterSan} ({br.counterContinuationSan.join(' ')})
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: TACTICAL SIMULATOR */}
            {aiProActiveTab === 'simulator' && (
              <div className="space-y-4">
                <MiniBoard2D
                  fen={simFen}
                  selectedSq={simSelectedSq}
                  flipped={simFlipped}
                  onSquareClick={(sq) => handleSimSquareClick(sq)}
                />

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={simIdx <= 0}
                    onClick={() => setSimIdx((i) => Math.max(0, i - 1))}
                    className="rc-btn-neu px-3 py-1.5 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    disabled={simIdx >= simHistory.length - 1}
                    onClick={() => setSimIdx((i) => Math.min(simHistory.length - 1, i + 1))}
                    className="rc-btn-neu px-3 py-1.5 rounded-lg disabled:opacity-40 cursor-pointer"
                  >
                    Redo
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimFlipped((f) => !f)}
                    className="rc-btn-neu px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    Flip
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiProManualFen(null);
                      const base = activeGame?.fen || INITIAL_FEN;
                      setSimHistory([base]);
                      setSimIdx(0);
                    }}
                    className="rc-btn-neu px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    Reset Match
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiProManualFen(simFen);
                      onRunAnalysis(simFen);
                    }}
                    className="rc-btn-gold px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    Analyze Line
                  </button>
                </div>

                {/* Branch Comparison */}
                <div className="rc-neu-recessed rounded-xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#E8D5A3]">Variation Compare</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await stockfishService.analyze({
                          fen: simFen,
                          settings: { ...aiProSettings, level: 1, customTimeMs: 400 },
                          aiProToken,
                        });
                        const top = res.candidates[0];
                        const evalText = top
                          ? top.mate !== null
                            ? `#${top.mate}`
                            : `${top.cp >= 0 ? '+' : ''}${(top.cp / 100).toFixed(2)} (${top.san})`
                          : '0.00';
                        setSavedBranches((prev) => [
                          ...prev.slice(-3),
                          {
                            id: String(Date.now()),
                            label: `Branch ${prev.length + 1}`,
                            fen: simFen,
                            evalText,
                          },
                        ]);
                      }}
                      className="text-[11px] text-[#D4AF37] hover:underline cursor-pointer"
                    >
                      + Snapshot Branch
                    </button>
                  </div>
                  {savedBranches.length === 0 ? (
                    <p className="text-[#9297A3]">Play moves on the 2D board and snapshot branches to compare.</p>
                  ) : (
                    savedBranches.map((b) => (
                      <div key={b.id} className="flex items-center justify-between p-2 rounded bg-white/5">
                        <span>{b.label}</span>
                        <span className="font-mono text-[#E8D5A3]">{b.evalText}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSimHistory([b.fen]);
                            setSimIdx(0);
                          }}
                          className="text-[#D4AF37] hover:underline cursor-pointer"
                        >
                          Load
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 6: AI VISION PRO */}
            {aiProActiveTab === 'vision' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {!cameraActive ? (
                    <button
                      type="button"
                      onClick={() => void startCamera(rearCamera)}
                      className="rc-btn-gold px-3 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>Start Camera</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="rc-btn-neu px-3 py-2 rounded-xl text-red-300 cursor-pointer"
                    >
                      Stop Camera
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const next = !rearCamera;
                      setRearCamera(next);
                      if (cameraActive) void startCamera(next);
                    }}
                    className="rc-btn-neu px-3 py-2 rounded-xl cursor-pointer"
                  >
                    {rearCamera ? 'Rear Lens' : 'Front Lens'}
                  </button>

                  <label className="rc-btn-neu px-3 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          stopCamera();
                          setSourcePreviewUrl(String(reader.result || ''));
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                  </label>
                </div>

                {/* Perspective 4-Corner Calibration Viewport */}
                {(cameraActive || sourcePreviewUrl) && (
                  <div
                    onPointerMove={handleCornerPointerMove}
                    onPointerUp={() => setActiveCornerIdx(null)}
                    className="relative w-full aspect-video rounded-xl overflow-hidden bg-black border border-[#D4AF37]/40 select-none touch-none"
                  >
                    {cameraActive ? (
                      <video
                        ref={videoRef}
                        muted
                        playsInline
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <img
                        src={sourcePreviewUrl || ''}
                        alt="Uploaded chessboard"
                        className="w-full h-full object-contain"
                      />
                    )}
                    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full pointer-events-none">
                      <polygon
                        points={corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ')}
                        fill="rgba(212,175,55,0.08)"
                        stroke="#D4AF37"
                        strokeWidth="0.6"
                      />
                    </svg>
                    {corners.map((c, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onPointerDown={() => setActiveCornerIdx(idx)}
                        style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-[#D4AF37] border-2 border-[#08090D] text-[9px] font-bold text-[#08090D] cursor-grab"
                      >
                        {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={visionLoading}
                    onClick={() => void handleWarpAndScanVision()}
                    className="rc-btn-gold px-4 py-2 rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Scan className="w-3.5 h-3.5" />
                    <span>{visionLoading ? 'Scanning 8x8 Board...' : 'Warp & Scan Board'}</span>
                  </button>
                  {cameraActive && (
                    <label className="flex items-center gap-1.5 text-emerald-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={liveTracking}
                        onChange={(e) => {
                          trackerRef.current.reset();
                          setLiveTracking(e.target.checked);
                        }}
                        className="accent-emerald-400"
                      />
                      <span>Live Physical Board Tracking</span>
                    </label>
                  )}
                  {visionConfidence !== null && (
                    <span className="font-mono text-[#E8D5A3]">
                      Conf: {Math.round(visionConfidence * 100)}%
                    </span>
                  )}
                </div>

                {warpedPreviewUrl && (
                  <div className="flex items-center gap-3 rc-neu-recessed rounded-xl p-2.5">
                    <img src={warpedPreviewUrl} alt="Warped board" className="w-16 h-16 rounded-lg object-cover" />
                    <div className="text-[11px] text-[#9297A3]">
                      Perspective-corrected 8x8 orthographic capture ready. Click squares below to correct any piece.
                    </div>
                  </div>
                )}

                {/* 13-Class Piece Brush & Editable Board */}
                <div className="rc-neu-recessed rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[#E8D5A3] font-semibold">Manual Correction Editor</span>
                    <select
                      value={visionTurn}
                      onChange={(e) => setVisionTurn(e.target.value as PieceColor)}
                      className="bg-[#08090D] border border-white/10 rounded-lg px-2 py-1 text-[11px]"
                    >
                      <option value="w">White to Move</option>
                      <option value="b">Black to Move</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(
                      ['empty', 'wK', 'wQ', 'wR', 'wB', 'wN', 'wP', 'bK', 'bQ', 'bR', 'bB', 'bN', 'bP'] as VisionPieceCode[]
                    ).map((code) => (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setVisionBrush(code)}
                        className={`px-2 py-1 rounded border text-sm cursor-pointer ${
                          visionBrush === code
                            ? 'bg-[#D4AF37] text-[#08090D] border-[#E8D5A3]'
                            : 'bg-[#08090D] border-white/10 text-[#F4F4F5]'
                        }`}
                      >
                        {code === 'empty' ? '✕' : PIECE_UNICODE[code]}
                      </button>
                    ))}
                  </div>
                  <MiniBoard2D
                    fen={visionFen}
                    uncertainSquares={visionUncertain}
                    onSquareClick={(_sq, r, c) => {
                      setVisionRows((prev) => {
                        const next = prev.map((row) => [...row]);
                        next[r][c] = visionBrush;
                        return next;
                      });
                    }}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!validateFenStrict(visionFen).valid) {
                          showToast('Ensure both White and Black kings are present.', 'error');
                          return;
                        }
                        setAiProManualFen(visionFen);
                        onRunAnalysis(visionFen);
                        setAiProActiveTab('best_move');
                      }}
                      className="rc-btn-gold flex-1 py-2 rounded-xl cursor-pointer"
                    >
                      Send to Stockfish Analysis
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!validateFenStrict(visionFen).valid) {
                          showToast('Ensure both White and Black kings are present.', 'error');
                          return;
                        }
                        setSimHistory([visionFen]);
                        setSimIdx(0);
                        setAiProActiveTab('simulator');
                      }}
                      className="rc-btn-neu px-3 py-2 rounded-xl cursor-pointer"
                    >
                      Open in Simulator
                    </button>
                  </div>
                </div>

                {/* Direct FEN / PGN Import */}
                <div className="rc-neu-recessed rounded-xl p-3 space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={visionFenInput}
                      onChange={(e) => setVisionFenInput(e.target.value)}
                      placeholder="Paste FEN..."
                      className="flex-1 bg-[#08090D] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!validateFenStrict(visionFenInput).valid) {
                          showToast('Invalid FEN string.', 'error');
                          return;
                        }
                        setVisionRows(fenToRows(visionFenInput));
                        setAiProManualFen(visionFenInput);
                        onRunAnalysis(visionFenInput);
                      }}
                      className="rc-btn-neu px-3 py-1.5 rounded-lg cursor-pointer"
                    >
                      Load FEN
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={visionPgnInput}
                      onChange={(e) => setVisionPgnInput(e.target.value)}
                      placeholder="Paste PGN (e.g. 1. e4 e5 2. Nf3 Nc6)..."
                      className="flex-1 bg-[#08090D] border border-white/10 rounded-lg px-2.5 py-1.5 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parsePgnToPosition(visionPgnInput);
                        if (!parsed.valid) {
                          showToast(parsed.error || 'Invalid PGN.', 'error');
                          return;
                        }
                        setVisionRows(fenToRows(parsed.fen));
                        setVisionFenInput(parsed.fen);
                        setAiProManualFen(parsed.fen);
                        onRunAnalysis(parsed.fen);
                      }}
                      className="rc-btn-neu px-3 py-1.5 rounded-lg cursor-pointer"
                    >
                      Load PGN
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 7: POSITION EVALUATION & TACTICAL PATTERNS */}
            {aiProActiveTab === 'evaluation' && (
              <div className="space-y-4">
                <div className="rc-neu-recessed rounded-xl p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#E8D5A3]">
                      Positional Dashboard (Heuristic)
                    </span>
                    <span className="uppercase text-[10px] font-mono text-[#D4AF37]">
                      {positionalMetrics.phase}
                    </span>
                  </div>
                  <p className="text-[#9297A3]">
                    {aiProSettings.explanationLanguage === 'id'
                      ? positionalMetrics.summaryId
                      : positionalMetrics.summary}
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono">
                    <div className="p-2 rounded bg-white/5">
                      Material: W {positionalMetrics.materialWhite} / B {positionalMetrics.materialBlack}
                    </div>
                    <div className="p-2 rounded bg-white/5">
                      Mobility: W {positionalMetrics.mobilityWhite} / B {positionalMetrics.mobilityBlack}
                    </div>
                    <div className="p-2 rounded bg-white/5">
                      Center: W {positionalMetrics.centerControlWhite} / B {positionalMetrics.centerControlBlack}
                    </div>
                    <div className="p-2 rounded bg-white/5">
                      King Safety: W {positionalMetrics.kingSafetyWhite}% / B {positionalMetrics.kingSafetyBlack}%
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] text-[#9297A3]">
                    <span>Passed: {positionalMetrics.passedPawns.join(', ') || 'None'}</span>
                    <span>·</span>
                    <span>Isolated: {positionalMetrics.isolatedPawns.join(', ') || 'None'}</span>
                    <span>·</span>
                    <span>Doubled: {positionalMetrics.doubledPawns.join(', ') || 'None'}</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="font-semibold text-[#E8D5A3]">
                    Detected Tactical Motifs ({tacticalPatterns.length})
                  </p>
                  {tacticalPatterns.map((pat) => (
                    <div key={pat.id} className="rc-neu-recessed rounded-xl p-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[#F4F4F5]">
                          {aiProSettings.explanationLanguage === 'id' ? pat.labelId : pat.label}
                        </span>
                        <span className="font-mono text-[10px] uppercase text-[#D4AF37]">
                          {pat.squares.join(' · ')}
                        </span>
                      </div>
                      <p className="text-[#9297A3]">
                        {aiProSettings.explanationLanguage === 'id'
                          ? pat.descriptionId
                          : pat.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 8: OPENING EXPLORER */}
            {aiProActiveTab === 'openings' && (
              <div className="space-y-4">
                {detectedOpening ? (
                  <div className="rc-neu-surface rounded-xl p-4 border border-[#D4AF37]/40 space-y-1.5">
                    <span className="text-[10px] font-mono text-[#D4AF37]">
                      DETECTED ECO {detectedOpening.eco}
                    </span>
                    <h3 className="font-display text-base font-semibold text-[#F4F4F5]">
                      {aiProSettings.explanationLanguage === 'id'
                        ? detectedOpening.nameId
                        : detectedOpening.name}
                    </h3>
                    <p className="text-[#9297A3]">
                      {aiProSettings.explanationLanguage === 'id'
                        ? detectedOpening.planId
                        : detectedOpening.plan}
                    </p>
                  </div>
                ) : (
                  <p className="rc-neu-recessed rounded-xl p-3 text-[#9297A3]">
                    Play opening moves or browse the 15 verified ECO systems below.
                  </p>
                )}

                <input
                  type="text"
                  value={openingSearch}
                  onChange={(e) => setOpeningSearch(e.target.value)}
                  placeholder="Search ECO or opening name..."
                  className="w-full bg-[#08090D] border border-white/10 rounded-xl px-3 py-2 text-xs"
                />

                <div className="space-y-2.5">
                  {VERIFIED_OPENINGS.filter((op) =>
                    `${op.eco} ${op.name} ${op.nameId}`
                      .toLowerCase()
                      .includes(openingSearch.trim().toLowerCase())
                  ).map((op) => (
                    <div key={op.eco + op.name} className="rc-neu-recessed rounded-xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#E8D5A3]">
                          [{op.eco}] {aiProSettings.explanationLanguage === 'id' ? op.nameId : op.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const c = new Chess();
                            for (const san of op.moves) c.move(san);
                            const fen = c.fen();
                            setSimHistory([fen]);
                            setSimIdx(0);
                            setAiProManualFen(fen);
                            onRunAnalysis(fen);
                            setAiProActiveTab('simulator');
                          }}
                          className="text-[11px] text-[#D4AF37] hover:underline cursor-pointer"
                        >
                          Load Line
                        </button>
                      </div>
                      <p className="font-mono text-[11px] text-[#9297A3]">{op.moves.join(' ')}</p>
                      <p className="text-[#F4F4F5]">
                        {aiProSettings.explanationLanguage === 'id' ? op.planId : op.plan}
                      </p>
                      <p className="text-[11px] text-amber-300/80">Traps: {op.commonTraps.join(' · ')}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 9: ENDGAME INTELLIGENCE */}
            {aiProActiveTab === 'endgame' && (
              <div className="space-y-4">
                <div className="rc-neu-recessed rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#E8D5A3]">
                      {aiProSettings.explanationLanguage === 'id'
                        ? endgameAnalysis.categoryId
                        : endgameAnalysis.category}
                    </span>
                    <span className="font-mono text-[#9297A3]">
                      {endgameAnalysis.pieceCount} Pieces
                    </span>
                  </div>
                  <p className="text-[#F4F4F5]">
                    {aiProSettings.explanationLanguage === 'id'
                      ? endgameAnalysis.guidanceId
                      : endgameAnalysis.guidance}
                  </p>
                  {endgameAnalysis.hasOpposition !== null && (
                    <p className="text-emerald-300 font-mono">
                      King Opposition: {endgameAnalysis.hasOpposition ? 'Active' : 'Not Active'}
                    </p>
                  )}

                  {endgameAnalysis.tablebaseEligible && (
                    <button
                      type="button"
                      disabled={loadingTb}
                      onClick={async () => {
                        setLoadingTb(true);
                        const tb = await stockfishService.fetchTablebase(currentFen, aiProToken);
                        setTablebaseData(tb);
                        setLoadingTb(false);
                      }}
                      className="rc-btn-gold w-full py-2 rounded-xl mt-2 cursor-pointer"
                    >
                      {loadingTb ? 'Querying Syzygy 7-Piece Tablebase...' : 'Query Syzygy Tablebase'}
                    </button>
                  )}

                  {tablebaseData && (
                    <div className="p-2.5 rounded-lg bg-white/5 font-mono text-[11px]">
                      {tablebaseData.available
                        ? `Syzygy: ${tablebaseData.category?.toUpperCase()} · Best: ${tablebaseData.bestMoveSan || '-'} · DTZ ${tablebaseData.dtz ?? '-'}`
                        : tablebaseData.note}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="font-semibold text-[#E8D5A3]">Interactive Endgame Drills</p>
                  {ENDGAME_DRILLS.map((drill) => (
                    <div key={drill.id} className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#F4F4F5]">
                          {aiProSettings.explanationLanguage === 'id' ? drill.titleId : drill.title}
                        </p>
                        <p className="text-[11px] text-[#9297A3]">
                          {aiProSettings.explanationLanguage === 'id' ? drill.goalId : drill.goal}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSimHistory([drill.fen]);
                          setSimIdx(0);
                          setAiProManualFen(drill.fen);
                          onRunAnalysis(drill.fen);
                          setAiProActiveTab('simulator');
                        }}
                        className="rc-btn-neu px-3 py-1.5 rounded-lg text-[11px] shrink-0 cursor-pointer"
                      >
                        Practice
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 10: SETTINGS & SESSION CONTROL */}
            {aiProActiveTab === 'settings' && (
              <div className="space-y-4">
                <div className="rc-neu-recessed rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#E8D5A3]">Engine & HUD Tuning</span>
                    <span className="font-mono text-[11px] text-[#9297A3]">
                      Session: {remainingMin}m left
                    </span>
                  </div>

                  <label className="block text-[#9297A3]">
                    MultiPV Candidate Lines ({aiProSettings.multiPv})
                    <input
                      type="range"
                      min={1}
                      max={5}
                      value={aiProSettings.multiPv}
                      onChange={(e) => setAiProSettings({ multiPv: Number(e.target.value) })}
                      className="w-full accent-[#D4AF37]"
                    />
                  </label>

                  <label className="block text-[#9297A3]">
                    Max Search Depth ({aiProSettings.customDepth})
                    <input
                      type="range"
                      min={6}
                      max={35}
                      value={aiProSettings.customDepth}
                      onChange={(e) => setAiProSettings({ customDepth: Number(e.target.value) })}
                      className="w-full accent-[#D4AF37]"
                    />
                  </label>

                  <label className="block text-[#9297A3]">
                    Explanation & Voice Language
                    <select
                      value={aiProSettings.explanationLanguage}
                      onChange={(e) =>
                        setAiProSettings({ explanationLanguage: e.target.value as 'en' | 'id' })
                      }
                      className="mt-1 w-full bg-[#08090D] border border-white/10 rounded-lg px-2.5 py-1.5"
                    >
                      <option value="en">English (GM Coach)</option>
                      <option value="id">Bahasa Indonesia (Formal)</option>
                    </select>
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Auto-Analyze on Every Move</span>
                    <input
                      type="checkbox"
                      checked={aiProSettings.autoAnalyze}
                      onChange={(e) => setAiProSettings({ autoAnalyze: e.target.checked })}
                      className="accent-[#D4AF37]"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Show Evaluation Bar</span>
                    <input
                      type="checkbox"
                      checked={aiProSettings.showEvalBar}
                      onChange={(e) => setAiProSettings({ showEvalBar: e.target.checked })}
                      className="accent-[#D4AF37]"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer">
                    <span>Voice Assistant Auto-Announce</span>
                    <input
                      type="checkbox"
                      checked={aiProSettings.voiceEnabled}
                      onChange={(e) => setAiProSettings({ voiceEnabled: e.target.checked })}
                      className="accent-[#D4AF37]"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[#9297A3]">
                      Voice Vol ({Math.round(aiProSettings.voiceVolume * 100)}%)
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.1}
                        value={aiProSettings.voiceVolume}
                        onChange={(e) => setAiProSettings({ voiceVolume: Number(e.target.value) })}
                        className="w-full accent-[#D4AF37]"
                      />
                    </label>
                    <label className="text-[#9297A3]">
                      Voice Rate ({aiProSettings.voiceRate.toFixed(1)}x)
                      <input
                        type="range"
                        min={0.7}
                        max={1.5}
                        step={0.1}
                        value={aiProSettings.voiceRate}
                        onChange={(e) => setAiProSettings({ voiceRate: Number(e.target.value) })}
                        className="w-full accent-[#D4AF37]"
                      />
                    </label>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        voiceAssistant.speakText(
                          aiProSettings.explanationLanguage === 'id'
                            ? 'Asisten suara Royal Chess Intelligence Core siap membantu.'
                            : 'Royal Chess Intelligence Core ready.',
                          aiProSettings.explanationLanguage,
                          aiProSettings.voiceVolume,
                          aiProSettings.voiceRate
                        )
                      }
                      className="rc-btn-neu px-3 py-1.5 rounded-lg cursor-pointer"
                    >
                      Test Voice
                    </button>
                    {uid && (
                      <button
                        type="button"
                        onClick={async () => {
                          await saveAiProSettings(uid, aiProSettings);
                          showToast('AI PRO preferences saved to cloud.', 'success');
                        }}
                        className="rc-btn-gold flex-1 py-1.5 rounded-lg cursor-pointer"
                      >
                        Save Preferences
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLockNow()}
                  className="rc-btn-neu w-full py-2.5 rounded-xl text-amber-300 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Lock & Purge AI PRO Session Now</span>
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
