-- ==============================================================================
-- ROYAL CHESS — Grandmaster Luxury Edition V7.0
-- Migration 004: Incremental Production Security Hardening, Non-Recursive RLS,
--                Atomic Move RPC & Authoritative Matchmaking Guards
--
-- IMPORTANT:
--   • Forward-only incremental migration designed to run AFTER 001, 002, and 003.
--   • Safe & idempotent: does NOT drop, truncate, or reset any existing tables.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Harden Trigger Helper Functions (Explicit search_path & strict role guard)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_profile_server_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role TEXT := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.role());
BEGIN
  IF v_role <> 'service_role' THEN
    NEW.points := OLD.points;
    NEW.player_id := OLD.player_id;
    NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Fix Infinite Recursion & Ambiguous Column Bug in Room RLS Policies
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_room_member(p_room_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.room_members rm
    WHERE rm.room_id = p_room_id
      AND rm.user_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_room_member(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_room_member(UUID, UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS "rooms_select_authorized" ON public.game_rooms;
CREATE POLICY "rooms_select_authorized" ON public.game_rooms
  FOR SELECT TO authenticated
  USING (
    host_user_id = auth.uid()
    OR status = 'waiting'
    OR public.is_room_member(id, auth.uid())
  );

DROP POLICY IF EXISTS "room_members_select_authorized" ON public.room_members;
CREATE POLICY "room_members_select_authorized" ON public.room_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_room_member(room_id, auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.game_rooms gr
      WHERE gr.id = public.room_members.room_id
        AND gr.host_user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------------------------
-- 3. Harden Friend Request & Game Invitation State Transition Policies
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "friend_requests_update_participants" ON public.friend_requests;
CREATE POLICY "friend_requests_update_participants" ON public.friend_requests
  FOR UPDATE TO authenticated
  USING (
    status = 'pending'
    AND (auth.uid() = from_user_id OR auth.uid() = to_user_id)
  )
  WITH CHECK (
    (auth.uid() = from_user_id AND status = 'cancelled')
    OR (auth.uid() = to_user_id AND status = 'declined')
  );

DROP POLICY IF EXISTS "invitations_insert_sender" ON public.game_invitations;
CREATE POLICY "invitations_insert_sender" ON public.game_invitations
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = from_user_id
    AND from_user_id <> to_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.blocked_users b
      WHERE (b.blocker_id = to_user_id AND b.blocked_id = auth.uid())
         OR (b.blocker_id = auth.uid() AND b.blocked_id = to_user_id)
    )
  );

DROP POLICY IF EXISTS "invitations_update_recipient" ON public.game_invitations;
CREATE POLICY "invitations_update_recipient" ON public.game_invitations
  FOR UPDATE TO authenticated
  USING (
    status = 'pending'
    AND (auth.uid() = to_user_id OR auth.uid() = from_user_id)
  )
  WITH CHECK (
    (auth.uid() = to_user_id AND status IN ('accepted', 'declined'))
    OR (auth.uid() = from_user_id AND status = 'expired')
  );

-- ------------------------------------------------------------------------------
-- 4. Lock Down Server-Only AI PRO Tables from Client Roles
-- ------------------------------------------------------------------------------
REVOKE ALL ON TABLE public.ai_pro_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.ai_pro_access_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ai_pro_sessions TO service_role;
GRANT ALL ON TABLE public.ai_pro_access_attempts TO service_role;

-- ------------------------------------------------------------------------------
-- 5. Idempotency Column & Index on game_moves + Atomic Move Application RPC
-- ------------------------------------------------------------------------------
ALTER TABLE public.game_moves
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_game_moves_idempotency
  ON public.game_moves(game_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- Harden finalize_game_and_elo (add AI-assisted guard, missing-rating guard, search_path)
CREATE OR REPLACE FUNCTION public.finalize_game_and_elo(
  p_game_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_g public.games;
  v_rw public.player_ratings;
  v_rb public.player_ratings;
  v_wp public.profiles;
  v_bp public.profiles;
  v_w_before INTEGER;
  v_b_before INTEGER;
  v_w_score NUMERIC;
  v_b_score NUMERIC;
  v_w_expected NUMERIC;
  v_w_delta INTEGER := 0;
  v_b_delta INTEGER := 0;
  v_w_after INTEGER;
  v_b_after INTEGER;
  v_is_rated BOOLEAN;
BEGIN
  SELECT * INTO v_g FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND OR v_g.status <> 'completed' OR v_g.completed_applied THEN
    RETURN;
  END IF;

  INSERT INTO public.player_ratings (user_id) VALUES (v_g.white_user_id) ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.player_ratings (user_id) VALUES (v_g.black_user_id) ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_rw FROM public.player_ratings WHERE user_id = v_g.white_user_id FOR UPDATE;
  SELECT * INTO v_rb FROM public.player_ratings WHERE user_id = v_g.black_user_id FOR UPDATE;
  SELECT * INTO v_wp FROM public.profiles WHERE id = v_g.white_user_id;
  SELECT * INTO v_bp FROM public.profiles WHERE id = v_g.black_user_id;

  v_w_before := CASE v_g.category
    WHEN 'bullet' THEN v_rw.bullet_rating
    WHEN 'blitz' THEN v_rw.blitz_rating
    WHEN 'rapid' THEN v_rw.rapid_rating
    ELSE v_rw.classical_rating
  END;
  v_b_before := CASE v_g.category
    WHEN 'bullet' THEN v_rb.bullet_rating
    WHEN 'blitz' THEN v_rb.blitz_rating
    WHEN 'rapid' THEN v_rb.rapid_rating
    ELSE v_rb.classical_rating
  END;

  IF v_g.winner = 'w' THEN v_w_score := 1; v_b_score := 0;
  ELSIF v_g.winner = 'b' THEN v_w_score := 0; v_b_score := 1;
  ELSE v_w_score := 0.5; v_b_score := 0.5;
  END IF;

  -- Strictly exclude AI-Assisted, consent-flagged, Casual/Private, and Custom games from ranked Elo
  v_is_rated := (v_g.mode IN ('ranked', 'quick'))
    AND (v_g.category <> 'custom')
    AND NOT COALESCE((v_g.ai_assisted_consent->>'white')::boolean, FALSE)
    AND NOT COALESCE((v_g.ai_assisted_consent->>'black')::boolean, FALSE);

  IF v_is_rated THEN
    v_w_expected := 1.0 / (1.0 + POWER(10.0, (v_b_before - v_w_before)::NUMERIC / 400.0));
    v_w_delta := ROUND(24.0 * (v_w_score - v_w_expected))::INTEGER;
    v_b_delta := -v_w_delta;
  END IF;

  v_w_after := GREATEST(100, LEAST(4000, v_w_before + v_w_delta));
  v_b_after := GREATEST(100, LEAST(4000, v_b_before + v_b_delta));

  UPDATE public.player_ratings
  SET
    bullet_rating = CASE WHEN v_g.category = 'bullet' THEN v_w_after ELSE bullet_rating END,
    blitz_rating = CASE WHEN v_g.category = 'blitz' THEN v_w_after ELSE blitz_rating END,
    rapid_rating = CASE WHEN v_g.category = 'rapid' THEN v_w_after ELSE rapid_rating END,
    classical_rating = CASE WHEN v_g.category IN ('classical', 'custom') THEN v_w_after ELSE classical_rating END,
    peak_rating = GREATEST(peak_rating, v_w_after),
    total_matches = total_matches + 1,
    wins = wins + CASE WHEN v_g.winner = 'w' THEN 1 ELSE 0 END,
    losses = losses + CASE WHEN v_g.winner = 'b' THEN 1 ELSE 0 END,
    draws = draws + CASE WHEN v_g.winner = 'draw' THEN 1 ELSE 0 END
  WHERE user_id = v_g.white_user_id;

  UPDATE public.player_ratings
  SET
    bullet_rating = CASE WHEN v_g.category = 'bullet' THEN v_b_after ELSE bullet_rating END,
    blitz_rating = CASE WHEN v_g.category = 'blitz' THEN v_b_after ELSE blitz_rating END,
    rapid_rating = CASE WHEN v_g.category = 'rapid' THEN v_b_after ELSE rapid_rating END,
    classical_rating = CASE WHEN v_g.category IN ('classical', 'custom') THEN v_b_after ELSE classical_rating END,
    peak_rating = GREATEST(peak_rating, v_b_after),
    total_matches = total_matches + 1,
    wins = wins + CASE WHEN v_g.winner = 'b' THEN 1 ELSE 0 END,
    losses = losses + CASE WHEN v_g.winner = 'w' THEN 1 ELSE 0 END,
    draws = draws + CASE WHEN v_g.winner = 'draw' THEN 1 ELSE 0 END
  WHERE user_id = v_g.black_user_id;

  INSERT INTO public.match_history (
    game_id, user_id, opponent_user_id, opponent_username, mode, category,
    player_color, result, result_reason, rating_before, rating_after, rating_delta,
    total_moves, pgn, final_fen
  )
  VALUES
  (
    v_g.id, v_g.white_user_id, v_g.black_user_id, COALESCE(v_bp.username, 'Opponent'), v_g.mode, v_g.category,
    'w', CASE WHEN v_g.winner = 'w' THEN 'win' WHEN v_g.winner = 'b' THEN 'loss' ELSE 'draw' END,
    v_g.result_reason, v_w_before, v_w_after, v_w_delta, v_g.move_seq, v_g.pgn, v_g.fen
  ),
  (
    v_g.id, v_g.black_user_id, v_g.white_user_id, COALESCE(v_wp.username, 'Opponent'), v_g.mode, v_g.category,
    'b', CASE WHEN v_g.winner = 'b' THEN 'win' WHEN v_g.winner = 'w' THEN 'loss' ELSE 'draw' END,
    v_g.result_reason, v_b_before, v_b_after, v_b_delta, v_g.move_seq, v_g.pgn, v_g.fen
  )
  ON CONFLICT (game_id, user_id) DO NOTHING;

  IF v_g.winner = 'w' THEN
    INSERT INTO public.achievements (user_id, achievement_key) VALUES (v_g.white_user_id, 'first_victory') ON CONFLICT DO NOTHING;
  ELSIF v_g.winner = 'b' THEN
    INSERT INTO public.achievements (user_id, achievement_key) VALUES (v_g.black_user_id, 'first_victory') ON CONFLICT DO NOTHING;
  END IF;

  IF v_g.result_reason = 'checkmate' THEN
    IF v_g.winner = 'w' THEN
      INSERT INTO public.achievements (user_id, achievement_key) VALUES (v_g.white_user_id, 'checkmate_artist') ON CONFLICT DO NOTHING;
    ELSIF v_g.winner = 'b' THEN
      INSERT INTO public.achievements (user_id, achievement_key) VALUES (v_g.black_user_id, 'checkmate_artist') ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  UPDATE public.games SET completed_applied = TRUE WHERE id = v_g.id;
END;
$$;

-- Single-transaction verified chess move persistence + optional completion/Elo finalization
CREATE OR REPLACE FUNCTION public.apply_verified_game_move(
  p_game_id UUID,
  p_expected_seq INTEGER,
  p_new_fen TEXT,
  p_new_pgn TEXT,
  p_new_turn TEXT,
  p_new_status TEXT,
  p_new_move_seq INTEGER,
  p_fen_history JSONB,
  p_white_remaining_ms INTEGER,
  p_black_remaining_ms INTEGER,
  p_winner TEXT,
  p_result_reason TEXT,
  p_played_at TIMESTAMPTZ,
  p_completed_at TIMESTAMPTZ,
  p_by_color TEXT,
  p_from_sq TEXT,
  p_to_sq TEXT,
  p_promotion TEXT,
  p_san TEXT,
  p_captured TEXT,
  p_idempotency_key TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_g public.games;
  v_existing_move public.game_moves;
BEGIN
  SELECT * INTO v_g FROM public.games WHERE id = p_game_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('applied', FALSE, 'error', 'Game not found');
  END IF;

  IF p_idempotency_key IS NOT NULL AND char_length(p_idempotency_key) > 0 THEN
    SELECT * INTO v_existing_move
    FROM public.game_moves
    WHERE game_id = p_game_id
      AND idempotency_key = p_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'applied', TRUE,
        'duplicate', TRUE,
        'game', to_jsonb(v_g),
        'move', to_jsonb(v_existing_move)
      );
    END IF;
  END IF;

  IF v_g.status <> 'active' OR v_g.move_seq <> p_expected_seq THEN
    RETURN jsonb_build_object('applied', FALSE, 'conflict', TRUE, 'error', 'Concurrent move conflict');
  END IF;

  UPDATE public.games
  SET
    fen = p_new_fen,
    pgn = p_new_pgn,
    turn = p_new_turn,
    status = p_new_status,
    move_seq = p_new_move_seq,
    fen_history = p_fen_history,
    white_remaining_ms = p_white_remaining_ms,
    black_remaining_ms = p_black_remaining_ms,
    last_move_at = p_played_at,
    completed_at = p_completed_at,
    winner = p_winner,
    result_reason = p_result_reason,
    draw_offer_by = NULL
  WHERE id = p_game_id
  RETURNING * INTO v_g;

  INSERT INTO public.game_moves (
    game_id, seq, by_color, from_sq, to_sq, promotion, san, captured,
    fen_after, white_ms_after, black_ms_after, played_at, idempotency_key
  )
  VALUES (
    p_game_id, p_new_move_seq, p_by_color, p_from_sq, p_to_sq, NULLIF(p_promotion, ''),
    p_san, NULLIF(p_captured, ''), p_new_fen, p_white_remaining_ms, p_black_remaining_ms,
    p_played_at, NULLIF(p_idempotency_key, '')
  )
  RETURNING * INTO v_existing_move;

  IF p_new_status = 'completed' THEN
    PERFORM public.finalize_game_and_elo(p_game_id);
    SELECT * INTO v_g FROM public.games WHERE id = p_game_id;
  END IF;

  RETURN jsonb_build_object(
    'applied', TRUE,
    'duplicate', FALSE,
    'game', to_jsonb(v_g),
    'move', to_jsonb(v_existing_move)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. Harden claim_matchmaking_pair (Authoritative Rating Lookup & Active-Game Guard)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.claim_matchmaking_pair(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.claim_matchmaking_pair(
  p_user_id UUID,
  p_mode TEXT,
  p_category TEXT,
  p_time_control_id TEXT,
  p_initial_ms INTEGER,
  p_increment_ms INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_ratings public.player_ratings;
  v_caller_rating INTEGER;
  v_opp public.matchmaking_queue;
  v_opp_ratings public.player_ratings;
  v_opp_rating INTEGER;
  v_white UUID;
  v_black UUID;
  v_white_rating INTEGER;
  v_black_rating INTEGER;
  v_game public.games;
BEGIN
  IF p_mode NOT IN ('quick', 'ranked', 'casual') THEN
    RAISE EXCEPTION 'Invalid matchmaking mode';
  END IF;
  IF p_category NOT IN ('bullet', 'blitz', 'rapid', 'classical', 'custom') THEN
    RAISE EXCEPTION 'Invalid time category';
  END IF;
  IF p_initial_ms < 0 OR p_increment_ms < 0 THEN
    RAISE EXCEPTION 'Invalid time control duration';
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player profile not initialized';
  END IF;

  -- Serialize matching per queue bucket to guarantee zero double-pairing under load
  PERFORM pg_advisory_xact_lock(hashtext('matchmaking:' || p_mode || ':' || p_time_control_id));

  -- Prevent joining matchmaking if the player already has an active online match
  IF EXISTS (
    SELECT 1 FROM public.games g
    WHERE g.status = 'active'
      AND (g.white_user_id = p_user_id OR g.black_user_id = p_user_id)
  ) THEN
    RAISE EXCEPTION 'You already have an active match in progress';
  END IF;

  INSERT INTO public.player_ratings (user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_ratings FROM public.player_ratings WHERE user_id = p_user_id;

  v_caller_rating := CASE p_category
    WHEN 'bullet' THEN v_ratings.bullet_rating
    WHEN 'blitz' THEN v_ratings.blitz_rating
    WHEN 'rapid' THEN v_ratings.rapid_rating
    ELSE v_ratings.classical_rating
  END;

  -- Prune stale queue entries (> 15 mins old) or players already seated in active matches
  DELETE FROM public.matchmaking_queue q
  WHERE q.queued_at < NOW() - INTERVAL '15 minutes'
     OR EXISTS (
       SELECT 1 FROM public.games g
       WHERE g.status = 'active'
         AND (g.white_user_id = q.user_id OR g.black_user_id = q.user_id)
     );

  SELECT q.* INTO v_opp
  FROM public.matchmaking_queue q
  WHERE q.user_id <> p_user_id
    AND q.mode = p_mode
    AND q.time_control_id = p_time_control_id
    AND (p_mode <> 'ranked' OR ABS(q.rating - v_caller_rating) <= 450)
    AND NOT EXISTS (
      SELECT 1 FROM public.blocked_users b
      WHERE (b.blocker_id = p_user_id AND b.blocked_id = q.user_id)
         OR (b.blocker_id = q.user_id AND b.blocked_id = p_user_id)
    )
  ORDER BY ABS(q.rating - v_caller_rating), q.queued_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    INSERT INTO public.matchmaking_queue (user_id, mode, category, time_control_id, initial_ms, increment_ms, rating, queued_at)
    VALUES (p_user_id, p_mode, p_category, p_time_control_id, p_initial_ms, p_increment_ms, v_caller_rating, NOW())
    ON CONFLICT (user_id) DO UPDATE SET
      mode = EXCLUDED.mode,
      category = EXCLUDED.category,
      time_control_id = EXCLUDED.time_control_id,
      initial_ms = EXCLUDED.initial_ms,
      increment_ms = EXCLUDED.increment_ms,
      rating = EXCLUDED.rating,
      queued_at = NOW();

    RETURN jsonb_build_object('matched', FALSE);
  END IF;

  SELECT * INTO v_opp_ratings FROM public.player_ratings WHERE user_id = v_opp.user_id;
  v_opp_rating := COALESCE(
    CASE p_category
      WHEN 'bullet' THEN v_opp_ratings.bullet_rating
      WHEN 'blitz' THEN v_opp_ratings.blitz_rating
      WHEN 'rapid' THEN v_opp_ratings.rapid_rating
      ELSE v_opp_ratings.classical_rating
    END,
    v_opp.rating,
    1200
  );

  DELETE FROM public.matchmaking_queue WHERE user_id IN (p_user_id, v_opp.user_id);

  IF random() < 0.5 THEN
    v_white := p_user_id; v_white_rating := v_caller_rating;
    v_black := v_opp.user_id; v_black_rating := v_opp_rating;
  ELSE
    v_white := v_opp.user_id; v_white_rating := v_opp_rating;
    v_black := p_user_id; v_black_rating := v_caller_rating;
  END IF;

  INSERT INTO public.games (
    mode, category, time_control_id, initial_ms, increment_ms,
    white_user_id, black_user_id, white_rating_snapshot, black_rating_snapshot,
    white_remaining_ms, black_remaining_ms, allow_spectators
  )
  VALUES (
    p_mode, p_category, p_time_control_id, p_initial_ms, p_increment_ms,
    v_white, v_black, v_white_rating, v_black_rating,
    p_initial_ms, p_initial_ms, TRUE
  )
  RETURNING * INTO v_game;

  RETURN jsonb_build_object('matched', TRUE, 'game', to_jsonb(v_game));
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. Strict Function EXECUTE Least-Privilege Grants
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.ensure_player_bootstrap(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_player_bootstrap(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.accept_friend_request(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_friend_request(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.claim_matchmaking_pair(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_matchmaking_pair(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.finalize_game_and_elo(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_game_and_elo(UUID) TO service_role;

REVOKE ALL ON FUNCTION public.apply_verified_game_move(
  UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, INTEGER, INTEGER,
  TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_verified_game_move(
  UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB, INTEGER, INTEGER,
  TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT
) TO service_role;

-- ------------------------------------------------------------------------------
-- 8. Ensure Friendships & Matchmaking Queue Participate in Supabase Realtime
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.friendships;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.matchmaking_queue;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

COMMIT;

-- ==============================================================================
-- Post-Execution Verification Queries (Run in Supabase SQL Editor if desired)
-- ==============================================================================
-- 1. Confirm RLS is enabled on all 19 public tables:
-- SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;
--
-- 2. Confirm restricted EXECUTE privileges on backend-only RPCs:
-- SELECT routine_name, grantee, privilege_type
-- FROM information_schema.routine_privileges
-- WHERE routine_schema = 'public'
--   AND routine_name IN ('claim_matchmaking_pair', 'finalize_game_and_elo', 'apply_verified_game_move', 'ensure_player_bootstrap', 'accept_friend_request')
-- ORDER BY routine_name, grantee;
--
-- 3. Confirm Realtime tables:
-- SELECT tablename FROM pg_publication_tables WHERE pubname = 'supabase_realtime' ORDER BY tablename;
