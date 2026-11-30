# قائمة الإطلاق — دار المناجاة

## 1) Firebase (مرة واحدة)
- [ ] Firestore: إنشاء قاعدة البيانات (`europe-west1`, Production mode).
- [ ] Authentication: تفعيل Email/Password.
- [ ] Storage: Get started (لمرفقات الأعذار).
- [ ] (اختياري، مطلوب للإشعارات على الجوال والملخص اليومي والأرقام التسلسلية على الخادم) الترقية لخطة **Blaze** مع حد ميزانية شهري.
- [ ] Cloud Messaging ← Web Push certificates ← Generate key pair ← `VITE_FCM_VAPID_KEY` في `web/.env` وفي إعدادات Vercel.

## 2) النشر
```bash
firebase login
npm run deploy                         # القواعد + الفهارس + قواعد الملفات + الاستضافة
firebase deploy --only functions       # مع Blaze فقط
```
- [ ] Vercel: المتغيرات `VITE_FIREBASE_*` في Project Settings ← Environment Variables (Production).
- [ ] فتح `/welcome` و`/verify/أي-رمز` بدون تسجيل دخول للتأكد من القراءة العامة.

## 3) الحسابات والبيانات
```bash
cd functions && export GOOGLE_APPLICATION_CREDENTIALS=~/keys/dar-admin.json
npm run seed                                                           # الحلقات والمحفظون والإعدادات
npm run create-user -- --role admin      --email … --password "…" --name "…"
npm run create-user -- --role teacher    --email … --password "…" --name "…" --teacher-id T1
npm run create-user -- --role accountant --email … --password "…" --name "…"
npm run create-user -- --role secretary  --email … --password "…" --name "…"
```
- [ ] الإعدادات ← «صفحة الدار العامة»: الاسم، النبذة، المواعيد، الهاتف، واتساب.
- [ ] الجدول والفعاليات: جدول كل حلقة وقاعتها.
- [ ] الطلبة ← استيراد (CSV) أو القبول من «طلبات الالتحاق».
- [ ] الماليات ← الإعدادات: خطط الرسوم، رسوم/خصم كل طالب، رواتب المحفظين.
- [ ] لوحة الشرف ← قواعد النقاط (مراجعة القيم الافتراضية).

## 4) الإطلاق التدريجي
1. **أسبوع تجريبي — حلقة واحدة:** المحفظ يسجّل الحضور والتسميع يوميًا، ولي أمر أو اثنان يتابعان. جمع الملاحظات.
2. **كل الحلقات:** تدريب 30 دقيقة لكل دور باستخدام «دليل الاستخدام» داخل التطبيق (الإعدادات ← دليل الاستخدام).
3. **أولياء الأمور:** إرسال رابط التطبيق وطريقة إضافته للشاشة الرئيسية وتفعيل الإشعارات.
4. **الماليات:** تبدأ مع أول شهر كامل (إصدار الفواتير في أول الشهر).

## 5) التشغيل المستمر
- [ ] نسخة احتياطية يومية: `gcloud firestore export gs://<bucket>/backups/$(date +%F)` (أو جدولة من Console ← Firestore ← Disaster recovery).
- [ ] اختبار استعادة نسخة احتياطية مرة كل شهر على مشروع تجريبي.
- [ ] مراجعة «التنبيه المبكر» أسبوعيًا، و«إقفال الخزينة» يوميًا.
- [ ] كل تعديل على الكود يمر بالفحص الآلي (اختبارات المنطق، قواعد الأمان، الدوال، اختبارات التشغيل الكاملة) قبل الدمج.
