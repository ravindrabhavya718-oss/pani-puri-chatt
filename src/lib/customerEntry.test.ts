import { describe, expect, it } from 'vitest';
import { shouldShowCustomerQrIntro } from './customerEntry';

describe('customer QR intro entry', () => {
  it('shows the welcome intro for a direct QR visit', () => {
    expect(shouldShowCustomerQrIntro(new URLSearchParams('qr=CHATORI-COUNTER-01'))).toBe(
      true,
    );
  });

  it('does not replay the intro during an OAuth callback', () => {
    expect(
      shouldShowCustomerQrIntro(
        new URLSearchParams('qr=CHATORI-COUNTER-01&code=oauth-callback'),
      ),
    ).toBe(false);
  });

  it('does not show the customer intro for an empty QR value', () => {
    expect(shouldShowCustomerQrIntro(new URLSearchParams('qr='))).toBe(false);
  });
});
