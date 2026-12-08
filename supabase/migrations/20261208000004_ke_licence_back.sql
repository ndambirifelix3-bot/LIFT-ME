-- Kenya: driving licence photo on BOTH sides (the US licence already has front and back).
update public.document_types
   set name = 'Driving Licence — front', description = 'Front of your valid NTSA driving licence'
 where code = 'driving_licence';
insert into public.document_types (code, name, description, required, is_active, sort_order, country_iso, has_expiry)
values ('driving_licence_back', 'Driving Licence — back', 'Back of your NTSA driving licence', true, true, 25, 'ke', false)
on conflict (code) do nothing;
