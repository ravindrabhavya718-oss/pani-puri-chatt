do $$
begin
  if not exists (
    select 1
    from public.qr_tokens
    where code = 'CHATORI-COUNTER-01'
      and token_type = 'static_counter'
      and is_active
      and expires_at is null
  ) then
    raise exception
      'Original permanent QR CHATORI-COUNTER-01 is missing or inactive; refusing migration without changing QR data.';
  end if;
end;
$$;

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
  v_token public.qr_tokens%rowtype;
begin
  perform public._assert_vendor();

  if p_token_type <> 'static_counter' then
    raise exception 'Only the existing permanent counter QR is supported';
  end if;

  perform pg_advisory_xact_lock(hashtext('chatori-gali-permanent-counter-qr'));

  select *
  into v_token
  from public.qr_tokens q
  where q.code = 'CHATORI-COUNTER-01'
    and q.token_type = 'static_counter'
    and q.is_active
    and q.expires_at is null
  for update;

  if not found then
    raise exception
      'Original permanent QR CHATORI-COUNTER-01 is unavailable; owner restoration is required and no replacement was created.';
  end if;

  return v_token;
end;
$$;

revoke all on function public.vendor_create_qr(text, text, int) from public, anon, authenticated;
grant execute on function public.vendor_create_qr(text, text, int) to authenticated;
