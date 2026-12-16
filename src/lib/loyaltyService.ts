import { Temporal } from 'temporal-polyfill';
import type { Session } from '@supabase/supabase-js';
import type {
  LoyaltyCardPayload,
  Profile,
  QrTokenRecord,
  RewardVoucher,
  StampClaimRequest,
  StampEvent,
  StampRecord,
  StallSettings,
  VendorDashboardPayload,
  VendorCustomerSearchResult,
} from '../types/loyalty';
import {
  computeStampExpiryIso,
  evaluateRollingExpirations,
  STAMP_VALIDITY_DAYS,
} from './expiration';
import { isSupabaseConfigured, supabase } from './supabase';

export const PERMANENT_CUSTOMER_QR_CODE = 'CHATORI-COUNTER-01';
export const PERMANENT_CUSTOMER_ENTRY_URL =
  'https://ravindrabhavya718-oss.github.io/pani-puri-chatt/?qr=CHATORI-COUNTER-01';

const PENDING_QR_STORAGE_KEY = 'chatori_pending_qr';
const PENDING_PROFILE_NAME_STORAGE_KEY = 'chatori_pending_profile_name';
const DEMO_STATE_STORAGE_KEY = 'chatori_demo_loyalty_state_v1';

interface DemoStoreState {
  signedIn: boolean;
  profile: Profile;
  settings: StallSettings;
  stamps: StampRecord[];
  events: StampEvent[];
  vouchers: RewardVoucher[];
  qrTokens: QrTokenRecord[];
}

function createInitialDemoState(): DemoStoreState {
  const now = Temporal.Now.instant();
  const daysAgo = (d: number, hours = 0) =>
    now.subtract({ hours: d * 24 + hours }).toString();

  const s1Issued = daysAgo(9, 6); // expires in ~18h (critical warning)
  const s2Issued = daysAgo(7, 2); // expires in ~2d 22h (warning)
  const s3Issued = daysAgo(4, 0); // expires in 6d (fresh)
  const s4Issued = daysAgo(1, 3); // expires in ~8d 21h (fresh)
  const sOldExpired = daysAgo(12, 0); // already expired 2 days ago

  const stamps: StampRecord[] = [
    {
      id: 'demo-stamp-1',
      issued_at: s1Issued,
      expires_at: computeStampExpiryIso(s1Issued, STAMP_VALIDITY_DAYS),
      status: 'active',
    },
    {
      id: 'demo-stamp-2',
      issued_at: s2Issued,
      expires_at: computeStampExpiryIso(s2Issued, STAMP_VALIDITY_DAYS),
      status: 'active',
    },
    {
      id: 'demo-stamp-3',
      issued_at: s3Issued,
      expires_at: computeStampExpiryIso(s3Issued, STAMP_VALIDITY_DAYS),
      status: 'active',
    },
    {
      id: 'demo-stamp-4',
      issued_at: s4Issued,
      expires_at: computeStampExpiryIso(s4Issued, STAMP_VALIDITY_DAYS),
      status: 'active',
    },
    {
      id: 'demo-stamp-expired',
      issued_at: sOldExpired,
      expires_at: computeStampExpiryIso(sOldExpired, STAMP_VALIDITY_DAYS),
      status: 'active',
    },
  ];

  const events: StampEvent[] = [
    {
      id: 'ev-4',
      event_type: 'earned',
      delta: 1,
      note: 'Scanned "Main Pani Puri Counter QR" — valid for 10 days',
      occurred_at: s4Issued,
    },
    {
      id: 'ev-3',
      event_type: 'earned',
      delta: 1,
      note: 'Scanned "Main Pani Puri Counter QR" — valid for 10 days',
      occurred_at: s3Issued,
    },
    {
      id: 'ev-2',
      event_type: 'earned',
      delta: 1,
      note: 'Scanned "Main Pani Puri Counter QR" — valid for 10 days',
      occurred_at: s2Issued,
    },
    {
      id: 'ev-1',
      event_type: 'earned',
      delta: 1,
      note: 'Scanned "Main Pani Puri Counter QR" — valid for 10 days',
      occurred_at: s1Issued,
    },
    {
      id: 'ev-old',
      event_type: 'earned',
      delta: 1,
      note: 'Scanned "Main Pani Puri Counter QR" — valid for 10 days',
      occurred_at: sOldExpired,
    },
  ];

  return {
    signedIn: false,
    profile: {
      id: 'demo-google-user',
      email: 'aanya.chaatlover@gmail.com',
      full_name: 'Aanya Sharma',
      avatar_url: null,
      role: 'customer',
      created_at: daysAgo(15),
      updated_at: now.toString(),
    },
    settings: {
      stall_name:
        import.meta.env.VITE_STALL_NAME?.trim() ||
        'Chatori Gali — Pani Puri & Chaat',
      stamps_for_reward: 5,
      stamp_validity_days: 10,
      static_qr_cooldown_hours: 12,
      reward_description: '1 Free Special Plate of Crispy Pani Puri or Dahi Chaat',
    },
    stamps,
    events,
    vouchers: [],
    qrTokens: [
      {
        id: 'qr-static-1',
        code: 'CHATORI-COUNTER-01',
        label: 'Main Pani Puri Counter QR',
        token_type: 'static_counter',
        is_active: true,
        max_uses: null,
        uses_count: 18,
        expires_at: null,
        created_at: daysAgo(20),
      },
      {
        id: 'qr-daily-1',
        code: 'CHAAT-EVENING-99',
        label: 'Evening Rush Special QR',
        token_type: 'daily_rotating',
        is_active: true,
        max_uses: null,
        uses_count: 4,
        expires_at: now.add({ hours: 18 }).toString(),
        created_at: daysAgo(0, 2),
      },
    ],
  };
}

