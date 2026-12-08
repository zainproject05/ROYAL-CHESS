import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, verifySupabaseUserFromAuthHeader } from './supabaseAdmin';
import { isServerStockfishReady } from '../serverAiPro';
import type { SystemDiagnosticsReport } from '../types/database.types';
import {
  canClaimFiftyMoveRule,
  canClaimThreefoldRepetition,
  normalizePositionKey,
  syncClocksAndCheckTimeout,
  validateAndApplyMove,
} from '../shared/chessRules';
import {
  TIME_CONTROLS,
  type ChatMessage,
  type ChessMoveRecord,
  type GameMode,
  type PieceColor,
  type PlayerSlot,
  type PrivateRoomState,
  type ServerGameState,
  type TimeCategory,
} from '../shared/chessTypes';

export interface HandlerResponse {
  status: number;
  body: Record<string, unknown>;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

const chatThrottleMap = new Map<string, number>();
const rateLimitBuckets = new Map<string, number[]>();

function checkUserRateLimit(bucket: string, uid: string, maxRequests: number, windowMs: number): boolean {
  const key = `${bucket}:${uid}`;
  const now = Date.now();
  const prev = rateLimitBuckets.get(key) || [];
  const active = prev.filter((ts) => now - ts < windowMs);
  if (active.length >= maxRequests) {
    rateLimitBuckets.set(key, active);
    return false;
  }
  active.push(now);
  if (rateLimitBuckets.size > 3000) {
    const oldest = rateLimitBuckets.keys().next().value;
    if (oldest) rateLimitBuckets.delete(oldest);
  }
  rateLimitBuckets.set(key, active);
  return true;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCryptographicRoomCode(length = 6): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return out;
}

async function isBlockedBetween(admin: SupabaseClient, uidA: string, uidB: string): Promise<boolean> {
  if (!isValidUuid(uidA) || !isValidUuid(uidB)) return false;
  const { data } = await admin
    .from('blocked_users')
    .select('blocker_id')
    .or(`and(blocker_id.eq.${uidA},blocked_id.eq.${uidB}),and(blocker_id.eq.${uidB},blocked_id.eq.${uidA})`)
    .limit(1);
  return Boolean(data && data.length > 0);
}

async function findActiveGameForUser(admin: SupabaseClient, uid: string): Promise<string | null> {
  if (!isValidUuid(uid)) return null;
  const { data } = await admin
    .from('games')
    .select('id')
    .eq('status', 'active')
    .or(`white_user_id.eq.${uid},black_user_id.eq.${uid}`)
    .limit(1)
    .maybeSingle();
  return data?.id ? String(data.id) : null;
}

function pickCategoryRating(
  ratings: Record<string, unknown> | null | undefined,
  category: TimeCategory
): number {
  if (!ratings) return 1200;
  if (category === 'bullet') return Number(ratings.bullet_rating ?? 1200);
  if (category === 'blitz') return Number(ratings.blitz_rating ?? 1200);
  if (category === 'rapid') return Number(ratings.rapid_rating ?? 1200);
  return Number(ratings.classical_rating ?? 1200);
}

async function hydrateServerGameState(
  admin: SupabaseClient,
  gameRow: Record<string, unknown>
): Promise<ServerGameState> {
  const whiteId = String(gameRow.white_user_id);
  const blackId = String(gameRow.black_user_id);

  const [{ data: profiles }, { data: moveRows }] = await Promise.all([
    admin.from('profiles').select('id, username, display_name, avatar_url').in('id', [whiteId, blackId]),
    admin.from('game_moves').select('*').eq('game_id', String(gameRow.id)).order('seq', { ascending: true }),
  ]);

  const profMap = new Map<string, Record<string, unknown>>();
  for (const p of profiles || []) profMap.set(String(p.id), p);

  const wp = profMap.get(whiteId);
  const bp = profMap.get(blackId);

  const white: PlayerSlot = {
    uid: whiteId,
    username: String(wp?.username || 'White'),
    displayName: String(wp?.display_name || 'White'),
    avatarUrl: String(wp?.avatar_url || ''),
    rating: Number(gameRow.white_rating_snapshot ?? 1200),
    connected: true,
    disconnectedAtMs: null,
  };

  const black: PlayerSlot = {
    uid: blackId,
    username: String(bp?.username || 'Black'),
    displayName: String(bp?.display_name || 'Black'),
    avatarUrl: String(bp?.avatar_url || ''),
    rating: Number(gameRow.black_rating_snapshot ?? 1200),
    connected: true,
    disconnectedAtMs: null,
  };

  const moves: ChessMoveRecord[] = (moveRows || []).map((m) => ({
    seq: Number(m.seq),
    san: String(m.san),
    from: String(m.from_sq),
    to: String(m.to_sq),
    promotion: m.promotion ? (String(m.promotion) as 'q' | 'r' | 'b' | 'n') : undefined,
    captured: m.captured ? String(m.captured) : undefined,
    fen: String(m.fen_after),
    byColor: String(m.by_color) as PieceColor,
    timestampMs: m.played_at ? Date.parse(String(m.played_at)) : Date.now(),
  }));

  const fenHistoryRaw = Array.isArray(gameRow.fen_history)
    ? (gameRow.fen_history as string[])
    : [normalizePositionKey(String(gameRow.fen))];

  return {
    id: String(gameRow.id),
    roomId: gameRow.room_id ? String(gameRow.room_id) : undefined,
    roomCode: gameRow.room_code ? String(gameRow.room_code) : undefined,
    mode: String(gameRow.mode) as GameMode,
    category: String(gameRow.category) as TimeCategory,
    timeControlId: String(gameRow.time_control_id),
    initialMs: Number(gameRow.initial_ms ?? 300000),
    incrementMs: Number(gameRow.increment_ms ?? 0),
    white,
    black,
    fen: String(gameRow.fen),
    pgn: String(gameRow.pgn || ''),
    turn: String(gameRow.turn) as PieceColor,
    status: String(gameRow.status) as ServerGameState['status'],
    moveSeq: Number(gameRow.move_seq ?? 0),
    moves,
    fenHistory: fenHistoryRaw,
    whiteRemainingMs: Number(gameRow.white_remaining_ms ?? 300000),
    blackRemainingMs: Number(gameRow.black_remaining_ms ?? 300000),
    lastMoveAtMs: gameRow.last_move_at ? Date.parse(String(gameRow.last_move_at)) : Date.now(),
    startedAtMs: gameRow.started_at ? Date.parse(String(gameRow.started_at)) : Date.now(),
    completedAtMs: gameRow.completed_at ? Date.parse(String(gameRow.completed_at)) : null,
    winner: String(gameRow.winner || 'none') as ServerGameState['winner'],
    resultReason: String(gameRow.result_reason || ''),
    drawOfferBy: gameRow.draw_offer_by ? (String(gameRow.draw_offer_by) as PieceColor) : null,
    rematchRequests: Array.isArray(gameRow.rematch_requests)
      ? (gameRow.rematch_requests as string[])
      : [],
    allowSpectators: Boolean(gameRow.allow_spectators ?? true),
    spectatorCount: 0,
    aiAssistedConsent: (gameRow.ai_assisted_consent as { white: boolean; black: boolean }) || {
      white: false,
      black: false,
    },
  };
}

async function hydrateRoomState(admin: SupabaseClient, roomId: string): Promise<PrivateRoomState | null> {
  const { data: room } = await admin.from('game_rooms').select('*').eq('id', roomId).maybeSingle();
  if (!room) return null;

  const { data: members } = await admin
    .from('room_members')
    .select('*, profiles(id, username, player_ratings(*))')
    .eq('room_id', roomId);

  const hostMember = (members || []).find((m) => m.role === 'host');
  const guestMember = (members || []).find((m) => m.role === 'guest');

  const category = (room.category || 'blitz') as TimeCategory;
  const hostProfile = (Array.isArray(hostMember?.profiles) ? hostMember?.profiles[0] : hostMember?.profiles) as Record<string, unknown> | null;
  const guestProfile = (Array.isArray(guestMember?.profiles) ? guestMember?.profiles[0] : guestMember?.profiles) as Record<string, unknown> | null;

  const hostRatings = Array.isArray(hostProfile?.player_ratings)
    ? hostProfile?.player_ratings[0]
    : hostProfile?.player_ratings;
  const guestRatings = Array.isArray(guestProfile?.player_ratings)
    ? guestProfile?.player_ratings[0]
    : guestProfile?.player_ratings;

  return {
    roomId: String(room.id),
    roomCode: String(room.room_code),
    hostUid: String(room.host_user_id),
    hostUsername: String(hostProfile?.username || 'Host'),
    hostRating: pickCategoryRating(hostRatings as Record<string, unknown> | null, category),
    guestUid: guestMember ? String(guestMember.user_id) : null,
    guestUsername: guestMember ? String(guestProfile?.username || 'Guest') : null,
    guestRating: guestMember
      ? pickCategoryRating(guestRatings as Record<string, unknown> | null, category)
      : null,
    guestReady: Boolean(guestMember?.is_ready ?? false),
    guestAiConsent: Boolean(guestMember?.ai_consent ?? false),
    hostColorPref: (room.host_color_pref || 'random') as PieceColor | 'random',
    mode: room.mode as PrivateRoomState['mode'],
    timeControlId: String(room.time_control_id),
    initialMs: Number(room.initial_ms ?? 300000),
    incrementMs: Number(room.increment_ms ?? 0),
    aiAssistedAllowed: Boolean(room.ai_assisted_allowed ?? false),
    allowSpectators: Boolean(room.allow_spectators ?? true),
    status: room.status as PrivateRoomState['status'],
    gameId: room.game_id ? String(room.game_id) : null,
    createdAtMs: room.created_at ? Date.parse(String(room.created_at)) : Date.now(),
  };
}

async function fetchGameMessages(admin: SupabaseClient, gameId: string): Promise<ChatMessage[]> {
  const { data } = await admin
    .from('game_messages')
    .select('*')
    .eq('game_id', gameId)
    .order('created_at', { ascending: true })
    .limit(100);
  return (data || []).map((m) => ({
    id: String(m.id),
    gameId: String(m.game_id),
    senderUid: String(m.sender_user_id),
    senderUsername: String(m.sender_username || 'Player'),
    text: String(m.text || ''),
    timestampMs: m.created_at ? Date.parse(String(m.created_at)) : Date.now(),
  }));
}

async function persistCompletedGame(admin: SupabaseClient, state: ServerGameState): Promise<void> {
  await admin.rpc('finalize_game_and_elo', { p_game_id: state.id });
}

export async function handleGameMove(
  authHeader: string | undefined,
  body: {
    from?: string;
    to?: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
    expectedSeq?: number;
    gameId?: string;
    idempotencyKey?: string;
  }
): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) return { status: 401, body: { error: 'Authentication required.' } };

  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Supabase backend is not configured.' } };

  const gameId = String(body.gameId || '').trim();
  if (!gameId || !body.from || !body.to) {
    return { status: 400, body: { error: 'Missing gameId, from, or to.' } };
  }
  if (!isValidUuid(gameId)) {
    return { status: 400, body: { error: 'Invalid gameId format.' } };
  }
  if (!checkUserRateLimit('move', user.id, 30, 10_000)) {
    return { status: 429, body: { error: 'Move rate limit exceeded. Slow down briefly.' } };
  }

  const rawIdemp = body.idempotencyKey
    ? String(body.idempotencyKey).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)
    : '';

  const { data: row, error } = await admin.from('games').select('*').eq('id', gameId).maybeSingle();
  if (error || !row) return { status: 404, body: { error: 'Game not found.' } };

  const state = await hydrateServerGameState(admin, row);
  const nowMs = Date.now();
  const res = validateAndApplyMove(
    state,
    user.id,
    {
      from: body.from,
      to: body.to,
      promotion: body.promotion,
      expectedSeq: body.expectedSeq,
    },
    nowMs
  );

  // If move failed due to timeout, persist timeout state atomically
  if (!res.ok && res.state.status === 'completed' && state.status === 'active') {
    const { data: timedRows } = await admin
      .from('games')
      .update({
        status: 'completed',
        winner: res.state.winner,
        result_reason: res.state.resultReason,
        white_remaining_ms: res.state.whiteRemainingMs,
        black_remaining_ms: res.state.blackRemainingMs,
        completed_at: new Date(nowMs).toISOString(),
      })
      .eq('id', gameId)
      .eq('status', 'active')
      .select('id');
    if (timedRows && timedRows.length > 0) {
      await persistCompletedGame(admin, res.state);
      return { status: 409, body: { error: res.error || 'Time expired.', game: res.state, serverNowMs: nowMs } };
    }
    const { data: latestRow } = await admin.from('games').select('*').eq('id', gameId).maybeSingle();
    const latestState = latestRow ? await hydrateServerGameState(admin, latestRow) : res.state;
    return { status: 409, body: { error: res.error || 'Time expired.', game: latestState, serverNowMs: nowMs } };
  }

  if (!res.ok || !res.move) {
    return { status: 409, body: { error: res.error || 'Illegal move.', game: res.state, serverNowMs: nowMs } };
  }

  const playedAtIso = new Date(nowMs).toISOString();
  const completedAtIso = res.state.completedAtMs ? new Date(res.state.completedAtMs).toISOString() : null;

  // Prefer single-transaction atomic RPC from 004_security_hardening.sql
  const { data: rpcRes, error: rpcErr } = await admin.rpc('apply_verified_game_move', {
    p_game_id: gameId,
    p_expected_seq: state.moveSeq,
    p_new_fen: res.state.fen,
    p_new_pgn: res.state.pgn,
    p_new_turn: res.state.turn,
    p_new_status: res.state.status,
    p_new_move_seq: res.state.moveSeq,
    p_fen_history: res.state.fenHistory,
    p_white_remaining_ms: res.state.whiteRemainingMs,
    p_black_remaining_ms: res.state.blackRemainingMs,
    p_winner: res.state.winner,
    p_result_reason: res.state.resultReason,
    p_played_at: playedAtIso,
    p_completed_at: completedAtIso,
    p_by_color: res.move.byColor,
    p_from_sq: res.move.from,
    p_to_sq: res.move.to,
    p_promotion: res.move.promotion || null,
    p_san: res.move.san,
    p_captured: res.move.captured || null,
    p_idempotency_key: rawIdemp || null,
  });

  if (!rpcErr && rpcRes) {
    const parsed = rpcRes as {
      applied?: boolean;
      duplicate?: boolean;
      game?: Record<string, unknown>;
      error?: string;
    };
    if (!parsed.applied) {
      return { status: 409, body: { error: parsed.error || 'Concurrent move conflict. Position refreshed.' } };
    }
    if (parsed.duplicate && parsed.game) {
      const hydrated = await hydrateServerGameState(admin, parsed.game);
      return { status: 200, body: { game: hydrated, move: res.move, serverNowMs: nowMs } };
    }
    return { status: 200, body: { game: res.state, move: res.move, serverNowMs: nowMs } };
  }

  // Fallback ONLY if migration 004 has not yet been executed on the remote DB
  if (rpcErr && rpcErr.code !== 'PGRST202') {
    return { status: 500, body: { error: rpcErr.message || 'Move persistence failed.' } };
  }

  const { data: updatedRows, error: updateErr } = await admin
    .from('games')
    .update({
      fen: res.state.fen,
      pgn: res.state.pgn,
      turn: res.state.turn,
      status: res.state.status,
      move_seq: res.state.moveSeq,
      fen_history: res.state.fenHistory,
      white_remaining_ms: res.state.whiteRemainingMs,
      black_remaining_ms: res.state.blackRemainingMs,
      last_move_at: playedAtIso,
      completed_at: completedAtIso,
      winner: res.state.winner,
      result_reason: res.state.resultReason,
      draw_offer_by: null,
    })
    .eq('id', gameId)
    .eq('move_seq', state.moveSeq)
    .eq('status', 'active')
    .select('*');

  if (updateErr || !updatedRows || updatedRows.length === 0) {
    return { status: 409, body: { error: 'Concurrent move conflict. Position refreshed.' } };
  }

  await admin.from('game_moves').insert({
    game_id: gameId,
    seq: res.move.seq,
    by_color: res.move.byColor,
    from_sq: res.move.from,
    to_sq: res.move.to,
    promotion: res.move.promotion || null,
    san: res.move.san,
    captured: res.move.captured || null,
    fen_after: res.move.fen,
    white_ms_after: res.state.whiteRemainingMs,
    black_ms_after: res.state.blackRemainingMs,
    played_at: playedAtIso,
  });

  if (res.state.status === 'completed') {
    await persistCompletedGame(admin, res.state);
  }

  return { status: 200, body: { game: res.state, move: res.move, serverNowMs: nowMs } };
}

