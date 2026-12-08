import { create } from 'zustand';
import { DEFAULT_PREFERENCES } from '../services/supabaseService';
import { DEFAULT_AI_PRO_SETTINGS } from '../lib/stockfishService';
import type {
  AiProModuleTab,
  AiProPacing,
  AiProSettings,
  ArenaId,
  ArrowOverlay,
  BoardId,
  BotDifficulty,
  CameraMode,
  ChatMessage,
  EngineAnalysisResult,
  FriendRequestDoc,
  GameInvitationDoc,
  NotificationDoc,
  PieceColor,
  PieceSetId,
  PrivateRoomState,
  PublicProfile,
  ServerGameState,
  TableId,
  UserPreferences,
} from '../shared/chessTypes';

export type AppScreen =
  | 'landing'
  | 'lobby'
  | 'studio'
  | 'game'
  | 'friends'
  | 'leaderboards'
  | 'profile'
  | 'settings';

export type ConnectionState = 'connected' | 'reconnecting' | 'disconnected';

export interface LiveChallenge {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromAvatarUrl: string;
  timeControlId: string;
  timeLabel: string;
  mode: string;
  roomCode: string;
}

export interface AiProAutonomousState {
  active: boolean;
  paused: boolean;
  side: PieceColor | 'both';
  pacing: AiProPacing;
  busy: boolean;
}

interface GameStoreState {
  screen: AppScreen;
  setScreen: (screen: AppScreen) => void;

  authReady: boolean;
  authLoading: boolean;
  uid: string | null;
  publicProfile: PublicProfile | null;
  privateMeta: {
    privacyShowOnline: boolean;
    privacyAllowChallenges: boolean;
    privacyAllowSpectators: boolean;
    blockedUids: string[];
  };
  preferences: UserPreferences;

  setAuthState: (payload: {
    authReady: boolean;
    uid: string | null;
    publicProfile: PublicProfile | null;
    preferences?: UserPreferences;
    privateMeta?: GameStoreState['privateMeta'];
  }) => void;
  setAuthLoading: (loading: boolean) => void;
  setPublicProfile: (profile: PublicProfile | null) => void;
  setPreferences: (prefs: Partial<UserPreferences>) => void;

  // 4-part independent customization collections (9,600 combinations)
  activePieceSet: PieceSetId;
  activeBoard: BoardId;
  activeTable: TableId;
  activeArena: ArenaId;
  activeCamera: CameraMode;
  setActivePieceSet: (pieceSet: PieceSetId) => void;
  setActiveBoard: (board: BoardId) => void;
  setActiveTable: (table: TableId) => void;
  setActiveArena: (arena: ArenaId) => void;
  setActiveCamera: (camera: CameraMode) => void;
  resetCustomizationDefaults: () => void;

  // Real connection & presence state (never fabricated)
  connectionState: ConnectionState;
  setConnectionState: (state: ConnectionState) => void;
  onlineCount: number;
  setOnlineCount: (count: number) => void;
  onlineUsersMap: Record<string, { status: 'online' | 'ingame'; connections: number }>;
  setOnlineUsersMap: (map: Record<string, { status: 'online' | 'ingame'; connections: number }>) => void;
  oauthExternalUrl: string | null;
  setOauthExternalUrl: (url: string | null) => void;

  // Matchmaking & Rooms
  matchmakingStatus: 'idle' | 'searching';
  matchmakingLabel: string;
  setMatchmaking: (status: 'idle' | 'searching', label?: string) => void;

  activeRoom: PrivateRoomState | null;
  setActiveRoom: (room: PrivateRoomState | null) => void;

  // Active Chess Match
  activeGame: ServerGameState | null;
  serverClockOffsetMs: number;
  setActiveGame: (game: ServerGameState | null, serverNowMs?: number) => void;
  chatMessages: ChatMessage[];
  setChatMessages: (msgs: ChatMessage[]) => void;
  appendChatMessage: (msg: ChatMessage) => void;
  mutedUids: string[];
  toggleMuteUid: (uid: string) => void;

