export function shouldShowCustomerQrIntro(params: URLSearchParams): boolean {
  return Boolean(params.get('qr')?.trim()) && !params.has('code');
}
