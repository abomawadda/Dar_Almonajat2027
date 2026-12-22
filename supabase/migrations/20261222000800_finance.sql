-- Finance. Money moves only by appending to cash_entries; balances and invoice states are
-- derived by views, so there is no stored total that could drift. Mistakes are voided with
-- a reason and a reversing entry. A closed day accepts no further entries.

create table public.fee_plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  amount numeric(12,2) not null check (amount > 0),
  active boolean not null default true
);
create table public.student_billing (                -- apart from `students`: teachers must not see hardship discounts
  student_id uuid primary key references public.students on delete cascade,
  plan_id uuid references public.fee_plans,
  discount_percent int not null default 0 check (discount_percent between 0 and 100),
  discount_reason text,
  check (discount_percent = 0 or discount_reason is not null)
);
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students,
  period text not null check (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  description text not null,
  gross numeric(12,2) not null,
  discount numeric(12,2) not null default 0,
  amount numeric(12,2) generated always as (gross - discount) stored check (gross - discount > 0),
  due_on date not null,
  auto boolean not null default true,                -- the monthly fee (one per student and month)
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancel_reason text
);
create unique index one_monthly_fee on public.invoices (student_id, period) where auto and cancelled_at is null;
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  invoice_id uuid not null references public.invoices,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash', 'instapay', 'vodafone', 'fawry', 'bank')),
  date date not null,
  note text,
  received_by_name text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text
);
create index on public.payments (invoice_id);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  voucher_no text not null unique,
  category text not null,
  amount numeric(12,2) not null check (amount > 0),
  vendor text,
  note text,
  method text not null check (method in ('cash', 'instapay', 'vodafone', 'fawry', 'bank')),
  date date not null,
  recorded_by_name text,
  voided_at timestamptz,
  void_reason text
);
create table public.donations (
  id uuid primary key default gen_random_uuid(),
  receipt_no text not null unique,
  donor_name text not null,
  phone text,
  purpose text not null check (purpose in ('general', 'student', 'teacher', 'zakat', 'event')),
  student_id uuid references public.students,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('cash', 'instapay', 'vodafone', 'fawry', 'bank')),
  date date not null,
  note text,
  voided_at timestamptz,
  void_reason text
);
create table public.salaries (teacher_id uuid primary key references public.teachers on delete cascade, amount numeric(12,2) not null check (amount >= 0));
create table public.payslips (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.teachers,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  base numeric(12,2) not null,
  bonus numeric(12,2) not null default 0 check (bonus >= 0),
  deductions numeric(12,2) not null default 0 check (deductions >= 0),
  net numeric(12,2) generated always as (base + bonus - deductions) stored check (base + bonus - deductions >= 0),
  note text,
  paid_on date,
  method text,
  unique (teacher_id, month)
);
create table public.cash_entries (
  id bigint generated always as identity primary key,
  amount numeric(12,2) not null check (amount <> 0), -- positive in, negative out
  method text not null,
  source text not null check (source in ('payment', 'donation', 'expense', 'payroll', 'void')),
  ref uuid not null,
  note text not null,
  date date not null,
  created_by_name text,
  created_at timestamptz not null default now()
);
create index on public.cash_entries (date);
create trigger immutable before update or delete on public.cash_entries for each row execute function app.immutable_row();
create table public.cash_closings (
  date date primary key,
  expected numeric(12,2) not null,
  counted numeric(12,2) not null check (counted >= 0),
  diff numeric(12,2) generated always as (counted - expected) stored,
  closed_by_name text,
  closed_at timestamptz not null default now()
);

create view public.invoice_status with (security_invoker = true) as
  select i.*, p.paid, i.amount - p.paid as remaining, s.full_name as student_name, s.circle_id, s.guardian_id,
    case when i.cancelled_at is not null then 'cancelled' when p.paid >= i.amount then 'paid'
         when i.due_on < app.today() then 'overdue' when p.paid > 0 then 'partial' else 'due' end as status
  from public.invoices i join public.students s on s.id = i.student_id
  cross join lateral (select coalesce(sum(amount), 0) as paid from public.payments where invoice_id = i.id and voided_at is null) p;

create function app.move_cash(p_amount numeric, p_method text, p_source text, p_ref uuid, p_note text, p_date date) returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock_shared(7201);        -- against close_day
  if p_date > app.today() then perform app.fail('لا يمكن التسجيل بتاريخ قادم'); end if;
  if p_date <= (select max(date) from public.cash_closings) then perform app.fail('أُقفلت الخزينة حتى هذا اليوم، سجّل بتاريخ لاحق'); end if;
  insert into public.cash_entries (amount, method, source, ref, note, date, created_by_name) values (p_amount, p_method, p_source, p_ref, p_note, p_date, app.my_name());
