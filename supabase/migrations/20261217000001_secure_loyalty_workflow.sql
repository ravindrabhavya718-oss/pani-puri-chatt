begin;

alter table public.stall_settings
  alter column stamps_for_reward set default 5,
  alter column static_qr_cooldown_hours set default 12,
  drop column if exists vendor_pin_hash;

insert into public.stall_settings (
  id,
  stamps_for_reward,
  stamp_validity_days,
  static_qr_cooldown_hours
)
values (1, 5, 10, 12)
on conflict (id) do update
set stamps_for_reward = excluded.stamps_for_reward,
    stamp_validity_days = excluded.stamp_validity_days,
    static_qr_cooldown_hours = excluded.static_qr_cooldown_hours,
    updated_at = clock_timestamp();

drop function if exists public.unlock_vendor_role(text);

update public.profiles
set role = 'customer',
    updated_at = clock_timestamp()
where role in ('vendor', 'admin');

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url)
  values (
    new.id,
    new.email,
    nullif(trim(coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      ''
    )), ''),
    coalesce(
      new.raw_user_meta_data ->> 'avatar_url',
      new.raw_user_meta_data ->> 'picture'
    )
  )
  on conflict (id) do update
  set email = excluded.email,
      avatar_url = coalesce(excluded.avatar_url, public.profiles.avatar_url),
      updated_at = clock_timestamp();

  return new;
end;
$$;

create or replace function public._assert_vendor()
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text := coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '');
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if v_role not in ('vendor', 'admin') then
    raise exception 'Vendor access required';
  end if;

  return v_user_id;
end;
$$;

revoke all on function public._assert_vendor() from public, anon, authenticated;

drop policy if exists "Vendors can view customer profiles" on public.profiles;
create policy "Vendors can view customer profiles"
  on public.profiles for select
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('vendor', 'admin'));

drop policy if exists "Vendors can view all stamps" on public.stamps;
create policy "Vendors can view all stamps"
  on public.stamps for select
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('vendor', 'admin'));

drop policy if exists "Vendors can view all stamp events" on public.stamp_events;
create policy "Vendors can view all stamp events"
  on public.stamp_events for select
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('vendor', 'admin'));

drop policy if exists "Vendors can view all reward vouchers" on public.reward_redemptions;
create policy "Vendors can view all reward vouchers"
  on public.reward_redemptions for select
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('vendor', 'admin'));

drop policy if exists "Vendors can manage QR tokens" on public.qr_tokens;
create policy "Vendors can manage QR tokens"
  on public.qr_tokens for all
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('vendor', 'admin'))
  with check ((auth.jwt() -> 'app_metadata' ->> 'role') in ('vendor', 'admin'));

revoke all on table
  public.profiles,
  public.stamps,
  public.stamp_events,
  public.reward_redemptions,
  public.qr_tokens
from public, anon, authenticated;

grant select on table
  public.profiles,
  public.stamps,
  public.stamp_events,
  public.reward_redemptions,
  public.qr_tokens
to authenticated;

alter table public.reward_redemptions
  add column if not exists expires_at timestamptz;

update public.reward_redemptions
set expires_at = clock_timestamp() + interval '30 days'
where expires_at is null;

alter table public.reward_redemptions
  alter column expires_at set default (now() + interval '30 days'),
  alter column expires_at set not null;

alter table public.reward_redemptions
  drop constraint if exists reward_redemptions_status_check;

alter table public.reward_redemptions
  add constraint reward_redemptions_status_check
  check (status in ('ready', 'claimed', 'cancelled', 'expired'));

create table if not exists public.stamp_claim_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  qr_token_id uuid not null references public.qr_tokens(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'expired')),
  requested_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_at timestamptz
);

create unique index if not exists idx_stamp_claim_one_pending_per_user
  on public.stamp_claim_requests (user_id)
  where status = 'pending';

create index if not exists idx_stamp_claim_pending_expiry
  on public.stamp_claim_requests (expires_at)
  where status = 'pending';

alter table public.stamp_claim_requests enable row level security;

drop policy if exists "Customers can view own claim requests"
  on public.stamp_claim_requests;
create policy "Customers can view own claim requests"
  on public.stamp_claim_requests for select
  using (auth.uid() = user_id);

drop policy if exists "Vendors can view claim requests"
  on public.stamp_claim_requests;
