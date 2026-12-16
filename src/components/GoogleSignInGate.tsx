import { useEffect, useRef } from 'react';
import { Clock, QrCode, Sparkles, Store } from 'lucide-react';

interface GoogleSignInGateProps {
  pendingQr: string | null;
  isSupabaseLive: boolean;
  signingIn: boolean;
  vendorLogin: boolean;
  welcomeIntroVisible: boolean;
  registrationName: string;
  onGoogleSignIn: () => void;
  onVendorAccess: () => void;
  onRegistrationNameChange: (name: string) => void;
  onPreviewAnimation: () => void;
}

export function GoogleSignInGate({
  pendingQr,
  isSupabaseLive,
  signingIn,
  vendorLogin,
  welcomeIntroVisible,
  registrationName,
  onGoogleSignIn,
  onVendorAccess,
  onRegistrationNameChange,
  onPreviewAnimation,
}: GoogleSignInGateProps) {
  const registrationNameInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (pendingQr && !welcomeIntroVisible) {
      registrationNameInput.current?.focus();
    }
  }, [pendingQr, welcomeIntroVisible]);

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
              Chatori Gali · Fresh Mint Pani &amp; Crisp Puris
            </span>
            <p className="auth-artwork-quote">
              “A little crunch, a little mint, and a warm welcome back every time.”
            </p>
          </div>
        </div>

        <div className="auth-body-col">
          {vendorLogin && (
            <div className="alert-banner is-warning" role="status">
              <Store size={18} aria-hidden="true" />
              <div>
                <strong>Vendor sign-in selected.</strong> Only accounts provisioned by a
                Supabase administrator can open the dashboard.
              </div>
            </div>
          )}

          {pendingQr && (
            <div className="alert-banner is-success" role="status">
              <QrCode size={18} aria-hidden="true" />
              <div>
                <strong>QR Code Detected ({pendingQr})!</strong> Sign in with Google below
                to open your customer card and request purchase verification.
              </div>
            </div>
          )}

          <p className="eyebrow-spice">Chatori Gali · Digital Chaat Club</p>
          <h1 className="auth-heading">
            Welcome to Chatori Gali
          </h1>
          <p className="auth-lead">
            Enjoy your pani puri and chaat, then scan the counter QR to request a stamp.
            The stall team confirms each purchase. Collect <strong>five active stamps</strong>{' '}
            for a complimentary plate; each stamp is valid for <strong>10 days</strong>.
          </p>

          {pendingQr && (
            <div className="qr-registration-name">
              <label htmlFor="registration-name" className="input-label">
                Full name
              </label>
              <input
                id="registration-name"
                ref={registrationNameInput}
                type="text"
                value={registrationName}
                onChange={(event) => onRegistrationNameChange(event.target.value)}
                maxLength={80}
                autoComplete="name"
                placeholder="Enter your name for your loyalty card"
              />
              <small>
                New here? Add your name before continuing. Returning customers can leave
                this blank and their existing card will open.
              </small>
            </div>
          )}

          <ul className="auth-perks">
            <li>
              <QrCode size={17} aria-hidden="true" />
              <span>Your personal card is tied securely to your Google account</span>
            </li>
            <li>
              <Clock size={17} aria-hidden="true" />
              <span>
                A clear 10-day expiry countdown for every individual stamp
              </span>
            </li>
            <li>
              <Sparkles size={17} aria-hidden="true" />
              <span>Vendor confirmation prevents QR scans alone from issuing stamps</span>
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

          <div className="vendor-entry-link">
            <span>Stall owner or authorized staff?</span>
            <button
              type="button"
              className="vendor-access-link"
              onClick={onVendorAccess}
            >
              <Store size={16} aria-hidden="true" />
              {vendorLogin ? 'Continue to vendor sign-in' : 'Vendor / Admin dashboard sign-in'}
            </button>
            <small>
              Dashboard access is restricted to Google accounts with admin-managed
              Supabase app metadata.
            </small>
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
