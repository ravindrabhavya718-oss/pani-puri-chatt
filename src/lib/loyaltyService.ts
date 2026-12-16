import { Temporal } from 'temporal-polyfill';
import type { Session } from '@supabase/supabase-js';
import type {
  LoyaltyCardPayload,
  Profile,
  QrTokenRecord,
  RewardVoucher,
  StampEvent,
  StampRecord,
  StallSettings,
  VendorDashboardPayload,
} from '../types/loyalty';
import {
  computeStampExpiryIso,
  evaluateRollingExpirations,
  STAMP_VALIDITY_DAYS,
} from './expiration';
import { isSupabaseConfigured, supabase } from './supabase';

const PENDING_QR_STORAGE_KEY = 'chatori_pending_qr';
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
      stamps_for_reward: 10,
      stamp_validity_days: 10,
      static_qr_cooldown_hours: 6,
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
    return JSON.parse(raw) as DemoStoreState;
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
    active_count: activeStamps.length,
    expired_count: state.stamps.filter((s) => s.status === 'expired').length,
    redeemed_count: state.stamps.filter((s) => s.status === 'redeemed').length,
    recent_events: state.events.slice(0, 20),
    vouchers: state.vouchers.slice(0, 10),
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

export async function signInWithGoogle(pendingQrCode?: string | null): Promise<void> {
  if (pendingQrCode) {
    savePendingQrCode(pendingQrCode);
  }

  if (!isSupabaseConfigured || !supabase) {
    const demo = loadDemoState();
    demo.signedIn = true;
    saveDemoState(demo);
    return;
  }

  const redirectUrl = new URL(window.location.href);
  if (pendingQrCode) {
    redirectUrl.searchParams.set('qr', pendingQrCode);
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectUrl.toString(),
      queryParams: {
        access_type: 'offline',
        prompt: 'select_account',
      },
    },
  });

  if (error) throw error;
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

export async function claimStampFromQr(rawCode: string): Promise<LoyaltyCardPayload> {
  const code = extractQrCodeFromScanInput(rawCode);
  if (!code) {
    throw new Error('Please provide or scan a valid stall QR code.');
  }

  if (!isSupabaseConfigured || !supabase) {
    const { state, expiredNow } = syncDemoExpirations(loadDemoState());
    const token = state.qrTokens.find(
      (t) => t.code.toUpperCase() === code.toUpperCase(),
    );

    if (!token) {
      throw new Error(
        `Unrecognized QR code "${code}". Use CHATORI-COUNTER-01 or generate one in Vendor Console.`,
      );
    }

    if (!token.is_active) {
      throw new Error('This QR code has already been used or deactivated.');
    }

    const now = Temporal.Now.instant();
    if (
      token.expires_at &&
      Temporal.Instant.compare(Temporal.Instant.from(token.expires_at), now) <= 0
    ) {
      token.is_active = false;
      saveDemoState(state);
      throw new Error('This QR code has expired. Please scan the latest QR at the stall.');
    }

    const issuedIso = now.toString();
    const expiresIso = computeStampExpiryIso(
      issuedIso,
      state.settings.stamp_validity_days,
    );

    const newStamp: StampRecord = {
      id: `demo-stamp-${crypto.randomUUID().slice(0, 8)}`,
      issued_at: issuedIso,
      expires_at: expiresIso,
      status: 'active',
    };

    token.uses_count += 1;
    if (token.max_uses && token.uses_count >= token.max_uses) {
      token.is_active = false;
    }

    const newEvent: StampEvent = {
      id: `ev-${crypto.randomUUID().slice(0, 8)}`,
      event_type: 'earned',
      delta: 1,
      note: `Scanned "${token.label}" — valid for ${state.settings.stamp_validity_days} days`,
      occurred_at: issuedIso,
    };

    const nextState: DemoStoreState = {
      ...state,
      stamps: [...state.stamps, newStamp],
      events: [newEvent, ...state.events],
    };
    saveDemoState(nextState);

    return {
      ...buildDemoCardPayload(nextState, expiredNow),
      scan_status: 'stamped',
      new_stamp: {
        id: newStamp.id,
        issued_at: newStamp.issued_at,
        expires_at: newStamp.expires_at,
      },
    };
  }

  const { data, error } = await supabase.rpc('claim_stamp', {
    p_qr_code: code,
  });
  if (error) throw error;
  return data as LoyaltyCardPayload;
}

