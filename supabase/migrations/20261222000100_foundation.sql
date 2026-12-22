-- Foundation: identity, permissions, settings, counters, notifications, audit.
--
-- The rule the whole system rests on: clients can only READ tables (through RLS).
-- Every write is a SECURITY DEFINER function in `public` that checks a permission,
-- validates, and does all of its effects in one transaction. `app` holds internals and is
-- never exposed through the API.

create schema if not exists app;

-- ── Small helpers ───────────────────────────────────────────────────────────
create function app.fail(msg text) returns void language plpgsql as $$
begin raise exception '%', msg using errcode = 'P0001'; end $$;

create function app.today() returns date language sql stable as
$$ select (now() at time zone 'Africa/Cairo')::date $$;

/** Trimmed text; NULL when blank; cut to a maximum length. */
create function app.txt(v text, max int default 500) returns text language sql immutable as
$$ select nullif(left(btrim(coalesce(v, '')), max), '') $$;

create function app.need(v text, msg text, max int default 500) returns text language plpgsql immutable as $$
begin
  if app.txt(v, max) is null then raise exception '%', msg using errcode = 'P0001'; end if;
  return app.txt(v, max);
end $$;

/** Egyptian mobile → 01xxxxxxxxx (accepts +20, spaces and Arabic-Indic digits). */
create function app.phone(v text) returns text language plpgsql immutable as $$
declare d text := regexp_replace(translate(coalesce(v, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\D', '', 'g');
begin
  if d ~ '^0020' then d := substr(d, 3); end if;
  if d ~ '^201[0125]\d{8}$' then d := '0' || substr(d, 3); end if;
  if d !~ '^01[0125]\d{8}$' then
    raise exception 'رقم الهاتف غير صحيح (مثال: 01012345678)' using errcode = 'P0001';
  end if;
  return d;
end $$;

/** Random code from an unambiguous alphabet (no 0/O/1/I/L). */
create function app.new_code(len int default 8) returns text language sql volatile as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (('x' || substr(md5(gen_random_uuid()::text), 1, 7))::bit(28)::int % 31), 1), '')
  from generate_series(1, len)
$$;

create table app.counters (key text primary key, value bigint not null default 0);

/** Gap-free document numbers (R-2026-00001). The row lock serialises concurrent callers. */
create function app.next_number(prefix text, on_date date default null, width int default 5) returns text
language plpgsql as $$
declare y text := to_char(coalesce(on_date, app.today()), 'YYYY'); n bigint;
begin
  insert into app.counters as c (key, value) values (prefix || y, 1)
  on conflict (key) do update set value = c.value + 1 returning value into n;
  return prefix || '-' || y || '-' || lpad(n::text, width, '0');
end $$;

-- ── People the accounts link to ─────────────────────────────────────────────
create table public.teachers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text,
  specialization text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.circles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  level text not null default 'مبتدئ',
  teacher_id uuid references public.teachers,
  capacity int not null default 15 check (capacity > 0),
  room text,
  days int[] not null default '{}',           -- 0 = Saturday … 6 = Friday
  starts_at time,
  ends_at time,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

create table public.guardians (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text not null unique,
  email text,
  relation text,
  created_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  birth_date date,
  gender text not null default 'male' check (gender in ('male', 'female')),
  guardian_id uuid not null references public.guardians,
  circle_id uuid references public.circles,
  status text not null default 'active' check (status in ('active', 'paused', 'graduated', 'withdrawn')),
  enroll_type text not null default 'quran' check (enroll_type in ('quran', 'nursery', 'both')),
  medical_notes text,
  qr_token text not null unique default app.new_code(16),
  joined_on date not null default app.today(),
  created_at timestamptz not null default now()
);
create index on public.students (circle_id);
create index on public.students (guardian_id);

-- ── Accounts & permissions ──────────────────────────────────────────────────
create table app.roles (role text primary key, label text not null);
insert into app.roles values
  ('admin', 'مدير الدار'), ('supervisor', 'مشرف تعليمي'), ('accountant', 'محاسب'), ('secretary', 'سكرتارية'),
  ('examiner', 'لجنة اختبار'), ('teacher', 'محفّظ'), ('student', 'طالب'), ('parent', 'ولي أمر');

-- The one and only permission matrix. RLS, write functions and the UI all read it.
create table app.role_permissions (role text references app.roles, permission text, primary key (role, permission));
insert into app.role_permissions
select r, p from (values
  ('students.all',        '{admin,supervisor,accountant,secretary}'::text[]),
  ('students.manage',     '{admin,secretary}'),
  ('academy.manage',      '{admin}'),               -- teachers, circles, rules, public site
  ('accounts.manage',     '{admin}'),
  ('audit.view',          '{admin}'),
  ('hifz.record',         '{admin,supervisor,teacher}'),
  ('attendance.record',   '{admin,supervisor,teacher}'),
  ('attendance.staff',    '{admin,supervisor}'),
  ('excuses.decide',      '{admin,supervisor,teacher}'),
  ('behavior.record',     '{admin,supervisor,teacher}'),
  ('points.grant',        '{admin,supervisor,teacher}'),
  ('rewards.manage',      '{admin,supervisor}'),
  ('exams.manage',        '{admin,supervisor,teacher}'),
  ('exams.all',           '{admin,supervisor}'),
  ('certificates.issue',  '{admin,supervisor}'),
  ('news.publish',        '{admin,supervisor}'),
  ('messages.office',     '{admin,supervisor,secretary}'),
  ('admissions.view',     '{admin,supervisor,secretary}'),
  ('admissions.review',   '{admin,supervisor}'),
  ('admissions.decide',   '{admin}'),
  ('reception.manage',    '{admin,secretary}'),
  ('schedule.manage',     '{admin,supervisor}'),
  ('finance.view',        '{admin,accountant}'),
  ('finance.manage',      '{admin,accountant}'),
  ('reports.view',        '{admin,supervisor,teacher}')
) t(p, rs), unnest(rs) r;

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  role text not null references app.roles,
  full_name text not null,
  teacher_id uuid references public.teachers,
  guardian_id uuid references public.guardians,
  student_id uuid references public.students,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((role in ('teacher', 'examiner')) = (teacher_id is not null)),
  check ((role = 'parent') = (guardian_id is not null)),
  check ((role = 'student') = (student_id is not null))
);

