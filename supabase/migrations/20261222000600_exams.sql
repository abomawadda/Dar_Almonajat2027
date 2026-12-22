-- Exams (periodic by the circle's teacher, official by a committee) and verifiable certificates.

create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  serial text not null unique,
  verify_code text not null unique default app.new_code(10),
  student_id uuid not null references public.students,
  student_name text not null,                        -- as printed on the day
  circle_name text,
  teacher_name text,
  type text not null,
  grade text,
  note text,
  exam_id uuid,
  issued_on date not null default app.today(),
  issued_by_name text,
  revoked_at timestamptz,
  revoke_reason text
);
create table public.exams (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('periodic', 'official')),
  title text not null,
  circle_id uuid not null references public.circles,
  date date not null,
  time time,
  scope int4range,
  scope_note text,
  rubric jsonb not null,                             -- [{key, label, max}]
  total_marks int not null check (total_marks > 0),
  pass_percent int not null default 60 check (pass_percent between 1 and 100),
  certificate_type text,
  retake_of uuid references public.exams,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create table public.exam_examiners (exam_id uuid references public.exams on delete cascade, teacher_id uuid references public.teachers, primary key (exam_id, teacher_id));
create table public.exam_entries (
  exam_id uuid references public.exams on delete cascade,
  student_id uuid references public.students on delete cascade,
  absent boolean not null default false,
  scores jsonb,
  total numeric(6,2),
  percent numeric(5,1),
  passed boolean,
  grade text,
  note text,
  graded_by_name text,
  primary key (exam_id, student_id)
);
create index on public.exam_entries (student_id);

/** Exams whose marks the caller may read and enter before publication. */
create function app.gradable_exams() returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from public.exams where (select app.can('exams.all'))
  union
  select e.id from public.exams e join public.circles c on c.id = e.circle_id where e.kind = 'periodic' and c.teacher_id = (select app.my_teacher()) and (select app.my_role()) = 'teacher'
  union
  select exam_id from public.exam_examiners where teacher_id = (select app.my_teacher())
$$;

/** An outside examiner sees the candidates in front of them and no one else. */
create function app.examined_students() returns setof uuid language sql stable security definer set search_path = '' as
$$ select student_id from public.exam_entries where exam_id in (select app.gradable_exams()) $$;

create function app.exam_for_grading(p_exam uuid) returns public.exams language plpgsql set search_path = '' as $$
declare e public.exams;
begin
  select * into e from public.exams where id = p_exam and id in (select app.gradable_exams()) for update;
  if e.id is null then raise exception 'ليست لديك صلاحية على هذا الاختبار' using errcode = '42501'; end if;
  return e;
end $$;

