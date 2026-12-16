import { describe, expect, it } from 'vitest';
import {
  computeStampExpiryIso,
  describeStampExpiration,
  evaluateRollingExpirations,
} from './expiration';
import type { StampRecord } from '../types/loyalty';

describe('10-day rolling stamp expiration policy', () => {
  it('computes an exact 10-day expiry timestamp', () => {
    const issued = '2026-12-01T12:00:00Z';
    const expires = computeStampExpiryIso(issued, 10);
    expect(expires).toBe('2026-12-11T12:00:00Z');
  });

  it('deducts only stamps older than 10 days while keeping newer stamps active', () => {
    const stamps: StampRecord[] = [
      {
        id: 'stamp-old-1',
        issued_at: '2026-12-01T10:00:00Z',
        expires_at: '2026-12-11T10:00:00Z',
        status: 'active',
      },
      {
        id: 'stamp-exact-boundary',
        issued_at: '2026-12-06T12:00:00Z',
        expires_at: '2026-12-16T12:00:00Z',
        status: 'active',
      },
      {
        id: 'stamp-fresh-1',
        issued_at: '2026-12-14T18:00:00Z',
        expires_at: '2026-12-24T18:00:00Z',
        status: 'active',
      },
    ];

    const result = evaluateRollingExpirations(stamps, '2026-12-16T12:00:00Z');

    expect(result.deductedStamps.map((s) => s.id)).toEqual([
      'stamp-old-1',
      'stamp-exact-boundary',
    ]);
    expect(result.activeStamps.map((s) => s.id)).toEqual(['stamp-fresh-1']);
    expect(result.deductionEvents).toHaveLength(2);
    expect(result.deductionEvents[0].delta).toBe(-1);
    expect(result.deductionEvents[0].event_type).toBe('expired');
  });

  it('classifies urgency levels accurately as stamps approach 10 days', () => {
    const ref = '2026-12-16T12:00:00Z';

    const fresh = describeStampExpiration(
      {
        issued_at: '2026-12-15T12:00:00Z',
        expires_at: '2026-12-25T12:00:00Z',
        status: 'active',
      },
      10,
      ref,
    );
    expect(fresh.urgency).toBe('fresh');
    expect(fresh.remainingDays).toBe(9);

    const warning = describeStampExpiration(
      {
        issued_at: '2026-12-08T12:00:00Z',
        expires_at: '2026-12-18T12:00:00Z',
        status: 'active',
      },
      10,
      ref,
    );
    expect(warning.urgency).toBe('warning');

    const critical = describeStampExpiration(
      {
        issued_at: '2026-12-06T20:00:00Z',
        expires_at: '2026-12-16T20:00:00Z',
        status: 'active',
      },
      10,
      ref,
    );
    expect(critical.urgency).toBe('critical');
    expect(critical.remainingLabel).toBe('8h 0m left');
  });
});
