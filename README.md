# Chatori Gali — QR Loyalty Stamp System

A QR-based digital loyalty stamp system for a local **Pani Puri & Chaat** stall, built with **React + Vite** and **Supabase** (PostgreSQL, Row-Level Security, Google OAuth, PL/pgSQL RPCs, `pg_cron` + Edge Function). The frontend is hosted on free GitHub Pages; Supabase provides the live database and authentication.

## Live Site

The app is hosted at <https://ravindrabhavya718-oss.github.io/pani-puri-chatt/>.

GitHub Pages builds the production frontend through `.github/workflows/deploy.yml`. The production build requires `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to be configured as GitHub Actions repository secrets. Without them the app cannot connect to the live Supabase backend, so the workflow intentionally stops rather than publishing a demo build.

To enable the live backend:

1. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase project's API settings. Optionally add the `VITE_STALL_NAME` repository variable.
2. Apply the database migrations to the production Supabase project:
   ```bash
   npx supabase link --project-ref your-project-ref
   npx supabase db push
   ```
3. In Supabase **Authentication → URL Configuration**, set the Site URL to the live site above and add it to the redirect URL allowlist.
4. Configure Google as an auth provider in Supabase. Keep the Google client secret in Supabase; never put it in the frontend or GitHub Pages build.
5. Push to `main` or run **Actions → Deploy to GitHub Pages → Run workflow**. The site switches to live Supabase mode after that deployment completes.

Keep `.env.local` private and untracked. The `.env.example` file contains placeholders only.

## Features Implemented

1. **Google OAuth & Supabase Backend**
   - `Continue with Google` registration/login via `supabase.auth.signInWithOAuth({ provider: 'google' })`.
   - Automatic `profiles` row creation via the `handle_new_user()` trigger on `auth.users`.
   - Preserves scanned `?qr=CODE` URL parameters across the Google OAuth redirect so customers automatically receive their stamp after signing in.
   - Includes a zero-config **Local Demo Mode** when `.env.local` is not set, so you can test the full scan, Ghibli animation, and 10-day expiration deduction immediately.

2. **Rolling 10-Day Stamp Validity & Expiration Engine**
   - Every issued stamp stores `issued_at` and `expires_at = issued_at + 10 days` in `public.stamps`.
   - **On-scan & on-read timestamp verification**: Both `get_loyalty_card()` and `claim_stamp(p_qr_code)` call `expire_stale_stamps(auth.uid())` first, automatically marking any stamp older than 10 days as `expired` and writing a `-1` deduction entry into `public.stamp_events`.
   - **Scheduled cron sweep**: `supabase/migrations/20261216000002_cron_expiration.sql` schedules an hourly `pg_cron` job (`0 * * * *`) calling `public.expire_all_stale_stamps()`. For hosts without `pg_cron`, `supabase/functions/expire-stamps/index.ts` provides a ready-to-schedule Edge Function.

3. **Studio Ghibli Intro Animation & Loyalty Card UI**
   - Plays a 3-scene Studio Ghibli-style animated sequence (warm dusk stall arrival → ladling emerald mint pani into golden puris → serving freshly plated chaat across the counter) whenever a customer scans a QR code before revealing their updated digital passport.
   - Displays a 10-puri tray with per-stamp countdowns (`8d 21h left`, `2d 22h left`, `18h left`), color-coded urgency bars, active/expired/redeemed counters, and a `PURI-XXXXXX` reward voucher generator once 10 active stamps are collected.

4. **Self-Hosted Vendor & QR Console**
   - Unlocked with the stall PIN (`1947` by default, stored salted with `pgcrypto` in `stall_settings.vendor_pin_hash`).
   - Generates one reusable, printable permanent counter QR placard with the deployed app path embedded; each customer can claim a stamp once every 6 hours.
   - Includes one-click test buttons to seed an 11-day-old stamp (immediate deduction) or 9-day-old stamp (urgency warning).

---

## Quick Start (Local Development & Self-Hosting)

### 1. Run the Frontend Immediately (Demo Mode)
```bash
npm install
npm run dev
```

### 2. Connect Self-Hosted / Local Supabase + Google OAuth
1. Start Supabase locally (requires Docker Desktop):
   ```bash
   npx supabase start
   ```
   This applies `supabase/migrations/*.sql` and seeds `CHATORI-COUNTER-01` from `supabase/seed.sql`.
2. Copy `.env.example` to `.env.local` and fill in your Supabase URL, anon key, and Google OAuth Client ID & Secret (configured in Google Cloud Console with redirect URI `http://127.0.0.1:54321/auth/v1/callback` or your self-hosted Supabase `/auth/v1/callback`).
3. Deploy the optional scheduled Edge Function if not using `pg_cron`:
   ```bash
   npx supabase functions deploy expire-stamps
   ```
4. Build & serve via Docker/Nginx for self-hosting:
   ```bash
   docker build --build-arg VITE_SUPABASE_URL=https://your-supabase-host --build-arg VITE_SUPABASE_ANON_KEY=your-key -t chatori-loyalty .
   docker run -p 8080:80 chatori-loyalty
   ```
