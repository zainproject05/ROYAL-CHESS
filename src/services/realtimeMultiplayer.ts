import type { RealtimeChannel } from '@supabase/supabase-js';
import { getAccessToken, getSupabaseClient } from '../lib/supabase';
import type { SystemDiagnosticsReport } from '../types/database.types';
import type {
  ChatMessage,
  ChessMoveRecord,
  PieceColor,
  PrivateRoomState,
  PublicProfile,
  ServerGameState,
} from '../shared/chessTypes';

export interface ActiveMatchRecoveryResult {
  game: ServerGameState | null;
  messages: ChatMessage[];
  serverNowMs: number;
}

export type PresenceUsersMap = Record<string, { status: 'online' | 'ingame'; connections: number }>;

async function apiGet<T>(path: string): Promise<T> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Sign in with Google to access authenticated endpoints.');
  }
  const res = await fetch(path, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function apiPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Sign in with Google to perform online multiplayer actions.');
  }
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function generateMoveIdempotencyKey(gameId: string, expectedSeq: number): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `mv_${expectedSeq}_${crypto.randomUUID()}`;
    }
  } catch {
    // Fallback
  }
  return `mv_${gameId.slice(0, 8)}_${expectedSeq}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

class RealtimeMultiplayerService {
  private userChannel: RealtimeChannel | null = null;
  private gameChannel: RealtimeChannel | null = null;
  private roomChannel: RealtimeChannel | null = null;
  private presenceChannel: RealtimeChannel | null = null;
  private currentUid: string | null = null;
  private currentUsername = 'Player';
  private currentPresenceStatus: 'online' | 'ingame' = 'online';
  private syncInFlight = new Map<
    string,
    Promise<{ game: ServerGameState; messages: ChatMessage[]; serverNowMs: number }>
  >();

  disconnectAll() {
    const sb = getSupabaseClient();
    if (sb) {
      if (this.userChannel) void sb.removeChannel(this.userChannel);
      if (this.gameChannel) void sb.removeChannel(this.gameChannel);
      if (this.roomChannel) void sb.removeChannel(this.roomChannel);
      if (this.presenceChannel) void sb.removeChannel(this.presenceChannel);
    }
    this.userChannel = null;
    this.gameChannel = null;
    this.roomChannel = null;
    this.presenceChannel = null;
    this.currentUid = null;
    this.syncInFlight.clear();
  }

  async updatePresenceStatus(status: 'online' | 'ingame') {
    this.currentPresenceStatus = status;
    if (this.presenceChannel && this.currentUid) {
      await this.presenceChannel
        .track({
          uid: this.currentUid,
          username: this.currentUsername,
          status,
          onlineAt: new Date().toISOString(),
        })
        .catch(() => {});
    }
  }

  subscribeUserStreams(
    profile: PublicProfile,
    callbacks: {
      onGameCreatedOrUpdated: (game: ServerGameState, serverNowMs: number) => void;
      onSocialChange: () => void;
      onPresenceMap: (onlineCount: number, usersMap: PresenceUsersMap) => void;
    }
  ) {
    const sb = getSupabaseClient();
    if (!sb) return;
    if (this.currentUid === profile.uid && this.userChannel) return;

    this.disconnectAll();
    this.currentUid = profile.uid;
    this.currentUsername = profile.username;
    this.currentPresenceStatus = 'online';

    this.userChannel = sb
      .channel(`user_streams:${profile.uid}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'games', filter: `white_user_id=eq.${profile.uid}` },
        async (payload) => {
          const id = String((payload.new as { id?: string })?.id || '');
          if (id) {
            const synced = await this.syncGame(id).catch(() => null);
            if (synced?.game) callbacks.onGameCreatedOrUpdated(synced.game, synced.serverNowMs);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'games', filter: `black_user_id=eq.${profile.uid}` },
        async (payload) => {
          const id = String((payload.new as { id?: string })?.id || '');
          if (id) {
            const synced = await this.syncGame(id).catch(() => null);
            if (synced?.game) callbacks.onGameCreatedOrUpdated(synced.game, synced.serverNowMs);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests', filter: `to_user_id=eq.${profile.uid}` },
        () => callbacks.onSocialChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friend_requests', filter: `from_user_id=eq.${profile.uid}` },
        () => callbacks.onSocialChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friendships', filter: `user_a=eq.${profile.uid}` },
        () => callbacks.onSocialChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'friendships', filter: `user_b=eq.${profile.uid}` },
        () => callbacks.onSocialChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_invitations', filter: `to_user_id=eq.${profile.uid}` },
        () => callbacks.onSocialChange()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${profile.uid}` },
        () => callbacks.onSocialChange()
      )
      .subscribe();

    this.presenceChannel = sb.channel('royal_chess_presence', {
      config: { presence: { key: profile.uid } },
    });

    this.presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = this.presenceChannel?.presenceState() || {};
        const usersMap: PresenceUsersMap = {};
        for (const [key, entries] of Object.entries(state)) {
          const list = Array.isArray(entries) ? entries : [];
          if (list.length === 0) continue;
          const anyInGame = list.some(
            (item) => (item as { status?: string })?.status === 'ingame'
          );
          usersMap[key] = {
            status: anyInGame ? 'ingame' : 'online',
            connections: list.length,
          };
        }
        callbacks.onPresenceMap(Object.keys(usersMap).length, usersMap);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await this.presenceChannel?.track({
            uid: profile.uid,
            username: profile.username,
            status: this.currentPresenceStatus,
            onlineAt: new Date().toISOString(),
          });
        }
      });
  }

  subscribeActiveGame(
    gameId: string,
    callbacks: {
      onGameUpdate: (game: ServerGameState, serverNowMs: number) => void;
      onChatMessage: (msg: ChatMessage) => void;
      onConnectionState: (state: 'connected' | 'reconnecting' | 'disconnected') => void;
    }
  ) {
    const sb = getSupabaseClient();
    if (!sb) return;
    if (this.gameChannel) {
      void sb.removeChannel(this.gameChannel);
      this.gameChannel = null;
    }

    this.gameChannel = sb
      .channel(`game:${gameId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'games', filter: `id=eq.${gameId}` },
        async () => {
          const synced = await this.syncGame(gameId).catch(() => null);
          if (synced?.game) callbacks.onGameUpdate(synced.game, synced.serverNowMs);
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'game_moves', filter: `game_id=eq.${gameId}` },
        async () => {
          const synced = await this.syncGame(gameId).catch(() => null);
          if (synced?.game) callbacks.onGameUpdate(synced.game, synced.serverNowMs);
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'game_messages', filter: `game_id=eq.${gameId}` },
        (payload) => {
          const row = payload.new as Record<string, unknown>;
          callbacks.onChatMessage({
            id: String(row.id),
            gameId: String(row.game_id),
            senderUid: String(row.sender_user_id),
            senderUsername: String(row.sender_username || 'Player'),
            text: String(row.text || ''),
            timestampMs: row.created_at ? Date.parse(String(row.created_at)) : Date.now(),
          });
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') callbacks.onConnectionState('connected');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT')
          callbacks.onConnectionState('reconnecting');
        else if (status === 'CLOSED') callbacks.onConnectionState('disconnected');
      });
  }

  unsubscribeActiveGame() {
    const sb = getSupabaseClient();
    if (sb && this.gameChannel) {
      void sb.removeChannel(this.gameChannel);
      this.gameChannel = null;
    }
  }

  subscribeRoom(
    roomId: string,
    callbacks: {
      onRoomUpdate: (room: PrivateRoomState) => void;
      onGameStarted: (gameId: string) => void;
    }
  ) {
    const sb = getSupabaseClient();
    if (!sb) return;
    if (this.roomChannel) {
      void sb.removeChannel(this.roomChannel);
      this.roomChannel = null;
    }

    this.roomChannel = sb
      .channel(`room:${roomId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_rooms', filter: `id=eq.${roomId}` },
        async (payload) => {
          const rec = payload.new as Record<string, unknown>;
          if (rec?.status === 'active' && rec?.game_id) {
            callbacks.onGameStarted(String(rec.game_id));
            return;
          }
          const refreshed = await this.fetchRoom(roomId).catch(() => null);
          if (refreshed) callbacks.onRoomUpdate(refreshed);
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'room_members', filter: `room_id=eq.${roomId}` },
        async () => {
          const refreshed = await this.fetchRoom(roomId).catch(() => null);
          if (refreshed) callbacks.onRoomUpdate(refreshed);
        }
      )
      .subscribe();
  }

  unsubscribeRoom() {
    const sb = getSupabaseClient();
    if (sb && this.roomChannel) {
      void sb.removeChannel(this.roomChannel);
      this.roomChannel = null;
    }
  }

  // Protected API Mutations
  async recoverActiveMatch(): Promise<ActiveMatchRecoveryResult> {
    return apiPost<ActiveMatchRecoveryResult>('/api/games/recover', {});
  }

  async syncGame(
    gameId: string
  ): Promise<{ game: ServerGameState; messages: ChatMessage[]; serverNowMs: number }> {
    const existing = this.syncInFlight.get(gameId);
    if (existing) return existing;
    const req = apiPost<{ game: ServerGameState; messages: ChatMessage[]; serverNowMs: number }>(
      '/api/games/action',
      { action: 'sync', gameId }
    ).finally(() => {
      this.syncInFlight.delete(gameId);
    });
    this.syncInFlight.set(gameId, req);
    return req;
  }

  async submitMove(params: {
    gameId: string;
    from: string;
    to: string;
    promotion?: 'q' | 'r' | 'b' | 'n';
    expectedSeq: number;
    idempotencyKey?: string;
  }): Promise<{ game: ServerGameState; move: ChessMoveRecord; serverNowMs: number }> {
    const key = params.idempotencyKey || generateMoveIdempotencyKey(params.gameId, params.expectedSeq);
    return apiPost('/api/games/move', { ...params, idempotencyKey: key });
  }

  async performGameAction(
    action: 'resign' | 'offer_draw' | 'respond_draw' | 'claim_draw' | 'rematch',
    gameId: string,
    accept?: boolean
  ): Promise<{ game: ServerGameState; rematchGame?: ServerGameState; serverNowMs: number }> {
    return apiPost('/api/games/action', { action, gameId, accept });
  }

  async sendChatMessage(gameId: string, text: string): Promise<{ message: ChatMessage }> {
    return apiPost('/api/chat/send', { gameId, text });
  }

  async joinMatchmaking(params: {
    mode: 'quick' | 'ranked' | 'casual';
    timeControlId: string;
    initialMs?: number;
    incrementMs?: number;
  }): Promise<{ matched: boolean; game?: ServerGameState; serverNowMs: number }> {
    return apiPost('/api/matchmaking/join', params);
  }

  async leaveMatchmaking(): Promise<{ ok: boolean }> {
    return apiPost('/api/matchmaking/leave', {});
  }

  async createRoom(params: {
    mode: 'private' | 'ai_assisted' | 'casual' | 'ranked';
    timeControlId: string;
    initialMs?: number;
    incrementMs?: number;
    colorPref?: PieceColor | 'random';
    allowSpectators?: boolean;
    aiAssistedAllowed?: boolean;
  }): Promise<{ room: PrivateRoomState }> {
    return apiPost('/api/rooms/create', params);
  }

  async joinRoom(roomCode: string): Promise<{ room: PrivateRoomState }> {
    return apiPost('/api/rooms/join', { roomCode });
  }

  async fetchRoom(roomId: string): Promise<PrivateRoomState> {
    const res = await apiPost<{ room: PrivateRoomState }>('/api/rooms/get', { roomId });
    return res.room;
  }

  async setRoomReady(roomId: string, ready: boolean, aiConsent?: boolean): Promise<{ room: PrivateRoomState }> {
    return apiPost('/api/rooms/ready', { roomId, ready, aiConsent });
  }

  async startRoomMatch(roomId: string): Promise<{ game: ServerGameState; serverNowMs: number }> {
    return apiPost('/api/rooms/start', { roomId });
  }

  async leaveRoom(roomId: string): Promise<{ ok: boolean }> {
    return apiPost('/api/rooms/leave', { roomId });
  }

  async sendFriendChallenge(params: {
    toUid: string;
    timeControlId: string;
    mode: 'private' | 'ai_assisted' | 'casual' | 'ranked';
  }): Promise<{ room: PrivateRoomState }> {
    return apiPost('/api/rooms/challenge', params);
  }

  async fetchDiagnostics(): Promise<SystemDiagnosticsReport> {
    return apiGet<SystemDiagnosticsReport>('/api/diagnostics');
  }
}

export const realtimeMultiplayer = new RealtimeMultiplayerService();
