-- Attendance: students (manual or QR), staff, and absence excuses.

create table public.excuses (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students on delete cascade,
  from_date date not null,
  to_date date not null check (to_date >= from_date and to_date - from_date < 14),
  reason text not null,
  note text,
  attachment_path text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decision_note text,
  submitted_by uuid,
  decided_by_name text,
  created_at timestamptz not null default now()
);
create index on public.excuses (student_id);

create table public.attendance (
  student_id uuid references public.students on delete cascade,
  date date,
  circle_id uuid references public.circles,
  status text not null check (status in ('present', 'late', 'absent', 'excused', 'early_leave')),
  method text not null default 'manual' check (method in ('manual', 'qr', 'excuse')),
  arrived_at timestamptz,
  excuse_id uuid references public.excuses,
  recorded_by uuid,
  updated_at timestamptz not null default now(),
  primary key (student_id, date)
);
create index on public.attendance (date);

create table public.staff_attendance (
  teacher_id uuid references public.teachers on delete cascade,
  date date,
  check_in timestamptz,
  check_out timestamptz,
  primary key (teacher_id, date),
  check (check_out is null or check_out >= check_in)
);

/** The only path that writes attendance: sets the day, settles points by difference, raises alerts. */
create function app.set_attendance(s public.students, p_date date, p_status text, p_method text, p_excuse uuid default null) returns void
language plpgsql set search_path = '' as $$
declare prev text; had int; want int; streak int; lim int := app.setting_int('rules', 'absence_streak'); c public.circles; fn text := app.first_name(s.full_name);
begin
  select status into prev from public.attendance where student_id = s.id and date = p_date;
  if prev = p_status and p_excuse is null then return; end if;
  insert into public.attendance as a (student_id, date, circle_id, status, method, arrived_at, excuse_id, recorded_by)
  values (s.id, p_date, s.circle_id, p_status, p_method, case when p_method = 'qr' then now() end, p_excuse, auth.uid())
  on conflict (student_id, date) do update set status = excluded.status, method = excluded.method, arrived_at = coalesce(a.arrived_at, excluded.arrived_at),
    excuse_id = coalesce(excluded.excuse_id, a.excuse_id), recorded_by = excluded.recorded_by, updated_at = now();

  want := app.setting_int('points', 'attendance', p_status);
  select coalesce(sum(delta), 0) into had from public.points_ledger where student_id = s.id and source = 'attendance' and ref = p_date::text;
  perform app.award(s.id, want - had, 'attendance', p_date::text, 'حضور ' || p_date, p_date);

  if p_status = 'absent' then
    select * into c from public.circles where id = s.circle_id;
    perform app.notify('guardian', s.guardian_id, 'absence', 'غياب ' || fn, 'لم يحضر حصة ' || coalesce(c.name, 'اليوم') || ' بتاريخ ' || p_date, '/attendance');
    -- consecutive absences up to this day (an excused day neither counts nor breaks the run)
    select count(*) into streak from public.attendance a where a.student_id = s.id and a.status = 'absent' and a.date <= p_date
      and a.date > coalesce((select max(date) from public.attendance where student_id = s.id and date < p_date and status in ('present', 'late', 'early_leave')), '-infinity');
    if lim > 1 and streak = lim then
      perform app.notify('guardian', s.guardian_id, 'absence_streak', 'غياب متكرر: ' || fn, 'غاب ' || streak || ' حصص متتالية، نرجو التواصل مع الدار', '/messages');
      perform app.notify('teacher', c.teacher_id, 'absence_streak', 'غياب متكرر: ' || s.full_name, streak || ' حصص متتالية حتى ' || p_date, '/students/' || s.id);
      perform app.notify_staff('attendance.staff', 'absence_streak', 'غياب متكرر: ' || s.full_name, streak || ' حصص متتالية، ' || coalesce(c.name, ''), '/students/' || s.id);
    end if;
  end if;
end $$;

