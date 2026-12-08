import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Download,
  Flag,
  Handshake,
  Lightbulb,
  Maximize2,
  MessageSquare,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Send,
  Settings,
  ShieldAlert,
  Square as StopIcon,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import { CHESS_ARENAS, CHESS_BOARDS, TRANSLATIONS } from '../shared/catalog';
import {
  canClaimFiftyMoveRule,
  canClaimThreefoldRepetition,
  getCapturedPiecesFromFen,
  INITIAL_FEN,
} from '../shared/chessRules';
import type { PieceColor } from '../shared/chessTypes';
import { useGameStore } from '../store/useGameStore';
import { ChessScene3D } from '../three/ChessScene3D';

interface ChessGameplayHUDProps {
  onMoveAttempt: (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => void;
  onResign: () => void;
  onOfferDraw: () => void;
  onRespondDraw: (accept: boolean) => void;
  onClaimDraw: () => void;
  onRematch: () => void;
  onSendChat: (text: string) => void;
  onRequestHint: () => void;
  onUndoPractice: () => void;
  onRestartPractice: () => void;
  onReportOpponent: (reason: string) => void;
}

const QUICK_CHAT_PHRASES = [
  'Good luck!',
  'Well played!',
  'Nice move!',
  'Good game!',
  'Rematch?',
];

const PIECE_UNICODE: Record<string, string> = {
  q: '♛',
  r: '♜',
  b: '♝',
  n: '♞',
  p: '♟',
  Q: '♕',
  R: '♖',
  B: '♗',
  N: '♘',
  P: '♙',
};

function formatClock(ms: number): string {
  if (ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ChessGameplayHUD({
  onMoveAttempt,
  onResign,
  onOfferDraw,
  onRespondDraw,
  onClaimDraw,
  onRematch,
  onSendChat,
  onRequestHint,
  onUndoPractice,
  onRestartPractice,
  onReportOpponent,
}: ChessGameplayHUDProps) {
  const {
    uid,
    activeGame,
    serverClockOffsetMs,
    activePieceSet,
    activeBoard,
    activeTable,
    activeArena,
    preferences,
    setPreferences,
    setScreen,
    connectionState,
    chatMessages,
    mutedUids,
    toggleMuteUid,
    botThinking,
    evalCp,
    hintMove,
    aiProUnlocked,
    aiProPanelOpen,
    setAiProPanelOpen,
    aiProArrowOverlays,
    aiProSettings,
    aiProAutonomous,
    setAiProAutonomous,
    showToast,
  } = useGameStore();

  const lang = preferences.language || 'en';
  const t = TRANSLATIONS[lang];
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [promotionPending, setPromotionPending] = useState<{ from: string; to: string } | null>(
    null
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'moves' | 'chat'>('moves');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [reviewMode, setReviewMode] = useState(false);
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const lastWarnSecRef = useRef<number>(-1);

  const game = activeGame;
  const isPracticeOrLocal =
    game?.mode === 'ai' || game?.mode === 'local' || game?.mode === 'training';
  const isLocalTwoPlayer = game?.mode === 'local';
  const isOnlineMatch = Boolean(game && !isPracticeOrLocal);

  const isAiProPermitted = Boolean(
    game &&
      (game.mode === 'ai' ||
        game.mode === 'local' ||
        game.mode === 'training' ||
        game.mode === 'ai_assisted' ||
        game.status === 'completed')
  );
  const showAiProOverlays = Boolean(
    aiProUnlocked &&
      isAiProPermitted &&
      aiProSettings.showArrows &&
      aiProSettings.operationMode !== 'analysis_only'
  );

  // Player side & camera board orientation
  const myColor: PieceColor = useMemo(() => {
    if (!game) return 'w';
    if (game.mode === 'local') return preferences.autoOrientBoard ? game.turn : 'w';
    if (uid && game.black.uid === uid) return 'b';
    if ((game.mode === 'ai' || game.mode === 'training') && game.black.uid === 'local_player') {
      return 'b';
    }
    return 'w';
  }, [game, uid, preferences.autoOrientBoard]);

  const isSpectator = Boolean(
    game && !isPracticeOrLocal && uid && game.white.uid !== uid && game.black.uid !== uid
  );

  // Clock ticker for active timed matches
  useEffect(() => {
    if (!game || game.status !== 'active' || game.initialMs <= 0) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [game]);

  const { whiteClockMs, blackClockMs } = useMemo(() => {
    if (!game || game.initialMs <= 0) return { whiteClockMs: 0, blackClockMs: 0 };
    if (game.status !== 'active' || game.moveSeq === 0) {
      return { whiteClockMs: game.whiteRemainingMs, blackClockMs: game.blackRemainingMs };
    }
    const serverNow = nowTick + serverClockOffsetMs;
    const elapsed = Math.max(0, serverNow - game.lastMoveAtMs);
    return {
      whiteClockMs:
        game.turn === 'w' ? Math.max(0, game.whiteRemainingMs - elapsed) : game.whiteRemainingMs,
      blackClockMs:
        game.turn === 'b' ? Math.max(0, game.blackRemainingMs - elapsed) : game.blackRemainingMs,
    };
  }, [game, nowTick, serverClockOffsetMs]);

  // Low-clock warning cue
  useEffect(() => {
    if (!game || game.status !== 'active' || game.initialMs <= 0) return;
    const activeMs = game.turn === 'w' ? whiteClockMs : blackClockMs;
    const sec = Math.ceil(activeMs / 1000);
    if (sec > 0 && sec <= 10 && sec !== lastWarnSecRef.current) {
      lastWarnSecRef.current = sec;
      audioEngine.playClockWarning();
    }
  }, [whiteClockMs, blackClockMs, game]);

  const displayedFen = useMemo(() => {
    if (!game) return INITIAL_FEN;
    if (reviewMode && reviewIndex !== null) {
      if (reviewIndex < 0) return game.fenHistory?.[0] || INITIAL_FEN;
      return game.moves[reviewIndex]?.fen || game.fen;
    }
    return game.fen;
  }, [game, reviewMode, reviewIndex]);

  const chessInstance = useMemo(() => new Chess(displayedFen), [displayedFen]);

  useEffect(() => {
    setSelectedSquare(null);
  }, [game?.fen]);

  const legalDestinations = useMemo(() => {
    if (!selectedSquare || reviewMode || !game || game.status !== 'active') return [];
    const verboseMoves = chessInstance.moves({ square: selectedSquare as never, verbose: true });
    return verboseMoves.map((m) => ({
      to: m.to,
      isCapture: Boolean(m.captured),
      isPromotion: Boolean(m.promotion),
    }));
  }, [selectedSquare, chessInstance, reviewMode, game]);

  const checkSquare = useMemo(() => {
    if (!chessInstance.inCheck()) return null;
    const turn = chessInstance.turn();
    const board = chessInstance.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = board[r][c];
        if (sq && sq.type === 'k' && sq.color === turn) {
          return `${String.fromCharCode(97 + c)}${8 - r}`;
        }
      }
    }
    return null;
  }, [chessInstance]);

  const lastMove = useMemo(() => {
    if (!game || game.moves.length === 0) return null;
    const idx = reviewMode && reviewIndex !== null ? reviewIndex : game.moves.length - 1;
    if (idx < 0 || !game.moves[idx]) return null;
    return { from: game.moves[idx].from, to: game.moves[idx].to };
  }, [game, reviewMode, reviewIndex]);

  const capturedInfo = useMemo(() => getCapturedPiecesFromFen(displayedFen), [displayedFen]);

  // Ambient sound activation on user gesture
  useEffect(() => {
    const arenaSpec = CHESS_ARENAS.find((a) => a.id === activeArena) || CHESS_ARENAS[0];
    const unlock = () => audioEngine.unlockAndStartAmbience(arenaSpec.ambientSound);
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [activeArena]);

  // Play tactile move sound matched to board finish
  const prevMoveSeqRef = useRef<number>(game?.moveSeq ?? 0);
  useEffect(() => {
    if (!game) return;
    if (game.moveSeq > prevMoveSeqRef.current) {
      const latest = game.moves[game.moves.length - 1];
      const boardSpec = CHESS_BOARDS.find((b) => b.id === activeBoard) || CHESS_BOARDS[0];
      audioEngine.playMove(boardSpec.soundMaterial, Boolean(latest?.captured), chessInstance.inCheck());
    }
    prevMoveSeqRef.current = game.moveSeq;
  }, [game?.moveSeq, activeBoard, chessInstance, game]);

  // Victory / defeat sound cue
  const prevStatusRef = useRef<string>(game?.status || 'active');
  useEffect(() => {
    if (!game) return;
    if (prevStatusRef.current === 'active' && game.status === 'completed') {
      const outcome =
        game.winner === 'draw' ? 'draw' : game.winner === myColor ? 'victory' : 'defeat';
      audioEngine.playGameResult(outcome);
    }
    prevStatusRef.current = game.status;
  }, [game?.status, game?.winner, myColor, game]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await (rootRef.current || document.documentElement).requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      showToast('Fullscreen mode is unavailable in this browser container.', 'info');
    }
  };

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'm' || e.key === 'M') setPreferences({ muted: !preferences.muted });
      if (e.key === 'f' || e.key === 'F') void toggleFullscreen();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [preferences.muted, setPreferences]);

  const handleSquareClick = (square: string) => {
    if (!game || game.status !== 'active' || reviewMode || isSpectator) return;

    // Pause manual interaction only if autonomous play is actively playing that side
    if (
      aiProUnlocked &&
      aiProAutonomous.active &&
      !aiProAutonomous.paused &&
      (aiProAutonomous.side === 'both' || aiProAutonomous.side === game.turn)
    ) {
      return;
    }

    const canMoveSide =
      isLocalTwoPlayer ||
      ((game.mode === 'ai' || game.mode === 'training') && game.turn === myColor) ||
      (game.turn === 'w' && game.white.uid === uid) ||
      (game.turn === 'b' && game.black.uid === uid);

    if (!canMoveSide) return;

    const targetMove = legalDestinations.find((d) => d.to === square);
    if (selectedSquare && targetMove) {
      if (targetMove.isPromotion) {
        setPromotionPending({ from: selectedSquare, to: square });
        return;
      }
      setSelectedSquare(null);
      onMoveAttempt(selectedSquare, square);
      return;
    }

    const piece = chessInstance.get(square as never);
    if (piece && piece.color === game.turn) {
      setSelectedSquare(selectedSquare === square ? null : square);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleDownloadPgn = () => {
    if (!game) return;
    const blob = new Blob([game.pgn || '*'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `royal-chess-${game.id}.pgn`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!game) {
    return (
      <div className="w-full h-screen flex items-center justify-center bg-[#08090D] text-[#F4F4F5]">
        <button
          type="button"
          onClick={() => setScreen('lobby')}
          className="rc-btn-gold px-6 py-3 rounded-xl cursor-pointer"
        >
          Return to Club Lobby
        </button>
      </div>
    );
  }

  // Reference Layout: Player = Upper-Left, Opponent = Upper-Right
  const playerSlot = myColor === 'w' ? game.white : game.black;
  const opponentSlot = myColor === 'w' ? game.black : game.white;
  const playerColor: PieceColor = myColor;
  const opponentColor: PieceColor = myColor === 'w' ? 'b' : 'w';
  const playerClockMs = playerColor === 'w' ? whiteClockMs : blackClockMs;
  const opponentClockMs = opponentColor === 'w' ? whiteClockMs : blackClockMs;
  const playerAdv =
    playerColor === 'w' ? capturedInfo.materialAdvantageWhite : -capturedInfo.materialAdvantageWhite;
  const opponentAdv = -playerAdv;

  const canClaimDraw =
    game.status === 'active' &&
    !isSpectator &&
    (canClaimThreefoldRepetition(game) || canClaimFiftyMoveRule(game));

  const incomingDrawOffer =
    game.status === 'active' &&
    game.drawOfferBy &&
    game.drawOfferBy !== myColor &&
    !isLocalTwoPlayer;

  const opponentUid = opponentSlot.uid;

  return (
    <div ref={rootRef} className="relative w-full h-screen bg-[#08090D] overflow-hidden select-none">
      {/* Centered Classical 3D Viewport (Locked Classic Grandmaster Perspective) */}
      <div className="absolute inset-0">
        <ChessScene3D
          mode="game"
          fen={displayedFen}
          pieceSetId={activePieceSet}
          boardId={activeBoard}
          tableId={activeTable}
          arenaId={activeArena}
          playerOrientation={myColor}
          graphicsQuality={preferences.graphicsQuality}
          showCoordinates={preferences.showCoordinates}
          showLegalMoves={preferences.showLegalMoves}
          highContrastBoard={preferences.highContrastBoard}
          reducedMotion={preferences.reducedMotion}
          animationSpeed={preferences.animationSpeed}
          selectedSquare={selectedSquare}
          legalDestinations={legalDestinations}
          lastMove={lastMove}
          hintMove={isPracticeOrLocal ? hintMove : null}
          arrowOverlays={showAiProOverlays ? aiProArrowOverlays : undefined}
          checkSquare={checkSquare}
          onSquareClick={handleSquareClick}
        />
      </div>

      {/* Minimalist Overlay Framing Matching Reference Layout */}
      <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-4">
        {/* TOP CORNERS: Upper-Left Player Plate & Upper-Right Opponent Plate */}
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          {/* Upper-Left: Player Card & Clock */}
          <div
            className={`pointer-events-auto rc-glass rounded-xl px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center gap-2.5 sm:gap-3 max-w-[48%] ${
              game.turn === playerColor && game.status === 'active'
                ? 'border-[#D4AF37]'
                : 'border-white/10'
            }`}
          >
            {playerSlot.avatarUrl ? (
              <img
                src={playerSlot.avatarUrl}
                alt={playerSlot.username}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-cover border border-[#D4AF37]/40 shrink-0 hidden sm:block"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/35 items-center justify-center font-display text-xs text-[#E8D5A3] shrink-0 hidden sm:flex">
                {playerSlot.username.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs sm:text-sm font-semibold text-[#F4F4F5] truncate">
                  {playerSlot.username}
                </span>
                <span className="text-[11px] font-mono text-[#9297A3] tabular-nums shrink-0">
                  ({playerSlot.rating})
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                <span
                  className={
                    game.status === 'active' && game.turn === playerColor
                      ? 'text-[#D4AF37] font-medium'
                      : 'text-[#9297A3]'
                  }
                >
                  {game.status === 'active'
                    ? game.turn === playerColor
                      ? isLocalTwoPlayer
                        ? `${playerColor === 'w' ? 'White' : 'Black'} Turn`
                        : 'Your Turn'
                      : 'Waiting'
                    : game.resultReason.replace(/_/g, ' ')}
                </span>
                {playerAdv > 0 && (
                  <span className="font-mono text-[#E8D5A3] tabular-nums">+{playerAdv}</span>
                )}
              </div>
            </div>

            {game.initialMs > 0 && (
              <div
                className={`rc-neu-recessed px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg font-mono text-xs sm:text-base font-semibold tabular-nums shrink-0 ${
                  game.turn === playerColor && game.status === 'active'
                    ? playerClockMs < 15_000
                      ? 'text-red-400 border border-red-500/40'
                      : 'text-[#E8D5A3] border border-[#D4AF37]/45'
                    : 'text-[#9297A3]'
                }`}
              >
                {formatClock(playerClockMs)}
              </div>
            )}
          </div>

          {/* Center Match Mode Pill Only When Special Mode (AI-Assisted / Training) */}
          {game.mode === 'ai_assisted' && (
            <div className="hidden md:flex rc-glass px-3 py-1.5 rounded-xl border-emerald-500/40 items-center gap-1.5 text-xs text-emerald-300">
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>AI-Assisted Private Match (Unrated)</span>
            </div>
          )}

          {/* Upper-Right: Opponent Card, Clock & Connection State */}
          <div
            className={`pointer-events-auto rc-glass rounded-xl px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center gap-2.5 sm:gap-3 max-w-[48%] ${
              game.turn === opponentColor && game.status === 'active'
                ? 'border-[#D4AF37]'
                : 'border-white/10'
            }`}
          >
            {game.initialMs > 0 && (
              <div
                className={`rc-neu-recessed px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg font-mono text-xs sm:text-base font-semibold tabular-nums shrink-0 ${
                  game.turn === opponentColor && game.status === 'active'
                    ? opponentClockMs < 15_000
                      ? 'text-red-400 border border-red-500/40'
                      : 'text-[#E8D5A3] border border-[#D4AF37]/45'
                    : 'text-[#9297A3]'
                }`}
              >
                {formatClock(opponentClockMs)}
              </div>
            )}

            <div className="min-w-0 text-right">
              <div className="flex items-center justify-end gap-1.5">
                <span className="text-[11px] font-mono text-[#9297A3] tabular-nums shrink-0">
                  ({opponentSlot.rating})
                </span>
                <span className="text-xs sm:text-sm font-semibold text-[#F4F4F5] truncate">
                  {opponentSlot.username}
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 text-[11px]">
                {opponentAdv > 0 && (
                  <span className="font-mono text-[#E8D5A3] tabular-nums">+{opponentAdv}</span>
                )}
                {isOnlineMatch ? (
                  <span
                    className={
                      connectionState === 'connected' && opponentSlot.connected
                        ? 'text-emerald-400'
                        : connectionState === 'reconnecting' || !opponentSlot.connected
                          ? 'text-amber-300'
                          : 'text-red-400'
                    }
                  >
                    {connectionState !== 'connected'
                      ? connectionState
                      : opponentSlot.connected
                        ? 'Online'
                        : 'Reconnecting'}
                  </span>
                ) : (
                  <span
                    className={
                      game.status === 'active' && game.turn === opponentColor
                        ? 'text-[#D4AF37]'
                        : 'text-[#9297A3]'
                    }
                  >
                    {botThinking ? 'Thinking...' : game.turn === opponentColor ? 'To Move' : 'Ready'}
                  </span>
                )}
              </div>
            </div>

            {opponentSlot.avatarUrl ? (
              <img
                src={opponentSlot.avatarUrl}
                alt={opponentSlot.username}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-lg object-cover border border-white/20 shrink-0 hidden sm:block"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-[#191C26] border border-white/15 items-center justify-center font-display text-xs text-[#E8D5A3] shrink-0 hidden sm:flex">
                {opponentSlot.username.slice(0, 2).toUpperCase()}
              </div>
            )}
          </div>
        </div>

        {/* MIDDLE ROW: Optional Practice/AI Pro Eval Bar (Left) & Collapsible Edge Controls (Right) */}
        <div className="flex items-center justify-between my-auto">
          {(isPracticeOrLocal || (aiProUnlocked && isAiProPermitted && aiProSettings.showEvalBar)) ? (
            <div className="pointer-events-auto hidden sm:flex flex-col items-center gap-1.5 rc-glass p-2 rounded-2xl">
              <span className="text-[10px] font-mono tabular-nums text-[#E8D5A3]">
                {evalCp >= 0 ? `+${(evalCp / 100).toFixed(1)}` : (evalCp / 100).toFixed(1)}
              </span>
              <div className="w-2.5 h-40 rounded-full bg-[#1F2430] overflow-hidden relative border border-white/10">
                <div
                  className="w-full bg-[#EAE3D2] absolute bottom-0 transition-all duration-300"
                  style={{
                    height: `${Math.max(6, Math.min(94, 50 + (evalCp / 800) * 50))}%`,
                  }}
                />
              </div>
              <span className="text-[9px] font-mono text-[#9297A3]">EVAL</span>
            </div>
          ) : (
            <div />
          )}

          {/* Collapsible Right-Edge Utility Strip */}
          <div className="pointer-events-auto flex flex-col items-end gap-1.5">
            <button
              type="button"
              onClick={() => setDockCollapsed((v) => !v)}
              aria-label={dockCollapsed ? 'Expand Match Controls' : 'Collapse Match Controls'}
              className="rc-glass p-2 rounded-xl text-[#D4AF37] hover:border-[#D4AF37]/60 cursor-pointer"
              title={dockCollapsed ? 'Expand Controls' : 'Collapse Controls'}
            >
              {dockCollapsed ? (
                <ChevronLeft className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>

            {!dockCollapsed && (
              <div className="rc-glass p-1.5 rounded-2xl flex flex-col items-center gap-1.5">
                {aiProUnlocked && isAiProPermitted && (
                  <button
                    type="button"
                    onClick={() => setAiProPanelOpen(!aiProPanelOpen)}
                    title="Toggle AI PRO Intelligence Core"
                    aria-label="Toggle AI PRO"
                    className="rc-btn-gold p-2 rounded-xl cursor-pointer"
                  >
                    <Cpu className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setDrawerOpen((v) => !v)}
                  title="Moves & Chat"
                  aria-label="Moves and Chat"
                  className={`p-2 rounded-xl cursor-pointer ${
                    drawerOpen
                      ? 'bg-[#D4AF37]/20 text-[#E8D5A3]'
                      : 'text-[#9297A3] hover:text-[#F4F4F5]'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                </button>

                {isPracticeOrLocal && game.status === 'active' && (
                  <>
                    <button
                      type="button"
                      onClick={onRequestHint}
                      title="Hint"
                      aria-label="Hint"
                      className="p-2 rounded-xl text-[#E8D5A3] hover:bg-white/5 cursor-pointer"
                    >
                      <Lightbulb className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={onUndoPractice}
                      title="Undo Move"
                      aria-label="Undo Move"
                      className="p-2 rounded-xl text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                    >
                      <Undo2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={onRestartPractice}
                      title="Restart Match"
                      aria-label="Restart Match"
                      className="p-2 rounded-xl text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </>
                )}

                {isOnlineMatch && !isSpectator && game.status === 'active' && (
                  <>
                    <button
                      type="button"
                      onClick={onOfferDraw}
                      title={t.offerDraw}
                      aria-label={t.offerDraw}
                      className="p-2 rounded-xl text-[#9297A3] hover:text-[#E8D5A3] cursor-pointer"
                    >
                      <Handshake className="w-4 h-4" />
                    </button>
                    {canClaimDraw && (
                      <button
                        type="button"
                        onClick={onClaimDraw}
                        title={t.claimDraw}
                        aria-label={t.claimDraw}
                        className="p-2 rounded-xl text-emerald-400 hover:bg-emerald-500/15 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onResign}
                      title={t.resign}
                      aria-label={t.resign}
                      className="p-2 rounded-xl text-red-400 hover:bg-red-500/15 cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </>
                )}

                <div className="w-5 h-px bg-white/10 my-0.5" />

                <button
                  type="button"
                  onClick={() => setPreferences({ muted: !preferences.muted })}
                  title={preferences.muted ? 'Unmute Audio' : 'Mute Audio'}
                  aria-label={preferences.muted ? 'Unmute Audio' : 'Mute Audio'}
                  className="p-2 rounded-xl text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                >
                  {preferences.muted ? (
                    <VolumeX className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  title="Fullscreen"
                  aria-label="Toggle Fullscreen"
                  className="p-2 rounded-xl text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                >
                  {isFullscreen ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setScreen('settings')}
                  title="Settings"
                  aria-label="Open Settings"
                  className="p-2 rounded-xl text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                >
                  <Settings className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setScreen('lobby')}
                  title="Return to Club Lobby"
                  aria-label="Return to Club Lobby"
                  className="p-2 rounded-xl text-[#D4AF37] hover:bg-white/5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* BOTTOM STRIP: Draw Prompt / Autonomous Play Controls + Fixed Subtle Watermark */}
        <div className="flex flex-col items-center gap-1.5">
          {incomingDrawOffer && (
            <div className="pointer-events-auto rc-glass px-4 py-2 rounded-xl border border-[#D4AF37] flex items-center gap-3">
              <span className="text-xs text-[#E8D5A3]">Opponent offered a draw</span>
              <button
                type="button"
                onClick={() => onRespondDraw(true)}
                className="rc-btn-gold px-3 py-1 rounded-lg text-xs cursor-pointer"
              >
                Accept
              </button>
              <button
                type="button"
                onClick={() => onRespondDraw(false)}
                className="rc-btn-neu px-3 py-1 rounded-lg text-xs cursor-pointer"
              >
                Decline
              </button>
            </div>
          )}

          {aiProUnlocked && aiProAutonomous.active && isAiProPermitted && (
            <div className="pointer-events-auto rc-glass px-3.5 py-1.5 rounded-xl border border-[#D4AF37]/50 flex flex-wrap items-center gap-2 text-xs">
              <Cpu className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span className="text-[#E8D5A3] font-medium">
                Autonomous Play ({aiProAutonomous.paused ? 'Paused' : 'Running'} ·{' '}
                {aiProAutonomous.side === 'both'
                  ? 'Both'
                  : aiProAutonomous.side === 'w'
                    ? 'White'
                    : 'Black'}
                )
              </span>
              <button
                type="button"
                onClick={() => setAiProAutonomous({ paused: !aiProAutonomous.paused })}
                className="rc-btn-neu px-2 py-0.5 rounded-md text-[11px] flex items-center gap-1 cursor-pointer"
              >
                {aiProAutonomous.paused ? (
                  <>
                    <Play className="w-3 h-3" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-3 h-3" />
                    <span>Pause</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAiProAutonomous({ active: false, paused: false, busy: false });
                  showToast('Returned control to manual play.', 'info');
                }}
                className="rc-btn-neu px-2 py-0.5 rounded-md text-[11px] text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                <StopIcon className="w-3 h-3" />
                <span>Stop · Manual</span>
              </button>
            </div>
          )}

          {/* Mandatory Non-Obstructive Bottom Watermark */}
          <div className="text-[10px] font-mono tracking-[0.16em] text-[#9297A3]/80 text-center">
            {t.watermark}
          </div>
        </div>
      </div>

      {/* Collapsible Moves & Chat Drawer */}
      {drawerOpen && (
        <aside className="fixed inset-x-3 bottom-12 h-64 lg:inset-x-auto lg:right-16 lg:top-20 lg:bottom-16 lg:w-80 lg:h-auto rc-glass rounded-2xl z-20 flex flex-col overflow-hidden pointer-events-auto">
          <div className="p-2.5 border-b border-white/10 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setDrawerTab('moves')}
              className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                drawerTab === 'moves' ? 'bg-[#D4AF37] text-[#08090D]' : 'text-[#9297A3]'
              }`}
            >
              Moves ({game.moveSeq})
            </button>
            <button
              type="button"
              onClick={() => setDrawerTab('chat')}
              className={`py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                drawerTab === 'chat' ? 'bg-[#D4AF37] text-[#08090D]' : 'text-[#9297A3]'
              }`}
            >
              Chat ({chatMessages.length})
            </button>
          </div>

          {drawerTab === 'moves' ? (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto p-3 space-y-1">
                {game.moves.length === 0 ? (
                  <p className="text-xs text-[#9297A3] text-center py-6">
                    Click a piece on the 3D board to make the opening move.
                  </p>
                ) : (
                  Array.from({ length: Math.ceil(game.moves.length / 2) }).map((_, rowIdx) => {
                    const wMove = game.moves[rowIdx * 2];
                    const bMove = game.moves[rowIdx * 2 + 1];
                    return (
                      <div
                        key={rowIdx}
                        className="grid grid-cols-[36px_1fr_1fr] items-center text-xs font-mono tabular-nums py-1 px-2 rounded-lg hover:bg-white/5"
                      >
                        <span className="text-[#9297A3]">{rowIdx + 1}.</span>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewMode(true);
                            setReviewIndex(rowIdx * 2);
                          }}
                          className="text-left text-[#F4F4F5] hover:text-[#D4AF37] cursor-pointer"
                        >
                          {wMove?.san}
                        </button>
                        {bMove ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReviewMode(true);
                              setReviewIndex(rowIdx * 2 + 1);
                            }}
                            className="text-left text-[#E8D5A3] hover:text-[#D4AF37] cursor-pointer"
                          >
                            {bMove.san}
                          </button>
                        ) : (
                          <span />
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="p-2.5 border-t border-white/10 flex items-center justify-between gap-2">
                {reviewMode ? (
                  <button
                    type="button"
                    onClick={() => {
                      setReviewMode(false);
                      setReviewIndex(null);
                    }}
                    className="rc-btn-gold flex-1 py-1.5 rounded-lg text-xs cursor-pointer"
                  >
                    Return to Live Position
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleDownloadPgn}
                    className="rc-btn-neu flex-1 py-1.5 rounded-lg text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export PGN</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between text-[11px] text-[#9297A3]">
                <button
                  type="button"
                  onClick={() => toggleMuteUid(opponentUid)}
                  className="hover:text-[#F4F4F5] cursor-pointer"
                >
                  {mutedUids.includes(opponentUid) ? 'Unmute Opponent' : 'Mute Opponent'}
                </button>
                <button
                  type="button"
                  onClick={() => onReportOpponent('Inappropriate chat')}
                  className="hover:text-red-300 cursor-pointer"
                >
                  Report
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {chatMessages
                  .filter((m) => !mutedUids.includes(m.senderUid))
                  .map((m) => (
                    <div key={m.id} className="text-xs">
                      <span className="font-semibold text-[#D4AF37]">{m.senderUsername}: </span>
                      <span className="text-[#F4F4F5] break-words">{m.text}</span>
                    </div>
                  ))}
              </div>

              <div className="px-2.5 py-2 border-t border-white/10 flex flex-wrap gap-1">
                {QUICK_CHAT_PHRASES.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    onClick={() => onSendChat(phrase)}
                    className="px-2 py-1 rounded-md bg-white/5 hover:bg-[#D4AF37]/20 text-[11px] text-[#E8D5A3] cursor-pointer"
                  >
                    {phrase}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatInput.trim()) return;
                  onSendChat(chatInput.trim());
                  setChatInput('');
                }}
                className="p-2.5 border-t border-white/10 flex gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={280}
                  placeholder="Message..."
                  className="flex-1 bg-[#08090D] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                />
                <button
                  type="submit"
                  aria-label="Send chat message"
                  className="rc-btn-gold px-2.5 py-1.5 rounded-lg cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}
        </aside>
      )}

      {/* Pawn Promotion Selector */}
      {promotionPending && (
        <div className="fixed inset-0 z-30 bg-black/70 flex items-center justify-center p-4">
          <div className="rc-glass rounded-2xl p-6 max-w-xs w-full text-center">
            <h3 className="font-display text-lg text-[#E8D5A3] mb-4">Promote Pawn</h3>
            <div className="grid grid-cols-4 gap-2">
              {(['q', 'r', 'b', 'n'] as const).map((piece) => (
                <button
                  key={piece}
                  type="button"
                  onClick={() => {
                    const pending = promotionPending;
                    setPromotionPending(null);
                    setSelectedSquare(null);
                    onMoveAttempt(pending.from, pending.to, piece);
                  }}
                  className="rc-btn-neu py-3 rounded-xl text-2xl text-[#E8D5A3] hover:border-[#D4AF37] cursor-pointer"
                >
                  {PIECE_UNICODE[myColor === 'w' ? piece.toUpperCase() : piece]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Match Completion Summary Modal */}
      {game.status === 'completed' && !reviewMode && (
        <div className="fixed inset-0 z-30 bg-black/70 flex items-center justify-center p-4">
          <div className="rc-glass rounded-2xl p-7 max-w-md w-full text-center border border-[#D4AF37]/50">
            <p className="text-xs tracking-[0.22em] text-[#D4AF37] uppercase">Match Concluded</p>
            <h2 className="font-display text-3xl text-[#F4F4F5] mt-2">
              {game.winner === 'draw'
                ? 'Draw'
                : game.winner === myColor
                  ? 'Victory'
                  : isLocalTwoPlayer
                    ? `${game.winner === 'w' ? 'White' : 'Black'} Wins`
                    : 'Defeat'}
            </h2>
            <p className="text-sm text-[#9297A3] capitalize mt-1">
              By {game.resultReason.replace(/_/g, ' ')}
            </p>

            <div className="grid grid-cols-3 gap-3 my-6">
              <div className="rc-neu-recessed p-3 rounded-xl">
                <p className="text-[11px] text-[#9297A3]">Moves</p>
                <p className="text-lg font-mono font-semibold text-[#F4F4F5] tabular-nums">
                  {game.moveSeq}
                </p>
              </div>
              <div className="rc-neu-recessed p-3 rounded-xl">
                <p className="text-[11px] text-[#9297A3]">Duration</p>
                <p className="text-lg font-mono font-semibold text-[#F4F4F5] tabular-nums">
                  {Math.max(
                    1,
                    Math.round(((game.completedAtMs || Date.now()) - game.startedAtMs) / 1000)
                  )}
                  s
                </p>
              </div>
              <div className="rc-neu-recessed p-3 rounded-xl">
                <p className="text-[11px] text-[#9297A3]">Mode</p>
                <p className="text-sm font-mono font-semibold text-[#E8D5A3] uppercase mt-0.5">
                  {game.mode.replace('_', ' ')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={isPracticeOrLocal ? onRestartPractice : onRematch}
                className="rc-btn-gold py-2.5 rounded-xl text-sm cursor-pointer"
              >
                {t.rematch}
              </button>
              <button
                type="button"
                onClick={() => {
                  setReviewMode(true);
                  setReviewIndex(game.moves.length - 1);
                }}
                className="rc-btn-neu py-2.5 rounded-xl text-sm cursor-pointer"
              >
                Review Match
              </button>
              <button
                type="button"
                onClick={handleDownloadPgn}
                className="rc-btn-neu py-2.5 rounded-xl text-sm cursor-pointer"
              >
                Export PGN
              </button>
              <button
                type="button"
                onClick={() => setScreen('lobby')}
                className="rc-btn-neu py-2.5 rounded-xl text-sm cursor-pointer"
              >
                {t.lobby}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
