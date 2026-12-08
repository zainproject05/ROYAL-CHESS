-- ==============================================================================
-- ROYAL CHESS — Grandmaster Luxury Edition V6.0
-- Migration 001: Core Relational Schema (19 Normalized Tables + Indexes)
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper trigger for automatic updated_at timestamps
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. Public Player Profiles (NEVER stores private Google email addresses)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL UNIQUE CHECK (player_id ~ '^RC-[A-Z0-9]{6,}$'),
  username TEXT NOT NULL CHECK (char_length(username) BETWEEN 3 AND 24),
  username_lower TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 48),
  avatar_url TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 1000 CHECK (points >= 0),
  online_status TEXT NOT NULL DEFAULT 'offline' CHECK (online_status IN ('online', 'ingame', 'offline')),
  privacy_show_online BOOLEAN NOT NULL DEFAULT TRUE,
  privacy_allow_challenges BOOLEAN NOT NULL DEFAULT TRUE,
  privacy_allow_spectators BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_profiles_username_lower ON public.profiles(username_lower);
CREATE INDEX IF NOT EXISTS idx_profiles_player_id ON public.profiles(player_id);

-- 2. Player Ratings (Authoritative server-managed Elo per category)
CREATE TABLE IF NOT EXISTS public.player_ratings (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  bullet_rating INTEGER NOT NULL DEFAULT 1200 CHECK (bullet_rating BETWEEN 100 AND 4000),
  blitz_rating INTEGER NOT NULL DEFAULT 1200 CHECK (blitz_rating BETWEEN 100 AND 4000),
  rapid_rating INTEGER NOT NULL DEFAULT 1200 CHECK (rapid_rating BETWEEN 100 AND 4000),
  classical_rating INTEGER NOT NULL DEFAULT 1200 CHECK (classical_rating BETWEEN 100 AND 4000),
  peak_rating INTEGER NOT NULL DEFAULT 1200 CHECK (peak_rating BETWEEN 100 AND 4000),
  total_matches INTEGER NOT NULL DEFAULT 0 CHECK (total_matches >= 0),
  wins INTEGER NOT NULL DEFAULT 0 CHECK (wins >= 0),
  losses INTEGER NOT NULL DEFAULT 0 CHECK (losses >= 0),
  draws INTEGER NOT NULL DEFAULT 0 CHECK (draws >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ratings_blitz ON public.player_ratings(blitz_rating DESC);
CREATE INDEX IF NOT EXISTS idx_ratings_rapid ON public.player_ratings(rapid_rating DESC);
CREATE INDEX IF NOT EXISTS idx_ratings_bullet ON public.player_ratings(bullet_rating DESC);
CREATE INDEX IF NOT EXISTS idx_ratings_classical ON public.player_ratings(classical_rating DESC);

-- 3. User Customisation & Settings Preferences (4 independent 3D visual slots)
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  piece_set TEXT NOT NULL DEFAULT 'royal_sovereign',
  board_design TEXT NOT NULL DEFAULT 'obsidian_gold_marble',
  table_design TEXT NOT NULL DEFAULT 'royal_executive_table',
  arena_design TEXT NOT NULL DEFAULT 'grandmaster_club',
  graphics_quality TEXT NOT NULL DEFAULT 'high' CHECK (graphics_quality IN ('low', 'medium', 'high', 'ultra', 'cinematic')),
  animation_speed REAL NOT NULL DEFAULT 1.0 CHECK (animation_speed BETWEEN 0.5 AND 2.0),
  show_coordinates BOOLEAN NOT NULL DEFAULT TRUE,
  show_legal_moves BOOLEAN NOT NULL DEFAULT TRUE,
  auto_orient_board BOOLEAN NOT NULL DEFAULT TRUE,
  auto_hide_hud BOOLEAN NOT NULL DEFAULT FALSE,
  high_contrast_board BOOLEAN NOT NULL DEFAULT FALSE,
  reduced_motion BOOLEAN NOT NULL DEFAULT FALSE,
  master_volume REAL NOT NULL DEFAULT 0.7,
  music_volume REAL NOT NULL DEFAULT 0.35,
  sfx_volume REAL NOT NULL DEFAULT 0.85,
  ambient_volume REAL NOT NULL DEFAULT 0.45,
  notif_volume REAL NOT NULL DEFAULT 0.8,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'id')),
  ai_pro_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Friend Requests
