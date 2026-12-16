import { useCallback, useEffect, useState } from 'react';
import {
  LogOut,
  QrCode,
  RotateCcw,
  Shield,
  Sparkles,
  Store,
} from 'lucide-react';
import { GhibliIntroOverlay } from './components/GhibliIntroOverlay';
import { GoogleSignInGate } from './components/GoogleSignInGate';
import { LoyaltyCard } from './components/LoyaltyCard';
import { QrScannerDialog } from './components/QrScannerDialog';
import { VendorConsole } from './components/VendorConsole';
import {
  claimStampFromQr,
  consumePendingQrCode,
  extractQrCodeFromScanInput,
  fetchLoyaltyCard,
  getAuthSession,
  redeemRewardVoucher,
  resetDemoEnvironment,
  savePendingQrCode,
  signInWithGoogle,
  signOutUser,
} from './lib/loyaltyService';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { LoyaltyCardPayload } from './types/loyalty';

type AppTab = 'card' | 'vendor';

export function App() {
  const [initializing, setInitializing] = useState(true);
  const [signedIn, setSignedIn] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [card, setCard] = useState<LoyaltyCardPayload | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('card');
  const [pendingQr, setPendingQr] = useState<string | null>(null);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [redeeming, setRedeeming] = useState(false);

  const [showGhibliIntro, setShowGhibliIntro] = useState(false);
  const [introQrLabel, setIntroQrLabel] = useState<string | null>(null);
  const [justStampedId, setJustStampedId] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadCard = useCallback(async () => {
    const payload = await fetchLoyaltyCard();
    setCard(payload);
    return payload;
  }, []);

  const processQrScan = useCallback(
    async (rawCode: string, playIntro = true) => {
      const cleanCode = extractQrCodeFromScanInput(rawCode);
      if (!cleanCode) return;

      setScanning(true);
      setToast(null);
      try {
        const updated = await claimStampFromQr(cleanCode);
        setCard(updated);
        setScannerOpen(false);
        setActiveTab('card');
        setJustStampedId(updated.new_stamp?.id ?? null);

        if (playIntro) {
          setIntroQrLabel(cleanCode);
          setShowGhibliIntro(true);
        }

        setToast({
          kind: 'success',
          text:
            updated.expired_on_check && updated.expired_on_check > 0
              ? `Stamp recorded! (${updated.expired_on_check} expired 10-day stamp(s) were deducted on check.)`
              : 'Fresh stamp recorded! Valid for 10 days.',
        });
      } catch (err) {
        setToast({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Unable to verify QR code.',
        });
      } finally {
        setScanning(false);
      }
    },
    [],
  );

  // Detect ?qr=CODE from QR camera scan URL and sync auth session
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlQr = params.get('qr');
    if (urlQr) {
      savePendingQrCode(urlQr);
      setPendingQr(urlQr);
      // Clean ?qr= from address bar while keeping state
      const cleaned = new URL(window.location.href);
      cleaned.searchParams.delete('qr');
      window.history.replaceState({}, '', cleaned.toString());
    }

    async function bootstrap() {
      try {
        const session = await getAuthSession();
        if (session) {
          setSignedIn(true);
          const storedQr = consumePendingQrCode();
          if (storedQr) {
            setPendingQr(null);
            await processQrScan(storedQr, true);
          } else {
            await loadCard();
          }
        }
      } catch (err) {
        setToast({
          kind: 'error',
          text: err instanceof Error ? err.message : 'Failed to initialize session.',
        });
      } finally {
        setInitializing(false);
      }
    }

    bootstrap();

    if (!isSupabaseConfigured || !supabase) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (session) {
        setSignedIn(true);
        const storedQr = consumePendingQrCode();
        if (storedQr) {
          setPendingQr(null);
          await processQrScan(storedQr, true);
        } else {
          await loadCard();
        }
      } else {
        setSignedIn(false);
        setCard(null);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadCard, processQrScan]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setToast(null);
    try {
      await signInWithGoogle(pendingQr);
      if (!isSupabaseConfigured) {
        setSignedIn(true);
        const storedQr = consumePendingQrCode();
        if (storedQr) {
          setPendingQr(null);
          await processQrScan(storedQr, true);
        } else {
          await loadCard();
        }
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
    await signOutUser();
    setSignedIn(false);
    setCard(null);
    setActiveTab('card');
  };

  const handleRedeem = async () => {
    setRedeeming(true);
    setToast(null);
    try {
      const updated = await redeemRewardVoucher();
      setCard(updated);
      setToast({
        kind: 'success',
        text: updated.new_voucher
          ? `Reward unlocked! Show code ${updated.new_voucher.voucher_code} at the stall.`
          : 'Reward voucher created!',
      });
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not redeem reward.',
      });
    } finally {
      setRedeeming(false);
    }
  };

  if (initializing) {
    return (
      <div className="loading-screen" role="status">
        <span className="loading-puri-dot" aria-hidden="true" />
        <p>Preparing fresh mint pani &amp; checking stamp expirations...</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <GhibliIntroOverlay
        visible={showGhibliIntro}
        scannedCode={introQrLabel}
        onComplete={() => setShowGhibliIntro(false)}
      />

      {/* Top Stall Bar */}
      <header className="top-nav">
        <div className="brand-group">
          <span className="brand-emblem" aria-hidden="true">
            <Sparkles size={18} />
          </span>
          <div>
            <span className="brand-name">Chatori Gali</span>
            <span className="brand-tag">Pani Puri &amp; Chaat Loyalty</span>
          </div>
          <span
            className={`env-badge ${isSupabaseConfigured ? 'is-live' : 'is-demo'}`}
          >
            {isSupabaseConfigured ? 'Supabase Live' : 'Local Demo Mode'}
          </span>
        </div>

        {signedIn && card && (
          <nav className="nav-actions" aria-label="Primary navigation">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'card' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('card')}
            >
              <QrCode size={16} aria-hidden="true" />
              My Stamp Card
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'vendor' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('vendor')}
            >
              <Store size={16} aria-hidden="true" />
              Vendor Console
            </button>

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
                {card.profile?.full_name ?? card.profile?.email ?? 'Guest'}
              </span>
              {card.profile?.role === 'vendor' && (
                <Shield size={14} className="vendor-shield" aria-label="Vendor" />
              )}
            </div>

            {!isSupabaseConfigured && (
              <button
                type="button"
                className="icon-action-btn"
                title="Reset local demo data"
                aria-label="Reset local demo data"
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
              onClick={handleSignOut}
            >
              <LogOut size={16} aria-hidden="true" />
            </button>
          </nav>
        )}
      </header>

      {toast && (
        <div className="toast-wrap">
          <div
            className={`alert-banner ${toast.kind === 'error' ? 'is-critical' : 'is-success'}`}
            role="status"
          >
            <span>{toast.text}</span>
          </div>
        </div>
      )}

      {!signedIn || !card ? (
        <GoogleSignInGate
          pendingQr={pendingQr}
          isSupabaseLive={isSupabaseConfigured}
          signingIn={signingIn}
          onGoogleSignIn={handleGoogleSignIn}
          onPreviewAnimation={() => {
            setIntroQrLabel(null);
            setShowGhibliIntro(true);
          }}
        />
      ) : (
        <main className="main-container">
          {activeTab === 'card' ? (
            <LoyaltyCard
              card={card}
              justStampedId={justStampedId}
              redeeming={redeeming}
              onRedeem={handleRedeem}
              onOpenScanner={() => setScannerOpen(true)}
              onReplayIntro={() => {
                setIntroQrLabel('CHATORI-COUNTER-01');
                setShowGhibliIntro(true);
              }}
            />
          ) : (
            <VendorConsole
              isVendor={
                card.profile?.role === 'vendor' || card.profile?.role === 'admin'
              }
              onVendorUnlocked={async () => {
                await loadCard();
                setToast({
                  kind: 'success',
                  text: 'Vendor Console unlocked!',
                });
              }}
              onCardUpdated={async () => {
                await loadCard();
              }}
              onSimulateScanUrl={(code) => processQrScan(code, true)}
            />
          )}
        </main>
      )}

      <QrScannerDialog
        open={scannerOpen}
        scanning={scanning}
        onClose={() => setScannerOpen(false)}
        onScanCode={(code) => processQrScan(code, true)}
      />

      <footer className="stall-footer">
        <p>
          Self-Hosted Pani Puri &amp; Chaat Loyalty · Stamps expire automatically after{' '}
          <strong>10 days</strong> without a new visit/redemption · Powered by Supabase &amp;
          Google OAuth
        </p>
      </footer>
    </div>
  );
}

export default App;