end $$;
create function app.open_day() returns date language sql stable set search_path = '' as
$$ select greatest(app.today(), (select max(date) + 1 from public.cash_closings)) $$;

create function public.save_fee_plan(p_id uuid, p_name text, p_amount numeric, p_active boolean default true) returns uuid language plpgsql security definer set search_path = '' as $$
declare r uuid := coalesce(p_id, gen_random_uuid());
begin
  perform app.require('finance.manage');
  if coalesce(p_amount, 0) <= 0 then perform app.fail('حدد قيمة الرسوم'); end if;
  insert into public.fee_plans values (r, app.need(p_name, 'اكتب اسم الخطة', 80), p_amount, p_active) on conflict (id) do update set name = excluded.name, amount = excluded.amount, active = excluded.active;
  return r;
end $$;

create function public.set_billing(p_student uuid, p_plan uuid, p_discount int default 0, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('finance.manage');
  insert into public.student_billing values (p_student, p_plan, coalesce(p_discount, 0), case when p_discount > 0 then app.txt(p_reason, 80) end)
  on conflict (student_id) do update set plan_id = excluded.plan_id, discount_percent = excluded.discount_percent, discount_reason = excluded.discount_reason;
exception when check_violation then perform app.fail('الخصم بين 0 و100 ويلزم ذكر سببه');
end $$;

/** Monthly fees for every active student with a plan. Running it twice adds nothing. */
create function public.generate_invoices(p_period text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int; tot numeric; due date;
begin
  perform app.require('finance.manage');
  if p_period !~ '^\d{4}-(0[1-9]|1[0-2])$' then perform app.fail('اختر الشهر'); end if;
  due := (p_period || '-' || lpad(greatest(1, least(28, app.setting_int('rules', 'invoice_due_day')))::text, 2, '0'))::date;
  with new as (
    insert into public.invoices (student_id, period, description, gross, discount, due_on)
    select s.id, p_period, f.name, f.amount, round(f.amount * b.discount_percent / 100.0, 2), due
    from public.students s join public.student_billing b on b.student_id = s.id join public.fee_plans f on f.id = b.plan_id and f.active
    where s.status = 'active' and b.discount_percent < 100
    on conflict (student_id, period) where auto and cancelled_at is null do nothing returning student_id, amount
  ), told as (
    insert into public.notifications (to_kind, to_id, type, title, body, link)
    select 'guardian', s.guardian_id, 'invoice', 'رسوم ' || p_period || '، ' || app.first_name(s.full_name), 'المستحق ' || new.amount || ' ج.م حتى ' || due, '/billing' from new join public.students s on s.id = new.student_id
  ) select count(*), coalesce(sum(amount), 0) into n, tot from new;
  return jsonb_build_object('created', n, 'total', tot);
end $$;

create function public.add_invoice(p_student uuid, p_period text, p_description text, p_amount numeric, p_due date) returns uuid language plpgsql security definer set search_path = '' as $$
declare r uuid; g uuid;
begin
  perform app.require('finance.manage');
  if coalesce(p_amount, 0) <= 0 or p_due is null then perform app.fail('حدد المبلغ وتاريخ الاستحقاق'); end if;
  insert into public.invoices (student_id, period, description, gross, due_on, auto) values (p_student, p_period, app.need(p_description, 'اكتب بيان الفاتورة', 120), p_amount, p_due, false) returning id into r;
  select guardian_id into g from public.students where id = p_student;
  perform app.notify('guardian', g, 'invoice', 'فاتورة جديدة: ' || p_description, p_amount || ' ج.م', '/billing');
  return r;
end $$;

create function public.cancel_invoice(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('finance.manage');
  perform 1 from public.invoices where id = p_id for update;
  if exists (select 1 from public.payments where invoice_id = p_id and voided_at is null) then perform app.fail('على الفاتورة مدفوعات، ألغِ إيصالاتها أولًا'); end if;
  update public.invoices set cancelled_at = now(), cancel_reason = app.need(p_reason, 'اكتب سبب الإلغاء') where id = p_id and cancelled_at is null;
  if not found then perform app.fail('الفاتورة ملغاة مسبقًا'); end if;
end $$;

create function public.record_payment(p_invoice uuid, p_amount numeric, p_method text default 'cash', p_note text default null, p_date date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i record; r uuid := gen_random_uuid(); no text; d date := coalesce(p_date, app.today()); amt numeric := round(p_amount, 2);
begin
  perform app.require('finance.manage');
  perform 1 from public.invoices where id = p_invoice for update;          -- two cashiers cannot overpay it
  select * into i from public.invoice_status where id = p_invoice;
  if i.id is null or i.status = 'cancelled' then perform app.fail('الفاتورة غير متاحة'); end if;
  if coalesce(amt, 0) <= 0 then perform app.fail('أدخل المبلغ'); end if;
  if amt > i.remaining then perform app.fail('المتبقي على الفاتورة ' || i.remaining || ' ج.م فقط'); end if;
  no := app.next_number('R', d);
  insert into public.payments (id, receipt_no, invoice_id, amount, method, date, note, received_by_name) values (r, no, p_invoice, amt, p_method, d, app.txt(p_note), app.my_name());
  perform app.move_cash(amt, p_method, 'payment', r, no || '، ' || i.student_name || ' (' || i.period || ')', d);
  perform app.notify('guardian', i.guardian_id, 'payment', 'تم استلام ' || amt || ' ج.م', 'إيصال ' || no || '، ' || i.student_name, '/billing');
  return jsonb_build_object('id', r, 'receipt_no', no, 'remaining', i.remaining - amt);
exception when check_violation then perform app.fail('اختر طريقة الدفع'); return null;
end $$;

create function public.add_expense(p_category text, p_amount numeric, p_vendor text default null, p_method text default 'cash', p_note text default null, p_date date default null) returns text
language plpgsql security definer set search_path = '' as $$
declare r uuid := gen_random_uuid(); no text; d date := coalesce(p_date, app.today()); amt numeric := round(p_amount, 2);
begin
  perform app.require('finance.manage');
  if coalesce(amt, 0) <= 0 then perform app.fail('أدخل المبلغ'); end if;
  no := app.next_number('E', d);
  insert into public.expenses (id, voucher_no, category, amount, vendor, note, method, date, recorded_by_name) values (r, no, app.need(p_category, 'اختر بند المصروف', 60), amt, app.txt(p_vendor, 80), app.txt(p_note), p_method, d, app.my_name());
  perform app.move_cash(-amt, p_method, 'expense', r, concat_ws('، ', no, p_category, app.txt(p_vendor, 80)), d);
  return no;
end $$;

create function public.add_donation(p_donor text, p_amount numeric, p_purpose text default 'general', p_method text default 'cash', p_phone text default null, p_student uuid default null, p_note text default null, p_date date default null)
returns text language plpgsql security definer set search_path = '' as $$
declare r uuid := gen_random_uuid(); no text; d date := coalesce(p_date, app.today()); amt numeric := round(p_amount, 2);
begin
  perform app.require('finance.manage');
  if coalesce(amt, 0) <= 0 then perform app.fail('أدخل المبلغ'); end if;
  if p_purpose = 'student' and p_student is null then perform app.fail('اختر الطالب المكفول'); end if;
  no := app.next_number('D', d);
  insert into public.donations (id, receipt_no, donor_name, phone, purpose, student_id, amount, method, date, note)
  values (r, no, coalesce(app.txt(p_donor, 80), 'فاعل خير'), app.txt(p_phone, 20), p_purpose, p_student, amt, p_method, d, app.txt(p_note));
  perform app.move_cash(amt, p_method, 'donation', r, no || '، تبرع', d);
  return no;
end $$;

/** One way to undo any money document. p_kind: payment | expense | donation */
create function public.void_document(p_kind text, p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare why text; amt numeric; m text; no text;
begin
  perform app.require('finance.manage');
  why := app.need(p_reason, 'اكتب سبب الإلغاء');
  if p_kind = 'payment' then update public.payments set voided_at = now(), void_reason = why where id = p_id and voided_at is null returning -amount, method, receipt_no into amt, m, no;
  elsif p_kind = 'expense' then update public.expenses set voided_at = now(), void_reason = why where id = p_id and voided_at is null returning amount, method, voucher_no into amt, m, no;
  elsif p_kind = 'donation' then update public.donations set voided_at = now(), void_reason = why where id = p_id and voided_at is null returning -amount, method, receipt_no into amt, m, no; end if;
  if amt is null then perform app.fail('المستند غير موجود أو ملغى مسبقًا'); end if;
  perform app.move_cash(amt, m, 'void', p_id, 'إلغاء ' || no || ': ' || why, app.today());
end $$;

create function public.set_salary(p_teacher uuid, p_amount numeric) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('finance.manage');
  if p_amount is null or p_amount < 0 then perform app.fail('أدخل الراتب'); end if;
  insert into public.salaries values (p_teacher, p_amount) on conflict (teacher_id) do update set amount = excluded.amount;
end $$;
create function public.generate_payroll(p_month text) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app.require('finance.manage');
  if p_month !~ '^\d{4}-(0[1-9]|1[0-2])$' then perform app.fail('اختر الشهر'); end if;
  insert into public.payslips (teacher_id, month, base) select t.id, p_month, s.amount from public.teachers t join public.salaries s on s.teacher_id = t.id where t.active and s.amount > 0 on conflict do nothing;
  get diagnostics n = row_count; return n;
end $$;
create function public.update_payslip(p_id uuid, p_bonus numeric, p_deductions numeric, p_note text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.require('finance.manage');
  update public.payslips set bonus = coalesce(p_bonus, 0), deductions = coalesce(p_deductions, 0), note = app.txt(p_note) where id = p_id and paid_on is null;
  if not found then perform app.fail('صُرف هذا الراتب، لا يمكن التعديل'); end if;
exception when check_violation then perform app.fail('الخصومات أكبر من المستحق أو القيم سالبة');
end $$;
create function public.pay_payslip(p_id uuid, p_method text default 'cash') returns void language plpgsql security definer set search_path = '' as $$
declare x public.payslips; n text;
begin
  perform app.require('finance.manage');
  update public.payslips set paid_on = app.today(), method = p_method where id = p_id and paid_on is null returning * into x;
  if x.id is null then perform app.fail('صُرف هذا الراتب مسبقًا'); end if;
  select full_name into n from public.teachers where id = x.teacher_id;
  if x.net > 0 then perform app.move_cash(-x.net, p_method, 'payroll', x.id, 'راتب ' || n || '، ' || x.month, app.today()); end if;
  perform app.notify('teacher', x.teacher_id, 'payroll', 'صُرف راتب ' || x.month, 'الصافي ' || x.net || ' ج.م', '/');
end $$;

create function public.close_day(p_date date, p_counted numeric) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e numeric;
begin
  perform app.require('finance.manage');
  perform pg_advisory_xact_lock(7201);
  if p_date is null or p_date > app.today() then perform app.fail('تاريخ غير صالح'); end if;
  if p_date <= (select max(date) from public.cash_closings) then perform app.fail('أُقفل هذا اليوم مسبقًا'); end if;
  if p_counted is null or p_counted < 0 then perform app.fail('أدخل المبلغ الموجود فعليًا في الخزينة'); end if;
  select coalesce(sum(amount), 0) into e from public.cash_entries where method = 'cash' and date <= p_date;
  insert into public.cash_closings (date, expected, counted, closed_by_name) values (p_date, e, p_counted, app.my_name());
  return jsonb_build_object('expected', e, 'diff', p_counted - e);
end $$;

create function public.finance_summary(p_month text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require('finance.view');
  return (with m as (select * from public.cash_entries where to_char(date, 'YYYY-MM') = p_month),
    -- a void belongs to whatever it reverses
    k as (select case when m.source <> 'void' then m.source when exists (select 1 from public.expenses x where x.id = m.ref) then 'expense' when exists (select 1 from public.donations x where x.id = m.ref) then 'donation' else 'payment' end as src, sum(amount) a from m group by 1),
    i as (select coalesce(sum(amount), 0) due, coalesce(sum(paid), 0) got from public.invoice_status where period = p_month and status <> 'cancelled')
    select jsonb_build_object('due', i.due, 'collected', i.got, 'outstanding', i.due - i.got,
      'fees', coalesce((select a from k where src = 'payment'), 0), 'donations', coalesce((select a from k where src = 'donation'), 0),
      'expenses', -coalesce((select a from k where src = 'expense'), 0), 'payroll', -coalesce((select a from k where src = 'payroll'), 0),
      'net', coalesce((select sum(a) from k), 0),
      'overdue', (select coalesce(sum(remaining), 0) from public.invoice_status where status = 'overdue'),
      'cash_box', (select coalesce(sum(amount), 0) from public.cash_entries where method = 'cash'),
      'balances', (select coalesce(jsonb_object_agg(method, s), '{}') from (select method, sum(amount) s from public.cash_entries group by method) z),
      'months', (select coalesce(jsonb_agg(jsonb_build_object('month', mo, 'in', inn, 'out', o) order by mo), '[]') from (
        select to_char(date, 'YYYY-MM') mo, sum(case when source in ('payment', 'donation') or (source = 'void' and amount < 0) then amount else 0 end) inn, -sum(case when source in ('expense', 'payroll') or (source = 'void' and amount > 0) then amount else 0 end) o
        from public.cash_entries where date > app.today() - 190 group by 1) y)) from i);
end $$;
