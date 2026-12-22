-- Memorisation. A portion of the Quran is an int4range over ayah numbers 1..6236 in mushaf
-- order, and everything a student has memorised is one int4multirange — so union, overlap and
-- coverage are plain Postgres operators rather than bookkeeping code.

create table public.surahs (n int primary key, name text not null, ayahs int not null, first_ayah int not null);
create table public.juz (n int primary key, ayahs int4range not null);
insert into public.surahs values
  (1,'الفاتحة',7,1),(2,'البقرة',286,8),(3,'آل عمران',200,294),(4,'النساء',176,494),(5,'المائدة',120,670),(6,'الأنعام',165,790),
  (7,'الأعراف',206,955),(8,'الأنفال',75,1161),(9,'التوبة',129,1236),(10,'يونس',109,1365),(11,'هود',123,1474),(12,'يوسف',111,1597),
  (13,'الرعد',43,1708),(14,'إبراهيم',52,1751),(15,'الحجر',99,1803),(16,'النحل',128,1902),(17,'الإسراء',111,2030),(18,'الكهف',110,2141),
  (19,'مريم',98,2251),(20,'طه',135,2349),(21,'الأنبياء',112,2484),(22,'الحج',78,2596),(23,'المؤمنون',118,2674),(24,'النور',64,2792),
  (25,'الفرقان',77,2856),(26,'الشعراء',227,2933),(27,'النمل',93,3160),(28,'القصص',88,3253),(29,'العنكبوت',69,3341),(30,'الروم',60,3410),
  (31,'لقمان',34,3470),(32,'السجدة',30,3504),(33,'الأحزاب',73,3534),(34,'سبأ',54,3607),(35,'فاطر',45,3661),(36,'يس',83,3706),
  (37,'الصافات',182,3789),(38,'ص',88,3971),(39,'الزمر',75,4059),(40,'غافر',85,4134),(41,'فصلت',54,4219),(42,'الشورى',53,4273),
  (43,'الزخرف',89,4326),(44,'الدخان',59,4415),(45,'الجاثية',37,4474),(46,'الأحقاف',35,4511),(47,'محمد',38,4546),(48,'الفتح',29,4584),
  (49,'الحجرات',18,4613),(50,'ق',45,4631),(51,'الذاريات',60,4676),(52,'الطور',49,4736),(53,'النجم',62,4785),(54,'القمر',55,4847),
  (55,'الرحمن',78,4902),(56,'الواقعة',96,4980),(57,'الحديد',29,5076),(58,'المجادلة',22,5105),(59,'الحشر',24,5127),(60,'الممتحنة',13,5151),
  (61,'الصف',14,5164),(62,'الجمعة',11,5178),(63,'المنافقون',11,5189),(64,'التغابن',18,5200),(65,'الطلاق',12,5218),(66,'التحريم',12,5230),
  (67,'الملك',30,5242),(68,'القلم',52,5272),(69,'الحاقة',52,5324),(70,'المعارج',44,5376),(71,'نوح',28,5420),(72,'الجن',28,5448),
  (73,'المزمل',20,5476),(74,'المدثر',56,5496),(75,'القيامة',40,5552),(76,'الإنسان',31,5592),(77,'المرسلات',50,5623),(78,'النبأ',40,5673),
  (79,'النازعات',46,5713),(80,'عبس',42,5759),(81,'التكوير',29,5801),(82,'الانفطار',19,5830),(83,'المطففين',36,5849),(84,'الانشقاق',25,5885),
  (85,'البروج',22,5910),(86,'الطارق',17,5932),(87,'الأعلى',19,5949),(88,'الغاشية',26,5968),(89,'الفجر',30,5994),(90,'البلد',20,6024),
  (91,'الشمس',15,6044),(92,'الليل',21,6059),(93,'الضحى',11,6080),(94,'الشرح',8,6091),(95,'التين',8,6099),(96,'العلق',19,6107),
  (97,'القدر',5,6126),(98,'البينة',8,6131),(99,'الزلزلة',8,6139),(100,'العاديات',11,6147),(101,'القارعة',11,6158),(102,'التكاثر',8,6169),
  (103,'العصر',3,6177),(104,'الهمزة',9,6180),(105,'الفيل',5,6189),(106,'قريش',4,6194),(107,'الماعون',7,6198),(108,'الكوثر',3,6205),
  (109,'الكافرون',6,6208),(110,'النصر',3,6214),(111,'المسد',5,6217),(112,'الإخلاص',4,6222),(113,'الفلق',5,6226),(114,'الناس',6,6231);
