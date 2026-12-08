-- ==============================================================================
-- ROYAL CHESS — Grandmaster Luxury Edition V6.0
-- Migration 002: Strict Row Level Security (RLS) & Storage Bucket Policies
-- ==============================================================================

-- Enable RLS on ALL 19 application tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friend_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matchmaking_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_pro_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_pro_access_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;

-- Prevent clients from directly escalating points on profiles via trigger
CREATE OR REPLACE FUNCTION public.protect_profile_server_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF auth.role() = 'authenticated' THEN
    NEW.points := OLD.points;
    NEW.player_id := OLD.player_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_server_fields();

-- 1. Profiles: readable by authenticated/anon (contains ZERO email), editable only by owner
CREATE POLICY "profiles_select_public" ON public.profiles
  FOR SELECT USING (true);

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2. Player Ratings: public read for leaderboards, strictly server-mutated
CREATE POLICY "ratings_select_public" ON public.player_ratings
  FOR SELECT USING (true);

-- 3. User Preferences: strictly private to owner
CREATE POLICY "prefs_select_own" ON public.user_preferences
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "prefs_insert_own" ON public.user_preferences
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "prefs_update_own" ON public.user_preferences
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 4. Friend Requests: only sender or recipient
CREATE POLICY "friend_requests_select_participant" ON public.friend_requests
  FOR SELECT TO authenticated
  USING (auth.uid() = from_user_id OR auth.uid() = to_user_id);

CREATE POLICY "friend_requests_insert_sender" ON public.friend_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = from_user_id
    AND from_user_id <> to_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.blocked_users b
      WHERE (b.blocker_id = to_user_id AND b.blocked_id = auth.uid())
    )
  );

CREATE POLICY "friend_requests_update_participants" ON public.friend_requests
  FOR UPDATE TO authenticated
  USING (auth.uid() = to_user_id OR auth.uid() = from_user_id);

-- 5. Friendships: only members of the friendship
CREATE POLICY "friendships_select_own" ON public.friendships
  FOR SELECT TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);

CREATE POLICY "friendships_delete_own" ON public.friendships
  FOR DELETE TO authenticated
  USING (auth.uid() = user_a OR auth.uid() = user_b);

-- 6. Blocked Users: strictly owner
CREATE POLICY "blocked_select_own" ON public.blocked_users
  FOR SELECT TO authenticated USING (auth.uid() = blocker_id);
CREATE POLICY "blocked_insert_own" ON public.blocked_users
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = blocker_id);
CREATE POLICY "blocked_delete_own" ON public.blocked_users
  FOR DELETE TO authenticated USING (auth.uid() = blocker_id);

-- 7. Game Rooms & Members: visible to host, members, or waiting/spectatable rooms
CREATE POLICY "rooms_select_authorized" ON public.game_rooms
  FOR SELECT TO authenticated
  USING (
    host_user_id = auth.uid()
    OR status = 'waiting'
    OR EXISTS (SELECT 1 FROM public.room_members rm WHERE rm.room_id = id AND rm.user_id = auth.uid())
  );

CREATE POLICY "room_members_select_authorized" ON public.room_members
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.room_members rm WHERE rm.room_id = room_id AND rm.user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.game_rooms gr WHERE gr.id = room_id AND gr.host_user_id = auth.uid())
  );

-- 8. Game Invitations: only sender or recipient
CREATE POLICY "invitations_select_participant" ON public.game_invitations
  FOR SELECT TO authenticated
  USING (auth.uid() = from_user_id OR auth.uid() = to_user_id);

CREATE POLICY "invitations_insert_sender" ON public.game_invitations
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = from_user_id AND from_user_id <> to_user_id);

CREATE POLICY "invitations_update_recipient" ON public.game_invitations
  FOR UPDATE TO authenticated
  USING (auth.uid() = to_user_id OR auth.uid() = from_user_id);

-- 9. Matchmaking Queue: player sees only their own queue row (matching runs via RPC/service role)
CREATE POLICY "queue_select_own" ON public.matchmaking_queue
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

-- 10. Games & Moves: readable by players or when allow_spectators = true; NEVER directly client-written
CREATE POLICY "games_select_authorized" ON public.games
  FOR SELECT TO authenticated
  USING (
    white_user_id = auth.uid()
    OR black_user_id = auth.uid()
    OR allow_spectators = TRUE
  );

CREATE POLICY "game_moves_select_authorized" ON public.game_moves
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.games g
      WHERE g.id = game_id
        AND (g.white_user_id = auth.uid() OR g.black_user_id = auth.uid() OR g.allow_spectators = TRUE)
    )
  );

-- 11. In-Match Chat Messages: participants & spectators read; active participants insert via authenticated policy or server
CREATE POLICY "game_messages_select_authorized" ON public.game_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.games g
      WHERE g.id = game_id
        AND (g.white_user_id = auth.uid() OR g.black_user_id = auth.uid() OR g.allow_spectators = TRUE)
    )
  );

-- 12. Notifications: strictly recipient
CREATE POLICY "notifications_select_own" ON public.notifications
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "notifications_update_own" ON public.notifications
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- 13. Match History & Achievements: public read for profile display, server/RPC written
CREATE POLICY "match_history_select_public" ON public.match_history
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "achievements_select_public" ON public.achievements
  FOR SELECT TO authenticated USING (true);

-- 14. Reports: reporter can insert & view own reports
CREATE POLICY "reports_insert_own" ON public.reports
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = reporter_user_id);
CREATE POLICY "reports_select_own" ON public.reports
  FOR SELECT TO authenticated USING (auth.uid() = reporter_user_id);

-- 15. ai_pro_sessions & ai_pro_access_attempts intentionally have ZERO client policies (service_role only)

-- 16. Supabase Storage bucket & RLS for avatars and board scans
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'royal-chess-media',
  'royal-chess-media',
  TRUE,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "media_public_read" ON storage.objects
  FOR SELECT USING (bucket_id = 'royal-chess-media');

CREATE POLICY "media_owner_upload" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'royal-chess-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "media_owner_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'royal-chess-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "media_owner_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'royal-chess-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
