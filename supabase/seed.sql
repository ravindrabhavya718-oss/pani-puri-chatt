-- Default Counter QR code for Chatori Gali Pani Puri & Chaat Stall
insert into public.qr_tokens (code, label, token_type, is_active, max_uses, expires_at)
values (
  'CHATORI-COUNTER-01',
  'Main Pani Puri Counter QR',
  'static_counter',
  true,
  null,
  null
)
on conflict (code) do nothing;