create table public.invites (
  code text primary key default app.new_code(10),
  role text not null references app.roles,
  full_name text not null,
  phone text,
  teacher_id uuid references public.teachers,
  guardian_id uuid references public.guardians,
  student_id uuid references public.students,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days',
  claimed_by uuid,
  claimed_at timestamptz
);

-- Who am I? All of these ignore deactivated accounts, so switching one off is immediate.
create function app.me() returns public.profiles language sql stable security definer set search_path = '' as
$$ select p from public.profiles p where p.id = auth.uid() and p.active $$;
create function app.my_teacher() returns uuid language sql stable security definer set search_path = '' as
$$ select teacher_id from public.profiles where id = auth.uid() and active $$;
create function app.my_guardian() returns uuid language sql stable security definer set search_path = '' as
$$ select guardian_id from public.profiles where id = auth.uid() and active $$;
create function app.my_student() returns uuid language sql stable security definer set search_path = '' as
$$ select student_id from public.profiles where id = auth.uid() and active $$;
create function app.my_role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.profiles where id = auth.uid() and active $$;
create function app.my_name() returns text language sql stable security definer set search_path = '' as
$$ select full_name from public.profiles where id = auth.uid() $$;

create function app.can(p text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles me join app.role_permissions rp on rp.role = me.role
                 where me.id = auth.uid() and me.active and rp.permission = p)
$$;
create function app.require(p text) returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'سجّل الدخول أولًا' using errcode = '42501'; end if;
  if not app.can(p) then raise exception 'ليست لديك صلاحية لهذا الإجراء' using errcode = '42501'; end if;