export async function handleGameAction(
  authHeader: string | undefined,
  body: { action?: string; gameId?: string; accept?: boolean }
): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) return { status: 401, body: { error: 'Authentication required.' } };

  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Supabase backend is not configured.' } };

  const gameId = String(body.gameId || '').trim();
  const action = String(body.action || '').trim();
  if (!gameId || !action) return { status: 400, body: { error: 'Missing gameId or action.' } };
  if (!isValidUuid(gameId)) return { status: 400, body: { error: 'Invalid gameId format.' } };

  const { data: row } = await admin.from('games').select('*').eq('id', gameId).maybeSingle();
  if (!row) return { status: 404, body: { error: 'Game not found.' } };

  const isWhite = row.white_user_id === user.id;
  const isBlack = row.black_user_id === user.id;
  if (!isWhite && !isBlack && !(action === 'sync' && row.allow_spectators)) {
    return { status: 403, body: { error: 'Not authorized for this match.' } };
  }

  let state = await hydrateServerGameState(admin, row);
  const nowMs = Date.now();

  // Always check authoritative timeout on sync/action
  if (state.status === 'active') {
    const timed = syncClocksAndCheckTimeout(state, nowMs);
    if (timed.status === 'completed') {
      const { data: timedRows } = await admin
        .from('games')
        .update({
          status: 'completed',
          winner: timed.winner,
          result_reason: timed.resultReason,
          white_remaining_ms: timed.whiteRemainingMs,
          black_remaining_ms: timed.blackRemainingMs,
          completed_at: new Date(nowMs).toISOString(),
        })
        .eq('id', gameId)
        .eq('status', 'active')
        .select('id');
      if (timedRows && timedRows.length > 0) {
        await persistCompletedGame(admin, timed);
        state = timed;
      } else {
        const { data: freshRow } = await admin.from('games').select('*').eq('id', gameId).maybeSingle();
        state = freshRow ? await hydrateServerGameState(admin, freshRow) : timed;
      }
    }
  }

  if (action === 'sync') {
    const messages = await fetchGameMessages(admin, gameId);
    return { status: 200, body: { game: state, messages, serverNowMs: nowMs } };
  }

  if (!isWhite && !isBlack) {
    return { status: 403, body: { error: 'Spectators cannot mutate match state.' } };
  }

  const myColor: PieceColor = isWhite ? 'w' : 'b';

  if (action === 'resign') {
    if (state.status !== 'active') return { status: 409, body: { error: 'Match already completed.' } };
    const winner = myColor === 'w' ? 'b' : 'w';
    const { data: updatedRows } = await admin
      .from('games')
      .update({
        status: 'completed',
        winner,
        result_reason: 'resignation',
        completed_at: new Date(nowMs).toISOString(),
      })
      .eq('id', gameId)
      .eq('status', 'active')
      .select('id');
    if (!updatedRows || updatedRows.length === 0) {
      return { status: 409, body: { error: 'Match already completed.' } };
    }
    state = { ...state, status: 'completed', winner, resultReason: 'resignation', completedAtMs: nowMs };
    await persistCompletedGame(admin, state);
    return { status: 200, body: { game: state, serverNowMs: nowMs } };
  }

  if (action === 'offer_draw') {
    if (state.status !== 'active') return { status: 409, body: { error: 'Match already completed.' } };
    const { data: updatedRows } = await admin
      .from('games')
      .update({ draw_offer_by: myColor })
      .eq('id', gameId)
      .eq('status', 'active')
      .select('id');
    if (!updatedRows || updatedRows.length === 0) {
      return { status: 409, body: { error: 'Match already completed.' } };
    }
    state = { ...state, drawOfferBy: myColor };
    return { status: 200, body: { game: state, serverNowMs: nowMs } };
  }

  if (action === 'respond_draw') {
    if (state.status !== 'active' || !state.drawOfferBy || state.drawOfferBy === myColor) {
      return { status: 409, body: { error: 'No valid pending draw offer to answer.' } };
    }
    const oppColor: PieceColor = myColor === 'w' ? 'b' : 'w';
    if (body.accept) {
      const { data: updatedRows } = await admin
        .from('games')
        .update({
          status: 'completed',
          winner: 'draw',
          result_reason: 'agreement',
          draw_offer_by: null,
          completed_at: new Date(nowMs).toISOString(),
        })
        .eq('id', gameId)
        .eq('status', 'active')
        .eq('draw_offer_by', oppColor)
        .select('id');
      if (!updatedRows || updatedRows.length === 0) {
        return { status: 409, body: { error: 'Draw offer was already resolved or match completed.' } };
      }
      state = {
        ...state,
        status: 'completed',
        winner: 'draw',
        resultReason: 'agreement',
        drawOfferBy: null,
        completedAtMs: nowMs,
      };
      await persistCompletedGame(admin, state);
    } else {
      await admin
        .from('games')
        .update({ draw_offer_by: null })
        .eq('id', gameId)
        .eq('status', 'active');
      state = { ...state, drawOfferBy: null };
    }
    return { status: 200, body: { game: state, serverNowMs: nowMs } };
  }

  if (action === 'claim_draw') {
    if (state.status !== 'active') return { status: 409, body: { error: 'Match already completed.' } };
    const repOk = canClaimThreefoldRepetition(state);
    const fiftyOk = canClaimFiftyMoveRule(state);
    if (!repOk && !fiftyOk) {
      return { status: 400, body: { error: 'Threefold repetition or 50-move rule not yet satisfied.' } };
    }
    const reason = repOk ? 'threefold_repetition' : 'fifty_move_rule';
    const { data: updatedRows } = await admin
      .from('games')
      .update({
        status: 'completed',
        winner: 'draw',
        result_reason: reason,
        completed_at: new Date(nowMs).toISOString(),
      })
      .eq('id', gameId)
      .eq('status', 'active')
      .select('id');
    if (!updatedRows || updatedRows.length === 0) {
      return { status: 409, body: { error: 'Match already completed.' } };
    }
    state = { ...state, status: 'completed', winner: 'draw', resultReason: reason, completedAtMs: nowMs };
    await persistCompletedGame(admin, state);
    return { status: 200, body: { game: state, serverNowMs: nowMs } };
  }

  if (action === 'rematch') {
    if (state.status !== 'completed') {
      return { status: 400, body: { error: 'Rematch is only available after match completion.' } };
    }

    // Prevent duplicate rematch creation if an active match between the same pair already exists
    const [whiteBusyId, blackBusyId] = await Promise.all([
      findActiveGameForUser(admin, state.white.uid),
      findActiveGameForUser(admin, state.black.uid),
    ]);
    if (whiteBusyId && whiteBusyId === blackBusyId) {
      const { data: existingRematchRow } = await admin
        .from('games')
        .select('*')
        .eq('id', whiteBusyId)
        .maybeSingle();
      if (existingRematchRow) {
        const rematchGame = await hydrateServerGameState(admin, existingRematchRow);
        return { status: 200, body: { game: state, rematchGame, serverNowMs: nowMs } };
      }
    }
    if (whiteBusyId || blackBusyId) {
      return {
        status: 409,
        body: { error: 'One player is already seated in another active online match.' },
      };
    }

    const reqs = new Set(state.rematchRequests);
    reqs.add(user.id);
    const nextList = Array.from(reqs);

    await admin.from('games').update({ rematch_requests: nextList }).eq('id', gameId);
    state = { ...state, rematchRequests: nextList };

    if (reqs.has(state.white.uid) && reqs.has(state.black.uid)) {
      const { data: newRow, error: rematchErr } = await admin
        .from('games')
        .insert({
          mode: state.mode,
          category: state.category,
          time_control_id: state.timeControlId,
          initial_ms: state.initialMs,
          increment_ms: state.incrementMs,
          white_user_id: state.black.uid,
          black_user_id: state.white.uid,
          white_rating_snapshot: state.black.rating,
          black_rating_snapshot: state.white.rating,
          white_remaining_ms: state.initialMs,
          black_remaining_ms: state.initialMs,
          allow_spectators: state.allowSpectators,
          ai_assisted_consent: state.aiAssistedConsent || { white: false, black: false },
        })
        .select('*')
        .single();
      if (rematchErr || !newRow) {
        return { status: 500, body: { error: rematchErr?.message || 'Could not launch rematch game.' } };
      }
      const rematchGame = await hydrateServerGameState(admin, newRow);
      return { status: 200, body: { game: state, rematchGame, serverNowMs: nowMs } };
    }

    return { status: 200, body: { game: state, serverNowMs: nowMs } };
  }

  return { status: 400, body: { error: 'Unsupported action.' } };
}

