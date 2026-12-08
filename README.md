# ROYAL CHESS — Grandmaster Luxury Edition V9.0

*Every Move Defines Your Legacy.*  
Developed by **ZAINPROJECT** (`@2026 - ROYAL CHESS BY ZAINPROJECT`)

---

## Architecture Overview

- **Frontend**: React 19 + Vite + TypeScript + Tailwind CSS v4 + Three.js (`WebGL` 12 piece sets × 10 boards × 8 tables × 10 arenas = 9,600 combinations) + Zustand
- **Authentication & Database**: Supabase (`sawghziqrnrzeaylpykg`) — Google OAuth PKCE, PostgreSQL 17 with Row-Level Security (`RLS`), Supabase Storage (`royal-chess-media`), and Supabase Realtime (`postgres_changes` + multi-tab Presence)
- **Server & Serverless API**: Express server (`server.ts`, port `3000`) + mirrored Netlify Functions (`netlify/functions/*`) for authoritative move validation, atomic matchmaking, ELO finalization, private rooms, diagnostics (`/api/diagnostics`), and universal-passcode `AI PRO` security
- **Chess Engine**: Stockfish 19 NNUE (`stockfish` server-side + `/public/stockfish/` WebAssembly worker)

---

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and set your keys from **Supabase Project Settings → API** (`sawghziqrnrzeaylpykg`):
   ```env
   VITE_SUPABASE_URL="https://sawghziqrnrzeaylpykg.supabase.co"
   VITE_SUPABASE_PUBLISHABLE_KEY="sb_publishable_YOUR_PUBLISHABLE_KEY"
   SUPABASE_URL="https://sawghziqrnrzeaylpykg.supabase.co"
   SUPABASE_SECRET_KEY="sb_secret_YOUR_SECRET_KEY"
   AI_PRO_ACCESS_PASSCODE="your-strong-passcode"
   AI_PRO_SESSION_SECRET="random-64-char-hex-secret"
   GEMINI_API_KEY="optional-gemini-key"
   CRON_SECRET="optional-timeout-sweep-secret"
   # Use http://localhost:3000 in local .env, and https://royalchesszenn.netlify.app in Netlify production
   APP_URL="http://localhost:3000"
   ```
3. Run the development server (port `3000`):
   ```bash
   npm run dev
   ```

---

## Supabase Production Checklist (`sawghziqrnrzeaylpykg`)

> Migrations `001`–`004` are installed in production. **Do not drop, truncate, or re-run `001`–`004`.** Forward-only Migration `005` adds `'auto'` to `user_preferences.graphics_quality` while keeping `ensure_player_bootstrap` and `extensions.gen_random_bytes` intact.

1. Verify **Database → Replication** (`supabase_realtime`) includes all 10 tables:
   - `games`, `game_moves`, `game_messages`, `game_rooms`, `room_members`, `friend_requests`, `friendships`, `game_invitations`, `notifications`, `matchmaking_queue`
2. Verify **Settings → Platform Diagnostics** in-app after signing in (reports live DB reachability, Migration `004` RPCs, `royal-chess-media` bucket, and server Stockfish binary readiness without exposing secrets).

---

## Google Cloud OAuth Configuration

1. In **Google Cloud Console → APIs & Services → Credentials**, create an **OAuth 2.0 Client ID (Web application)**:
   - **Authorized JavaScript origins**:
     - `https://royalchesszenn.netlify.app`
     - `http://localhost:3000` (local development only)
   - **Authorized redirect URIs**:
     - `https://sawghziqrnrzeaylpykg.supabase.co/auth/v1/callback`
2. In **Supabase → Authentication → Sign In / Providers → Google**, paste your Client ID and Client Secret and save.
3. In **Supabase → Authentication → URL Configuration**:
   - **Site URL**: `https://royalchesszenn.netlify.app`
   - **Redirect URLs**:
     - `https://royalchesszenn.netlify.app/**`
     - `http://localhost:3000/**` (local development only)

---

## GitHub (`ROYAL-CHESS`) & Netlify Deployment

1. Keep `.env` untracked (covered by `.gitignore`); commit only `.env.example`.
2. Push to `ROYAL-CHESS` on GitHub:
   ```bash
   git status
   git add .
   git commit -m "feat: ROYAL CHESS V9.0 ultra performance optimization and latency reduction"
   git push origin main
   ```
3. In **Netlify → Add new site → Import an existing project** (`ROYAL-CHESS`):
   - **Build command**: `npm run build`
   - **Publish directory**: `dist`
   - **Functions directory**: `netlify/functions`
4. Add environment variables in **Site Configuration → Environment variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_URL`
   - `SUPABASE_SECRET_KEY`
   - `AI_PRO_ACCESS_PASSCODE`
   - `AI_PRO_SESSION_SECRET`
   - `APP_URL` (`https://royalchesszenn.netlify.app`)
   - `GEMINI_API_KEY` (optional, required for Cloud AI Vision photo scan)
   - `CRON_SECRET` (optional)

---

## Production Secret Rotation Checklist

Before launch or if any credential was ever shared outside private environment stores:
1. Rotate `SUPABASE_SECRET_KEY` in **Supabase → Project Settings → API** and update Netlify env vars.
2. Rotate **Google OAuth Client Secret** in **Google Cloud Console** and update **Supabase → Auth → Providers → Google**.
3. Set fresh `AI_PRO_ACCESS_PASSCODE` and `AI_PRO_SESSION_SECRET` (64+ hex chars) in Netlify so legacy bootstrap passcodes cannot be used.
4. Rotate `GEMINI_API_KEY` in Google AI Studio if previously pasted into local chats or screenshots.

---

## Testing & Verification

```bash
npm test
npm run lint
npm run build
```