end $$;

-- ── Settings ────────────────────────────────────────────────────────────────
create table public.settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
insert into public.settings (key, value) values
  ('site', '{
    "name": "دار المناجاة لتحفيظ القرآن الكريم", "tagline": "حفظٌ متقن، ومراجعةٌ لا تنقطع",
    "about": "دار لتحفيظ القرآن الكريم للبنين والبنات، بمنهج يجمع الحفظ الجديد ومراجعة الماضي القريب والبعيد، ومتابعة يومية مع أولياء الأمور.",
    "programs": [{"name": "حلقات التحفيظ", "time": "السبت – الخميس، 4 – 7 م"}, {"name": "نور البيان للمبتدئين", "time": "السبت – الأربعاء، 10 – 12 ص"}],
    "address": "", "phone": "", "whatsapp": "", "hours": "يوميًا عدا الجمعة"}'),
  ('points', '{
    "hifz": {"excellent": 10, "good": 6, "average": 3, "weak": 0}, "repeat": 0, "juz": 50,
    "exam": {"pass": 15, "distinction": 30},
    "attendance": {"present": 2, "late": 0, "excused": 0, "absent": -3, "early_leave": 0}}'),
  ('rules', '{"absence_streak": 3, "late_grace_minutes": 15, "invoice_due_day": 10}');