insert into public.juz values
  (1,'[1,149)'),(2,'[149,260)'),(3,'[260,386)'),(4,'[386,517)'),(5,'[517,641)'),
  (6,'[641,751)'),(7,'[751,900)'),(8,'[900,1042)'),(9,'[1042,1201)'),(10,'[1201,1328)'),
  (11,'[1328,1479)'),(12,'[1479,1649)'),(13,'[1649,1803)'),(14,'[1803,2030)'),(15,'[2030,2215)'),
  (16,'[2215,2484)'),(17,'[2484,2674)'),(18,'[2674,2876)'),(19,'[2876,3215)'),(20,'[3215,3386)'),
  (21,'[3386,3564)'),(22,'[3564,3733)'),(23,'[3733,4090)'),(24,'[4090,4265)'),(25,'[4265,4511)'),
  (26,'[4511,4706)'),(27,'[4706,5105)'),(28,'[5105,5242)'),(29,'[5242,5673)'),(30,'[5673,6237)');

create table public.hifz_progress (
  student_id uuid primary key references public.students on delete cascade,
  direction text not null default 'backward' check (direction in ('backward', 'forward')), -- backward: from الناس up
  daily_new int not null default 10 check (daily_new between 1 and 300),
  near_window int not null default 100 check (near_window between 10 and 2000),
  max_mistakes int not null default 3 check (max_mistakes between 0 and 20),
  baseline int4multirange not null default '{}',     -- memorised before joining
  memorized int4multirange not null default '{}',    -- always recomputed: baseline ∪ accepted new portions
  total_ayahs int not null default 0,
  juz_done int not null default 0,
  last_new int4range,
  pending_repeat int4range,
  last_session date
);

create table public.recitations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  student_id uuid not null references public.students on delete cascade,
  circle_id uuid references public.circles,
  teacher_id uuid references public.teachers,
  date date not null,
  track text not null check (track in ('new', 'near', 'far')),
  ayahs int4range not null check (not isempty(ayahs) and lower(ayahs) >= 1 and upper(ayahs) <= 6237),
  memory_mistakes int not null default 0 check (memory_mistakes between 0 and 99),
  tajweed_mistakes int not null default 0 check (tajweed_mistakes between 0 and 99),
  vowel_mistakes int not null default 0 check (vowel_mistakes between 0 and 99),
  mastery text not null check (mastery in ('excellent', 'good', 'average', 'weak')),
  accepted boolean not null default true,            -- false: a new portion to be repeated
  note text,
  recorded_by uuid,
  recorded_by_name text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text,
  unique (session_id, track)
);
create index on public.recitations (student_id, date desc);
create index on public.recitations (date);

create table public.assignments (                    -- what the teacher asked for next time
  student_id uuid references public.students on delete cascade,
  track text check (track in ('new', 'near', 'far')),
  ayahs int4range not null,
  assigned_on date not null default app.today(),
  primary key (student_id, track)
);

create table public.juz_reviews (
  student_id uuid references public.students on delete cascade,
  juz int references public.juz,
  last_on date not null,
  weak boolean not null default false,
  primary key (student_id, juz)
);

create function app.count_ayahs(m int4multirange) returns int language sql immutable as
$$ select coalesce(sum(upper(r) - lower(r)), 0)::int from unnest(m) r $$;

create function app.portion_label(r int4range) returns text language sql stable set search_path = '' as $$
  select case when a.n = b.n then a.name || case when lower(r) = a.first_ayah and upper(r) = a.first_ayah + a.ayahs then ''
              else ' ' || (lower(r) - a.first_ayah + 1) || '–' || (upper(r) - b.first_ayah) end
         else a.name || ' ' || (lower(r) - a.first_ayah + 1) || ' ← ' || b.name || ' ' || (upper(r) - b.first_ayah) end
  from public.surahs a, public.surahs b
  where lower(r) between a.first_ayah and a.first_ayah + a.ayahs - 1 and upper(r) - 1 between b.first_ayah and b.first_ayah + b.ayahs - 1
$$;

create function app.portion(p_from int, p_to int) returns int4range language plpgsql immutable as $$
begin
  if p_from is null or p_to is null or p_from < 1 or p_to > 6236 or p_to < p_from then raise exception 'اختر المقطع من القوائم' using errcode = 'P0001'; end if;
  return int4range(p_from, p_to, '[]');
