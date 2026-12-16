begin;

create or replace function public.vendor_approve_stamp_request(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_vendor_id uuid := public._assert_vendor();
  v_request_user_id uuid;
  v_request public.stamp_claim_requests%rowtype;
  v_stamp public.stamps%rowtype;
  v_reward public.reward_redemptions%rowtype;
  v_stamp_ids uuid[];
  v_last_issued timestamptz;
  v_now timestamptz;
  v_next_allowed timestamptz;
  v_vouchers jsonb := '[]'::jsonb;
begin
  select r.user_id
  into v_request_user_id
  from public.stamp_claim_requests r
  where r.id = p_request_id;

  if not found then
    raise exception 'Stamp approval request was not found';
  end if;

  if v_request_user_id = v_vendor_id then
    raise exception 'Vendors cannot approve their own purchase';
  end if;

  perform 1
  from public.profiles p
  where p.id = v_request_user_id
  for update;

  if not found then
    raise exception 'Customer profile was not found';
  end if;

  select *
  into v_request
  from public.stamp_claim_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'Stamp approval request was not found';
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
  v_request_user_id uuid;
  v_request public.stamp_claim_requests%rowtype;
  v_now timestamptz;
begin
  select r.user_id
  into v_request_user_id
  from public.stamp_claim_requests r
  where r.id = p_request_id;

  if not found then
    raise exception 'Stamp approval request was not found';
  end if;

  if v_request_user_id = v_vendor_id then
    raise exception 'Vendors cannot reject their own purchase request';
  end if;

  perform 1
  from public.profiles p
  where p.id = v_request_user_id
  for update;

  if not found then
    raise exception 'Customer profile was not found';
  end if;

  select *
  into v_request
  from public.stamp_claim_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'Stamp approval request was not found';
  end if;

  if v_request.status <> 'pending' then
    raise exception 'This stamp approval request is already resolved';
  end if;

  v_now := clock_timestamp();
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

commit;
