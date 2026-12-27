# Saloun — منصة حجز صالونات الحلاقة والتجميل (سوريا)

> الحالة: **الشريحة S0a — نواة قاعدة البيانات واختباراتها.** لا واجهة ولا API بعد.
> الوثائق التصميمية في `docs/` (التحليل، المعمارية، قاعدة البيانات، الخطة، الملاحق 05–07).

## ماذا تحتوي هذه الشريحة؟
- `apps/api/prisma/migrations/0001_core/migration.sql`: جداول `users, salons, employees, bookings`
  مع **قيد منع التداخل** (`EXCLUDE USING gist`)، وتحقق الهاتف السوري، وتفرّد الإيميل/الهاتف،
  ومفتاح أجنبي مركّب يمنع ربط موظف بصالون آخر، وفهرس Idempotency.
- `apps/api/test/*.test.mjs`: اختبارات تكامل على PostgreSQL حقيقي (بما فيها 50 طلبًا متزامنًا لنفس الموعد).
  كل تشغيل ينشئ قاعدة بيانات مؤقتة ثم يحذفها.

## المتطلبات
Node.js 20 أو أحدث، وDocker (لتشغيل PostgreSQL محليًا).

## التشغيل
```bash
npm install
npm run db:up
npm test
npm run db:down
```
إن غيّرت كلمة مرور القاعدة، انسخ `.env.example` إلى `.env` وعدّل `POSTGRES_PASSWORD`،
ثم مرّر `TEST_DATABASE_ADMIN_URL` بنفس الكلمة عند تشغيل الاختبار.
كلمة المرور الافتراضية للتطوير المحلي فقط ولا تُستخدم في أي بيئة منشورة.

## إن فشل شيء
انسخ لي مخرجات `npm test` كاملة (أو أول 40 سطرًا من الأخطاء) وسأصلحها.

---
## الشريحة S0b — مخطط Prisma
بعد `npm install`:
```bash
cd apps/api
cp .env.example .env
npx prisma validate
npm run db:check-schema
```
> ملاحظة: احذف الملف القديم `apps/api/test/helpers.mjs` إن بقي (انتقل إلى `apps/api/test-support/db.mjs`).