create policy "Vendors can view claim requests"
  on public.stamp_claim_requests for select
  using ((auth.jwt() -> 'app_metadata' ->> 'role') in ('vendor', 'admin'));

revoke all on table public.stamp_claim_requests from public, anon, authenticated;
grant select on table public.stamp_claim_requests to authenticated;

alter table public.stamps
  add column if not exists claim_request_id uuid
  references public.stamp_claim_requests(id) on delete set null;

create unique index if not exists idx_stamps_claim_request_unique
  on public.stamps (claim_request_id)
  where claim_request_id is not null;

with counter_qr_duplicates as (
  select id,
         row_number() over (order by created_at, id) as row_number
  from public.qr_tokens
  where token_type = 'static_counter'
    and is_active
)
update public.qr_tokens q
set is_active = false
from counter_qr_duplicates d
where q.id = d.id
  and d.row_number > 1;

create unique index if not exists idx_qr_tokens_one_active_counter
  on public.qr_tokens (token_type)
  where token_type = 'static_counter' and is_active;

create or replace function public.update_my_profile(p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_profile public.profiles%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if char_length(v_full_name) < 2 or char_length(v_full_name) > 80 then
    raise exception 'Name must be between 2 and 80 characters';
  end if;

  update public.profiles
  set full_name = v_full_name,
      updated_at = clock_timestamp()
  where id = v_user_id
  returning * into v_profile;

  if not found then
    raise exception 'Customer profile was not found';
  end if;

  return jsonb_build_object(
    'id', v_profile.id,
    'email', v_profile.email,
    'full_name', v_profile.full_name,
    'avatar_url', v_profile.avatar_url,
    'role', case
      when auth.jwt() -> 'app_metadata' ->> 'role' in ('vendor', 'admin')
        then auth.jwt() -> 'app_metadata' ->> 'role'
      else 'customer'
    end,
    'created_at', v_profile.created_at,
    'updated_at', v_profile.updated_at
  );
end;
$$;

revoke all on function public.update_my_profile(text) from public, anon, authenticated;
grant execute on function public.update_my_profile(text) to authenticated;

create or replace function public.expire_stale_stamps(p_user_id uuid default null)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_expired_count int := 0;
begin
  with expired_rows as (
    update public.stamps s
    set status = 'expired',
        expired_at = clock_timestamp()
    where s.status = 'active'
      and s.expires_at <= clock_timestamp()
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
        'Stamp earned on %s expired after 10 days',
        to_char(er.issued_at at time zone 'UTC', 'Mon DD, YYYY')
      ),
      er.expires_at
    from expired_rows er
    returning 1
  )
  select count(*) into v_expired_count from logged;

  update public.reward_redemptions
  set status = 'expired'
  where status = 'ready'
    and expires_at <= clock_timestamp()
    and (p_user_id is null or user_id = p_user_id);

  update public.stamp_claim_requests
  set status = 'expired',
      resolved_at = clock_timestamp()
  where status = 'pending'
    and expires_at <= clock_timestamp()
    and (p_user_id is null or user_id = p_user_id);

  return coalesce(v_expired_count, 0);
end;
$$;

revoke all on function public.expire_stale_stamps(uuid) from public, anon, authenticated;

create or replace function public.expire_all_stale_stamps()
returns int
language sql
security definer
set search_path = public, pg_temp
as $$
  select public.expire_stale_stamps(null);
$$;

revoke all on function public.expire_all_stale_stamps() from public, anon, authenticated;
grant execute on function public.expire_all_stale_stamps() to service_role;

