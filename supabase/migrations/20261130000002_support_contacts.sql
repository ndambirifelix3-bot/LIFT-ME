-- Lift Me — support contacts per country, shown on the Help page (Call · WhatsApp · Email).
alter table public.markets
  add column support_whatsapp text not null default '' check (support_whatsapp = '' or support_whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  add column support_email text not null default '' check (support_email = '' or support_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

update public.markets set support_phone = '+254748158751', support_whatsapp = '+254748158751', support_email = 'support@rideliftme.com'
 where country_iso = 'ke';
update public.markets set support_phone = '+15743780398', support_whatsapp = '+15743780398', support_email = 'support@rideliftme.com'
 where country_iso = 'us';
