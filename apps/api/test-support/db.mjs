import { readFileSync, readdirSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(here, '../prisma/migrations');
const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ??
  'postgres://postgres:dev_only_change_me@localhost:5433/postgres'; // تطوير محلي فقط

/** ينشئ قاعدة بيانات مؤقتة ويطبّق كل الـ migrations عليها، ويرجع pool وأداة حذف. */
export async function createTestDb() {
  const name = `salon_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();

  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  const pool = new pg.Pool({ connectionString: url.toString(), max: 20 });

  const dirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  for (const d of dirs) {
    await pool.query(readFileSync(path.join(MIGRATIONS_DIR, d, 'migration.sql'), 'utf8'));
  }

  return {
    pool,
    name,
    async drop() {
      await pool.end();
      const a = new pg.Client({ connectionString: ADMIN_URL });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await a.end();
    },
  };
}

// بيانات تجريبية للاختبار فقط
export async function insertSalon(pool, name = 'صالون تجريبي') {
  const slug = `s-${randomBytes(5).toString('hex')}`;
  const { rows } = await pool.query(
    `INSERT INTO salons (slug, name) VALUES ($1, $2) RETURNING id`,
    [slug, name],
  );
  return rows[0].id;
}

export async function insertEmployee(pool, salonId, { name = 'موظف تجريبي', bufferMinutes = 0 } = {}) {
  const { rows } = await pool.query(
    `INSERT INTO employees (salon_id, display_name, buffer_minutes) VALUES ($1, $2, $3) RETURNING id`,
    [salonId, name, bufferMinutes],
  );
  return rows[0].id;
}

/** وقت ثابت في يوم مستقبلي (UTC) للاختبارات: at(10, 30) = 10:30 */
export const at = (h, m = 0) => new Date(Date.UTC(2030, 2, 15, h, m, 0));

export async function insertBooking(
  pool,
  {
    salonId,
    employeeId,
    start,
    durationMin = 30,
    bufferMin = 0,
    status = 'CONFIRMED',
    expiresAt = null,
    key = null,
  },
) {
  const ends = new Date(start.getTime() + durationMin * 60_000);
  const blocked = new Date(ends.getTime() + bufferMin * 60_000);
  const { rows } = await pool.query(
    `INSERT INTO bookings
       (salon_id, employee_id, status, starts_at, ends_at, blocked_until, expires_at, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [salonId, employeeId, status, start, ends, blocked, expiresAt, key],
  );
  return rows[0].id;
}

export const newPhone = () =>
  `+9639${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
export const newEmail = () => `${randomUUID()}@example.test`;