end $$;

/** Rebuild the derived columns from the recitation history. Safe to run at any time. */
create function app.rebuild_progress(p_student uuid) returns void language plpgsql set search_path = '' as $$
declare m int4multirange; last_try public.recitations;
begin
  select p.baseline + coalesce((select range_agg(ayahs) from public.recitations
      where student_id = p_student and track = 'new' and accepted and voided_at is null), '{}'::int4multirange)
    into m from public.hifz_progress p where p.student_id = p_student;
  select * into last_try from public.recitations where student_id = p_student and track = 'new' and voided_at is null order by date desc, created_at desc limit 1;
  update public.hifz_progress p set
    memorized = m, total_ayahs = app.count_ayahs(m),
    juz_done = (select count(*) from public.juz j where j.ayahs <@ m),
    last_new = (select ayahs from public.recitations where student_id = p_student and track = 'new' and accepted and voided_at is null order by date desc, created_at desc limit 1),
    pending_repeat = case when last_try.accepted = false then last_try.ayahs end,
    last_session = (select max(date) from public.recitations where student_id = p_student and voided_at is null)
  where p.student_id = p_student;
end $$;

create function app.start_progress(p_student uuid, p_juz int, p_direction text default 'backward') returns void language plpgsql set search_path = '' as $$
declare b int4multirange := '{}';
begin
  if p_juz not between 0 and 30 then perform app.fail('عدد الأجزاء بين 0 و30'); end if;
  if p_juz > 0 then
    select range_agg(ayahs) into b from public.juz where case when p_direction = 'forward' then n <= p_juz else n > 30 - p_juz end;
  end if;
  insert into public.hifz_progress (student_id, direction, baseline) values (p_student, p_direction, b)
  on conflict (student_id) do update set direction = excluded.direction, baseline = excluded.baseline;
  perform app.rebuild_progress(p_student);
end $$;

