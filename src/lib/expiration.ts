import { Temporal } from 'temporal-polyfill';
import type { StampEvent, StampRecord } from '../types/loyalty';

export const STAMP_VALIDITY_DAYS = 10;

export type ExpirationUrgency = 'fresh' | 'warning' | 'critical' | 'expired';

export interface StampExpirationSummary {
  isExpired: boolean;
  urgency: ExpirationUrgency;
  remainingDays: number;
  remainingHours: number;
  remainingLabel: string;
  issuedLabel: string;
  expiresLabel: string;
  percentRemaining: number;
}

function getTemporalApi(): typeof Temporal {
  return (globalThis as { Temporal?: typeof Temporal }).Temporal ?? Temporal;
}

/**
 * Evaluates all active stamps against `referenceIso` (or current instant)
 * and deducts any stamp whose 10-day validity window has elapsed without redemption.
 * Mirrors the PostgreSQL `expire_stale_stamps()` RPC for both demo mode and tests.
 */
export function evaluateRollingExpirations(
  stamps: readonly StampRecord[],
  referenceIso?: string,
): {
  stamps: StampRecord[];
  activeStamps: StampRecord[];
  deductedStamps: StampRecord[];
  deductionEvents: StampEvent[];
} {
  const T = getTemporalApi();
  const nowInstant = referenceIso
    ? T.Instant.from(referenceIso)
    : T.Now.instant();

  const updatedStamps: StampRecord[] = [];
  const activeStamps: StampRecord[] = [];
  const deductedStamps: StampRecord[] = [];
  const deductionEvents: StampEvent[] = [];

  for (const stamp of stamps) {
    if (stamp.status !== 'active') {
      updatedStamps.push(stamp);
      continue;
    }

    const expiresInstant = T.Instant.from(stamp.expires_at);
    const hasExpired = T.Instant.compare(expiresInstant, nowInstant) <= 0;

    if (hasExpired) {
      const expiredStamp: StampRecord = {
        ...stamp,
        status: 'expired',
        expired_at: nowInstant.toString(),
      };
      updatedStamps.push(expiredStamp);
      deductedStamps.push(expiredStamp);

      const issuedDate = T.Instant.from(stamp.issued_at)
        .toZonedDateTimeISO('UTC')
        .toPlainDate()
        .toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

      deductionEvents.push({
        id: `exp-${stamp.id}`,
        event_type: 'expired',
        delta: -1,
        note: `Stamp earned on ${issuedDate} expired after ${STAMP_VALIDITY_DAYS} days without a new visit/redemption`,
        occurred_at: stamp.expires_at,
      });
    } else {
      updatedStamps.push(stamp);
      activeStamps.push(stamp);
    }
  }

  activeStamps.sort((a, b) =>
    T.Instant.compare(T.Instant.from(a.expires_at), T.Instant.from(b.expires_at)),
  );

  return {
    stamps: updatedStamps,
    activeStamps,
    deductedStamps,
    deductionEvents,
  };
}

/**
 * Computes human-readable remaining validity and urgency tier for a stamp
 * using Temporal.ZonedDateTime + Temporal.Duration.
 */
export function describeStampExpiration(
  stamp: Pick<StampRecord, 'issued_at' | 'expires_at' | 'status'>,
  validityDays = STAMP_VALIDITY_DAYS,
  referenceIso?: string,
): StampExpirationSummary {
  const T = getTemporalApi();
  const timeZone = T.Now.timeZoneId();
  const now = referenceIso
    ? T.Instant.from(referenceIso).toZonedDateTimeISO(timeZone)
    : T.Now.zonedDateTimeISO(timeZone);

  const issued = T.Instant.from(stamp.issued_at).toZonedDateTimeISO(timeZone);
  const expires = T.Instant.from(stamp.expires_at).toZonedDateTimeISO(timeZone);

  const issuedLabel = issued.toPlainDate().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  const expiresLabel = expires.toPlainDate().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
  });

  if (stamp.status === 'expired' || T.ZonedDateTime.compare(now, expires) >= 0) {
    return {
      isExpired: true,
      urgency: 'expired',
      remainingDays: 0,
      remainingHours: 0,
      remainingLabel: 'Expired',
      issuedLabel,
      expiresLabel,
      percentRemaining: 0,
    };
  }

  const remaining = now.until(expires, {
    largestUnit: 'day',
    smallestUnit: 'minute',
  });

  const totalHoursRemaining = Math.max(
    0,
    remaining.total({ unit: 'hour', relativeTo: now }),
  );
  const totalWindowHours = Math.max(1, validityDays * 24);
  const percentRemaining = Math.min(
    100,
    Math.max(4, Math.round((totalHoursRemaining / totalWindowHours) * 100)),
  );

  let urgency: ExpirationUrgency = 'fresh';
  if (totalHoursRemaining <= 24) {
    urgency = 'critical';
  } else if (totalHoursRemaining <= 72) {
    urgency = 'warning';
  }

  let remainingLabel: string;
  if (remaining.days >= 1) {
    remainingLabel = `${remaining.days}d ${remaining.hours}h left`;
  } else if (remaining.hours >= 1) {
    remainingLabel = `${remaining.hours}h ${remaining.minutes}m left`;
  } else {
    remainingLabel = `${Math.max(1, remaining.minutes)}m left`;
  }

  return {
    isExpired: false,
    urgency,
    remainingDays: remaining.days,
    remainingHours: remaining.hours,
    remainingLabel,
    issuedLabel,
    expiresLabel,
    percentRemaining,
  };
}

/**
 * Adds `days` to a reference ISO instant using Temporal.ZonedDateTime so DST transitions stay accurate.
 */
export function computeStampExpiryIso(
  issuedIso: string,
  validityDays = STAMP_VALIDITY_DAYS,
): string {
  const T = getTemporalApi();
  const timeZone = T.Now.timeZoneId();
  return T.Instant.from(issuedIso)
    .toZonedDateTimeISO(timeZone)
    .add({ days: validityDays })
    .toInstant()
    .toString();
}

export function formatRelativeEventTime(iso: string): string {
  const T = getTemporalApi();
  const timeZone = T.Now.timeZoneId();
  const eventZdt = T.Instant.from(iso).toZonedDateTimeISO(timeZone);
  return eventZdt.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
