-- Behaviour notes, the points ledger, rewards and competitions.

create table public.points_ledger (                  -- append-only; balances are always sums
  id bigint generated always as identity primary key,
  student_id uuid not null references public.students on delete cascade,
  delta int not null check (delta <> 0 and abs(delta) <= 2000),
  source text not null check (source in ('hifz', 'juz', 'attendance', 'behavior', 'exam', 'competition', 'manual', 'redeem')),
  ref text,
  reason text not null,
  date date not null default app.today(),
  created_at timestamptz not null default now(),
  created_by uuid
);
create index on public.points_ledger (student_id, date);
create trigger immutable before update on public.points_ledger for each row execute function app.immutable_row();

create function app.award(p_student uuid, p_delta int, p_source text, p_ref text, p_reason text, p_date date default null) returns void
language sql set search_path = '' as $$
  insert into public.points_ledger (student_id, delta, source, ref, reason, date, created_by)
  select p_student, p_delta, p_source, p_ref, p_reason, coalesce(p_date, app.today()), auth.uid() where coalesce(p_delta, 0) <> 0
$$;
create function app.points_of(p_student uuid) returns int language sql stable set search_path = '' as
$$ select coalesce(sum(delta), 0)::int from public.points_ledger where student_id = p_student $$;

create table public.behavior_notes (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students on delete cascade,
  kind text not null check (kind in ('positive', 'warning', 'negative')),
  category text not null,
  description text not null,
  points int not null default 0,
  shared boolean not null default true,              -- visible to the family
  recorded_by uuid,
  recorded_by_name text,
  created_at timestamptz not null default now()
);
create index on public.behavior_notes (student_id, created_at desc);

create function public.add_behavior(p_student uuid, p_kind text, p_category text, p_description text, p_points int default 0, p_shared boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare s public.students; r uuid; pts int := abs(coalesce(p_points, 0)) * case when p_kind = 'positive' then 1 else -1 end;
begin
  s := app.student_for('behavior.record', p_student);
  if abs(pts) > 100 then perform app.fail('الحد الأقصى 100 نقطة'); end if;
  insert into public.behavior_notes (student_id, kind, category, description, points, shared, recorded_by, recorded_by_name)
  values (p_student, p_kind, app.need(p_category, 'اختر التصنيف', 60), app.need(p_description, 'اكتب وصف السلوك', 600), pts, p_shared, auth.uid(), app.my_name()) returning id into r;
  perform app.award(p_student, pts, 'behavior', r::text, p_category);
  if p_shared then
    perform app.notify('guardian', s.guardian_id, 'behavior', case when p_kind = 'positive' then 'إشادة بـ' else 'ملاحظة سلوك: ' end || app.first_name(s.full_name), p_description, '/students/' || p_student || '?tab=behavior');
  end if;
  return r;
end $$;

create function public.grant_points(p_student uuid, p_delta int, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.student_for('points.grant', p_student);
  if coalesce(p_delta, 0) = 0 or abs(p_delta) > 100 then perform app.fail('النقاط بين 1 و100'); end if;
  perform app.award(p_student, p_delta, 'manual', null, app.need(p_reason, 'اكتب السبب', 200));
end $$;

/** Honour board for a month (YYYY-MM) or all time: names and scores only, open to every signed-in member. */
create function public.honor_board(p_month text default null, p_circle uuid default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by t.rank, t.name), '[]') from (
    select s.id as student_id, s.full_name as name, c.name as circle, sum(l.delta)::int as score, rank() over (order by sum(l.delta) desc)::int as rank
    from public.points_ledger l join public.students s on s.id = l.student_id left join public.circles c on c.id = s.circle_id
    where s.status = 'active' and l.source <> 'redeem' and (p_month is null or to_char(l.date, 'YYYY-MM') = p_month) and (p_circle is null or s.circle_id = p_circle)
      and app.my_role() is not null
    group by s.id, c.name having sum(l.delta) > 0 order by score desc limit 50) t
$$;

create table public.rewards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  cost int not null check (cost > 0),
  stock int check (stock >= 0),                      -- null = unlimited
  active boolean not null default true
);
create table public.redemptions (
  id uuid primary key default gen_random_uuid(),
  reward_id uuid not null references public.rewards,
  student_id uuid not null references public.students on delete cascade,
  reward_name text not null,
  cost int not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'delivered', 'rejected')),
  created_at timestamptz not null default now()
);

