-- Supabase-only wiring; each part is skipped where the platform feature does not exist (tests, demo).

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('attachments', 'attachments', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']) on conflict (id) do nothing;
    execute $p$create policy "upload own attachments" on storage.objects for insert to authenticated
      with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = (select auth.uid())::text)$p$;
    -- readable by whoever may read the excuse it belongs to (RLS on excuses applies inside)
    execute $p$create policy "read excuse attachments" on storage.objects for select to authenticated
      using (bucket_id = 'attachments' and exists (select 1 from public.excuses e where e.attachment_path = name))$p$;
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    -- 18:30 UTC = 20:30 / 21:30 in Cairo
    perform cron.schedule('daily-digest', '30 18 * * *', 'select app.send_daily_digest()');
  end if;
end $$;
