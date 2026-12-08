import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Activity,
  ArrowLeft,
  Award,
  Ban,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Gauge,
  Globe,
  History,
  Layers,
  LogIn,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Swords,
  Trophy,
  User,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  XCircle,
} from 'lucide-react';
import { audioEngine } from '../lib/audioEngine';
import {
  getAnimationPresetFromSpeed,
  getSpeedFromAnimationPreset,
  normalizeGraphicsPreset,
  perfMonitor,
  saveLocalPerformancePrefs,
} from '../lib/perfMonitor';
import { getSupabaseConfigInfo } from '../lib/supabase';
import { realtimeMultiplayer } from '../services/realtimeMultiplayer';
import {
  blockPlayer,
  fetchAchievements,
  fetchBlockedUsers,
  fetchFriendsProfiles,
  fetchLeaderboard,
  fetchMatchHistory,
  fetchRecentOpponents,
  fetchUserSocialState,
  removeFriend,
  respondFriendRequest,
  saveUserPreferences,
  searchPlayers,
  sendFriendRequest,
  unblockPlayer,
  updatePrivacySettings,
  updateUserProfile,
  uploadPlayerAvatar,
} from '../services/supabaseService';
import type { SystemDiagnosticsReport } from '../types/database.types';
import { ACHIEVEMENT_DEFS, TRANSLATIONS } from '../shared/catalog';
import {
  TIME_CONTROLS,
  type AnimationPreset,
  type GraphicsQuality,
  type MatchHistoryDoc,
  type PublicProfile,
  type TimeCategory,
} from '../shared/chessTypes';
import { useGameStore, type AppScreen } from '../store/useGameStore';
import { RoyalLogo } from './RoyalLogo';

interface SharedNavProps {
  activeScreen: AppScreen;
  onGoogleSignIn: () => void;
}

