import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Clock,
  Copy,
  Menu,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  TicketCheck,
  X,
} from 'lucide-react';
import {
  approveStampClaim,
  buildCustomerEntryUrl,
  claimCustomerVoucher,
  fetchVendorDashboard,
  PERMANENT_CUSTOMER_QR_CODE,
  rejectStampClaim,
  searchVendorCustomers,
} from '../lib/loyaltyService';
import type {
  QrTokenRecord,
  VendorCustomerSearchResult,
  VendorDashboardPayload,
} from '../types/loyalty';

interface VendorConsoleProps {
  onCardUpdated: () => Promise<void>;
}

const vendorSections = [
  { id: 'vendor-overview', label: 'Overview' },
  { id: 'vendor-approvals', label: 'Purchase approvals' },
  { id: 'vendor-qr-management', label: 'QR management' },
  { id: 'vendor-customers', label: 'Customer search & history' },
  { id: 'vendor-vouchers', label: 'Reward vouchers' },
  { id: 'vendor-activity', label: 'Recent activity' },
];

export function VendorConsole({ onCardUpdated }: VendorConsoleProps) {
  const [dashboard, setDashboard] = useState<VendorDashboardPayload | null>(null);
  const [selectedToken, setSelectedToken] = useState<QrTokenRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [customerEntryUrl, setCustomerEntryUrl] = useState('');
  const [voucherInput, setVoucherInput] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [customers, setCustomers] = useState<VendorCustomerSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavToggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileNavOpen) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileNavOpen(false);
        mobileNavToggleRef.current?.focus();
      }
    };

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileNavOpen]);

  const navigateToSection = (sectionId: string) => {
    setMobileNavOpen(false);
    window.requestAnimationFrame(() => {
      const section = document.getElementById(sectionId);
      if (!section) return;
      section.focus({ preventScroll: true });
      section.scrollIntoView({
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
        block: 'start',
      });
    });
  };

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchVendorDashboard();
      setDashboard(data);
      setSelectedToken(
        data.qr_tokens.find(
          (token) =>
            token.code === PERMANENT_CUSTOMER_QR_CODE &&
            token.token_type === 'static_counter' &&
            token.is_active,
        ) ?? null,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load vendor console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
    const timer = window.setInterval(() => void loadDashboard(), 15_000);
    return () => window.clearInterval(timer);
  }, [loadDashboard]);

  useEffect(() => {
    if (!selectedToken) {
      setQrDataUrl('');
      setCustomerEntryUrl('');
      return;
    }

    const entryUrl = buildCustomerEntryUrl();
    setCustomerEntryUrl(entryUrl);
    QRCode.toDataURL(entryUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#3b1c0a', light: '#fffaf0' },
    })
      .then(setQrDataUrl)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Unable to render counter QR.');
      });
  }, [selectedToken]);

  const handleApprove = async (requestId: string) => {
    setBusyRequestId(requestId);
    setError(null);
    setStatusMsg(null);
    try {
      await approveStampClaim(requestId);
      setStatusMsg('Purchase confirmed and stamp issued.');
      await loadDashboard();
      await onCardUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to approve stamp request.');
    } finally {
      setBusyRequestId(null);
    }
  };

  const handleReject = async (requestId: string) => {
    setBusyRequestId(requestId);
    setError(null);
    setStatusMsg(null);
    try {
      await rejectStampClaim(requestId);
      setStatusMsg('Purchase request rejected.');
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject request.');
    } finally {
      setBusyRequestId(null);
    }
  };

  return (
    <div className="vendor-grid">
      <section
        id="vendor-overview"
        className="panel-card vendor-stats-card"
        aria-labelledby="vendor-stats-heading"
        tabIndex={-1}
      >
        <div className="vendor-header-row">
          <div>
            <h1 id="vendor-stats-heading" className="card-title">
              Stall Owner Console
            </h1>
            <p className="card-subtitle">
              Confirm purchases, manage vouchers, and review loyalty activity.
            </p>
          </div>
          <div className="vendor-header-actions">
            <button
              ref={mobileNavToggleRef}
              type="button"
              className="btn-secondary-cream vendor-mobile-menu-toggle"
              aria-expanded={mobileNavOpen}
              aria-controls="vendor-mobile-navigation"
              onClick={() => setMobileNavOpen((isOpen) => !isOpen)}
            >
              {mobileNavOpen ? (
                <X size={17} aria-hidden="true" />
              ) : (
                <Menu size={17} aria-hidden="true" />
              )}
              {mobileNavOpen ? 'Close menu' : 'Sections'}
            </button>
            <button
              type="button"
              className="btn-secondary-cream"
              disabled={loading}
              onClick={() => void loadDashboard()}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>
        </div>

        <nav
          id="vendor-mobile-navigation"
          className={`vendor-mobile-nav${mobileNavOpen ? ' is-open' : ''}`}
          aria-label="Vendor dashboard sections"
          aria-hidden={!mobileNavOpen}
          inert={!mobileNavOpen}
        >
          {vendorSections.map((section) => (
            <button
              key={section.id}
              type="button"
              onClick={() => navigateToSection(section.id)}
            >
              {section.label}
            </button>
          ))}
        </nav>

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
            <Kpi label="Customers" value={dashboard.stats.total_customers} />
            <Kpi label="Active Stamps" value={dashboard.stats.active_stamps} />
            <Kpi label="Pending Purchases" value={dashboard.stats.pending_claims} />
            <Kpi label="Rewards Issued" value={dashboard.stats.total_rewards_issued} />
            <Kpi label="Rewards Redeemed" value={dashboard.stats.total_rewards_redeemed} />
            <Kpi label="Expired Stamps" value={dashboard.stats.expired_stamps} />
          </div>
        )}
      </section>

      <section
        id="vendor-approvals"
        className="panel-card"
        aria-labelledby="claim-requests-heading"
        tabIndex={-1}
      >
        <h2 id="claim-requests-heading" className="panel-title">
          <Clock size={18} aria-hidden="true" />
          Purchase Approval Queue
        </h2>
        <p className="empty-copy">
          Customers only receive a stamp after you confirm their purchase. Requests expire
          after 15 minutes.
        </p>
        {dashboard?.pending_claims.length ? (
          <ul className="expiry-list">
            {dashboard.pending_claims.map((request) => (
              <li key={request.id} className="expiry-row">
                <div>
                  <span className="expiry-title">
                    {request.customer_name || request.customer_email || 'Customer'}
                  </span>
                  <span className="expiry-dates">
                    {request.qr_label} · Expires{' '}
                    {new Date(request.expires_at).toLocaleTimeString()}
                  </span>
                </div>
                <div className="vendor-request-actions">
                  <button
                    type="button"
                    className="btn-primary-chaat"
                    disabled={busyRequestId === request.id}
                    onClick={() => void handleApprove(request.id)}
                    aria-label={`Approve purchase for ${request.customer_name || 'customer'}`}
                  >
                    <Check size={16} aria-hidden="true" />
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn-secondary-cream"
                    disabled={busyRequestId === request.id}
                    onClick={() => void handleReject(request.id)}
                    aria-label={`Reject purchase for ${request.customer_name || 'customer'}`}
                  >
                    <X size={16} aria-hidden="true" />
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-copy">No purchase requests are waiting for approval.</p>
        )}
      </section>

      <section
        id="vendor-qr-management"
        className="panel-card qr-management-card"
        aria-labelledby="qr-gen-heading"
        tabIndex={-1}
      >
        <h2 id="qr-gen-heading" className="panel-title">
          <QrCode size={18} aria-hidden="true" />
          QR Code Management
        </h2>
        <p className="empty-copy">
          This display uses the original permanent QR unchanged. Its URL and encoded
          content are fixed; the application will never generate a replacement.
        </p>
        {!dashboard ? (
          <p className="empty-copy">
            {loading ? 'Loading the original permanent QR...' : 'The permanent QR record could not be loaded.'}
          </p>
        ) : dashboard.qr_tokens.some(
            (token) =>
              token.code === PERMANENT_CUSTOMER_QR_CODE &&
              token.token_type === 'static_counter' &&
              token.is_active,
          ) ? (
          <button
            type="button"
            className="btn-secondary-cream"
            onClick={() => {
              const token = dashboard.qr_tokens.find(
                (item) =>
                  item.code === PERMANENT_CUSTOMER_QR_CODE &&
                  item.token_type === 'static_counter' &&
                  item.is_active,
              );
              setSelectedToken(token ?? null);
            }}
          >
            Show Original Permanent Customer QR
          </button>
        ) : (
          <div className="alert-banner is-warning" role="alert">
            Original permanent QR {PERMANENT_CUSTOMER_QR_CODE} is not available in
            the database. No replacement was created. Ask the owner to restore the
            original record; do not generate or rotate a QR.
          </div>
        )}

        {selectedToken && qrDataUrl && (
          <div className="qr-placard">
            <p className="qr-placard-title">Chatori Gali</p>
            <p className="qr-placard-instructions">
              Scan to open the customer welcome page
            </p>
            <img
              src={qrDataUrl}
              alt={`Customer entry QR for ${selectedToken.label}`}
              width={240}
              height={240}
              className="qr-placard-img"
            />
            <p className="qr-placard-code">{selectedToken.code}</p>
            <p className="qr-placard-meta">{selectedToken.label}</p>
            <p className="qr-placard-url">{customerEntryUrl}</p>
            <div className="qr-placard-actions">
              <a
                href={qrDataUrl}
                download={`${selectedToken.code}.png`}
                className="btn-secondary-cream"
              >
                Download QR PNG
              </a>
              <button
                type="button"
                className="btn-secondary-cream"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(customerEntryUrl);
                    setStatusMsg('Customer entry URL copied to clipboard.');
                    setError(null);
                  } catch (err) {
                    setError(
                      err instanceof Error
                        ? `Could not copy the URL: ${err.message}`
                        : 'Could not copy the customer entry URL.',
                    );
                  }
                }}
              >
                <Copy size={16} aria-hidden="true" />
                Copy Customer URL
              </button>
              <button
                type="button"
                className="btn-primary-chaat"
                onClick={() => window.print()}
              >
                <Printer size={16} aria-hidden="true" />
                Print QR Placard
              </button>
            </div>
          </div>
        )}
      </section>

      <section
        id="vendor-customers"
        className="panel-card"
        aria-labelledby="customer-search-heading"
        tabIndex={-1}
      >
        <h2 id="customer-search-heading" className="panel-title">
          <Search size={18} aria-hidden="true" />
          Customer Search &amp; History
        </h2>
        <form
          className="manual-scan-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setError(null);
            setHasSearched(false);
            try {
              setCustomers(await searchVendorCustomers(searchInput));
              setHasSearched(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Customer search failed.');
            }
          }}
        >
          <div className="manual-input-row">
            <input
              type="search"
              value={searchInput}
              onChange={(event) => {
                setSearchInput(event.target.value);
                setHasSearched(false);
              }}
              placeholder="Search by customer name or email"
              minLength={2}
              required
              aria-label="Search customers"
            />
            <button type="submit" className="btn-primary-chaat">
              Search
            </button>
          </div>
        </form>
        {customers.length > 0 && (
          <ul className="customer-search-results">
            {customers.map((customer) => (
              <li key={customer.id} className="customer-search-result">
                <strong>{customer.full_name || customer.email || 'Customer'}</strong>
                <span>{customer.email}</span>
                <span>
                  {customer.active_count} active · {customer.expired_count} expired ·{' '}
                  {customer.redeemed_count} redeemed stamps
                </span>
                <details>
                  <summary>View stamp history ({customer.stamp_history.length})</summary>
                  <ul className="expiry-list">
                    {customer.stamp_history.map((stamp) => (
                      <li key={stamp.id} className="expiry-row">
                        <span>{new Date(stamp.issued_at).toLocaleString()}</span>
                        <span className={`voucher-pill is-${stamp.status}`}>
                          {stamp.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        )}
        {customers.length === 0 && hasSearched && (
          <p className="empty-copy">No matching customers found.</p>
        )}
      </section>

      <section
        id="vendor-vouchers"
        className="panel-card"
        aria-labelledby="voucher-claim-heading"
        tabIndex={-1}
      >
        <h2 id="voucher-claim-heading" className="panel-title">
          <TicketCheck size={18} aria-hidden="true" />
          Verify &amp; Redeem Reward Voucher
        </h2>
        <form
          className="manual-scan-form"
          onSubmit={async (event) => {
            event.preventDefault();
            setError(null);
            try {
              await claimCustomerVoucher(voucherInput);
              setStatusMsg(`Voucher ${voucherInput.toUpperCase()} redeemed.`);
              setVoucherInput('');
              await loadDashboard();
              await onCardUpdated();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Unable to redeem voucher.');
            }
          }}
        >
          <div className="manual-input-row">
            <input
              type="text"
              value={voucherInput}
              onChange={(event) => setVoucherInput(event.target.value)}
              placeholder="Enter voucher code"
              required
              aria-label="Voucher code"
            />
            <button type="submit" className="btn-primary-chaat">
              Mark Redeemed
            </button>
          </div>
        </form>
        {dashboard && dashboard.vouchers.length > 0 && (
          <ul className="voucher-list">
            {dashboard.vouchers.map((voucher) => (
              <li key={voucher.id} className={`voucher-item status-${voucher.status}`}>
                <div>
                  <code className="voucher-code">{voucher.voucher_code}</code>
                  <p className="voucher-desc">
                    {voucher.customer_name ?? 'Customer'} · {voucher.reward_description}
                  </p>
                </div>
                <span className={`voucher-pill is-${voucher.status}`}>
                  {voucher.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        id="vendor-activity"
        className="panel-card"
        aria-labelledby="recent-activity-heading"
        tabIndex={-1}
      >
        <h2 id="recent-activity-heading" className="panel-title">
          Recent Activity
        </h2>
        {dashboard?.recent_activity.length ? (
          <ul className="ledger-list">
            {dashboard.recent_activity.map((activity) => (
              <li key={activity.id} className="ledger-row">
                <span className={`ledger-delta is-${activity.event_type}`}>
                  {activity.delta > 0 ? `+${activity.delta}` : activity.delta}
                </span>
                <div className="ledger-body">
                  <p className="ledger-note">
                    {activity.customer_name || activity.customer_email || 'Customer'} ·{' '}
                    {activity.note}
                  </p>
                  <time className="ledger-time" dateTime={activity.occurred_at}>
                    {new Date(activity.occurred_at).toLocaleString()}
                  </time>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-copy">No loyalty activity yet.</p>
        )}
      </section>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: number }) {
  return (
    <div className="kpi-box">
      <span className="kpi-val">{value}</span>
      <span className="kpi-label">{label}</span>
    </div>
  );
}
