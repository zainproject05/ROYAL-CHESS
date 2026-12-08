import { Component, type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { Chess } from 'chess.js';
import { ExternalLink, Swords, X } from 'lucide-react';
import { AiProGateModal } from './components/AiProGateModal';
import { AiProPanel } from './components/AiProPanel';
import { ChessGameplayHUD } from './components/ChessGameplayHUD';
import { GameLobby } from './components/GameLobby';
import { LandingScreen } from './components/LandingScreen';
import {
  FriendsView,
  LeaderboardsView,
  ProfileView,
  SettingsView,
} from './components/SocialAndStatsViews';
import { StudioView } from './components/StudioView';
import { audioEngine } from './lib/audioEngine';
import { botController } from './lib/botController';
import { selectCandidateByProfile, stockfishService } from './lib/stockfishService';
import { getSupabaseClient, resolveInitialSupabaseSession, signInWithGoogleOAuth } from './lib/supabase';
import { voiceAssistant } from './lib/voiceAssistant';
import { realtimeMultiplayer } from './services/realtimeMultiplayer';
import {
  bootstrapPlayerAccount,
  fetchUserSocialState,
  submitReport,
  updateOnlineStatus,
} from './services/supabaseService';
import { BOT_LEVELS } from './shared/catalog';
import {
  createInitialGameState,
  normalizePositionKey,
  syncClocksAndCheckTimeout,
  validateAndApplyMove,
} from './shared/chessRules';
import {
  TIME_CONTROLS,
  type ArrowOverlay,
  type BotDifficulty,
  type EngineAnalysisResult,
  type PieceColor,
  type ServerGameState,
  type TimeControl,
} from './shared/chessTypes';
import { useGameStore } from './store/useGameStore';

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; message: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#08090D] text-[#F4F4F5] flex items-center justify-center p-6">
          <div className="rc-glass rounded-2xl p-8 max-w-md w-full text-center space-y-4">
            <h1 className="font-display text-2xl text-[#D4AF37] tracking-[0.14em]">ROYAL CHESS</h1>
            <p className="text-sm text-[#9297A3]">
              An unexpected rendering issue occurred: {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rc-btn-gold px-6 py-2.5 rounded-xl text-sm cursor-pointer"
            >
              Reload Arena
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function buildArrowsFromResult(
  result: EngineAnalysisResult | null,
  settings: ReturnType<typeof useGameStore.getState>['aiProSettings']
): ArrowOverlay[] {
  if (
    !result ||
    !settings.showArrows ||
    settings.operationMode === 'analysis_only' ||
    result.candidates.length === 0
  ) {
    return [];
  }

  const arrows: ArrowOverlay[] = [];
  const cands = result.candidates;

  if (settings.operationMode === 'mate_hunter') {
    if (result.mateSequence.found && result.mateSequence.lines[0]) {
      const mUci = result.mateSequence.lines[0].uci;
      if (mUci.length >= 4) {
        arrows.push({
          id: 'mate_seq',
          from: mUci.slice(0, 2),
          to: mUci.slice(2, 4),
          color: 'purple',
          opacity: 0.94,
        });
      }
    }
    if (cands[0]) {
      arrows.push({ id: 'best', from: cands[0].from, to: cands[0].to, color: 'gold', opacity: 0.88 });
    }
    return arrows;
  }

  if (settings.guidanceLevel === 'minimal') {
    if (cands[0]) {
      arrows.push({ id: 'best', from: cands[0].from, to: cands[0].to, color: 'gold', opacity: 0.92 });
    }
    return arrows;
  }

  if (settings.showGoldArrow && cands[0]) {
    arrows.push({ id: 'best', from: cands[0].from, to: cands[0].to, color: 'gold', opacity: 0.92 });
  }
  if (settings.showGreenArrow && cands[1]) {
    arrows.push({
      id: 'alt_1',
      from: cands[1].from,
      to: cands[1].to,
      color: 'green',
      opacity: 0.78,
    });
  }
  if (settings.guidanceLevel === 'professional' && settings.showBlueArrow) {
    const defCand = cands.find((c, i) => i > 0 && c.classification === 'safe_defensive');
    if (defCand) {
      arrows.push({
        id: 'def_1',
        from: defCand.from,
        to: defCand.to,
        color: 'blue',
        opacity: 0.72,
      });
    }
  }
  if (settings.showRedArrow) {
    const oppReply = cands[0]?.pvUci[1];
    if (oppReply && oppReply.length >= 4) {
      arrows.push({
        id: 'opp_threat',
        from: oppReply.slice(0, 2),
        to: oppReply.slice(2, 4),
        color: 'red',
        opacity: 0.75,
      });
    }
  }
  if (
    settings.guidanceLevel === 'professional' &&
    settings.showPurpleArrow &&
    result.mateSequence.found &&
    result.mateSequence.lines[0]
  ) {
    const mUci = result.mateSequence.lines[0].uci;
    if (mUci.length >= 4) {
      arrows.push({
        id: 'mate_seq',
        from: mUci.slice(0, 2),
        to: mUci.slice(2, 4),
        color: 'purple',
        opacity: 0.9,
      });
    }
  }
  return arrows;
}

function AppContent() {
  const {
    screen,
    setScreen,
    uid,
    publicProfile,
    setAuthState,
    setAuthLoading,
    setOnlineCount,
    setOnlineUsersMap,
    connectionState,
    setConnectionState,
    oauthExternalUrl,
    setOauthExternalUrl,
    setMatchmaking,
    activeRoom,
    setActiveRoom,
    activeGame,
    setActiveGame,
    setChatMessages,
    appendChatMessage,
    botDifficulty,
    setBotDifficulty,
    setBotThinking,
    setEvalCp,
    setHintMove,
    aiProToken,
    aiProUnlocked,
    aiProExpiresAtMs,
    aiProSettings,
    aiProAnalysis,
    aiProManualFen,
    aiProAutonomous,
    setAiProSettings,
    setAiProAnalysis,
    setAiProAnalyzing,
    setAiProManualFen,
    setAiProArrowOverlays,
    setAiProAutonomous,
    clearAiProSession,
    setNotifications,
    setIncomingRequests,
    setOutgoingRequests,
    setIncomingInvitations,
    liveChallenges,
    dismissLiveChallenge,
    toast,
    showToast,
    clearToast,
  } = useGameStore();

  const pendingRoomCodeRef = useRef<string | null>(null);
  const activeSyncedUidRef = useRef<string | null>(null);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const refreshedCompletedGameRef = useRef<string>('');
  const localConfigRef = useRef<TimeControl>(TIME_CONTROLS[4]);
  const botConfigRef = useRef<{
    tc: TimeControl;
    difficulty: BotDifficulty;
    playerColor: PieceColor;
    initialFen?: string;
    trainingTitle?: string;
  }>({
    tc: TIME_CONTROLS[4],
    difficulty: 'intermediate',
    playerColor: 'w',
  });

  // Determine whether AI PRO live engine assistance & autonomous play are permitted
  const { isAiProPermitted, blockedReason } = useMemo(() => {
    if (screen === 'studio' || !activeGame) {
      return { isAiProPermitted: true, blockedReason: undefined };
    }
    if (
      activeGame.mode === 'ai' ||
      activeGame.mode === 'local' ||
      activeGame.mode === 'training' ||
      activeGame.mode === 'ai_assisted' ||
      activeGame.status === 'completed'
    ) {
      return { isAiProPermitted: true, blockedReason: undefined };
    }
    return {
      isAiProPermitted: false,
      blockedReason:
        'Fair Play Guard: Live engine intelligence & autonomous play are disabled during standard human-vs-human matches. Complete the match for review or host an AI-Assisted Battle room.',
    };
  }, [activeGame, screen]);

  // Immediately stop autonomous play if context becomes disallowed
  useEffect(() => {
    if (!isAiProPermitted && aiProAutonomous.active) {
      setAiProAutonomous({ active: false, paused: false, busy: false });
    }
  }, [isAiProPermitted, aiProAutonomous.active, setAiProAutonomous]);

  // Sync body dataset.state for accessibility
  useEffect(() => {
    document.body.dataset.state =
      screen === 'landing' ? 'title' : screen === 'game' ? 'playing' : screen;
  }, [screen]);

  // Auto-dismiss toast after 4.2s
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => clearToast(), 4200);
    return () => window.clearTimeout(id);
  }, [toast, clearToast]);

  // Run Stockfish 19 NNUE analysis safely
  const runAiProAnalysis = useCallback(
    async (fenOverride?: string) => {
      const st = useGameStore.getState();
      if (!st.aiProUnlocked || !isAiProPermitted) return;
      const targetFen = fenOverride || st.aiProManualFen || st.activeGame?.fen;
      if (!targetFen) return;

      st.setAiProAnalyzing(true);
      try {
        const result = await stockfishService.analyze({
          fen: targetFen,
          settings: st.aiProSettings,
          aiProToken: st.aiProToken,
          onProgress: (partial) => {
            if (partial.engineBackend !== 'cancelled') {
              setAiProAnalysis(partial);
              setAiProArrowOverlays(
                buildArrowsFromResult(partial, useGameStore.getState().aiProSettings)
              );
            }
          },
        });
        if (result.engineBackend !== 'cancelled') {
          setAiProAnalysis(result);
          setAiProArrowOverlays(
            buildArrowsFromResult(result, useGameStore.getState().aiProSettings)
          );
          if (useGameStore.getState().aiProSettings.voiceEnabled) {
            voiceAssistant.announceAnalysis(
              result,
              useGameStore.getState().aiProSettings.explanationLanguage,
              useGameStore.getState().aiProSettings.voiceVolume,
              useGameStore.getState().aiProSettings.voiceRate
            );
          }
        }
      } catch (err) {
        if (err instanceof Error && err.message) {
          showToast(err.message, 'error');
        }
      } finally {
        setAiProAnalyzing(false);
      }
    },
    [isAiProPermitted, setAiProAnalysis, setAiProAnalyzing, setAiProArrowOverlays, showToast]
  );

  // Sync 3D arrow overlays when settings change
  useEffect(() => {
    if (!aiProUnlocked || !isAiProPermitted) {
      setAiProArrowOverlays([]);
      return;
    }
    setAiProArrowOverlays(buildArrowsFromResult(aiProAnalysis, aiProSettings));
  }, [aiProUnlocked, isAiProPermitted, aiProAnalysis, aiProSettings, setAiProArrowOverlays]);

  // Auto-analyze whenever live match FEN updates while AI PRO is unlocked & permitted
  useEffect(() => {
    if (!aiProUnlocked || !isAiProPermitted || !aiProSettings.autoAnalyze) return;
    const targetFen = aiProManualFen || activeGame?.fen;
    if (!targetFen) return;
    void runAiProAnalysis(targetFen);
  }, [
    aiProUnlocked,
    isAiProPermitted,
    aiProSettings.autoAnalyze,
    aiProSettings.level,
    aiProSettings.multiPv,
    aiProSettings.customDepth,
    aiProManualFen,
    activeGame?.fen,
    runAiProAnalysis,
  ]);

  // Auto-expire AI PRO privileged session
  useEffect(() => {
    if (!aiProUnlocked || !aiProExpiresAtMs) return;
    const msLeft = aiProExpiresAtMs - Date.now();
    if (msLeft <= 0) {
      clearAiProSession();
      return;
    }
    const id = window.setTimeout(() => {
      clearAiProSession();
      showToast('AI PRO session expired. Press A+S+D to unlock again.', 'info');
    }, msLeft);
    return () => window.clearTimeout(id);
  }, [aiProUnlocked, aiProExpiresAtMs, clearAiProSession, showToast]);

  // Exclusive Keyboard Shortcut: A + S + D (simultaneous OR sequential within 1.5s) & ESC
  useEffect(() => {
    const heldKeys = new Set<string>();
    let seqBuffer: Array<{ k: string; t: number }> = [];
    let lastTriggerMs = 0;

    const isEditableTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        el.isContentEditable
      );
    };

    const toggleAiPro = () => {
      const now = Date.now();
      if (now - lastTriggerMs < 350) return;
      lastTriggerMs = now;

      const st = useGameStore.getState();
      if (st.aiProUnlocked) {
        st.setAiProPanelOpen(!st.aiProPanelOpen);
      } else {
        st.setAiProGateOpen(!st.aiProGateOpen);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const st = useGameStore.getState();
        if (st.aiProGateOpen) {
          st.setAiProGateOpen(false);
          return;
        }
        if (st.aiProPanelOpen) {
          st.setAiProPanelOpen(false);
          return;
        }
        return;
      }

      if (isEditableTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key !== 'a' && key !== 's' && key !== 'd') {
        seqBuffer = [];
        return;
      }

      heldKeys.add(key);
      if (heldKeys.has('a') && heldKeys.has('s') && heldKeys.has('d')) {
        heldKeys.clear();
        seqBuffer = [];
        e.preventDefault();
        toggleAiPro();
        return;
      }

      const now = Date.now();
      seqBuffer = [...seqBuffer.filter((item) => now - item.t <= 1500), { k: key, t: now }];
      if (seqBuffer.length >= 3) {
        const last3 = seqBuffer.slice(-3);
        if (
          last3[0].k === 'a' &&
          last3[1].k === 's' &&
          last3[2].k === 'd' &&
          last3[2].t - last3[0].t <= 1500
        ) {
          seqBuffer = [];
          heldKeys.clear();
          e.preventDefault();
          toggleAiPro();
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeys.delete(e.key.toLowerCase());
    };

    const onBlur = () => {
      heldKeys.clear();
      seqBuffer = [];
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Start Practice vs Computer OR Training Mode match
  const handleStartBotMatch = useCallback(
    (
      tc: TimeControl,
      difficulty: BotDifficulty,
      colorPref: PieceColor | 'random',
      initialFen?: string,
      trainingTitle?: string
    ) => {
      const playerColor: PieceColor =
        colorPref === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : colorPref;
      botConfigRef.current = { tc, difficulty, playerColor, initialFen, trainingTitle };
      setBotDifficulty(difficulty);

      const botSpec = BOT_LEVELS.find((b) => b.id === difficulty) || BOT_LEVELS[2];
      const storeState = useGameStore.getState();
      const humanName = storeState.publicProfile?.username || 'You';
      const humanRating = storeState.publicProfile?.rapidRating || 1200;

      const humanSlot = {
        uid: 'local_player',
        username: humanName,
        displayName: humanName,
        avatarUrl: storeState.publicProfile?.avatarUrl || '',
        rating: humanRating,
        connected: true,
        disconnectedAtMs: null,
      };
      const botSlot = {
        uid: 'bot_engine',
        username: trainingTitle ? `Trainer (${botSpec.label})` : `Royal AI (${botSpec.label})`,
        displayName: trainingTitle ? trainingTitle : `Royal AI (${botSpec.label})`,
        avatarUrl: '',
        rating: botSpec.rating,
        connected: true,
        disconnectedAtMs: null,
      };

      const game = createInitialGameState({
        id: `${trainingTitle ? 'train' : 'ai'}_${Date.now()}`,
        mode: trainingTitle ? 'training' : 'ai',
        category: tc.category,
        timeControlId: tc.id,
        initialMs: tc.initialMs,
        incrementMs: tc.incrementMs,
        white: playerColor === 'w' ? humanSlot : botSlot,
        black: playerColor === 'b' ? humanSlot : botSlot,
        allowSpectators: false,
      });

      if (initialFen) {
        try {
          const parsed = new Chess(initialFen);
          game.fen = parsed.fen();
          game.turn = parsed.turn() as PieceColor;
          game.fenHistory = [normalizePositionKey(game.fen)];
        } catch {
          // Fall back to standard initial FEN if malformed
        }
      }

      setHintMove(null);
      setEvalCp(0);
      setBotThinking(false);
      setChatMessages([]);
      setAiProManualFen(null);
      setActiveGame(game, Date.now());
      setScreen('game');
    },
    [
      setActiveGame,
      setAiProManualFen,
      setBotDifficulty,
      setBotThinking,
      setChatMessages,
      setEvalCp,
      setHintMove,
      setScreen,
    ]
  );

  // Start Local 2-Player Over-the-Board Match
  const handleStartLocalMatch = useCallback(
    (tc: TimeControl) => {
      localConfigRef.current = tc;
      const whiteSlot = {
        uid: 'local_w',
        username: 'Player 1 (White)',
        displayName: 'Player 1 (White)',
        avatarUrl: '',
        rating: 1200,
        connected: true,
        disconnectedAtMs: null,
      };
      const blackSlot = {
        uid: 'local_b',
        username: 'Player 2 (Black)',
        displayName: 'Player 2 (Black)',
        avatarUrl: '',
        rating: 1200,
        connected: true,
        disconnectedAtMs: null,
      };

      const game = createInitialGameState({
        id: `local_${Date.now()}`,
        mode: 'local',
        category: tc.category,
        timeControlId: tc.id,
        initialMs: tc.initialMs,
        incrementMs: tc.incrementMs,
        white: whiteSlot,
        black: blackSlot,
        allowSpectators: false,
      });

      setHintMove(null);
      setEvalCp(0);
      setBotThinking(false);
      setChatMessages([]);
      setAiProManualFen(null);
      setActiveGame(game, Date.now());
      setScreen('game');
    },
    [setActiveGame, setAiProManualFen, setBotThinking, setChatMessages, setEvalCp, setHintMove, setScreen]
  );

  // Parse query params (?autostart=1 | ?autostart=game | ?room=CODE) on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      const cleanCode = roomParam.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanCode.length >= 4) {
        pendingRoomCodeRef.current = cleanCode;
        try {
          window.sessionStorage.setItem('rc_pending_room_code', cleanCode);
        } catch {
          // Ignore storage errors
        }
        setScreen('lobby');
      }
    } else {
      try {
        const storedCode = window.sessionStorage.getItem('rc_pending_room_code');
        if (storedCode) {
          pendingRoomCodeRef.current = storedCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        }
      } catch {
        // Ignore storage errors
      }
      if (params.get('autostart') === 'game') {
        handleStartBotMatch(TIME_CONTROLS[4], 'intermediate', 'w');
      } else if (params.get('autostart') === '1') {
        setScreen('lobby');
      }
    }
  }, [handleStartBotMatch, setScreen]);

  // Bootstrap Supabase Auth + User Realtime Listeners + Active Match Recovery
  useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) {
      setAuthState({ authReady: true, uid: null, publicProfile: null });
      return;
    }

    let cancelled = false;

    const refreshSocial = async (playerUid: string) => {
      try {
        const social = await fetchUserSocialState(playerUid);
        if (cancelled) return;
        setIncomingRequests(social.requests);
        setOutgoingRequests(social.outgoingRequests);
        setIncomingInvitations(social.invitations);
        setNotifications(social.notifications);
      } catch {
        // Ignore transient fetch errors
      }
    };

    const syncAuthenticatedSession = async (displayNameHint?: string) => {
      try {
        const data = await bootstrapPlayerAccount(displayNameHint);
        if (cancelled) return;

        setOauthExternalUrl(null);
        setAuthLoading(false);
        setAuthState({
          authReady: true,
          uid: data.publicProfile.uid,
          publicProfile: data.publicProfile,
          preferences: data.preferences,
          privateMeta: data.privateMeta,
        });
        audioEngine.updatePreferences(data.preferences);
        setAiProSettings(data.aiProSettings);
        void updateOnlineStatus(data.publicProfile.uid, 'online');
        void refreshSocial(data.publicProfile.uid);

        realtimeMultiplayer.subscribeUserStreams(data.publicProfile, {
          onGameCreatedOrUpdated: (game, serverNowMs) => {
            setMatchmaking('idle', '');
            setActiveRoom(null);
            setHintMove(null);
            setActiveGame(game, serverNowMs);
            setScreen('game');
            audioEngine.playNotification();
          },
          onSocialChange: () => {
            void refreshSocial(data.publicProfile.uid);
            audioEngine.playNotification();
          },
          onPresenceMap: (count, usersMap) => {
            setOnlineCount(count);
            setOnlineUsersMap(usersMap);
          },
        });

        try {
          const rec = await realtimeMultiplayer.recoverActiveMatch();
          if (cancelled) return;
          if (rec.game && rec.game.status === 'active') {
            setActiveGame(rec.game, rec.serverNowMs);
            setChatMessages(rec.messages || []);
            setScreen('game');
            showToast('Reconnected to your active match.', 'success');
          } else {
            let pendingCode = pendingRoomCodeRef.current;
            if (!pendingCode) {
              try {
                pendingCode = window.sessionStorage.getItem('rc_pending_room_code');
              } catch {
                pendingCode = null;
              }
            }
            if (pendingCode) {
              pendingRoomCodeRef.current = null;
              try {
                window.sessionStorage.removeItem('rc_pending_room_code');
              } catch {
                // Ignore
              }
              const res = await realtimeMultiplayer.joinRoom(pendingCode);
              if (!cancelled) {
                setActiveRoom(res.room);
                setScreen('lobby');
                showToast(`Joined private room ${res.room.roomCode}.`, 'success');
              }
            }
          }
        } catch {
          // Non-fatal active match recovery skip
        }
      } catch (err) {
        activeSyncedUidRef.current = null;
        if (!cancelled) {
          setAuthLoading(false);
          setAuthState({ authReady: true, uid: null, publicProfile: null });
          showToast(
            err instanceof Error ? err.message : 'Unable to load player profile.',
            'error'
          );
        }
      }
    };

    const ensureSessionSynced = (targetUid: string, displayNameHint?: string) => {
      if (activeSyncedUidRef.current === targetUid) {
        return syncInFlightRef.current ?? Promise.resolve();
      }
      activeSyncedUidRef.current = targetUid;
      const promise = syncAuthenticatedSession(displayNameHint).finally(() => {
        if (syncInFlightRef.current === promise) {
          syncInFlightRef.current = null;
        }
      });
      syncInFlightRef.current = promise;
      return promise;
    };

    const handleSignedOut = () => {
      activeSyncedUidRef.current = null;
      syncInFlightRef.current = null;
      realtimeMultiplayer.disconnectAll();
      clearAiProSession();
      voiceAssistant.stop();
      setAuthLoading(false);
      setOauthExternalUrl(null);
      setAuthState({ authReady: true, uid: null, publicProfile: null });
      setNotifications([]);
      setIncomingRequests([]);
      setOutgoingRequests([]);
      setIncomingInvitations([]);
      setOnlineCount(0);
      setOnlineUsersMap({});
    };

    void resolveInitialSupabaseSession(sb).then(({ session, oauthError }) => {
      if (cancelled) return;
      if (oauthError) {
        showToast(`Google Sign-In did not complete: ${oauthError}`, 'error');
      }
      if (!session?.user) {
        handleSignedOut();
      } else {
        const hint =
          (session.user.user_metadata?.full_name as string | undefined) ||
          session.user.email?.split('@')[0];
        void ensureSessionSynced(session.user.id, hint);
      }
    });

    const { data: authSub } = sb.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === 'SIGNED_OUT') {
        handleSignedOut();
        return;
      }
      if (!session?.user) {
        if (event !== 'INITIAL_SESSION') {
          handleSignedOut();
        }
        return;
      }
      if (event === 'TOKEN_REFRESHED' && activeSyncedUidRef.current === session.user.id) {
        return;
      }
      if (
        event === 'INITIAL_SESSION' ||
        event === 'SIGNED_IN' ||
        event === 'USER_UPDATED' ||
        event === 'TOKEN_REFRESHED'
      ) {
        const hint =
          (session.user.user_metadata?.full_name as string | undefined) ||
          session.user.email?.split('@')[0];
        void ensureSessionSynced(session.user.id, hint);
      }
    });

    return () => {
      cancelled = true;
      activeSyncedUidRef.current = null;
      syncInFlightRef.current = null;
      authSub.subscription.unsubscribe();
      realtimeMultiplayer.disconnectAll();
    };
  }, [
    clearAiProSession,
    setActiveGame,
    setActiveRoom,
    setAiProSettings,
    setAuthLoading,
    setAuthState,
    setChatMessages,
    setHintMove,
    setIncomingInvitations,
    setIncomingRequests,
    setMatchmaking,
    setNotifications,
    setOauthExternalUrl,
    setOnlineCount,
    setOnlineUsersMap,
    setOutgoingRequests,
    setScreen,
    showToast,
  ]);

  // Subscribe to Active Room updates & start redirect
  useEffect(() => {
    if (!activeRoom?.roomId) {
      realtimeMultiplayer.unsubscribeRoom();
      return;
    }

    realtimeMultiplayer.subscribeRoom(activeRoom.roomId, {
      onRoomUpdate: (updated) => setActiveRoom(updated),
      onGameStarted: (gameId) => {
        void realtimeMultiplayer
          .syncGame(gameId)
          .then((res) => {
            setActiveRoom(null);
            setChatMessages(res.messages || []);
            setHintMove(null);
            setActiveGame(res.game, res.serverNowMs);
            setScreen('game');
            audioEngine.playNotification();
          })
          .catch(() => {});
      },
    });

    return () => {
      realtimeMultiplayer.unsubscribeRoom();
    };
  }, [activeRoom?.roomId, setActiveGame, setActiveRoom, setChatMessages, setHintMove, setScreen]);

  // Subscribe to Active Online Match updates & chat
  useEffect(() => {
    if (!activeGame || activeGame.mode === 'ai' || activeGame.mode === 'local' || activeGame.mode === 'training') {
      realtimeMultiplayer.unsubscribeActiveGame();
      void realtimeMultiplayer.updatePresenceStatus('online');
      return;
    }

    if (uid && activeGame.status === 'active') {
      void updateOnlineStatus(uid, 'ingame');
      void realtimeMultiplayer.updatePresenceStatus('ingame');
    } else {
      void realtimeMultiplayer.updatePresenceStatus('online');
    }

    realtimeMultiplayer.subscribeActiveGame(activeGame.id, {
      onGameUpdate: (game, serverNowMs) => setActiveGame(game, serverNowMs),
      onChatMessage: (msg) => appendChatMessage(msg),
      onConnectionState: (cState) => setConnectionState(cState),
    });

    return () => {
      realtimeMultiplayer.unsubscribeActiveGame();
      void realtimeMultiplayer.updatePresenceStatus('online');
      if (uid) {
        void updateOnlineStatus(uid, 'online');
      }
    };
  }, [activeGame?.id, activeGame?.mode, activeGame?.status, uid, appendChatMessage, setActiveGame, setConnectionState]);

  // Network offline/online, tab focus & fallback sync recovery for active online matches
  useEffect(() => {
    const syncActiveOnlineMatch = async (announceRestore: boolean) => {
      const st = useGameStore.getState();
      if (st.oauthExternalUrl) {
        const sb = getSupabaseClient();
        if (sb) {
          await sb.auth.getSession().catch(() => {});
        }
      }
      const g = useGameStore.getState().activeGame;
      if (!g || g.mode === 'ai' || g.mode === 'local' || g.mode === 'training') return;
      try {
        const res = await realtimeMultiplayer.syncGame(g.id);
        setActiveGame(res.game, res.serverNowMs);
        setConnectionState('connected');
        if (announceRestore) {
          showToast('Connection restored', 'success');
        }
      } catch {
        // Ignore transient failure while reconnecting
      }
    };

    const handleOnline = () => {
      const wasOffline = useGameStore.getState().connectionState !== 'connected';
      setConnectionState('connected');
      void syncActiveOnlineMatch(wasOffline);
    };

    const handleOffline = () => {
      setConnectionState('disconnected');
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        const wasOffline = useGameStore.getState().connectionState !== 'connected';
        void syncActiveOnlineMatch(wasOffline);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [setActiveGame, setConnectionState, showToast]);

  // 12-second fallback polling ONLY while an active online match is disconnected/reconnecting
  useEffect(() => {
    if (
      !activeGame ||
      activeGame.mode === 'ai' ||
      activeGame.mode === 'local' ||
      activeGame.mode === 'training' ||
      activeGame.status !== 'active' ||
      connectionState === 'connected'
    ) {
      return;
    }

    const id = window.setInterval(() => {
      void realtimeMultiplayer
        .syncGame(activeGame.id)
        .then((res) => {
          setActiveGame(res.game, res.serverNowMs);
        })
        .catch(() => {});
    }, 12000);

    return () => window.clearInterval(id);
  }, [activeGame?.id, activeGame?.mode, activeGame?.status, connectionState, setActiveGame]);

  // Refresh player profile ratings & stats once when an online match finishes
  useEffect(() => {
    if (
      !activeGame ||
      !uid ||
      activeGame.mode === 'ai' ||
      activeGame.mode === 'local' ||
      activeGame.mode === 'training' ||
      activeGame.status !== 'completed'
    ) {
      return;
    }
    if (refreshedCompletedGameRef.current === activeGame.id) return;
    refreshedCompletedGameRef.current = activeGame.id;

    void bootstrapPlayerAccount()
      .then((res) => {
        setAuthState({
          authReady: true,
          uid: res.publicProfile.uid,
          publicProfile: res.publicProfile,
          preferences: res.preferences,
          privateMeta: res.privateMeta,
        });
      })
      .catch(() => {});
  }, [activeGame, uid, setAuthState]);

  // Bot Engine Turn Loop (Practice vs AI & Training Mode)
  useEffect(() => {
    if (
      !activeGame ||
      (activeGame.mode !== 'ai' && activeGame.mode !== 'training') ||
      activeGame.status !== 'active'
    ) {
      return;
    }
    const botColor: PieceColor = activeGame.white.uid === 'bot_engine' ? 'w' : 'b';
    if (activeGame.turn !== botColor) return;

    let cancelled = false;
    setBotThinking(true);

    const timer = window.setTimeout(async () => {
      const res = await botController.computeBestMove(activeGame.fen, botDifficulty);
      if (cancelled) return;
      setBotThinking(false);
      setEvalCp(res.evalCp);
      if (!res.bestMove) return;

      const latest = useGameStore.getState().activeGame;
      if (!latest || latest.id !== activeGame.id || latest.status !== 'active') return;

      const applied = validateAndApplyMove(
        latest,
        'bot_engine',
        {
          from: res.bestMove.from,
          to: res.bestMove.to,
          promotion: res.bestMove.promotion,
          expectedSeq: latest.moveSeq,
        },
        Date.now()
      );
      if (applied.ok) {
        setActiveGame(applied.state, Date.now());
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setBotThinking(false);
    };
  }, [
    activeGame?.id,
    activeGame?.fen,
    activeGame?.turn,
    activeGame?.status,
    activeGame?.mode,
    botDifficulty,
    setActiveGame,
    setBotThinking,
    setEvalCp,
  ]);

  // Local / AI / Training Clock Expiration Watcher
  useEffect(() => {
    if (
      !activeGame ||
      (activeGame.mode !== 'ai' && activeGame.mode !== 'local' && activeGame.mode !== 'training')
    ) {
      return;
    }
    if (activeGame.status !== 'active' || activeGame.initialMs <= 0 || activeGame.moveSeq === 0) return;

    const id = window.setInterval(() => {
      const current = useGameStore.getState().activeGame;
      if (!current || current.status !== 'active') return;
      const synced = syncClocksAndCheckTimeout(current, Date.now());
      if (synced.status === 'completed') {
        setActiveGame(synced, Date.now());
      }
    }, 500);

    return () => window.clearInterval(id);
  }, [
    activeGame?.id,
    activeGame?.status,
    activeGame?.mode,
    activeGame?.initialMs,
    activeGame?.moveSeq,
    setActiveGame,
  ]);

  const handleMoveAttempt = useCallback(
    (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => {
      const game = useGameStore.getState().activeGame;
      if (!game || game.status !== 'active') return;
      setHintMove(null);

      if (game.mode === 'ai' || game.mode === 'local' || game.mode === 'training') {
        const moverUid =
          game.mode === 'local'
            ? game.turn === 'w'
              ? game.white.uid
              : game.black.uid
            : 'local_player';

        const res = validateAndApplyMove(
          game,
          moverUid,
          { from, to, promotion, expectedSeq: game.moveSeq },
          Date.now()
        );
        if (!res.ok) {
          showToast(res.error || 'Illegal move.', 'error');
          return;
        }
        setActiveGame(res.state, Date.now());
        if ((game.mode === 'ai' || game.mode === 'training') && res.state.status === 'active') {
          void botController.evaluatePosition(res.state.fen).then((e) => setEvalCp(e.evalCp));
        }
        return;
      }

      void realtimeMultiplayer
        .submitMove({
          gameId: game.id,
          from,
          to,
          promotion,
          expectedSeq: game.moveSeq,
        })
        .then((res) => {
          setActiveGame(res.game, res.serverNowMs);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : 'Move rejected.', 'error');
          void realtimeMultiplayer.syncGame(game.id).then((synced) => {
            setActiveGame(synced.game, synced.serverNowMs);
          }).catch(() => {});
        });
    },
    [setActiveGame, setEvalCp, setHintMove, showToast]
  );

  // Autonomous Play Execution Loop (Practice, Local, Training, Consented AI-Assisted only)
  useEffect(() => {
    if (
      !aiProUnlocked ||
      !aiProAutonomous.active ||
      aiProAutonomous.paused ||
      !isAiProPermitted ||
      !activeGame ||
      activeGame.status !== 'active'
    ) {
      return;
    }

    const humanSide: PieceColor | null =
      activeGame.mode === 'local'
        ? null
        : activeGame.mode === 'ai' || activeGame.mode === 'training'
          ? activeGame.white.uid === 'local_player'
            ? 'w'
            : 'b'
          : activeGame.white.uid === uid
            ? 'w'
            : activeGame.black.uid === uid
              ? 'b'
              : null;

    const shouldMove =
      activeGame.mode === 'local'
        ? aiProAutonomous.side === 'both' || activeGame.turn === aiProAutonomous.side
        : humanSide !== null &&
          activeGame.turn === humanSide &&
          (aiProAutonomous.side === 'both' || aiProAutonomous.side === humanSide);

    if (!shouldMove) return;

    let cancelled = false;
    const delayMs =
      aiProAutonomous.pacing === 'relaxed'
        ? 1700
        : aiProAutonomous.pacing === 'fast'
          ? 260
          : 800;

    setAiProAutonomous({ busy: true });

    const timer = window.setTimeout(async () => {
      try {
        const st = useGameStore.getState();
        const result = await stockfishService.analyze({
          fen: activeGame.fen,
          settings: {
            ...st.aiProSettings,
            multiPv: Math.max(3, st.aiProSettings.multiPv),
          },
          aiProToken: st.aiProToken,
        });

        if (cancelled) return;
        const latest = useGameStore.getState();
        const latestGame = latest.activeGame;
        if (
          !latest.aiProAutonomous.active ||
          latest.aiProAutonomous.paused ||
          !latestGame ||
          latestGame.id !== activeGame.id ||
          latestGame.status !== 'active' ||
          latestGame.turn !== activeGame.turn
        ) {
          return;
        }

        const cand = selectCandidateByProfile(result, latest.aiProSettings.strategicProfile);
        if (cand) {
          setAiProAnalysis(result);
          handleMoveAttempt(cand.from, cand.to, cand.promotion);
        }
      } catch (err) {
        if (!cancelled) {
          showToast(
            err instanceof Error ? err.message : 'Autonomous engine paused due to analysis error.',
            'error'
          );
          setAiProAutonomous({ paused: true });
        }
      } finally {
        if (!cancelled) {
          setAiProAutonomous({ busy: false });
        }
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setAiProAutonomous({ busy: false });
    };
  }, [
    aiProUnlocked,
    aiProAutonomous.active,
    aiProAutonomous.paused,
    aiProAutonomous.side,
    aiProAutonomous.pacing,
    isAiProPermitted,
    activeGame?.id,
    activeGame?.fen,
    activeGame?.turn,
    activeGame?.status,
    activeGame?.mode,
    uid,
    handleMoveAttempt,
    setAiProAnalysis,
    setAiProAutonomous,
    showToast,
  ]);

  const handleGoogleSignIn = async () => {
    setAuthLoading(true);
    try {
      const res = await signInWithGoogleOAuth();
      if (res.mode === 'external_tab' && res.url) {
        setOauthExternalUrl(res.url);
        setAuthLoading(false);
        showToast('Embedded preview detected. Continue Google Sign-In in a new tab.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Google Sign-In failed.', 'error');
      setAuthLoading(false);
    }
  };

  const handleRequestHint = async () => {
    if (
      !activeGame ||
      (activeGame.mode !== 'ai' && activeGame.mode !== 'local' && activeGame.mode !== 'training')
    ) {
      return;
    }
    const res = await botController.evaluatePosition(activeGame.fen);
    setEvalCp(res.evalCp);
    if (res.bestMove) {
      setHintMove({ from: res.bestMove.from, to: res.bestMove.to, san: res.bestMove.san });
      showToast(`Suggested Move: ${res.bestMove.san}`, 'info');
    }
  };

  const handleUndoPractice = () => {
    if (
      !activeGame ||
      (activeGame.mode !== 'ai' && activeGame.mode !== 'local' && activeGame.mode !== 'training')
    ) {
      return;
    }
    if (activeGame.moves.length === 0) return;

    const stepsBack =
      (activeGame.mode === 'ai' || activeGame.mode === 'training') && activeGame.moves.length >= 2
        ? 2
        : 1;
    const targetMoves = activeGame.moves.slice(0, activeGame.moves.length - stepsBack);
    let rebuilt: ServerGameState = createInitialGameState({
      id: activeGame.id,
      mode: activeGame.mode,
      category: activeGame.category,
      timeControlId: activeGame.timeControlId,
      initialMs: activeGame.initialMs,
      incrementMs: activeGame.incrementMs,
      white: activeGame.white,
      black: activeGame.black,
      allowSpectators: false,
      nowMs: activeGame.startedAtMs,
    });

    if (activeGame.mode === 'training' && botConfigRef.current.initialFen) {
      try {
        const parsed = new Chess(botConfigRef.current.initialFen);
        rebuilt.fen = parsed.fen();
        rebuilt.turn = parsed.turn() as PieceColor;
        rebuilt.fenHistory = [normalizePositionKey(rebuilt.fen)];
      } catch {
        // Ignore invalid override
      }
    }

    for (const m of targetMoves) {
      const moverUid = m.byColor === 'w' ? rebuilt.white.uid : rebuilt.black.uid;
      const step = validateAndApplyMove(
        rebuilt,
        moverUid,
        { from: m.from, to: m.to, promotion: m.promotion },
        m.timestampMs
      );
      if (step.ok) rebuilt = step.state;
    }
    setHintMove(null);
    setActiveGame(rebuilt, Date.now());
  };

  const handleRestartPractice = () => {
    if (!activeGame) return;
    if (activeGame.mode === 'local') {
      handleStartLocalMatch(localConfigRef.current);
      return;
    }
    handleStartBotMatch(
      botConfigRef.current.tc,
      botDifficulty,
      botConfigRef.current.playerColor,
      botConfigRef.current.initialFen,
      botConfigRef.current.trainingTitle
    );
  };

  const handleOnlineGameAction = async (
    action: 'resign' | 'offer_draw' | 'respond_draw' | 'claim_draw' | 'rematch',
    accept?: boolean
  ) => {
    if (!activeGame) return;
    try {
      const res = await realtimeMultiplayer.performGameAction(action, activeGame.id, accept);
      if (res.rematchGame) {
        setChatMessages([]);
        setHintMove(null);
        setActiveGame(res.rematchGame, res.serverNowMs);
        showToast('Rematch started!', 'success');
      } else {
        setActiveGame(res.game, res.serverNowMs);
        if (action === 'offer_draw') showToast('Draw offer sent.', 'info');
        if (action === 'rematch') showToast('Rematch requested.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const handleSendChat = (text: string) => {
    if (!activeGame) return;
    if (activeGame.mode === 'ai' || activeGame.mode === 'local' || activeGame.mode === 'training') {
      appendChatMessage({
        id: `local_${Date.now()}`,
        gameId: activeGame.id,
        senderUid: uid || 'local_player',
        senderUsername: publicProfile?.username || 'You',
        text,
        timestampMs: Date.now(),
      });
      return;
    }

    void realtimeMultiplayer.sendChatMessage(activeGame.id, text).catch((err) => {
      showToast(err instanceof Error ? err.message : 'Unable to send message.', 'error');
    });
  };

  const handleReportOpponent = async (reason: string) => {
    if (!uid || !activeGame) {
      showToast('Sign in with Google to submit a player report.', 'info');
      return;
    }
    const targetUid = activeGame.white.uid === uid ? activeGame.black.uid : activeGame.white.uid;
    try {
      await submitReport(uid, targetUid, reason, `Reported during match ${activeGame.id}`, activeGame.id);
      showToast('Report submitted for moderation review.', 'success');
    } catch {
      showToast('Unable to submit report right now.', 'error');
    }
  };

  return (
    <div className="min-h-screen bg-[#08090D] text-[#F4F4F5]">
      {screen === 'landing' && (
        <LandingScreen
          onGoogleSignIn={() => void handleGoogleSignIn()}
          onEnterLobby={() => setScreen('lobby')}
          onQuickComputerMatch={() => handleStartBotMatch(TIME_CONTROLS[4], botDifficulty, 'w')}
        />
      )}

      {screen === 'lobby' && (
        <GameLobby
          onGoogleSignIn={() => void handleGoogleSignIn()}
          onStartBotMatch={handleStartBotMatch}
          onStartLocalMatch={handleStartLocalMatch}
        />
      )}

      {screen === 'studio' && <StudioView />}

      {screen === 'game' && (
        <ChessGameplayHUD
          onMoveAttempt={handleMoveAttempt}
          onResign={() => void handleOnlineGameAction('resign')}
          onOfferDraw={() => void handleOnlineGameAction('offer_draw')}
          onRespondDraw={(accept) => void handleOnlineGameAction('respond_draw', accept)}
          onClaimDraw={() => void handleOnlineGameAction('claim_draw')}
          onRematch={() => void handleOnlineGameAction('rematch')}
          onSendChat={handleSendChat}
          onRequestHint={() => void handleRequestHint()}
          onUndoPractice={handleUndoPractice}
          onRestartPractice={handleRestartPractice}
          onReportOpponent={(reason) => void handleReportOpponent(reason)}
        />
      )}

      {screen === 'friends' && <FriendsView onGoogleSignIn={() => void handleGoogleSignIn()} />}
      {screen === 'leaderboards' && (
        <LeaderboardsView onGoogleSignIn={() => void handleGoogleSignIn()} />
      )}
      {screen === 'profile' && <ProfileView onGoogleSignIn={() => void handleGoogleSignIn()} />}
      {screen === 'settings' && <SettingsView onGoogleSignIn={() => void handleGoogleSignIn()} />}

      {/* Hidden AI PRO Gate & Workstation (Activated ONLY via A + S + D) */}
      <AiProGateModal />
      <AiProPanel
        isPermitted={isAiProPermitted}
        blockedReason={blockedReason}
        onRunAnalysis={(fenOverride) => void runAiProAnalysis(fenOverride)}
      />

      {/* Embedded Iframe External Google OAuth Fallback Banner */}
      {oauthExternalUrl && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm w-[calc(100%-2.5rem)] rc-glass rounded-2xl p-4 border border-[#D4AF37]/60 shadow-2xl space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-medium text-[#E8D5A3]">Complete Google Sign-In</p>
              <p className="text-xs text-[#9297A3] mt-0.5">
                Google OAuth cannot render inside an embedded preview frame. Open Sign-In in a standalone tab, then return here.
              </p>
            </div>
            <button
              type="button"
              aria-label="Dismiss Google Sign-In banner"
              onClick={() => setOauthExternalUrl(null)}
              className="text-[#9297A3] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <a
            href={oauthExternalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rc-btn-gold w-full py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Continue Google Sign-In
          </a>
        </div>
      )}

      {/* Live Incoming Challenge Banner */}
      {liveChallenges.length > 0 && (
        <div className="fixed bottom-5 left-5 z-50 max-w-sm w-[calc(100%-2.5rem)] space-y-2">
          {liveChallenges.slice(0, 2).map((chal) => (
            <div
              key={chal.id}
              className="rc-glass rounded-2xl p-4 border border-[#D4AF37]/60 flex items-center justify-between gap-3 shadow-2xl"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Swords className="w-5 h-5 text-[#D4AF37] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#F4F4F5] truncate">
                    {chal.fromUsername} challenged you
                  </p>
                  <p className="text-xs text-[#9297A3] font-mono">
                    {chal.timeLabel} · {chal.mode.toUpperCase()}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    dismissLiveChallenge(chal.id);
                    try {
                      const res = await realtimeMultiplayer.joinRoom(chal.roomCode);
                      setActiveRoom(res.room);
                      setScreen('lobby');
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Room unavailable.', 'error');
                    }
                  }}
                  className="rc-btn-gold px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                >
                  Accept
                </button>
                <button
                  type="button"
                  aria-label="Decline challenge"
                  onClick={() => dismissLiveChallenge(chal.id)}
                  className="rc-btn-neu p-1.5 rounded-lg text-[#9297A3] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Global Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed top-5 right-5 z-50 rc-glass px-4 py-3 rounded-xl border text-sm max-w-sm shadow-2xl flex items-center justify-between gap-3 ${
            toast.type === 'error'
              ? 'border-red-500/60 text-red-200'
              : toast.type === 'success'
                ? 'border-emerald-500/60 text-emerald-200'
                : 'border-[#D4AF37]/50 text-[#E8D5A3]'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={clearToast}
            className="text-current opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