create or replace function public._build_loyalty_card_payload(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_profile jsonb;
  v_settings jsonb;
  v_active_stamps jsonb;
  v_stamp_history jsonb;
  v_recent_events jsonb;
  v_vouchers jsonb;
  v_latest_claim jsonb;
  v_expired_count int;
  v_redeemed_count int;
  v_next_claim_at timestamptz;
begin
  select (to_jsonb(p.*) - 'role') || jsonb_build_object(
    'role',
    case
      when auth.jwt() -> 'app_metadata' ->> 'role' in ('vendor', 'admin')
        then auth.jwt() -> 'app_metadata' ->> 'role'
      else 'customer'
    end
  )
  into v_profile
  from public.profiles p
  where p.id = p_user_id;

  select jsonb_build_object(
    'stall_name', s.stall_name,
    'stamps_for_reward', s.stamps_for_reward,
    'stamp_validity_days', s.stamp_validity_days,
    'static_qr_cooldown_hours', s.static_qr_cooldown_hours,
    'reward_description', s.reward_description
  )
  into v_settings
  from public.stall_settings s
  where s.id = 1;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', st.id,
      'issued_at', st.issued_at,
      'expires_at', st.expires_at,
      'status', st.status
    ) order by st.expires_at asc
  ), '[]'::jsonb)
  into v_active_stamps
  from public.stamps st
  where st.user_id = p_user_id
    and st.status = 'active'
    and st.expires_at > clock_timestamp();

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', st.id,
      'issued_at', st.issued_at,
      'expires_at', st.expires_at,
      'status', st.status,
      'expired_at', st.expired_at,
      'redeemed_at', st.redeemed_at
    ) order by coalesce(st.expired_at, st.redeemed_at, st.issued_at) desc
  ), '[]'::jsonb)
  into v_stamp_history
  from (
    select s.*
    from public.stamps s
    where s.user_id = p_user_id
      and s.status in ('expired', 'redeemed')
    order by coalesce(s.expired_at, s.redeemed_at, s.issued_at) desc
    limit 100
  ) st;

  select count(*) into v_expired_count
  from public.stamps st
  where st.user_id = p_user_id and st.status = 'expired';

  select count(*) into v_redeemed_count
  from public.stamps st
  where st.user_id = p_user_id and st.status = 'redeemed';

  select coalesce(jsonb_agg(ev_row), '[]'::jsonb)
  into v_recent_events
  from (
    select jsonb_build_object(
      'id', se.id,
      'stamp_id', se.stamp_id,
      'event_type', se.event_type,
      'delta', se.delta,
      'note', se.note,
      'occurred_at', se.occurred_at
    ) as ev_row
    from public.stamp_events se
    where se.user_id = p_user_id
    order by se.occurred_at desc
    limit 30
  ) sub;

  select coalesce(jsonb_agg(v_row), '[]'::jsonb)
  into v_vouchers
  from (
    select jsonb_build_object(
      'id', rr.id,
      'voucher_code', rr.voucher_code,
      'stamps_used', rr.stamps_used,
      'reward_description', rr.reward_description,
      'status', rr.status,
      'created_at', rr.created_at,
      'expires_at', rr.expires_at,
      'claimed_at', rr.claimed_at
    ) as v_row
    from public.reward_redemptions rr
    where rr.user_id = p_user_id
    order by rr.created_at desc
    limit 20
  ) vsub;

  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'requested_at', r.requested_at,
    'expires_at', r.expires_at,
    'resolved_at', r.resolved_at,
    'stamp_id', s.id
  )
  into v_latest_claim
  from public.stamp_claim_requests r
  left join public.stamps s on s.claim_request_id = r.id
  where r.user_id = p_user_id
  order by r.requested_at desc
  limit 1;

  select max(st.issued_at) + interval '12 hours'
  into v_next_claim_at
  from public.stamps st
  where st.user_id = p_user_id
    and st.issued_at + interval '12 hours' > clock_timestamp();

  return jsonb_build_object(
    'profile', v_profile,
    'settings', v_settings,
    'active_stamps', v_active_stamps,
    'stamp_history', v_stamp_history,
    'active_count', jsonb_array_length(v_active_stamps),
    'expired_count', v_expired_count,
    'redeemed_count', v_redeemed_count,
    'recent_events', v_recent_events,
    'vouchers', v_vouchers,
    'latest_claim_request', v_latest_claim,
    'next_claim_at', v_next_claim_at,
    'server_time', clock_timestamp()
  );
end;
$$;

revoke all on function public._build_loyalty_card_payload(uuid) from public, anon, authenticated;

create or replace function public.get_loyalty_card()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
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

revoke all on function public.get_loyalty_card() from public, anon, authenticated;
grant execute on function public.get_loyalty_card() to authenticated;

drop function if exists public.claim_stamp(text);
drop function if exists public.redeem_reward();
drop function if exists public.vendor_seed_test_stamp(int);