function SubScreenShell({
  activeScreen,
  onGoogleSignIn,
  title,
  subtitle,
  children,
}: SharedNavProps & { title: string; subtitle: string; children: ReactNode }) {
  const { uid, preferences, setScreen, authLoading } = useGameStore();
  const lang = preferences.language || 'en';
  const t = TRANSLATIONS[lang];

  const navItems: { id: AppScreen; label: string; icon: ReactNode }[] = [
    { id: 'lobby', label: t.lobby, icon: <ArrowLeft className="w-3.5 h-3.5 text-[#D4AF37]" /> },
    { id: 'studio', label: t.studio, icon: <Layers className="w-3.5 h-3.5 text-[#D4AF37]" /> },
    { id: 'friends', label: t.friends, icon: <Users className="w-3.5 h-3.5 text-[#D4AF37]" /> },
    {
      id: 'leaderboards',
      label: t.leaderboards,
      icon: <Trophy className="w-3.5 h-3.5 text-[#D4AF37]" />,
    },
    { id: 'profile', label: t.profile, icon: <User className="w-3.5 h-3.5 text-[#D4AF37]" /> },
    { id: 'settings', label: t.settings, icon: <Settings className="w-3.5 h-3.5 text-[#D4AF37]" /> },
  ];

  return (
    <div className="min-h-screen bg-[#08090D] text-[#F4F4F5] px-4 sm:px-8 py-5 flex flex-col">
      <div className="max-w-[1280px] w-full mx-auto space-y-6 flex-1">
        <header className="rc-glass rounded-2xl px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setScreen('landing')}
            className="cursor-pointer"
          >
            <RoyalLogo size="sm" showWordmark />
          </button>

          <nav className="flex flex-wrap items-center gap-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setScreen(item.id)}
                className={`px-3 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  activeScreen === item.id
                    ? 'bg-[#D4AF37]/20 border border-[#D4AF37] text-[#E8D5A3]'
                    : 'rc-btn-neu text-[#9297A3] hover:text-[#F4F4F5]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}

            {!uid && (
              <button
                type="button"
                onClick={onGoogleSignIn}
                disabled={authLoading}
                className="rc-btn-gold px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{t.signInGoogle}</span>
              </button>
            )}
          </nav>
        </header>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 px-1">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl text-[#F4F4F5]">{title}</h1>
            <p className="text-sm text-[#9297A3] mt-1">{subtitle}</p>
          </div>
        </div>

        {children}
      </div>

      <footer className="pt-8 pb-3 text-center text-[11px] font-mono tracking-[0.16em] text-[#9297A3]/80">
        {t.watermark}
      </footer>
    </div>
  );
}

/* ===========================
   1. FRIENDS & CHALLENGES VIEW
   =========================== */
export function FriendsView({ onGoogleSignIn }: { onGoogleSignIn: () => void }) {
  const {
    uid,
    publicProfile,
    privateMeta,
    incomingRequests,
    outgoingRequests,
    onlineUsersMap,
    setOutgoingRequests,
    setIncomingRequests,
    setAuthState,
    setActiveRoom,
    setScreen,
    preferences,
    showToast,
  } = useGameStore();

  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [friends, setFriends] = useState<PublicProfile[]>([]);
  const [blockedProfiles, setBlockedProfiles] = useState<PublicProfile[]>([]);
  const [recentOpponents, setRecentOpponents] = useState<PublicProfile[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [challengeTcId, setChallengeTcId] = useState('blitz_5_0');

  const loadFriends = async () => {
    if (!uid) return;
    setLoadingFriends(true);
    try {
      const [list, blockedList, recentList, social] = await Promise.all([
        fetchFriendsProfiles(uid),
        fetchBlockedUsers(uid),
        fetchRecentOpponents(uid),
        fetchUserSocialState(uid),
      ]);
      setFriends(list.filter((f) => !privateMeta.blockedUids.includes(f.uid)));
      setBlockedProfiles(blockedList);
      setRecentOpponents(recentList.filter((r) => !privateMeta.blockedUids.includes(r.uid)));
      setIncomingRequests(social.requests);
      setOutgoingRequests(social.outgoingRequests);
    } catch {
      // Handled silently if permissions prevent read offline
    } finally {
      setLoadingFriends(false);
    }
  };

  useEffect(() => {
    void loadFriends();
  }, [uid, privateMeta.blockedUids.length]);

  const resolveFriendPresence = (friend: PublicProfile): 'online' | 'ingame' | 'offline' => {
    if (!friend.privacyShowOnline) return 'offline';
    const live = onlineUsersMap[friend.uid];
    if (live) return live.status;
    return friend.onlineStatus;
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;
    setSearching(true);
    try {
      const res = await searchPlayers(searchTerm.trim());
      setSearchResults(
        res.filter((p) => p.uid !== uid && !privateMeta.blockedUids.includes(p.uid))
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Search failed.', 'error');
    } finally {
      setSearching(false);
    }
  };

  const handleChallenge = async (target: PublicProfile) => {
    if (!publicProfile) return;
    const tc = TIME_CONTROLS.find((t) => t.id === challengeTcId) || TIME_CONTROLS[4];
    try {
      const { room } = await realtimeMultiplayer.sendFriendChallenge({
        toUid: target.uid,
        timeControlId: tc.id,
        mode: 'private',
      });
      setActiveRoom(room);
      setScreen('lobby');
      showToast(`Private room ${room.roomCode} created & challenge sent to ${target.username}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to challenge player.', 'error');
    }
  };

  const handleBlock = async (targetUid: string) => {
    if (!uid) return;
    await blockPlayer(uid, targetUid);
    const nextBlocked = Array.from(new Set([...privateMeta.blockedUids, targetUid]));
    setAuthState({
      authReady: true,
      uid,
      publicProfile,
      preferences,
      privateMeta: { ...privateMeta, blockedUids: nextBlocked },
    });
    setFriends((prev) => prev.filter((f) => f.uid !== targetUid));
    showToast('Player blocked.', 'info');
  };

  const handleUnblock = async (targetUid: string) => {
    if (!uid) return;
    await unblockPlayer(uid, targetUid);
    const nextBlocked = privateMeta.blockedUids.filter((id) => id !== targetUid);
    setAuthState({
      authReady: true,
      uid,
      publicProfile,
      preferences,
      privateMeta: { ...privateMeta, blockedUids: nextBlocked },
    });
    setBlockedProfiles((prev) => prev.filter((b) => b.uid !== targetUid));
    showToast('Player unblocked.', 'success');
  };

  return (
    <SubScreenShell
      activeScreen="friends"
      onGoogleSignIn={onGoogleSignIn}
      title="Friends & Rivals"
      subtitle="Search by username or RC- Player ID, manage friend requests, and launch direct 3D challenges."
    >
      {!uid || !publicProfile ? (
        <div className="rc-glass rounded-2xl p-8 text-center space-y-4">
          <Users className="w-10 h-10 text-[#D4AF37] mx-auto" />
          <h2 className="font-display text-xl text-[#F4F4F5]">Sign In to Connect With Rivals</h2>
          <p className="text-sm text-[#9297A3] max-w-md mx-auto">
            Sign in with Google to unlock persistent friend lists, player ID search, and live match challenges.
          </p>
          <button
            type="button"
            onClick={onGoogleSignIn}
            className="rc-btn-gold px-6 py-3 rounded-xl text-sm cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Player Search & Requests */}
          <div className="lg:col-span-5 space-y-6">
            <section className="rc-glass rounded-2xl p-5 space-y-4">
              <h2 className="font-display text-lg text-[#E8D5A3]">Find Players</h2>
              <form onSubmit={handleSearch} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#9297A3] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Username or RC-XXXXXX"
                    aria-label="Search username or player ID"
                    className="w-full bg-[#08090D] border border-white/10 rounded-xl pl-9 pr-3 py-2.5 text-sm text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching}
                  className="rc-btn-gold px-4 py-2.5 rounded-xl text-xs cursor-pointer"
                >
                  {searching ? 'Searching...' : 'Search'}
                </button>
              </form>

              {searchResults.length > 0 && (
                <div className="space-y-2 pt-2">
                  {searchResults.map((p) => {
                    const alreadyFriend = friends.some((f) => f.uid === p.uid);
                    return (
                      <div
                        key={p.uid}
                        className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5] truncate">
                            {p.displayName} <span className="text-xs text-[#9297A3]">@{p.username}</span>
                          </p>
                          <p className="text-xs font-mono text-[#9297A3]">
                            {p.playerId} · Blitz {p.blitzRating}
                          </p>
                        </div>
                        {alreadyFriend ? (
                          <span className="text-xs text-emerald-400">Friend</span>
                        ) : (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await sendFriendRequest(uid, p.uid);
                                showToast(`Friend request sent to ${p.username}.`, 'success');
                              } catch (err) {
                                showToast(
                                  err instanceof Error ? err.message : 'Unable to send request.',
                                  'error'
                                );
                              }
                            }}
                            className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs text-[#E8D5A3] flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Add</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rc-glass rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-lg text-[#E8D5A3]">
                Incoming Requests ({incomingRequests.length})
              </h2>
              {incomingRequests.length === 0 ? (
                <p className="text-sm text-[#9297A3]">No pending friend requests.</p>
              ) : (
                <div className="space-y-2">
                  {incomingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F4F4F5] truncate">
                          {req.fromDisplayName}
                        </p>
                        <p className="text-xs text-[#9297A3] font-mono">
                          @{req.fromUsername} · {req.fromPlayerId}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await respondFriendRequest(req.id, 'accepted');
                            await loadFriends();
                            showToast(`${req.fromUsername} added to friends.`, 'success');
                          }}
                          className="rc-btn-gold px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => void respondFriendRequest(req.id, 'declined')}
                          className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs cursor-pointer"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="rc-glass rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-lg text-[#E8D5A3]">
                Outgoing Requests ({outgoingRequests.length})
              </h2>
              {outgoingRequests.length === 0 ? (
                <p className="text-sm text-[#9297A3]">No pending outgoing requests.</p>
              ) : (
                <div className="space-y-2">
                  {outgoingRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F4F4F5] truncate">
                          {req.fromDisplayName}
                        </p>
                        <p className="text-xs text-[#9297A3] font-mono">
                          @{req.fromUsername} · {req.fromPlayerId}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await respondFriendRequest(req.id, 'cancelled');
                          setOutgoingRequests(outgoingRequests.filter((r) => r.id !== req.id));
                          showToast('Friend request cancelled.', 'info');
                        }}
                        className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs text-[#9297A3] hover:text-red-300 cursor-pointer shrink-0"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {blockedProfiles.length > 0 && (
              <section className="rc-glass rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-lg text-[#E8D5A3] flex items-center gap-2">
                  <Ban className="w-4 h-4 text-red-400" />
                  <span>Blocked Players ({blockedProfiles.length})</span>
                </h2>
                <div className="space-y-2">
                  {blockedProfiles.map((bp) => (
                    <div
                      key={bp.uid}
                      className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F4F4F5] truncate">
                          {bp.displayName}
                        </p>
                        <p className="text-xs text-[#9297A3] font-mono">
                          @{bp.username} · {bp.playerId}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUnblock(bp.uid)}
                        className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs text-emerald-300 cursor-pointer shrink-0"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right: Friends Roster, Live Presence & Recent Opponents */}
          <div className="lg:col-span-7 space-y-6">
            <section className="rc-glass rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-lg text-[#E8D5A3]">
                  Friends Roster ({friends.length})
                </h2>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#9297A3]">Challenge Time:</span>
                  <select
                    aria-label="Challenge Time Control"
                    value={challengeTcId}
                    onChange={(e) => setChallengeTcId(e.target.value)}
                    className="bg-[#0A0C11] border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                  >
                    {TIME_CONTROLS.filter((t) => t.id !== 'unlimited').map((tc) => (
                      <option key={tc.id} value={tc.id}>
                        {tc.label} ({tc.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {loadingFriends ? (
                <p className="text-sm text-[#9297A3]">Loading friends...</p>
              ) : friends.length === 0 ? (
                <div className="rc-neu-recessed rounded-xl p-8 text-center">
                  <p className="text-sm text-[#9297A3]">
                    Your friends roster is empty. Search by username or RC- Player ID to add rivals.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {friends.map((friend) => {
                    const liveStatus = resolveFriendPresence(friend);
                    return (
                      <div
                        key={friend.uid}
                        className="rc-neu-recessed rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="relative w-10 h-10 rounded-xl bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center font-display text-sm text-[#D4AF37] shrink-0">
                            {friend.username.slice(0, 2).toUpperCase()}
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border border-[#0A0C11] ${
                                liveStatus === 'online'
                                  ? 'bg-emerald-400'
                                  : liveStatus === 'ingame'
                                    ? 'bg-[#D4AF37]'
                                    : 'bg-[#525866]'
                              }`}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-[#F4F4F5] truncate">
                                {friend.displayName}
                              </span>
                              <span
                                className={`text-[11px] font-mono ${
                                  liveStatus === 'online'
                                    ? 'text-emerald-400'
                                    : liveStatus === 'ingame'
                                      ? 'text-[#D4AF37]'
                                      : 'text-[#9297A3]'
                                }`}
                              >
                                {liveStatus === 'ingame' ? 'in-game' : liveStatus}
                              </span>
                            </div>
                            <p className="text-xs font-mono text-[#9297A3] tabular-nums">
                              @{friend.username} · Blitz {friend.blitzRating} · Rapid {friend.rapidRating}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleChallenge(friend)}
                            className="rc-btn-gold px-3 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Swords className="w-3.5 h-3.5" />
                            <span>Challenge</span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${friend.username}`}
                            onClick={async () => {
                              await removeFriend(uid, friend.uid);
                              setFriends((prev) => prev.filter((f) => f.uid !== friend.uid));
                              showToast(`${friend.username} removed from friends.`, 'info');
                            }}
                            className="rc-btn-neu p-2 rounded-lg text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Block ${friend.username}`}
                            onClick={() => void handleBlock(friend.uid)}
                            className="rc-btn-neu p-2 rounded-lg text-[#9297A3] hover:text-red-400 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {recentOpponents.length > 0 && (
              <section className="rc-glass rounded-2xl p-6 space-y-4">
                <h2 className="font-display text-lg text-[#E8D5A3] flex items-center gap-2">
                  <History className="w-4 h-4 text-[#D4AF37]" />
                  <span>Recent Opponents</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {recentOpponents.map((opp) => {
                    const isFriend = friends.some((f) => f.uid === opp.uid);
                    return (
                      <div
                        key={opp.uid}
                        className="rc-neu-recessed rounded-xl p-3 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F4F4F5] truncate">
                            {opp.displayName}
                          </p>
                          <p className="text-xs font-mono text-[#9297A3] truncate">
                            @{opp.username} · Blitz {opp.blitzRating}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleChallenge(opp)}
                            className="rc-btn-neu px-2.5 py-1.5 rounded-lg text-xs text-[#E8D5A3] cursor-pointer"
                          >
                            Rematch
                          </button>
                          {!isFriend && (
                            <button
                              type="button"
                              aria-label={`Add ${opp.username}`}
                              onClick={async () => {
                                try {
                                  await sendFriendRequest(uid, opp.uid);
                                  showToast(`Friend request sent to ${opp.username}.`, 'success');
                                } catch (err) {
                                  showToast(
                                    err instanceof Error ? err.message : 'Unable to send request.',
                                    'error'
                                  );
                                }
                              }}
                              className="rc-btn-neu p-1.5 rounded-lg text-[#D4AF37] cursor-pointer"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </SubScreenShell>
  );
}

/* ===========================
   2. LEADERBOARDS VIEW
   =========================== */
export function LeaderboardsView({ onGoogleSignIn }: { onGoogleSignIn: () => void }) {
  const { uid, publicProfile, showToast } = useGameStore();
  const [category, setCategory] = useState<Exclude<TimeCategory, 'custom'>>('blitz');
  const [scope, setScope] = useState<'global' | 'friends'>('global');
  const [entries, setEntries] = useState<PublicProfile[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        if (scope === 'friends' && uid) {
          const friends = await fetchFriendsProfiles(uid);
          const combined = publicProfile ? [publicProfile, ...friends] : friends;
          const field =
            category === 'bullet'
              ? 'bulletRating'
              : category === 'blitz'
                ? 'blitzRating'
                : category === 'rapid'
                  ? 'rapidRating'
                  : 'classicalRating';
          combined.sort((a, b) => b[field] - a[field]);
          if (active) setEntries(combined);
        } else {
          const list = await fetchLeaderboard(category);
          if (active) setEntries(list);
        }
      } catch (err) {
        if (active) showToast(err instanceof Error ? err.message : 'Could not load rankings.', 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [category, scope, uid, publicProfile, showToast]);

  const getRating = (p: PublicProfile) =>
    category === 'bullet'
      ? p.bulletRating
      : category === 'blitz'
        ? p.blitzRating
        : category === 'rapid'
          ? p.rapidRating
          : p.classicalRating;

  return (
    <SubScreenShell
      activeScreen="leaderboards"
      onGoogleSignIn={onGoogleSignIn}
      title="Global & Friends Leaderboards"
      subtitle="Live competitive standings segmented by Bullet, Blitz, Rapid, and Classical ratings."
    >
      <div className="rc-glass rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-1.5 p-1 rounded-xl rc-neu-recessed">
            {(['bullet', 'blitz', 'rapid', 'classical'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-4 py-2 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                  category === cat ? 'bg-[#D4AF37] text-[#08090D]' : 'text-[#9297A3] hover:text-[#F4F4F5]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex gap-1.5 p-1 rounded-xl rc-neu-recessed">
            <button
              type="button"
              onClick={() => setScope('global')}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                scope === 'global' ? 'bg-[#103C32] text-[#E8D5A3]' : 'text-[#9297A3]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Global</span>
            </button>
            <button
              type="button"
              onClick={() => setScope('friends')}
              disabled={!uid}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                scope === 'friends' ? 'bg-[#103C32] text-[#E8D5A3]' : 'text-[#9297A3]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Friends</span>
            </button>
          </div>
        </div>

        {loading ? (
          <p className="text-sm text-[#9297A3] py-8 text-center">Loading standings...</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-[#9297A3] py-8 text-center">
            No ranked players recorded yet. Complete a match to enter the standings!
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-xs text-[#9297A3] uppercase tracking-wider">
                  <th className="py-3 px-3">Rank</th>
                  <th className="py-3 px-3">Player</th>
                  <th className="py-3 px-3">Rating</th>
                  <th className="py-3 px-3">Matches</th>
                  <th className="py-3 px-3">Win Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-sm">
                {entries.map((player, idx) => {
                  const winRate =
                    player.totalMatches > 0
                      ? Math.round((player.wins / player.totalMatches) * 100)
                      : 0;
                  const isMe = player.uid === uid;
                  return (
                    <tr
                      key={player.uid}
                      className={isMe ? 'bg-[#D4AF37]/10' : 'hover:bg-white/5 transition-colors'}
                    >
                      <td className="py-3.5 px-3 font-mono font-bold text-[#D4AF37] tabular-nums">
                        #{idx + 1}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-3">
                          {player.avatarUrl ? (
                            <img
                              src={player.avatarUrl}
                              alt={player.username}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded-lg object-cover border border-[#D4AF37]/30"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-[#D4AF37]/15 border border-[#D4AF37]/30 flex items-center justify-center font-display text-xs text-[#D4AF37]">
                              {player.username.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <p className="font-medium text-[#F4F4F5]">{player.displayName}</p>
                            <p className="text-xs text-[#9297A3] font-mono">
                              @{player.username} · {player.playerId}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 font-mono font-semibold text-[#E8D5A3] tabular-nums">
                        {getRating(player)}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[#9297A3] tabular-nums">
                        {player.totalMatches}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[#F4F4F5] tabular-nums">
                        {winRate}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </SubScreenShell>
  );
}

/* ===========================
   3. PROFILE & STATS VIEW
   =========================== */
export function ProfileView({ onGoogleSignIn }: { onGoogleSignIn: () => void }) {
  const { uid, publicProfile, setPublicProfile, showToast } = useGameStore();
  const [usernameInput, setUsernameInput] = useState(publicProfile?.username || '');
  const [displayNameInput, setDisplayNameInput] = useState(publicProfile?.displayName || '');
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [history, setHistory] = useState<MatchHistoryDoc[]>([]);
  const [achievements, setAchievements] = useState<string[]>([]);
  const [filterResult, setFilterResult] = useState<'all' | 'win' | 'loss' | 'draw'>('all');

  useEffect(() => {
    if (publicProfile) {
      setUsernameInput(publicProfile.username);
      setDisplayNameInput(publicProfile.displayName);
    }
  }, [publicProfile]);

  useEffect(() => {
    if (!uid) return;
    void fetchMatchHistory(uid).then(setHistory).catch(() => {});
    void fetchAchievements(uid)
      .then((list) => setAchievements(list.map((a) => a.achievementKey)))
      .catch(() => {});
  }, [uid]);

  const chartPoints = useMemo(() => {
    if (history.length === 0) return [];
    const chronological = [...history].reverse();
    return chronological.map((m, idx) => ({
      idx,
      rating: m.ratingAfter,
      label: `${m.category} (${m.ratingAfter})`,
    }));
  }, [history]);

  const filteredHistory = useMemo(() => {
    if (filterResult === 'all') return history;
    return history.filter((m) => m.result === filterResult);
  }, [history, filterResult]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uid || !publicProfile) return;
    setSaving(true);
    try {
      await updateUserProfile(uid, {
        username: usernameInput,
        displayName: displayNameInput,
      });
      setPublicProfile({
        ...publicProfile,
        username: usernameInput.trim(),
        usernameLower: usernameInput.trim().toLowerCase(),
        displayName: displayNameInput.trim(),
      });
      showToast('Profile identity updated.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update profile.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (file: File) => {
    if (!uid || !publicProfile) return;
    setUploadingAvatar(true);
    try {
      const publicUrl = await uploadPlayerAvatar(uid, file);
      setPublicProfile({ ...publicProfile, avatarUrl: publicUrl });
      showToast('Profile avatar uploaded to Royal Chess storage.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Avatar upload failed.', 'error');
    } finally {
      setUploadingAvatar(false);
    }
  };

  return (
    <SubScreenShell
      activeScreen="profile"
      onGoogleSignIn={onGoogleSignIn}
      title="Player Profile & Legacy Stats"
      subtitle="Manage your Royal Chess identity, avatar, inspect rating progression, match history, and achievements."
    >
      {!uid || !publicProfile ? (
        <div className="rc-glass rounded-2xl p-8 text-center space-y-4">
          <User className="w-10 h-10 text-[#D4AF37] mx-auto" />
          <h2 className="font-display text-xl text-[#F4F4F5]">Sign In to View Your Legacy Profile</h2>
          <p className="text-sm text-[#9297A3] max-w-md mx-auto">
            Your ratings, match PGNs, avatar, and unlocked achievements are synced with your Google account.
          </p>
          <button
            type="button"
            onClick={onGoogleSignIn}
            className="rc-btn-gold px-6 py-3 rounded-xl text-sm cursor-pointer"
          >
            Sign In with Google
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Identity & Avatar Form */}
            <form onSubmit={handleSaveProfile} className="lg:col-span-5 rc-glass rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg text-[#E8D5A3]">Identity</h2>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(publicProfile.playerId);
                      setCopiedId(true);
                      setTimeout(() => setCopiedId(false), 1800);
                    } catch {
                      // Ignore clipboard failure
                    }
                  }}
                  className="rc-neu-recessed px-3 py-1 rounded-lg text-xs font-mono text-[#D4AF37] flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{publicProfile.playerId}</span>
                  {copiedId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                </button>
              </div>

              <div className="flex items-center gap-4">
                {publicProfile.avatarUrl ? (
                  <img
                    src={publicProfile.avatarUrl}
                    alt={publicProfile.username}
                    referrerPolicy="no-referrer"
                    className="w-14 h-14 rounded-2xl object-cover border border-[#D4AF37]/40"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center font-display text-lg text-[#D4AF37]">
                    {publicProfile.username.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <label className="rc-btn-neu px-3.5 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer">
                  <Camera className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{uploadingAvatar ? 'Uploading...' : 'Upload Avatar'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    disabled={uploadingAvatar}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleAvatarUpload(file);
                    }}
                  />
                </label>
              </div>

              <label className="block text-xs text-[#9297A3]">
                Display Name
                <input
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  maxLength={48}
                  className="mt-1.5 w-full bg-[#08090D] border border-white/10 rounded-xl px-3 py-2 text-sm text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                />
              </label>

              <label className="block text-xs text-[#9297A3]">
                Unique Username (letters, numbers, underscores)
                <input
                  type="text"
                  value={usernameInput}
                  onChange={(e) => setUsernameInput(e.target.value)}
                  maxLength={24}
                  className="mt-1.5 w-full bg-[#08090D] border border-white/10 rounded-xl px-3 py-2 text-sm font-mono text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                />
              </label>

              <button
                type="submit"
                disabled={saving}
                className="rc-btn-gold w-full py-2.5 rounded-xl text-sm cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Identity'}
              </button>
            </form>

            {/* Ratings & SVG Progression Chart */}
            <div className="lg:col-span-7 rc-glass rounded-2xl p-6 space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { label: 'Bullet', val: publicProfile.bulletRating },
                  { label: 'Blitz', val: publicProfile.blitzRating },
                  { label: 'Rapid', val: publicProfile.rapidRating },
                  { label: 'Classical', val: publicProfile.classicalRating },
                  { label: 'Peak', val: publicProfile.peakRating },
                ].map((stat) => (
                  <div key={stat.label} className="rc-neu-recessed p-3 rounded-xl text-center">
                    <p className="text-[11px] text-[#9297A3]">{stat.label}</p>
                    <p className="text-lg font-mono font-semibold text-[#E8D5A3] tabular-nums">
                      {stat.val}
                    </p>
                  </div>
                ))}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs text-[#9297A3]">Rating Progression</p>
                  <p className="text-xs font-mono text-[#E8D5A3] tabular-nums">
                    {publicProfile.wins}W · {publicProfile.draws}D · {publicProfile.losses}L
                  </p>
                </div>
                {chartPoints.length < 2 ? (
                  <div className="rc-neu-recessed rounded-xl h-32 flex items-center justify-center text-xs text-[#9297A3]">
                    Complete 2 or more online matches to render your rating curve.
                  </div>
                ) : (
                  <div className="rc-neu-recessed rounded-xl p-3">
                    <svg viewBox="0 0 400 100" className="w-full h-28 overflow-visible">
                      {(() => {
                        const ratings = chartPoints.map((p) => p.rating);
                        const minR = Math.min(...ratings) - 20;
                        const maxR = Math.max(...ratings) + 20;
                        const span = Math.max(1, maxR - minR);
                        const pts = chartPoints
                          .map((p, i) => {
                            const x = (i / Math.max(1, chartPoints.length - 1)) * 380 + 10;
                            const y = 90 - ((p.rating - minR) / span) * 76;
                            return `${x},${y}`;
                          })
                          .join(' ');
                        return (
                          <polyline
                            fill="none"
                            stroke="#D4AF37"
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                            points={pts}
                          />
                        );
                      })()}
                    </svg>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Achievements */}
          <section className="rc-glass rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg text-[#E8D5A3] flex items-center gap-2">
              <Award className="w-5 h-5 text-[#D4AF37]" />
              <span>
                Achievements ({achievements.length}/{ACHIEVEMENT_DEFS.length})
              </span>
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {ACHIEVEMENT_DEFS.map((def) => {
                const unlocked = achievements.includes(def.key);
                return (
                  <div
                    key={def.key}
                    className={`rounded-xl p-4 border ${
                      unlocked
                        ? 'bg-[#D4AF37]/12 border-[#D4AF37]/60'
                        : 'rc-neu-recessed border-white/5 opacity-60'
                    }`}
                  >
                    <p className="text-sm font-medium text-[#F4F4F5]">{def.title}</p>
                    <p className="text-xs text-[#9297A3] mt-1">{def.description}</p>
                    <p className="text-[10px] uppercase tracking-wider mt-2 text-[#D4AF37]">
                      {unlocked ? 'Unlocked' : 'Locked'}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Match History */}
          <section className="rc-glass rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg text-[#E8D5A3]">Match History</h2>
              <div className="flex gap-1.5 p-1 rounded-xl rc-neu-recessed">
                {(['all', 'win', 'loss', 'draw'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFilterResult(f)}
                    className={`px-3 py-1 rounded-lg text-xs capitalize cursor-pointer ${
                      filterResult === f ? 'bg-[#D4AF37] text-[#08090D]' : 'text-[#9297A3]'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <p className="text-sm text-[#9297A3]">No recorded matches in this filter yet.</p>
            ) : (
              <div className="space-y-2">
                {filteredHistory.map((m) => (
                  <div
                    key={m.id}
                    className="rc-neu-recessed rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-[#F4F4F5]">
                        vs {m.opponentUsername}{' '}
                        <span
                          className={`text-xs uppercase font-mono ml-1 ${
                            m.result === 'win'
                              ? 'text-emerald-400'
                              : m.result === 'loss'
                                ? 'text-red-400'
                                : 'text-[#E8D5A3]'
                          }`}
                        >
                          {m.result}
                        </span>
                      </p>
                      <p className="text-xs text-[#9297A3] capitalize">
                        {m.mode} · {m.category} · {m.resultReason.replace(/_/g, ' ')} · {m.totalMoves}{' '}
                        moves
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-xs font-mono text-[#E8D5A3] tabular-nums">
                        {m.ratingAfter} ({m.ratingDelta >= 0 ? `+${m.ratingDelta}` : m.ratingDelta})
                      </span>
                      {m.pgn && (
                        <button
                          type="button"
                          onClick={() => {
                            const blob = new Blob([m.pgn || '*'], {
                              type: 'text/plain;charset=utf-8',
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `royal-chess-${m.gameId}.pgn`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="rc-btn-neu px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>PGN</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </SubScreenShell>
  );
}

function PerformanceDiagnosticsCard() {
  const snap = useSyncExternalStore(
    (cb) => perfMonitor.subscribe(cb),
    () => perfMonitor.getSnapshot()
  );

  const metrics: Array<[string, string]> = [
    ['Live FPS', snap.fps > 0 ? String(snap.fps) : 'Idle / Paused'],
    ['Average FPS', snap.avgFps > 0 ? String(snap.avgFps) : '—'],
    ['Frame Time', snap.frameTimeMs > 0 ? `${snap.frameTimeMs} ms` : '0 ms (Idle)'],
    ['Frame Time p95', snap.frameTimeP95Ms > 0 ? `${snap.frameTimeP95Ms} ms` : '—'],
    ['Graphics Preset', snap.activePreset.toUpperCase()],
    ['Resolved Tier', snap.resolvedTier.toUpperCase()],
    ['Pixel Ratio (DPR)', snap.dpr.toFixed(2)],
    ['Draw Calls', String(snap.drawCalls)],
    ['Triangles', snap.triangles.toLocaleString()],
    ['Geometries / Textures', `${snap.geometries} / ${snap.textures}`],
    ['JS Heap', snap.jsHeapMb !== null ? `${snap.jsHeapMb} MB` : 'Unavailable'],
    ['Last API RTT', snap.lastApiRttMs !== null ? `${snap.lastApiRttMs} ms` : 'No API calls yet'],
    ['Last Move RTT', snap.lastMoveRttMs !== null ? `${snap.lastMoveRttMs} ms` : 'No online moves yet'],
    [
      'Realtime Delivery',
      snap.lastRealtimeDeliveryMs !== null ? `${snap.lastRealtimeDeliveryMs} ms` : 'Idle',
    ],
    ['Realtime Socket', snap.connectionState],
    ['Stockfish Worker', snap.stockfishState],
  ];

  return (
    <section className="rc-glass rounded-2xl p-6 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg text-[#E8D5A3] flex items-center gap-2">
          <Gauge className="w-4 h-4 text-[#D4AF37]" />
          <span>Performance Diagnostics</span>
        </h2>
        <span className="text-[11px] font-mono text-[#9297A3]">
          Rendered Frames: {snap.renderFramesTotal}
        </span>
      </div>
      <div className="rc-neu-recessed rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
        {metrics.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-2 py-0.5">
            <span className="text-[#9297A3]">{label}</span>
            <span className="font-mono tabular-nums text-[#E8D5A3]">{value}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ===========================
   4. SETTINGS VIEW
   =========================== */
export function SettingsView({ onGoogleSignIn }: { onGoogleSignIn: () => void }) {
  const { uid, publicProfile, privateMeta, preferences, setPreferences, setAuthState, showToast } =
    useGameStore();
  const [saving, setSaving] = useState(false);
  const [diagReport, setDiagReport] = useState<SystemDiagnosticsReport | null>(null);
  const [runningDiag, setRunningDiag] = useState(false);
  const clientSbInfo = getSupabaseConfigInfo();

  const updatePref = <K extends keyof typeof preferences>(key: K, val: (typeof preferences)[K]) => {
    const next = { ...preferences, [key]: val };
    setPreferences({ [key]: val });
    audioEngine.updatePreferences(next);
    if (
      key === 'graphicsQuality' ||
      key === 'animationSpeed' ||
      key === 'showPerformanceHud' ||
      key === 'showPerformanceDiagnostics'
    ) {
      saveLocalPerformancePrefs({
        graphicsQuality: next.graphicsQuality,
        animationSpeed: next.animationSpeed,
        showPerformanceHud: next.showPerformanceHud,
        showPerformanceDiagnostics: next.showPerformanceDiagnostics,
      });
    }
  };

  const activeAnimPreset = getAnimationPresetFromSpeed(preferences.animationSpeed);

  const handleSaveCloud = async () => {
    if (!uid) {
      showToast('Preferences applied for this session. Sign in to sync across devices.', 'info');
      return;
    }
    setSaving(true);
    try {
      await saveUserPreferences({ ...preferences, uid });
      await updatePrivacySettings(uid, {
        privacyShowOnline: privateMeta.privacyShowOnline,
        privacyAllowChallenges: privateMeta.privacyAllowChallenges,
        privacyAllowSpectators: privateMeta.privacyAllowSpectators,
      });
      showToast('Settings saved to your Royal Chess profile.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setRunningDiag(true);
    try {
      const report = await realtimeMultiplayer.fetchDiagnostics();
      setDiagReport(report);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Diagnostics unavailable.', 'error');
    } finally {
      setRunningDiag(false);
    }
  };

  return (
    <SubScreenShell
      activeScreen="settings"
      onGoogleSignIn={onGoogleSignIn}
      title="Studio, Audio & Platform Settings"
      subtitle="Fine-tune adaptive 3D performance, move animation pacing, procedural soundscape channels, privacy, and platform diagnostics."
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Graphics & Gameplay */}
        <section className="rc-glass rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-lg text-[#E8D5A3]">Graphics & Board Controls</h2>

          <label className="block text-xs text-[#9297A3]">
            3D Rendering Quality
            <select
              value={normalizeGraphicsPreset(preferences.graphicsQuality)}
              onChange={(e) => updatePref('graphicsQuality', e.target.value as GraphicsQuality)}
              className="mt-1.5 w-full bg-[#08090D] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
            >
              <option value="auto">Auto Performance (Default — Adaptive)</option>
              <option value="low">Performance (Battery Saver & Max FPS)</option>
              <option value="medium">Balanced</option>
              <option value="high">High</option>
              <option value="ultra">Ultra Cinematic</option>
            </select>
          </label>

          <div className="rc-neu-recessed rounded-xl p-3.5 border border-white/5 text-xs">
            <p className="text-[#E8D5A3] font-medium">Match Camera Perspective</p>
            <p className="text-[#9297A3] mt-1">
              Locked to Classic Grandmaster Perspective during gameplay for clear calculation. Free
              orbit inspection is available inside the 3D Customisation Studio.
            </p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#9297A3]">
              <span>Piece Animation Speed</span>
              <span className="font-mono text-[#E8D5A3]">
                {activeAnimPreset.toUpperCase()} ({preferences.animationSpeed.toFixed(2)}x)
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['instant', 'Instant'],
                  ['fast', 'Fast'],
                  ['standard', 'Standard'],
                  ['cinematic', 'Cinematic'],
                ] as Array<[AnimationPreset, string]>
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updatePref('animationSpeed', getSpeedFromAnimationPreset(preset))}
                  className={`py-2 px-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                    activeAnimPreset === preset
                      ? 'bg-[#D4AF37]/20 border-[#D4AF37]/75 text-[#E8D5A3]'
                      : 'bg-[#08090D] border-white/10 text-[#9297A3] hover:text-[#F4F4F5]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 pt-2">
            {(
              [
                ['showCoordinates', 'Show Algebraic Rank & File Coordinates'],
                ['showLegalMoves', 'Highlight Legal Move Destinations'],
                ['autoOrientBoard', 'Auto-Orient Camera in Local 2-Player'],
                ['highContrastBoard', 'High-Contrast Accessibility Board'],
                ['reducedMotion', 'Reduced Motion (Instant Camera & Pieces)'],
                ['showPerformanceHud', 'Show Compact Performance HUD Overlay'],
                ['showPerformanceDiagnostics', 'Show Performance Diagnostics Panel'],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between text-sm text-[#F4F4F5] cursor-pointer"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(preferences[key])}
                  onChange={(e) => updatePref(key, e.target.checked)}
                  className="accent-[#D4AF37] w-4 h-4"
                />
              </label>
            ))}
          </div>
        </section>

        {/* Audio, Language, Privacy & Diagnostics */}
        <div className="space-y-6">
          <section className="rc-glass rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg text-[#E8D5A3] flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#D4AF37]" />
                <span>Audio Channels</span>
              </h2>
              <label className="flex items-center gap-2 text-xs text-[#F4F4F5] cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferences.muted}
                  onChange={(e) => updatePref('muted', e.target.checked)}
                  className="accent-[#D4AF37]"
                />
                <span>Mute All</span>
              </label>
            </div>

            {(
              [
                ['masterVolume', 'Master Volume'],
                ['sfxVolume', 'Piece & Move Effects'],
                ['ambientVolume', '3D Arena Ambience'],
                ['musicVolume', 'Atmospheric Music Pad'],
                ['notifVolume', 'Challenge & Turn Alerts'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block text-xs text-[#9297A3]">
                {label} ({Math.round(preferences[key] * 100)}%)
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={preferences[key]}
                  onChange={(e) => updatePref(key, Number(e.target.value))}
                  className="w-full accent-[#D4AF37] mt-1"
                />
              </label>
            ))}
          </section>

          <section className="rc-glass rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg text-[#E8D5A3] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#D4AF37]" />
              <span>Language & Privacy</span>
            </h2>

            <label className="block text-xs text-[#9297A3]">
              Interface Language
              <select
                value={preferences.language}
                onChange={(e) => updatePref('language', e.target.value as 'en' | 'id')}
                className="mt-1.5 w-full bg-[#08090D] border border-white/10 rounded-xl px-3 py-2 text-sm text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
              >
                <option value="en">English (EN)</option>
                <option value="id">Bahasa Indonesia (ID)</option>
              </select>
            </label>

            {uid && (
              <div className="space-y-3 pt-2">
                {(
                  [
                    ['privacyShowOnline', 'Show Online Status to Friends'],
                    ['privacyAllowChallenges', 'Allow Direct Match Challenges'],
                    ['privacyAllowSpectators', 'Allow Friends to Spectate Matches'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between text-sm text-[#F4F4F5] cursor-pointer"
                  >
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(privateMeta[key])}
                      onChange={(e) =>
                        setAuthState({
                          authReady: true,
                          uid,
                          publicProfile,
                          preferences,
                          privateMeta: { ...privateMeta, [key]: e.target.checked },
                        })
                      }
                      className="accent-[#D4AF37] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSaveCloud()}
              disabled={saving}
              className="rc-btn-gold w-full py-3 rounded-xl text-sm cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving Settings...' : 'Save Settings'}
            </button>
          </section>

          <section className="rc-glass rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg text-[#E8D5A3] flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#D4AF37]" />
                <span>Platform Diagnostics</span>
              </h2>
              {uid && (
                <button
                  type="button"
                  onClick={() => void handleRunDiagnostics()}
                  disabled={runningDiag}
                  className="rc-btn-neu px-3 py-1.5 rounded-lg text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningDiag ? 'animate-spin' : ''}`} />
                  <span>{runningDiag ? 'Checking...' : 'Verify Backend'}</span>
                </button>
              )}
            </div>

            <div className="rc-neu-recessed rounded-xl p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#9297A3]">Client Supabase Target</span>
                <span className="font-mono text-[#E8D5A3]">
                  {clientSbInfo.configuredProjectRef || 'Not configured'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#9297A3]">Expected Project Ref</span>
                <span className="font-mono text-[#F4F4F5]">{clientSbInfo.expectedProjectRef}</span>
              </div>

              {diagReport && (
                <div className="pt-2 mt-2 border-t border-white/10 space-y-1.5">
                  {(
                    [
                      ['Project Ref Matches', diagReport.projectRefMatches],
                      ['Database Reachable', diagReport.checks.databaseReachable],
                      ['Migration 004 Hardening', diagReport.checks.hardening004Applied],
                      ['Avatar Storage Bucket', diagReport.checks.storageBucketReady],
                      ['Server Stockfish NNUE Binary', diagReport.checks.stockfishServerReady],
                      ['Server Secret Configured', diagReport.env.supabaseSecretKeySet],
                      ['Custom AI PRO Passcode', diagReport.env.aiProPasscodeConfigured],
                    ] as const
                  ).map(([label, pass]) => (
                    <div key={label} className="flex items-center justify-between">
                      <span className="text-[#9297A3]">{label}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono ${
                          pass ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {pass ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>{pass ? 'Ready' : 'Action Needed'}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {preferences.showPerformanceDiagnostics && <PerformanceDiagnosticsCard />}
        </div>
      </div>
    </SubScreenShell>
  );
}
