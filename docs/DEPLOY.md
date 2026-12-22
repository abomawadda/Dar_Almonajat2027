# النشر

تحتاج مشروعًا على [Supabase](https://supabase.com) ومشروعًا على [Vercel](https://vercel.com).

## 1. القاعدة

استخدم مشروع Supabase **فارغًا**. الترحيلات تسحب صلاحيات مخطط `public` كله، فلا تطبّقها على مشروع به تطبيق آخر.

```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push
```

## 2. تسجيل الدخول

من Authentication ثم Sign In / Providers:

- **Email**: عطّل Confirm email. رمز الدعوة هو ما يثبت هوية الشخص.
- **Phone**: فعّله وعطّل Confirm phone. قد تطلب اللوحة بيانات مزود رسائل، ولا تُرسل المنظومة أي رسالة، فتكفي قيم شكلية. من دونه يعمل الدخول بالبريد وحده.
- أقل طول لكلمة المرور: 8.

ثم من URL Configuration ضع رابط الموقع في Site URL.

## 3. الواجهة

في Vercel: Root Directory هو `web`، والمتغيران من Project Settings ثم API:

```
VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_KEY=<publishable key>
```

المفتاح علني بطبيعته. لا تضع `service_role` في أي مكان. إن استخدمت نطاقًا خاصًا لـ Supabase فأضفه إلى `Content-Security-Policy` في `web/vercel.json`.

لنشر نسخة تجريبية: مشروع آخر، Build Command هو `npm run build:demo` و Output Directory هو `dist-demo`، مع السماح بالملفات خارج Root Directory.

## 4. أول مدير

في SQL Editor:

```sql
select app.first_admin_invite('اسم المدير');
```

افتح `https://<الموقع>/join?code=<الرمز>` وأنشئ الحساب. بعدها تُنشأ كل الدعوات من داخل المنظومة.

## 5. البدء

من الإعدادات: بيانات الدار، ثم المحفّظون. من الجدول: الحلقات. من الطلاب: «استيراد» لملف CSV. من المالية ثم الرسوم: الخطة لكل طالب.

## التشغيل

- **النسخ الاحتياطي**: لا تعتمد على الخطة المجانية وحدها. شغّل `npx supabase db dump --data-only -f backup.sql` دوريًا، أو استخدم خطة بنسخ يومي.
- **ملخص اليوم** يصل أولياء الأمور داخل المنظومة 18:30 UTC عبر `pg_cron`.
- **نسيان كلمة المرور**: من Authentication ثم Users في لوحة Supabase.
- **إيقاف شخص**: الإعدادات، العاملون والحسابات، إيقاف.
