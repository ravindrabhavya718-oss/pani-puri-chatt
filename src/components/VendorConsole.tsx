import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Clock,
  KeyRound,
  Plus,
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
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [label, setLabel] = useState('Customer Plate Order');
  const [tokenType, setTokenType] = useState<'single_use' | 'daily_rotating' | 'static_counter'>('single_use');
  const [selectedToken, setSelectedToken] = useState<QrTokenRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [voucherInput, setVoucherInput] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchVendorDashboard();
      setDashboard(data);
      if (data.qr_tokens.length > 0 && !selectedToken) {
        setSelectedToken(data.qr_tokens[0]);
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
          generate counter &amp; single-use QR codes, redeem customer vouchers, and run
          rolling 10-day expiration sweeps.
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
          Generate Stall QR Codes
        </h2>

        <form
          className="qr-gen-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              const created = await createVendorQrToken(label, tokenType, 30);
              setSelectedToken(created);
              setStatusMsg(`Created QR "${created.code}" (${created.token_type}).`);
              await loadDashboard();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Failed to create QR.');
            }
          }}
        >
          <label htmlFor="qr-label-input" className="input-label">
            Placard / Order Label
          </label>
          <input
            id="qr-label-input"
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            required
          />

          <label htmlFor="qr-type-select" className="input-label">
            QR Mode
          </label>
          <select
            id="qr-type-select"
            value={tokenType}
            onChange={(e) =>
              setTokenType(
                e.target.value as 'single_use' | 'daily_rotating' | 'static_counter',
              )
            }
          >
            <option value="single_use">Single-Use Order QR (30m expiry)</option>
            <option value="daily_rotating">Daily Rotating Counter QR (24h)</option>
            <option value="static_counter">Permanent Counter QR (6h cooldown)</option>
          </select>

          <button type="submit" className="btn-primary-chaat">
            <Plus size={17} aria-hidden="true" />
            Create Scannable QR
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

        {dashboard && dashboard.qr_tokens.length > 0 && (
          <ul className="token-list">
            {dashboard.qr_tokens.slice(0, 6).map((tok) => (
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
