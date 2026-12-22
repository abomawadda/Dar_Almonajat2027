-- Front office: admissions, visits and inquiries — including the only functions the public can call.

/** Crude but effective flood control for anonymous endpoints: per key and overall. */
create table app.throttle (kind text, key text, at timestamptz not null default now());
create index on app.throttle (kind, at);
create function app.throttle(p_kind text, p_key text, p_per_day int) returns void language plpgsql set search_path = '' as $$
begin
  delete from app.throttle where at < now() - interval '1 day';
  if (select count(*) from app.throttle where kind = p_kind and key = p_key) >= p_per_day
     or (select count(*) from app.throttle where kind = p_kind and at > now() - interval '1 hour') >= 100 then
    perform app.fail('استُقبلت طلبات كثيرة، حاول لاحقًا أو اتصل بالدار');
  end if;
  insert into app.throttle (kind, key) values (p_kind, p_key);
end $$;

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  track_code text not null unique default app.new_code(8),
  status text not null default 'pending' check (status in ('pending', 'reviewing', 'interview', 'waitlisted', 'approved', 'rejected')),
  full_name text not null,
  birth_date date not null,
  gender text not null check (gender in ('male', 'female')),
  national_id text check (national_id ~ '^\d{14}$'),
  school_stage text,
  guardian_name text not null,
  relation text,
  phone text not null,
  email text,
  enroll_type text not null default 'quran' check (enroll_type in ('quran', 'nursery', 'both')),
  level text,
  juz_count int not null default 0 check (juz_count between 0 and 30),
  notes text,
  interview_at timestamptz,
  decision_reason text,
  internal_note text,
  review_on date,
  decided_by_name text,
  student_id uuid references public.students,
  source text not null default 'public',
  created_at timestamptz not null default now()
);

create function public.submit_application(p jsonb) returns text language plpgsql security definer set search_path = '' as $$
declare c text; n text := app.need(p ->> 'full_name', 'اكتب اسم الطالب كاملًا', 100); ph text := app.phone(p ->> 'phone'); b date := nullif(p ->> 'birth_date', '')::date;
begin
  if n !~ '\S\s+\S' then perform app.fail('اكتب اسم الطالب كاملًا'); end if;
  if b is null or b > app.today() - interval '3 years' or b < app.today() - interval '70 years' then perform app.fail('راجع تاريخ الميلاد (3 سنوات فأكثر)'); end if;
  if not app.can('admissions.view') then perform app.throttle('application', ph, 5); end if;
  insert into public.applications (full_name, birth_date, gender, national_id, school_stage, guardian_name, relation, phone, email, enroll_type, level, juz_count, notes, source)
  values (n, b, coalesce(nullif(p ->> 'gender', ''), 'male'), app.txt(p ->> 'national_id'), app.txt(p ->> 'school_stage', 40), app.need(p ->> 'guardian_name', 'اكتب اسم ولي الأمر', 80), app.txt(p ->> 'relation', 30), ph,
    app.txt(p ->> 'email', 120), coalesce(nullif(p ->> 'enroll_type', ''), 'quran'), app.txt(p ->> 'level', 40), coalesce(nullif(p ->> 'juz_count', '')::int, 0), app.txt(p ->> 'notes', 1000), case when app.my_role() is null then 'public' else 'office' end)
  returning track_code into c;
  perform app.notify_staff('admissions.view', 'admission', 'طلب التحاق جديد', n, '/admissions');
  return c;
exception when check_violation then
  perform app.fail(case when sqlerrm like '%national_id%' then 'الرقم القومي 14 رقمًا' else 'راجع بيانات الطلب' end); return null;
end $$;