export async function handleRecoverActiveMatch(
  authHeader: string | undefined
): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) return { status: 401, body: { error: 'Authentication required.' } };
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 200, body: { game: null, messages: [], serverNowMs: Date.now() } };

  const { data: row } = await admin
    .from('games')
    .select('*')
    .eq('status', 'active')
    .or(`white_user_id.eq.${user.id},black_user_id.eq.${user.id}`)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!row) return { status: 200, body: { game: null, messages: [], serverNowMs: Date.now() } };
  const synced = await handleGameAction(authHeader, { action: 'sync', gameId: String(row.id) });
  return synced;
}

export async function handleTimeoutSweep(): Promise<HandlerResponse> {
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 200, body: { swept: 0 } };

  const { data: activeRows } = await admin
    .from('games')
    .select(
      'id, mode, category, time_control_id, initial_ms, increment_ms, white_user_id, black_user_id, fen, turn, status, move_seq, white_remaining_ms, black_remaining_ms, last_move_at, started_at'
    )
    .eq('status', 'active')
    .gt('initial_ms', 0)
    .gt('move_seq', 0)
    .limit(100);

  let swept = 0;
  const nowMs = Date.now();
  for (const row of activeRows || []) {
    const emptySlot = (uid: string): PlayerSlot => ({
      uid,
      username: '',
      displayName: '',
      avatarUrl: '',
      rating: 1200,
      connected: true,
      disconnectedAtMs: null,
    });

    const lightState: ServerGameState = {
      id: String(row.id),
      mode: String(row.mode) as GameMode,
      category: String(row.category) as TimeCategory,
      timeControlId: String(row.time_control_id),
      initialMs: Number(row.initial_ms ?? 300000),
      incrementMs: Number(row.increment_ms ?? 0),
      white: emptySlot(String(row.white_user_id)),
      black: emptySlot(String(row.black_user_id)),
      fen: String(row.fen),
      pgn: '',
      turn: String(row.turn) as PieceColor,
      status: String(row.status) as ServerGameState['status'],
      moveSeq: Number(row.move_seq ?? 0),
      moves: [],
      fenHistory: [],
      whiteRemainingMs: Number(row.white_remaining_ms ?? 300000),
      blackRemainingMs: Number(row.black_remaining_ms ?? 300000),
      lastMoveAtMs: row.last_move_at ? Date.parse(String(row.last_move_at)) : nowMs,
      startedAtMs: row.started_at ? Date.parse(String(row.started_at)) : nowMs,
      completedAtMs: null,
      winner: 'none',
      resultReason: '',
      drawOfferBy: null,
      rematchRequests: [],
      allowSpectators: true,
      spectatorCount: 0,
      aiAssistedConsent: { white: false, black: false },
    };

    const synced = syncClocksAndCheckTimeout(lightState, nowMs);
    if (synced.status === 'completed') {
      const { data: updatedRows } = await admin
        .from('games')
        .update({
          status: 'completed',
          winner: synced.winner,
          result_reason: synced.resultReason,
          white_remaining_ms: synced.whiteRemainingMs,
          black_remaining_ms: synced.blackRemainingMs,
          completed_at: new Date(nowMs).toISOString(),
        })
        .eq('id', lightState.id)
        .eq('status', 'active')
        .select('id');
      if (updatedRows && updatedRows.length > 0) {
        await persistCompletedGame(admin, synced);
        swept++;
      }
    }
  }
  return { status: 200, body: { swept } };
}

