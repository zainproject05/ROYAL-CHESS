import { useEffect } from 'react';
import { motion } from 'motion/react';
import { Bot, Crown, Layers, RotateCcw, ShieldCheck, Sparkles, Swords, Users } from 'lucide-react';
import {
  CHESS_ARENAS,
  CHESS_BOARDS,
  CHESS_TABLES,
  PIECE_SETS,
  TRANSLATIONS,
} from '../shared/catalog';
import { useGameStore } from '../store/useGameStore';
import { ChessScene3D } from '../three/ChessScene3D';
import { RoyalLogo } from './RoyalLogo';

interface LandingScreenProps {
  onGoogleSignIn: () => void;
  onEnterLobby: () => void;
  onQuickComputerMatch: () => void;
}

export function LandingScreen({
  onGoogleSignIn,
  onEnterLobby,
  onQuickComputerMatch,
}: LandingScreenProps) {
  const {
    uid,
    publicProfile,
    activePieceSet,
    activeBoard,
    activeTable,
    activeArena,
    setActivePieceSet,
    setActiveBoard,
    setActiveTable,
    setActiveArena,
    resetCustomizationDefaults,
    setScreen,
    preferences,
    onlineCount,
    authLoading,
  } = useGameStore();

  const lang = preferences.language || 'en';
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT') return;
        e.preventDefault();
        onEnterLobby();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onEnterLobby]);

  return (
    <div className="min-h-screen bg-[#08090D] text-[#F4F4F5] overflow-x-hidden">
      {/* Full-Viewport Classical 3D Hero Stage */}
      <section className="relative w-full h-screen min-h-[640px] overflow-hidden">
        <div className="absolute inset-0">
          <ChessScene3D
            mode="hero"
            pieceSetId={activePieceSet}
            boardId={activeBoard}
            tableId={activeTable}
            arenaId={activeArena}
            graphicsQuality={preferences.graphicsQuality}
            showCoordinates={preferences.showCoordinates}
            highContrastBoard={preferences.highContrastBoard}
            reducedMotion={preferences.reducedMotion}
          />
        </div>

        {/* Measured Gradient Scrim for Left-Third Typography Legibility */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(8,9,13,0.92) 0%, rgba(8,9,13,0.68) 42%, rgba(8,9,13,0.16) 100%)',
          }}
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-36"
          style={{
            background: 'linear-gradient(to top, #08090D 0%, rgba(8,9,13,0) 100%)',
          }}
        />

        {/* Hero Foreground Overlay */}
        <div className="relative z-10 h-full max-w-[1440px] mx-auto px-5 sm:px-8 md:px-14 flex flex-col justify-between py-6">
          {/* Top Glass Header */}
          <div className="flex items-center justify-between gap-4">
            <RoyalLogo size="md" showWordmark showEdition />

            <div className="flex items-center gap-3">
              {onlineCount > 0 && (
                <span className="hidden sm:inline text-xs font-mono tabular-nums text-[#E8D5A3]">
                  {onlineCount} Active Online
                </span>
              )}
              {uid && publicProfile ? (
                <button
                  type="button"
                  onClick={onEnterLobby}
                  className="rc-btn-neu px-4 py-2 rounded-xl text-sm font-medium text-[#E8D5A3] flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{publicProfile.username}</span>
                  <span className="text-[#D4AF37] font-mono tabular-nums text-xs">
                    Rapid {publicProfile.rapidRating}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  disabled={authLoading}
                  className="rc-btn-neu px-4 py-2 rounded-xl text-sm font-medium text-[#F4F4F5] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  {authLoading ? 'Connecting...' : t.signInGoogle}
                </button>
              )}
            </div>
          </div>

          {/* Center-Left Editorial Title & Dual-Mode Action Cluster */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
            className="max-w-xl my-auto"
          >
            <p className="text-[11px] font-semibold tracking-[0.28em] text-[#D4AF37] uppercase mb-2.5">
              Grandmaster Luxury Edition V8.0
            </p>
            <h1
              className="font-display text-4xl sm:text-5xl md:text-6xl font-bold tracking-wide text-[#F4F4F5] leading-[1.06]"
              style={{ textWrap: 'balance' }}
            >
              ROYAL CHESS
            </h1>
            <p className="mt-3 text-lg md:text-xl text-[#E8D5A3] font-medium tracking-tight">
              {t.tagline}
            </p>
            <p className="mt-3 text-sm md:text-base text-[#9297A3] leading-relaxed max-w-md">
              Experience classical European tournament craftsmanship with 9,600 customisation
              combinations, server-authoritative online matchmaking, private friend rooms, and
              Stockfish NNUE practice.
            </p>

            {/* Primary Actions */}
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={onEnterLobby}
                className="rc-btn-gold px-6 py-3.5 rounded-xl text-sm md:text-base font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>{t.enterLobby}</span>
              </button>

              <button
                type="button"
                onClick={onQuickComputerMatch}
                className="rc-btn-neu px-5 py-3.5 rounded-xl text-sm md:text-base font-medium text-[#E8D5A3] flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Bot className="w-4 h-4 text-[#D4AF37]" />
                <span>{t.quickPlayBot}</span>
              </button>

              <button
                type="button"
                onClick={() => setScreen('studio')}
                className="rc-glass px-4 py-3.5 rounded-xl text-sm font-medium text-[#F4F4F5] hover:border-[#D4AF37]/60 flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Layers className="w-4 h-4 text-[#D4AF37]" />
                <span>{t.studio}</span>
              </button>
            </div>
          </motion.div>

          {/* Bottom Safe Strip */}
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-[#9297A3]">
            <span>Classic Grandmaster 3D Stage · Press Enter to Open Club Lobby</span>
            <span className="font-mono tracking-[0.14em] text-[#9297A3]/80">{t.watermark}</span>
          </div>
        </div>
      </section>

      {/* Section 2: 4-Part Independent Luxury Customisation Preview (9,600 Combinations) */}
      <section className="max-w-[1440px] mx-auto px-5 sm:px-8 md:px-14 py-18 border-t border-white/5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <p className="text-xs font-semibold tracking-[0.24em] text-[#D4AF37] uppercase">
              9,600 Bespoke Combinations
            </p>
            <h2 className="font-display text-2xl md:text-3xl font-semibold text-[#F4F4F5] mt-2">
              12 Piece Collections · 10 Boards · 8 Tables · 10 Classical Arenas
            </h2>
          </div>
          <div className="flex items-center gap-3 self-start">
            <button
              type="button"
              onClick={resetCustomizationDefaults}
              className="rc-btn-neu px-4 py-2.5 rounded-xl text-xs text-[#9297A3] hover:text-[#F4F4F5] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>
            <button
              type="button"
              onClick={() => setScreen('studio')}
              className="rc-btn-gold px-5 py-2.5 rounded-xl text-sm whitespace-nowrap cursor-pointer"
            >
              Open Customisation Studio
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* 12 Piece Sets */}
          <div className="rc-neu-surface rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-semibold text-[#E8D5A3]">
                Chess Piece Collections
              </h3>
              <span className="text-xs font-mono text-[#9297A3]">{PIECE_SETS.length} Sets</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PIECE_SETS.map((ps, idx) => {
                const active = activePieceSet === ps.id;
                return (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => setActivePieceSet(ps.id)}
                    className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#D4AF37]/15 border-[#D4AF37]/75 text-[#F4F4F5]'
                        : 'bg-[#0A0C11] border-white/5 text-[#9297A3] hover:border-white/15 hover:text-[#F4F4F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium truncate">
                        {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? ps.nameId : ps.name}
                      </span>
                      <div className="flex -space-x-1 shrink-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: ps.whitePrimary }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: ps.blackPrimary }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 10 Boards */}
          <div className="rc-neu-surface rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-semibold text-[#E8D5A3]">
                Luxury Chessboards
              </h3>
              <span className="text-xs font-mono text-[#9297A3]">{CHESS_BOARDS.length} Designs</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CHESS_BOARDS.map((bd, idx) => {
                const active = activeBoard === bd.id;
                return (
                  <button
                    key={bd.id}
                    type="button"
                    onClick={() => setActiveBoard(bd.id)}
                    className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#D4AF37]/15 border-[#D4AF37]/75 text-[#F4F4F5]'
                        : 'bg-[#0A0C11] border-white/5 text-[#9297A3] hover:border-white/15 hover:text-[#F4F4F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium truncate">
                        {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? bd.nameId : bd.name}
                      </span>
                      <div className="flex -space-x-1 shrink-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: bd.lightHex }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-white/25"
                          style={{ backgroundColor: bd.darkHex }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 8 Tables */}
          <div className="rc-neu-surface rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-semibold text-[#E8D5A3]">
                3D Chess Tables & Capture Trays
              </h3>
              <span className="text-xs font-mono text-[#9297A3]">{CHESS_TABLES.length} Models</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CHESS_TABLES.map((tbl, idx) => {
                const active = activeTable === tbl.id;
                return (
                  <button
                    key={tbl.id}
                    type="button"
                    onClick={() => setActiveTable(tbl.id)}
                    className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#D4AF37]/15 border-[#D4AF37]/75 text-[#F4F4F5]'
                        : 'bg-[#0A0C11] border-white/5 text-[#9297A3] hover:border-white/15 hover:text-[#F4F4F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium truncate">
                        {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? tbl.nameId : tbl.name}
                      </span>
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                        style={{ backgroundColor: tbl.trimHex }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 10 Classical Arenas */}
          <div className="rc-neu-surface rounded-2xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-semibold text-[#E8D5A3]">
                Classical 3D Arenas
              </h3>
              <span className="text-xs font-mono text-[#9297A3]">{CHESS_ARENAS.length} Halls</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CHESS_ARENAS.map((ar, idx) => {
                const active = activeArena === ar.id;
                return (
                  <button
                    key={ar.id}
                    type="button"
                    onClick={() => setActiveArena(ar.id)}
                    className={`text-left px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#103C32]/50 border-[#D4AF37]/75 text-[#F4F4F5]'
                        : 'bg-[#0A0C11] border-white/5 text-[#9297A3] hover:border-white/15 hover:text-[#F4F4F5]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium truncate">
                        {String(idx + 1).padStart(2, '0')}. {lang === 'id' ? ar.nameId : ar.name}
                      </span>
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                        style={{ backgroundColor: ar.rimLightHex }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Core Platform Capabilities */}
      <section className="max-w-[1440px] mx-auto px-5 sm:px-8 md:px-14 py-16 border-t border-white/5">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="rc-glass rounded-2xl p-6">
            <Swords className="w-5 h-5 text-[#D4AF37] mb-3" />
            <h3 className="font-display text-base font-semibold text-[#F4F4F5]">
              Online Ranked & Quick Match
            </h3>
            <p className="mt-2 text-sm text-[#9297A3] leading-relaxed">
              Match seamlessly against live opponents in Bullet, Blitz, Rapid, or Classical with
              real-time Supabase synchronization and atomic Elo calculation.
            </p>
          </div>
          <div className="rc-glass rounded-2xl p-6">
            <Users className="w-5 h-5 text-[#D4AF37] mb-3" />
            <h3 className="font-display text-base font-semibold text-[#F4F4F5]">
              Private & AI-Assisted Rooms
            </h3>
            <p className="mt-2 text-sm text-[#9297A3] leading-relaxed">
              Share instant room links with friends, choose colors, or host unrated AI-Assisted
              private battles requiring explicit mutual consent.
            </p>
          </div>
          <div className="rc-glass rounded-2xl p-6">
            <Bot className="w-5 h-5 text-[#D4AF37] mb-3" />
            <h3 className="font-display text-base font-semibold text-[#F4F4F5]">
              Computer AI & Training Drills
            </h3>
            <p className="mt-2 text-sm text-[#9297A3] leading-relaxed">
              Play offline against five calibrated computer tiers or drill verified ECO openings and
              endgame positions with tactile 3D captured-piece trays.
            </p>
          </div>
          <div className="rc-glass rounded-2xl p-6">
            <ShieldCheck className="w-5 h-5 text-[#D4AF37] mb-3" />
            <h3 className="font-display text-base font-semibold text-[#F4F4F5]">
              Classic Grandmaster Camera
            </h3>
            <p className="mt-2 text-sm text-[#9297A3] leading-relaxed">
              Every match locks to the balanced Grandmaster broadcast perspective for crisp spatial
              calculation across desktop and mobile portrait viewports.
            </p>
          </div>
        </div>
      </section>

      {/* Footer with Mandatory Developer Attribution & Watermark */}
      <footer className="border-t border-white/5 py-10 px-5 sm:px-8 md:px-14 max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#9297A3]">
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
          <Crown className="w-4 h-4 text-[#D4AF37]" />
          <span className="font-display font-semibold tracking-widest text-[#E8D5A3]">
            ROYAL CHESS
          </span>
          <span>·</span>
          <span>Every Move Defines Your Legacy.</span>
          <span>·</span>
          <span className="font-mono text-[#E8D5A3]/80">{t.watermark}</span>
        </div>
        <div className="flex items-center gap-6">
          <button type="button" onClick={onEnterLobby} className="hover:text-[#F4F4F5] cursor-pointer">
            Lobby
          </button>
          <button type="button" onClick={() => setScreen('studio')} className="hover:text-[#F4F4F5] cursor-pointer">
            Studio
          </button>
          <button
            type="button"
            onClick={() => setScreen('leaderboards')}
            className="hover:text-[#F4F4F5] cursor-pointer"
          >
            Leaderboards
          </button>
          <span className="inline-flex items-center gap-1 text-[#9297A3]/80">
            <Sparkles className="w-3 h-3 text-[#D4AF37]" />
            ZAINPROJECT
          </span>
        </div>
      </footer>
    </div>
  );
}