create function public.save_hifz_plan(p_student uuid, p_direction text, p_daily_new int, p_near_window int, p_max_mistakes int, p_baseline_juz int default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.student_for('hifz.record', p_student);
  if p_baseline_juz is not null then perform app.start_progress(p_student, p_baseline_juz, p_direction); end if;
  update public.hifz_progress set direction = p_direction, daily_new = p_daily_new, near_window = p_near_window, max_mistakes = p_max_mistakes where student_id = p_student;
exception when check_violation then perform app.fail('قيمة خارج الحدود المسموحة في الخطة');
end $$;

/**
 * One sitting with the teacher: any of the three tracks, each graded on its own.
 * p_session is generated on the device, so a retry after a lost connection never records twice.
 * p_parts: [{track, from, to, memory, tajweed, vowels, mastery}]   p_next: [{track, from, to}]
 */
create function public.record_session(p_session uuid, p_student uuid, p_parts jsonb, p_next jsonb default '[]', p_note text default null, p_date date default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.students; pr public.hifz_progress; c public.circles; p jsonb; r int4range; d date := coalesce(p_date, app.today());
  ok boolean; pts int; total int := 0; before_juz int; after_juz int; lines text[] := '{}'; hw text; fn text;
begin
  s := app.student_for('hifz.record', p_student);
  if exists (select 1 from public.recitations where session_id = p_session) then
    if not exists (select 1 from public.recitations where session_id = p_session and student_id = p_student) then perform app.fail('جلسة غير صالحة'); end if;
    return jsonb_build_object('duplicate', true);
  end if;
  if d > app.today() or d < app.today() - 14 then perform app.fail('التاريخ يجب أن يكون خلال آخر 14 يومًا'); end if;
  if coalesce(jsonb_array_length(p_parts), 0) = 0 then perform app.fail('اختر مقطعًا واحدًا على الأقل'); end if;
  select * into pr from public.hifz_progress where student_id = p_student for update;
  select * into c from public.circles where id = s.circle_id;
  before_juz := pr.juz_done; fn := app.first_name(s.full_name);

  for p in select * from jsonb_array_elements(p_parts) loop
    r := app.portion((p ->> 'from')::int, (p ->> 'to')::int);
    ok := p ->> 'track' <> 'new' or coalesce((p ->> 'memory')::int, 0) <= pr.max_mistakes;
    insert into public.recitations (session_id, student_id, circle_id, teacher_id, date, track, ayahs, memory_mistakes, tajweed_mistakes, vowel_mistakes, mastery, accepted, note, recorded_by, recorded_by_name)
    values (p_session, p_student, s.circle_id, c.teacher_id, d, p ->> 'track', r, coalesce((p ->> 'memory')::int, 0), coalesce((p ->> 'tajweed')::int, 0),
      coalesce((p ->> 'vowels')::int, 0), p ->> 'mastery', ok, app.txt(p_note), auth.uid(), app.my_name());
    pts := case when ok then app.setting_int('points', 'hifz', p ->> 'mastery') else app.setting_int('points', 'repeat') end;
    total := total + pts;
    perform app.award(p_student, pts, 'hifz', p_session::text, 'تسميع ' || app.portion_label(r), d);
    if p ->> 'track' <> 'new' then
      insert into public.juz_reviews as jr (student_id, juz, last_on, weak)
      select p_student, j.n, d, p ->> 'mastery' in ('average', 'weak') from public.juz j where j.ayahs && r
      on conflict (student_id, juz) do update set last_on = greatest(jr.last_on, excluded.last_on),
        weak = case when p ->> 'mastery' = 'good' then jr.weak else excluded.weak end;
    end if;
    lines := lines || (case p ->> 'track' when 'new' then case when ok then 'الجديد' else 'إعادة الجديد' end when 'near' then 'القريب' else 'البعيد' end
      || ': ' || app.portion_label(r) || ' (' || app.mastery_label(p ->> 'mastery') || ')');
  end loop;

  delete from public.assignments where student_id = p_student;
  insert into public.assignments (student_id, track, ayahs, assigned_on)
  select p_student, n ->> 'track', app.portion((n ->> 'from')::int, (n ->> 'to')::int), d from jsonb_array_elements(coalesce(p_next, '[]')) n;
  select string_agg(app.portion_label(ayahs), '، ' order by array_position(array['new', 'near', 'far'], track)) into hw from public.assignments where student_id = p_student;

  perform app.rebuild_progress(p_student);
  select juz_done into after_juz from public.hifz_progress where student_id = p_student;
  if after_juz > before_juz then
    perform app.award(p_student, (after_juz - before_juz) * app.setting_int('points', 'juz'), 'juz', p_session::text, 'إتمام جزء، المجموع ' || after_juz, d);
    perform app.notify('guardian', s.guardian_id, 'achievement', fn || ' أتمّ جزءًا جديدًا', 'عدد الأجزاء المكتملة: ' || after_juz, '/students/' || p_student);
    perform app.notify('student', p_student, 'achievement', 'مبارك! أتممت جزءًا جديدًا', 'عدد الأجزاء المكتملة: ' || after_juz, '/');
  end if;
  perform app.notify(k.kind, k.id, 'hifz', k.title, array_to_string(lines, ' • ') || coalesce('، المطلوب: ' || hw, ''), k.link)
  from (values ('guardian', s.guardian_id, 'تسميع ' || fn, '/students/' || p_student), ('student', p_student, 'تسميعك اليوم', '/')) k(kind, id, title, link);
  return jsonb_build_object('points', total, 'juz_completed', after_juz - before_juz, 'total_ayahs', (select total_ayahs from public.hifz_progress where student_id = p_student));
exception
  when check_violation or not_null_violation then perform app.fail('بيانات التسميع غير مكتملة'); return null;
  when unique_violation then perform app.fail('مسار التسميع مكرر'); return null;
end $$;

create function app.mastery_label(m text) returns text language sql immutable as
$$ select case m when 'excellent' then 'ممتاز' when 'good' then 'جيد' when 'average' then 'متوسط' else 'ضعيف' end $$;

/** Undo a mistaken session: progress is rebuilt without it and its points are reversed. */
create function public.void_session(p_session uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare sid uuid; p record;
begin
  select student_id into sid from public.recitations where session_id = p_session and voided_at is null limit 1;
  if sid is null then perform app.fail('الجلسة غير موجودة أو ملغاة'); end if;
  perform app.student_for('hifz.record', sid);
  update public.recitations set voided_at = now(), void_reason = app.need(p_reason, 'اكتب سبب الإلغاء') where session_id = p_session;
  for p in select source, sum(delta)::int d from public.points_ledger where student_id = sid and ref = p_session::text group by source having sum(delta) <> 0 loop
    perform app.award(sid, -p.d, p.source, p_session::text, 'إلغاء جلسة تسميع', app.today());
  end loop;
  perform app.rebuild_progress(sid);
end $$;