export async function handleAuthorizedTimeoutSweep(
  authHeader: string | undefined,
  cronSecretHeader: string | undefined
): Promise<HandlerResponse> {
  const configuredCronSecret = process.env.CRON_SECRET?.trim();
  const matchesCronSecret =
    Boolean(configuredCronSecret) &&
    Boolean(cronSecretHeader) &&
    cronSecretHeader!.length === configuredCronSecret!.length &&
    crypto.timingSafeEqual(Buffer.from(cronSecretHeader!), Buffer.from(configuredCronSecret!));

  if (!matchesCronSecret) {
    const user = await verifySupabaseUserFromAuthHeader(authHeader);
    if (!user) {
      return { status: 401, body: { error: 'Authentication or valid cron token required.' } };
    }
    if (!checkUserRateLimit('timeout_sweep', user.id, 6, 60_000)) {
      return { status: 429, body: { error: 'Timeout sweep rate limit reached.' } };
    }
  }

  return handleTimeoutSweep();
}

export async function handleMatchmakingJoin(
  authHeader: string | undefined,
  body: { mode?: string; timeControlId?: string; initialMs?: number; incrementMs?: number }
): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) return { status: 401, body: { error: 'Authentication required.' } };
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Supabase backend is not configured.' } };

  if (!checkUserRateLimit('matchmaking', user.id, 20, 60_000)) {
    return { status: 429, body: { error: 'Matchmaking rate limit reached. Wait a moment.' } };
  }

  const activeGameId = await findActiveGameForUser(admin, user.id);
  if (activeGameId) {
    return {
      status: 409,
      body: {
        error: 'You already have an active online match in progress. Resuming active match.',
        activeGameId,
      },
    };
  }

  const mode = (body.mode === 'ranked' || body.mode === 'casual' ? body.mode : 'quick') as
    | 'quick'
    | 'ranked'
    | 'casual';
  const tc = TIME_CONTROLS.find((t) => t.id === body.timeControlId) || TIME_CONTROLS[4];
  const initialMs =
    typeof body.initialMs === 'number' && tc.category === 'custom' ? Math.max(0, body.initialMs) : tc.initialMs;
  const incrementMs =
    typeof body.incrementMs === 'number' && tc.category === 'custom' ? Math.max(0, body.incrementMs) : tc.incrementMs;

  let { data: rpcRes, error } = await admin.rpc('claim_matchmaking_pair', {
    p_user_id: user.id,
    p_mode: mode,
    p_category: tc.category,
    p_time_control_id: tc.id,
    p_initial_ms: initialMs,
    p_increment_ms: incrementMs,
  });

  // Backwards-compatible retry ONLY if migration 004 has not yet replaced the 003 7-arg signature
  if (error?.code === 'PGRST202') {
    const { data: ratings } = await admin
      .from('player_ratings')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();
    const rating = pickCategoryRating(ratings, tc.category);
    const retry = await admin.rpc('claim_matchmaking_pair', {
      p_user_id: user.id,
      p_mode: mode,
      p_category: tc.category,
      p_time_control_id: tc.id,
      p_initial_ms: initialMs,
      p_increment_ms: incrementMs,
      p_rating: rating,
    });
    rpcRes = retry.data;
    error = retry.error;
  }

  if (error) {
    const status = error.message?.toLowerCase().includes('active match') ? 409 : 500;
    return { status, body: { error: error.message } };
  }

  const parsed = rpcRes as { matched: boolean; game?: Record<string, unknown> };
  if (parsed.matched && parsed.game) {
    const game = await hydrateServerGameState(admin, parsed.game);
    return { status: 200, body: { matched: true, game, serverNowMs: Date.now() } };
  }

  return { status: 200, body: { matched: false, serverNowMs: Date.now() } };
}

