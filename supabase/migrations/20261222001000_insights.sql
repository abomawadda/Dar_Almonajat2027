-- Read models: dashboards, daily summary and reports. SECURITY INVOKER wherever possible,
-- so row-level security decides what each caller's figures are made of.

create function public.report_students(p_from date, p_to date) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.name), '[]') from (
    select s.id as student_id, s.full_name as name, s.circle_id, c.name as circle, c.teacher_id,
      h.*, a.*, e.*, p.total_ayahs, p.juz_done, p.last_session
    from public.students s
    left join public.circles c on c.id = s.circle_id
    left join public.hifz_progress p on p.student_id = s.id
    cross join lateral (
      select count(distinct session_id)::int as sessions,
        coalesce(sum(upper(ayahs) - lower(ayahs)) filter (where track = 'new' and accepted), 0)::int as new_ayahs,
        coalesce(sum(upper(ayahs) - lower(ayahs)) filter (where track <> 'new'), 0)::int as review_ayahs,
        round(100.0 * count(*) filter (where not accepted) / nullif(count(*) filter (where track = 'new'), 0))::int as repeat_rate,
        round(avg(case mastery when 'excellent' then 100 when 'good' then 80 when 'average' then 60 else 35 end))::int as mastery
      from public.recitations r where r.student_id = s.id and r.voided_at is null and r.date between p_from and p_to) h
    cross join lateral (
      select count(*) filter (where status = 'present')::int as present, count(*) filter (where status = 'late')::int as late,
        count(*) filter (where status = 'absent')::int as absent, count(*) filter (where status = 'excused')::int as excused,
        round(100.0 * count(*) filter (where status in ('present', 'late', 'early_leave')) / nullif(count(*) filter (where status <> 'excused'), 0))::int as attendance_rate
      from public.attendance x where x.student_id = s.id and x.date between p_from and p_to) a
    cross join lateral (
      select count(*) filter (where not absent)::int as exams, count(*) filter (where passed)::int as exams_passed, round(avg(percent) filter (where not absent))::int as exam_average
      from public.exam_entries n join public.exams q on q.id = n.exam_id where n.student_id = s.id and q.published_at is not null and q.date between p_from and p_to) e
    where s.status = 'active') t
$$;

/** Everything about one child on one day — the parent's evening read. */
create function public.day_summary(p_student uuid, p_date date default null) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('date', d,
    'attendance', (select status from public.attendance where student_id = p_student and date = d),
    'recitations', (select coalesce(jsonb_agg(jsonb_build_object('track', track, 'from', lower(ayahs), 'to', upper(ayahs) - 1, 'mastery', mastery, 'accepted', accepted, 'mistakes', memory_mistakes + tajweed_mistakes + vowel_mistakes, 'note', note) order by array_position(array['new', 'near', 'far'], track)), '[]')
                    from public.recitations where student_id = p_student and date = d and voided_at is null),
    'points', (select coalesce(sum(delta), 0) from public.points_ledger where student_id = p_student and date = d),
    'behavior', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'text', description)), '[]') from public.behavior_notes where student_id = p_student and (created_at at time zone 'Africa/Cairo')::date = d))
  from (select coalesce(p_date, app.today()) d) x
$$;

/** Counters for the staff home and the navigation badges. Each is present only for those permitted. */
create function public.pulse() returns jsonb language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'students', (select count(*) from public.students where status = 'active'),
    'marked_today', (select count(*) from public.attendance where date = app.today()),
    'present_today', (select count(*) from public.attendance where date = app.today() and status in ('present', 'late')),
    'recited_today', (select count(distinct student_id) from public.recitations where date = app.today() and voided_at is null),
    'new_ayahs_week', (select coalesce(sum(upper(ayahs) - lower(ayahs)), 0) from public.recitations where date > app.today() - 7 and track = 'new' and accepted and voided_at is null),
    'applications', case when (select app.can('admissions.view')) then (select count(*) from public.applications where status in ('pending', 'reviewing', 'interview')) end,
    'inquiries', case when (select app.can('reception.manage')) then (select count(*) from public.inquiries where status = 'open') + (select count(*) from public.visits where status = 'requested') end,
    'excuses', case when (select app.can('excuses.decide')) then (select count(*) from public.excuses where status = 'pending') end,
    'redemptions', case when (select app.can('rewards.manage')) then (select count(*) from public.redemptions where status = 'pending') end,
    'overdue', case when (select app.can('finance.view')) then (select coalesce(sum(remaining), 0) from public.invoice_status where status = 'overdue') end,
    'unread', (select count(*) from public.notifications n where not exists (select 1 from public.notification_reads r where r.notification_id = n.id and r.profile_id = auth.uid())),
    'messages', (select coalesce(sum(case when (select app.my_guardian()) is not null then guardian_unread else staff_unread end), 0) from public.conversations),
    'acks', (select count(*) from public.news n where n.needs_ack and not (select app.can('news.publish')) and not exists (select 1 from public.news_acks a where a.news_id = n.id and a.profile_id = auth.uid()))))
$$;

/** New ayahs per day for the last p_days, within what the caller may see. */
create function public.daily_progress(p_days int default 14) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('date', d::date, 'new', coalesce(n, 0), 'review', coalesce(r, 0)) order by d) from generate_series(app.today() - least(p_days, 90) + 1, app.today(), '1 day') d
  left join (select date, sum(upper(ayahs) - lower(ayahs)) filter (where track = 'new' and accepted) n, sum(upper(ayahs) - lower(ayahs)) filter (where track <> 'new') r
             from public.recitations where voided_at is null and date > app.today() - least(p_days, 90) group by date) x on x.date = d::date
$$;

/** Evening digest per child with any activity today. Scheduled by the last migration. */
create function app.send_daily_digest() returns int language plpgsql set search_path = '' as $$
declare n int;
begin
  insert into public.notifications (to_kind, to_id, type, title, body, link)
  select 'guardian', s.guardian_id, 'digest', 'ملخص اليوم، ' || app.first_name(s.full_name),
    concat_ws(' • ', case a.status when 'present' then 'حضر' when 'late' then 'حضر متأخرًا' when 'absent' then 'غاب' when 'excused' then 'غياب بعذر' when 'early_leave' then 'انصرف مبكرًا' end,
      case when r.c > 0 then 'سمّع ' || r.c || ' آية' end, case when p.d <> 0 then 'النقاط ' || to_char(p.d, 'FMSG999') end), '/students/' || s.id
  from public.students s left join public.attendance a on a.student_id = s.id and a.date = app.today()
  cross join lateral (select coalesce(sum(upper(ayahs) - lower(ayahs)), 0) c from public.recitations where student_id = s.id and date = app.today() and voided_at is null) r
  cross join lateral (select coalesce(sum(delta), 0) d from public.points_ledger where student_id = s.id and date = app.today()) p
  where s.status = 'active' and (a.status is not null or r.c > 0)
    and not exists (select 1 from public.notifications x where x.type = 'digest' and x.to_id = s.guardian_id and x.link = '/students/' || s.id and x.created_at > now() - interval '12 hours');
  get diagnostics n = row_count; return n;
end $$;

create function public.staff_directory() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require('attendance.staff');
  return (select coalesce(jsonb_agg(to_jsonb(t) order by full_name), '[]') from public.teachers t);
end $$;
