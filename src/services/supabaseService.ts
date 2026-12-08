import { getSupabaseClient } from '../lib/supabase';
import type {
  AchievementDoc,
  AiProSettings,
  FriendRequestDoc,
  GameInvitationDoc,
  MatchHistoryDoc,
  NotificationDoc,
  PrivateUserMeta,
  PublicProfile,
  TimeCategory,
  UserPreferences,
} from '../shared/chessTypes';
import { DEFAULT_AI_PRO_SETTINGS } from '../lib/stockfishService';

export const DEFAULT_PREFERENCES: Omit<UserPreferences, 'uid'> = {
  pieceSet: 'royal_sovereign',
  boardDesign: 'obsidian_gold_marble',
  tableDesign: 'royal_executive_table',
  arenaDesign: 'grandmaster_club',
  cameraMode: 'classic_grandmaster',
  graphicsQuality: 'high',
  animationSpeed: 1,
  showCoordinates: true,
  showLegalMoves: true,
  autoOrientBoard: true,
  autoHideHud: false,
  highContrastBoard: false,
  reducedMotion: false,
  masterVolume: 0.7,
  musicVolume: 0.35,
  sfxVolume: 0.85,
  ambientVolume: 0.45,
  notifVolume: 0.8,
  muted: false,
  language: 'en',
};

function mapDbProfile(
  p: Record<string, unknown>,
  r?: Record<string, unknown> | null
): PublicProfile {
  return {
    uid: String(p.id),
    playerId: String(p.player_id || 'RC-000000'),
    username: String(p.username || 'player'),
    usernameLower: String(p.username_lower || 'player'),
    displayName: String(p.display_name || 'Royal Player'),
    avatarUrl: String(p.avatar_url || ''),
    points: Number(p.points ?? 1000),
    bulletRating: Number(r?.bullet_rating ?? 1200),
    blitzRating: Number(r?.blitz_rating ?? 1200),
    rapidRating: Number(r?.rapid_rating ?? 1200),
    classicalRating: Number(r?.classical_rating ?? 1200),
    peakRating: Number(r?.peak_rating ?? 1200),
    totalMatches: Number(r?.total_matches ?? 0),
    wins: Number(r?.wins ?? 0),
    losses: Number(r?.losses ?? 0),
    draws: Number(r?.draws ?? 0),
    onlineStatus: (p.online_status as PublicProfile['onlineStatus']) || 'online',
    privacyShowOnline: Boolean(p.privacy_show_online ?? true),
    privacyAllowChallenges: Boolean(p.privacy_allow_challenges ?? true),
    privacyAllowSpectators: Boolean(p.privacy_allow_spectators ?? true),
    lastSeenMs: p.last_seen_at ? Date.parse(String(p.last_seen_at)) : Date.now(),
    createdAtMs: p.created_at ? Date.parse(String(p.created_at)) : Date.now(),
  };
}

function mapDbPreferences(uid: string, row: Record<string, unknown> | null): UserPreferences {
  if (!row) return { uid, ...DEFAULT_PREFERENCES };
  return {
    uid,
    pieceSet: (row.piece_set as UserPreferences['pieceSet']) || DEFAULT_PREFERENCES.pieceSet,
    boardDesign:
      (row.board_design as UserPreferences['boardDesign']) || DEFAULT_PREFERENCES.boardDesign,
    tableDesign:
      (row.table_design as UserPreferences['tableDesign']) || DEFAULT_PREFERENCES.tableDesign,
    arenaDesign:
      (row.arena_design as UserPreferences['arenaDesign']) || DEFAULT_PREFERENCES.arenaDesign,
    cameraMode: 'classic_grandmaster',
    graphicsQuality:
      (row.graphics_quality as UserPreferences['graphicsQuality']) ||
      DEFAULT_PREFERENCES.graphicsQuality,
    animationSpeed: Number(row.animation_speed ?? 1),
    showCoordinates: Boolean(row.show_coordinates ?? true),
    showLegalMoves: Boolean(row.show_legal_moves ?? true),
    autoOrientBoard: Boolean(row.auto_orient_board ?? true),
    autoHideHud: Boolean(row.auto_hide_hud ?? false),
    highContrastBoard: Boolean(row.high_contrast_board ?? false),
    reducedMotion: Boolean(row.reduced_motion ?? false),
    masterVolume: Number(row.master_volume ?? 0.7),
    musicVolume: Number(row.music_volume ?? 0.35),
    sfxVolume: Number(row.sfx_volume ?? 0.85),
    ambientVolume: Number(row.ambient_volume ?? 0.45),
    notifVolume: Number(row.notif_volume ?? 0.8),
    muted: Boolean(row.muted ?? false),
    language: (row.language as 'en' | 'id') || 'en',
  };
}

