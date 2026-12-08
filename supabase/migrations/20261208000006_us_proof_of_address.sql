-- USA: OPTIONAL proof of address, dated within the last 3 months, showing the SAME address as the driver's license.
-- Checked by the admin by eye (date and address) before approval.
insert into public.document_types (code, name, description, required, is_active, sort_order, country_iso, has_expiry)
values ('us_proof_of_address', 'Proof of address (last 3 months)',
        'A utility bill, bank statement or lease dated within the last 3 months, in your name, showing the SAME address as your driver''s license. All pages with your name, address and the date must be readable.',
        false, true, 117, 'us', false)
on conflict (code) do nothing;
