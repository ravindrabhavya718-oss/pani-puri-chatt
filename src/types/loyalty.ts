export type StampStatus = 'active' | 'expired' | 'redeemed';

export type StampEventType = 'earned' | 'expired' | 'redeemed';

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  avatar_url: string | null;
  role: 'customer' | 'vendor' | 'admin';
  created_at: string;
  updated_at: string;
}

export interface StallSettings {
  stall_name: string;
  stamps_for_reward: number;
  stamp_validity_days: number;
  static_qr_cooldown_hours: number;
  reward_description: string;
}

export interface StampRecord {
  id: string;
  issued_at: string;
  expires_at: string;
  status: StampStatus;
  expired_at?: string | null;
  redeemed_at?: string | null;
}

export interface StampEvent {
  id: string;
  stamp_id?: string | null;
  event_type: StampEventType;
  delta: number;
  note: string;
  occurred_at: string;
}

export interface RewardVoucher {
  id: string;
  voucher_code: string;
  stamps_used: number;
  reward_description: string;
  status: 'ready' | 'claimed' | 'cancelled' | 'expired';
  created_at: string;
  expires_at?: string;
  claimed_at: string | null;
}

export interface StampClaimRequest {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  requested_at: string;
  expires_at: string;
  resolved_at?: string | null;
  stamp_id?: string | null;
}

export interface LoyaltyCardPayload {
  profile: Profile | null;
  settings: StallSettings;
  active_stamps: StampRecord[];
  stamp_history?: StampRecord[];
  active_count: number;
  expired_count: number;
  redeemed_count: number;
  recent_events: StampEvent[];
  vouchers: RewardVoucher[];
  latest_claim_request?: StampClaimRequest | null;
  next_claim_at?: string | null;
  server_time: string;
  expired_on_check?: number;
}

export interface QrTokenRecord {
  id: string;
  code: string;
  label: string;
  token_type: 'static_counter' | 'daily_rotating' | 'single_use';
  is_active: boolean;
  max_uses: number | null;
  uses_count: number;
  expires_at: string | null;
  created_at: string;
}

export interface VendorDashboardPayload {
  stats: {
    total_customers: number;
    active_stamps: number;
    expired_stamps: number;
    redeemed_stamps: number;
    total_rewards_issued: number;
    total_rewards_redeemed: number;
    pending_claims: number;
    swept_just_now: number;
  };
  qr_tokens: QrTokenRecord[];
  vouchers: Array<{
    id: string;
    voucher_code: string;
    reward_description: string;
    status: 'ready' | 'claimed' | 'cancelled' | 'expired';
    created_at: string;
    expires_at: string;
    claimed_at: string | null;
    customer_name: string | null;
    customer_email: string | null;
  }>;
  pending_claims: Array<{
    id: string;
    customer_id: string;
    customer_name: string | null;
    customer_email: string | null;
    qr_label: string;
    requested_at: string;
    expires_at: string;
  }>;
  recent_activity: Array<{
    id: string;
    event_type: StampEventType;
    delta: number;
    note: string;
    occurred_at: string;
    customer_name: string | null;
    customer_email: string | null;
  }>;
}

export interface VendorCustomerSearchResult {
  id: string;
  full_name: string | null;
  email: string | null;
  created_at: string;
  active_count: number;
  expired_count: number;
  redeemed_count: number;
  stamp_history: StampRecord[];
  recent_events: StampEvent[];
}
