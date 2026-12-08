export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface ProfileRow {
  id: string;
  player_id: string;
  username: string;
  username_lower: string;
  display_name: string;
  avatar_url: string;
  points: number;
  online_status: 'online' | 'ingame' | 'offline';
  privacy_show_online: boolean;
  privacy_allow_challenges: boolean;
  privacy_allow_spectators: boolean;
  last_seen_at: string;
  created_at: string;
  updated_at: string;
}

export interface PlayerRatingsRow {
  user_id: string;
  bullet_rating: number;
  blitz_rating: number;
  rapid_rating: number;
  classical_rating: number;
  peak_rating: number;
  total_matches: number;
  wins: number;
  losses: number;
  draws: number;
  updated_at: string;
}

export interface UserPreferencesRow {
  user_id: string;
  piece_set: string;
  board_design: string;
  table_design: string;
  arena_design: string;
  graphics_quality: 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';
  animation_speed: number;
  show_coordinates: boolean;
  show_legal_moves: boolean;
  auto_orient_board: boolean;
  auto_hide_hud: boolean;
  high_contrast_board: boolean;
  reduced_motion: boolean;
  master_volume: number;
  music_volume: number;
  sfx_volume: number;
  ambient_volume: number;
  notif_volume: number;
  muted: boolean;
  language: 'en' | 'id';
  ai_pro_settings: Json;
  updated_at: string;
}

export interface GameRow {
  id: string;
  room_id: string | null;
  room_code: string | null;
  mode: 'quick' | 'ranked' | 'casual' | 'private' | 'ai_assisted';
  category: 'bullet' | 'blitz' | 'rapid' | 'classical' | 'custom';
  time_control_id: string;
  initial_ms: number;
  increment_ms: number;
  white_user_id: string;
  black_user_id: string;
  white_rating_snapshot: number;
  black_rating_snapshot: number;
  fen: string;
  pgn: string;
  turn: 'w' | 'b';
  status: 'active' | 'completed' | 'aborted';
  move_seq: number;
  fen_history: Json;
  white_remaining_ms: number;
  black_remaining_ms: number;
  last_move_at: string;
  started_at: string;
  completed_at: string | null;
  winner: 'w' | 'b' | 'draw' | 'none';
  result_reason: string;
  draw_offer_by: 'w' | 'b' | null;
  rematch_requests: Json;
  allow_spectators: boolean;
  ai_assisted_consent: { white: boolean; black: boolean };
  completed_applied: boolean;
  updated_at: string;
}

export interface GameMoveRow {
  id: string;
  game_id: string;
  seq: number;
  by_color: 'w' | 'b';
  from_sq: string;
  to_sq: string;
  promotion: 'q' | 'r' | 'b' | 'n' | null;
  san: string;
  captured: string | null;
  fen_after: string;
  white_ms_after: number;
  black_ms_after: number;
  played_at: string;
  idempotency_key: string | null;
}

export interface SystemDiagnosticsReport {
  ok: boolean;
  edition: string;
  expectedProjectRef: string;
  configuredProjectRef: string | null;
  projectRefMatches: boolean;
  env: {
    supabaseUrlSet: boolean;
    supabaseSecretKeySet: boolean;
    aiProPasscodeConfigured: boolean;
    aiProSessionSecretConfigured: boolean;
    geminiKeyConfigured: boolean;
  };
  checks: {
    databaseReachable: boolean;
    hardening004Applied: boolean;
    storageBucketReady: boolean;
    stockfishServerReady: boolean;
  };
  serverNowMs: number;
}
