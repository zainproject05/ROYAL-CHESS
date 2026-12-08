-- ==============================================================================
-- ROYAL CHESS — Grandmaster Luxury Edition V9.0
-- Migration 005: Bootstrap Extension Qualification Hotfix & Auto Performance Preset
-- Forward-only, idempotent migration. Does NOT alter or recreate 001-004 tables.
-- ==============================================================================

-- 1. Preserve production hotfix: qualify pgcrypto functions inside extensions schema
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
      v_candidate_user := v_base_user || '_' || SUBSTR(ENCODE(extensions.gen_random_bytes(3), 'hex'), 1, 5);
      v_player_id := 'RC-' || UPPER(SUBSTR(ENCODE(extensions.gen_random_bytes(4), 'hex'), 1, 6));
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

-- 2. Allow 'auto' in user_preferences.graphics_quality & default to 'auto'
DO $$
DECLARE
  v_con_name TEXT;
BEGIN
  SELECT conname INTO v_con_name
  FROM pg_constraint
  WHERE conrelid = 'public.user_preferences'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%graphics_quality%';

  IF v_con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.user_preferences DROP CONSTRAINT %I', v_con_name);
  END IF;

  ALTER TABLE public.user_preferences
    ADD CONSTRAINT user_preferences_graphics_quality_check
    CHECK (graphics_quality IN ('auto', 'low', 'medium', 'high', 'ultra', 'cinematic'));

  ALTER TABLE public.user_preferences
    ALTER COLUMN graphics_quality SET DEFAULT 'auto';
END $$;