export async function handleMatchmakingLeave(authHeader: string | undefined): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) return { status: 401, body: { error: 'Authentication required.' } };
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 200, body: { ok: true } };
  await admin.from('matchmaking_queue').delete().eq('user_id', user.id);
  return { status: 200, body: { ok: true } };
}

export async function handleRoomEndpoint(
  action: 'create' | 'join' | 'get' | 'ready' | 'start' | 'leave' | 'challenge',
  authHeader: string | undefined,
  body: Record<string, unknown>
): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) return { status: 401, body: { error: 'Authentication required.' } };
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Supabase backend is not configured.' } };

  if (action === 'create' || action === 'challenge') {
    if (!checkUserRateLimit('room_create', user.id, 15, 60_000)) {
      return { status: 429, body: { error: 'Room creation rate limit reached. Wait a moment.' } };
    }
    const targetUid = body.toUid ? String(body.toUid).trim() : '';
    if (action === 'challenge') {
      if (!isValidUuid(targetUid) || targetUid === user.id) {
        return { status: 400, body: { error: 'Valid opponent ID is required to send a challenge.' } };
      }
      if (await isBlockedBetween(admin, user.id, targetUid)) {
        return { status: 403, body: { error: 'Cannot challenge a blocked player.' } };
      }
      const { data: targetProfile } = await admin
        .from('profiles')
        .select('privacy_allow_challenges')
        .eq('id', targetUid)
        .maybeSingle();
      if (!targetProfile) {
        return { status: 404, body: { error: 'Target player was not found.' } };
      }
      if (targetProfile.privacy_allow_challenges === false) {
        return { status: 403, body: { error: 'This player is not accepting direct match challenges.' } };
      }
    }

    const modeRaw = String(body.mode || 'private');
    const mode: PrivateRoomState['mode'] =
      modeRaw === 'ai_assisted' || modeRaw === 'casual' || modeRaw === 'ranked'
        ? modeRaw
        : 'private';
    const tc = TIME_CONTROLS.find((t) => t.id === body.timeControlId) || TIME_CONTROLS[4];
    const initialMs =
      typeof body.initialMs === 'number' && tc.category === 'custom'
        ? Math.max(0, body.initialMs)
        : tc.initialMs;
    const incrementMs =
      typeof body.incrementMs === 'number' && tc.category === 'custom'
        ? Math.max(0, body.incrementMs)
        : tc.incrementMs;
    const aiAssistedAllowed = mode === 'ai_assisted' || Boolean(body.aiAssistedAllowed);

    let roomRow: Record<string, unknown> | null = null;
    let createErr: { message?: string } | null = null;
    let roomCode = generateCryptographicRoomCode(6);

    for (let attempt = 0; attempt < 4; attempt++) {
      roomCode = generateCryptographicRoomCode(6);
      const { data, error } = await admin
        .from('game_rooms')
        .insert({
          room_code: roomCode,
          host_user_id: user.id,
          mode,
          category: tc.category,
          time_control_id: tc.id,
          initial_ms: initialMs,
          increment_ms: incrementMs,
          host_color_pref:
            body.colorPref === 'w' || body.colorPref === 'b' ? body.colorPref : 'random',
          ai_assisted_allowed: aiAssistedAllowed,
          allow_spectators: body.allowSpectators !== false,
        })
        .select('*')
        .single();
      if (!error && data) {
        roomRow = data;
        createErr = null;
        break;
      }
      createErr = error;
      if (error?.code !== '23505') break;
    }

    if (createErr || !roomRow) {
      return { status: 500, body: { error: createErr?.message || 'Could not create room.' } };
    }

    await admin.from('room_members').insert({
      room_id: roomRow.id,
      user_id: user.id,
      role: 'host',
      is_ready: true,
      ai_consent: aiAssistedAllowed,
    });

    if (action === 'challenge' && targetUid) {
      const { data: senderProfile } = await admin
        .from('profiles')
        .select('username')
        .eq('id', user.id)
        .maybeSingle();
      const senderName = String(senderProfile?.username || 'A Grandmaster');

      await admin.from('game_invitations').insert({
        from_user_id: user.id,
        to_user_id: targetUid,
        room_id: roomRow.id,
        room_code: roomCode,
        mode,
        time_control_id: tc.id,
        time_label: tc.label,
        initial_ms: initialMs,
        increment_ms: incrementMs,
      });

      await admin.from('notifications').insert({
        user_id: targetUid,
        type: 'game_invitation',
        title: `Match Challenge from ${senderName}`,
        body: `${tc.label} · ${mode.toUpperCase()} · Room ${roomCode}`,
        payload: { roomCode, roomId: roomRow.id, fromUid: user.id },
      });
    }

    const room = await hydrateRoomState(admin, String(roomRow.id));
    return { status: 200, body: { room } };
  }

  if (action === 'join') {
    if (!checkUserRateLimit('room_join', user.id, 20, 60_000)) {
      return { status: 429, body: { error: 'Room join rate limit reached. Wait a moment.' } };
    }
    const code = String(body.roomCode || '').trim().toUpperCase();
    if (!code) return { status: 400, body: { error: 'Room code required.' } };
    const { data: roomRow } = await admin
      .from('game_rooms')
      .select('*')
      .eq('room_code', code)
      .maybeSingle();
    if (!roomRow) return { status: 404, body: { error: `Private room "${code}" was not found.` } };
    if (roomRow.status !== 'waiting') {
      return { status: 409, body: { error: 'This private room match has already started or closed.' } };
    }

    if (
      roomRow.host_user_id !== user.id &&
      (await isBlockedBetween(admin, user.id, String(roomRow.host_user_id)))
    ) {
      return { status: 403, body: { error: 'Unable to join this room due to player block preferences.' } };
    }

    const { data: existing } = await admin
      .from('room_members')
      .select('*')
      .eq('room_id', roomRow.id);

    const alreadyIn = (existing || []).find((m) => m.user_id === user.id);
    if (!alreadyIn) {
      const hasGuest = (existing || []).some((m) => m.role === 'guest');
      if (hasGuest) return { status: 409, body: { error: 'Private room already has two seated players.' } };
      const { error: joinErr } = await admin.from('room_members').insert({
        room_id: roomRow.id,
        user_id: user.id,
        role: 'guest',
        is_ready: false,
        ai_consent: false,
      });
      if (joinErr) {
        if (joinErr.code === '23505') {
          return { status: 409, body: { error: 'Private room seat was just claimed.' } };
        }
        return { status: 500, body: { error: joinErr.message || 'Unable to join private room.' } };
      }
    }
    const room = await hydrateRoomState(admin, String(roomRow.id));
    return { status: 200, body: { room } };
  }

  const roomId = String(body.roomId || '').trim();
  if (!roomId) return { status: 400, body: { error: 'roomId required.' } };
  if (!isValidUuid(roomId)) return { status: 400, body: { error: 'Invalid roomId format.' } };

  if (action === 'get') {
    const room = await hydrateRoomState(admin, roomId);
    if (!room) return { status: 404, body: { error: 'Room not found.' } };
    return { status: 200, body: { room } };
  }

  if (action === 'ready') {
    const patch: Record<string, unknown> = { is_ready: Boolean(body.ready) };
    if (body.aiConsent !== undefined) patch.ai_consent = Boolean(body.aiConsent);
    await admin
      .from('room_members')
      .update(patch)
      .eq('room_id', roomId)
      .eq('user_id', user.id);
    const room = await hydrateRoomState(admin, roomId);
    return { status: 200, body: { room } };
  }

  if (action === 'leave') {
    const { data: roomRow } = await admin.from('game_rooms').select('*').eq('id', roomId).maybeSingle();
    if (roomRow?.host_user_id === user.id && roomRow.status === 'waiting') {
      await admin.from('game_rooms').update({ status: 'closed' }).eq('id', roomId);
    } else {
      await admin.from('room_members').delete().eq('room_id', roomId).eq('user_id', user.id);
    }
    return { status: 200, body: { ok: true } };
  }

  if (action === 'start') {
    const room = await hydrateRoomState(admin, roomId);
    if (!room) return { status: 404, body: { error: 'Room not found.' } };
    if (room.hostUid !== user.id) return { status: 403, body: { error: 'Only host can start the match.' } };
    if (room.status !== 'waiting') {
      return { status: 409, body: { error: 'This private room has already started or closed.' } };
    }
    if (!room.guestUid) return { status: 400, body: { error: 'Waiting for opponent to join.' } };
    if (!room.guestReady) return { status: 400, body: { error: 'Guest must click Ready before starting.' } };
    if (room.aiAssistedAllowed && !room.guestAiConsent) {
      return {
        status: 400,
        body: { error: 'Both players must consent to AI-Assisted Private Match rules before starting.' },
      };
    }

    const [hostBusy, guestBusy] = await Promise.all([
      findActiveGameForUser(admin, room.hostUid),
      findActiveGameForUser(admin, room.guestUid),
    ]);
    if (hostBusy || guestBusy) {
      return {
        status: 409,
        body: { error: 'One of the seated players already has an active online match in progress.' },
      };
    }

    const hostIsWhite =
      room.hostColorPref === 'w' ? true : room.hostColorPref === 'b' ? false : Math.random() < 0.5;
    const whiteUid = hostIsWhite ? room.hostUid : room.guestUid;
    const blackUid = hostIsWhite ? room.guestUid : room.hostUid;
    const whiteRating = hostIsWhite ? room.hostRating : room.guestRating || 1200;
    const blackRating = hostIsWhite ? room.guestRating || 1200 : room.hostRating;
    const tc = TIME_CONTROLS.find((t) => t.id === room.timeControlId) || TIME_CONTROLS[4];

    const { data: newRow, error } = await admin
      .from('games')
      .insert({
        room_id: room.roomId,
        room_code: room.roomCode,
        mode: room.aiAssistedAllowed ? 'ai_assisted' : room.mode,
        category: tc.category,
        time_control_id: room.timeControlId,
        initial_ms: room.initialMs,
        increment_ms: room.incrementMs,
        white_user_id: whiteUid,
        black_user_id: blackUid,
        white_rating_snapshot: whiteRating,
        black_rating_snapshot: blackRating,
        white_remaining_ms: room.initialMs,
        black_remaining_ms: room.initialMs,
        allow_spectators: room.allowSpectators,
        ai_assisted_consent: {
          white: room.aiAssistedAllowed,
          black: room.aiAssistedAllowed,
        },
      })
      .select('*')
      .single();

    if (error || !newRow) return { status: 500, body: { error: error?.message || 'Failed to launch game.' } };
    await admin
      .from('game_rooms')
      .update({ status: 'active', game_id: newRow.id })
      .eq('id', room.roomId)
      .eq('status', 'waiting');

    const game = await hydrateServerGameState(admin, newRow);
    return { status: 200, body: { game, serverNowMs: Date.now() } };
  }

  return { status: 400, body: { error: 'Unsupported room action.' } };
}

