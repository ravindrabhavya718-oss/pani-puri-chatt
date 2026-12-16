import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Clock,
  KeyRound,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TicketCheck,
} from 'lucide-react';
import {
  claimCustomerVoucher,
  createVendorQrToken,
  fetchVendorDashboard,
  seedTestBackdatedStamp,
  unlockVendorAccess,
} from '../lib/loyaltyService';
import type { QrTokenRecord, VendorDashboardPayload } from '../types/loyalty';

interface VendorConsoleProps {
  isVendor: boolean;
  onVendorUnlocked: () => Promise<void>;
  onCardUpdated: () => Promise<void>;
  onSimulateScanUrl: (code: string) => void;
}

export function VendorConsole({
  isVendor,
  onVendorUnlocked,
  onCardUpdated,
  onSimulateScanUrl,
}: VendorConsoleProps) {
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [dashboard, setDashboard] = useState<VendorDashboardPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [creatingCounterQr, setCreatingCounterQr] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [selectedToken, setSelectedToken] = useState<QrTokenRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [voucherInput, setVoucherInput] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchVendorDashboard();
      setDashboard(data);
      const permanentCounter = data.qr_tokens.find(
        (token) => token.token_type === 'static_counter' && token.is_active,
      );
      if (permanentCounter) {
        setSelectedToken(permanentCounter);
      } else {
        setSelectedToken(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load vendor console.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isVendor) {
      loadDashboard();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVendor]);

  useEffect(() => {
    if (!selectedToken) {
      setQrDataUrl('');
      return;
    }
    const scanTarget = new URL(import.meta.env.BASE_URL, window.location.origin);
    scanTarget.searchParams.set('qr', selectedToken.code);
    QRCode.toDataURL(scanTarget.toString(), {
      width: 280,
      margin: 2,
      color: {
        dark: '#3b1c0a',
        light: '#fffaf0',
      },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [selectedToken]);

  if (!isVendor) {
    return (
      <section className="vendor-lock-card" aria-labelledby="vendor-unlock-heading">
        <div className="vendor-lock-icon">
          <KeyRound size={26} aria-hidden="true" />
        </div>
        <h1 id="vendor-unlock-heading" className="card-title">
          Stall Owner &amp; QR Console
        </h1>
        <p className="card-subtitle">
          Enter the stall vendor PIN (default self-hosted PIN: <code>1947</code>) to
          manage the permanent counter QR, redeem customer vouchers, and run rolling
          10-day expiration sweeps.
        </p>

        <form
          className="vendor-pin-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setPinError(null);
            setUnlocking(true);
            try {
              await unlockVendorAccess(pin);
              await onVendorUnlocked();
            } catch (err) {
              setPinError(err instanceof Error ? err.message : 'Invalid PIN');
            } finally {
              setUnlocking(false);
            }
          }}
        >
          <label htmlFor="vendor-pin-input" className="input-label">
            Stall Vendor PIN
          </label>
          <div className="manual-input-row">
            <input
              id="vendor-pin-input"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="Enter 4-digit PIN (1947)"
              required
            />
            <button type="submit" className="btn-primary-chaat" disabled={unlocking}>
              <ShieldCheck size={17} aria-hidden="true" />
              {unlocking ? 'Unlocking...' : 'Unlock Console'}
            </button>
          </div>
          {pinError && (
            <p className="dialog-error" role="alert">
              {pinError}
            </p>
          )}
        </form>
      </section>
    );
  }

  return (
    <div className="vendor-grid">
      <section className="panel-card vendor-stats-card" aria-labelledby="vendor-stats-heading">
        <div className="vendor-header-row">
          <div>
            <h1 id="vendor-stats-heading" className="card-title">
              Stall Owner Console
            </h1>
            <p className="card-subtitle">
              Real-time 10-day rolling stamp telemetry &amp; QR placard generator.
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary-cream"
            disabled={loading}
            onClick={loadDashboard}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {loading ? 'Sweeping...' : 'Run Expiration Sweep'}
          </button>
        </div>

        {statusMsg && (
          <div className="alert-banner is-success" role="status">
            <Check size={17} aria-hidden="true" />
            <span>{statusMsg}</span>
          </div>
        )}
        {error && (
          <div className="alert-banner is-critical" role="alert">
            <span>{error}</span>
          </div>
        )}

        {dashboard && (
          <div className="vendor-kpi-grid">
            <div className="kpi-box">
              <span className="kpi-val">{dashboard.stats.active_stamps}</span>
              <span className="kpi-label">Active Stamps</span>
            </div>
            <div className="kpi-box">
              <span className="kpi-val">{dashboard.stats.expiring_within_48h}</span>
              <span className="kpi-label">Expiring &lt;48h</span>
            </div>
            <div className="kpi-box">
              <span className="kpi-val">{dashboard.stats.expired_stamps}</span>
              <span className="kpi-label">Expired (10d)</span>
            </div>
            <div className="kpi-box">
              <span className="kpi-val">{dashboard.stats.redeemed_stamps}</span>
              <span className="kpi-label">Redeemed</span>
            </div>
          </div>
        )}

        {/* Live 10-day expiration policy sandbox */}
        <div className="policy-test-box">
          <div>
            <h2 className="panel-title">
              <Clock size={17} aria-hidden="true" />
              Test 10-Day Rolling Expiration Policy
            </h2>
            <p className="empty-copy">
              Seed a backdated stamp on your own card to verify automatic timestamp
              deduction or urgency alerts immediately.
            </p>
          </div>
          <div className="policy-test-actions">
            <button
              type="button"
              className="btn-secondary-cream"
              onClick={async () => {
                const updated = await seedTestBackdatedStamp(11);
                await onCardUpdated();
                await loadDashboard();
                setStatusMsg(
                  `Seeded an 11-day-old stamp — auto-deducted (${updated.expired_on_check ?? 0} expired on check).`,
                );
              }}
            >
              + Seed 11-Day-Old Stamp (Auto-Deduct)
            </button>
            <button
              type="button"
              className="btn-secondary-cream"
              onClick={async () => {
                await seedTestBackdatedStamp(9);
                await onCardUpdated();
                await loadDashboard();
                setStatusMsg('Seeded a 9-day-old stamp — 1 day left before expiration!');
              }}
            >
              + Seed 9-Day-Old Stamp (Warning)
            </button>
          </div>
        </div>
      </section>

      {/* QR Code Generator & Printable Placard */}
      <section className="panel-card" aria-labelledby="qr-gen-heading">
        <h2 id="qr-gen-heading" className="panel-title">
          <QrCode size={18} aria-hidden="true" />
          Permanent Counter QR
        </h2>
        <p className="empty-copy">
          Reuse this counter QR for every visit. Each customer can claim one stamp every
          6 hours.
        </p>

        <form
          className="qr-gen-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            setCreatingCounterQr(true);
            try {
              const existingCounter = dashboard?.qr_tokens.find(
                (token) => token.token_type === 'static_counter' && token.is_active,
              );
              if (existingCounter) {
                setSelectedToken(existingCounter);
                setStatusMsg('Showing the existing permanent counter QR.');
              } else {
                const created = await createVendorQrToken(
                  'Main Pani Puri Counter QR',
                  'static_counter',
                );
                setSelectedToken(created);
                setStatusMsg(`Created permanent counter QR "${created.code}".`);
                await loadDashboard();
              }
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Failed to create QR.');
            } finally {
              setCreatingCounterQr(false);
            }
          }}
        >
          <button
            type="submit"
            className="btn-primary-chaat"
            disabled={loading || creatingCounterQr || !dashboard}
          >
            <QrCode size={17} aria-hidden="true" />
            {creatingCounterQr
              ? 'Preparing Counter QR...'
              : dashboard?.qr_tokens.some(
                    (token) =>
                      token.token_type === 'static_counter' && token.is_active,
                  )
                ? 'Show Permanent Counter QR'
                : 'Create Permanent Counter QR'}
          </button>
        </form>

        {selectedToken && qrDataUrl && (
          <div className="qr-placard">
            <img
              src={qrDataUrl}
              alt={`QR code for ${selectedToken.label}`}
              width={240}
              height={240}
              className="qr-placard-img"
            />
            <p className="qr-placard-code">{selectedToken.code}</p>
            <p className="qr-placard-meta">
              {selectedToken.label} · {selectedToken.token_type}
            </p>
            <div className="qr-placard-actions">
              <button
                type="button"
                className="btn-primary-chaat"
                onClick={() => onSimulateScanUrl(selectedToken.code)}
              >
                <Sparkles size={16} aria-hidden="true" />
                Test Customer Scan Flow
              </button>
              <a
                href={qrDataUrl}
                download={`${selectedToken.code}.png`}
                className="btn-secondary-cream"
              >
                Download PNG
              </a>
            </div>
          </div>
        )}

        {dashboard?.qr_tokens.some((token) => token.token_type === 'static_counter') && (
          <ul className="token-list">
            {dashboard.qr_tokens
              .filter((token) => token.token_type === 'static_counter')
              .slice(0, 1)
              .map((tok) => (
                <li key={tok.id}>
                  <button
                    type="button"
                    className={`token-row ${selectedToken?.id === tok.id ? 'is-selected' : ''}`}
                    onClick={() => setSelectedToken(tok)}
                  >
                    <div>
                      <strong>{tok.code}</strong>
                      <span>{tok.label}</span>
                    </div>
                    <span className={`token-badge ${tok.is_active ? 'is-on' : 'is-off'}`}>
                      {tok.is_active ? `${tok.uses_count} scans` : 'Used/Off'}
                    </span>
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>

      {/* Voucher Verification */}
      <section className="panel-card" aria-labelledby="voucher-claim-heading">
        <h2 id="voucher-claim-heading" className="panel-title">
          <TicketCheck size={18} aria-hidden="true" />
          Claim Customer Reward Voucher
        </h2>

        <form
          className="manual-scan-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await claimCustomerVoucher(voucherInput);
              setStatusMsg(`Voucher ${voucherInput.toUpperCase()} marked as served!`);
              setVoucherInput('');
              await loadDashboard();
              await onCardUpdated();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to claim voucher.');
            }
          }}
        >
          <label htmlFor="voucher-code-input" className="input-label">
            Voucher Code
          </label>
          <div className="manual-input-row">
            <input
              id="voucher-code-input"
              type="text"
              value={voucherInput}
              onChange={(e) => setVoucherInput(e.target.value)}
              placeholder="e.g. PURI-A1B2C3"
              required
            />
            <button type="submit" className="btn-primary-chaat">
              Mark Served
            </button>
          </div>
        </form>

        {dashboard && dashboard.vouchers.length > 0 && (
          <ul className="voucher-list">
            {dashboard.vouchers.map((v) => (
              <li key={v.id} className={`voucher-item status-${v.status}`}>
                <div>
                  <code className="voucher-code">{v.voucher_code}</code>
                  <p className="voucher-desc">
                    {v.customer_name ?? 'Customer'} · {v.reward_description}
                  </p>
                </div>
                <span className={`voucher-pill is-${v.status}`}>{v.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
