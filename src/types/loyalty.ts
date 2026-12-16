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
  status: 'ready' | 'claimed' | 'cancelled';
  created_at: string;
  claimed_at: string | null;
}

export interface LoyaltyCardPayload {
  profile: Profile | null;
  settings: StallSettings;
  active_stamps: StampRecord[];
  active_count: number;
  expired_count: number;
  redeemed_count: number;
  recent_events: StampEvent[];
  vouchers: RewardVoucher[];
  server_time: string;
  expired_on_check?: number;
  scan_status?: 'stamped';
  new_stamp?: {
    id: string;
    issued_at: string;
    expires_at: string;
  };
  new_voucher?: RewardVoucher;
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
    expiring_within_48h: number;
    swept_just_now: number;
  };
  qr_tokens: QrTokenRecord[];
  vouchers: Array<{
    id: string;
    voucher_code: string;
    reward_description: string;
    status: 'ready' | 'claimed' | 'cancelled';
    created_at: string;
    claimed_at: string | null;
    customer_name: string | null;
    customer_email: string | null;
  }>;
}