export async function redeemRewardVoucher(): Promise<LoyaltyCardPayload> {
  if (!isSupabaseConfigured || !supabase) {
    const { state, expiredNow } = syncDemoExpirations(loadDemoState());
    const needed = state.settings.stamps_for_reward;
    const active = state.stamps
      .filter((s) => s.status === 'active')
      .toSorted((a, b) => a.expires_at.localeCompare(b.expires_at));

    if (active.length < needed) {
      throw new Error(
        `You need ${needed} active stamps to redeem (currently ${active.length} after checking expirations).`,
      );
    }

    const toRedeemIds = new Set(active.slice(0, needed).map((s) => s.id));
    const nowIso = Temporal.Now.instant().toString();
    const voucher: RewardVoucher = {
      id: `v-${crypto.randomUUID().slice(0, 8)}`,
      voucher_code: `PURI-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      stamps_used: needed,
      reward_description: state.settings.reward_description,
      status: 'ready',
      created_at: nowIso,
      claimed_at: null,
    };

    const nextState: DemoStoreState = {
      ...state,
      stamps: state.stamps.map((s) =>
        toRedeemIds.has(s.id)
          ? { ...s, status: 'redeemed', redeemed_at: nowIso }
          : s,
      ),
      vouchers: [voucher, ...state.vouchers],
      events: [
        {
          id: `ev-${crypto.randomUUID().slice(0, 8)}`,
          event_type: 'redeemed',
          delta: -needed,
          note: `Redeemed ${needed} stamps for voucher ${voucher.voucher_code}`,
          occurred_at: nowIso,
        },
        ...state.events,
      ],
    };
    saveDemoState(nextState);

    return {
      ...buildDemoCardPayload(nextState, expiredNow),
      new_voucher: voucher,
    };
  }

  const { data, error } = await supabase.rpc('redeem_reward');
  if (error) throw error;
  return data as LoyaltyCardPayload;
}

export async function unlockVendorAccess(pin: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    if (pin.trim() !== '1947') {
      throw new Error('Incorrect Stall Vendor PIN (default demo PIN is 1947).');
    }
    const state = loadDemoState();
    state.profile.role = 'vendor';
    saveDemoState(state);
    return;
  }

  const { error } = await supabase.rpc('unlock_vendor_role', { p_pin: pin });
  if (error) throw error;
}

export async function fetchVendorDashboard(): Promise<VendorDashboardPayload> {
  if (!isSupabaseConfigured || !supabase) {
    const { state, expiredNow } = syncDemoExpirations(loadDemoState());
    const now = Temporal.Now.instant();
    const soonCutoff = now.add({ hours: 48 });

    return {
      stats: {
        total_customers: 1,
        active_stamps: state.stamps.filter((s) => s.status === 'active').length,
        expired_stamps: state.stamps.filter((s) => s.status === 'expired').length,
        redeemed_stamps: state.stamps.filter((s) => s.status === 'redeemed').length,
        expiring_within_48h: state.stamps.filter(
          (s) =>
            s.status === 'active' &&
            Temporal.Instant.compare(
              Temporal.Instant.from(s.expires_at),
              soonCutoff,
            ) <= 0,
        ).length,
        swept_just_now: expiredNow,
      },
      qr_tokens: state.qrTokens,
      vouchers: state.vouchers.map((v) => ({
        id: v.id,
        voucher_code: v.voucher_code,
        reward_description: v.reward_description,
        status: v.status,
        created_at: v.created_at,
        claimed_at: v.claimed_at,
        customer_name: state.profile.full_name,
        customer_email: state.profile.email,
      })),
    };
  }

  const { data, error } = await supabase.rpc('vendor_get_dashboard');
  if (error) throw error;
  return data as VendorDashboardPayload;
}

export async function createVendorQrToken(
  label: string,
  tokenType: 'static_counter' | 'daily_rotating' | 'single_use',
  ttlMinutes = 30,
): Promise<QrTokenRecord> {
  if (!isSupabaseConfigured || !supabase) {
    const state = loadDemoState();
    const now = Temporal.Now.instant();
    const record: QrTokenRecord = {
      id: `qr-${crypto.randomUUID().slice(0, 8)}`,
      code: `CHAAT-${Math.random().toString(16).slice(2, 10).toUpperCase()}`,
      label: label.trim() || 'Stall Order QR',
      token_type: tokenType,
      is_active: true,
      max_uses: tokenType === 'single_use' ? 1 : null,
      uses_count: 0,
      expires_at:
        tokenType === 'single_use'
          ? now.add({ minutes: ttlMinutes }).toString()
          : tokenType === 'daily_rotating'
            ? now.add({ hours: 24 }).toString()
            : null,
      created_at: now.toString(),
    };

    state.qrTokens = [record, ...state.qrTokens];
    saveDemoState(state);
    return record;
  }

  const { data, error } = await supabase.rpc('vendor_create_qr', {
    p_label: label,
    p_token_type: tokenType,
    p_ttl_minutes: ttlMinutes,
  });
  if (error) throw error;
  return data as QrTokenRecord;
}

export async function claimCustomerVoucher(voucherCode: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    const state = loadDemoState();
    const target = state.vouchers.find(
      (v) => v.voucher_code.toUpperCase() === voucherCode.trim().toUpperCase(),
    );
    if (!target) throw new Error('Voucher code not found.');
    if (target.status !== 'ready') {
      throw new Error(`Voucher is already ${target.status}.`);
    }
    target.status = 'claimed';
    target.claimed_at = Temporal.Now.instant().toString();
    saveDemoState(state);
    return;
  }

  const { error } = await supabase.rpc('vendor_claim_voucher', {
    p_voucher_code: voucherCode,
  });
  if (error) throw error;
}

export async function seedTestBackdatedStamp(daysAgo: number): Promise<LoyaltyCardPayload> {
  if (!isSupabaseConfigured || !supabase) {
    const state = loadDemoState();
    const now = Temporal.Now.instant();
    const issued = now.subtract({ hours: Math.max(0, daysAgo) * 24 }).toString();
    const expires = computeStampExpiryIso(issued, state.settings.stamp_validity_days);

    const stamp: StampRecord = {
      id: `demo-seed-${crypto.randomUUID().slice(0, 6)}`,
      issued_at: issued,
      expires_at: expires,
      status: 'active',
    };

    state.stamps.push(stamp);
    state.events.unshift({
      id: `ev-${crypto.randomUUID().slice(0, 8)}`,
      event_type: 'earned',
      delta: 1,
      note: `Test stamp backdated ${daysAgo} day(s) ago`,
      occurred_at: issued,
    });

    const synced = syncDemoExpirations(state);
    return buildDemoCardPayload(synced.state, synced.expiredNow);
  }

  const { data, error } = await supabase.rpc('vendor_seed_test_stamp', {
    p_days_ago: daysAgo,
  });
  if (error) throw error;
  return data as LoyaltyCardPayload;
}

export function resetDemoEnvironment(): void {
  localStorage.removeItem(DEMO_STATE_STORAGE_KEY);
}
