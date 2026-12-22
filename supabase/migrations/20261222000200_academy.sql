-- Academy: teachers, circles, guardians, students, and the visibility rule everything scopes by.

/** Students the caller may see. One definition, used by every student-related policy. */
create function app.visible_students() returns setof uuid language sql stable security definer set search_path = '' as $$
  select s.id from public.students s where (select app.can('students.all'))
  union
  select s.id from public.students s join public.circles c on c.id = s.circle_id where c.teacher_id = (select app.my_teacher()) and (select app.my_role()) = 'teacher'
  union
  select s.id from public.students s where s.guardian_id = (select app.my_guardian())
  union
  select me from app.my_student() me where me is not null   -- a NULL here would poison every NOT IN
$$;

/** Guard for writes about a student: permission + visibility. Returns the row. */
create function app.student_for(p_permission text, p_student uuid) returns public.students
language plpgsql stable security definer set search_path = '' as $$
declare s public.students;
begin
  perform app.require(p_permission);
  select * into s from public.students where id = p_student and id in (select app.visible_students());
  if s.id is null then raise exception 'الطالب غير موجود ضمن نطاقك' using errcode = '42501'; end if;
  return s;
end $$;

create function app.teaches(p_circle uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select app.can('students.all') or exists (select 1 from public.circles where id = p_circle and teacher_id = app.my_teacher() and app.my_role() = 'teacher')
$$;

create function app.first_name(n text) returns text language sql immutable as $$ select substring(n from '^(?:(?:عبد|أبو|أم)\s+)?\S+') $$;

create view public.circle_overview with (security_invoker = true) as
  select c.*, t.full_name as teacher_name,
    (select count(*) from public.students s where s.circle_id = c.id and s.status = 'active')::int as students_count
  from public.circles c left join public.teachers t on t.id = c.teacher_id;

create function public.save_teacher(p_id uuid, p_name text, p_phone text, p_specialization text, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(p_id, gen_random_uuid());
begin
  perform app.require('academy.manage');
  insert into public.teachers (id, full_name, phone, specialization, active)
  values (r, app.need(p_name, 'اكتب الاسم', 80), case when app.txt(p_phone) is not null then app.phone(p_phone) end, app.txt(p_specialization, 80), p_active)
  on conflict (id) do update set full_name = excluded.full_name, phone = excluded.phone, specialization = excluded.specialization, active = excluded.active;
  return r;
end $$;

/** Create/update a circle including its weekly timetable; refuses double-booking a room or a teacher. */
create function public.save_circle(p_id uuid, p_name text, p_level text, p_teacher uuid, p_capacity int, p_room text default null,
  p_days int[] default '{}', p_starts time default null, p_ends time default null, p_active boolean default true) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(p_id, gen_random_uuid()); clash text; rm text := app.txt(p_room, 60);
begin
  perform app.require('schedule.manage');
  if p_id is null then perform app.require('academy.manage'); end if;
  if coalesce(p_capacity, 0) < 1 then perform app.fail('حدد سعة الحلقة'); end if;
  if exists (select 1 from unnest(p_days) d where d not between 0 and 6) then perform app.fail('أيام غير صالحة'); end if;
  if cardinality(p_days) > 0 and (p_starts is null or p_ends is null or p_ends <= p_starts) then perform app.fail('حدد وقت البداية والنهاية، والنهاية بعد البداية'); end if;
  if p_active then
    select case when c.room = rm then 'القاعة محجوزة لـ ' || c.name || ' في نفس الوقت' else 'المحفّظ لديه ' || c.name || ' في نفس الوقت' end into clash
    from public.circles c
    where c.id <> r and c.active and c.days && p_days and c.starts_at < p_ends and p_starts < c.ends_at and (c.room = rm or c.teacher_id = p_teacher) limit 1;
    if clash is not null then perform app.fail(clash); end if;
  elsif exists (select 1 from public.students where circle_id = r and status = 'active') then
    perform app.fail('انقل طلاب الحلقة أولًا');
  end if;
  insert into public.circles (id, name, level, teacher_id, capacity, room, days, starts_at, ends_at, active)
  values (r, app.need(p_name, 'اكتب اسم الحلقة', 80), coalesce(app.txt(p_level, 40), 'مبتدئ'), p_teacher, p_capacity, rm, p_days, p_starts, p_ends, p_active)
  on conflict (id) do update set name = excluded.name, level = excluded.level, teacher_id = excluded.teacher_id, capacity = excluded.capacity,
    room = excluded.room, days = excluded.days, starts_at = excluded.starts_at, ends_at = excluded.ends_at, active = excluded.active;
  return r;
exception when unique_violation then perform app.fail('توجد حلقة بهذا الاسم'); return null;
end $$;

/** Locks the circle row so two people cannot take the last seat at once. */
create function app.take_seat(p_circle uuid) returns public.circles language plpgsql set search_path = '' as $$
declare c public.circles;
begin
  select * into c from public.circles where id = p_circle and active for update;
  if c.id is null then perform app.fail('اختر الحلقة'); end if;
  if (select count(*) from public.students where circle_id = p_circle and status = 'active') >= c.capacity then
    perform app.fail('اكتملت سعة ' || c.name);
  end if;
  return c;
end $$;

create function app.guardian_by_phone(p_name text, p_phone text, p_email text default null, p_relation text default null) returns uuid
language plpgsql set search_path = '' as $$
declare g uuid; ph text := app.phone(p_phone);
begin
  insert into public.guardians (full_name, phone, email, relation)
  values (app.need(p_name, 'اكتب اسم ولي الأمر', 80), ph, app.txt(p_email, 120), app.txt(p_relation, 30))
  on conflict (phone) do nothing returning id into g;
  if g is null then select id into g from public.guardians where phone = ph; end if;
  return g;
end $$;

create function app.add_student(p_name text, p_birth date, p_gender text, p_guardian uuid, p_circle uuid, p_type text, p_medical text, p_juz int)
returns uuid language plpgsql set search_path = '' as $$
declare r uuid; n text := regexp_replace(app.need(p_name, 'اكتب اسم الطالب', 100), '\s+', ' ', 'g');
begin
  if array_length(string_to_array(n, ' '), 1) < 2 then perform app.fail('اكتب اسم الطالب كاملًا'); end if;
  if p_birth > app.today() then perform app.fail('تاريخ الميلاد غير صحيح'); end if;
  if exists (select 1 from public.students where guardian_id = p_guardian and full_name = n) then perform app.fail(n || ' مسجّل بالفعل'); end if;
  if p_circle is not null then perform app.take_seat(p_circle); end if;
  insert into public.students (full_name, birth_date, gender, guardian_id, circle_id, enroll_type, medical_notes)
  values (n, p_birth, coalesce(p_gender, 'male'), p_guardian, p_circle, coalesce(p_type, 'quran'), app.txt(p_medical)) returning id into r;
  perform app.start_progress(r, coalesce(p_juz, 0));
  return r;
end $$;

create function public.add_student(p_name text, p_birth date, p_gender text, p_guardian_name text, p_guardian_phone text, p_circle uuid,
  p_juz int default 0, p_medical text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('students.manage');
  return app.add_student(p_name, p_birth, p_gender, app.guardian_by_phone(p_guardian_name, p_guardian_phone), p_circle, 'quran', p_medical, p_juz);
end $$;

create function public.update_student(p_id uuid, p_name text, p_birth date, p_gender text, p_circle uuid, p_status text, p_medical text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.students;
begin
  s := app.student_for('students.manage', p_id);
  if p_status = 'active' and p_circle is not null and (s.circle_id is distinct from p_circle or s.status <> 'active') then perform app.take_seat(p_circle); end if;
  update public.students set full_name = app.need(p_name, 'اكتب اسم الطالب', 100), birth_date = p_birth, gender = p_gender,
    circle_id = p_circle, status = p_status, medical_notes = app.txt(p_medical) where id = p_id;
end $$;

create function public.update_guardian(p_id uuid, p_name text, p_phone text, p_relation text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('students.manage');
  update public.guardians set full_name = app.need(p_name, 'اكتب اسم ولي الأمر', 80), phone = app.phone(p_phone), relation = app.txt(p_relation, 30) where id = p_id;
exception when unique_violation then perform app.fail('الهاتف مسجّل لولي أمر آخر');
end $$;

/** All-or-nothing import. rows: [{name, birth, gender, circle, guardian, phone, juz}] */
create function public.import_students(p_rows jsonb) returns int language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int := 0; c uuid;
begin
  perform app.require('students.manage');
  if jsonb_array_length(p_rows) > 500 then perform app.fail('الحد الأقصى 500 طالب في المرة الواحدة'); end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    n := n + 1;
    select id into c from public.circles where name = btrim(r ->> 'circle');
    begin
      if c is null then perform app.fail('حلقة غير موجودة: ' || coalesce(r ->> 'circle', '—')); end if;
      perform app.add_student(r ->> 'name', nullif(r ->> 'birth', '')::date, coalesce(nullif(r ->> 'gender', ''), 'male'),
        app.guardian_by_phone(coalesce(nullif(r ->> 'guardian', ''), 'ولي أمر ' || (r ->> 'name')), r ->> 'phone'), c, 'quran', null, coalesce(nullif(r ->> 'juz', '')::int, 0));
    exception when raise_exception then perform app.fail('الصف ' || n || ': ' || sqlerrm); end;
  end loop;
  return n;
end $$;
