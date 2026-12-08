export type PieceColor = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type WinnerSide = 'w' | 'b' | 'draw' | 'none';

export type GameMode =
  | 'quick'
  | 'ranked'
  | 'casual'
  | 'private'
  | 'ai_assisted'
  | 'ai'
  | 'local'
  | 'training';

export type GameStatus = 'waiting' | 'active' | 'completed' | 'aborted';
export type TimeCategory = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'custom';
export type BotDifficulty = 'beginner' | 'casual' | 'intermediate' | 'advanced' | 'grandmaster';

// Fixed Universal Gameplay Camera (Orbit/inspect is reserved strictly for Studio)
export type CameraMode = 'classic_grandmaster';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

// 12 Luxury Chess Piece Collections
export type PieceSetId =
  | 'royal_sovereign'
  | 'imperial_platinum'
  | 'grandmaster_heritage'
  | 'british_aristocrat'
  | 'emerald_monarch'
  | 'roman_emperor'
  | 'obsidian_elite'
  | 'renaissance_royal'
  | 'diamond_prestige'
  | 'championship_classic'
  | 'golden_dynasty'
  | 'midnight_executive';

// 10 Modern Luxury Chessboard Designs
export type BoardId =
  | 'obsidian_gold_marble'
  | 'carrara_platinum'
  | 'ebony_ivory_heritage'
  | 'emerald_royal_marble'
  | 'modern_titanium'
  | 'imperial_walnut'
  | 'black_onyx'
  | 'champagne_prestige'
  | 'championship_professional'
  | 'executive_minimalist';

// 8 Premium 3D Chess Table Designs
export type TableId =
  | 'royal_executive_table'
  | 'grandmaster_walnut_table'
  | 'imperial_marble_table'
  | 'british_heritage_table'
  | 'modern_platinum_table'
  | 'renaissance_masterpiece_table'
  | 'obsidian_private_club_table'
  | 'world_championship_table';

// 10 Classical 3D Arenas
export type ArenaId =
  | 'grandmaster_club'
  | 'royal_palace_hall'
  | 'oxford_private_library'
  | 'heritage_lounge'
  | 'european_royal_castle'
  | 'world_championship_hall'
  | 'gentlemans_study'
  | 'victorian_mansion'
  | 'parisian_chess_salon'
  | 'classical_garden_pavilion';

export interface TimeControl {
  id: string;
  label: string;
  category: TimeCategory;
  initialMs: number;
  incrementMs: number;
}

export const TIME_CONTROLS: TimeControl[] = [
  { id: 'bullet_1_0', label: '1 min', category: 'bullet', initialMs: 60_000, incrementMs: 0 },
  { id: 'bullet_2_1', label: '2+1', category: 'bullet', initialMs: 120_000, incrementMs: 1_000 },
  { id: 'blitz_3_0', label: '3 min', category: 'blitz', initialMs: 180_000, incrementMs: 0 },
  { id: 'blitz_3_2', label: '3+2', category: 'blitz', initialMs: 180_000, incrementMs: 2_000 },
  { id: 'blitz_5_0', label: '5 min', category: 'blitz', initialMs: 300_000, incrementMs: 0 },
  { id: 'blitz_5_3', label: '5+3', category: 'blitz', initialMs: 300_000, incrementMs: 3_000 },
  { id: 'rapid_10_0', label: '10 min', category: 'rapid', initialMs: 600_000, incrementMs: 0 },
  { id: 'rapid_15_10', label: '15+10', category: 'rapid', initialMs: 900_000, incrementMs: 10_000 },
  { id: 'classical_30_0', label: '30 min', category: 'classical', initialMs: 1_800_000, incrementMs: 0 },
  { id: 'classical_60_0', label: '60 min', category: 'classical', initialMs: 3_600_000, incrementMs: 0 },
  { id: 'unlimited', label: 'Untimed', category: 'custom', initialMs: 0, incrementMs: 0 },
];

export interface PublicProfile {
  uid: string;
  playerId: string;
  username: string;
  usernameLower: string;
  displayName: string;
  avatarUrl: string;
  points: number;
  bulletRating: number;
  blitzRating: number;
  rapidRating: number;
  classicalRating: number;
  peakRating: number;
  totalMatches: number;
  wins: number;
  losses: number;
  draws: number;
  onlineStatus: 'online' | 'ingame' | 'offline';
  privacyShowOnline: boolean;
  privacyAllowChallenges: boolean;
  privacyAllowSpectators: boolean;
  lastSeenMs: number;
  createdAtMs: number;
}

export interface PrivateUserMeta {
  uid: string;
  blockedUids: string[];
  privacyShowOnline: boolean;
  privacyAllowChallenges: boolean;
  privacyAllowSpectators: boolean;
}

