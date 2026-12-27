// يتحقق أن schema.prisma يطابق ما تنتجه الهجرات فعليًا (بلا فروق).
// الخروج 0 = لا فرق، 2 = يوجد فرق، غير ذلك = فشل التشغيل.
import { spawnSync } from 'node:child_process';
import pg from 'pg';

const adminUrl = process.env.TEST_DATABASE_ADMIN_URL;
if (!adminUrl) {
  console.error('عيّن TEST_DATABASE_ADMIN_URL في apps/api/.env (انظر .env.example)');
  process.exit(1);
}
const name = `salon_shadow_${Date.now()}`;
const withAdmin = async (sql) => {
  const c = new pg.Client({ connectionString: adminUrl });
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
};

await withAdmin(`CREATE DATABASE ${name}`);
const shadow = new URL(adminUrl);
shadow.pathname = `/${name}`;
let code = 1;
try {
  const r = spawnSync(
    'npx',
    ['prisma', 'migrate', 'diff',
      '--from-migrations', 'prisma/migrations',
      '--to-schema-datamodel', 'prisma/schema.prisma',
      '--shadow-database-url', shadow.toString(),
      '--exit-code'],
    { stdio: 'inherit', shell: process.platform === 'win32' },
  );
  code = r.status ?? 1;
} finally {
  await withAdmin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
}
console.log(code === 0 ? 'OK: المخطط يطابق الهجرات' : code === 2 ? 'يوجد فرق بين المخطط والهجرات (انظر أعلاه)' : 'فشل تشغيل الأداة');
process.exit(code);