create function public.create_exam(p_kind text, p_title text, p_circle uuid, p_date date, p_time time default null, p_from int default null, p_to int default null,
  p_scope_note text default null, p_rubric jsonb default null, p_pass_percent int default 60, p_examiners uuid[] default '{}', p_certificate text default null,
  p_students uuid[] default null, p_retake_of uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare r uuid; rub jsonb; tot int;
begin
  perform app.require('exams.manage');
  if not app.teaches(p_circle) then perform app.fail('اختر حلقة من حلقاتك'); end if;
  if p_kind = 'official' then
    perform app.require('exams.all');
    if coalesce(cardinality(p_examiners), 0) = 0 then perform app.fail('اختر عضوًا واحدًا على الأقل في لجنة الامتحان'); end if;
  end if;
  if p_date is null then perform app.fail('اختر التاريخ'); end if;
  rub := coalesce(p_rubric, '[{"key":"hifz","label":"الحفظ","max":60},{"key":"tajweed","label":"أحكام التجويد","max":20},{"key":"makharij","label":"المخارج والأداء","max":10},{"key":"waqf","label":"الوقف والابتداء","max":10}]');
  select jsonb_agg(x), sum((x ->> 'max')::int) into rub, tot from jsonb_array_elements(rub) x where (x ->> 'max')::int > 0;
  if tot is null then perform app.fail('حدد بندًا واحدًا على الأقل في معايير التقييم'); end if;
  insert into public.exams (kind, title, circle_id, date, time, scope, scope_note, rubric, total_marks, pass_percent, certificate_type, retake_of)
  values (p_kind, app.need(p_title, 'اكتب عنوان الاختبار', 120), p_circle, p_date, p_time, case when p_from is not null then app.portion(p_from, p_to) end, app.txt(p_scope_note),
    rub, tot, p_pass_percent, case when p_kind = 'official' then app.txt(p_certificate, 80) end, p_retake_of) returning id into r;
  insert into public.exam_entries (exam_id, student_id)
  select r, id from public.students where circle_id = p_circle and status = 'active' and (p_students is null or id = any (p_students));
  if not found then perform app.fail('لا يوجد طلاب نشطون في الحلقة'); end if;
  insert into public.exam_examiners select r, unnest(p_examiners) where p_kind = 'official' on conflict do nothing;
  perform app.notify('teacher', t, 'exam', 'لجنة امتحان: ' || p_title, 'بتاريخ ' || p_date, '/exams/' || r) from unnest(p_examiners) t where p_kind = 'official';
  perform app.notify('guardian', s.guardian_id, 'exam', 'اختبار قادم لـ' || app.first_name(s.full_name), p_title || '، ' || p_date, '/exams')
  from public.exam_entries e join public.students s on s.id = e.student_id where e.exam_id = r;
  return r;
exception when check_violation then perform app.fail('راجع نسبة النجاح ونوع الاختبار'); return null;
end $$;

create function public.delete_exam(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare e public.exams;
begin
  perform app.require('exams.manage'); e := app.exam_for_grading(p_id);
  if e.published_at is not null then perform app.fail('نُشرت النتائج، لا يمكن الحذف'); end if;
  delete from public.exams where id = p_id;
end $$;

create function public.grade_entry(p_exam uuid, p_student uuid, p_scores jsonb, p_absent boolean default false, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.exams; c jsonb; v numeric; tot numeric := 0; pc numeric; ok boolean; g text;
begin
  e := app.exam_for_grading(p_exam);
  if e.published_at is not null then perform app.fail('نُشرت النتائج، لا يمكن التعديل'); end if;
  if not p_absent then
    for c in select * from jsonb_array_elements(e.rubric) loop
      v := nullif(p_scores ->> (c ->> 'key'), '')::numeric;
      if v is null or v < 0 or v > (c ->> 'max')::int then perform app.fail('درجة «' || (c ->> 'label') || '» بين 0 و' || (c ->> 'max')); end if;
      tot := tot + v;
    end loop;
  end if;
  pc := round(tot * 100 / e.total_marks, 1); ok := not p_absent and pc >= e.pass_percent;
  g := case when p_absent then 'غائب' when not ok then 'لم يجتز' when pc >= 90 then 'ممتاز' when pc >= 80 then 'جيد جدًا' when pc >= 70 then 'جيد' else 'مقبول' end;
  update public.exam_entries set absent = p_absent, scores = case when p_absent then null else p_scores end, total = tot, percent = pc, passed = ok, grade = g, note = app.txt(p_note), graded_by_name = app.my_name()
  where exam_id = p_exam and student_id = p_student;
  if not found then perform app.fail('الطالب ليس ضمن هذا الاختبار'); end if;
  return jsonb_build_object('total', tot, 'percent', pc, 'grade', g, 'passed', ok);
end $$;

create function app.issue_certificate(p_student uuid, p_type text, p_grade text, p_note text, p_exam uuid) returns uuid language plpgsql set search_path = '' as $$
declare r uuid; s public.students; cn text; tn text; sn text := app.next_number('DAR', null, 4);
begin
  select * into s from public.students where id = p_student;
  if s.id is null then perform app.fail('اختر الطالب'); end if;
  select circle_overview.name, teacher_name into cn, tn from public.circle_overview where id = s.circle_id;
  insert into public.certificates (serial, student_id, student_name, circle_name, teacher_name, type, grade, note, exam_id, issued_by_name)
  values (sn, s.id, s.full_name, cn, tn, app.need(p_type, 'اختر نوع الشهادة', 80), app.txt(p_grade, 40), app.txt(p_note), p_exam, app.my_name()) returning id into r;
  perform app.notify(k, i, 'certificate', 'شهادة جديدة: ' || p_type, s.full_name || '، ' || sn, '/certificates') from (values ('guardian', s.guardian_id), ('student', s.id)) t(k, i);
  return r;
end $$;

create function public.issue_certificate(p_student uuid, p_type text, p_grade text default null, p_note text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
begin perform app.require('certificates.issue'); return app.issue_certificate(p_student, p_type, p_grade, p_note, null); end $$;

create function public.revoke_certificate(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('certificates.issue');
  update public.certificates set revoked_at = now(), revoke_reason = app.need(p_reason, 'اكتب سبب الإلغاء') where id = p_id and revoked_at is null;
  if not found then perform app.fail('الشهادة ملغاة مسبقًا'); end if;
end $$;

/** Public: what a certificate says, and nothing else. */
create function public.verify_certificate(p_code text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('serial', serial, 'student', student_name, 'type', type, 'grade', grade, 'issued_on', issued_on, 'valid', revoked_at is null)
  from public.certificates where verify_code = upper(btrim(p_code))
$$;

/** Locks the marks, awards points, tells families and issues certificates — together or not at all. */
create function public.publish_exam(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e public.exams; x record; missing text; n int := 0; ok int := 0;
begin
  e := app.exam_for_grading(p_id);
  if e.published_at is not null then perform app.fail('نُشرت النتائج مسبقًا'); end if;
  select string_agg(app.first_name(s.full_name), '، ') into missing from public.exam_entries en join public.students s on s.id = en.student_id where en.exam_id = p_id and en.grade is null;
  if missing is not null then perform app.fail('لم تُرصد درجات: ' || missing); end if;
  for x in select en.*, s.full_name, s.guardian_id from public.exam_entries en join public.students s on s.id = en.student_id where en.exam_id = p_id loop
    n := n + 1;
    if x.passed then
      ok := ok + 1;
      perform app.award(x.student_id, app.setting_int('points', 'exam', case when x.percent >= 90 then 'distinction' else 'pass' end), 'exam', p_id::text, e.title || '، ' || x.grade);
      if e.certificate_type is not null then perform app.issue_certificate(x.student_id, e.certificate_type, x.grade, e.title, p_id); end if;
    end if;
    perform app.notify(k, i, 'exam', 'نتيجة ' || app.first_name(x.full_name) || ': ' || x.grade, e.title || case when x.absent then '' else '، ' || x.percent || '%' end, '/exams')
    from (values ('guardian', x.guardian_id), ('student', x.student_id)) t(k, i);
  end loop;
  update public.exams set published_at = now() where id = p_id;
  return jsonb_build_object('passed', ok, 'total', n);
end $$;

create function public.create_retake(p_exam uuid, p_date date) returns uuid language plpgsql security definer set search_path = '' as $$
declare e public.exams; ids uuid[];
begin
  e := app.exam_for_grading(p_exam);
  if e.published_at is null then perform app.fail('انشر النتائج أولًا'); end if;
  select array_agg(student_id) into ids from public.exam_entries where exam_id = p_exam and not passed;
  if ids is null then perform app.fail('لا يوجد طلاب يحتاجون إعادة'); end if;
  return public.create_exam(e.kind, 'إعادة: ' || regexp_replace(e.title, '^إعادة: ', ''), e.circle_id, p_date, e.time, lower(e.scope), upper(e.scope) - 1, e.scope_note, e.rubric, e.pass_percent,
    (select coalesce(array_agg(teacher_id), '{}') from public.exam_examiners where exam_id = p_exam), e.certificate_type, ids, p_exam);
end $$;
