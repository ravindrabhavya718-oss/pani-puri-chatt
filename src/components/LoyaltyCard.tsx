import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  History,
  Sparkles,
  Ticket,
} from 'lucide-react';
import {
  describeStampExpiration,
  formatRelativeEventTime,
} from '../lib/expiration';
import type { LoyaltyCardPayload, StampRecord } from '../types/loyalty';

interface LoyaltyCardProps {
  card: LoyaltyCardPayload;
  justStampedId?: string | null;
  onOpenScanner: () => void;
  onReplayIntro: () => void;
  scanning: boolean;
  isLive: boolean;
}

export function LoyaltyCard({
  card,
  justStampedId,
  onOpenScanner,
  onReplayIntro,
  scanning,
  isLive,
}: LoyaltyCardProps) {
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const targetCount = 5;
  const activeCount = card.active_count;
  const latestClaim = card.latest_claim_request;

  useEffect(() => {
    const updateCountdown = () => {
      if (!card.next_claim_at) {
        setRemainingSeconds(0);
        return;
      }

      setRemainingSeconds(
        Math.max(0, Math.ceil((Date.parse(card.next_claim_at) - Date.now()) / 1000)),
      );
    };

    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [card.next_claim_at]);

  const slots: Array<{ index: number; stamp: StampRecord | null }> = Array.from(
    { length: targetCount },
    (_, index) => ({ index, stamp: card.active_stamps[index] ?? null }),
  );
  const soonestStamp = card.active_stamps[0] ?? null;
  const soonestSummary = soonestStamp
    ? describeStampExpiration(soonestStamp, 10)
    : null;
  const cooldownLabel = formatCountdown(remainingSeconds);
  const requestPending = latestClaim?.status === 'pending';
  const claimDisabled =
    !isLive || scanning || requestPending || remainingSeconds > 0;

  return (
    <div className="loyalty-layout">
      <section className="stamp-card" aria-labelledby="loyalty-card-heading">
        <header className="stamp-card-header">
          <div>
            <span className="pill-mint">
              <Clock size={14} aria-hidden="true" />
              10-Day Stamp Validity
            </span>
            <h1 id="loyalty-card-heading" className="card-title">
              {card.profile?.full_name
                ? `${card.profile.full_name}'s Puri Passport`
                : 'Your Crispy Puri Passport'}
            </h1>
            <p className="card-subtitle">
              Collect five active stamps for{' '}
              <strong>{card.settings.reward_description}</strong>. Each purchase is
              confirmed by the stall team before a stamp is added.
            </p>
          </div>

          <div className="counter-orb" aria-label={`${activeCount} of 5 active stamps`}>
            <span className="counter-num">{activeCount}</span>
            <span className="counter-den">/ 5</span>
            <span className="counter-label">Active</span>
          </div>
        </header>

        {card.profile && (
          <div className="customer-profile-summary">
            <span>{card.profile.full_name}</span>
            <span>{card.profile.email}</span>
          </div>
        )}

        {(card.expired_on_check ?? 0) > 0 && (
          <div className="alert-banner is-deducted" role="status">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <strong>
                {card.expired_on_check} expired{' '}
                {card.expired_on_check === 1 ? 'stamp' : 'stamps'} recorded
              </strong>{' '}
              after reaching the individual 10-day validity limit.
            </div>
          </div>
        )}

        {soonestSummary && soonestSummary.urgency !== 'fresh' && (
          <div
            className={`alert-banner ${soonestSummary.urgency === 'critical' ? 'is-critical' : 'is-warning'}`}
            role="status"
          >
            <Clock size={18} aria-hidden="true" />
            <div>
              <strong>Oldest stamp expires in {soonestSummary.remainingLabel}.</strong>{' '}
              The expiry timer is calculated separately for each stamp.
            </div>
          </div>
        )}

        <div className="puri-tray" role="list" aria-label="Five loyalty stamp slots">
          {slots.map(({ index, stamp }) => {
            if (!stamp) {
              return (
                <div
                  key={`empty-${index}`}
                  role="listitem"
                  className="puri-slot is-empty"
                  aria-label={`Slot ${index + 1}: empty`}
                >
                  <span className="puri-slot-num">{index + 1}</span>
                  <span className="puri-empty-ring" aria-hidden="true" />
                  <span className="puri-slot-status">Empty</span>
                </div>
              );
            }

            const info = describeStampExpiration(stamp, 10);
            const isFreshlyStamped = stamp.id === justStampedId;
            return (
              <div
                key={stamp.id}
                role="listitem"
                className={[
                  'puri-slot',
                  'is-filled',
                  `urgency-${info.urgency}`,
                  isFreshlyStamped ? 'is-just-stamped' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-label={`Stamp ${index + 1}: earned ${info.issuedLabel}, ${info.remainingLabel}`}
              >
                <span className="puri-slot-num">#{index + 1}</span>
                <div className="puri-art" aria-hidden="true">
                  <span className="puri-shell" />
                  <span className="puri-pani" />
                  <span className="puri-mint-leaf" />
                  <span className="puri-pomegranate" />
                </div>
                <span className="puri-slot-countdown">{info.remainingLabel}</span>
                <div className="puri-life-track" aria-hidden="true">
                  <span className="puri-life-bar" style={{ width: `${info.percentRemaining}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        {latestClaim && (
          <div
            className={`alert-banner ${latestClaim.status === 'pending' ? 'is-warning' : 'is-success'}`}
            role="status"
          >
            <Clock size={18} aria-hidden="true" />
            <div>
              <strong>
                Purchase request {latestClaim.status}.
              </strong>{' '}
              {latestClaim.status === 'pending'
                ? `Waiting for vendor confirmation until ${new Date(latestClaim.expires_at).toLocaleTimeString()}.`
                : `Last request was ${latestClaim.status}.`}
            </div>
          </div>
        )}

        {remainingSeconds > 0 && (
          <div className="cooldown-countdown" role="status">
            <Clock size={17} aria-hidden="true" />
            Next purchase request available in <strong>{cooldownLabel}</strong>.
          </div>
        )}

        <div className="stamp-card-actions">
          <button
            type="button"
            className="btn-primary-chaat"
            onClick={onOpenScanner}
            disabled={claimDisabled}
          >
            <Sparkles size={18} aria-hidden="true" />
            {scanning
              ? 'Sending purchase request...'
              : requestPending
                ? 'Waiting for vendor approval'
                : remainingSeconds > 0
                  ? `Next request in ${cooldownLabel}`
                  : 'Scan Stall QR to Request a Stamp'}
          </button>
          <button
            type="button"
            className="btn-secondary-cream"
            onClick={onReplayIntro}
          >
            Replay Ghibli Welcome
          </button>
        </div>

        {!isLive && (
          <p className="empty-copy">
            Local preview cannot issue stamps. Configure Supabase to enable verified
            purchase requests.
          </p>
        )}

        <div className="mini-metrics">
          <div>
            <span className="metric-val">{card.active_count}</span>
            <span className="metric-key">Active Stamps</span>
          </div>
          <div>
            <span className="metric-val">{card.expired_count}</span>
            <span className="metric-key">Expired</span>
          </div>
          <div>
            <span className="metric-val">{card.redeemed_count}</span>
            <span className="metric-key">Used for Rewards</span>
          </div>
        </div>
      </section>

      <aside className="side-panels">
        <section className="panel-card" aria-labelledby="vouchers-heading">
          <h2 id="vouchers-heading" className="panel-title">
            <Ticket size={18} aria-hidden="true" />
            Your Reward Vouchers
          </h2>
          {card.vouchers.length ? (
            <ul className="voucher-list">
              {card.vouchers.map((voucher) => (
                <li
                  key={voucher.id}
                  className={`voucher-item status-${voucher.status}`}
                >
                  <div>
                    <code className="voucher-code">{voucher.voucher_code}</code>
                    <p className="voucher-desc">{voucher.reward_description}</p>
                    {voucher.expires_at && (
                      <p className="voucher-desc">
                        Expires {new Date(voucher.expires_at).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                  <span className={`voucher-pill is-${voucher.status}`}>
                    {voucher.status === 'ready'
                      ? 'Available'
                      : voucher.status === 'claimed'
                        ? 'Redeemed'
                        : voucher.status === 'expired'
                          ? 'Expired'
                          : 'Cancelled'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-copy">
              A unique reward voucher appears automatically when you collect five active
              stamps.
            </p>
          )}
        </section>

        <section className="panel-card" aria-labelledby="expiry-breakdown-heading">
          <h2 id="expiry-breakdown-heading" className="panel-title">
            <Clock size={18} aria-hidden="true" />
            Active Stamp Expiration
          </h2>
          {card.active_stamps.length === 0 ? (
            <p className="empty-copy">
              No active stamps right now. Scan the counter QR after a purchase to request
              your first stamp.
            </p>
          ) : (
            <ul className="expiry-list">
              {card.active_stamps.map((stamp, index) => {
                const info = describeStampExpiration(stamp, 10);
                return (
                  <li key={stamp.id} className="expiry-row">
                    <div>
                      <span className="expiry-title">Stamp #{index + 1}</span>
                      <span className="expiry-dates">
                        Earned {info.issuedLabel} · Expires {info.expiresLabel}
                      </span>
                    </div>
                    <span className={`expiry-badge is-${info.urgency}`}>
                      {info.remainingLabel}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="panel-card" aria-labelledby="stamp-history-heading">
          <h2 id="stamp-history-heading" className="panel-title">
            <History size={18} aria-hidden="true" />
            Expired &amp; Redeemed Stamp History
          </h2>
          {card.stamp_history?.length ? (
            <ul className="expiry-list">
              {card.stamp_history.slice(0, 12).map((stamp) => (
                <li key={stamp.id} className="expiry-row">
                  <span>{new Date(stamp.issued_at).toLocaleDateString()}</span>
                  <span className={`voucher-pill is-${stamp.status}`}>
                    {stamp.status}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-copy">Your stamp history will appear here.</p>
          )}
        </section>

        <section className="panel-card" aria-labelledby="ledger-heading">
          <h2 id="ledger-heading" className="panel-title">
            <History size={18} aria-hidden="true" />
            Loyalty Activity
          </h2>
          {card.recent_events.length ? (
            <ul className="ledger-list">
              {card.recent_events.slice(0, 8).map((event) => (
                <li key={event.id} className="ledger-row">
                  <span className={`ledger-delta is-${event.event_type}`}>
                    {event.delta > 0 ? `+${event.delta}` : event.delta}
                  </span>
                  <div className="ledger-body">
                    <p className="ledger-note">{event.note}</p>
                    <time className="ledger-time" dateTime={event.occurred_at}>
                      {formatRelativeEventTime(event.occurred_at)}
                    </time>
                  </div>
                  {event.event_type === 'earned' && (
                    <CheckCircle2
                      size={15}
                      className="ledger-icon-mint"
                      aria-hidden="true"
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-copy">No loyalty activity recorded yet.</p>
          )}
        </section>
      </aside>
    </div>
  );
}

function formatCountdown(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${minutes}m ${seconds}s`;
}