create or replace function public.request_stamp_claim(p_qr_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_qr_code, '')));
  v_token public.qr_tokens%rowtype;
  v_request public.stamp_claim_requests%rowtype;
  v_now timestamptz;
  v_last_issued timestamptz;
  v_next_allowed timestamptz;
begin
  if v_user_id is null then
    raise exception 'Sign in with Google before requesting a stamp';
  end if;

  if v_code = '' then
    raise exception 'A valid counter QR code is required';
  end if;

  perform 1
  from public.profiles p
  where p.id = v_user_id
  for update;

  if not found then
    raise exception 'Customer profile was not found';
  end if;

  v_now := clock_timestamp();
  perform public.expire_stale_stamps(v_user_id);

  select *
  into v_token
  from public.qr_tokens q
  where upper(q.code) = v_code
    and q.token_type = 'static_counter'
    and q.is_active
    and (q.expires_at is null or q.expires_at > v_now)
  order by q.created_at
  limit 1;

  if not found then
    raise exception 'This is not an active permanent counter QR';
  end if;

  select max(s.issued_at)
  into v_last_issued
  from public.stamps s
  where s.user_id = v_user_id;

  if v_last_issued is not null then
    v_next_allowed := v_last_issued + interval '12 hours';
    if v_now < v_next_allowed then
      raise exception 'Next stamp can be requested at %',
        to_char(v_next_allowed at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"');
    end if;
  end if;

  select *
  into v_request
  from public.stamp_claim_requests r
  where r.user_id = v_user_id
    and r.status = 'pending'
  for update;

  if found then
    return jsonb_build_object(
      'id', v_request.id,
      'status', v_request.status,
      'requested_at', v_request.requested_at,
      'expires_at', v_request.expires_at
    );
  end if;

  update public.stamp_claim_requests
  set status = 'expired',
      resolved_at = v_now
  where user_id = v_user_id
    and status = 'pending'
    and expires_at <= v_now;

  insert into public.stamp_claim_requests (
    user_id,
    qr_token_id,
    status,
    requested_at,
    expires_at
  )
  values (
    v_user_id,
    v_token.id,
    'pending',
    v_now,
    v_now + interval '15 minutes'
  )
  returning * into v_request;

  return jsonb_build_object(
    'id', v_request.id,
    'status', v_request.status,
    'requested_at', v_request.requested_at,
    'expires_at', v_request.expires_at
  );
end;
$$;

revoke all on function public.request_stamp_claim(text) from public, anon, authenticated;
grant execute on function public.request_stamp_claim(text) to authenticated;

create or replace function public.vendor_approve_stamp_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_request public.stamp_claim_requests%rowtype;
  v_stamp public.stamps%rowtype;
  v_reward public.reward_redemptions%rowtype;
  v_stamp_ids uuid[];
  v_last_issued timestamptz;
  v_now timestamptz;
  v_next_allowed timestamptz;
  v_vouchers jsonb := '[]'::jsonb;
begin
  select *
  into v_request
  from public.stamp_claim_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'Stamp approval request was not found';
  end if;

  if v_request.user_id = v_vendor_id then
    raise exception 'Vendors cannot approve their own purchase';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'This stamp approval request is already resolved';
  end if;

  v_now := clock_timestamp();
  if v_request.expires_at <= v_now then
    update public.stamp_claim_requests
    set status = 'expired',
        resolved_by = v_vendor_id,
        resolved_at = v_now
    where id = v_request.id;

    return jsonb_build_object('status', 'expired');
  end if;

  perform 1
  from public.profiles p
  where p.id = v_request.user_id
  for update;

  if not found then
    raise exception 'Customer profile was not found';
  end if;

  select max(s.issued_at)
  into v_last_issued
  from public.stamps s
  where s.user_id = v_request.user_id;

  if v_last_issued is not null then
    v_next_allowed := v_last_issued + interval '12 hours';
    if v_now < v_next_allowed then
      raise exception 'Customer next becomes eligible at %',
        to_char(v_next_allowed at time zone 'UTC', 'YYYY-MM-DD HH24:MI "UTC"');
    end if;
  end if;

  perform public.expire_stale_stamps(v_request.user_id);

  insert into public.stamps (
    user_id,
    qr_token_id,
    claim_request_id,
    issued_at,
    expires_at,
    status
  )
  values (
    v_request.user_id,
    v_request.qr_token_id,
    v_request.id,
    v_now,
    v_now + interval '10 days',
    'active'
  )
  returning * into v_stamp;

  update public.stamp_claim_requests
  set status = 'approved',
      resolved_by = v_vendor_id,
      resolved_at = v_now
  where id = v_request.id
    and status = 'pending';

  if not found then
    raise exception 'Stamp approval request was already resolved';
  end if;

  update public.qr_tokens
  set uses_count = uses_count + 1
  where id = v_request.qr_token_id;

  insert into public.stamp_events (user_id, stamp_id, event_type, delta, note, occurred_at)
  values (
    v_request.user_id,
    v_stamp.id,
    'earned',
    1,
    'Purchase verified by vendor; stamp valid for 10 days',
    v_now
  );

  loop
    select array_agg(picked.id)
    into v_stamp_ids
    from (
      select s.id
      from public.stamps s
      where s.user_id = v_request.user_id
        and s.status = 'active'
        and s.expires_at > v_now
      order by s.issued_at, s.id
      limit 5
      for update
    ) picked;

    if coalesce(array_length(v_stamp_ids, 1), 0) < 5 then
      exit;
    end if;

    insert into public.reward_redemptions (
      user_id,
      voucher_code,
      stamps_used,
      reward_description,
      status,
      created_at,
      expires_at
    )
    values (
      v_request.user_id,
      'PURI-' || upper(encode(extensions.gen_random_bytes(8), 'hex')),
      5,
      (select s.reward_description from public.stall_settings s where s.id = 1),
      'ready',
      v_now,
      v_now + interval '30 days'
    )
    returning * into v_reward;

    update public.stamps
    set status = 'redeemed',
        redeemed_at = v_now,
        reward_redemption_id = v_reward.id
    where id = any(v_stamp_ids);

    insert into public.stamp_events (user_id, event_type, delta, note, occurred_at)
    values (
      v_request.user_id,
      'redeemed',
      -5,
      format('Five stamps exchanged for reward voucher %s', v_reward.voucher_code),
      v_now
    );

    v_vouchers := v_vouchers || jsonb_build_array(jsonb_build_object(
      'id', v_reward.id,
      'voucher_code', v_reward.voucher_code,
      'expires_at', v_reward.expires_at
    ));
  end loop;

  return jsonb_build_object(
    'status', 'approved',
    'stamp_id', v_stamp.id,
    'user_id', v_request.user_id,
    'issued_at', v_stamp.issued_at,
    'expires_at', v_stamp.expires_at,
    'vouchers_issued', v_vouchers
  );
end;
$$;

revoke all on function public.vendor_approve_stamp_request(uuid) from public, anon, authenticated;
grant execute on function public.vendor_approve_stamp_request(uuid) to authenticated;

create or replace function public.vendor_reject_stamp_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_request public.stamp_claim_requests%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  select *
  into v_request
  from public.stamp_claim_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'Stamp approval request was not found';
  end if;

  if v_request.user_id = v_vendor_id then
    raise exception 'Vendors cannot reject their own purchase request';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'This stamp approval request is already resolved';
  end if;

  update public.stamp_claim_requests
  set status = case when expires_at <= v_now then 'expired' else 'rejected' end,
      resolved_by = v_vendor_id,
      resolved_at = v_now
  where id = v_request.id;

  return jsonb_build_object(
    'id', v_request.id,
    'status', case when v_request.expires_at <= v_now then 'expired' else 'rejected' end
  );
end;
$$;

revoke all on function public.vendor_reject_stamp_request(uuid) from public, anon, authenticated;
grant execute on function public.vendor_reject_stamp_request(uuid) to authenticated;

create or replace function public.vendor_create_qr(
  p_label text,
  p_token_type text default 'static_counter',
  p_ttl_minutes int default 30
)
returns public.qr_tokens
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_token public.qr_tokens%rowtype;
begin
  if char_length(trim(coalesce(p_label, ''))) > 80 then
    raise exception 'QR label cannot exceed 80 characters';
  end if;

  if p_token_type <> 'static_counter' then
    raise exception 'Only the permanent counter QR is supported';
  end if;

  perform pg_advisory_xact_lock(hashtext('chatori-gali-permanent-counter-qr'));

  select *
  into v_token
  from public.qr_tokens q
  where q.token_type = 'static_counter'
    and q.is_active
  order by q.created_at, q.id
  limit 1
  for update;

  if found then
    return v_token;
  end if;

  insert into public.qr_tokens (
    code,
    label,
    token_type,
    is_active,
    max_uses,
    expires_at,
    created_by
  )
  values (
    'CHAAT-' || upper(substr(encode(extensions.gen_random_bytes(8), 'hex'), 1, 12)),
    coalesce(nullif(trim(p_label), ''), 'Main Pani Puri Counter QR'),
    'static_counter',
    true,
    null,
    null,
    v_vendor_id
  )
  returning * into v_token;

  return v_token;
end;
$$;

revoke all on function public.vendor_create_qr(text, text, int) from public, anon, authenticated;
grant execute on function public.vendor_create_qr(text, text, int) to authenticated;

create or replace function public.vendor_claim_voucher(p_voucher_code text)
returns public.reward_redemptions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_voucher public.reward_redemptions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  select *
  into v_voucher
  from public.reward_redemptions r
  where upper(r.voucher_code) = upper(trim(coalesce(p_voucher_code, '')))
  for update;

  if not found then
    raise exception 'Voucher code not found';
  end if;

  if v_voucher.user_id = v_vendor_id then
    raise exception 'Vendors cannot redeem their own reward vouchers';
  end if;

  if v_voucher.status = 'ready' and v_voucher.expires_at <= v_now then
    update public.reward_redemptions
    set status = 'expired'
    where id = v_voucher.id
    returning * into v_voucher;
    return v_voucher;
  end if;

  if v_voucher.status <> 'ready' then
    raise exception 'Voucher is already %', v_voucher.status;
  end if;

  update public.reward_redemptions
  set status = 'claimed',
      claimed_at = v_now,
      claimed_by = v_vendor_id
  where id = v_voucher.id
    and status = 'ready'
  returning * into v_voucher;

  if not found then
    raise exception 'Voucher is already redeemed or expired';
  end if;

  return v_voucher;
end;
$$;

revoke all on function public.vendor_claim_voucher(text) from public, anon, authenticated;
grant execute on function public.vendor_claim_voucher(text) to authenticated;

create or replace function public.vendor_search_customers(p_query text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_query text := lower(trim(coalesce(p_query, '')));
  v_results jsonb;
begin
  if char_length(v_query) < 2 then
    raise exception 'Enter at least two characters to search';
  end if;
  if char_length(v_query) > 100 then
    raise exception 'Search query cannot exceed 100 characters';
  end if;

  select coalesce(jsonb_agg(result), '[]'::jsonb)
  into v_results
  from (
    select jsonb_build_object(
      'id', p.id,
      'full_name', p.full_name,
      'email', p.email,
      'created_at', p.created_at,
      'active_count', (
        select count(*) from public.stamps s
        where s.user_id = p.id and s.status = 'active' and s.expires_at > clock_timestamp()
      ),
      'expired_count', (
        select count(*) from public.stamps s
        where s.user_id = p.id and s.status = 'expired'
      ),
      'redeemed_count', (
        select count(*) from public.stamps s
        where s.user_id = p.id and s.status = 'redeemed'
      ),
      'stamp_history', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', history.id,
          'issued_at', history.issued_at,
          'expires_at', history.expires_at,
          'status', history.status
        ) order by history.issued_at desc)
        from (
          select s.id, s.issued_at, s.expires_at, s.status
          from public.stamps s
          where s.user_id = p.id
          order by s.issued_at desc
          limit 20
        ) history
      ), '[]'::jsonb),
      'recent_events', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', event.id,
          'event_type', event.event_type,
          'delta', event.delta,
          'note', event.note,
          'occurred_at', event.occurred_at
        ) order by event.occurred_at desc)
        from (
          select se.id, se.event_type, se.delta, se.note, se.occurred_at
          from public.stamp_events se
          where se.user_id = p.id
          order by se.occurred_at desc
          limit 10
        ) event
      ), '[]'::jsonb)
    ) as result
    from public.profiles p
    where p.id <> v_vendor_id
      and coalesce(p.full_name, '') <> ''
      and position(v_query in lower(coalesce(p.full_name, '') || ' ' || coalesce(p.email, ''))) > 0
      and not exists (
        select 1
        from auth.users au
        where au.id = p.id
          and coalesce(au.raw_app_meta_data ->> 'role', '') in ('vendor', 'admin')
      )
    order by lower(coalesce(p.full_name, p.email))
    limit 25
  ) customers;

  return v_results;