CREATE TABLE IF NOT EXISTS public.friend_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_user_id <> to_user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_requests_unique_pending
  ON public.friend_requests(LEAST(from_user_id, to_user_id), GREATEST(from_user_id, to_user_id))
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_friend_requests_to ON public.friend_requests(to_user_id, status);

-- 5. Friendships (Symmetric pair stored canonically: user_a < user_b)
CREATE TABLE IF NOT EXISTS public.friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_b UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (user_a < user_b),
  UNIQUE (user_a, user_b)
);

CREATE INDEX IF NOT EXISTS idx_friendships_a ON public.friendships(user_a);
CREATE INDEX IF NOT EXISTS idx_friendships_b ON public.friendships(user_b);

-- 6. Blocked Users
CREATE TABLE IF NOT EXISTS public.blocked_users (
  blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

-- 7. Private Rooms
CREATE TABLE IF NOT EXISTS public.game_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code TEXT NOT NULL UNIQUE CHECK (room_code ~ '^[A-Z0-9]{5,10}$'),
  host_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'private' CHECK (mode IN ('private', 'ai_assisted', 'casual', 'ranked')),
  category TEXT NOT NULL DEFAULT 'blitz' CHECK (category IN ('bullet', 'blitz', 'rapid', 'classical', 'custom')),
  time_control_id TEXT NOT NULL DEFAULT 'blitz_5_0',
  initial_ms INTEGER NOT NULL DEFAULT 300000 CHECK (initial_ms >= 0),
  increment_ms INTEGER NOT NULL DEFAULT 0 CHECK (increment_ms >= 0),
  host_color_pref TEXT NOT NULL DEFAULT 'random' CHECK (host_color_pref IN ('w', 'b', 'random')),
  ai_assisted_allowed BOOLEAN NOT NULL DEFAULT FALSE,
  allow_spectators BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'active', 'closed')),
  game_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_game_rooms_code ON public.game_rooms(room_code);

-- 8. Room Members
CREATE TABLE IF NOT EXISTS public.room_members (
  room_id UUID NOT NULL REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'guest' CHECK (role IN ('host', 'guest', 'spectator')),
  is_ready BOOLEAN NOT NULL DEFAULT FALSE,
  ai_consent BOOLEAN NOT NULL DEFAULT FALSE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);

-- 9. Direct Game Invitations
CREATE TABLE IF NOT EXISTS public.game_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  to_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  room_id UUID REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  room_code TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'private' CHECK (mode IN ('private', 'ai_assisted', 'casual', 'ranked')),
  time_control_id TEXT NOT NULL,
  time_label TEXT NOT NULL,
  initial_ms INTEGER NOT NULL DEFAULT 300000,
  increment_ms INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_user_id <> to_user_id)
);

CREATE INDEX IF NOT EXISTS idx_game_invitations_to ON public.game_invitations(to_user_id, status);

-- 10. Automated Matchmaking Queue
CREATE TABLE IF NOT EXISTS public.matchmaking_queue (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('quick', 'ranked', 'casual')),
  category TEXT NOT NULL CHECK (category IN ('bullet', 'blitz', 'rapid', 'classical', 'custom')),
  time_control_id TEXT NOT NULL,
  initial_ms INTEGER NOT NULL,
  increment_ms INTEGER NOT NULL,
  rating INTEGER NOT NULL DEFAULT 1200,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matchmaking_lookup ON public.matchmaking_queue(mode, time_control_id, rating, queued_at);