export interface UserPreferences {
  uid: string;
  pieceSet: PieceSetId;
  boardDesign: BoardId;
  tableDesign: TableId;
  arenaDesign: ArenaId;
  cameraMode: CameraMode;
  graphicsQuality: GraphicsQuality;
  animationSpeed: number;
  showCoordinates: boolean;
  showLegalMoves: boolean;
  autoOrientBoard: boolean;
  autoHideHud: boolean;
  highContrastBoard: boolean;
  reducedMotion: boolean;
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  ambientVolume: number;
  notifVolume: number;
  muted: boolean;
  language: 'en' | 'id';
}

export interface PlayerSlot {
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  rating: number;
  connected: boolean;
  disconnectedAtMs: number | null;
}

export interface ChessMoveRecord {
  seq: number;
  san: string;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  captured?: string;
  fen: string;
  byColor: PieceColor;
  timestampMs: number;
}

export interface ServerGameState {
  id: string;
  roomId?: string;
  roomCode?: string;
  mode: GameMode;
  category: TimeCategory;
  timeControlId: string;
  initialMs: number;
  incrementMs: number;
  white: PlayerSlot;
  black: PlayerSlot;
  fen: string;
  pgn: string;
  turn: PieceColor;
  status: GameStatus;
  moveSeq: number;
  moves: ChessMoveRecord[];
  fenHistory: string[];
  whiteRemainingMs: number;
  blackRemainingMs: number;
  lastMoveAtMs: number;
  startedAtMs: number;
  completedAtMs: number | null;
  winner: WinnerSide;
  resultReason: string;
  drawOfferBy: PieceColor | null;
  rematchRequests: string[];
  allowSpectators: boolean;
  spectatorCount: number;
  stakePoints?: number;
  aiAssistedConsent?: { white: boolean; black: boolean };
}

export interface PrivateRoomState {
  roomId: string;
  roomCode: string;
  hostUid: string;
  hostUsername: string;
  hostRating: number;
  guestUid: string | null;
  guestUsername: string | null;
  guestRating: number | null;
  guestReady: boolean;
  guestAiConsent: boolean;
  hostColorPref: PieceColor | 'random';
  mode: 'private' | 'ai_assisted' | 'casual' | 'ranked';
  timeControlId: string;
  initialMs: number;
  incrementMs: number;
  aiAssistedAllowed: boolean;
  allowSpectators: boolean;
  status: 'waiting' | 'active' | 'closed';
  gameId: string | null;
  createdAtMs: number;
}

export interface ChatMessage {
  id: string;
  gameId: string;
  senderUid: string;
  senderUsername: string;
  text: string;
  timestampMs: number;
}

export interface FriendRequestDoc {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromDisplayName: string;
  fromPlayerId: string;
  toUid: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAtMs: number;
}

export interface GameInvitationDoc {
  id: string;
  fromUid: string;
  fromUsername: string;
  fromDisplayName: string;
  toUid: string;
  roomCode: string;
  roomId?: string;
  mode: 'private' | 'ai_assisted' | 'casual' | 'ranked';
  timeControlId: string;
  timeLabel: string;
  initialMs: number;
  incrementMs: number;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  createdAtMs: number;
}

export interface NotificationDoc {
  id: string;
  uid: string;
  type: string;
  title: string;
  body: string;
  read: boolean;
  payload: Record<string, unknown>;
  createdAtMs: number;
}

export interface MatchHistoryDoc {
  id: string;
  gameId: string;
  uid: string;
  opponentUid: string;
  opponentUsername: string;
  mode: GameMode;
  category: TimeCategory;
  playerColor: PieceColor;
  result: 'win' | 'loss' | 'draw';
  resultReason: string;
  ratingBefore: number;
  ratingAfter: number;
  ratingDelta: number;
  totalMoves: number;
  pgn?: string;
  finalFen?: string;
  stakePoints?: number;
  pointsDelta?: number;
  playedAtMs: number;
}

export interface AchievementDoc {
  id: string;
  uid: string;
  achievementKey: string;
  unlockedAtMs: number;
}

/* =====================================================
   ROYAL CHESS AI PRO — ROYAL INTELLIGENCE CORE V6 TYPES
   ===================================================== */

export type AiProLevelId = 1 | 2 | 3 | 4 | 5;
export type AiProModuleTab =
  | 'overview'
  | 'best_move'
  | 'mate_hunter'
  | 'opponent'
  | 'simulator'
  | 'vision'
  | 'evaluation'
  | 'openings'
  | 'endgame'
  | 'settings';
export type AiProOperationMode = 'analysis_only' | 'smart_assist' | 'mate_hunter' | 'autonomous_play';
export type AiProGuidanceLevel = 'minimal' | 'standard' | 'professional';
export type AiProPacing = 'relaxed' | 'standard' | 'fast';
export type StrategicProfile =
  | 'tactical_dominator'
  | 'positional_master'
  | 'defensive_specialist'
  | 'aggressive_attacker'
  | 'endgame_expert'
  | 'maximum_strength';