export async function bootstrapPlayerAccount(displayNameHint?: string): Promise<{
  publicProfile: PublicProfile;
  preferences: UserPreferences;
  privateMeta: PrivateUserMeta;
  aiProSettings: AiProSettings;
}> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase client unavailable.');

  const { data: rpcData, error: rpcErr } = await sb.rpc('ensure_player_bootstrap', {
    p_display_name: displayNameHint || 'Royal Player',
  });
  if (rpcErr || !rpcData) {
    throw new Error(rpcErr?.message || 'Failed to initialize player profile.');
  }

  const raw = rpcData as {
    profile: Record<string, unknown>;
    ratings: Record<string, unknown>;
    preferences: Record<string, unknown>;
  };

  const uid = String(raw.profile.id);
  const { data: blocks } = await sb
    .from('blocked_users')
    .select('blocked_id')
    .eq('blocker_id', uid);

  const publicProfile = mapDbProfile(raw.profile, raw.ratings);
  const preferences = mapDbPreferences(uid, raw.preferences);
  const privateMeta: PrivateUserMeta = {
    uid,
    blockedUids: (blocks || []).map((b) => String(b.blocked_id)),
    privacyShowOnline: publicProfile.privacyShowOnline,
    privacyAllowChallenges: publicProfile.privacyAllowChallenges,
    privacyAllowSpectators: publicProfile.privacyAllowSpectators,
  };

  const rawAiPro = (raw.preferences?.ai_pro_settings || {}) as Partial<AiProSettings>;
  const aiProSettings: AiProSettings = { ...DEFAULT_AI_PRO_SETTINGS, ...rawAiPro };

  return { publicProfile, preferences, privateMeta, aiProSettings };
}

export async function updateOnlineStatus(
  uid: string,
  status: 'online' | 'ingame' | 'offline'
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb
    .from('profiles')
    .update({ online_status: status, last_seen_at: new Date().toISOString() })
    .eq('id', uid);
}

export async function updateUserProfile(
  uid: string,
  updates: { username?: string; displayName?: string; avatarUrl?: string }
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase client unavailable.');

  const payload: Record<string, unknown> = {};
  if (updates.displayName !== undefined) {
    const clean = updates.displayName.trim().slice(0, 48);
    if (!clean) throw new Error('Display name cannot be empty.');
    payload.display_name = clean;
  }
  if (updates.username !== undefined) {
    const clean = updates.username.trim().replace(/[^a-zA-Z0-9_]/g, '');
    if (clean.length < 3 || clean.length > 24) {
      throw new Error('Username must be 3–24 characters (letters, numbers, underscores).');
    }
    payload.username = clean;
    payload.username_lower = clean.toLowerCase();
  }
  if (updates.avatarUrl !== undefined) {
    payload.avatar_url = updates.avatarUrl;
  }

  const { error } = await sb.from('profiles').update(payload).eq('id', uid);
  if (error) {
    if (error.code === '23505') {
      throw new Error('That username is already taken.');
    }
    throw new Error(error.message);
  }
}