create function public.save_reward(p_id uuid, p_name text, p_cost int, p_stock int default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(p_id, gen_random_uuid());
begin
  perform app.require('rewards.manage');
  if coalesce(p_cost, 0) <= 0 or p_stock < 0 then perform app.fail('حدد التكلفة والكمية'); end if;
  insert into public.rewards values (r, app.need(p_name, 'اكتب اسم الجائزة', 80), p_cost, p_stock, p_active)
  on conflict (id) do update set name = excluded.name, cost = excluded.cost, stock = excluded.stock, active = excluded.active;
  return r;
end $$;

create function public.request_reward(p_reward uuid, p_student uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare w public.rewards; s public.students; avail int; r uuid;
begin
  select * into s from public.students where id = p_student and (guardian_id = app.my_guardian() or id = app.my_student()) for update; -- serialises requests per student
  if s.id is null then perform app.fail('الطالب غير موجود ضمن نطاقك'); end if;
  select * into w from public.rewards where id = p_reward and active;
  if w.id is null then perform app.fail('الجائزة غير متاحة'); end if;
  if w.stock = 0 then perform app.fail('نفدت الكمية'); end if;
  avail := app.points_of(p_student) - coalesce((select sum(cost) from public.redemptions where student_id = p_student and status = 'pending'), 0);
  if avail < w.cost then perform app.fail('الرصيد المتاح ' || avail || ' نقطة، والجائزة تحتاج ' || w.cost); end if;
  insert into public.redemptions (reward_id, student_id, reward_name, cost) values (w.id, p_student, w.name, w.cost) returning id into r;
  perform app.notify_staff('rewards.manage', 'reward', 'طلب جائزة: ' || w.name, s.full_name || ' • ' || w.cost || ' نقطة', '/honor?tab=rewards');
  return r;
end $$;

create function public.decide_redemption(p_id uuid, p_action text) returns void language plpgsql security definer set search_path = '' as $$
declare d public.redemptions; s public.students;
begin
  perform app.require('rewards.manage');
  select * into d from public.redemptions where id = p_id for update;
  select * into s from public.students where id = d.student_id for update;
  if p_action = 'approve' and d.status = 'pending' then
    if app.points_of(d.student_id) < d.cost then perform app.fail('رصيد الطالب لا يكفي'); end if;
    update public.rewards set stock = stock - 1 where id = d.reward_id and stock > 0;
    if not found and exists (select 1 from public.rewards where id = d.reward_id and stock = 0) then perform app.fail('نفدت الكمية'); end if;
    perform app.award(d.student_id, -d.cost, 'redeem', d.id::text, 'استبدال: ' || d.reward_name);
    update public.redemptions set status = 'approved' where id = p_id;
  elsif p_action = 'reject' and d.status = 'pending' then update public.redemptions set status = 'rejected' where id = p_id;
  elsif p_action = 'deliver' and d.status = 'approved' then update public.redemptions set status = 'delivered' where id = p_id;
  else perform app.fail('لا يمكن تنفيذ هذا الإجراء على الطلب'); end if;
  perform app.notify(k, i, 'reward', case p_action when 'approve' then 'تمت الموافقة على جائزة ' when 'reject' then 'لم تتم الموافقة على جائزة ' else 'سُلّمت جائزة ' end || app.first_name(s.full_name), d.reward_name, '/honor?tab=rewards')
  from (values ('guardian', s.guardian_id), ('student', s.id)) t(k, i);
end $$;

create table public.competitions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  prize_points int[] not null default '{100,60,30}', -- first, second, third
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);
create table public.competition_entries (
  competition_id uuid references public.competitions on delete cascade,
  student_id uuid references public.students on delete cascade,
  score numeric(6,2),
  rank int,
  primary key (competition_id, student_id)
);

create function public.save_competition(p_id uuid, p_title text, p_description text, p_starts date, p_ends date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(p_id, gen_random_uuid());
begin
  perform app.require('rewards.manage');
  if p_starts is null or p_ends is null or p_ends < p_starts then perform app.fail('حدد تاريخ البداية والنهاية'); end if;
  insert into public.competitions (id, title, description, starts_on, ends_on) values (r, app.need(p_title, 'اكتب عنوان المسابقة', 120), app.txt(p_description, 1000), p_starts, p_ends)
  on conflict (id) do update set title = excluded.title, description = excluded.description, starts_on = excluded.starts_on, ends_on = excluded.ends_on;
  return r;
end $$;

create function public.join_competition(p_id uuid, p_student uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from app.visible_students() v where v = p_student) then perform app.fail('الطالب غير موجود ضمن نطاقك'); end if;
  if not exists (select 1 from public.competitions where id = p_id and status = 'open' and ends_on >= app.today()) then perform app.fail('انتهى التسجيل في المسابقة'); end if;
  insert into public.competition_entries values (p_id, p_student) on conflict do nothing;
end $$;

/** p_scores: {student_id: score}. Ranks, awards the top three and announces. */
create function public.close_competition(p_id uuid, p_scores jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare c public.competitions; e record;
begin
  perform app.require('rewards.manage');
  select * into c from public.competitions where id = p_id for update;
  if c.status is distinct from 'open' then perform app.fail('أُغلقت المسابقة مسبقًا'); end if;
  update public.competition_entries set score = (p_scores ->> student_id::text)::numeric where competition_id = p_id;
  if not exists (select 1 from public.competition_entries where competition_id = p_id and score is not null) then perform app.fail('أدخل درجات المشاركين'); end if;
  update public.competition_entries x set rank = t.r from (select student_id, rank() over (order by score desc) r from public.competition_entries where competition_id = p_id and score is not null) t
  where x.competition_id = p_id and x.student_id = t.student_id;
  for e in select x.*, s.guardian_id, s.full_name from public.competition_entries x join public.students s on s.id = x.student_id where competition_id = p_id and rank <= 3 loop
    perform app.award(e.student_id, c.prize_points[e.rank], 'competition', p_id::text, 'المركز ' || e.rank || '، ' || c.title);
    perform app.notify('guardian', e.guardian_id, 'achievement', app.first_name(e.full_name) || ' في المركز ' || e.rank, c.title, '/honor?tab=competitions');
    perform app.notify('student', e.student_id, 'achievement', 'مبارك! المركز ' || e.rank, c.title, '/honor?tab=competitions');
  end loop;
  update public.competitions set status = 'closed' where id = p_id;
end $$;
