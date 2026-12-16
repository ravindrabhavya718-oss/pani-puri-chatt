import { Clock, QrCode, Sparkles } from 'lucide-react';

interface GoogleSignInGateProps {
  pendingQr: string | null;
  isSupabaseLive: boolean;
  signingIn: boolean;
  onGoogleSignIn: () => void;
  onPreviewAnimation: () => void;
}

export function GoogleSignInGate({
  pendingQr,
  isSupabaseLive,
  signingIn,
  onGoogleSignIn,
  onPreviewAnimation,
}: GoogleSignInGateProps) {
  return (
    <main className="auth-shell">
      <article className="auth-card">
        <div className="auth-artwork-col">
          <img
            src={`${import.meta.env.BASE_URL}assets/ghibli/scene-1-stall.jpg`}
            alt="Warm Studio Ghibli illustration of Chatori Gali Pani Puri and Chaat stall at dusk"
            width={1200}
            height={900}
            fetchPriority="high"
            className="auth-hero-img"
          />
          <div className="auth-artwork-overlay">
            <span className="pill-mint">
              <Sparkles size={14} aria-hidden="true" />
              Fresh Mint Pani · Crisp Puris
            </span>
            <p className="auth-artwork-quote">
              “Every plate stamped fresh. Visit within 10 days to keep your rolling puri
              passport alive!”
            </p>
          </div>
        </div>

        <div className="auth-body-col">
          {pendingQr && (
            <div className="alert-banner is-success" role="status">
              <QrCode size={18} aria-hidden="true" />
              <div>
                <strong>QR Code Detected ({pendingQr})!</strong> Sign in with Google below
                to verify your identity and claim your stamp.
              </div>
            </div>
          )}

          <p className="eyebrow-spice">Chatori Gali · Digital Chaat Club</p>
          <h1 className="auth-heading">
            Collect Crispy Pani Puri Stamps &amp; Earn Free Chaat
          </h1>
          <p className="auth-lead">
            Scan the stall QR code on every visit. Each earned stamp stays valid for{' '}
            <strong>10 days</strong> — collect 10 active stamps to unlock a complimentary
            plate of special pani puri or dahi chaat!
          </p>

          <ul className="auth-perks">
            <li>
              <QrCode size={17} aria-hidden="true" />
              <span>Instant QR verification tied securely to your Google account</span>
            </li>
            <li>
              <Clock size={17} aria-hidden="true" />
              <span>
                Transparent 10-day rolling expiration countdown on every single stamp
              </span>
            </li>
            <li>
              <Sparkles size={17} aria-hidden="true" />
              <span>Hand-crafted Ghibli-style stall prep story on every scan</span>
            </li>
          </ul>

          <div className="auth-cta-stack">
            <button
              type="button"
              className="btn-google-oauth"
              disabled={signingIn}
              onClick={onGoogleSignIn}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>
                {signingIn ? 'Connecting to Google...' : 'Continue with Google'}
              </span>
            </button>

            <button
              type="button"
              className="btn-secondary-cream"
              onClick={onPreviewAnimation}
            >
              Preview Ghibli Stall Intro
            </button>
          </div>

          <p className="auth-mode-note">
            {isSupabaseLive
              ? 'Connected to live Supabase OAuth & PostgreSQL backend.'
              : 'Interactive Self-Hosted Preview Mode (add VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY in .env.local for live Google OAuth).'}
          </p>
        </div>
      </article>
    </main>
  );
}