  // Solo / Computer Practice
  botDifficulty: BotDifficulty;
  setBotDifficulty: (d: BotDifficulty) => void;
  botThinking: boolean;
  setBotThinking: (thinking: boolean) => void;
  evalCp: number;
  setEvalCp: (cp: number) => void;
  hintMove: { from: string; to: string; san: string } | null;
  setHintMove: (hint: { from: string; to: string; san: string } | null) => void;

  // AI PRO — Universal Passcode Session (Memory-only token, zero client persistence)
  aiProToken: string | null;
  aiProUnlocked: boolean;
  aiProExpiresAtMs: number | null;
  aiProGateOpen: boolean;
  aiProPanelOpen: boolean;
  aiProPanelLayout: 'floating' | 'docked' | 'fullscreen';
  aiProActiveTab: AiProModuleTab;
  aiProSettings: AiProSettings;
  aiProAnalysis: EngineAnalysisResult | null;
  aiProAnalyzing: boolean;
  aiProArrowOverlays: ArrowOverlay[];
  aiProManualFen: string | null;
  aiProAutonomous: AiProAutonomousState;
  setAiProSession: (payload: { token: string; expiresAtMs: number }) => void;
  clearAiProSession: () => void;
  setAiProGateOpen: (open: boolean) => void;
  setAiProPanelOpen: (open: boolean) => void;
  setAiProPanelLayout: (layout: 'floating' | 'docked' | 'fullscreen') => void;
  setAiProActiveTab: (tab: AiProModuleTab) => void;
  setAiProSettings: (partial: Partial<AiProSettings>) => void;
  setAiProAnalysis: (res: EngineAnalysisResult | null) => void;
  setAiProAnalyzing: (analyzing: boolean) => void;
  setAiProArrowOverlays: (arrows: ArrowOverlay[]) => void;
  setAiProManualFen: (fen: string | null) => void;
  setAiProAutonomous: (partial: Partial<AiProAutonomousState>) => void;

  // Social & Notifications
  notifications: NotificationDoc[];
  incomingRequests: FriendRequestDoc[];
  outgoingRequests: FriendRequestDoc[];
  incomingInvitations: GameInvitationDoc[];
  liveChallenges: LiveChallenge[];
  setNotifications: (n: NotificationDoc[]) => void;
  setIncomingRequests: (r: FriendRequestDoc[]) => void;
  setOutgoingRequests: (r: FriendRequestDoc[]) => void;
  setIncomingInvitations: (i: GameInvitationDoc[]) => void;
  pushLiveChallenge: (c: LiveChallenge) => void;
  dismissLiveChallenge: (id: string) => void;

  // UI & Toasts
  toast: { type: 'info' | 'error' | 'success'; text: string } | null;
  showToast: (text: string, type?: 'info' | 'error' | 'success') => void;
  clearToast: () => void;
}

