-- Lockdown: the whole access policy in one place.
-- 1) nobody writes tables directly; 2) RLS says who reads what; 3) functions are opt-in.

do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

revoke all on all tables in schema public, app from public, anon, authenticated;
revoke all on all sequences in schema public, app from public, anon, authenticated;
revoke all on all functions in schema public, app from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;         -- per-schema form cannot remove this built-in default

grant usage on schema public to anon, authenticated;
grant usage on schema app to authenticated;
grant select on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
grant execute on function public.site_info(), public.submit_application(jsonb), public.track_application(text, text), public.verify_certificate(text),
  public.book_visit(text, text, text, date, text, text), public.send_inquiry(text, text, text, text), public.track_inquiry(text, text) to anon;
-- what policies, views and invoker functions evaluate as the caller
grant execute on function app.today(), app.can(text), app.my_role(), app.my_teacher(), app.my_guardian(), app.my_student(), app.visible_students(),
  app.gradable_exams(), app.examined_students(), app.my_conversations(), app.in_audience(text) to authenticated;

-- Reference data and rosters every member may see
create policy read on public.surahs for select to authenticated using (true);
create policy read on public.juz for select to authenticated using (true);
create policy read on public.settings for select to authenticated using ((select app.my_role()) is not null);
create policy read on public.circles for select to authenticated using ((select app.my_role()) is not null);
create policy read on public.rewards for select to authenticated using ((select app.my_role()) is not null);
create policy read on public.competitions for select to authenticated using ((select app.my_role()) is not null);
create policy read on public.teachers for select to authenticated using ((select app.my_role()) is not null);
revoke select on public.teachers from authenticated;                       -- phone numbers go through staff_directory()
grant select (id, full_name, specialization, active) on public.teachers to authenticated;

-- Student records: exactly the visible students
do $$ declare t text; begin
  foreach t in array array['hifz_progress', 'recitations', 'assignments', 'juz_reviews', 'attendance', 'excuses', 'points_ledger', 'redemptions', 'certificates', 'competition_entries'] loop
    execute format('create policy read on public.%I for select to authenticated using (student_id in (select app.visible_students()))', t);
  end loop;
end $$;
create policy committee on public.students for select to authenticated using (id in (select app.examined_students()));
create policy read on public.students for select to authenticated using (id in (select app.visible_students()));
create policy read on public.guardians for select to authenticated using (id = (select app.my_guardian()) or (select app.can('students.all')) or id in (select guardian_id from public.students where id in (select app.visible_students())));
create policy read on public.behavior_notes for select to authenticated using (student_id in (select app.visible_students()) and (shared or (select app.can('behavior.record'))));

create policy read on public.exams for select to authenticated using (id in (select app.gradable_exams()) or circle_id in (select circle_id from public.students where id in (select app.visible_students())));
create policy read on public.exam_examiners for select to authenticated using (exam_id in (select app.gradable_exams()));
create policy grading on public.exam_entries for select to authenticated using (exam_id in (select app.gradable_exams()));
create policy published on public.exam_entries for select to authenticated using (student_id in (select app.visible_students()) and exam_id in (select id from public.exams where published_at is not null));

create policy read on public.profiles for select to authenticated using (id = (select auth.uid()) or (select app.can('accounts.manage')));
create policy read on public.invites for select to authenticated using ((select app.can('accounts.manage')));
create policy read on public.audit_log for select to authenticated using ((select app.can('audit.view')));
create policy read on public.staff_attendance for select to authenticated using (teacher_id = (select app.my_teacher()) or (select app.can('attendance.staff')));

create policy read on public.notifications for select to authenticated using (
  (to_kind = 'guardian' and to_id = (select app.my_guardian())) or (to_kind = 'student' and to_id = (select app.my_student()))
  or (to_kind = 'teacher' and to_id = (select app.my_teacher())) or (to_kind = 'permission' and app.can(to_permission)));
create policy read on public.notification_reads for select to authenticated using (profile_id = (select auth.uid()));
create policy read on public.news for select to authenticated using (app.in_audience(audience));
create policy read on public.news_acks for select to authenticated using (profile_id = (select auth.uid()) or (select app.can('news.publish')));
create policy read on public.events for select to authenticated using (app.in_audience(audience));
create policy read on public.conversations for select to authenticated using (id in (select app.my_conversations()));
create policy read on public.messages for select to authenticated using (conversation_id in (select app.my_conversations()));

create policy read on public.applications for select to authenticated using ((select app.can('admissions.view')));
create policy read on public.visits for select to authenticated using ((select app.can('reception.manage')));
create policy read on public.inquiries for select to authenticated using ((select app.can('reception.manage')));

-- Money: finance staff see all; a family sees its own invoices and receipts
do $$ declare t text; begin
  foreach t in array array['student_billing', 'expenses', 'donations', 'salaries', 'cash_entries', 'cash_closings'] loop
    execute format('create policy read on public.%I for select to authenticated using ((select app.can(''finance.view'')))', t);
  end loop;
end $$;
create policy read on public.fee_plans for select to authenticated using ((select app.can('finance.view')) or (select app.can('admissions.decide')));
create policy read on public.payslips for select to authenticated using ((select app.can('finance.view')) or teacher_id = (select app.my_teacher()));
create policy read on public.invoices for select to authenticated using ((select app.can('finance.view')) or student_id in (select id from public.students where guardian_id = (select app.my_guardian())));
create policy read on public.payments for select to authenticated using ((select app.can('finance.view')) or invoice_id in (select id from public.invoices));

-- Audit trail on everything sensitive
do $$ declare t text; begin
  foreach t in array array['students', 'guardians', 'teachers', 'circles', 'profiles', 'settings', 'hifz_progress', 'recitations', 'exams', 'certificates', 'applications',
    'student_billing', 'fee_plans', 'invoices', 'payments', 'expenses', 'donations', 'salaries', 'payslips', 'cash_closings', 'rewards', 'redemptions'] loop
    execute format('create trigger audit after %s on public.%I for each row execute function app.audit()', case when t in ('hifz_progress', 'recitations') then 'update or delete' else 'insert or update or delete' end, t);
  end loop;
end $$;
-- progress is recomputed on every sitting; only plan and baseline edits are worth keeping
drop trigger audit on public.hifz_progress;
create trigger audit after update of direction, daily_new, near_window, max_mistakes, baseline on public.hifz_progress for each row execute function app.audit();