function loadDemoState(): DemoStoreState {
  const raw = localStorage.getItem(DEMO_STATE_STORAGE_KEY);
  if (!raw) {
    const fresh = createInitialDemoState();
    localStorage.setItem(DEMO_STATE_STORAGE_KEY, JSON.stringify(fresh));
    return fresh;
  }
  try {
    const state = JSON.parse(raw) as DemoStoreState;
    state.settings.stamps_for_reward = 5;
    state.settings.static_qr_cooldown_hours = 12;
    return state;
  } catch {
    const fresh = createInitialDemoState();
    localStorage.setItem(DEMO_STATE_STORAGE_KEY, JSON.stringify(fresh));
    return fresh;
  }
}

function saveDemoState(state: DemoStoreState): void {
  localStorage.setItem(DEMO_STATE_STORAGE_KEY, JSON.stringify(state));
}

function syncDemoExpirations(state: DemoStoreState): {
  state: DemoStoreState;
  expiredNow: number;
} {
  const evaluated = evaluateRollingExpirations(state.stamps);
  if (evaluated.deductedStamps.length === 0) {
    return { state, expiredNow: 0 };
  }

  const nextState: DemoStoreState = {
    ...state,
    stamps: evaluated.stamps,
    events: [...evaluated.deductionEvents, ...state.events].toSorted((a, b) =>
      b.occurred_at.localeCompare(a.occurred_at),
    ),
  };
  saveDemoState(nextState);
  return { state: nextState, expiredNow: evaluated.deductedStamps.length };
}

function buildDemoCardPayload(
  state: DemoStoreState,
  expiredNow = 0,
): LoyaltyCardPayload {
  const activeStamps = state.stamps
    .filter((s) => s.status === 'active')
    .toSorted((a, b) => a.expires_at.localeCompare(b.expires_at));

  return {
    profile: state.profile,
    settings: state.settings,
    active_stamps: activeStamps,
    stamp_history: state.stamps.filter((stamp) => stamp.status !== 'active'),
    active_count: activeStamps.length,
    expired_count: state.stamps.filter((s) => s.status === 'expired').length,
    redeemed_count: state.stamps.filter((s) => s.status === 'redeemed').length,
    recent_events: state.events.slice(0, 20),
    vouchers: state.vouchers.slice(0, 10),
    latest_claim_request: null,
    next_claim_at: null,
    server_time: Temporal.Now.instant().toString(),
    expired_on_check: expiredNow,
  };
}

export function savePendingQrCode(code: string | null): void {
  if (!code) {
    localStorage.removeItem(PENDING_QR_STORAGE_KEY);
    return;
  }
  localStorage.setItem(PENDING_QR_STORAGE_KEY, code.trim());
}

export function consumePendingQrCode(): string | null {
  const value = localStorage.getItem(PENDING_QR_STORAGE_KEY);
  if (value) {
    localStorage.removeItem(PENDING_QR_STORAGE_KEY);
  }
  return value;
}

export function savePendingProfileName(fullName: string): void {
  const cleanName = fullName.trim();
  if (cleanName) {
    sessionStorage.setItem(PENDING_PROFILE_NAME_STORAGE_KEY, cleanName);
  } else {
    sessionStorage.removeItem(PENDING_PROFILE_NAME_STORAGE_KEY);
  }
}

export function readPendingProfileName(): string | null {
  const fullName = sessionStorage.getItem(PENDING_PROFILE_NAME_STORAGE_KEY);
  return fullName?.trim() || null;
}

export function clearPendingProfileName(): void {
  sessionStorage.removeItem(PENDING_PROFILE_NAME_STORAGE_KEY);
}

export function extractQrCodeFromScanInput(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  try {
    const parsedUrl = new URL(trimmed, window.location.origin);
    const qrParam = parsedUrl.searchParams.get('qr');
    if (qrParam) return qrParam.trim();
  } catch {
    // Raw token code like CHATORI-COUNTER-01
  }

  return trimmed;
}

