import { describe, expect, it } from 'vitest';
import { buildOAuthRedirectUrl } from './loyaltyService';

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
});
