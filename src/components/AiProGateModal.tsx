import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Lock, ShieldCheck, ShieldX, X } from 'lucide-react';
import { getAccessToken } from '../lib/supabase';
import { useGameStore } from '../store/useGameStore';

interface GateStatus {
  configured: boolean;
  unlocked: boolean;
  lockoutRemainingSec: number;
}

export function AiProGateModal() {
  const {
    uid,
    aiProGateOpen,
    aiProToken,
    setAiProGateOpen,
    setAiProSession,
    setAiProPanelOpen,
    showToast,
  } = useGameStore();

  const [passcode, setPasscode] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [status, setStatus] = useState<GateStatus | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [granted, setGranted] = useState(false);

  useEffect(() => {
    if (!aiProGateOpen) {
      setPasscode('');
      setErrorMsg('');
      setGranted(false);
      return;
    }

    const fetchStatus = async () => {
      setCheckingStatus(true);
      try {
        const token = await getAccessToken();
        const res = await fetch('/api/ai-pro/status', {
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(aiProToken ? { 'X-AI-Pro-Token': aiProToken } : {}),
          },
        });
        if (res.ok) {
          const data = (await res.json()) as GateStatus;
          setStatus(data);
        }
      } catch {
        setErrorMsg('Unable to reach Royal Intelligence Core.');
      } finally {
        setCheckingStatus(false);
      }
    };

    void fetchStatus();
  }, [aiProGateOpen, uid, aiProToken]);

  if (!aiProGateOpen) return null;

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) {
      setErrorMsg('Enter the universal security passcode.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/ai-pro/unlock', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        expiresAtMs?: number;
        error?: string;
        lockoutRemainingSec?: number;
      };
      if (!res.ok || !data.ok || !data.token) {
        setErrorMsg(data.error || 'Authentication failed.');
        if (typeof data.lockoutRemainingSec === 'number' && data.lockoutRemainingSec > 0) {
          setStatus((prev) =>
            prev ? { ...prev, lockoutRemainingSec: data.lockoutRemainingSec || 0 } : prev
          );
        }
        return;
      }

      setGranted(true);
      setAiProSession({
        token: data.token,
        expiresAtMs: data.expiresAtMs || Date.now() + 30 * 60 * 1000,
      });
      setTimeout(() => {
        setAiProGateOpen(false);
        setAiProPanelOpen(true);
        showToast('ROYAL CHESS AI PRO unlocked.', 'success');
      }, 600);
    } catch {
      setErrorMsg('Network error during security verification.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Royal Chess AI PRO Restricted Access"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="rc-glass rc-ai-scanner rounded-2xl p-6 sm:p-7 max-w-md w-full border border-[#D4AF37]/50 relative"
      >
        <button
          type="button"
          aria-label="Close Restricted Access"
          onClick={() => setAiProGateOpen(false)}
          className="absolute top-4 right-4 text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Animated Security Crest */}
        <div className="flex flex-col items-center text-center mb-6">
          <motion.div
            animate={granted ? { scale: [1, 1.12, 1] } : { opacity: [0.85, 1, 0.85] }}
            transition={{ duration: granted ? 0.4 : 2.2, repeat: granted ? 0 : Infinity }}
            className={`w-14 h-14 rounded-2xl flex items-center justify-center border mb-3 ${
              granted
                ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                : errorMsg
                  ? 'bg-red-500/15 border-red-400/60 text-red-300'
                  : 'bg-[#D4AF37]/15 border-[#D4AF37]/50 text-[#D4AF37]'
            }`}
          >
            {granted ? (
              <CheckCircle2 className="w-7 h-7" />
            ) : errorMsg ? (
              <ShieldX className="w-7 h-7" />
            ) : (
              <Lock className="w-7 h-7" />
            )}
          </motion.div>

          <p className="text-[11px] font-mono tracking-[0.24em] text-[#D4AF37] uppercase">
            ROYAL INTELLIGENCE CORE V8.0
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-wide text-[#F4F4F5] mt-1">
            ROYAL CHESS AI PRO
          </h2>
          <p className="text-xs font-mono tracking-[0.2em] text-[#E8D5A3] mt-0.5">
            RESTRICTED ACCESS
          </p>
        </div>

        {granted ? (
          <div className="rc-neu-recessed rounded-xl p-5 text-center border border-emerald-500/40">
            <ShieldCheck className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
            <p className="text-sm font-semibold text-emerald-300">Access Granted</p>
            <p className="text-xs text-[#9297A3] mt-1">
              Initializing Stockfish 19 NNUE Engine & Grandmaster Modules...
            </p>
          </div>
        ) : checkingStatus ? (
          <div className="py-8 flex flex-col items-center gap-2 text-xs text-[#9297A3]">
            <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37]" />
            <span>Verifying security gateway...</span>
          </div>
        ) : (
          <form onSubmit={handleUnlock} className="space-y-4">
            {status && status.lockoutRemainingSec > 0 && (
              <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
                Security lockout active ({status.lockoutRemainingSec}s remaining).
              </p>
            )}

            <div>
              <label className="block text-xs text-[#9297A3] mb-1.5">Security Passcode</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[#9297A3] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPass ? 'text' : 'password'}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter access passcode"
                  autoFocus
                  className="w-full bg-[#08090D] border border-white/10 rounded-xl pl-9 pr-10 py-2.5 text-sm font-mono text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                />
                <button
                  type="button"
                  aria-label={showPass ? 'Hide passcode' : 'Show passcode'}
                  onClick={() => setShowPass((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9297A3] hover:text-[#F4F4F5] cursor-pointer"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={loading}
                className="rc-btn-gold flex-1 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Unlock Intelligence Core</span>
              </button>
              <button
                type="button"
                onClick={() => setAiProGateOpen(false)}
                className="rc-btn-neu px-4 py-2.5 rounded-xl text-xs cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </motion.div>
    </div>
  );
}
