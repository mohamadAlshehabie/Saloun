-- 0001_core: النواة الأولى — المستخدمون والصالونات والموظفون والحجوزات
-- الهدف: إثبات ضمانات قاعدة البيانات (منع التداخل، العزل بين الصالونات، التكرار).
-- كل الأوقات timestamptz (UTC). المبالغ أعداد صحيحة بأصغر وحدة.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TYPE "UserStatus" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED');
CREATE TYPE "SalonStatus" AS ENUM ('PENDING', 'ACTIVE', 'REJECTED', 'SUSPENDED');
CREATE TYPE "BookingSource" AS ENUM ('ONLINE', 'MANUAL');
CREATE TYPE "BookingStatus" AS ENUM (
  'PENDING_HOLD', 'RESCHEDULE_PROPOSED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED',
  'REJECTED', 'EXPIRED', 'CANCELLED_BY_CUSTOMER', 'CANCELLED_BY_SALON', 'NO_SHOW', 'REVERSED'
);

CREATE TABLE users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email             citext NOT NULL,
  phone_e164        text NOT NULL,
  full_name         text NOT NULL,
  status            "UserStatus" NOT NULL DEFAULT 'PENDING_VERIFICATION',
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_phone_key UNIQUE (phone_e164),
  -- جوال سوري بصيغة E.164: +963 ثم 9 ثم 8 أرقام
  CONSTRAINT users_phone_format CHECK (phone_e164 ~ '^\+9639[0-9]{8}$'),
  CONSTRAINT users_name_not_blank CHECK (length(btrim(full_name)) > 0)
);

CREATE TABLE salons (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug       citext NOT NULL,
  name       text NOT NULL,
  status     "SalonStatus" NOT NULL DEFAULT 'PENDING',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT salons_slug_key UNIQUE (slug),
  CONSTRAINT salons_name_not_blank CHECK (length(btrim(name)) > 0)
);

CREATE TABLE employees (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id       uuid NOT NULL REFERENCES salons(id) ON DELETE RESTRICT,
  display_name   text NOT NULL,
  buffer_minutes integer NOT NULL DEFAULT 0,
  is_bookable    boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  -- يسمح لجدول الحجوزات بمفتاح أجنبي مركّب يضمن أن الموظف يتبع نفس الصالون
  CONSTRAINT employees_id_salon_key UNIQUE (id, salon_id),
  CONSTRAINT employees_buffer_range CHECK (buffer_minutes BETWEEN 0 AND 240)
);
CREATE INDEX employees_salon_idx ON employees (salon_id);

CREATE TABLE bookings (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  salon_id         uuid NOT NULL,
  employee_id      uuid NOT NULL,
  customer_user_id uuid REFERENCES users(id) ON DELETE RESTRICT,
  status           "BookingStatus" NOT NULL,
  source           "BookingSource" NOT NULL DEFAULT 'ONLINE',
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz NOT NULL,
  -- نهاية الفترة المحجوزة فعليًا = ends_at + استراحة الموظف
  blocked_until    timestamptz NOT NULL,
  expires_at       timestamptz,
  total_amount     bigint NOT NULL DEFAULT 0,
  currency         char(3) NOT NULL DEFAULT 'SYP',
  idempotency_key  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bookings_salon_fk FOREIGN KEY (salon_id) REFERENCES salons(id) ON DELETE RESTRICT,
  CONSTRAINT bookings_employee_salon_fk FOREIGN KEY (employee_id, salon_id)
    REFERENCES employees(id, salon_id) ON DELETE RESTRICT,
  CONSTRAINT bookings_time_order CHECK (ends_at > starts_at AND blocked_until >= ends_at),
  CONSTRAINT bookings_hold_needs_expiry CHECK (status <> 'PENDING_HOLD' OR expires_at IS NOT NULL),
  CONSTRAINT bookings_amount_nonneg CHECK (total_amount >= 0),
  -- جوهر النظام: لا يتداخل موعدان لنفس الموظف في الحالات التي تحجز الوقت
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
    employee_id WITH =,
    tstzrange(starts_at, blocked_until, '[)') WITH &&
  ) WHERE (status IN ('PENDING_HOLD', 'RESCHEDULE_PROPOSED', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED'))
);

CREATE UNIQUE INDEX bookings_idempotency_key ON bookings (salon_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX bookings_salon_time_idx ON bookings (salon_id, starts_at);
CREATE INDEX bookings_customer_idx ON bookings (customer_user_id, starts_at DESC);
