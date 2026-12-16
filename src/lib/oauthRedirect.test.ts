import { describe, expect, it } from 'vitest';
import {
  buildCustomerEntryUrl,
  buildOAuthRedirectUrl,
} from './loyaltyService';

describe('Google OAuth redirect URL', () => {
  it('uses the Pages base path without a hash-router fragment', () => {
    const callback = new URL(
      buildOAuthRedirectUrl(
        '/pani-puri-chatt/',
        'https://ravindrabhavya718-oss.github.io',
        'CHATORI-COUNTER-01',
      ),
    );

    expect(callback.origin).toBe('https://ravindrabhavya718-oss.github.io');
    expect(callback.pathname).toBe('/pani-puri-chatt/');
    expect(callback.searchParams.get('qr')).toBe('CHATORI-COUNTER-01');
    expect(callback.hash).toBe('');
  });

  it('omits the QR query when sign-in starts without a scan', () => {
    const callback = new URL(
      buildOAuthRedirectUrl('/pani-puri-chatt/', 'https://example.test'),
    );

    expect(callback.search).toBe('');
    expect(callback.hash).toBe('');
  });

  it('preserves only the fixed vendor destination through OAuth', () => {
    const callback = new URL(
      buildOAuthRedirectUrl(
        '/pani-puri-chatt/',
        'https://example.test',
        null,
        true,
      ),
    );

    expect(callback.searchParams.get('next')).toBe('vendor');
    expect(callback.hash).toBe('');
  });
});

describe('customer QR destination', () => {
  it('always points to the customer base URL and never a vendor hash route', () => {
    const target = new URL(
      buildCustomerEntryUrl(
        '/pani-puri-chatt/',
        'https://example.test',
        'COUNTER-QR',
      ),
    );

    expect(target.pathname).toBe('/pani-puri-chatt/');
    expect(target.searchParams.get('qr')).toBe('COUNTER-QR');
    expect(target.hash).toBe('');
  });
});
