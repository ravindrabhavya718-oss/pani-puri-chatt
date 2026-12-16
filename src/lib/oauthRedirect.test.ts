import { describe, expect, it } from 'vitest';
import {
  buildCustomerEntryUrl,
  buildOAuthRedirectUrl,
  PERMANENT_CUSTOMER_ENTRY_URL,
  PERMANENT_CUSTOMER_QR_CODE,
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
  it('preserves the exact permanent code and customer entry URL', () => {
    const target = new URL(buildCustomerEntryUrl());

    expect(PERMANENT_CUSTOMER_QR_CODE).toBe('CHATORI-COUNTER-01');
    expect(PERMANENT_CUSTOMER_ENTRY_URL).toBe(
      'https://ravindrabhavya718-oss.github.io/pani-puri-chatt/?qr=CHATORI-COUNTER-01',
    );
    expect(target.href).toBe(PERMANENT_CUSTOMER_ENTRY_URL);
    expect(target.hash).toBe('');
  });
});
