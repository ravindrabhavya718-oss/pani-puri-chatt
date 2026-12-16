import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HashRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { LogOut, RotateCcw, Sparkles } from 'lucide-react';
import { GhibliIntroOverlay } from './components/GhibliIntroOverlay';
import { GoogleSignInGate } from './components/GoogleSignInGate';
import { LoyaltyCard } from './components/LoyaltyCard';
import { QrScannerDialog } from './components/QrScannerDialog';
import { VendorConsole } from './components/VendorConsole';
import {
  consumePendingQrCode,
  clearPendingProfileName,
  extractQrCodeFromScanInput,
  fetchLoyaltyCard,
  getAuthSession,
  readPendingProfileName,
  requestStampClaim,
  resetDemoEnvironment,
  savePendingQrCode,
  savePendingProfileName,
  saveProfileName,
  signInWithGoogle,
  signOutUser,
} from './lib/loyaltyService';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { LoyaltyCardPayload } from './types/loyalty';

type Toast = { kind: 'success' | 'error'; text: string };

export function App() {
  return (
    <HashRouter>
      <LoyaltyApp />
    </HashRouter>
  );
}

function LoyaltyApp() {
  const location = useLocation();
  const navigate = useNavigate();
  const [initializing, setInitializing] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [vendorLoginIntent, setVendorLoginIntent] = useState(false);
  const [savingName, setSavingName] = useState(false);
  const [card, setCard] = useState<LoyaltyCardPayload | null>(null);
  const [pendingQr, setPendingQr] = useState<string | null>(null);
  const [registrationName, setRegistrationName] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [showGhibliIntro, setShowGhibliIntro] = useState(false);
  const [introQrLabel, setIntroQrLabel] = useState<string | null>(null);
  const [justStampedId, setJustStampedId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const knownStampIds = useRef<Set<string> | null>(null);
  const authenticatedCardLoadRef = useRef<Promise<LoyaltyCardPayload> | null>(null);
  const initialQueryParamsRef = useRef(
    new URLSearchParams(window.location.search),
  );
  const isVendorRoute = location.pathname === '/vendor';
  const canAccessVendor =
    card?.profile?.role === 'vendor' || card?.profile?.role === 'admin';
  const profileNameMissing = !card?.profile?.full_name?.trim();

  const loadCard = useCallback(async () => {
    const payload = await fetchLoyaltyCard();
    const knownIds = knownStampIds.current;
    if (knownIds) {
      const newStamp = payload.active_stamps.find((stamp) => !knownIds.has(stamp.id));
      if (newStamp) {
        setJustStampedId(newStamp.id);
        setIntroQrLabel('Purchase verified');
        setShowGhibliIntro(true);
        setToast({ kind: 'success', text: 'Purchase confirmed! Your stamp is ready.' });
      }
    }
    knownStampIds.current = new Set(payload.active_stamps.map((stamp) => stamp.id));
    setCard(payload);
    return payload;
  }, []);

  const loadAuthenticatedCard = useCallback(async () => {
    if (authenticatedCardLoadRef.current) {
      return authenticatedCardLoadRef.current;
    }

    const request = (async () => {
      let payload = await loadCard();
      const enteredName = readPendingProfileName();
      if (payload.profile?.full_name?.trim()) {
        clearPendingProfileName();
        return payload;
      }
      if (!enteredName) return payload;

      await saveProfileName(enteredName);
      payload = await loadCard();
      clearPendingProfileName();
      return payload;
    })();
    authenticatedCardLoadRef.current = request;

    try {
      return await request;
    } finally {
      if (authenticatedCardLoadRef.current === request) {
        authenticatedCardLoadRef.current = null;
      }
    }
  }, [loadCard]);

  const handleIntroComplete = useCallback(() => {
    setShowGhibliIntro(false);
  }, []);

  const processQrScan = useCallback(
    async (rawCode: string) => {
      const cleanCode = extractQrCodeFromScanInput(rawCode);
      if (!cleanCode) return;

      setScanning(true);
      setToast(null);
      try {
        const currentCard = await fetchLoyaltyCard();
        setCard(currentCard);
        if (!currentCard.profile?.full_name?.trim()) {
          savePendingQrCode(cleanCode);
          setPendingQr(cleanCode);
          setToast({
            kind: 'success',
            text: 'Save your name to finish your profile. Your purchase request has not been sent yet.',
          });
          return;
        }

        const request = await requestStampClaim(cleanCode);
        const updated = await fetchLoyaltyCard();
        knownStampIds.current = new Set(updated.active_stamps.map((stamp) => stamp.id));
        setCard(updated);
        setScannerOpen(false);
        setPendingQr(null);
        setToast({
          kind: 'success',
          text:
            request.status === 'pending'
              ? 'Purchase request sent. Your stamp appears after the vendor confirms your purchase.'
              : `This request is ${request.status}. Check your loyalty card for details.`,
        });
      } catch (err) {
        setToast({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Unable to submit purchase request.',
        });
      } finally {
        setScanning(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (isVendorLoginState(location.state)) {
      setVendorLoginIntent(true);
      navigate('/', { replace: true, state: null });
      return;
    }
    if (isVendorDeniedState(location.state)) {
      setToast({
        kind: 'error',
        text: 'This Google account is not authorized for the vendor dashboard.',
      });
      navigate('/', { replace: true, state: null });
    }
  }, [location.state, navigate]);

  useEffect(() => {
    const params = initialQueryParamsRef.current;
    const urlQr = params.get('qr');
    const returnToVendor = params.get('next') === 'vendor';
    const isOAuthCallback = params.has('code');
    if (urlQr) {
      savePendingQrCode(urlQr);
      setPendingQr(urlQr);
    }
    if (returnToVendor) setVendorLoginIntent(true);
    if (urlQr || returnToVendor) {
      const cleaned = new URL(window.location.href);
      cleaned.searchParams.delete('qr');
      cleaned.searchParams.delete('next');
      window.history.replaceState(window.history.state, '', cleaned.toString());
    }

    let active = true;
    const bootstrap = async () => {
      try {
        const savedRegistrationName = readPendingProfileName();
        if (savedRegistrationName) setRegistrationName(savedRegistrationName);
        const session = await getAuthSession();
        if (session && active) {
          setSignedIn(true);
          await loadAuthenticatedCard();
          const storedQr = consumePendingQrCode();
          if (storedQr) await processQrScan(storedQr);
        } else if (active && urlQr && !isOAuthCallback) {
          setShowGhibliIntro(true);
        }
      } catch (err) {
        if (active) {
          setToast({
            kind: 'error',
            text: err instanceof Error ? err.message : 'Failed to initialize session.',
          });
          if (urlQr && !isOAuthCallback) setShowGhibliIntro(true);
        }
      } finally {
        if (active) setInitializing(false);
      }
    };

    void bootstrap();
    if (!isSupabaseConfigured || !supabase) {
      return () => {
        active = false;
      };
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session) {
        knownStampIds.current = null;
        setSignedIn(false);
        setCard(null);
        return;
      }

      setSignedIn(true);
      void (async () => {
        try {
          await loadAuthenticatedCard();
          const storedQr = consumePendingQrCode();
          if (storedQr) await processQrScan(storedQr);
        } catch (err) {
          setToast({
            kind: 'error',
            text: err instanceof Error ? err.message : 'Failed to load your account.',
          });
        }
      })();
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [loadAuthenticatedCard, processQrScan]);

  useEffect(() => {
    if (!signedIn || !card || location.pathname !== '/') return;
    const timer = window.setInterval(() => {
      void loadCard().catch((err: unknown) => {
        setToast({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Unable to refresh your loyalty card.',
        });
      });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [card, loadCard, location.pathname, signedIn]);

  useEffect(() => {
    if (!signedIn || !card || !vendorLoginIntent) return;

    setVendorLoginIntent(false);
    if (card.profile?.role === 'vendor' || card.profile?.role === 'admin') {
      navigate('/vendor', { replace: true, state: null });
      return;
    }

    navigate('/', { replace: true, state: null });
    setToast({
      kind: 'error',
      text: 'This Google account is not authorized for the vendor dashboard.',
    });
  }, [card, navigate, signedIn, vendorLoginIntent]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setToast(null);
    try {
      savePendingProfileName(pendingQr ? registrationName : '');
      await signInWithGoogle(pendingQr, vendorLoginIntent);
      if (!isSupabaseConfigured) {
        setSignedIn(true);
        await loadCard();
      }
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Google Sign-In failed.',
      });
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      knownStampIds.current = null;
      clearPendingProfileName();
      setSignedIn(false);
      setCard(null);
      setPendingQr(null);
      navigate('/', { replace: true });
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to sign out.',
      });
    }
  };

  const handleSaveName = async (fullName: string) => {
    setSavingName(true);
    setToast(null);
    try {
      await saveProfileName(fullName);
      await loadCard();
      clearPendingProfileName();
      setToast({ kind: 'success', text: 'Your customer profile has been saved.' });
      const storedQr = consumePendingQrCode();
      if (storedQr) await processQrScan(storedQr);
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to save your name.',
      });
    } finally {
      setSavingName(false);
    }
  };

  const handleVendorAccess = () => {
    if (signedIn && canAccessVendor) {
      navigate('/vendor');
      return;
    }
    if (signedIn) {
      setToast({
        kind: 'error',
        text: 'This Google account is not authorized for the vendor dashboard.',
      });
      return;
    }

    setVendorLoginIntent(true);
    navigate('/vendor');
  };

  if (initializing) {
    return (
      <div className="app-shell">
        <GhibliIntroOverlay
          visible={showGhibliIntro}
          scannedCode={null}
          onComplete={handleIntroComplete}
        />
        <div
          className="app-content"
          aria-hidden={showGhibliIntro}
          inert={showGhibliIntro}
        >
          <div className="loading-screen" role="status">
            <span className="loading-puri-dot" aria-hidden="true" />
            <p>Preparing your Chatori Gali loyalty card...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <GhibliIntroOverlay
        visible={showGhibliIntro}
        scannedCode={introQrLabel}
        onComplete={handleIntroComplete}
      />

      <div
        className="app-content"
        aria-hidden={showGhibliIntro}
        inert={showGhibliIntro}
      >
      <header className="top-nav">
        <div className="brand-group">
          <span className="brand-emblem" aria-hidden="true">
            <Sparkles size={18} />
          </span>
          <div>
            <span className="brand-name">Chatori Gali</span>
            <span className="brand-tag">Pani Puri &amp; Chaat Loyalty</span>
          </div>
          <span className={`env-badge ${isSupabaseConfigured ? 'is-live' : 'is-demo'}`}>
            {isSupabaseConfigured ? 'Supabase Live' : 'Local Preview'}
          </span>
        </div>

        {signedIn && card && (
          <div className="nav-actions">
            {!isVendorRoute && canAccessVendor && (
              <Link className="nav-tab" to="/vendor">
                Vendor Dashboard
              </Link>
            )}
            {isVendorRoute && canAccessVendor && (
              <Link className="nav-tab" to="/">
                Customer Card
              </Link>
            )}
            <div className="user-chip">
              {card.profile?.avatar_url ? (
                <img
                  src={card.profile.avatar_url}
                  alt=""
                  width={28}
                  height={28}
                  className="user-avatar"
                />
              ) : (
                <span className="user-avatar-fallback" aria-hidden="true">
                  {(card.profile?.full_name ?? 'C').slice(0, 1).toUpperCase()}
                </span>
              )}
              <span className="user-name">
                {card.profile?.full_name ?? card.profile?.email ?? 'Customer'}
              </span>
            </div>

            {!isSupabaseConfigured && (
              <button
                type="button"
                className="icon-action-btn"
                title="Reset local preview"
                aria-label="Reset local preview"
                onClick={() => {
                  resetDemoEnvironment();
                  window.location.reload();
                }}
              >
                <RotateCcw size={16} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="icon-action-btn"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => void handleSignOut()}
            >
              <LogOut size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      {toast && (
        <div className="toast-wrap">
          <div
            className={`alert-banner ${toast.kind === 'error' ? 'is-critical' : 'is-success'}`}
            role={toast.kind === 'error' ? 'alert' : 'status'}
          >
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      <Routes>
        <Route
          path="/"
          element={
            !signedIn || !card ? (
              <GoogleSignInGate
                pendingQr={pendingQr}
                isSupabaseLive={isSupabaseConfigured}
                signingIn={signingIn}
                vendorLogin={vendorLoginIntent}
                welcomeIntroVisible={showGhibliIntro}
                registrationName={registrationName}
                onGoogleSignIn={() => void handleGoogleSignIn()}
                onVendorAccess={handleVendorAccess}
                onRegistrationNameChange={setRegistrationName}
                onPreviewAnimation={() => {
                  setIntroQrLabel(null);
                  setShowGhibliIntro(true);
                }}
              />
            ) : (
              <main className="main-container">
                {profileNameMissing ? (
                  <ProfileNameForm saving={savingName} onSave={handleSaveName} />
                ) : (
                  <LoyaltyCard
                    card={card}
                    justStampedId={justStampedId}
                    onOpenScanner={() => setScannerOpen(true)}
                    onReplayIntro={() => {
                      setIntroQrLabel('Chatori Gali');
                      setShowGhibliIntro(true);
                    }}
                    scanning={scanning}
                    isLive={isSupabaseConfigured}
                  />
                )}
              </main>
            )
          }
        />
        <Route
          path="/vendor"
          element={
            !signedIn ? (
              <Navigate to="/" replace state={{ vendorLogin: true }} />
            ) : !canAccessVendor ? (
              <Navigate to="/" replace state={{ vendorDenied: true }} />
            ) : (
              <main className="main-container">
                <VendorConsole
                  onCardUpdated={async () => {
                    await loadCard();
                  }}
                />
              </main>
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      <QrScannerDialog
        open={scannerOpen && location.pathname === '/'}
        scanning={scanning}
        onClose={() => setScannerOpen(false)}
        onScanCode={processQrScan}
      />

      <footer className="stall-footer">
        <p>
          Customer loyalty · Five stamps earn one reward · Each stamp expires after{' '}
          <strong>10 days</strong> · Purchase approval required
        </p>
      </footer>
      </div>
    </div>
  );
}

function ProfileNameForm({
  saving,
  onSave,
}: {
  saving: boolean;
  onSave: (fullName: string) => Promise<void>;
}) {
  const [fullName, setFullName] = useState('');

  return (
    <section className="profile-name-card panel-card" aria-labelledby="profile-name-heading">
      <span className="pill-mint">Welcome to Chatori Gali</span>
      <h1 id="profile-name-heading" className="card-title">
        What should we call you?
      </h1>
      <p className="card-subtitle">
        Add your name to finish setting up your personal five-stamp loyalty card.
      </p>
      <form
        className="profile-name-form"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave(fullName.trim());
        }}
      >
        <label htmlFor="customer-name" className="input-label">
          Your name
        </label>
        <input
          id="customer-name"
          type="text"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          minLength={2}
          maxLength={80}
          autoComplete="name"
          required
        />
        <button type="submit" className="btn-primary-chaat" disabled={saving}>
          {saving ? 'Saving profile...' : 'Create my loyalty card'}
        </button>
      </form>
    </section>
  );
}

function isVendorLoginState(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'vendorLogin' in state &&
    state.vendorLogin === true
  );
}

function isVendorDeniedState(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'vendorDenied' in state &&
    state.vendorDenied === true
  );
}

export default App;
