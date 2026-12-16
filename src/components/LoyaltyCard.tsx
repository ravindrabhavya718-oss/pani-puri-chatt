import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Gift,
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
  redeeming: boolean;
  onRedeem: () => void;
  onOpenScanner: () => void;
  onReplayIntro: () => void;
}

export function LoyaltyCard({
  card,
  justStampedId,
  redeeming,
  onRedeem,
  onOpenScanner,
  onReplayIntro,
}: LoyaltyCardProps) {
  const targetCount = card.settings.stamps_for_reward;
  const activeCount = card.active_count;
  const canRedeem = activeCount >= targetCount;

  const slots: Array<{ index: number; stamp: StampRecord | null }> = Array.from(
    { length: targetCount },
    (_, i) => ({
      index: i,
      stamp: card.active_stamps[i] ?? null,
    }),
  );

  const soonestStamp = card.active_stamps[0] ?? null;
  const soonestSummary = soonestStamp
    ? describeStampExpiration(soonestStamp, card.settings.stamp_validity_days)
    : null;

  return (
    <div className="loyalty-layout">
      {/* Main Digital Stamp Card */}
      <section className="stamp-card" aria-labelledby="loyalty-card-heading">
        <header className="stamp-card-header">
          <div>
            <span className="pill-mint">
              <Clock size={14} aria-hidden="true" />
              {card.settings.stamp_validity_days}-Day Rolling Stamp Validity
            </span>
            <h1 id="loyalty-card-heading" className="card-title">
              Your Crispy Puri Passport
            </h1>
            <p className="card-subtitle">
              Collect {targetCount} active stamps for{' '}
              <strong>{card.settings.reward_description}</strong>.
            </p>
          </div>

          <div className="counter-orb" aria-label={`${activeCount} of ${targetCount} active stamps`}>
            <span className="counter-num">{activeCount}</span>
            <span className="counter-den">/ {targetCount}</span>
            <span className="counter-label">Active</span>
          </div>
        </header>

        {/* Expiration Alert Banner if stamps were deducted or about to expire */}
        {(card.expired_on_check ?? 0) > 0 && (
          <div className="alert-banner is-deducted" role="status">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <strong>
                {card.expired_on_check} stale{' '}
                {card.expired_on_check === 1 ? 'stamp' : 'stamps'} deducted
              </strong>{' '}
              after passing the {card.settings.stamp_validity_days}-day rolling window without a new visit.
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
              <strong>Oldest stamp expires in {soonestSummary.remainingLabel}!</strong>{' '}
              Visit the stall or scan again soon so your rolling stamp balance stays strong.
            </div>
          </div>
        )}

        {/* 10-Puri Tray Grid */}
        <div className="puri-tray" role="list" aria-label="Loyalty stamp slots">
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

            const info = describeStampExpiration(
              stamp,
              card.settings.stamp_validity_days,
            );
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
                  <span
                    className="puri-life-bar"
                    style={{ width: `${info.percentRemaining}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Action Footer */}
        <div className="stamp-card-actions">
          <button
            type="button"
            className="btn-primary-chaat"
            onClick={onOpenScanner}
          >
            <Sparkles size={18} aria-hidden="true" />
            Scan Stall QR for +1 Stamp
          </button>

          {canRedeem ? (
            <button
              type="button"
              className="btn-redeem-glow"
              disabled={redeeming}
              onClick={onRedeem}
            >
              <Gift size={18} aria-hidden="true" />
              {redeeming ? 'Issuing Voucher...' : 'Redeem Free Chaat Plate!'}
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary-cream"
              onClick={onReplayIntro}
            >
              Replay Ghibli Intro
            </button>
          )}
        </div>

        <div className="mini-metrics">
          <div>
            <span className="metric-val">{card.active_count}</span>
            <span className="metric-key">Active Stamps</span>
          </div>
          <div>
            <span className="metric-val">{card.expired_count}</span>
            <span className="metric-key">Expired (10d)</span>
          </div>
          <div>
            <span className="metric-val">{card.redeemed_count}</span>
            <span className="metric-key">Redeemed</span>
          </div>
        </div>
      </section>

      {/* Right Column: Active Vouchers, Per-Stamp Expiry & Deduction Ledger */}
      <aside className="side-panels">
        {card.vouchers.length > 0 && (
          <section className="panel-card" aria-labelledby="vouchers-heading">
            <h2 id="vouchers-heading" className="panel-title">
              <Ticket size={18} aria-hidden="true" />
              Your Reward Vouchers
            </h2>
            <ul className="voucher-list">
              {card.vouchers.map((voucher) => (
                <li
                  key={voucher.id}
                  className={`voucher-item status-${voucher.status}`}
                >
                  <div>
                    <code className="voucher-code">{voucher.voucher_code}</code>
                    <p className="voucher-desc">{voucher.reward_description}</p>
                  </div>
                  <span className={`voucher-pill is-${voucher.status}`}>
                    {voucher.status === 'ready' ? 'Show at Stall' : voucher.status}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="panel-card" aria-labelledby="expiry-breakdown-heading">
          <h2 id="expiry-breakdown-heading" className="panel-title">
            <Clock size={18} aria-hidden="true" />
            Stamp Expiration Timers
          </h2>
          {card.active_stamps.length === 0 ? (
            <p className="empty-copy">
              No active stamps right now. Scan the stall QR code to earn your first 10-day stamp!
            </p>
          ) : (
            <ul className="expiry-list">
              {card.active_stamps.map((stamp, idx) => {
                const info = describeStampExpiration(
                  stamp,
                  card.settings.stamp_validity_days,
                );
                return (
                  <li key={stamp.id} className="expiry-row">
                    <div>
                      <span className="expiry-title">Stamp #{idx + 1}</span>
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

        <section className="panel-card" aria-labelledby="ledger-heading">
          <h2 id="ledger-heading" className="panel-title">
            <History size={18} aria-hidden="true" />
            Rolling Stamp Ledger
          </h2>
          {card.recent_events.length === 0 ? (
            <p className="empty-copy">No stamp events recorded yet.</p>
          ) : (
            <ul className="ledger-list">
              {card.recent_events.slice(0, 8).map((ev) => (
                <li key={ev.id} className="ledger-row">
                  <span className={`ledger-delta is-${ev.event_type}`}>
                    {ev.delta > 0 ? `+${ev.delta}` : ev.delta}
                  </span>
                  <div className="ledger-body">
                    <p className="ledger-note">{ev.note}</p>
                    <time className="ledger-time" dateTime={ev.occurred_at}>
                      {formatRelativeEventTime(ev.occurred_at)}
                    </time>
                  </div>
                  {ev.event_type === 'earned' && (
                    <CheckCircle2
                      size={15}
                      className="ledger-icon-mint"
                      aria-hidden="true"
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}
