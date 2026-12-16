-- Chatori Gali Pani Puri & Chaat Digital Loyalty System
-- Rolling 10-day stamp expiration + Google OAuth profile sync + tamper-proof RPCs

create extension if not exists pgcrypto with schema extensions;

-- 1. Customer & Vendor Profiles (populated automatically from Google OAuth)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  role text not null default 'customer' check (role in ('customer', 'vendor', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Vendors can view customer profiles"
  on public.profiles for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vendor', 'admin')
    )
  );

create policy "Users can update own display name"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = (select role from public.profiles where id = auth.uid())
  );

-- Auto-create profile when a customer signs in via Google OAuth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(coalesce(new.email, 'Chaat Lover'), '@', 1)
    ),
    coalesce(
      new.raw_user_meta_data ->> 'avatar_url',
      new.raw_user_meta_data ->> 'picture'
    )
  )
  on conflict (id) do update
  set
    email = excluded.email,
    full_name = coalesce(excluded.full_name, public.profiles.full_name),
    avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. Stall Configuration (single-row settings table)
create table if not exists public.stall_settings (
  id int primary key default 1 check (id = 1),
  stall_name text not null default 'Chatori Gali — Artisanal Pani Puri & Chaat',
  stamps_for_reward int not null default 10 check (stamps_for_reward between 3 and 20),
  stamp_validity_days int not null default 10 check (stamp_validity_days between 1 and 90),
  static_qr_cooldown_hours int not null default 6 check (static_qr_cooldown_hours >= 0),
  reward_description text not null default '1 Free Special Plate of Crispy Pani Puri or Dahi Chaat',
  vendor_pin_hash text not null default extensions.crypt('1947', extensions.gen_salt('bf')),
  updated_at timestamptz not null default now()
);

alter table public.stall_settings enable row level security;

create policy "Anyone signed in can read public stall settings"
  on public.stall_settings for select
  using (auth.role() in ('authenticated', 'anon'));

-- Hide vendor_pin_hash from direct REST reads via a safe view/RPC; revoke column select if needed
revoke select (vendor_pin_hash) on public.stall_settings from anon, authenticated;

insert into public.stall_settings (id)
values (1)
on conflict (id) do nothing;

-- 3. QR Tokens (counter static QR, daily rotating QR, or single-use order QR)
create table if not exists public.qr_tokens (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  label text not null default 'Main Stall Counter QR',
  token_type text not null default 'static_counter' check (token_type in ('static_counter', 'daily_rotating', 'single_use')),
  is_active boolean not null default true,
  max_uses int,
  uses_count int not null default 0,
  expires_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.qr_tokens enable row level security;

create policy "Vendors can manage QR tokens"
  on public.qr_tokens for all
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vendor', 'admin')
    )
  );

-- 4. Reward Redemptions
create table if not exists public.reward_redemptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  voucher_code text not null unique,
  stamps_used int not null,
  reward_description text not null,
  status text not null default 'ready' check (status in ('ready', 'claimed', 'cancelled')),
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  claimed_by uuid references public.profiles(id) on delete set null
);

alter table public.reward_redemptions enable row level security;

create policy "Users can view own reward vouchers"
  on public.reward_redemptions for select
  using (auth.uid() = user_id);

create policy "Vendors can view all reward vouchers"
  on public.reward_redemptions for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vendor', 'admin')
    )
  );

-- 5. Individual Loyalty Stamps (each stamp carries a 10-day validity window)
create table if not exists public.stamps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  qr_token_id uuid references public.qr_tokens(id) on delete set null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'expired', 'redeemed')),
  expired_at timestamptz,
  redeemed_at timestamptz,
  reward_redemption_id uuid references public.reward_redemptions(id) on delete set null
);

create index if not exists idx_stamps_user_status_expires
  on public.stamps (user_id, status, expires_at);

create index if not exists idx_stamps_active_expires
  on public.stamps (expires_at)
  where status = 'active';

alter table public.stamps enable row level security;

create policy "Users can view own stamps"
  on public.stamps for select
  using (auth.uid() = user_id);

create policy "Vendors can view all stamps"
  on public.stamps for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vendor', 'admin')
    )
  );

-- 6. Immutable Stamp Activity & Deduction Ledger
create table if not exists public.stamp_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  stamp_id uuid references public.stamps(id) on delete set null,
  event_type text not null check (event_type in ('earned', 'expired', 'redeemed')),
  delta int not null,
  note text not null default '',
  occurred_at timestamptz not null default now()
);