export const useGameStore = create<GameStoreState>((set) => ({
  screen: 'landing',
  setScreen: (screen) => set({ screen }),

  authReady: false,
  authLoading: false,
  uid: null,
  publicProfile: null,
  privateMeta: {
    privacyShowOnline: true,
    privacyAllowChallenges: true,
    privacyAllowSpectators: true,
    blockedUids: [],
  },
  preferences: { uid: 'guest', ...DEFAULT_PREFERENCES },

  setAuthState: ({ authReady, uid, publicProfile, preferences, privateMeta }) =>
    set((state) => ({
      authReady,
      uid,
      publicProfile,
      preferences: preferences ?? state.preferences,
      privateMeta: privateMeta ?? state.privateMeta,
      activePieceSet: preferences?.pieceSet ?? state.activePieceSet,
      activeBoard: preferences?.boardDesign ?? state.activeBoard,
      activeTable: preferences?.tableDesign ?? state.activeTable,
      activeArena: preferences?.arenaDesign ?? state.activeArena,
      activeCamera: 'classic_grandmaster',
    })),
  setAuthLoading: (authLoading) => set({ authLoading }),
  setPublicProfile: (publicProfile) => set({ publicProfile }),
  setPreferences: (partial) =>
    set((state) => ({
      preferences: { ...state.preferences, ...partial, cameraMode: 'classic_grandmaster' },
    })),

  activePieceSet: DEFAULT_PREFERENCES.pieceSet,
  activeBoard: DEFAULT_PREFERENCES.boardDesign,
  activeTable: DEFAULT_PREFERENCES.tableDesign,
  activeArena: DEFAULT_PREFERENCES.arenaDesign,
  activeCamera: 'classic_grandmaster',
  setActivePieceSet: (activePieceSet) =>
    set((state) => ({
      activePieceSet,
      preferences: { ...state.preferences, pieceSet: activePieceSet },
    })),
  setActiveBoard: (activeBoard) =>
    set((state) => ({
      activeBoard,
      preferences: { ...state.preferences, boardDesign: activeBoard },
    })),
  setActiveTable: (activeTable) =>
    set((state) => ({
      activeTable,
      preferences: { ...state.preferences, tableDesign: activeTable },
    })),
  setActiveArena: (activeArena) =>
    set((state) => ({
      activeArena,
      preferences: { ...state.preferences, arenaDesign: activeArena },
    })),
  setActiveCamera: () => set({ activeCamera: 'classic_grandmaster' }),
  resetCustomizationDefaults: () =>
    set((state) => ({
      activePieceSet: DEFAULT_PREFERENCES.pieceSet,
      activeBoard: DEFAULT_PREFERENCES.boardDesign,
      activeTable: DEFAULT_PREFERENCES.tableDesign,
      activeArena: DEFAULT_PREFERENCES.arenaDesign,
      preferences: {
        ...state.preferences,
        pieceSet: DEFAULT_PREFERENCES.pieceSet,
        boardDesign: DEFAULT_PREFERENCES.boardDesign,
        tableDesign: DEFAULT_PREFERENCES.tableDesign,
        arenaDesign: DEFAULT_PREFERENCES.arenaDesign,
      },
    })),

  connectionState: 'connected',
  setConnectionState: (connectionState) => set({ connectionState }),
  onlineCount: 0,
  setOnlineCount: (onlineCount) => set({ onlineCount }),
  onlineUsersMap: {},
  setOnlineUsersMap: (onlineUsersMap) => set({ onlineUsersMap }),
  oauthExternalUrl: null,
  setOauthExternalUrl: (oauthExternalUrl) => set({ oauthExternalUrl }),

  matchmakingStatus: 'idle',
  matchmakingLabel: '',
  setMatchmaking: (matchmakingStatus, matchmakingLabel = '') =>
    set({ matchmakingStatus, matchmakingLabel }),

  activeRoom: null,
  setActiveRoom: (activeRoom) => set({ activeRoom }),

  activeGame: null,
  serverClockOffsetMs: 0,
  setActiveGame: (activeGame, serverNowMs) =>
    set((state) => {
      if (
        state.activeGame &&
        activeGame &&
        state.activeGame.id === activeGame.id &&
        state.activeGame.status === 'active' &&
        activeGame.status === 'active' &&
        activeGame.moveSeq < state.activeGame.moveSeq
      ) {
        return state;
      }
      return {
        activeGame,
        serverClockOffsetMs:
          serverNowMs !== undefined ? serverNowMs - Date.now() : state.serverClockOffsetMs,
      };
    }),
  chatMessages: [],
  setChatMessages: (chatMessages) => set({ chatMessages }),
  appendChatMessage: (msg) =>
    set((state) => ({
      chatMessages: state.chatMessages.some((m) => m.id === msg.id)
        ? state.chatMessages
        : [...state.chatMessages, msg],
    })),
  mutedUids: [],
  toggleMuteUid: (uid) =>
    set((state) => ({
      mutedUids: state.mutedUids.includes(uid)
        ? state.mutedUids.filter((u) => u !== uid)
        : [...state.mutedUids, uid],
    })),

  botDifficulty: 'intermediate',
  setBotDifficulty: (botDifficulty) => set({ botDifficulty }),
  botThinking: false,
  setBotThinking: (botThinking) => set({ botThinking }),
  evalCp: 0,
  setEvalCp: (evalCp) => set({ evalCp }),
  hintMove: null,
  setHintMove: (hintMove) => set({ hintMove }),

  aiProToken: null,
  aiProUnlocked: false,
  aiProExpiresAtMs: null,
  aiProGateOpen: false,
  aiProPanelOpen: false,
  aiProPanelLayout: 'docked',
  aiProActiveTab: 'overview',
  aiProSettings: { ...DEFAULT_AI_PRO_SETTINGS },
  aiProAnalysis: null,
  aiProAnalyzing: false,
  aiProArrowOverlays: [],
  aiProManualFen: null,
  aiProAutonomous: {
    active: false,
    paused: false,
    side: 'w',
    pacing: 'standard',
    busy: false,
  },
  setAiProSession: ({ token, expiresAtMs }) =>
    set({
      aiProToken: token,
      aiProUnlocked: true,
      aiProExpiresAtMs: expiresAtMs,
    }),
  clearAiProSession: () =>
    set({
      aiProToken: null,
      aiProUnlocked: false,
      aiProExpiresAtMs: null,
      aiProPanelOpen: false,
      aiProAnalysis: null,
      aiProAnalyzing: false,
      aiProArrowOverlays: [],
      aiProAutonomous: {
        active: false,
        paused: false,
        side: 'w',
        pacing: 'standard',
        busy: false,
      },
    }),
  setAiProGateOpen: (aiProGateOpen) => set({ aiProGateOpen }),
  setAiProPanelOpen: (aiProPanelOpen) => set({ aiProPanelOpen }),
  setAiProPanelLayout: (aiProPanelLayout) => set({ aiProPanelLayout }),
  setAiProActiveTab: (aiProActiveTab) => set({ aiProActiveTab }),
  setAiProSettings: (partial) =>
    set((state) => ({
      aiProSettings: { ...state.aiProSettings, ...partial },
    })),
  setAiProAnalysis: (aiProAnalysis) => set({ aiProAnalysis }),
  setAiProAnalyzing: (aiProAnalyzing) => set({ aiProAnalyzing }),
  setAiProArrowOverlays: (aiProArrowOverlays) => set({ aiProArrowOverlays }),
  setAiProManualFen: (aiProManualFen) => set({ aiProManualFen }),
  setAiProAutonomous: (partial) =>
    set((state) => ({
      aiProAutonomous: { ...state.aiProAutonomous, ...partial },
    })),

  notifications: [],
  incomingRequests: [],
  outgoingRequests: [],
  incomingInvitations: [],
  liveChallenges: [],
  setNotifications: (notifications) => set({ notifications }),
  setIncomingRequests: (incomingRequests) => set({ incomingRequests }),
  setOutgoingRequests: (outgoingRequests) => set({ outgoingRequests }),
  setIncomingInvitations: (incomingInvitations) => set({ incomingInvitations }),
  pushLiveChallenge: (c) =>
    set((state) => ({
      liveChallenges: state.liveChallenges.some((x) => x.id === c.id)
        ? state.liveChallenges
        : [c, ...state.liveChallenges],
    })),
  dismissLiveChallenge: (id) =>
    set((state) => ({
      liveChallenges: state.liveChallenges.filter((x) => x.id !== id),
    })),

  toast: null,
  showToast: (text, type = 'info') => set({ toast: { text, type } }),
  clearToast: () => set({ toast: null }),
}));
