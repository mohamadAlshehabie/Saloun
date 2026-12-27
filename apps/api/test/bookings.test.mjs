import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, insertSalon, insertEmployee, insertBooking, at } from '../test-support/db.mjs';

const code = (c) => (e) => {
  assert.equal(e.code, c, `متوقع الرمز ${c} لكن الرمز ${e.code}: ${e.message}`);
  return true;
};

describe('قيود الحجوزات في قاعدة البيانات', () => {
  let db, pool, salon, emp1, emp2;

  before(async () => {
    db = await createTestDb();
    pool = db.pool;
    salon = await insertSalon(pool);
    emp1 = await insertEmployee(pool, salon, { name: 'أحمد' });
    emp2 = await insertEmployee(pool, salon, { name: 'سارة' });
  });
  after(async () => db.drop());

  it('يقبل موعدين متتاليين دون تداخل لنفس الموظف', async () => {
    const e = await insertEmployee(pool, salon);
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(9, 0) });
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(10, 0) });
  });

  it('يقبل موعدًا يبدأ لحظة انتهاء السابق (حدود نصف مفتوحة)', async () => {
    const e = await insertEmployee(pool, salon);
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(9, 0), durationMin: 30 });
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(9, 30), durationMin: 30 });
  });

  it('يرفض تداخل موعدين لنفس الموظف (23P01)', async () => {
    const e = await insertEmployee(pool, salon);
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(11, 0), durationMin: 30 });
    await assert.rejects(
      insertBooking(pool, { salonId: salon, employeeId: e, start: at(11, 15), durationMin: 30 }),
      code('23P01'),
    );
  });

  it('يقبل نفس الوقت لموظفين مختلفين', async () => {
    await insertBooking(pool, { salonId: salon, employeeId: emp1, start: at(12, 0) });
    await insertBooking(pool, { salonId: salon, employeeId: emp2, start: at(12, 0) });
  });

  it('يحترم فترة الاستراحة بين المواعيد', async () => {
    const e = await insertEmployee(pool, salon, { bufferMinutes: 10 });
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(13, 0), durationMin: 30, bufferMin: 10 });
    await assert.rejects(
      insertBooking(pool, { salonId: salon, employeeId: e, start: at(13, 35) }),
      code('23P01'),
    );
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(13, 40) });
  });

  it('الحجز الملغى يحرّر الوقت', async () => {
    const e = await insertEmployee(pool, salon);
    const id = await insertBooking(pool, { salonId: salon, employeeId: e, start: at(14, 0) });
    await pool.query(`UPDATE bookings SET status = 'CANCELLED_BY_CUSTOMER' WHERE id = $1`, [id]);
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(14, 0) });
  });

  it('لا يمكن إعادة تفعيل حجز ملغى فوق موعد آخر (23P01)', async () => {
    const e = await insertEmployee(pool, salon);
    const cancelled = await insertBooking(pool, {
      salonId: salon, employeeId: e, start: at(15, 0), status: 'CANCELLED_BY_SALON',
    });
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(15, 0) });
    await assert.rejects(
      pool.query(`UPDATE bookings SET status = 'CONFIRMED' WHERE id = $1`, [cancelled]),
      code('23P01'),
    );
  });

  it('الحجز المؤقت يتطلب وقت انتهاء (23514)', async () => {
    const e = await insertEmployee(pool, salon);
    await assert.rejects(
      insertBooking(pool, { salonId: salon, employeeId: e, start: at(16, 0), status: 'PENDING_HOLD' }),
      code('23514'),
    );
  });

  it('الحجز المؤقت المنتهي يبقى مانعًا حتى يُحوَّل إلى EXPIRED داخل المعاملة نفسها', async () => {
    const e = await insertEmployee(pool, salon);
    const past = new Date(Date.now() - 60_000);
    await insertBooking(pool, {
      salonId: salon, employeeId: e, start: at(17, 0), status: 'PENDING_HOLD', expiresAt: past,
    });
    // بلا تنظيف: يُرفض
    await assert.rejects(
      insertBooking(pool, { salonId: salon, employeeId: e, start: at(17, 0) }),
      code('23P01'),
    );
    // مع تنظيف المنتهي داخل نفس المعاملة: يُقبل (النمط المعتمد في التصميم)
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(
        `UPDATE bookings SET status = 'EXPIRED'
          WHERE employee_id = $1 AND status = 'PENDING_HOLD' AND expires_at < now()`,
        [e],
      );
      const ends = new Date(at(17, 0).getTime() + 30 * 60_000);
      await c.query(
        `INSERT INTO bookings (salon_id, employee_id, status, starts_at, ends_at, blocked_until)
         VALUES ($1, $2, 'CONFIRMED', $3, $4, $4)`,
        [salon, e, at(17, 0), ends],
      );
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK');
      throw err;
    } finally {
      c.release();
    }
  });

  it('يرفض أوقاتًا غير منطقية (نهاية قبل البداية) (23514)', async () => {
    await assert.rejects(
      pool.query(
        `INSERT INTO bookings (salon_id, employee_id, status, starts_at, ends_at, blocked_until)
         VALUES ($1, $2, 'CONFIRMED', $3, $4, $4)`,
        [salon, emp1, at(18, 30), at(18, 0)],
      ),
      code('23514'),
    );
  });

  it('يرفض حجزًا بموظف من صالون آخر (عزل الصالونات) (23503)', async () => {
    const otherSalon = await insertSalon(pool, 'صالون آخر');
    const otherEmp = await insertEmployee(pool, otherSalon);
    await assert.rejects(
      insertBooking(pool, { salonId: salon, employeeId: otherEmp, start: at(19, 0) }),
      code('23503'),
    );
  });

  it('مفتاح Idempotency فريد داخل الصالون، ومسموح في صالون آخر', async () => {
    const e = await insertEmployee(pool, salon);
    await insertBooking(pool, { salonId: salon, employeeId: e, start: at(8, 0), key: 'k-1' });
    await assert.rejects(
      insertBooking(pool, { salonId: salon, employeeId: e, start: at(8, 30), key: 'k-1' }),
      code('23505'),
    );
    const s2 = await insertSalon(pool, 'صالون ثانٍ');
    const e2 = await insertEmployee(pool, s2);
    await insertBooking(pool, { salonId: s2, employeeId: e2, start: at(8, 0), key: 'k-1' });
  });

  it('50 طلبًا متزامنًا لنفس الموظف والوقت: ينجح واحد فقط والباقي 23P01', async () => {
    const e = await insertEmployee(pool, salon);
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, () =>
        insertBooking(pool, { salonId: salon, employeeId: e, start: at(20, 0) }),
      ),
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    assert.equal(ok.length, 1, `عدد الناجحين ${ok.length}`);
    for (const f of failed) assert.equal(f.reason.code, '23P01', f.reason.message);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM bookings WHERE employee_id = $1`, [e]);
    assert.equal(rows[0].n, 1);
  });

  it('طلبات متزامنة لمواعيد غير متداخلة (موظفون مختلفون) تنجح كلها', async () => {
    const emps = await Promise.all(Array.from({ length: 20 }, () => insertEmployee(pool, salon)));
    const results = await Promise.allSettled(
      emps.map((e) => insertBooking(pool, { salonId: salon, employeeId: e, start: at(21, 0) })),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 20);
  });
});