end;
$$;

revoke all on function public.vendor_search_customers(text) from public, anon, authenticated;
grant execute on function public.vendor_search_customers(text) to authenticated;

create or replace function public.vendor_get_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_expired_swept int;
  v_tokens jsonb;
  v_vouchers jsonb;
  v_claims jsonb;
  v_activity jsonb;
  v_stats jsonb;
begin
  v_expired_swept := public.expire_all_stale_stamps();

  select coalesce(jsonb_agg(t_row), '[]'::jsonb)
  into v_tokens
  from (
    select to_jsonb(qt.*) as t_row
    from public.qr_tokens qt
    order by (qt.token_type = 'static_counter' and qt.is_active) desc,
             qt.is_active desc,
             qt.created_at desc
    limit 20
  ) sub;

  select coalesce(jsonb_agg(v_row), '[]'::jsonb)
  into v_vouchers
  from (
    select jsonb_build_object(
      'id', rr.id,
      'voucher_code', rr.voucher_code,
      'reward_description', rr.reward_description,
      'status', rr.status,
      'created_at', rr.created_at,
      'expires_at', rr.expires_at,
      'claimed_at', rr.claimed_at,
      'customer_name', p.full_name,
      'customer_email', p.email
    ) as v_row
    from public.reward_redemptions rr
    join public.profiles p on p.id = rr.user_id
    order by rr.created_at desc
    limit 50
  ) vsub;

  select coalesce(jsonb_agg(claim_row), '[]'::jsonb)
  into v_claims
  from (
    select jsonb_build_object(
      'id', r.id,
      'customer_id', p.id,
      'customer_name', p.full_name,
      'customer_email', p.email,
      'qr_label', q.label,
      'requested_at', r.requested_at,
      'expires_at', r.expires_at
    ) as claim_row
    from public.stamp_claim_requests r
    join public.profiles p on p.id = r.user_id
    join public.qr_tokens q on q.id = r.qr_token_id
    where r.status = 'pending'
      and r.expires_at > clock_timestamp()
      and r.user_id <> v_vendor_id
    order by r.requested_at
    limit 50
  ) pending;

  select coalesce(jsonb_agg(activity_row), '[]'::jsonb)
  into v_activity
  from (
    select jsonb_build_object(
      'id', se.id,
      'event_type', se.event_type,
      'delta', se.delta,
      'note', se.note,
      'occurred_at', se.occurred_at,
      'customer_name', p.full_name,
      'customer_email', p.email
    ) as activity_row
    from public.stamp_events se
    join public.profiles p on p.id = se.user_id
    order by se.occurred_at desc
    limit 25
  ) activity;

  select jsonb_build_object(
    'total_customers', (
      select count(*)
      from public.profiles p
      where not exists (
        select 1 from auth.users au
        where au.id = p.id
          and coalesce(au.raw_app_meta_data ->> 'role', '') in ('vendor', 'admin')
      )
    ),
    'active_stamps', (
      select count(*) from public.stamps
      where status = 'active' and expires_at > clock_timestamp()
    ),
    'expired_stamps', (
      select count(*) from public.stamps where status = 'expired'
    ),
    'redeemed_stamps', (
      select count(*) from public.stamps where status = 'redeemed'
    ),
    'total_rewards_issued', (
      select count(*) from public.reward_redemptions
    ),
    'total_rewards_redeemed', (
      select count(*) from public.reward_redemptions where status = 'claimed'
    ),
    'pending_claims', jsonb_array_length(v_claims),
    'swept_just_now', v_expired_swept
  ) into v_stats;

  return jsonb_build_object(
    'stats', v_stats,
    'qr_tokens', v_tokens,
    'vouchers', v_vouchers,
    'pending_claims', v_claims,
    'recent_activity', v_activity
  );
end;
$$;

revoke all on function public.vendor_get_dashboard() from public, anon, authenticated;
grant execute on function public.vendor_get_dashboard() to authenticated;

revoke all on function public.expire_all_stale_stamps() from public, anon, authenticated;
grant execute on function public.expire_all_stale_stamps() to service_role;

commit;
