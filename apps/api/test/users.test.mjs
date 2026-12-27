import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb, newPhone, newEmail } from '../test-support/db.mjs';

const code = (c) => (e) => {
  assert.equal(e.code, c, `متوقع الرمز ${c} لكن الرمز ${e.code}: ${e.message}`);
  return true;
};

const insertUser = (pool, { email = newEmail(), phone = newPhone(), name = 'مستخدم تجريبي' } = {}) =>
  pool.query(`INSERT INTO users (email, phone_e164, full_name) VALUES ($1, $2, $3)`, [email, phone, name]);

describe('قيود المستخدمين', () => {
  let db, pool;
  before(async () => { db = await createTestDb(); pool = db.pool; });
  after(async () => db.drop());

  it('يقبل رقمًا سوريًا صحيحًا بصيغة E.164', async () => {
    await insertUser(pool, { phone: '+963912345678' });
  });

  it('يرفض أرقامًا بصيغ غير موحدة أو غير سورية (23514)', async () => {
    for (const bad of ['0912345678', '+963812345678', '+96391234567', '+9639123456789', '+14155550123', '']) {
      await assert.rejects(insertUser(pool, { phone: bad }), code('23514'), `الرقم ${bad}`);
    }
  });

  it('يمنع تكرار الهاتف (23505)', async () => {
    await insertUser(pool, { phone: '+963933333333' });
    await assert.rejects(insertUser(pool, { phone: '+963933333333' }), code('23505'));
  });

  it('يمنع تكرار الإيميل دون حساسية لحالة الأحرف (23505)', async () => {
    await insertUser(pool, { email: 'Ali@Example.test' });
    await assert.rejects(insertUser(pool, { email: 'ali@example.TEST' }), code('23505'));
  });

  it('يرفض اسمًا فارغًا (23514)', async () => {
    await assert.rejects(insertUser(pool, { name: '   ' }), code('23514'));
  });
});