export async function uploadPlayerAvatar(uid: string, file: File): Promise<string> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase client unavailable.');
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error('Only JPEG, PNG, or WEBP avatars are supported.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Avatar file must be under 5 MB.');
  }
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${uid}/avatar-${Date.now()}.${ext}`;
  const { error: uploadErr } = await sb.storage
    .from('royal-chess-media')
    .upload(path, file, { upsert: true, contentType: file.type });
  if (uploadErr) throw new Error(uploadErr.message);

  const { data } = sb.storage.from('royal-chess-media').getPublicUrl(path);
  await updateUserProfile(uid, { avatarUrl: data.publicUrl });
  return data.publicUrl;
}

export async function saveUserPreferences(prefs: UserPreferences): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb || !prefs.uid) return;
  const { error } = await sb.from('user_preferences').upsert({
    user_id: prefs.uid,
    piece_set: prefs.pieceSet,
    board_design: prefs.boardDesign,
    table_design: prefs.tableDesign,
    arena_design: prefs.arenaDesign,
    graphics_quality: prefs.graphicsQuality,
    animation_speed: prefs.animationSpeed,
    show_coordinates: prefs.showCoordinates,
    show_legal_moves: prefs.showLegalMoves,
    auto_orient_board: prefs.autoOrientBoard,
    auto_hide_hud: prefs.autoHideHud,
    high_contrast_board: prefs.highContrastBoard,
    reduced_motion: prefs.reducedMotion,
    master_volume: prefs.masterVolume,
    music_volume: prefs.musicVolume,
    sfx_volume: prefs.sfxVolume,
    ambient_volume: prefs.ambientVolume,
    notif_volume: prefs.notifVolume,
    muted: prefs.muted,
    language: prefs.language,
  });
  if (error) throw new Error(error.message);
}

export async function saveAiProSettings(uid: string, settings: AiProSettings): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb || !uid) return;
  await sb.from('user_preferences').upsert({
    user_id: uid,
    ai_pro_settings: settings,
  });
}

export async function updatePrivacySettings(
  uid: string,
  meta: Partial<Pick<PrivateUserMeta, 'privacyShowOnline' | 'privacyAllowChallenges' | 'privacyAllowSpectators'>>
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb || !uid) return;
  const patch: Record<string, unknown> = {};
  if (meta.privacyShowOnline !== undefined) patch.privacy_show_online = meta.privacyShowOnline;
  if (meta.privacyAllowChallenges !== undefined)
    patch.privacy_allow_challenges = meta.privacyAllowChallenges;
  if (meta.privacyAllowSpectators !== undefined)
    patch.privacy_allow_spectators = meta.privacyAllowSpectators;
  if (Object.keys(patch).length > 0) {
    await sb.from('profiles').update(patch).eq('id', uid);
  }
}

export async function blockPlayer(uid: string, targetUid: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.from('blocked_users').upsert({ blocker_id: uid, blocked_id: targetUid });
}

export async function unblockPlayer(uid: string, targetUid: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.from('blocked_users').delete().eq('blocker_id', uid).eq('blocked_id', targetUid);
}

export async function fetchBlockedUsers(uid: string): Promise<PublicProfile[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data: blocks } = await sb
    .from('blocked_users')
    .select('blocked_id')
    .eq('blocker_id', uid);
  if (!blocks || blocks.length === 0) return [];
  const ids = blocks.map((b) => String(b.blocked_id));
  const { data: profiles } = await sb
    .from('profiles')
    .select('*, player_ratings(*)')
    .in('id', ids);
  if (!profiles) return [];
  return profiles.map((row) => {
    const ratingRow = Array.isArray(row.player_ratings)
      ? row.player_ratings[0]
      : row.player_ratings;
    return mapDbProfile(row, ratingRow as Record<string, unknown> | null);
  });
}

export async function fetchRecentOpponents(uid: string, maxOpponents = 8): Promise<PublicProfile[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data: rows } = await sb
    .from('match_history')
    .select('opponent_user_id')
    .eq('user_id', uid)
    .not('opponent_user_id', 'is', null)
    .order('played_at', { ascending: false })
    .limit(24);
  if (!rows || rows.length === 0) return [];

  const uniqueIds: string[] = [];
  for (const r of rows) {
    const oid = r.opponent_user_id ? String(r.opponent_user_id) : '';
    if (oid && oid !== uid && !uniqueIds.includes(oid)) {
      uniqueIds.push(oid);
      if (uniqueIds.length >= maxOpponents) break;
    }
  }
  if (uniqueIds.length === 0) return [];

  const { data: profiles } = await sb
    .from('profiles')
    .select('*, player_ratings(*)')
    .in('id', uniqueIds);
  if (!profiles) return [];

  const byId = new Map<string, PublicProfile>();
  for (const row of profiles) {
    const ratingRow = Array.isArray(row.player_ratings)
      ? row.player_ratings[0]
      : row.player_ratings;
    const mapped = mapDbProfile(row, ratingRow as Record<string, unknown> | null);
    byId.set(mapped.uid, mapped);
  }
  return uniqueIds.map((id) => byId.get(id)).filter((p): p is PublicProfile => Boolean(p));
}

export async function searchPlayers(term: string): Promise<PublicProfile[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const clean = term.trim();
  if (!clean) return [];

  const upper = clean.toUpperCase();
  const isId = upper.startsWith('RC-');
  if (!isId && clean.length < 2) return [];

  const escapedPrefix = clean
    .toLowerCase()
    .replace(/\\/g, '\\\\')
    .replace(/%/g, '\\%')
    .replace(/_/g, '\\_');

  const query = sb
    .from('profiles')
    .select('*, player_ratings(*)')
    .limit(12);

  const { data, error } = isId
    ? await query.eq('player_id', upper)
    : await query.ilike('username_lower', `${escapedPrefix}%`);

  if (error || !data) return [];
  return data.map((row) => {
    const ratingRow = Array.isArray(row.player_ratings)
      ? row.player_ratings[0]
      : row.player_ratings;
    return mapDbProfile(row, ratingRow as Record<string, unknown> | null);
  });
}

export async function fetchFriendsProfiles(uid: string): Promise<PublicProfile[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data: pairs } = await sb
    .from('friendships')
    .select('user_a, user_b')
    .or(`user_a.eq.${uid},user_b.eq.${uid}`);
  if (!pairs || pairs.length === 0) return [];

  const friendIds = pairs.map((p) => (p.user_a === uid ? p.user_b : p.user_a));
  const { data: profiles } = await sb
    .from('profiles')
    .select('*, player_ratings(*)')
    .in('id', friendIds);
  if (!profiles) return [];

  return profiles.map((row) => {
    const ratingRow = Array.isArray(row.player_ratings)
      ? row.player_ratings[0]
      : row.player_ratings;
    return mapDbProfile(row, ratingRow as Record<string, unknown> | null);
  });
}

export async function sendFriendRequest(fromUid: string, targetUid: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase client unavailable.');
  const { error } = await sb.from('friend_requests').insert({
    from_user_id: fromUid,
    to_user_id: targetUid,
    status: 'pending',
  });
  if (error) {
    if (error.code === '23505') {
      throw new Error('A friend request is already pending with this player.');
    }
    throw new Error(error.message);
  }
}

export async function respondFriendRequest(
  reqId: string,
  action: 'accepted' | 'declined' | 'cancelled'
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  if (action === 'accepted') {
    const { error } = await sb.rpc('accept_friend_request', { p_request_id: reqId });
    if (error) throw new Error(error.message);
    return;
  }
  await sb.from('friend_requests').update({ status: action }).eq('id', reqId);
}

export async function removeFriend(uid: string, friendUid: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  const userA = uid < friendUid ? uid : friendUid;
  const userB = uid < friendUid ? friendUid : uid;
  await sb.from('friendships').delete().eq('user_a', userA).eq('user_b', userB);
}

export async function fetchLeaderboard(
  category: Exclude<TimeCategory, 'custom'>,
  maxRows = 50
): Promise<PublicProfile[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const col =
    category === 'bullet'
      ? 'bullet_rating'
      : category === 'blitz'
        ? 'blitz_rating'
        : category === 'rapid'
          ? 'rapid_rating'
          : 'classical_rating';

  const { data } = await sb
    .from('player_ratings')
    .select('*, profiles!inner(*)')
    .order(col, { ascending: false })
    .limit(maxRows);

  if (!data) return [];
  return data.map((row) => {
    const prof = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as Record<
      string,
      unknown
    >;
    return mapDbProfile(prof, row);
  });
}

export async function fetchMatchHistory(uid: string, maxRows = 40): Promise<MatchHistoryDoc[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data } = await sb
    .from('match_history')
    .select('*')
    .eq('user_id', uid)
    .order('played_at', { ascending: false })
    .limit(maxRows);

  if (!data) return [];
  return data.map((row) => ({
    id: String(row.id),
    gameId: String(row.game_id),
    uid: String(row.user_id),
    opponentUid: String(row.opponent_user_id || ''),
    opponentUsername: String(row.opponent_username || 'Opponent'),
    mode: row.mode as MatchHistoryDoc['mode'],
    category: row.category as MatchHistoryDoc['category'],
    playerColor: row.player_color as 'w' | 'b',
    result: row.result as MatchHistoryDoc['result'],
    resultReason: String(row.result_reason || ''),
    ratingBefore: Number(row.rating_before ?? 1200),
    ratingAfter: Number(row.rating_after ?? 1200),
    ratingDelta: Number(row.rating_delta ?? 0),
    totalMoves: Number(row.total_moves ?? 0),
    pgn: String(row.pgn || ''),
    finalFen: String(row.final_fen || ''),
    playedAtMs: row.played_at ? Date.parse(String(row.played_at)) : Date.now(),
  }));
}

export async function fetchAchievements(uid: string): Promise<AchievementDoc[]> {
  const sb = getSupabaseClient();
  if (!sb) return [];
  const { data } = await sb.from('achievements').select('*').eq('user_id', uid);
  if (!data) return [];
  return data.map((row) => ({
    id: String(row.id),
    uid: String(row.user_id),
    achievementKey: String(row.achievement_key),
    unlockedAtMs: row.unlocked_at ? Date.parse(String(row.unlocked_at)) : Date.now(),
  }));
}

export async function respondInvitation(
  invId: string,
  status: 'accepted' | 'declined'
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.from('game_invitations').update({ status }).eq('id', invId);
}

export async function markNotificationsRead(uid: string): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) return;
  await sb.from('notifications').update({ read: true }).eq('user_id', uid).eq('read', false);
}

export async function submitReport(
  reporterUid: string,
  targetUid: string,
  reason: string,
  details: string,
  gameId?: string
): Promise<void> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error('Supabase client unavailable.');
  const { error } = await sb.from('reports').insert({
    reporter_user_id: reporterUid,
    target_user_id: targetUid,
    game_id: gameId || null,
    reason: reason.slice(0, 120),
    details: details.slice(0, 1000),
  });
  if (error) throw new Error(error.message);
}

export async function fetchUserSocialState(uid: string): Promise<{
  requests: FriendRequestDoc[];
  outgoingRequests: FriendRequestDoc[];
  invitations: GameInvitationDoc[];
  notifications: NotificationDoc[];
}> {
  const sb = getSupabaseClient();
  if (!sb) return { requests: [], outgoingRequests: [], invitations: [], notifications: [] };

  const [reqRes, outReqRes, invRes, notifRes] = await Promise.all([
    sb
      .from('friend_requests')
      .select('*, sender:profiles!friend_requests_from_user_id_fkey(id, username, display_name, player_id)')
      .eq('to_user_id', uid)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
    sb
      .from('friend_requests')
      .select('*, recipient:profiles!friend_requests_to_user_id_fkey(id, username, display_name, player_id)')
      .eq('from_user_id', uid)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
    sb
      .from('game_invitations')
      .select('*, sender:profiles!game_invitations_from_user_id_fkey(id, username, display_name)')
      .eq('to_user_id', uid)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
    sb
      .from('notifications')
      .select('*')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const requests: FriendRequestDoc[] = (reqRes.data || []).map((r) => {
    const sender = (Array.isArray(r.sender) ? r.sender[0] : r.sender) as Record<string, unknown> | null;
    return {
      id: String(r.id),
      fromUid: String(r.from_user_id),
      fromUsername: String(sender?.username || 'Player'),
      fromDisplayName: String(sender?.display_name || 'Player'),
      fromPlayerId: String(sender?.player_id || 'RC-000000'),
      toUid: String(r.to_user_id),
      status: r.status as FriendRequestDoc['status'],
      createdAtMs: r.created_at ? Date.parse(String(r.created_at)) : Date.now(),
    };
  });

  const outgoingRequests: FriendRequestDoc[] = (outReqRes.data || []).map((r) => {
    const rec = (Array.isArray(r.recipient) ? r.recipient[0] : r.recipient) as Record<string, unknown> | null;
    return {
      id: String(r.id),
      fromUid: String(r.from_user_id),
      fromUsername: String(rec?.username || 'Player'),
      fromDisplayName: String(rec?.display_name || 'Player'),
      fromPlayerId: String(rec?.player_id || 'RC-000000'),
      toUid: String(r.to_user_id),
      status: r.status as FriendRequestDoc['status'],
      createdAtMs: r.created_at ? Date.parse(String(r.created_at)) : Date.now(),
    };
  });

  const invitations: GameInvitationDoc[] = (invRes.data || []).map((inv) => {
    const sender = (Array.isArray(inv.sender) ? inv.sender[0] : inv.sender) as Record<string, unknown> | null;
    return {
      id: String(inv.id),
      fromUid: String(inv.from_user_id),
      fromUsername: String(sender?.username || 'Player'),
      fromDisplayName: String(sender?.display_name || 'Player'),
      toUid: String(inv.to_user_id),
      roomCode: String(inv.room_code),
      roomId: inv.room_id ? String(inv.room_id) : undefined,
      mode: inv.mode as GameInvitationDoc['mode'],
      timeControlId: String(inv.time_control_id),
      timeLabel: String(inv.time_label),
      initialMs: Number(inv.initial_ms ?? 300000),
      incrementMs: Number(inv.increment_ms ?? 0),
      status: inv.status as GameInvitationDoc['status'],
      createdAtMs: inv.created_at ? Date.parse(String(inv.created_at)) : Date.now(),
    };
  });

  const notifications: NotificationDoc[] = (notifRes.data || []).map((n) => ({
    id: String(n.id),
    uid: String(n.user_id),
    type: String(n.type),
    title: String(n.title),
    body: String(n.body),
    read: Boolean(n.read),
    payload: (n.payload || {}) as Record<string, unknown>,
    createdAtMs: n.created_at ? Date.parse(String(n.created_at)) : Date.now(),
  }));

  return { requests, outgoingRequests, invitations, notifications };
}
