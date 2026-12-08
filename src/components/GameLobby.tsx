import { useState } from 'react';
import { Chess } from 'chess.js';
import {
  Bell,
  BookOpen,
  Bot,
  Check,
  Copy,
  KeyRound,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  Settings,
  ShieldAlert,
  Swords,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import { realtimeMultiplayer } from '../services/realtimeMultiplayer';
import {
  markNotificationsRead,
  respondFriendRequest,
  respondInvitation,
  updateOnlineStatus,
} from '../services/supabaseService';
import { signOutSupabase } from '../lib/supabase';
import { buildRoomInviteUrl } from '../shared/urlConfig';
import {
  BOT_LEVELS,
  ENDGAME_DRILLS,
  TRANSLATIONS,
  VERIFIED_OPENINGS,
} from '../shared/catalog';
import {
  TIME_CONTROLS,
  type BotDifficulty,
  type PieceColor,
  type TimeControl,
} from '../shared/chessTypes';
import { useGameStore } from '../store/useGameStore';
import { ChessScene3D } from '../three/ChessScene3D';
import { RoyalLogo } from './RoyalLogo';

interface GameLobbyProps {
  onGoogleSignIn: () => void;
  onStartBotMatch: (
    tc: TimeControl,
    difficulty: BotDifficulty,
    playerColor: PieceColor | 'random',
    initialFen?: string,
    trainingTitle?: string
  ) => void;
  onStartLocalMatch: (tc: TimeControl) => void;
}

export function GameLobby({
  onGoogleSignIn,
  onStartBotMatch,
  onStartLocalMatch,
}: GameLobbyProps) {
  const {
    uid,
    publicProfile,
    preferences,
    activePieceSet,
    activeBoard,
    activeTable,
    activeArena,
    setScreen,
    onlineCount,
    matchmakingStatus,
    matchmakingLabel,
    setMatchmaking,
    activeRoom,
    setActiveRoom,
    setActiveGame,
    setChatMessages,
    setHintMove,
    notifications,
    incomingRequests,
    incomingInvitations,
    botDifficulty,
    setBotDifficulty,
    showToast,
    authLoading,
  } = useGameStore();

  const lang = preferences.language || 'en';
  const t = TRANSLATIONS[lang];

  const [selectedTcId, setSelectedTcId] = useState<string>('blitz_5_0');
  const [customMinutes, setCustomMinutes] = useState<number>(10);
  const [customInc, setCustomInc] = useState<number>(5);

  const [joinCode, setJoinCode] = useState('');
  const [roomColorPref, setRoomColorPref] = useState<PieceColor | 'random'>('random');
  const [allowSpectators, setAllowSpectators] = useState(true);
  const [aiAssistedRoom, setAiAssistedRoom] = useState(false);

  const [botColorPref, setBotColorPref] = useState<PieceColor | 'random'>('w');
  const [trainingKind, setTrainingKind] = useState<'opening' | 'endgame'>('opening');
  const [selectedOpeningIdx, setSelectedOpeningIdx] = useState(0);
  const [selectedEndgameIdx, setSelectedEndgameIdx] = useState(0);

  const [showNotifDrawer, setShowNotifDrawer] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const selectedTc: TimeControl =
    selectedTcId === 'custom_config'
      ? {
          id: 'custom_config',
          label: `${customMinutes} + ${customInc}`,
          category: 'custom',
          initialMs: customMinutes * 60_000,
          incrementMs: customInc * 1000,
        }
      : TIME_CONTROLS.find((tc) => tc.id === selectedTcId) || TIME_CONTROLS[4];

  const unreadCount =
    notifications.filter((n) => !n.read).length +
    incomingRequests.length +
    incomingInvitations.length;

  const handleJoinMatchmaking = async (mode: 'quick' | 'ranked' | 'casual') => {
    if (!uid) {
      showToast('Sign in with Google to enter online matchmaking.', 'info');
      onGoogleSignIn();
      return;
    }
    setMatchmaking('searching', `${mode.toUpperCase()} · ${selectedTc.label}`);
    try {
      const res = await realtimeMultiplayer.joinMatchmaking({
        mode,
        timeControlId: selectedTc.id,
        initialMs: selectedTc.initialMs,
        incrementMs: selectedTc.incrementMs,
      });
      if (res.matched && res.game) {
        setMatchmaking('idle', '');
        setChatMessages([]);
        setHintMove(null);
        setActiveGame(res.game, res.serverNowMs);
        setScreen('game');
      }
    } catch (err) {
      setMatchmaking('idle', '');
      const msg = err instanceof Error ? err.message : 'Unable to join matchmaking.';
      if (msg.toLowerCase().includes('active')) {
        const rec = await realtimeMultiplayer.recoverActiveMatch().catch(() => null);
        if (rec?.game && rec.game.status === 'active') {
          setChatMessages(rec.messages || []);
          setHintMove(null);
          setActiveGame(rec.game, rec.serverNowMs);
          setScreen('game');
          showToast('Resumed your active online match.', 'info');
          return;
        }
      }
      showToast(msg, 'error');
    }
  };

  const handleCancelMatchmaking = async () => {
    setMatchmaking('idle', '');
    await realtimeMultiplayer.leaveMatchmaking().catch(() => {});
  };

  const handleCreateRoom = async () => {
    if (!uid) {
      showToast('Sign in with Google to host a private room.', 'info');
      onGoogleSignIn();
      return;
    }
    setBusyAction(true);
    try {
      const { room } = await realtimeMultiplayer.createRoom({
        mode: aiAssistedRoom ? 'ai_assisted' : 'private',
        timeControlId: selectedTc.id,
        initialMs: selectedTc.initialMs,
        incrementMs: selectedTc.incrementMs,
        colorPref: roomColorPref,
        allowSpectators,
        aiAssistedAllowed: aiAssistedRoom,
      });
      setActiveRoom(room);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create room.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleJoinRoom = async (codeInput?: string) => {
    if (!uid) {
      showToast('Sign in with Google to join a private room.', 'info');
      onGoogleSignIn();
      return;
    }
    const clean = (codeInput ?? joinCode).trim().toUpperCase();
    if (clean.length < 4) {
      showToast('Enter a valid 6-character room code.', 'error');
      return;
    }
    setBusyAction(true);
    try {
      const { room } = await realtimeMultiplayer.joinRoom(clean);
      setActiveRoom(room);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to join room.', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCopyInvite = async (code: string) => {
    const viteAppUrl = (import.meta.env.VITE_APP_URL as string | undefined)?.trim();
    const url = buildRoomInviteUrl(code, window.location.origin, viteAppUrl);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
      showToast('Private room invite URL copied.', 'success');
    } catch {
      showToast(`Room Code: ${code}`, 'info');
    }
  };

  const handleSignOut = async () => {
    if (uid) {
      await updateOnlineStatus(uid, 'offline').catch(() => {});
    }
    await signOutSupabase().catch(() => {});
  };

  const handleLaunchTraining = () => {
    if (trainingKind === 'opening') {
      const op = VERIFIED_OPENINGS[selectedOpeningIdx] || VERIFIED_OPENINGS[0];
      const c = new Chess();
      for (const san of op.moves) c.move(san);
      onStartBotMatch(
        TIME_CONTROLS[6],
        botDifficulty,
        'w',
        c.fen(),
        `Opening: ${op.eco} ${op.name}`
      );
    } else {
      const drill = ENDGAME_DRILLS[selectedEndgameIdx] || ENDGAME_DRILLS[0];
      onStartBotMatch(
        TIME_CONTROLS[6],
        botDifficulty,
        'w',
        drill.fen,
        `Endgame: ${drill.title}`
      );
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-[#08090D] text-[#F4F4F5] overflow-x-hidden">
      {/* Subtle 3D Backdrop */}
      <div className="fixed inset-0 opacity-35 pointer-events-none">
        <ChessScene3D
          mode="hero"
          pieceSetId={activePieceSet}
          boardId={activeBoard}
          tableId={activeTable}
          arenaId={activeArena}
          graphicsQuality={preferences.graphicsQuality}
        />
      </div>
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 25%, rgba(8,9,13,0.5) 0%, rgba(8,9,13,0.94) 78%, #08090D 100%)',
        }}
      />

      <div className="relative z-10 max-w-[1360px] mx-auto px-4 sm:px-8 py-5 flex flex-col gap-6">
        {/* Top Glass Hub Header */}
        <header className="rc-glass rounded-2xl px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setScreen('landing')}
              className="text-left cursor-pointer"
            >
              <RoyalLogo size="sm" showWordmark />
            </button>
            {onlineCount > 0 && (
              <div className="hidden md:flex items-center gap-2 text-xs text-[#E8D5A3] font-mono tabular-nums pl-3 border-l border-white/10">
                <span>{onlineCount} Online</span>
              </div>
            )}
          </div>

          <nav className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScreen('studio')}
              className="rc-btn-neu px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{t.studio}</span>
            </button>
            <button
              type="button"
              onClick={() => setScreen('friends')}
              className="rc-btn-neu px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{t.friends}</span>
            </button>
            <button
              type="button"
              onClick={() => setScreen('leaderboards')}
              className="rc-btn-neu px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{t.leaderboards}</span>
            </button>
            <button
              type="button"
              onClick={() => setScreen('profile')}
              className="rc-btn-neu px-3.5 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <User className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>{t.profile}</span>
            </button>
            <button
              type="button"
              onClick={() => setScreen('settings')}
              aria-label={t.settings}
              className="rc-btn-neu p-2 rounded-xl text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              aria-label="Notifications"
              onClick={() => setShowNotifDrawer((v) => !v)}
              className="rc-btn-neu p-2 rounded-xl text-[#E8D5A3] relative cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#D4AF37] text-[#08090D] text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {uid && publicProfile ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                aria-label="Sign Out"
                className="rc-btn-neu px-3 py-2 rounded-xl text-xs text-[#9297A3] hover:text-[#F4F4F5] flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={authLoading}
                className="rc-btn-gold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{authLoading ? 'Connecting...' : t.signInGoogle}</span>
              </button>
            )}
          </nav>
        </header>

        {/* Notifications Drawer */}
        {showNotifDrawer && (
          <div className="rc-glass rounded-2xl p-5 border border-[#D4AF37]/40">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-base font-semibold text-[#E8D5A3]">
                Notification Centre
              </h2>
              <button
                type="button"
                aria-label="Close notifications"
                onClick={() => setShowNotifDrawer(false)}
                className="text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {unreadCount === 0 && notifications.length === 0 ? (
              <p className="text-sm text-[#9297A3]">
                No pending invitations, friend requests, or alerts.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto">
                {incomingInvitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="rc-neu-recessed rounded-xl p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#F4F4F5]">
                        Challenge from {inv.fromUsername}
                      </p>
                      <p className="text-xs text-[#9297A3]">
                        {inv.timeLabel} · {inv.mode.toUpperCase()} · Room {inv.roomCode}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void respondInvitation(inv.id, 'accepted');
                          void handleJoinRoom(inv.roomCode);
                          setShowNotifDrawer(false);
                        }}
                        className="rc-btn-gold px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void respondInvitation(inv.id, 'declined')}
                        className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}

                {incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rc-neu-recessed rounded-xl p-3 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#F4F4F5]">
                        Friend Request: {req.fromDisplayName} (@{req.fromUsername})
                      </p>
                      <p className="text-xs text-[#9297A3] font-mono">{req.fromPlayerId}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void respondFriendRequest(req.id, 'accepted')}
                        className="rc-btn-gold px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() => void respondFriendRequest(req.id, 'declined')}
                        className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}

                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm text-[#F4F4F5]">{n.title}</p>
                      <p className="text-xs text-[#9297A3]">{n.body}</p>
                    </div>
                    {!n.read && uid && (
                      <button
                        type="button"
                        onClick={() => void markNotificationsRead(uid)}
                        className="text-xs text-[#D4AF37] hover:underline cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Executive Player Profile Strip */}
        <div className="rc-neu-surface rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {publicProfile?.avatarUrl ? (
              <img
                src={publicProfile.avatarUrl}
                alt={publicProfile.username}
                referrerPolicy="no-referrer"
                className="w-12 h-12 rounded-xl object-cover border border-[#D4AF37]/40"
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center font-display text-lg font-semibold text-[#D4AF37]">
                {(publicProfile?.username || 'RC').slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-semibold text-[#F4F4F5]">
                  {publicProfile ? publicProfile.displayName : 'Guest Grandmaster'}
                </h2>
                {publicProfile && (
                  <span className="text-xs font-mono text-[#9297A3]">@{publicProfile.username}</span>
                )}
              </div>
              <p className="text-xs text-[#9297A3] font-mono tabular-nums mt-0.5">
                {publicProfile
                  ? `ID: ${publicProfile.playerId} · ${publicProfile.totalMatches} Matches · ${publicProfile.wins}W / ${publicProfile.draws}D / ${publicProfile.losses}L`
                  : 'Sign in with Google for Ranked Matchmaking, Private Rooms, Friends, and Cloud Stats'}
              </p>
            </div>
          </div>

          {publicProfile && (
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                { label: 'Bullet', val: publicProfile.bulletRating },
                { label: 'Blitz', val: publicProfile.blitzRating },
                { label: 'Rapid', val: publicProfile.rapidRating },
                { label: 'Classical', val: publicProfile.classicalRating },
              ].map((stat) => (
                <div key={stat.label} className="rc-neu-recessed px-3 py-2 rounded-xl">
                  <p className="text-[10px] text-[#9297A3]">{stat.label}</p>
                  <p className="text-sm font-mono font-semibold text-[#E8D5A3] tabular-nums">
                    {stat.val}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Time Control Selector */}
        <section className="rc-glass rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold tracking-[0.2em] text-[#D4AF37] uppercase">
                Tournament Time Control
              </p>
              <h2 className="font-display text-base font-semibold text-[#F4F4F5] mt-0.5">
                Selected Cadence: {selectedTc.label} ({selectedTc.category})
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-12 gap-2">
            {TIME_CONTROLS.map((tc) => {
              const active = selectedTcId === tc.id;
              return (
                <button
                  key={tc.id}
                  type="button"
                  onClick={() => setSelectedTcId(tc.id)}
                  className={`py-2 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                    active
                      ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#E8D5A3]'
                      : 'rc-neu-recessed border-white/5 text-[#9297A3] hover:text-[#F4F4F5]'
                  }`}
                >
                  <div className="text-xs font-mono font-semibold tabular-nums">{tc.label}</div>
                  <div className="text-[10px] uppercase tracking-wider opacity-75">
                    {tc.category}
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelectedTcId('custom_config')}
              className={`py-2 px-2 rounded-xl border text-center transition-all cursor-pointer ${
                selectedTcId === 'custom_config'
                  ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#E8D5A3]'
                  : 'rc-neu-recessed border-white/5 text-[#9297A3] hover:text-[#F4F4F5]'
              }`}
            >
              <div className="text-xs font-mono font-semibold">Custom</div>
              <div className="text-[10px] uppercase tracking-wider opacity-75">Config</div>
            </button>
          </div>

          {selectedTcId === 'custom_config' && (
            <div className="grid grid-cols-2 gap-4 p-3 rounded-xl rc-neu-recessed">
              <label className="text-xs text-[#9297A3]">
                Minutes ({customMinutes}m)
                <input
                  type="range"
                  min={1}
                  max={60}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(Number(e.target.value))}
                  className="w-full accent-[#D4AF37] mt-1"
                />
              </label>
              <label className="text-xs text-[#9297A3]">
                Increment (+{customInc}s)
                <input
                  type="range"
                  min={0}
                  max={30}
                  value={customInc}
                  onChange={(e) => setCustomInc(Number(e.target.value))}
                  className="w-full accent-[#D4AF37] mt-1"
                />
              </label>
            </div>
          )}
        </section>

        {/* Online Matchmaking Search Overlay Banner */}
        {matchmakingStatus === 'searching' && (
          <div className="rc-glass rounded-2xl p-4 border border-[#D4AF37]/60 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-[#D4AF37] animate-spin" />
              <div>
                <p className="text-sm font-semibold text-[#E8D5A3]">
                  Searching for Opponent ({matchmakingLabel})
                </p>
                <p className="text-xs text-[#9297A3]">
                  Matching players on Supabase Realtime queue...
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCancelMatchmaking()}
              className="rc-btn-neu px-4 py-2 rounded-xl text-xs text-red-300 cursor-pointer"
            >
              Cancel Search
            </button>
          </div>
        )}

        {/* Primary Game Mode Sections */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Card 1: Online Matchmaking & Private Room */}
          <section className="rc-glass rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center">
                  <Swords className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#F4F4F5]">
                    Online Multiplayer
                  </h2>
                  <p className="text-xs text-[#9297A3]">
                    Quick Match · Ranked Elo · Casual · Private Friend Room
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setScreen('friends')}
                className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs text-[#E8D5A3] whitespace-nowrap cursor-pointer"
              >
                Challenge Friend
              </button>
            </div>

            {/* Quick / Ranked / Casual Matchmaking Buttons */}
            <div className="grid grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={matchmakingStatus === 'searching'}
                onClick={() => void handleJoinMatchmaking('quick')}
                className="rc-btn-gold py-3 px-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Quick Match
              </button>
              <button
                type="button"
                disabled={matchmakingStatus === 'searching'}
                onClick={() => void handleJoinMatchmaking('ranked')}
                className="rc-btn-neu py-3 px-2 rounded-xl text-xs font-semibold text-[#E8D5A3] cursor-pointer disabled:opacity-50"
              >
                Ranked Match
              </button>
              <button
                type="button"
                disabled={matchmakingStatus === 'searching'}
                onClick={() => void handleJoinMatchmaking('casual')}
                className="rc-btn-neu py-3 px-2 rounded-xl text-xs font-semibold text-[#F4F4F5] cursor-pointer disabled:opacity-50"
              >
                Casual Match
              </button>
            </div>

            {/* Active Room Staging or Create / Join */}
            {activeRoom ? (
              <div className="rc-neu-recessed rounded-xl p-4 border border-[#D4AF37]/45 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-[#9297A3]">Private Room Code</p>
                    <p className="font-mono text-2xl font-bold tracking-[0.2em] text-[#D4AF37]">
                      {activeRoom.roomCode}
                    </p>
                    {activeRoom.aiAssistedAllowed && (
                      <span className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[11px] text-emerald-300">
                        <ShieldAlert className="w-3 h-3" />
                        AI-Assisted Private Match (Unrated)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyInvite(activeRoom.roomCode)}
                    className="rc-btn-neu px-3 py-2 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>Copy Invite</span>
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between p-2.5 rounded-lg bg-white/5">
                    <span className="text-[#F4F4F5]">
                      Host: {activeRoom.hostUsername} ({activeRoom.hostRating})
                    </span>
                    <span className="text-emerald-400">Ready</span>
                  </div>
                  <div className="flex items-center justify-between p-2.5 rounded-lg bg-white/5">
                    <span className="text-[#F4F4F5]">
                      Guest:{' '}
                      {activeRoom.guestUsername
                        ? `${activeRoom.guestUsername} (${activeRoom.guestRating ?? 1200})`
                        : 'Waiting for opponent...'}
                    </span>
                    {activeRoom.guestUid && (
                      <div className="flex items-center gap-2">
                        {activeRoom.aiAssistedAllowed && (
                          <span
                            className={
                              activeRoom.guestAiConsent ? 'text-emerald-400' : 'text-amber-300'
                            }
                          >
                            {activeRoom.guestAiConsent ? 'AI Consent OK' : 'Awaiting Consent'}
                          </span>
                        )}
                        <span
                          className={
                            activeRoom.guestReady ? 'text-emerald-400' : 'text-[#9297A3]'
                          }
                        >
                          {activeRoom.guestReady ? 'Ready' : 'Not Ready'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {activeRoom.guestUid === uid && (
                    <button
                      type="button"
                      onClick={async () => {
                        const nextReady = !activeRoom.guestReady;
                        const nextConsent = activeRoom.aiAssistedAllowed
                          ? true
                          : activeRoom.guestAiConsent;
                        const res = await realtimeMultiplayer.setRoomReady(
                          activeRoom.roomId,
                          nextReady,
                          nextConsent
                        );
                        setActiveRoom(res.room);
                      }}
                      className="rc-btn-neu flex-1 py-2.5 rounded-xl text-xs cursor-pointer"
                    >
                      {activeRoom.guestReady
                        ? 'Unready'
                        : activeRoom.aiAssistedAllowed
                          ? 'Ready & Consent AI-Assisted'
                          : 'Mark Ready'}
                    </button>
                  )}

                  {activeRoom.hostUid === uid && (
                    <button
                      type="button"
                      disabled={
                        !activeRoom.guestUid ||
                        !activeRoom.guestReady ||
                        (activeRoom.aiAssistedAllowed && !activeRoom.guestAiConsent)
                      }
                      onClick={async () => {
                        try {
                          const res = await realtimeMultiplayer.startRoomMatch(activeRoom.roomId);
                          setActiveRoom(null);
                          setChatMessages([]);
                          setHintMove(null);
                          setActiveGame(res.game, res.serverNowMs);
                          setScreen('game');
                        } catch (err) {
                          showToast(
                            err instanceof Error ? err.message : 'Unable to start room match.',
                            'error'
                          );
                        }
                      }}
                      className="rc-btn-gold flex-1 py-2.5 rounded-xl text-xs cursor-pointer disabled:opacity-40"
                    >
                      Start Match
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      await realtimeMultiplayer.leaveRoom(activeRoom.roomId).catch(() => {});
                      setActiveRoom(null);
                    }}
                    className="px-3 py-2.5 rounded-xl text-xs text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                  >
                    Leave
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rc-neu-recessed rounded-xl p-4 space-y-3">
                  <p className="text-xs font-semibold text-[#E8D5A3] flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Create Private Room</span>
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['random', 'w', 'b'] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setRoomColorPref(c)}
                        className={`py-1.5 rounded-lg text-xs cursor-pointer border ${
                          roomColorPref === c
                            ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#E8D5A3]'
                            : 'border-white/5 text-[#9297A3]'
                        }`}
                      >
                        {c === 'w' ? 'White' : c === 'b' ? 'Black' : 'Random'}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-center justify-between text-xs text-[#9297A3] cursor-pointer">
                    <span>Allow Spectators</span>
                    <input
                      type="checkbox"
                      checked={allowSpectators}
                      onChange={(e) => setAllowSpectators(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-xs text-emerald-300/90 cursor-pointer">
                    <span>AI-Assisted Private (Unrated)</span>
                    <input
                      type="checkbox"
                      checked={aiAssistedRoom}
                      onChange={(e) => setAiAssistedRoom(e.target.checked)}
                      className="accent-emerald-400"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleCreateRoom()}
                    className="rc-btn-gold w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Create Room ({selectedTc.label})</span>
                  </button>
                </div>

                <div className="rc-neu-recessed rounded-xl p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#E8D5A3]">Join Private Room</p>
                    <p className="text-xs text-[#9297A3]">
                      Enter a 6-character room code shared by your friend.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="ROOM CODE"
                      maxLength={10}
                      aria-label="Room Code"
                      className="flex-1 bg-[#08090D] border border-white/10 rounded-xl px-3 py-2.5 text-sm font-mono uppercase tracking-wider text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                    />
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleJoinRoom()}
                      className="rc-btn-neu px-4 py-2.5 rounded-xl text-xs font-medium cursor-pointer"
                    >
                      Join
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Card 2: Computer Practice, Local 2-Player & Training Drills */}
          <section className="rc-glass rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center">
                  <Bot className="w-5 h-5 text-[#D4AF37]" />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#F4F4F5]">
                    Solo, Local & Training
                  </h2>
                  <p className="text-xs text-[#9297A3]">
                    Instant offline play · Computer AI · Local 2-Player · ECO & Endgame Drills
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block text-xs text-[#9297A3]">
                Computer Strength
                <select
                  aria-label="Computer Strength"
                  value={botDifficulty}
                  onChange={(e) => setBotDifficulty(e.target.value as BotDifficulty)}
                  className="mt-1.5 w-full bg-[#0A0C11] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                >
                  {BOT_LEVELS.map((lvl) => (
                    <option key={lvl.id} value={lvl.id}>
                      {lvl.label} (~{lvl.rating})
                    </option>
                  ))}
                </select>
              </label>

              <div>
                <p className="text-xs text-[#9297A3] mb-1.5">Play As</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['w', 'random', 'b'] as const).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setBotColorPref(c)}
                      className={`py-2.5 rounded-xl text-xs font-medium cursor-pointer border ${
                        botColorPref === c
                          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#E8D5A3]'
                          : 'rc-neu-recessed border-white/5 text-[#9297A3]'
                      }`}
                    >
                      {c === 'w' ? 'White' : c === 'b' ? 'Black' : 'Random'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onStartBotMatch(selectedTc, botDifficulty, botColorPref)}
                className="rc-btn-gold py-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                <Bot className="w-4 h-4" />
                <span>Play vs Computer ({selectedTc.label})</span>
              </button>
              <button
                type="button"
                onClick={() => onStartLocalMatch(selectedTc)}
                className="rc-btn-neu py-3 rounded-xl text-xs font-semibold text-[#E8D5A3] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#D4AF37]" />
                <span>Local 2-Player ({selectedTc.label})</span>
              </button>
            </div>

            {/* Interactive Training Mode */}
            <div className="rc-neu-recessed rounded-xl p-4 space-y-3 border border-white/5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#E8D5A3] flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Training Mode (Openings & Endgames)</span>
                </p>
                <div className="flex gap-1 p-0.5 rounded-lg bg-[#08090D]">
                  <button
                    type="button"
                    onClick={() => setTrainingKind('opening')}
                    className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                      trainingKind === 'opening' ? 'bg-[#D4AF37] text-[#08090D]' : 'text-[#9297A3]'
                    }`}
                  >
                    ECO Openings
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrainingKind('endgame')}
                    className={`px-2.5 py-1 rounded text-[11px] cursor-pointer ${
                      trainingKind === 'endgame' ? 'bg-[#D4AF37] text-[#08090D]' : 'text-[#9297A3]'
                    }`}
                  >
                    Endgames
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                {trainingKind === 'opening' ? (
                  <select
                    aria-label="Training Opening"
                    value={selectedOpeningIdx}
                    onChange={(e) => setSelectedOpeningIdx(Number(e.target.value))}
                    className="flex-1 bg-[#08090D] border border-white/10 rounded-xl px-3 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                  >
                    {VERIFIED_OPENINGS.map((op, idx) => (
                      <option key={op.eco + op.name} value={idx}>
                        [{op.eco}] {lang === 'id' ? op.nameId : op.name} ({op.moves.join(' ')})
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    aria-label="Training Endgame Drill"
                    value={selectedEndgameIdx}
                    onChange={(e) => setSelectedEndgameIdx(Number(e.target.value))}
                    className="flex-1 bg-[#08090D] border border-white/10 rounded-xl px-3 py-2 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                  >
                    {ENDGAME_DRILLS.map((drill, idx) => (
                      <option key={drill.id} value={idx}>
                        {lang === 'id' ? drill.titleId : drill.title}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={handleLaunchTraining}
                  className="rc-btn-neu px-4 py-2 rounded-xl text-xs font-semibold text-[#D4AF37] whitespace-nowrap cursor-pointer"
                >
                  Start Drill
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Footer Watermark */}
        <footer className="py-3 text-center text-[11px] font-mono tracking-[0.16em] text-[#9297A3]/80">
          {t.watermark}
        </footer>
      </div>
    </div>
  );
}