export type MoveQualityClass = 'best' | 'excellent' | 'safe_defensive' | 'risky' | 'losing';
export type ArrowColorType = 'gold' | 'green' | 'blue' | 'red' | 'purple';

export interface ArrowOverlay {
  id: string;
  from: string;
  to: string;
  color: ArrowColorType;
  opacity?: number;
}

export interface MultiPvCandidate {
  multipv: number;
  uci: string;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  san: string;
  cp: number;
  mate: number | null;
  winProbability: number;
  depth: number;
  nodes: number;
  nps: number;
  timeMs: number;
  pvUci: string[];
  pvSan: string[];
  classification: MoveQualityClass;
  riskTags: string[];
  strategicTags: string[];
}

export interface MateLineStep {
  ply: number;
  color: PieceColor;
  san: string;
  uci: string;
  fen: string;
  isForcedReply: boolean;
}

export interface MateSequenceResult {
  found: boolean;
  mateIn: number | null;
  attackerColor: PieceColor;
  pvSan: string[];
  pvUci: string[];
  lines: MateLineStep[];
  message: string;
}

export interface TacticPattern {
  id: string;
  type:
    | 'fork'
    | 'pin'
    | 'skewer'
    | 'discovered_attack'
    | 'double_check'
    | 'back_rank'
    | 'hanging_piece'
    | 'battery'
    | 'promotion_threat';
  label: string;
  labelId: string;
  severity: 'critical' | 'high' | 'medium' | 'info';
  attackerColor: PieceColor;
  squares: string[];
  description: string;
  descriptionId: string;
}

export interface OpponentReplyBranch {
  moveSan: string;
  moveUci: string;
  from: string;
  to: string;
  resultingFen: string;
  evalCpForSideToMove: number;
  mate: number | null;
  threatSummary: string;
  bestCounterSan?: string;
  bestCounterUci?: string;
  counterContinuationSan: string[];
}

export interface OpponentThreatReport {
  sideInThreat: PieceColor;
  inCheck: boolean;
  checksAvailable: string[];
  capturesAvailable: string[];
  hangingPieces: Array<{ square: string; piece: string; value: number }>;
  opponentBestReplies: OpponentReplyBranch[];
}

export interface PositionalMetrics {
  heuristic: true;
  materialWhite: number;
  materialBlack: number;
  materialBalance: number;
  mobilityWhite: number;
  mobilityBlack: number;
  centerControlWhite: number;
  centerControlBlack: number;
  kingSafetyWhite: number;
  kingSafetyBlack: number;
  pawnStructureScore: number;
  isolatedPawns: string[];
  doubledPawns: string[];
  passedPawns: string[];
  spaceControlWhite: number;
  spaceControlBlack: number;
  phase: 'opening' | 'middlegame' | 'endgame';
  summary: string;
  summaryId: string;
}

export interface OpeningInfo {
  eco: string;
  name: string;
  nameId: string;
  moves: string[];
  plan: string;
  planId: string;
  keyIdeas: string[];
  commonTraps: string[];
}

export interface EndgameAnalysis {
  isEndgame: boolean;
  pieceCount: number;
  category: string;
  categoryId: string;
  hasOpposition: boolean | null;
  tablebaseEligible: boolean;
  guidance: string;
  guidanceId: string;
}

export interface EngineAnalysisResult {
  requestId: string;
  fen: string;
  turn: PieceColor;
  level: AiProLevelId;
  achievedDepth: number;
  elapsedMs: number;
  nodes: number;
  nps: number;
  engineBackend: 'stockfish_19_nnue_wasm' | 'stockfish_19_server' | 'cancelled';
  candidates: MultiPvCandidate[];
  mateSequence: MateSequenceResult;
  evalCpWhite: number;
  winChanceWhite: number;
  drawChance: number;
  winChanceBlack: number;
  timestampMs: number;
}

export interface AiProSettings {
  level: AiProLevelId;
  multiPv: number;
  customDepth: number;
  customTimeMs: number;
  threads: number;
  hashMb: number;
  operationMode: AiProOperationMode;
  guidanceLevel: AiProGuidanceLevel;
  pacing: AiProPacing;
  strategicProfile: StrategicProfile;
  showArrows: boolean;
  showGoldArrow: boolean;
  showGreenArrow: boolean;
  showBlueArrow: boolean;
  showRedArrow: boolean;
  showPurpleArrow: boolean;
  showEvalBar: boolean;
  autoAnalyze: boolean;
  explanationLanguage: 'en' | 'id';
  voiceEnabled: boolean;
  voiceVolume: number;
  voiceRate: number;
}