export async function handleChatSend(
  authHeader: string | undefined,
  body: { gameId?: string; text?: string }
): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) return { status: 401, body: { error: 'Authentication required.' } };
  const admin = getSupabaseAdmin();
  if (!admin) return { status: 503, body: { error: 'Supabase backend unavailable.' } };

  const gameId = String(body.gameId || '').trim();
  const cleanText = String(body.text || '').trim().slice(0, 300);
  if (!gameId || !cleanText) return { status: 400, body: { error: 'Empty message.' } };
  if (!isValidUuid(gameId)) return { status: 400, body: { error: 'Invalid gameId format.' } };

  const last = chatThrottleMap.get(user.id) || 0;
  if (Date.now() - last < 900) {
    return { status: 429, body: { error: 'Chat rate limit reached. Wait a moment.' } };
  }
  chatThrottleMap.set(user.id, Date.now());

  const { data: gameRow } = await admin.from('games').select('white_user_id, black_user_id').eq('id', gameId).maybeSingle();
  if (!gameRow || (gameRow.white_user_id !== user.id && gameRow.black_user_id !== user.id)) {
    return { status: 403, body: { error: 'Only match participants can post in match chat.' } };
  }

  const { data: profile } = await admin.from('profiles').select('username').eq('id', user.id).maybeSingle();
  const username = String(profile?.username || 'Player');

  const { data: inserted, error } = await admin
    .from('game_messages')
    .insert({
      game_id: gameId,
      sender_user_id: user.id,
      sender_username: username,
      text: cleanText,
    })
    .select('*')
    .single();

  if (error || !inserted) return { status: 500, body: { error: error?.message || 'Chat failed.' } };

  const message: ChatMessage = {
    id: String(inserted.id),
    gameId,
    senderUid: user.id,
    senderUsername: username,
    text: cleanText,
    timestampMs: inserted.created_at ? Date.parse(String(inserted.created_at)) : Date.now(),
  };
  return { status: 200, body: { message } };
}