create index if not exists idx_stamp_events_user_occurred
  on public.stamp_events (user_id, occurred_at desc);

alter table public.stamp_events enable row level security;

create policy "Users can view own stamp ledger"
  on public.stamp_events for select
  using (auth.uid() = user_id);

create policy "Vendors can view all stamp events"
  on public.stamp_events for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role in ('vendor', 'admin')
    )
  );

-- 7. Core Rolling Expiration Engine (10-Day Policy)
-- Deducts any specific stamp whose 10-day validity window has elapsed without redemption.
create or replace function public.expire_stale_stamps(p_user_id uuid default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expired_count int := 0;
begin
  with expired_rows as (
    update public.stamps s
    set
      status = 'expired',
      expired_at = now()
    where s.status = 'active'
      and s.expires_at <= now()
      and (p_user_id is null or s.user_id = p_user_id)
    returning s.id, s.user_id, s.issued_at, s.expires_at
  ),
  logged as (
    insert into public.stamp_events (user_id, stamp_id, event_type, delta, note, occurred_at)
    select
      er.user_id,
      er.id,
      'expired',
      -1,
      format(
        'Stamp earned on %s expired after 10 days without a new visit/redemption',
        to_char(er.issued_at at time zone 'UTC', 'Mon DD, YYYY')
      ),
      er.expires_at
    from expired_rows er
    returning 1
  )
  select count(*) into v_expired_count from logged;

  return coalesce(v_expired_count, 0);
end;
$$;

create or replace function public.expire_all_stale_stamps()
returns int
language sql
security definer
set search_path = public
as $$
  select public.expire_stale_stamps(null);
$$;

-- Restrict bulk cron function from direct anonymous web calls; allow service_role / postgres
revoke all on function public.expire_all_stale_stamps() from public;
grant execute on function public.expire_all_stale_stamps() to service_role;

-- 8. Helper to build a customer's complete loyalty card JSON payload
create or replace function public._build_loyalty_card_payload(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile jsonb;
  v_settings jsonb;
  v_active_stamps jsonb;
  v_recent_events jsonb;
  v_vouchers jsonb;
  v_expired_count int;
  v_redeemed_count int;
begin
  select to_jsonb(p.*) into v_profile
  from public.profiles p
  where p.id = p_user_id;

  select jsonb_build_object(
    'stall_name', s.stall_name,
    'stamps_for_reward', s.stamps_for_reward,
    'stamp_validity_days', s.stamp_validity_days,
    'static_qr_cooldown_hours', s.static_qr_cooldown_hours,
    'reward_description', s.reward_description
  ) into v_settings
  from public.stall_settings s
  where s.id = 1;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', st.id,
        'issued_at', st.issued_at,
        'expires_at', st.expires_at,
        'status', st.status
      )
      order by st.expires_at asc
    ),
    '[]'::jsonb
  ) into v_active_stamps
  from public.stamps st
  where st.user_id = p_user_id
    and st.status = 'active'
    and st.expires_at > now();

  select count(*) into v_expired_count
  from public.stamps st
  where st.user_id = p_user_id and st.status = 'expired';

  select count(*) into v_redeemed_count
  from public.stamps st
  where st.user_id = p_user_id and st.status = 'redeemed';

  select coalesce(
    jsonb_agg(ev_row),
    '[]'::jsonb
  ) into v_recent_events
  from (
    select jsonb_build_object(
      'id', se.id,
      'event_type', se.event_type,
      'delta', se.delta,
      'note', se.note,
      'occurred_at', se.occurred_at
    ) as ev_row
    from public.stamp_events se
    where se.user_id = p_user_id
    order by se.occurred_at desc
    limit 20
  ) sub;

  select coalesce(
    jsonb_agg(v_row),
    '[]'::jsonb
  ) into v_vouchers
  from (
    select jsonb_build_object(
      'id', rr.id,
      'voucher_code', rr.voucher_code,
      'stamps_used', rr.stamps_used,
      'reward_description', rr.reward_description,
      'status', rr.status,
      'created_at', rr.created_at,
      'claimed_at', rr.claimed_at
    ) as v_row
    from public.reward_redemptions rr
    where rr.user_id = p_user_id
    order by rr.created_at desc
    limit 10
  ) vsub;

  return jsonb_build_object(
    'profile', v_profile,
    'settings', v_settings,
    'active_stamps', v_active_stamps,
    'active_count', jsonb_array_length(v_active_stamps),
    'expired_count', v_expired_count,
    'redeemed_count', v_redeemed_count,
    'recent_events', v_recent_events,
    'vouchers', v_vouchers,
    'server_time', now()
  );