export async function getAuthSession(): Promise<Session | null> {
  if (!isSupabaseConfigured || !supabase) {
    const demo = loadDemoState();
    if (!demo.signedIn) return null;
    return {
      access_token: 'demo-token',
      refresh_token: 'demo-refresh',
      expires_in: 3600,
      token_type: 'bearer',
      user: {
        id: demo.profile.id,
        aud: 'authenticated',
        role: 'authenticated',
        email: demo.profile.email ?? undefined,
        app_metadata: { provider: 'google' },
        user_metadata: { full_name: demo.profile.full_name },
        created_at: demo.profile.created_at,
      },
    } as Session;
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function signInWithGoogle(
  pendingQrCode?: string | null,
  returnToVendorDashboard = false,
): Promise<void> {
  if (pendingQrCode) {
    savePendingQrCode(pendingQrCode);
  }

  if (!isSupabaseConfigured || !supabase) {
    const demo = loadDemoState();
    demo.signedIn = true;
    saveDemoState(demo);
    return;
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: buildOAuthRedirectUrl(
        import.meta.env.BASE_URL,
        window.location.origin,
        pendingQrCode,
        returnToVendorDashboard,
      ),
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });

  if (error) throw error;
}

export function buildOAuthRedirectUrl(
  baseUrl: string,
  origin: string,
  pendingQrCode?: string | null,
  returnToVendorDashboard = false,
): string {
  const redirectUrl = new URL(baseUrl, origin);
  if (pendingQrCode) redirectUrl.searchParams.set('qr', pendingQrCode);
  if (returnToVendorDashboard) redirectUrl.searchParams.set('next', 'vendor');
  return redirectUrl.toString();
}

export function buildCustomerEntryUrl(): string {
  return PERMANENT_CUSTOMER_ENTRY_URL;
}

export async function signOutUser(): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    const demo = loadDemoState();
    demo.signedIn = false;
    saveDemoState(demo);
    return;
  }

  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function fetchLoyaltyCard(): Promise<LoyaltyCardPayload> {
  if (!isSupabaseConfigured || !supabase) {
    const raw = loadDemoState();
    const { state, expiredNow } = syncDemoExpirations(raw);
    return buildDemoCardPayload(state, expiredNow);
  }

  const { data, error } = await supabase.rpc('get_loyalty_card');
  if (error) throw error;
  return data as LoyaltyCardPayload;
}

export async function requestStampClaim(rawCode: string): Promise<StampClaimRequest> {
  const code = extractQrCodeFromScanInput(rawCode);
  if (!code) {
    throw new Error('Please provide or scan a valid stall QR code.');
  }

  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      'Purchase claims require a configured Supabase backend and vendor approval. Demo mode cannot issue stamps.',
    );
  }

  const { data, error } = await supabase.rpc('request_stamp_claim', {
    p_qr_code: code,
  });
  if (error) throw error;
  return data as StampClaimRequest;
}

export async function saveProfileName(fullName: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Saving a customer profile requires the live Supabase backend.');
  }

  const { error } = await supabase.rpc('update_my_profile', {
    p_full_name: fullName.trim(),
  });
  if (error) throw error;
}

export async function approveStampClaim(requestId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Vendor approval requires the live Supabase backend.');
  }

  const { data, error } = await supabase.rpc('vendor_approve_stamp_request', {
    p_request_id: requestId,
  });
  if (error) throw error;
  requireRpcStatus(data, 'approved', 'The request expired before approval; no stamp was issued.');
}

export async function rejectStampClaim(requestId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Vendor approval requires the live Supabase backend.');
  }

  const { data, error } = await supabase.rpc('vendor_reject_stamp_request', {
    p_request_id: requestId,
  });
  if (error) throw error;
  requireRpcStatus(data, 'rejected', 'The request expired before it could be rejected.');
}

export async function searchVendorCustomers(
  query: string,
): Promise<VendorCustomerSearchResult[]> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Customer search requires the live Supabase backend.');
  }

  const { data, error } = await supabase.rpc('vendor_search_customers', {
    p_query: query,
  });
  if (error) throw error;
  return data as VendorCustomerSearchResult[];
}

export async function fetchVendorDashboard(): Promise<VendorDashboardPayload> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Vendor console requires the live Supabase backend.');
  }

  const { data, error } = await supabase.rpc('vendor_get_dashboard');
  if (error) throw error;
  return data as VendorDashboardPayload;
}

export async function claimCustomerVoucher(voucherCode: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Voucher redemption requires the live Supabase backend.');
  }

  const { data, error } = await supabase.rpc('vendor_claim_voucher', {
    p_voucher_code: voucherCode,
  });
  if (error) throw error;
  requireRpcStatus(data, 'claimed', 'This voucher has expired and cannot be redeemed.');
}

function requireRpcStatus(
  data: unknown,
  expectedStatus: string,
  errorMessage: string,
): void {
  if (
    !data ||
    typeof data !== 'object' ||
    !('status' in data) ||
    data.status !== expectedStatus
  ) {
    throw new Error(errorMessage);
  }
}

export function resetDemoEnvironment(): void {
  localStorage.removeItem(DEMO_STATE_STORAGE_KEY);
}