-- 11. Authoritative Chess Games
CREATE TABLE IF NOT EXISTS public.games (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id UUID REFERENCES public.game_rooms(id) ON DELETE SET NULL,
  room_code TEXT,
  mode TEXT NOT NULL CHECK (mode IN ('quick', 'ranked', 'casual', 'private', 'ai_assisted')),
  category TEXT NOT NULL CHECK (category IN ('bullet', 'blitz', 'rapid', 'classical', 'custom')),
  time_control_id TEXT NOT NULL,
  initial_ms INTEGER NOT NULL DEFAULT 300000 CHECK (initial_ms >= 0),
  increment_ms INTEGER NOT NULL DEFAULT 0 CHECK (increment_ms >= 0),
  white_user_id UUID NOT NULL REFERENCES public.profiles(id),
  black_user_id UUID NOT NULL REFERENCES public.profiles(id),
  white_rating_snapshot INTEGER NOT NULL DEFAULT 1200,
  black_rating_snapshot INTEGER NOT NULL DEFAULT 1200,
  fen TEXT NOT NULL DEFAULT 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
  pgn TEXT NOT NULL DEFAULT '',
  turn TEXT NOT NULL DEFAULT 'w' CHECK (turn IN ('w', 'b')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'aborted')),
  move_seq INTEGER NOT NULL DEFAULT 0 CHECK (move_seq >= 0),
  fen_history JSONB NOT NULL DEFAULT '["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -"]'::jsonb,
  white_remaining_ms INTEGER NOT NULL DEFAULT 300000 CHECK (white_remaining_ms >= 0),
  black_remaining_ms INTEGER NOT NULL DEFAULT 300000 CHECK (black_remaining_ms >= 0),
  last_move_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  winner TEXT NOT NULL DEFAULT 'none' CHECK (winner IN ('w', 'b', 'draw', 'none')),
  result_reason TEXT NOT NULL DEFAULT '',
  draw_offer_by TEXT CHECK (draw_offer_by IN ('w', 'b')),
  rematch_requests JSONB NOT NULL DEFAULT '[]'::jsonb,
  allow_spectators BOOLEAN NOT NULL DEFAULT TRUE,
  ai_assisted_consent JSONB NOT NULL DEFAULT '{"white": false, "black": false}'::jsonb,
  completed_applied BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (white_user_id <> black_user_id)
);

CREATE INDEX IF NOT EXISTS idx_games_active_players ON public.games(status, white_user_id, black_user_id);
CREATE INDEX IF NOT EXISTS idx_games_active_clock ON public.games(status, last_move_at) WHERE status = 'active';

-- 12. Individual Authoritative Moves
CREATE TABLE IF NOT EXISTS public.game_moves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL CHECK (seq > 0),
  by_color TEXT NOT NULL CHECK (by_color IN ('w', 'b')),
  from_sq TEXT NOT NULL,
  to_sq TEXT NOT NULL,
  promotion TEXT CHECK (promotion IN ('q', 'r', 'b', 'n')),
  san TEXT NOT NULL,
  captured TEXT,
  fen_after TEXT NOT NULL,
  white_ms_after INTEGER NOT NULL,
  black_ms_after INTEGER NOT NULL,
  played_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (game_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_game_moves_game_seq ON public.game_moves(game_id, seq);

-- 13. In-Match Chat Messages
CREATE TABLE IF NOT EXISTS public.game_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_username TEXT NOT NULL,
  text TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_game_messages_game_created ON public.game_messages(game_id, created_at);

-- 14. Notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, created_at DESC);

-- 15. Per-Player Completed Match History (Idempotent per game_id + user_id)
CREATE TABLE IF NOT EXISTS public.match_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id UUID NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  opponent_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  opponent_username TEXT NOT NULL,
  mode TEXT NOT NULL,
  category TEXT NOT NULL,
  player_color TEXT NOT NULL CHECK (player_color IN ('w', 'b')),
  result TEXT NOT NULL CHECK (result IN ('win', 'loss', 'draw')),
  result_reason TEXT NOT NULL,
  rating_before INTEGER NOT NULL,
  rating_after INTEGER NOT NULL,
  rating_delta INTEGER NOT NULL,
  total_moves INTEGER NOT NULL DEFAULT 0,
  pgn TEXT NOT NULL DEFAULT '',
  final_fen TEXT NOT NULL DEFAULT '',
  played_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (game_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_match_history_user_date ON public.match_history(user_id, played_at DESC);

-- 16. Player Achievements
CREATE TABLE IF NOT EXISTS public.achievements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  achievement_key TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, achievement_key)
);

-- 17. AI PRO Authoritative Sessions (Server-only, hashed opaque token)
CREATE TABLE IF NOT EXISTS public.ai_pro_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  client_fingerprint TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_pro_sessions_token ON public.ai_pro_sessions(token_hash);

-- 18. AI PRO Failed Unlock Attempt Rate-Limiting
CREATE TABLE IF NOT EXISTS public.ai_pro_access_attempts (
  subject_key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. Player Moderation Reports
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  game_id UUID REFERENCES public.games(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 2 AND 120),
  details TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Automatic updated_at triggers
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_ratings_updated_at BEFORE UPDATE ON public.player_ratings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_prefs_updated_at BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_rooms_updated_at BEFORE UPDATE ON public.game_rooms
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER trg_games_updated_at BEFORE UPDATE ON public.games
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Enable Supabase Realtime Publication on interactive tables
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.games;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.game_moves;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.game_messages;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.game_rooms;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.room_members;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.game_invitations;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.friend_requests;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