end;
$$;

revoke all on function public._build_loyalty_card_payload(uuid) from public;

-- 9. Get Customer Loyalty Card (auto-checks & deducts expired stamps on read)
create or replace function public.get_loyalty_card()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_expired_now int;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  v_expired_now := public.expire_stale_stamps(v_user_id);

  return public._build_loyalty_card_payload(v_user_id) || jsonb_build_object(
    'expired_on_check', v_expired_now
  );
end;
$$;

grant execute on function public.get_loyalty_card() to authenticated;

-- 10. Claim Stamp on QR Scan (checks expiration timestamps first, then awards 10-day stamp)
create or replace function public.claim_stamp(p_qr_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_clean_code text := trim(coalesce(p_qr_code, ''));
  v_token public.qr_tokens%rowtype;
  v_settings public.stall_settings%rowtype;
  v_expired_now int := 0;
  v_last_scan_at timestamptz;
  v_new_stamp public.stamps%rowtype;
  v_next_allowed timestamptz;
begin
  if v_user_id is null then
    raise exception 'Please sign in with Google to verify your identity and collect a stamp.';
  end if;

  if v_clean_code = '' then
    raise exception 'Invalid QR code: no stall code was provided.';
  end if;

  -- Step A: Run rolling 10-day expiration check on scan
  v_expired_now := public.expire_stale_stamps(v_user_id);

  -- Step B: Load stall rules
  select * into v_settings from public.stall_settings where id = 1;

  -- Step C: Lock and verify QR token
  select * into v_token
  from public.qr_tokens
  where code = v_clean_code
  for update;

  if not found then
    raise exception 'Unrecognized QR code "%". Ask the stall vendor for a fresh counter QR.', v_clean_code;
  end if;

  if not v_token.is_active then
    raise exception 'This QR code has been deactivated or already used.';
  end if;

  if v_token.expires_at is not null and v_token.expires_at <= now() then
    update public.qr_tokens set is_active = false where id = v_token.id;
    raise exception 'This QR code has expired. Please scan the latest QR at the stall.';
  end if;

  if v_token.max_uses is not null and v_token.uses_count >= v_token.max_uses then
    update public.qr_tokens set is_active = false where id = v_token.id;
    raise exception 'This single-use QR code has already been claimed.';
  end if;

  -- Step D: Cooldown guard for static/daily counter QR codes so customers cannot double-scan immediately
  if v_token.token_type in ('static_counter', 'daily_rotating')
     and v_settings.static_qr_cooldown_hours > 0 then
    select max(s.issued_at) into v_last_scan_at
    from public.stamps s
    where s.user_id = v_user_id
      and s.qr_token_id = v_token.id;

    if v_last_scan_at is not null then
      v_next_allowed := v_last_scan_at + make_interval(hours => v_settings.static_qr_cooldown_hours);
      if now() < v_next_allowed then
        raise exception 'Stamp already recorded for this visit! Next counter scan available at %.',
          to_char(v_next_allowed at time zone 'UTC', 'HH24:MI "UTC" (Mon DD)');
      end if;
    end if;
  end if;

  -- Step E: Issue stamp with 10-day validity
  insert into public.stamps (user_id, qr_token_id, issued_at, expires_at, status)
  values (
    v_user_id,
    v_token.id,
    now(),
    now() + make_interval(days => v_settings.stamp_validity_days),
    'active'
  )
  returning * into v_new_stamp;

  -- Step F: Update QR token usage
  update public.qr_tokens
  set
    uses_count = uses_count + 1,
    is_active = case
      when max_uses is not null and uses_count + 1 >= max_uses then false
      else is_active
    end
  where id = v_token.id;

  -- Step G: Record audit event
  insert into public.stamp_events (user_id, stamp_id, event_type, delta, note)
  values (
    v_user_id,
    v_new_stamp.id,
    'earned',
    1,
    format('Scanned "%s" — valid for %s days', v_token.label, v_settings.stamp_validity_days)
  );

  return public._build_loyalty_card_payload(v_user_id) || jsonb_build_object(
    'scan_status', 'stamped',
    'expired_on_check', v_expired_now,
    'new_stamp', jsonb_build_object(
      'id', v_new_stamp.id,
      'issued_at', v_new_stamp.issued_at,
      'expires_at', v_new_stamp.expires_at
    )
  );
end;
$$;

grant execute on function public.claim_stamp(text) to authenticated;

-- 11. Redeem Reward once customer reaches required active stamps
create or replace function public.redeem_reward()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_settings public.stall_settings%rowtype;
  v_expired_now int := 0;
  v_stamp_ids uuid[];
  v_redemption public.reward_redemptions%rowtype;
  v_voucher_code text;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  v_expired_now := public.expire_stale_stamps(v_user_id);
  select * into v_settings from public.stall_settings where id = 1;

  select array_agg(id) into v_stamp_ids
  from (
    select id
    from public.stamps
    where user_id = v_user_id
      and status = 'active'
      and expires_at > now()
    order by expires_at asc
    limit v_settings.stamps_for_reward
    for update
  ) picked;

  if coalesce(array_length(v_stamp_ids, 1), 0) < v_settings.stamps_for_reward then
    raise exception 'You need % active stamps to redeem a reward (currently % active after checking expirations).',
      v_settings.stamps_for_reward,
      coalesce(array_length(v_stamp_ids, 1), 0);
  end if;

  v_voucher_code := 'PURI-' || upper(substr(encode(extensions.gen_random_bytes(4), 'hex'), 1, 6));

  insert into public.reward_redemptions (
    user_id,
    voucher_code,
    stamps_used,
    reward_description,
    status
  )
  values (
    v_user_id,
    v_voucher_code,
    v_settings.stamps_for_reward,
    v_settings.reward_description,
    'ready'
  )
  returning * into v_redemption;

  update public.stamps
  set
    status = 'redeemed',
    redeemed_at = now(),
    reward_redemption_id = v_redemption.id
  where id = any(v_stamp_ids);

  insert into public.stamp_events (user_id, event_type, delta, note)
  values (
    v_user_id,
    'redeemed',
    -v_settings.stamps_for_reward,
    format('Redeemed %s stamps for voucher %s', v_settings.stamps_for_reward, v_voucher_code)
  );

  return public._build_loyalty_card_payload(v_user_id) || jsonb_build_object(
    'expired_on_check', v_expired_now,
    'new_voucher', to_jsonb(v_redemption)
  );
end;
$$;

grant execute on function public.redeem_reward() to authenticated;

-- 12. Vendor Role Unlock (for self-hosted stall tablet / owner setup)
create or replace function public.unlock_vendor_role(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_hash text;
begin
  if v_user_id is null then
    raise exception 'Sign in with Google first.';
  end if;

  select vendor_pin_hash into v_hash from public.stall_settings where id = 1;
  if extensions.crypt(coalesce(p_pin, ''), v_hash) <> v_hash then
    raise exception 'Incorrect Stall Vendor PIN.';
  end if;

  update public.profiles
  set role = 'vendor', updated_at = now()
  where id = v_user_id;

  return jsonb_build_object('role', 'vendor', 'unlocked', true);
end;
$$;

grant execute on function public.unlock_vendor_role(text) to authenticated;

-- Helper guard for vendor RPCs
create or replace function public._assert_vendor()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select role into v_role from public.profiles where id = v_user_id;
  if v_role not in ('vendor', 'admin') then
    raise exception 'Vendor access required';
  end if;

  return v_user_id;
end;
$$;

revoke all on function public._assert_vendor() from public;

-- 13. Vendor: Generate new Counter / Single-Use QR Code
create or replace function public.vendor_create_qr(
  p_label text,
  p_token_type text default 'single_use',
  p_ttl_minutes int default 30
)
returns public.qr_tokens
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_code text;
  v_max_uses int := null;
  v_expires timestamptz := null;
  v_created public.qr_tokens;
begin
  if p_token_type not in ('static_counter', 'daily_rotating', 'single_use') then
    raise exception 'Unsupported QR token type';
  end if;

  v_code := 'CHAAT-' || upper(substr(encode(extensions.gen_random_bytes(5), 'hex'), 1, 8));

  if p_token_type = 'single_use' then
    v_max_uses := 1;
    v_expires := now() + make_interval(mins => greatest(1, coalesce(p_ttl_minutes, 30)));
  elsif p_token_type = 'daily_rotating' then
    v_expires := now() + interval '24 hours';
  end if;

  insert into public.qr_tokens (code, label, token_type, max_uses, expires_at, created_by)
  values (
    v_code,
    coalesce(nullif(trim(p_label), ''), 'Stall Order QR'),
    p_token_type,
    v_max_uses,
    v_expires,
    v_vendor_id
  )
  returning * into v_created;

  return v_created;
end;
$$;

grant execute on function public.vendor_create_qr(text, text, int) to authenticated;

-- 14. Vendor: Claim a customer's free chaat voucher
create or replace function public.vendor_claim_voucher(p_voucher_code text)
returns public.reward_redemptions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_voucher public.reward_redemptions;
begin
  select * into v_voucher
  from public.reward_redemptions
  where upper(voucher_code) = upper(trim(coalesce(p_voucher_code, '')))
  for update;

  if not found then
    raise exception 'Voucher code not found.';
  end if;

  if v_voucher.status <> 'ready' then
    raise exception 'Voucher is already %.', v_voucher.status;
  end if;

  update public.reward_redemptions
  set
    status = 'claimed',
    claimed_at = now(),
    claimed_by = v_vendor_id
  where id = v_voucher.id
  returning * into v_voucher;

  return v_voucher;
end;
$$;

grant execute on function public.vendor_claim_voucher(text) to authenticated;

-- 15. Vendor: Dashboard Summary & Live Expiration Sweep
create or replace function public.vendor_get_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_expired_swept int;
  v_tokens jsonb;
  v_vouchers jsonb;
  v_stats jsonb;
begin
  v_expired_swept := public.expire_all_stale_stamps();

  select coalesce(jsonb_agg(t_row), '[]'::jsonb) into v_tokens
  from (
    select to_jsonb(qt.*) as t_row
    from public.qr_tokens qt
    order by qt.is_active desc, qt.created_at desc
    limit 20
  ) sub;

  select coalesce(jsonb_agg(v_row), '[]'::jsonb) into v_vouchers
  from (
    select jsonb_build_object(
      'id', rr.id,
      'voucher_code', rr.voucher_code,
      'reward_description', rr.reward_description,
      'status', rr.status,
      'created_at', rr.created_at,
      'claimed_at', rr.claimed_at,
      'customer_name', p.full_name,
      'customer_email', p.email
    ) as v_row
    from public.reward_redemptions rr
    join public.profiles p on p.id = rr.user_id
    order by rr.status asc, rr.created_at desc
    limit 20
  ) vsub;

  select jsonb_build_object(
    'total_customers', (select count(*) from public.profiles),
    'active_stamps', (select count(*) from public.stamps where status = 'active'),
    'expired_stamps', (select count(*) from public.stamps where status = 'expired'),
    'redeemed_stamps', (select count(*) from public.stamps where status = 'redeemed'),
    'expiring_within_48h', (
      select count(*) from public.stamps
      where status = 'active' and expires_at <= now() + interval '48 hours'
    ),
    'swept_just_now', v_expired_swept
  ) into v_stats;

  return jsonb_build_object(
    'stats', v_stats,
    'qr_tokens', v_tokens,
    'vouchers', v_vouchers
  );
end;
$$;

grant execute on function public.vendor_get_dashboard() to authenticated;

-- 16. Vendor: Seed a test stamp N days ago so owner can test the 10-day rolling expiration live
create or replace function public.vendor_seed_test_stamp(p_days_ago int default 11)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_settings public.stall_settings%rowtype;
  v_issued timestamptz := now() - make_interval(days => greatest(0, p_days_ago));
  v_expires timestamptz;
  v_stamp public.stamps;
begin
  select * into v_settings from public.stall_settings where id = 1;
  v_expires := v_issued + make_interval(days => v_settings.stamp_validity_days);

  insert into public.stamps (user_id, issued_at, expires_at, status)
  values (v_vendor_id, v_issued, v_expires, 'active')
  returning * into v_stamp;

  insert into public.stamp_events (user_id, stamp_id, event_type, delta, note, occurred_at)
  values (
    v_vendor_id,
    v_stamp.id,
    'earned',
    1,
    format('Test stamp backdated %s day(s) ago', p_days_ago),
    v_issued
  );

  return public.get_loyalty_card();
end;
$$;

grant execute on function public.vendor_seed_test_stamp(int) to authenticated;