create function public.track_application(p_code text, p_last4 text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', app.first_name(full_name), 'status', status, 'interview_at', interview_at, 'reason', case when status in ('rejected', 'waitlisted') then decision_reason end, 'created_at', created_at)
  from public.applications where track_code = upper(btrim(p_code)) and right(phone, 4) = btrim(p_last4)
$$;

create function public.move_application(p_id uuid, p_status text, p_reason text default null, p_at timestamptz default null, p_note text default null, p_review_on date default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.applications;
begin
  perform app.require(case when p_status in ('reviewing', 'interview') then 'admissions.review' else 'admissions.decide' end);
  if p_status not in ('reviewing', 'interview', 'waitlisted', 'rejected') then perform app.fail('إجراء غير معروف'); end if;
  select * into a from public.applications where id = p_id for update;
  if a.id is null or a.status = 'approved' then perform app.fail('الطلب مقبول بالفعل'); end if;
  if p_status = 'interview' and (p_at is null or p_at < now()) then perform app.fail('اختر موعدًا قادمًا للمقابلة'); end if;
  if p_status in ('waitlisted', 'rejected') then perform app.need(p_reason, 'اختر السبب'); end if;
  update public.applications set status = p_status, interview_at = coalesce(p_at, interview_at), decision_reason = app.txt(p_reason), internal_note = coalesce(app.txt(p_note), internal_note),
    review_on = p_review_on, decided_by_name = app.my_name() where id = p_id;
end $$;

/** Acceptance in one step: seat, guardian, student, first invoice and the family's invitation code. */
create function public.approve_application(p_id uuid, p_circle uuid, p_plan uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.applications; g uuid; sid uuid; code text; f public.fee_plans; c public.circles;
begin
  perform app.require('admissions.decide');
  select * into a from public.applications where id = p_id for update;
  if a.id is null or a.status = 'approved' then perform app.fail('الطلب مقبول بالفعل'); end if;
  if p_circle is null then perform app.fail('اختر الحلقة'); end if;
  g := app.guardian_by_phone(a.guardian_name, a.phone, a.email, a.relation);
  sid := app.add_student(a.full_name, a.birth_date, a.gender, g, p_circle, a.enroll_type, null, a.juz_count);
  select * into c from public.circles where id = p_circle;
  if p_plan is not null then
    select * into f from public.fee_plans where id = p_plan and active;
    if f.id is null then perform app.fail('خطة الرسوم غير متاحة'); end if;
    insert into public.student_billing (student_id, plan_id) values (sid, p_plan);
    insert into public.invoices (student_id, period, description, gross, due_on) values (sid, to_char(app.today(), 'YYYY-MM'), f.name || '، الشهر الأول', f.amount, app.today() + 7);
  end if;
  if not exists (select 1 from public.profiles where guardian_id = g) then code := app.issue_invite('parent', a.guardian_name, a.phone, g); end if;
  update public.applications set status = 'approved', student_id = sid, decision_reason = null, decided_by_name = app.my_name() where id = p_id;
  perform app.notify('guardian', g, 'admission', 'أهلًا بـ' || app.first_name(a.full_name) || ' في الدار', 'انضم إلى ' || c.name, '/students/' || sid);
  perform app.notify('teacher', c.teacher_id, 'admission', 'طالب جديد في حلقتك', a.full_name || ' انضم إلى ' || c.name, '/students/' || sid);
  return jsonb_build_object('student_id', sid, 'invite', code, 'phone', a.phone);
end $$;

-- ── Reception ───────────────────────────────────────────────────────────────
create table public.visits (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('requested', 'confirmed', 'inside', 'done', 'cancelled')),
  name text not null,
  phone text,
  purpose text not null,
  host text,
  date date not null,
  slot text,
  note text,
  entered_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now()
);
create function public.book_visit(p_name text, p_phone text, p_purpose text, p_date date, p_slot text, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
declare ph text := app.phone(p_phone);
begin
  if p_date is null or p_date < app.today() or p_date > app.today() + 90 then perform app.fail('اختر تاريخًا خلال الأشهر الثلاثة القادمة'); end if;
  perform app.throttle('visit', ph, 3);
  insert into public.visits (status, name, phone, purpose, date, slot, note) values ('requested', app.need(p_name, 'اكتب الاسم', 80), ph, app.need(p_purpose, 'اختر الغرض', 60), p_date, app.need(p_slot, 'اختر الموعد', 40), app.txt(p_note, 300));
  perform app.notify_staff('reception.manage', 'visit', 'طلب زيارة', p_name || '، ' || p_date, '/reception');
end $$;
create function public.register_walk_in(p_name text, p_purpose text, p_phone text default null, p_host text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('reception.manage');
  insert into public.visits (status, name, phone, purpose, host, date, entered_at) values ('inside', app.need(p_name, 'اكتب اسم الزائر', 80), app.txt(p_phone, 20), app.need(p_purpose, 'اختر الغرض', 60), app.txt(p_host, 80), app.today(), now());
end $$;
create function public.move_visit(p_id uuid, p_status text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('reception.manage');
  update public.visits set status = p_status, entered_at = case when p_status = 'inside' then now() else entered_at end, left_at = case when p_status = 'done' then now() end
  where id = p_id and (status, p_status) in (('requested', 'confirmed'), ('requested', 'inside'), ('confirmed', 'inside'), ('inside', 'done'), ('requested', 'cancelled'), ('confirmed', 'cancelled'));
  if not found then perform app.fail('لا يمكن تنفيذ هذا الإجراء الآن'); end if;
end $$;

create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default app.new_code(8),
  type text not null check (type in ('inquiry', 'complaint', 'suggestion')),
  name text not null,
  phone text not null,
  message text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'closed')),
  replies jsonb not null default '[]',               -- [{text, by, at}]
  created_at timestamptz not null default now()
);
create function public.send_inquiry(p_type text, p_name text, p_phone text, p_message text) returns text language plpgsql security definer set search_path = '' as $$
declare r text; ph text := app.phone(p_phone);
begin
  if length(coalesce(app.txt(p_message, 1500), '')) < 10 then perform app.fail('اكتب الرسالة (10 أحرف على الأقل)'); end if;
  perform app.throttle('inquiry', ph, 5);
  insert into public.inquiries (type, name, phone, message) values (p_type, app.need(p_name, 'اكتب الاسم', 80), ph, app.txt(p_message, 1500)) returning ref into r;
  perform app.notify_staff('reception.manage', 'inquiry', case p_type when 'complaint' then 'شكوى جديدة' when 'suggestion' then 'اقتراح جديد' else 'استفسار جديد' end, 'من ' || p_name, '/reception?tab=inquiries');
  return r;
end $$;
create function public.track_inquiry(p_ref text, p_last4 text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('type', type, 'status', status, 'replies', replies, 'created_at', created_at) from public.inquiries where ref = upper(btrim(p_ref)) and right(phone, 4) = btrim(p_last4)
$$;
create function public.reply_inquiry(p_id uuid, p_text text, p_close boolean default false) returns void language plpgsql security definer set search_path = '' as $$
declare t text := app.txt(p_text, 1000);
begin
  perform app.require('reception.manage');
  if t is null and not p_close then perform app.fail('اكتب الرد'); end if;
  update public.inquiries set status = case when p_close then 'closed' else 'in_progress' end,
    replies = replies || case when t is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('text', t, 'by', app.my_name(), 'at', now())) end where id = p_id;
end $$;