create function app.setting(k text, path text[]) returns jsonb language sql stable security definer set search_path = '' as
$$ select value #> path from public.settings where key = k $$;
create function app.setting_int(k text, variadic path text[]) returns int language sql stable security definer set search_path = '' as
$$ select coalesce((select (value #>> path)::numeric::int from public.settings where key = k), 0) $$;

-- ── Notifications: addressed to a record, not an account ────────────────────
-- so a parent who signs up later still finds everything about their child.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  to_kind text not null check (to_kind in ('guardian', 'student', 'teacher', 'permission')),
  to_id uuid,
  to_permission text,
  type text not null,
  title text not null,
  body text,
  link text,
  created_at timestamptz not null default now()
);
create index on public.notifications (to_id, created_at desc);
create index on public.notifications (to_permission, created_at desc);
create table public.notification_reads (
  notification_id uuid references public.notifications on delete cascade,
  profile_id uuid references public.profiles on delete cascade,
  primary key (notification_id, profile_id)
);

create function app.notify(kind text, target uuid, type text, title text, body text default null, link text default null)
returns void language sql as $$
  insert into public.notifications (to_kind, to_id, type, title, body, link)
  select kind, target, type, title, body, link where target is not null
$$;
create function app.notify_staff(permission text, type text, title text, body text default null, link text default null)
returns void language sql as
$$ insert into public.notifications (to_kind, to_permission, type, title, body, link) values ('permission', permission, type, title, body, link) $$;

-- ── Audit ───────────────────────────────────────────────────────────────────
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  actor_name text,
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb
);
create index on public.audit_log (at desc);

/** Attached to every sensitive table in the lockdown migration. Stores only changed fields on update. */
create function app.audit() returns trigger language plpgsql security definer set search_path = '' as $$
declare b jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; a jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; k text;
begin
  if tg_op = 'UPDATE' then
    for k in select key from jsonb_each(a) loop
      if a -> k is not distinct from b -> k and k <> 'id' then a := a - k; b := b - k; end if;
    end loop;
    if a - 'id' = '{}'::jsonb then return null; end if;
  end if;
  insert into public.audit_log (actor, actor_name, action, entity, entity_id, before, after)
  values (auth.uid(), app.my_name(), lower(tg_op), tg_table_name, coalesce(a, b) ->> 'id', b, a);
  return null;
end $$;

create function app.immutable_row() returns trigger language plpgsql as $$
begin raise exception 'هذا السجل لا يُعدَّل ولا يُحذف، صحّحه بحركة عكسية' using errcode = 'P0001'; end $$;

-- ── Account API ─────────────────────────────────────────────────────────────
create function public.me() returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(p) || jsonb_build_object('role_label', r.label,
    'permissions', (select coalesce(jsonb_agg(permission), '[]') from app.role_permissions where role = p.role))
  from public.profiles p join app.roles r using (role) where p.id = auth.uid() and p.active
$$;

create function app.issue_invite(p_role text, p_name text, p_phone text, p_link uuid) returns text
language plpgsql set search_path = '' as $$
declare c text;
begin
  insert into public.invites (role, full_name, phone, teacher_id, guardian_id, student_id, created_by)
  values (p_role, p_name, p_phone,
    case when p_role in ('teacher', 'examiner') then p_link end,
    case when p_role = 'parent' then p_link end,
    case when p_role = 'student' then p_link end, auth.uid())
  returning code into c;
  return c;
end $$;

/** Run once from the SQL editor to get the first administrator's invitation code. */
create function app.first_admin_invite(p_name text) returns text language sql as
$$ select app.issue_invite('admin', p_name, null, null) $$;

create function public.create_invite(p_role text, p_link uuid default null, p_name text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare n text; ph text;
begin
  -- the front desk may invite families; every other account is the administrator's to give
  if p_role in ('parent', 'student') then perform app.require('students.manage'); else perform app.require('accounts.manage'); end if;
  if p_role in ('teacher', 'examiner') then select full_name, phone into n, ph from public.teachers where id = p_link;
  elsif p_role = 'parent' then select full_name, phone into n, ph from public.guardians where id = p_link;
  elsif p_role = 'student' then select full_name into n from public.students where id = p_link;
  else n := app.need(p_name, 'اكتب اسم صاحب الحساب', 80); end if;
  if n is null then perform app.fail('اختر صاحب الحساب'); end if;
  return app.issue_invite(p_role, n, ph, p_link);
end $$;

/** The signed-in user turns an invitation code into a profile. */
create function public.claim_invite(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.invites;
begin
  if auth.uid() is null then perform app.fail('سجّل الدخول أولًا'); end if;
  if exists (select 1 from public.profiles where id = auth.uid()) then perform app.fail('هذا الحساب مفعّل بالفعل'); end if;
  select * into i from public.invites where code = upper(btrim(p_code)) for update;
  if i.code is null or i.claimed_at is not null or i.expires_at < now() then
    perform app.fail('رمز الدعوة غير صحيح أو انتهت صلاحيته');
  end if;
  insert into public.profiles (id, role, full_name, teacher_id, guardian_id, student_id)
  values (auth.uid(), i.role, i.full_name, i.teacher_id, i.guardian_id, i.student_id);
  update public.invites set claimed_by = auth.uid(), claimed_at = now() where code = i.code;
  return public.me();
end $$;

create function public.set_profile_active(p_id uuid, p_active boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('accounts.manage');
  if p_id = auth.uid() then perform app.fail('لا يمكنك إيقاف حسابك'); end if;
  update public.profiles set active = p_active where id = p_id;
end $$;

create function public.save_setting(p_key text, p_value jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('academy.manage');
  if jsonb_typeof(p_value) <> 'object' then perform app.fail('قيمة غير صالحة'); end if;
  if p_key = 'site' then perform app.need(p_value ->> 'name', 'اكتب اسم الدار'); end if;
  update public.settings set value = value || p_value, updated_at = now() where key = p_key;
  if not found then perform app.fail('إعداد غير معروف'); end if;
end $$;

create function public.site_info() returns jsonb language sql stable security definer set search_path = '' as
$$ select value from public.settings where key = 'site' $$;

create function public.mark_notifications_read(p_ids uuid[]) returns void language sql security definer set search_path = '' as $$
  insert into public.notification_reads (notification_id, profile_id)
  select n.id, p.id from public.notifications n join public.profiles p on p.id = auth.uid() and p.active
  where n.id = any (p_ids) on conflict do nothing
$$;