/** p_marks: {student_id: status}. Naturally idempotent, so it is safe to queue offline. */
create function public.save_attendance(p_date date, p_marks jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare k text; v text; n int := 0;
begin
  perform app.require('attendance.record');
  if p_date > app.today() or p_date < app.today() - 30 then perform app.fail('لا يمكن تسجيل حضور هذا التاريخ'); end if;
  for k, v in select * from jsonb_each_text(p_marks) loop
    if v not in ('present', 'late', 'absent', 'excused', 'early_leave') then perform app.fail('حالة حضور غير معروفة'); end if;
    perform app.set_attendance(app.student_for('attendance.record', k::uuid), p_date, v, 'manual');
    n := n + 1;
  end loop;
  return n;
end $$;

create function public.check_in(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.students; c public.circles; st text := 'present'; t time := (now() at time zone 'Africa/Cairo')::time; prev text;
begin
  perform app.require('attendance.record');
  select * into s from public.students where qr_token = upper(btrim(p_token)) and status = 'active';
  if s.id is null then perform app.fail('بطاقة غير معروفة'); end if;
  s := app.student_for('attendance.record', s.id);
  select status into prev from public.attendance where student_id = s.id and date = app.today();
  if prev in ('present', 'late') then return jsonb_build_object('name', s.full_name, 'status', prev, 'again', true); end if;
  select * into c from public.circles where id = s.circle_id;
  if c.starts_at is not null and t > c.starts_at + make_interval(mins => app.setting_int('rules', 'late_grace_minutes')) and t < c.ends_at then st := 'late'; end if;
  perform app.set_attendance(s, app.today(), st, 'qr');
  return jsonb_build_object('name', s.full_name, 'status', st, 'again', false);
end $$;

create function public.staff_check(p_teacher uuid, p_kind text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_teacher is distinct from app.my_teacher() then perform app.require('attendance.staff'); end if;
  if p_teacher is null then perform app.fail('اختر المحفّظ'); end if;
  if p_kind = 'in' then
    insert into public.staff_attendance (teacher_id, date, check_in) values (p_teacher, app.today(), now()) on conflict do nothing;
  else
    update public.staff_attendance set check_out = now() where teacher_id = p_teacher and date = app.today() and check_out is null;
    if not found then perform app.fail('سجّل الحضور أولًا'); end if;
  end if;
end $$;

create function public.submit_excuse(p_student uuid, p_from date, p_to date, p_reason text, p_note text default null, p_attachment text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.students; r uuid; t uuid;
begin
  select * into s from public.students where id = p_student and guardian_id = app.my_guardian();
  if s.id is null then perform app.fail('اختر أحد أبنائك'); end if;
  if p_from < app.today() - 7 then perform app.fail('لا يمكن تقديم عذر لأكثر من أسبوع مضى'); end if;
  if p_attachment is not null and split_part(p_attachment, '/', 1) <> auth.uid()::text then perform app.fail('مرفق غير صالح'); end if;
  insert into public.excuses (student_id, from_date, to_date, reason, note, attachment_path, submitted_by)
  values (p_student, p_from, coalesce(p_to, p_from), app.need(p_reason, 'اختر سبب الغياب', 80), app.txt(p_note), p_attachment, auth.uid()) returning id into r;
  select teacher_id into t from public.circles where id = s.circle_id;
  perform app.notify('teacher', t, 'excuse', 'عذر غياب، ' || app.first_name(s.full_name), p_from || case when p_to > p_from then ' ← ' || p_to else '' end || ' • ' || p_reason, '/attendance?tab=excuses');
  return r;
exception when check_violation then perform app.fail('المدة من يوم إلى 14 يومًا، والنهاية بعد البداية'); return null;
end $$;

create function public.decide_excuse(p_id uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare e public.excuses; s public.students; d date; cur text;
begin
  select * into e from public.excuses where id = p_id for update;
  s := app.student_for('excuses.decide', e.student_id);
  if e.status <> 'pending' then perform app.fail('تم البت في هذا العذر مسبقًا'); end if;
  update public.excuses set status = case when p_approve then 'approved' else 'rejected' end, decision_note = app.txt(p_note), decided_by_name = app.my_name() where id = p_id;
  if p_approve then
    for d in select generate_series(e.from_date, e.to_date, '1 day')::date loop
      select status into cur from public.attendance where student_id = s.id and date = d;
      if cur is null or cur in ('absent', 'excused') then perform app.set_attendance(s, d, 'excused', 'excuse', e.id); end if; -- a recorded presence wins
      cur := null;
    end loop;
  end if;
  perform app.notify('guardian', s.guardian_id, 'excuse', case when p_approve then 'قُبل عذر ' else 'لم يُقبل عذر ' end || app.first_name(s.full_name), concat_ws(' • ', e.from_date::text, app.txt(p_note)), '/attendance?tab=excuses');
end $$;