export async function handleDiagnostics(authHeader: string | undefined): Promise<HandlerResponse> {
  const user = await verifySupabaseUserFromAuthHeader(authHeader);
  if (!user) {
    return { status: 401, body: { error: 'Authentication required to view backend diagnostics.' } };
  }

  const expectedRef = 'sawghziqrnrzeaylpykg';
  const rawUrl = process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim() || '';
  let configuredRef: string | null = null;
  try {
    if (rawUrl) {
      const host = new URL(rawUrl).hostname;
      configuredRef = host.split('.')[0] || null;
    }
  } catch {
    configuredRef = null;
  }

  const supabaseSecretKeySet = Boolean(
    (process.env.SUPABASE_SECRET_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) &&
      !(process.env.SUPABASE_SECRET_KEY || '').includes('YOUR_SECRET_KEY')
  );

  const envFlags = {
    supabaseUrlSet: Boolean(rawUrl && !rawUrl.includes('YOUR_PROJECT_REF')),
    supabaseSecretKeySet,
    aiProPasscodeConfigured: Boolean(process.env.AI_PRO_ACCESS_PASSCODE?.trim()),
    aiProSessionSecretConfigured: Boolean(process.env.AI_PRO_SESSION_SECRET?.trim()),
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };

  let databaseReachable = false;
  let hardening004Applied = false;
  let storageBucketReady = false;

  const admin = getSupabaseAdmin();
  if (admin) {
    try {
      const { error: dbErr } = await admin.from('profiles').select('id').limit(1);
      databaseReachable = !dbErr;
    } catch {
      databaseReachable = false;
    }

    try {
      const { error: rpcErr } = await admin.rpc('is_room_member', {
        p_room_id: '00000000-0000-0000-0000-000000000000',
        p_user_id: user.id,
      });
      hardening004Applied = !rpcErr || rpcErr.code !== 'PGRST202';
    } catch {
      hardening004Applied = false;
    }

    try {
      const { data: bucket } = await admin.storage.getBucket('royal-chess-media');
      storageBucketReady = Boolean(bucket);
    } catch {
      storageBucketReady = false;
    }
  }

  const stockfishServerReady = isServerStockfishReady();

  const report: SystemDiagnosticsReport = {
    ok:
      envFlags.supabaseUrlSet &&
      envFlags.supabaseSecretKeySet &&
      databaseReachable &&
      hardening004Applied &&
      storageBucketReady &&
      stockfishServerReady,
    edition: 'ROYAL CHESS — Grandmaster Luxury Edition V8.1',
    expectedProjectRef: expectedRef,
    configuredProjectRef: configuredRef,
    projectRefMatches: configuredRef === expectedRef,
    env: envFlags,
    checks: {
      databaseReachable,
      hardening004Applied,
      storageBucketReady,
      stockfishServerReady,
    },
    serverNowMs: Date.now(),
  };

  return { status: 200, body: report as unknown as Record<string, unknown> };
}
