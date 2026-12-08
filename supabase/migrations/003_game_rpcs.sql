-- ==============================================================================
-- ROYAL CHESS — Grandmaster Luxury Edition V6.0
-- Migration 003: Atomic Transactional RPCs (Profile Bootstrap, Friends, Matchmaking, Elo)
-- ==============================================================================

-- 1. Idempotent Player Bootstrap on Google OAuth Login
CREATE OR REPLACE FUNCTION public.ensure_player_bootstrap(
  p_display_name TEXT DEFAULT 'Grandmaster'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_display TEXT;
  v_base_user TEXT;
  v_candidate_user TEXT;
  v_player_id TEXT;
  v_profile public.profiles;
  v_ratings public.player_ratings;
  v_prefs public.user_preferences;
  v_attempt INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;

  IF NOT FOUND THEN
    v_clean_display := LEFT(COALESCE(NULLIF(TRIM(p_display_name), ''), 'Royal Player'), 48);
    v_base_user := REGEXP_REPLACE(LOWER(v_clean_display), '[^a-z0-9_]', '', 'g');
    IF char_length(v_base_user) < 3 THEN
      v_base_user := 'player';
    END IF;
    v_base_user := LEFT(v_base_user, 16);

    LOOP
      v_attempt := v_attempt + 1;
      v_candidate_user := v_base_user || '_' || SUBSTR(ENCODE(gen_random_bytes(3), 'hex'), 1, 5);
      v_player_id := 'RC-' || UPPER(SUBSTR(ENCODE(gen_random_bytes(4), 'hex'), 1, 6));
      BEGIN
        INSERT INTO public.profiles (id, player_id, username, username_lower, display_name, online_status)
        VALUES (v_uid, v_player_id, v_candidate_user, LOWER(v_candidate_user), v_clean_display, 'online')
        RETURNING * INTO v_profile;
        EXIT;
      EXCEPTION WHEN unique_violation THEN
        IF v_attempt >= 8 THEN
          RAISE;
        END IF;
      END;
    END LOOP;
  ELSE
    UPDATE public.profiles SET online_status = 'online', last_seen_at = NOW() WHERE id = v_uid RETURNING * INTO v_profile;
  END IF;

  INSERT INTO public.player_ratings (user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  INSERT INTO public.user_preferences (user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_ratings FROM public.player_ratings WHERE user_id = v_uid;
  SELECT * INTO v_prefs FROM public.user_preferences WHERE user_id = v_uid;

  RETURN jsonb_build_object(
    'profile', to_jsonb(v_profile),
    'ratings', to_jsonb(v_ratings),
    'preferences', to_jsonb(v_prefs)
  );
END;
$$;

-- 2. Accept Friend Request Atomically
CREATE OR REPLACE FUNCTION public.accept_friend_request(p_request_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_req public.friend_requests;
  v_a UUID;
  v_b UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_req FROM public.friend_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_req.to_user_id <> v_uid OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Invalid or unauthorized friend request';
  END IF;

  UPDATE public.friend_requests SET status = 'accepted', updated_at = NOW() WHERE id = p_request_id;

  v_a := LEAST(v_req.from_user_id, v_req.to_user_id);
  v_b := GREATEST(v_req.from_user_id, v_req.to_user_id);

  INSERT INTO public.friendships (user_a, user_b) VALUES (v_a, v_b) ON CONFLICT DO NOTHING;

  INSERT INTO public.notifications (user_id, type, title, body, payload)
  VALUES (
    v_req.from_user_id,
    'friend_accepted',
    'Friend Request Accepted',
    'Your friend request has been accepted.',
    jsonb_build_object('friendUserId', v_uid)
  );
END;
$$;

-- 3. Atomic Matchmaking Pair Claim (Called by backend service role)
CREATE OR REPLACE FUNCTION public.claim_matchmaking_pair(
  p_user_id UUID,
  p_mode TEXT,
  p_category TEXT,
  p_time_control_id TEXT,
  p_initial_ms INTEGER,
  p_increment_ms INTEGER,
  p_rating INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opp public.matchmaking_queue;
  v_white UUID;
  v_black UUID;
  v_white_rating INTEGER;
  v_black_rating INTEGER;
  v_game public.games;
BEGIN
  -- Remove stale queue entries (> 15 mins old)
  DELETE FROM public.matchmaking_queue WHERE queued_at < NOW() - INTERVAL '15 minutes';

  -- Look for a compatible waiting opponent excluding blocked pairs
  SELECT q.* INTO v_opp
  FROM public.matchmaking_queue q
  WHERE q.user_id <> p_user_id
    AND q.mode = p_mode
    AND q.time_control_id = p_time_control_id
    AND (p_mode <> 'ranked' OR ABS(q.rating - p_rating) <= 450)
    AND NOT EXISTS (
      SELECT 1 FROM public.blocked_users b
      WHERE (b.blocker_id = p_user_id AND b.blocked_id = q.user_id)
         OR (b.blocker_id = q.user_id AND b.blocked_id = p_user_id)
    )
  ORDER BY ABS(q.rating - p_rating), q.queued_at
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    INSERT INTO public.matchmaking_queue (user_id, mode, category, time_control_id, initial_ms, increment_ms, rating, queued_at)
    VALUES (p_user_id, p_mode, p_category, p_time_control_id, p_initial_ms, p_increment_ms, p_rating, NOW())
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

  -- Claimed opponent atomically: delete both from queue and create authoritative match
  DELETE FROM public.matchmaking_queue WHERE user_id IN (p_user_id, v_opp.user_id);

  IF random() < 0.5 THEN
    v_white := p_user_id; v_white_rating := p_rating;
    v_black := v_opp.user_id; v_black_rating := v_opp.rating;
  ELSE
    v_white := v_opp.user_id; v_white_rating := v_opp.rating;
    v_black := p_user_id; v_black_rating := p_rating;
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

-- 4. Atomic Match Finalization + Single-Execution Elo Calculation
CREATE OR REPLACE FUNCTION public.finalize_game_and_elo(
  p_game_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

  -- Strictly exclude AI-Assisted and Casual/Private unrated games from ranked Elo
  v_is_rated := (v_g.mode IN ('ranked', 'quick')) AND (v_g.category <> 'custom');

  IF v_is_rated THEN
    v_w_expected := 1.0 / (1.0 + POWER(10.0, (v_b_before - v_w_before)::NUMERIC / 400.0));
    v_w_delta := ROUND(24.0 * (v_w_score - v_w_expected))::INTEGER;
    v_b_delta := -v_w_delta;
  END IF;

  v_w_after := GREATEST(100, v_w_before + v_w_delta);
  v_b_after := GREATEST(100, v_b_before + v_b_delta);

  -- Update ratings & W/D/L counts atomically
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

  -- Record Match History for both participants
  INSERT INTO public.match_history (
    game_id, user_id, opponent_user_id, opponent_username, mode, category,
    player_color, result, result_reason, rating_before, rating_after, rating_delta,
    total_moves, pgn, final_fen
  )
  VALUES
  (
    v_g.id, v_g.white_user_id, v_g.black_user_id, v_bp.username, v_g.mode, v_g.category,
    'w', CASE WHEN v_g.winner = 'w' THEN 'win' WHEN v_g.winner = 'b' THEN 'loss' ELSE 'draw' END,
    v_g.result_reason, v_w_before, v_w_after, v_w_delta, v_g.move_seq, v_g.pgn, v_g.fen
  ),
  (
    v_g.id, v_g.black_user_id, v_g.white_user_id, v_wp.username, v_g.mode, v_g.category,
    'b', CASE WHEN v_g.winner = 'b' THEN 'win' WHEN v_g.winner = 'w' THEN 'loss' ELSE 'draw' END,
    v_g.result_reason, v_b_before, v_b_after, v_b_delta, v_g.move_seq, v_g.pgn, v_g.fen
  )
  ON CONFLICT (game_id, user_id) DO NOTHING;

  -- Unlock core milestones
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
