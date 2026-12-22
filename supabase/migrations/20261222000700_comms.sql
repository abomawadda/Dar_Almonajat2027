-- News (announcements and circulars that need acknowledgement), direct messages, events.

create function app.in_audience(a text) returns boolean language sql stable security definer set search_path = '' as $$
  select case when app.can('news.publish') then true else coalesce(case a
    when 'all' then app.my_role() is not null
    when 'teachers' then app.my_role() in ('teacher', 'examiner')
    when 'parents' then app.my_role() = 'parent'
    when 'students' then app.my_role() = 'student'
    when 'families' then app.my_role() in ('parent', 'student') end, false) end
$$;

create table public.news (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  audience text not null default 'all' check (audience in ('all', 'teachers', 'parents', 'students', 'families')),
  needs_ack boolean not null default false,          -- true = تعميم يلزم الإقرار بقراءته
  pinned boolean not null default false,
  published_by_name text,
  created_at timestamptz not null default now()
);
create table public.news_acks (
  news_id uuid references public.news on delete cascade,
  profile_id uuid references public.profiles on delete cascade,
  name text,
  at timestamptz not null default now(),
  primary key (news_id, profile_id)
);

create function public.publish_news(p_title text, p_body text, p_audience text default 'all', p_needs_ack boolean default false, p_pinned boolean default false) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r uuid;
begin
  perform app.require('news.publish');
  insert into public.news (title, body, audience, needs_ack, pinned, published_by_name)
  values (app.need(p_title, 'اكتب العنوان', 140), app.need(p_body, 'اكتب النص', 5000), p_audience, p_needs_ack, p_pinned, app.my_name()) returning id into r;
  return r;
end $$;
create function public.delete_news(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.require('news.publish'); delete from public.news where id = p_id; end $$;
create function public.ack_news(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.news where id = p_id and needs_ack and app.in_audience(audience)) then perform app.fail('التعميم غير موجود'); end if;
  insert into public.news_acks (news_id, profile_id, name) values (p_id, auth.uid(), app.my_name()) on conflict do nothing;
end $$;

create table public.conversations (                  -- a family with one teacher, or with the office (teacher_id null)
  id uuid primary key default gen_random_uuid(),
  guardian_id uuid not null references public.guardians,
  teacher_id uuid references public.teachers,
  last_message text,
  last_at timestamptz not null default now(),
  guardian_unread int not null default 0,
  staff_unread int not null default 0,
  unique nulls not distinct (guardian_id, teacher_id)
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations on delete cascade,
  from_family boolean not null,
  sender_id uuid,
  sender_name text not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index on public.messages (conversation_id, created_at);
create trigger immutable before update on public.messages for each row execute function app.immutable_row();

create function app.my_conversations() returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from public.conversations where guardian_id = (select app.my_guardian()) or teacher_id = (select app.my_teacher())
    or (teacher_id is null and (select app.can('messages.office')))
$$;

/** p_office: speak for (or to) the administration rather than a teacher. */
create function public.send_message(p_guardian uuid, p_teacher uuid, p_body text) returns uuid language plpgsql security definer set search_path = '' as $$
declare fam boolean := app.my_guardian() is not null; conv uuid; b text := app.need(p_body, 'اكتب الرسالة', 2000);
begin
  if fam then
    p_guardian := app.my_guardian();
    if p_teacher is not null and not exists (select 1 from public.students s join public.circles c on c.id = s.circle_id where s.guardian_id = p_guardian and c.teacher_id = p_teacher) then
      perform app.fail('يمكنك مراسلة محفّظ أبنائك أو الإدارة');
    end if;
  elsif p_teacher is null then perform app.require('messages.office');
  elsif p_teacher is distinct from app.my_teacher() or not exists (select 1 from public.students where guardian_id = p_guardian and id in (select app.visible_students())) then
    perform app.fail('يمكنك مراسلة أولياء أمور طلاب حلقاتك');
  end if;
  insert into public.conversations as c (guardian_id, teacher_id, last_message, guardian_unread, staff_unread)
  values (p_guardian, p_teacher, left(b, 120), (not fam)::int, fam::int)
  on conflict (guardian_id, teacher_id) do update set last_message = excluded.last_message, last_at = now(),
    guardian_unread = case when fam then 0 else c.guardian_unread + 1 end, staff_unread = case when fam then c.staff_unread + 1 else 0 end
  returning id into conv;
  insert into public.messages (conversation_id, from_family, sender_id, sender_name, body) values (conv, fam, auth.uid(), app.my_name(), b);
  return conv;
exception when foreign_key_violation then perform app.fail('اختر المرسل إليه'); return null;
end $$;

create function public.read_conversation(p_id uuid) returns void language sql security definer set search_path = '' as $$
  update public.conversations set guardian_unread = case when app.my_guardian() is not null then 0 else guardian_unread end,
    staff_unread = case when app.my_guardian() is null then 0 else staff_unread end
  where id = p_id and id in (select app.my_conversations())
$$;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  type text not null default 'other' check (type in ('celebration', 'competition', 'trip', 'meeting', 'lecture', 'holiday', 'other')),
  date date not null,
  time time,
  place text,
  audience text not null default 'all' check (audience in ('all', 'teachers', 'parents', 'students', 'families')),
  description text
);
create function public.save_event(p_id uuid, p_title text, p_type text, p_date date, p_time time default null, p_place text default null, p_audience text default 'all', p_description text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(p_id, gen_random_uuid());
begin
  perform app.require('schedule.manage');
  if p_date is null then perform app.fail('اختر التاريخ'); end if;
  insert into public.events values (r, app.need(p_title, 'اكتب عنوان الفعالية', 120), p_type, p_date, p_time, app.txt(p_place, 80), p_audience, app.txt(p_description, 1000))
  on conflict (id) do update set title = excluded.title, type = excluded.type, date = excluded.date, time = excluded.time, place = excluded.place, audience = excluded.audience, description = excluded.description;
  return r;
end $$;
create function public.delete_event(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform app.require('schedule.manage'); delete from public.events where id = p_id; end $$;
