-- =============================================================================
-- BCNB-LABs : ระบบบริหารจัดการห้องปฏิบัติการและอุปกรณ์
--             วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ
-- -----------------------------------------------------------------------------
-- ไฟล์นี้สร้าง Schema ทั้งหมดสำหรับ Supabase PostgreSQL
-- วิธีใช้ : เปิด Supabase > SQL Editor > New query > วางไฟล์นี้ทั้งไฟล์ > Run
-- รันซ้ำได้ (idempotent) ด้วย IF NOT EXISTS / CREATE OR REPLACE
--
-- *** ต้องรัน BCNB_LABs_security.sql ต่อทันทีหลังไฟล์นี้ ***
-- ไฟล์นี้สร้างตารางและกฎความถูกต้องของข้อมูลเท่านั้น ยังไม่มีการตรวจสิทธิ์ใด ๆ
-- ถ้ารันไฟล์นี้แล้วเปิดให้หน้าเว็บต่อ Supabase ทันที จะไม่มีด่านสิทธิ์เลย
--
-- หมายเหตุสถาปัตยกรรม (ปรับปรุงเมื่อเลิกใช้ Google Apps Script)
--   * หน้าเว็บ (GitHub Pages) ต่อ Supabase โดยตรงด้วย publishable key
--     และยืนยันตัวตนด้วย Supabase Auth + Google OAuth
--   * ไม่มีชั้นเซิร์ฟเวอร์ที่เชื่อถือได้อีกต่อไป "ด่านสิทธิ์" คือ RLS
--     ซึ่งอยู่ในไฟล์ BCNB_LABs_security.sql ไม่ใช่ไฟล์นี้
--   * "ด่านความถูกต้อง" (ห้ามจองซ้อน / ห้ามสต็อกติดลบ) อยู่ที่ไฟล์นี้
--   * ไฟล์นี้เปิด RLS ทุกตารางโดยไม่สร้าง policy = ปฏิเสธทุกอย่าง
--     จึงปลอดภัยแบบปิดสนิท แต่ใช้งานไม่ได้ จนกว่าจะรันไฟล์ security
--   * ฟังก์ชัน fn_* ในไฟล์นี้รับ p_actor เป็นพารามิเตอร์และเชื่อค่านั้น
--     ไฟล์ security จะถอนสิทธิ์การเรียก fn_* ทั้งหมด แล้วเปิดเฉพาะ api_*
--     ที่หา actor จาก auth.uid() เอง ห้ามเปิด fn_* ให้หน้าเว็บเรียกเด็ดขาด
--   * เวลาเก็บเป็น timestamptz (UTC) แสดงผลเป็น Asia/Bangkok และ พ.ศ. ที่ชั้น UI
-- =============================================================================

-- =============================================================================
-- 0) EXTENSIONS
-- =============================================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;     -- gen_random_uuid(), digest()
CREATE EXTENSION IF NOT EXISTS btree_gist;   -- จำเป็นสำหรับ EXCLUDE กันจองซ้อน

SET TIME ZONE 'UTC';

-- =============================================================================
-- 1) HELPER FUNCTIONS
-- =============================================================================

-- 1.1 trigger ปรับ updated_at อัตโนมัติ
CREATE OR REPLACE FUNCTION fn_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 1.2 แปลงเวลา UTC -> วันที่ตามปฏิทินไทย (ใช้ในรายงาน/การ group by วัน)
CREATE OR REPLACE FUNCTION fn_th_date(ts timestamptz)
RETURNS date
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT (ts AT TIME ZONE 'Asia/Bangkok')::date;
$$;

-- 1.3 ปี พ.ศ. ของ timestamp (เพื่อออกเลขที่เอกสาร)
CREATE OR REPLACE FUNCTION fn_th_year(ts timestamptz DEFAULT now())
RETURNS int
LANGUAGE sql
STABLE
AS $$
  SELECT EXTRACT(YEAR FROM (ts AT TIME ZONE 'Asia/Bangkok'))::int + 543;
$$;

-- =============================================================================
-- 2) ผู้ใช้ บทบาท และสิทธิ์
-- =============================================================================

CREATE TABLE IF NOT EXISTS roles (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name_th     text NOT NULL,
  name_en     text,
  description text,
  is_system   boolean NOT NULL DEFAULT false,  -- บทบาทระบบ ห้ามลบ
  sort_order  int NOT NULL DEFAULT 100,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE roles IS 'บทบาทผู้ใช้ เช่น admin, executive, instructor, lab_staff, equipment_staff, student';

CREATE TABLE IF NOT EXISTS permissions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,            -- รูปแบบ module.action เช่น booking.approve
  module      text NOT NULL,
  action      text NOT NULL CHECK (action IN (
                'view','view_all','create','edit','delete','approve','endorse',
                'cancel','export','import','issue','return','manage')),
  name_th     text NOT NULL,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE permissions IS 'สิทธิ์ย่อยรายโมดูล/รายการกระทำ ใช้บังคับทั้ง Backend และ UI';

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id       uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS profiles (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text NOT NULL CHECK (email = lower(email) AND email LIKE '%@%'),
  full_name      text NOT NULL,
  title_prefix   text,                          -- คำนำหน้า/ตำแหน่งทางวิชาการ
  position       text,                          -- ตำแหน่งงาน
  department     text,                          -- หน่วยงาน/กลุ่มวิชา
  phone          text,
  student_code   text,                          -- กรณีเป็นนักศึกษา
  is_student     boolean NOT NULL DEFAULT false,
  advisor_id     uuid REFERENCES profiles(id) ON DELETE SET NULL,  -- อาจารย์ที่ปรึกษา
  status         text NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending','active','suspended')),
  last_login_at  timestamptz,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by     uuid REFERENCES profiles(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_profiles_email ON profiles (email);
CREATE UNIQUE INDEX IF NOT EXISTS ux_profiles_student_code
  ON profiles (student_code) WHERE student_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_profiles_status ON profiles (status);
COMMENT ON TABLE profiles IS 'ผู้ใช้ระบบ ต้องมี status = active จึงจะเข้าระบบได้ (ตรวจที่ GAS)';

CREATE TABLE IF NOT EXISTS user_roles (
  user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role_id    uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  granted_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

-- สิทธิ์รายบุคคล (เพิ่มเติม/ตัดออกจากที่ได้จากบทบาท)
CREATE TABLE IF NOT EXISTS user_permissions (
  user_id       uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  effect        text NOT NULL DEFAULT 'allow' CHECK (effect IN ('allow','deny')),
  granted_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_id)
);
COMMENT ON COLUMN user_permissions.effect IS 'deny มีลำดับความสำคัญเหนือ allow เสมอ';

-- Session ของแอป (ไม่ใช่ session ของ Google)
CREATE TABLE IF NOT EXISTS app_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,           -- เก็บเฉพาะ SHA-256 ของ token
  issued_at   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz,
  user_agent  text,
  CHECK (expires_at > issued_at)
);
CREATE INDEX IF NOT EXISTS ix_app_sessions_user ON app_sessions (user_id);
CREATE INDEX IF NOT EXISTS ix_app_sessions_live ON app_sessions (expires_at) WHERE revoked_at IS NULL;
COMMENT ON TABLE app_sessions IS 'เก็บเฉพาะ hash ของ token ห้ามเก็บ token ดิบหรือ Google ID Token';

-- =============================================================================
-- 3) อาคารและห้องปฏิบัติการ
-- =============================================================================

CREATE TABLE IF NOT EXISTS buildings (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text,
  location    text,
  sort_order  int NOT NULL DEFAULT 100,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by  uuid REFERENCES profiles(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS room_types (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  description text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rooms (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  name         text NOT NULL,
  building_id  uuid NOT NULL REFERENCES buildings(id) ON DELETE RESTRICT,
  room_type_id uuid REFERENCES room_types(id) ON DELETE SET NULL,
  floor        text,
  capacity     int CHECK (capacity IS NULL OR capacity >= 0),
  description  text,
  facilities   text,
  image_url    text,
  status       text NOT NULL DEFAULT 'available'
               CHECK (status IN ('available','maintenance','closed')),
  is_bookable  boolean NOT NULL DEFAULT true,
  open_time    time NOT NULL DEFAULT '08:00',
  close_time   time NOT NULL DEFAULT '20:00',
  owner_id     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  -- อ้างอิงรหัสห้องในระบบจองเดิมของวิทยาลัย (app.bcn.ac.th/bcnbroomreservation)
  -- ใช้ตรวจสอบด้วยมือ เนื่องจากไม่มี API เชื่อมต่อ
  external_ref text,
  is_active    boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  CHECK (close_time > open_time)
);
CREATE INDEX IF NOT EXISTS ix_rooms_building ON rooms (building_id);
CREATE INDEX IF NOT EXISTS ix_rooms_status   ON rooms (status) WHERE is_active;
COMMENT ON COLUMN rooms.external_ref IS 'รหัสห้องในระบบจองเดิม — เตือนให้ตรวจสอบซ้ำด้วยมือก่อนอนุมัติ';

CREATE TABLE IF NOT EXISTS room_resources (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  name       text NOT NULL,
  quantity   int NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  note       text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_room_resources_room ON room_resources (room_id);

-- ช่วงเวลาปิดปรับปรุง (บล็อกการจอง)
CREATE TABLE IF NOT EXISTS room_maintenance (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id    uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  start_at   timestamptz NOT NULL,
  end_at     timestamptz NOT NULL,
  reason     text NOT NULL,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  CHECK (end_at > start_at)
);
CREATE INDEX IF NOT EXISTS ix_room_maint_room_time ON room_maintenance (room_id, start_at, end_at);

-- =============================================================================
-- 4) ลำดับการอนุมัติ (ใช้ร่วมกันทั้งจองห้องและยืมอุปกรณ์)
-- =============================================================================

CREATE TABLE IF NOT EXISTS approval_workflows (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  target_type text NOT NULL CHECK (target_type IN ('room_booking','borrow_request')),
  -- เงื่อนไขการเลือก workflow: ประเภทผู้ขอ ('staff' = อาจารย์/เจ้าหน้าที่, 'student')
  applies_to  text NOT NULL DEFAULT 'staff' CHECK (applies_to IN ('staff','student','all')),
  is_default  boolean NOT NULL DEFAULT false,
  is_active   boolean NOT NULL DEFAULT true,
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_workflow_default
  ON approval_workflows (target_type, applies_to) WHERE is_default;

CREATE TABLE IF NOT EXISTS approval_workflow_steps (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id   uuid NOT NULL REFERENCES approval_workflows(id) ON DELETE CASCADE,
  step_no       int NOT NULL CHECK (step_no >= 1),
  name          text NOT NULL,
  -- ผู้อนุมัติกำหนดได้ 3 แบบ: ตามบทบาท / ระบุรายบุคคล / ผู้รับผิดชอบห้องนั้น ๆ
  approver_mode text NOT NULL CHECK (approver_mode IN ('role','user','room_owner','advisor')),
  role_id       uuid REFERENCES roles(id) ON DELETE RESTRICT,
  approver_id   uuid REFERENCES profiles(id) ON DELETE RESTRICT,
  is_required   boolean NOT NULL DEFAULT true,
  sla_hours     int CHECK (sla_hours IS NULL OR sla_hours > 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workflow_id, step_no),
  CHECK (
    (approver_mode = 'role'       AND role_id IS NOT NULL) OR
    (approver_mode = 'user'       AND approver_id IS NOT NULL) OR
    (approver_mode IN ('room_owner','advisor'))
  )
);
COMMENT ON COLUMN approval_workflow_steps.approver_mode IS
  'role=ทุกคนที่มีบทบาทนี้, user=บุคคลที่ระบุ, room_owner=ผู้รับผิดชอบห้อง, advisor=อาจารย์ผู้รับรองของนักศึกษา';

-- =============================================================================
-- 5) การจองห้องปฏิบัติการ
-- =============================================================================

CREATE TABLE IF NOT EXISTS room_bookings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_no      text NOT NULL UNIQUE,
  room_id         uuid NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  requester_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  -- กรณีเจ้าหน้าที่/อาจารย์บันทึกแทนนักศึกษา (ยังไม่เปิด Student Login)
  on_behalf_name  text,
  on_behalf_code  text,
  endorser_id     uuid REFERENCES profiles(id) ON DELETE RESTRICT,   -- อาจารย์ผู้รับรอง
  endorsed_at     timestamptz,
  is_student_req  boolean NOT NULL DEFAULT false,

  booking_type    text NOT NULL DEFAULT 'class'
                  CHECK (booking_type IN ('class','activity','exam','meeting','maintenance','other')),
  course_code     text,
  course_name     text,
  student_group   text,
  purpose         text NOT NULL,
  attendee_count  int CHECK (attendee_count IS NULL OR attendee_count >= 0),
  need_resources  text,
  note            text,

  start_at        timestamptz NOT NULL,
  end_at          timestamptz NOT NULL,

  status          text NOT NULL DEFAULT 'draft' CHECK (status IN (
                    'draft','pending_endorsement','pending_approval','partially_approved',
                    'approved','rejected','returned','cancelled','in_use','completed')),
  workflow_id     uuid REFERENCES approval_workflows(id) ON DELETE SET NULL,
  current_step    int NOT NULL DEFAULT 0,
  decided_at      timestamptz,
  cancel_reason   text,
  external_ref    text,            -- เลขที่ในระบบจองเดิม ถ้ามีการจองคู่ขนาน

  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by      uuid REFERENCES profiles(id) ON DELETE SET NULL,

  CONSTRAINT ck_booking_time CHECK (end_at > start_at),
  -- คำขอของนักศึกษาต้องระบุอาจารย์ผู้รับรองเสมอ
  CONSTRAINT ck_booking_student_endorser
    CHECK (NOT is_student_req OR endorser_id IS NOT NULL)
);

-- -----------------------------------------------------------------------------
-- หัวใจของการกันจองซ้อน : ฐานข้อมูลปฏิเสธเองระดับ transaction
-- '[)' = เวลาเริ่มต้นรวม เวลาสิ้นสุดไม่รวม  -> จอง 09:00-12:00 และ 12:00-15:00 ได้
-- ครอบเฉพาะสถานะที่ "ยึดครองห้องจริง" เท่านั้น
-- -----------------------------------------------------------------------------
ALTER TABLE room_bookings DROP CONSTRAINT IF EXISTS ex_room_bookings_no_overlap;
ALTER TABLE room_bookings ADD CONSTRAINT ex_room_bookings_no_overlap
  EXCLUDE USING gist (
    room_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  )
  WHERE (status IN ('approved','in_use','completed'));

CREATE INDEX IF NOT EXISTS ix_bookings_room_time  ON room_bookings (room_id, start_at, end_at);
CREATE INDEX IF NOT EXISTS ix_bookings_requester  ON room_bookings (requester_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_bookings_status     ON room_bookings (status, start_at);
CREATE INDEX IF NOT EXISTS ix_bookings_day        ON room_bookings (fn_th_date(start_at));

CREATE TABLE IF NOT EXISTS booking_participants (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id  uuid NOT NULL REFERENCES room_bookings(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  display_name text,
  role_in_booking text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR display_name IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ix_bk_participants ON booking_participants (booking_id);

CREATE TABLE IF NOT EXISTS booking_approvals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id  uuid NOT NULL REFERENCES room_bookings(id) ON DELETE CASCADE,
  step_no     int NOT NULL,
  step_name   text NOT NULL,
  approver_mode text,
  expected_role_id uuid REFERENCES roles(id) ON DELETE SET NULL,
  expected_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  decision    text NOT NULL DEFAULT 'pending'
              CHECK (decision IN ('pending','approved','rejected','returned','skipped')),
  decided_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  decided_at  timestamptz,
  comment     text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, step_no)
);
CREATE INDEX IF NOT EXISTS ix_bk_appr_pending ON booking_approvals (decision, booking_id);

CREATE TABLE IF NOT EXISTS booking_status_history (
  id          bigserial PRIMARY KEY,
  booking_id  uuid NOT NULL REFERENCES room_bookings(id) ON DELETE CASCADE,
  from_status text,
  to_status   text NOT NULL,
  actor_id    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_bk_history ON booking_status_history (booking_id, created_at);

CREATE TABLE IF NOT EXISTS booking_attachments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id  uuid NOT NULL REFERENCES room_bookings(id) ON DELETE CASCADE,
  file_name   text NOT NULL,
  file_url    text NOT NULL,                 -- ลิงก์ Google Drive ของวิทยาลัย
  mime_type   text,
  size_bytes  bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  uploaded_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_bk_attach ON booking_attachments (booking_id);

-- =============================================================================
-- 6) ทะเบียนอุปกรณ์
-- =============================================================================

CREATE TABLE IF NOT EXISTS equipment_categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name        text NOT NULL,
  parent_id   uuid REFERENCES equipment_categories(id) ON DELETE SET NULL,
  sort_order  int NOT NULL DEFAULT 100,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS equipment (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE,          -- รหัสอุปกรณ์/ครุภัณฑ์
  name          text NOT NULL,
  category_id   uuid REFERENCES equipment_categories(id) ON DELETE SET NULL,
  brand         text,
  model         text,
  unit          text NOT NULL DEFAULT 'ชิ้น',
  -- bulk  = นับเป็นจำนวนคงเหลือ
  -- serial = จัดการรายชิ้นผ่านตาราง equipment_units
  track_mode    text NOT NULL DEFAULT 'bulk' CHECK (track_mode IN ('bulk','serial')),
  qty_total     int NOT NULL DEFAULT 0 CHECK (qty_total     >= 0),
  qty_available int NOT NULL DEFAULT 0 CHECK (qty_available >= 0),
  qty_borrowed  int NOT NULL DEFAULT 0 CHECK (qty_borrowed  >= 0),
  qty_reserved  int NOT NULL DEFAULT 0 CHECK (qty_reserved  >= 0),
  qty_damaged   int NOT NULL DEFAULT 0 CHECK (qty_damaged   >= 0),
  qty_repair    int NOT NULL DEFAULT 0 CHECK (qty_repair    >= 0),
  qty_lost      int NOT NULL DEFAULT 0 CHECK (qty_lost      >= 0),
  building_id   uuid REFERENCES buildings(id) ON DELETE SET NULL,
  room_id       uuid REFERENCES rooms(id) ON DELETE SET NULL,
  storage_note  text,
  condition     text NOT NULL DEFAULT 'good'
                CHECK (condition IN ('good','fair','poor','broken')),
  image_url     text,
  acquired_date date,
  warranty_until date,
  owner_id      uuid REFERENCES profiles(id) ON DELETE SET NULL,
  is_lendable   boolean NOT NULL DEFAULT true,
  max_borrow_days int CHECK (max_borrow_days IS NULL OR max_borrow_days > 0),
  note          text,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  -- ยอดรวมทุกสถานะต้องไม่เกินจำนวนทั้งหมด (กันข้อมูลเพี้ยนจากการแก้มือ)
  CONSTRAINT ck_equipment_qty_balance CHECK (
    qty_available + qty_borrowed + qty_reserved + qty_damaged + qty_repair + qty_lost <= qty_total
  ),
  CONSTRAINT ck_equipment_warranty CHECK (
    warranty_until IS NULL OR acquired_date IS NULL OR warranty_until >= acquired_date
  )
);
CREATE INDEX IF NOT EXISTS ix_equipment_cat    ON equipment (category_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS ix_equipment_name   ON equipment (lower(name));
CREATE INDEX IF NOT EXISTS ix_equipment_avail  ON equipment (qty_available) WHERE is_active AND is_lendable;

CREATE TABLE IF NOT EXISTS equipment_units (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  asset_code   text NOT NULL UNIQUE,          -- รหัสครุภัณฑ์รายชิ้น
  serial_no    text,
  status       text NOT NULL DEFAULT 'available' CHECK (status IN
                 ('available','borrowed','reserved','checking','damaged','repair','lost','retired')),
  condition    text NOT NULL DEFAULT 'good' CHECK (condition IN ('good','fair','poor','broken')),
  room_id      uuid REFERENCES rooms(id) ON DELETE SET NULL,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_eq_units_eq ON equipment_units (equipment_id, status);

CREATE TABLE IF NOT EXISTS equipment_maintenance (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  unit_id      uuid REFERENCES equipment_units(id) ON DELETE SET NULL,
  type         text NOT NULL DEFAULT 'repair' CHECK (type IN ('repair','calibrate','inspect')),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','done','cancelled')),
  qty          int NOT NULL DEFAULT 1 CHECK (qty > 0),
  sent_at      timestamptz,
  returned_at  timestamptz,
  vendor       text,
  cost         numeric(12,2) CHECK (cost IS NULL OR cost >= 0),
  detail       text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  CHECK (returned_at IS NULL OR sent_at IS NULL OR returned_at >= sent_at)
);
CREATE INDEX IF NOT EXISTS ix_eq_maint ON equipment_maintenance (equipment_id, status);

-- =============================================================================
-- 7) การยืม–คืนอุปกรณ์
-- =============================================================================

CREATE TABLE IF NOT EXISTS borrow_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_no      text NOT NULL UNIQUE,
  requester_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  on_behalf_name  text,
  on_behalf_code  text,
  endorser_id     uuid REFERENCES profiles(id) ON DELETE RESTRICT,
  endorsed_at     timestamptz,
  is_student_req  boolean NOT NULL DEFAULT false,

  department      text,
  course_code     text,
  activity        text,
  purpose         text NOT NULL,
  use_location    text,
  note            text,

  pickup_at       timestamptz NOT NULL,
  due_at          timestamptz NOT NULL,
  returned_at     timestamptz,

  status          text NOT NULL DEFAULT 'draft' CHECK (status IN (
                    'draft','pending_endorsement','pending_approval','approved',
                    'ready_for_pickup','borrowed','partially_returned','returned',
                    'overdue','rejected','cancelled')),
  workflow_id     uuid REFERENCES approval_workflows(id) ON DELETE SET NULL,
  current_step    int NOT NULL DEFAULT 0,
  decided_at      timestamptz,
  cancel_reason   text,
  -- เลขที่เอกสารยืมที่ลงนามแล้ว จัดเก็บใน Google Drive ของวิทยาลัย
  signed_doc_url  text,

  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by      uuid REFERENCES profiles(id) ON DELETE SET NULL,

  CONSTRAINT ck_borrow_time CHECK (due_at > pickup_at),
  CONSTRAINT ck_borrow_student_endorser
    CHECK (NOT is_student_req OR endorser_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ix_borrow_requester ON borrow_requests (requester_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_borrow_status    ON borrow_requests (status, due_at);
CREATE INDEX IF NOT EXISTS ix_borrow_due       ON borrow_requests (due_at)
  WHERE status IN ('borrowed','partially_returned','overdue');

CREATE TABLE IF NOT EXISTS borrow_request_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id    uuid NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
  equipment_id  uuid NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  qty_requested int NOT NULL CHECK (qty_requested > 0),
  qty_approved  int NOT NULL DEFAULT 0 CHECK (qty_approved >= 0),
  qty_issued    int NOT NULL DEFAULT 0 CHECK (qty_issued   >= 0),
  qty_returned  int NOT NULL DEFAULT 0 CHECK (qty_returned >= 0),
  qty_damaged   int NOT NULL DEFAULT 0 CHECK (qty_damaged  >= 0),
  qty_lost      int NOT NULL DEFAULT 0 CHECK (qty_lost     >= 0),
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, equipment_id),
  CONSTRAINT ck_item_issue_le_approved CHECK (qty_issued <= qty_approved),
  CONSTRAINT ck_item_return_le_issued  CHECK (qty_returned + qty_damaged + qty_lost <= qty_issued)
);
CREATE INDEX IF NOT EXISTS ix_borrow_items_req ON borrow_request_items (request_id);
CREATE INDEX IF NOT EXISTS ix_borrow_items_eq  ON borrow_request_items (equipment_id);

-- ผูกอุปกรณ์รายชิ้นกับรายการยืม (เฉพาะ track_mode = 'serial')
CREATE TABLE IF NOT EXISTS borrow_item_units (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id     uuid NOT NULL REFERENCES borrow_request_items(id) ON DELETE CASCADE,
  unit_id     uuid NOT NULL REFERENCES equipment_units(id) ON DELETE RESTRICT,
  issued_at   timestamptz,
  returned_at timestamptz,
  return_condition text CHECK (return_condition IS NULL OR
                    return_condition IN ('good','fair','poor','broken','lost')),
  UNIQUE (item_id, unit_id)
);
-- อุปกรณ์รายชิ้นหนึ่งชิ้น ต้องไม่ถูกยืมค้างพร้อมกันสองรายการ
CREATE UNIQUE INDEX IF NOT EXISTS ux_unit_single_active_loan
  ON borrow_item_units (unit_id) WHERE returned_at IS NULL;

CREATE TABLE IF NOT EXISTS borrow_approvals (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id  uuid NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
  step_no     int NOT NULL,
  step_name   text NOT NULL,
  approver_mode text,
  expected_role_id uuid REFERENCES roles(id) ON DELETE SET NULL,
  expected_user_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  decision    text NOT NULL DEFAULT 'pending'
              CHECK (decision IN ('pending','approved','rejected','returned','skipped')),
  decided_by  uuid REFERENCES profiles(id) ON DELETE SET NULL,
  decided_at  timestamptz,
  comment     text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, step_no)
);
CREATE INDEX IF NOT EXISTS ix_br_appr_pending ON borrow_approvals (decision, request_id);

-- ธุรกรรมจ่าย/รับคืน รวมไว้ตารางเดียวโดยแยกด้วย txn_type
-- (แทน borrow_transactions + return_transactions เพื่อให้การคืนบางส่วนตรวจสอบง่าย)
CREATE TABLE IF NOT EXISTS borrow_transactions (
  id           bigserial PRIMARY KEY,
  request_id   uuid NOT NULL REFERENCES borrow_requests(id) ON DELETE CASCADE,
  item_id      uuid NOT NULL REFERENCES borrow_request_items(id) ON DELETE CASCADE,
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE RESTRICT,
  txn_type     text NOT NULL CHECK (txn_type IN ('issue','return','damage','lost','adjust')),
  qty          int NOT NULL CHECK (qty > 0),
  condition    text CHECK (condition IS NULL OR condition IN ('good','fair','poor','broken','lost')),
  actor_id     uuid REFERENCES profiles(id) ON DELETE SET NULL,   -- เจ้าหน้าที่ผู้ทำรายการ
  counterpart_id uuid REFERENCES profiles(id) ON DELETE SET NULL, -- ผู้ยืม/ผู้มารับ-ส่ง
  note         text,
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_br_txn_req ON borrow_transactions (request_id, occurred_at);
CREATE INDEX IF NOT EXISTS ix_br_txn_eq  ON borrow_transactions (equipment_id, occurred_at);

CREATE TABLE IF NOT EXISTS equipment_condition_logs (
  id           bigserial PRIMARY KEY,
  equipment_id uuid NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  unit_id      uuid REFERENCES equipment_units(id) ON DELETE SET NULL,
  item_id      uuid REFERENCES borrow_request_items(id) ON DELETE SET NULL,
  phase        text NOT NULL CHECK (phase IN ('before_issue','on_return','periodic')),
  condition    text NOT NULL CHECK (condition IN ('good','fair','poor','broken','lost')),
  qty          int NOT NULL DEFAULT 1 CHECK (qty > 0),
  detail       text,
  photo_url    text,
  actor_id     uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_eq_cond_log ON equipment_condition_logs (equipment_id, created_at DESC);

-- =============================================================================
-- 8) ระบบประกอบ : แจ้งเตือน / Audit Log / ค่าตั้งต้น / เลขที่เอกสาร
-- =============================================================================

CREATE TABLE IF NOT EXISTS notifications (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type       text NOT NULL CHECK (type IN (
               'approval_pending','approval_result','booking_upcoming',
               'borrow_due_soon','borrow_overdue','equipment_issue','system')),
  title      text NOT NULL,
  body       text,
  link_page  text,           -- หน้าเป้าหมายใน SPA เช่น 'approve'
  link_id    uuid,           -- id ของรายการที่เกี่ยวข้อง
  severity   text NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warning','critical')),
  is_read    boolean NOT NULL DEFAULT false,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_notif_user ON notifications (user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          bigserial PRIMARY KEY,
  actor_id    uuid REFERENCES profiles(id) ON DELETE SET NULL,
  actor_email text,                       -- สำเนาไว้เผื่อ profile ถูกลบ
  action      text NOT NULL,              -- เช่น booking.approve, user.role_change
  entity_type text,
  entity_id   text,
  summary     text,
  before_data jsonb,
  after_data  jsonb,
  user_agent  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_audit_time   ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS ix_audit_actor  ON audit_logs (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_audit_entity ON audit_logs (entity_type, entity_id);
COMMENT ON TABLE audit_logs IS 'Append-only บังคับด้วย trigger ด้านล่าง ห้าม UPDATE/DELETE แม้ service_role';

-- บังคับ append-only : service_role bypass RLS ได้ แต่ bypass trigger ไม่ได้
CREATE OR REPLACE FUNCTION fn_audit_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs เป็นตารางแบบเพิ่มได้อย่างเดียว ห้ามแก้ไขหรือลบ (%).', TG_OP;
END;
$$;
DROP TRIGGER IF EXISTS trg_audit_no_update ON audit_logs;
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION fn_audit_append_only();

CREATE TABLE IF NOT EXISTS system_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  description text,
  is_secret   boolean NOT NULL DEFAULT false,  -- ห้ามส่งค่า is_secret ออกไป Browser
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES profiles(id) ON DELETE SET NULL
);

-- ตัวนับเลขที่เอกสารรายปี พ.ศ. (อัปเดตแบบ atomic)
CREATE TABLE IF NOT EXISTS document_counters (
  prefix   text NOT NULL,
  year_be  int  NOT NULL,
  last_no  int  NOT NULL DEFAULT 0 CHECK (last_no >= 0),
  PRIMARY KEY (prefix, year_be)
);

CREATE OR REPLACE FUNCTION fn_next_doc_no(p_prefix text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_year int := fn_th_year(now());
  v_no   int;
BEGIN
  INSERT INTO document_counters (prefix, year_be, last_no)
  VALUES (p_prefix, v_year, 1)
  ON CONFLICT (prefix, year_be)
  DO UPDATE SET last_no = document_counters.last_no + 1
  RETURNING last_no INTO v_no;

  RETURN p_prefix || '-' || v_year::text || '-' || lpad(v_no::text, 4, '0');
END;
$$;
COMMENT ON FUNCTION fn_next_doc_no IS 'ออกเลขที่เอกสาร เช่น BK-2569-0001 แบบกันชนกันด้วย upsert';

-- =============================================================================
-- 9) TRIGGERS : updated_at
-- =============================================================================
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'roles','profiles','buildings','rooms','approval_workflows',
    'room_bookings','equipment','equipment_units','borrow_requests'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_touch_%1$s ON %1$I;', t);
    EXECUTE format(
      'CREATE TRIGGER trg_touch_%1$s BEFORE UPDATE ON %1$I
         FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();', t);
  END LOOP;
END;
$$;

-- =============================================================================
-- 10) ฟังก์ชันธุรกรรม (RPC) — ห้ามให้หน้าเว็บเรียกโดยตรง
-- -----------------------------------------------------------------------------
-- ฟังก์ชันในหัวข้อนี้รับผิดชอบเฉพาะ "ความถูกต้องของข้อมูล" และความเป็น atomic
-- ไม่ตรวจสิทธิ์ และ "เชื่อ" ค่า p_actor ที่ผู้เรียกส่งมา
--
-- ข้อนี้สำคัญ: ถ้าหน้าเว็บเรียก fn_* เหล่านี้ได้ ผู้ใช้คนใดก็ส่ง p_actor
-- เป็น uuid ของผู้บริหารแล้วอนุมัติคำขอของตัวเองได้ BCNB_LABs_security.sql
-- จึงถอนสิทธิ์ EXECUTE ของ fn_* ทั้งหมดจาก PUBLIC, anon และ authenticated
-- แล้วเปิดเฉพาะ api_* ที่หา actor จาก auth.uid() และตรวจสิทธิ์ทุกครั้ง
-- =============================================================================

-- 10.1 ตรวจว่าห้องว่างในช่วงเวลาที่ขอหรือไม่
CREATE OR REPLACE FUNCTION fn_room_is_available(
  p_room_id    uuid,
  p_start      timestamptz,
  p_end        timestamptz,
  p_exclude_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_conflict int;
  v_maint    int;
BEGIN
  IF p_end <= p_start THEN
    RETURN false;
  END IF;

  SELECT count(*) INTO v_conflict
  FROM room_bookings b
  WHERE b.room_id = p_room_id
    AND b.status IN ('approved','in_use','completed')
    AND (p_exclude_id IS NULL OR b.id <> p_exclude_id)
    AND tstzrange(b.start_at, b.end_at, '[)') && tstzrange(p_start, p_end, '[)');

  IF v_conflict > 0 THEN RETURN false; END IF;

  SELECT count(*) INTO v_maint
  FROM room_maintenance m
  WHERE m.room_id = p_room_id
    AND m.is_active
    AND tstzrange(m.start_at, m.end_at, '[)') && tstzrange(p_start, p_end, '[)');

  RETURN v_maint = 0;
END;
$$;

-- 10.2 สร้างขั้นตอนอนุมัติจาก workflow ให้กับคำขอ
CREATE OR REPLACE FUNCTION fn_build_approval_steps(
  p_target_type text,         -- 'room_booking' | 'borrow_request'
  p_target_id   uuid,
  p_workflow_id uuid,
  p_room_owner  uuid DEFAULT NULL,
  p_advisor     uuid DEFAULT NULL
)
RETURNS int
LANGUAGE plpgsql
AS $$
DECLARE
  r      record;
  v_cnt  int := 0;
  v_user uuid;
BEGIN
  FOR r IN
    SELECT * FROM approval_workflow_steps
    WHERE workflow_id = p_workflow_id
    ORDER BY step_no
  LOOP
    v_user := CASE r.approver_mode
                WHEN 'user'       THEN r.approver_id
                WHEN 'room_owner' THEN p_room_owner
                WHEN 'advisor'    THEN p_advisor
                ELSE NULL
              END;

    IF p_target_type = 'room_booking' THEN
      INSERT INTO booking_approvals
        (booking_id, step_no, step_name, approver_mode, expected_role_id, expected_user_id)
      VALUES (p_target_id, r.step_no, r.name, r.approver_mode, r.role_id, v_user)
      ON CONFLICT (booking_id, step_no) DO NOTHING;
    ELSE
      INSERT INTO borrow_approvals
        (request_id, step_no, step_name, approver_mode, expected_role_id, expected_user_id)
      VALUES (p_target_id, r.step_no, r.name, r.approver_mode, r.role_id, v_user)
      ON CONFLICT (request_id, step_no) DO NOTHING;
    END IF;

    v_cnt := v_cnt + 1;
  END LOOP;

  RETURN v_cnt;
END;
$$;

-- 10.3 แจ้งเตือนผู้อนุมัติของขั้นตอนที่ระบุ
CREATE OR REPLACE FUNCTION fn_notify_approvers(
  p_target_type text,
  p_target_id   uuid,
  p_step_no     int,
  p_title       text,
  p_body        text
)
RETURNS int
LANGUAGE plpgsql
AS $$
DECLARE
  v_role uuid;
  v_user uuid;
  v_page text := CASE WHEN p_target_type = 'room_booking' THEN 'approve' ELSE 'borrow_approve' END;
  v_cnt  int := 0;
BEGIN
  IF p_target_type = 'room_booking' THEN
    SELECT expected_role_id, expected_user_id INTO v_role, v_user
    FROM booking_approvals WHERE booking_id = p_target_id AND step_no = p_step_no;
  ELSE
    SELECT expected_role_id, expected_user_id INTO v_role, v_user
    FROM borrow_approvals WHERE request_id = p_target_id AND step_no = p_step_no;
  END IF;

  IF v_user IS NOT NULL THEN
    INSERT INTO notifications (user_id, type, title, body, link_page, link_id)
    VALUES (v_user, 'approval_pending', p_title, p_body, v_page, p_target_id);
    RETURN 1;
  END IF;

  IF v_role IS NOT NULL THEN
    INSERT INTO notifications (user_id, type, title, body, link_page, link_id)
    SELECT ur.user_id, 'approval_pending', p_title, p_body, v_page, p_target_id
    FROM user_roles ur
    JOIN profiles p ON p.id = ur.user_id AND p.status = 'active'
    WHERE ur.role_id = v_role;
    GET DIAGNOSTICS v_cnt = ROW_COUNT;
  END IF;

  RETURN v_cnt;
END;
$$;

-- 10.4 สร้างคำขอจองห้อง (atomic: ออกเลขที่ + บันทึก + สร้างขั้นอนุมัติ + แจ้งเตือน)
CREATE OR REPLACE FUNCTION fn_create_room_booking(p_actor uuid, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_room        rooms%ROWTYPE;
  v_id          uuid;
  v_no          text;
  v_wf          uuid;
  v_student     boolean := COALESCE((p_payload->>'is_student_req')::boolean, false);
  v_endorser    uuid    := NULLIF(p_payload->>'endorser_id','')::uuid;
  v_start       timestamptz := (p_payload->>'start_at')::timestamptz;
  v_end         timestamptz := (p_payload->>'end_at')::timestamptz;
  v_status      text;
  v_step        int;
  v_local_start time;
  v_local_end   time;
BEGIN
  IF v_end <= v_start THEN
    RAISE EXCEPTION 'เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น' USING ERRCODE = '22000';
  END IF;

  SELECT * INTO v_room FROM rooms WHERE id = (p_payload->>'room_id')::uuid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบห้องที่ระบุ' USING ERRCODE = '22000';
  END IF;
  IF NOT v_room.is_active OR NOT v_room.is_bookable OR v_room.status <> 'available' THEN
    RAISE EXCEPTION 'ห้อง % ไม่เปิดให้จองในขณะนี้', v_room.code USING ERRCODE = '22000';
  END IF;

  -- ตรวจว่าอยู่ในเวลาทำการของห้อง (เทียบในเวลาไทย)
  v_local_start := (v_start AT TIME ZONE 'Asia/Bangkok')::time;
  v_local_end   := (v_end   AT TIME ZONE 'Asia/Bangkok')::time;
  IF (v_end AT TIME ZONE 'Asia/Bangkok')::date <> (v_start AT TIME ZONE 'Asia/Bangkok')::date THEN
    RAISE EXCEPTION 'ไม่รองรับการจองข้ามวันในคำขอเดียว กรุณาแยกคำขอรายวัน' USING ERRCODE = '22000';
  END IF;
  IF v_local_start < v_room.open_time OR v_local_end > v_room.close_time THEN
    RAISE EXCEPTION 'ห้อง % เปิดให้ใช้เวลา %–% เท่านั้น',
      v_room.code, v_room.open_time, v_room.close_time USING ERRCODE = '22000';
  END IF;

  IF v_student AND v_endorser IS NULL THEN
    RAISE EXCEPTION 'คำขอของนักศึกษาต้องระบุอาจารย์ผู้รับรอง' USING ERRCODE = '22000';
  END IF;

  -- เตือนล่วงหน้าว่าช่วงเวลานี้ชนแล้ว (EXCLUDE จะกันอีกชั้นตอนอนุมัติ)
  IF NOT fn_room_is_available(v_room.id, v_start, v_end, NULL) THEN
    RAISE EXCEPTION 'ช่วงเวลาที่เลือกมีการจองที่อนุมัติแล้ว หรืออยู่ในช่วงปิดปรับปรุง'
      USING ERRCODE = '22000';
  END IF;

  SELECT id INTO v_wf FROM approval_workflows
  WHERE target_type = 'room_booking' AND is_active
    AND applies_to = CASE WHEN v_student THEN 'student' ELSE 'staff' END
  ORDER BY is_default DESC LIMIT 1;

  IF v_wf IS NULL THEN
    RAISE EXCEPTION 'ยังไม่ได้ตั้งค่าลำดับการอนุมัติสำหรับการจองห้อง' USING ERRCODE = '22000';
  END IF;

  IF v_student THEN v_status := 'pending_endorsement'; v_step := 1;
  ELSE                v_status := 'pending_approval';   v_step := 1;
  END IF;

  v_no := fn_next_doc_no('BK');

  INSERT INTO room_bookings (
    booking_no, room_id, requester_id, on_behalf_name, on_behalf_code,
    endorser_id, is_student_req, booking_type, course_code, course_name,
    student_group, purpose, attendee_count, need_resources, note,
    start_at, end_at, status, workflow_id, current_step, created_by, updated_by
  ) VALUES (
    v_no, v_room.id, p_actor,
    NULLIF(p_payload->>'on_behalf_name',''), NULLIF(p_payload->>'on_behalf_code',''),
    v_endorser, v_student,
    COALESCE(NULLIF(p_payload->>'booking_type',''),'class'),
    NULLIF(p_payload->>'course_code',''), NULLIF(p_payload->>'course_name',''),
    NULLIF(p_payload->>'student_group',''), p_payload->>'purpose',
    NULLIF(p_payload->>'attendee_count','')::int,
    NULLIF(p_payload->>'need_resources',''), NULLIF(p_payload->>'note',''),
    v_start, v_end, v_status, v_wf, v_step, p_actor, p_actor
  ) RETURNING id INTO v_id;

  PERFORM fn_build_approval_steps('room_booking', v_id, v_wf, v_room.owner_id, v_endorser);

  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
  VALUES (v_id, NULL, v_status, p_actor, 'สร้างคำขอ');

  PERFORM fn_notify_approvers('room_booking', v_id, 1,
    'มีคำขอจองห้องรอพิจารณา',
    v_no || ' · ' || v_room.code || ' · ' || to_char(v_start AT TIME ZONE 'Asia/Bangkok','DD/MM HH24:MI'));

  RETURN jsonb_build_object('id', v_id, 'booking_no', v_no, 'status', v_status);
END;
$$;

-- 10.5 อาจารย์รับรองคำขอของนักศึกษา
CREATE OR REPLACE FUNCTION fn_endorse_booking(p_booking_id uuid, p_actor uuid, p_comment text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE b room_bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM room_bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบคำขอ' USING ERRCODE='22000'; END IF;
  IF b.status <> 'pending_endorsement' THEN
    RAISE EXCEPTION 'คำขอนี้ไม่ได้อยู่ในสถานะรออาจารย์รับรอง' USING ERRCODE='22000';
  END IF;
  IF b.endorser_id IS DISTINCT FROM p_actor THEN
    RAISE EXCEPTION 'ท่านไม่ใช่อาจารย์ผู้รับรองของคำขอนี้' USING ERRCODE='42501';
  END IF;

  UPDATE booking_approvals
     SET decision='approved', decided_by=p_actor, decided_at=now(), comment=p_comment
   WHERE booking_id=p_booking_id AND step_no=1;

  UPDATE room_bookings
     SET endorsed_at=now(), status='pending_approval', current_step=2, updated_by=p_actor
   WHERE id=p_booking_id;

  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
  VALUES (p_booking_id, b.status, 'pending_approval', p_actor, COALESCE(p_comment,'อาจารย์รับรองคำขอ'));

  PERFORM fn_notify_approvers('room_booking', p_booking_id, 2,
    'มีคำขอจองห้องรอพิจารณา', b.booking_no);

  RETURN jsonb_build_object('id', p_booking_id, 'status', 'pending_approval');
END;
$$;

-- 10.6 ตัดสินผลการอนุมัติจองห้อง (approve / reject / return)
CREATE OR REPLACE FUNCTION fn_decide_booking(
  p_booking_id uuid,
  p_actor      uuid,
  p_decision   text,              -- 'approved' | 'rejected' | 'returned'
  p_comment    text DEFAULT NULL,
  p_is_admin   boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  b          room_bookings%ROWTYPE;
  a          booking_approvals%ROWTYPE;
  v_next     int;
  v_status   text;
  v_has_next boolean;
BEGIN
  IF p_decision NOT IN ('approved','rejected','returned') THEN
    RAISE EXCEPTION 'ผลการพิจารณาไม่ถูกต้อง' USING ERRCODE='22000';
  END IF;

  SELECT * INTO b FROM room_bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบคำขอ' USING ERRCODE='22000'; END IF;
  IF b.status NOT IN ('pending_approval','partially_approved') THEN
    RAISE EXCEPTION 'คำขอนี้ไม่อยู่ในสถานะที่พิจารณาได้ (สถานะปัจจุบัน: %)', b.status USING ERRCODE='22000';
  END IF;

  SELECT * INTO a FROM booking_approvals
  WHERE booking_id = p_booking_id AND step_no = b.current_step FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบขั้นตอนการอนุมัติปัจจุบัน' USING ERRCODE='22000'; END IF;
  IF a.decision <> 'pending' THEN
    RAISE EXCEPTION 'ขั้นตอนนี้ถูกพิจารณาไปแล้ว' USING ERRCODE='22000';
  END IF;

  -- ตรวจสิทธิ์ซ้ำที่ฐานข้อมูล (ชั้นหลังจาก GAS) : ห้ามอนุมัติแทนผู้อื่น
  IF NOT p_is_admin THEN
    IF a.expected_user_id IS NOT NULL AND a.expected_user_id <> p_actor THEN
      RAISE EXCEPTION 'ท่านไม่ใช่ผู้มีอำนาจอนุมัติในขั้นตอนนี้' USING ERRCODE='42501';
    END IF;
    IF a.expected_user_id IS NULL AND a.expected_role_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id=p_actor AND role_id=a.expected_role_id) THEN
      RAISE EXCEPTION 'ท่านไม่มีบทบาทที่อนุมัติขั้นตอนนี้ได้' USING ERRCODE='42501';
    END IF;
  END IF;

  UPDATE booking_approvals
     SET decision=p_decision, decided_by=p_actor, decided_at=now(), comment=p_comment
   WHERE id = a.id;

  IF p_decision = 'rejected' THEN
    v_status := 'rejected';
  ELSIF p_decision = 'returned' THEN
    v_status := 'returned';
  ELSE
    SELECT EXISTS(
      SELECT 1 FROM booking_approvals
      WHERE booking_id=p_booking_id AND step_no > b.current_step
    ) INTO v_has_next;

    IF v_has_next THEN
      v_next   := b.current_step + 1;
      v_status := 'partially_approved';
    ELSE
      v_status := 'approved';
    END IF;
  END IF;

  BEGIN
    UPDATE room_bookings
       SET status = v_status,
           current_step = COALESCE(v_next, current_step),
           decided_at = CASE WHEN v_status IN ('approved','rejected') THEN now() ELSE decided_at END,
           updated_by = p_actor
     WHERE id = p_booking_id;
  EXCEPTION WHEN exclusion_violation THEN
    -- มีคำขออื่นถูกอนุมัติไปก่อนในช่วงเวลาเดียวกัน (race condition)
    RAISE EXCEPTION 'ไม่สามารถอนุมัติได้ เนื่องจากมีการจองอื่นที่อนุมัติแล้วทับซ้อนช่วงเวลานี้'
      USING ERRCODE = '22000';
  END;

  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
  VALUES (p_booking_id, b.status, v_status, p_actor, p_comment);

  IF v_status = 'partially_approved' THEN
    PERFORM fn_notify_approvers('room_booking', p_booking_id, v_next,
      'มีคำขอจองห้องรอพิจารณา', b.booking_no);
  ELSE
    INSERT INTO notifications (user_id, type, title, body, link_page, link_id, severity)
    VALUES (b.requester_id, 'approval_result',
            CASE v_status WHEN 'approved' THEN 'คำขอจองห้องได้รับอนุมัติ'
                          WHEN 'rejected' THEN 'คำขอจองห้องไม่ได้รับอนุมัติ'
                          ELSE 'คำขอจองห้องถูกส่งกลับแก้ไข' END,
            b.booking_no || COALESCE(' · ' || p_comment, ''), 'my_bookings', p_booking_id,
            CASE WHEN v_status='approved' THEN 'info' ELSE 'warning' END);
  END IF;

  RETURN jsonb_build_object('id', p_booking_id, 'status', v_status, 'current_step', COALESCE(v_next, b.current_step));
END;
$$;

-- 10.7 ยกเลิกคำขอจองห้อง
CREATE OR REPLACE FUNCTION fn_cancel_booking(p_booking_id uuid, p_actor uuid, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE b room_bookings%ROWTYPE;
BEGIN
  SELECT * INTO b FROM room_bookings WHERE id=p_booking_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบคำขอ' USING ERRCODE='22000'; END IF;
  IF b.status IN ('cancelled','completed','rejected') THEN
    RAISE EXCEPTION 'คำขอนี้ยกเลิกไม่ได้ (สถานะ: %)', b.status USING ERRCODE='22000';
  END IF;

  UPDATE room_bookings SET status='cancelled', cancel_reason=p_reason, updated_by=p_actor
   WHERE id=p_booking_id;
  INSERT INTO booking_status_history (booking_id, from_status, to_status, actor_id, note)
  VALUES (p_booking_id, b.status, 'cancelled', p_actor, p_reason);

  RETURN jsonb_build_object('id', p_booking_id, 'status','cancelled');
END;
$$;

-- 10.8 สร้างคำขอยืมอุปกรณ์ (หลายรายการในคำขอเดียว)
CREATE OR REPLACE FUNCTION fn_create_borrow_request(p_actor uuid, p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  v_id      uuid;
  v_no      text;
  v_wf      uuid;
  v_student boolean := COALESCE((p_payload->>'is_student_req')::boolean, false);
  v_endorser uuid   := NULLIF(p_payload->>'endorser_id','')::uuid;
  v_pickup  timestamptz := (p_payload->>'pickup_at')::timestamptz;
  v_due     timestamptz := (p_payload->>'due_at')::timestamptz;
  v_status  text;
  it        jsonb;
  v_eq      equipment%ROWTYPE;
  v_qty     int;
  v_items   int := 0;
BEGIN
  IF v_due <= v_pickup THEN
    RAISE EXCEPTION 'วันกำหนดคืนต้องหลังวันรับอุปกรณ์' USING ERRCODE='22000';
  END IF;
  IF jsonb_array_length(COALESCE(p_payload->'items','[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'กรุณาเลือกอุปกรณ์อย่างน้อย 1 รายการ' USING ERRCODE='22000';
  END IF;
  IF v_student AND v_endorser IS NULL THEN
    RAISE EXCEPTION 'คำขอของนักศึกษาต้องระบุอาจารย์ผู้รับรอง' USING ERRCODE='22000';
  END IF;

  SELECT id INTO v_wf FROM approval_workflows
  WHERE target_type='borrow_request' AND is_active
    AND applies_to = CASE WHEN v_student THEN 'student' ELSE 'staff' END
  ORDER BY is_default DESC LIMIT 1;
  IF v_wf IS NULL THEN
    RAISE EXCEPTION 'ยังไม่ได้ตั้งค่าลำดับการอนุมัติสำหรับการยืมอุปกรณ์' USING ERRCODE='22000';
  END IF;

  v_status := CASE WHEN v_student THEN 'pending_endorsement' ELSE 'pending_approval' END;
  v_no := fn_next_doc_no('BR');

  INSERT INTO borrow_requests (
    request_no, requester_id, on_behalf_name, on_behalf_code, endorser_id, is_student_req,
    department, course_code, activity, purpose, use_location, note,
    pickup_at, due_at, status, workflow_id, current_step, created_by, updated_by
  ) VALUES (
    v_no, p_actor,
    NULLIF(p_payload->>'on_behalf_name',''), NULLIF(p_payload->>'on_behalf_code',''),
    v_endorser, v_student,
    NULLIF(p_payload->>'department',''), NULLIF(p_payload->>'course_code',''),
    NULLIF(p_payload->>'activity',''), p_payload->>'purpose',
    NULLIF(p_payload->>'use_location',''), NULLIF(p_payload->>'note',''),
    v_pickup, v_due, v_status, v_wf, 1, p_actor, p_actor
  ) RETURNING id INTO v_id;

  FOR it IN SELECT * FROM jsonb_array_elements(p_payload->'items') LOOP
    v_qty := (it->>'qty')::int;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'จำนวนที่ขอยืมต้องมากกว่า 0' USING ERRCODE='22000';
    END IF;

    SELECT * INTO v_eq FROM equipment WHERE id = (it->>'equipment_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบอุปกรณ์ที่ระบุ' USING ERRCODE='22000'; END IF;
    IF NOT v_eq.is_active OR NOT v_eq.is_lendable THEN
      RAISE EXCEPTION 'อุปกรณ์ % ไม่เปิดให้ยืม', v_eq.code USING ERRCODE='22000';
    END IF;
    IF v_qty > v_eq.qty_available THEN
      RAISE EXCEPTION 'อุปกรณ์ % คงเหลือ % % ไม่พอกับที่ขอ %',
        v_eq.code, v_eq.qty_available, v_eq.unit, v_qty USING ERRCODE='22000';
    END IF;
    IF v_eq.max_borrow_days IS NOT NULL
       AND (v_due::date - v_pickup::date) > v_eq.max_borrow_days THEN
      RAISE EXCEPTION 'อุปกรณ์ % ยืมได้ไม่เกิน % วัน', v_eq.code, v_eq.max_borrow_days
        USING ERRCODE='22000';
    END IF;

    INSERT INTO borrow_request_items (request_id, equipment_id, qty_requested, note)
    VALUES (v_id, v_eq.id, v_qty, NULLIF(it->>'note',''));
    v_items := v_items + 1;
  END LOOP;

  PERFORM fn_build_approval_steps('borrow_request', v_id, v_wf, NULL, v_endorser);

  PERFORM fn_notify_approvers('borrow_request', v_id, 1,
    'มีคำขอยืมอุปกรณ์รอพิจารณา', v_no || ' · ' || v_items::text || ' รายการ');

  RETURN jsonb_build_object('id', v_id, 'request_no', v_no, 'status', v_status, 'items', v_items);
END;
$$;

-- 10.9 ตัดสินผลการอนุมัติยืมอุปกรณ์
CREATE OR REPLACE FUNCTION fn_decide_borrow(
  p_request_id uuid,
  p_actor      uuid,
  p_decision   text,
  p_comment    text DEFAULT NULL,
  p_is_admin   boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  r          borrow_requests%ROWTYPE;
  a          borrow_approvals%ROWTYPE;
  v_next     int;
  v_status   text;
  v_has_next boolean;
BEGIN
  IF p_decision NOT IN ('approved','rejected','returned') THEN
    RAISE EXCEPTION 'ผลการพิจารณาไม่ถูกต้อง' USING ERRCODE='22000';
  END IF;

  SELECT * INTO r FROM borrow_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบคำขอ' USING ERRCODE='22000'; END IF;
  IF r.status NOT IN ('pending_approval') THEN
    RAISE EXCEPTION 'คำขอนี้ไม่อยู่ในสถานะที่พิจารณาได้ (สถานะ: %)', r.status USING ERRCODE='22000';
  END IF;

  SELECT * INTO a FROM borrow_approvals
  WHERE request_id=p_request_id AND step_no=r.current_step FOR UPDATE;
  IF NOT FOUND OR a.decision <> 'pending' THEN
    RAISE EXCEPTION 'ไม่พบขั้นตอนที่รอพิจารณา' USING ERRCODE='22000';
  END IF;

  IF NOT p_is_admin THEN
    IF a.expected_user_id IS NOT NULL AND a.expected_user_id <> p_actor THEN
      RAISE EXCEPTION 'ท่านไม่ใช่ผู้มีอำนาจอนุมัติในขั้นตอนนี้' USING ERRCODE='42501';
    END IF;
    IF a.expected_user_id IS NULL AND a.expected_role_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM user_roles WHERE user_id=p_actor AND role_id=a.expected_role_id) THEN
      RAISE EXCEPTION 'ท่านไม่มีบทบาทที่อนุมัติขั้นตอนนี้ได้' USING ERRCODE='42501';
    END IF;
  END IF;

  UPDATE borrow_approvals
     SET decision=p_decision, decided_by=p_actor, decided_at=now(), comment=p_comment
   WHERE id=a.id;

  IF p_decision='rejected' THEN
    v_status := 'rejected';
  ELSIF p_decision='returned' THEN
    v_status := 'draft';
  ELSE
    SELECT EXISTS(SELECT 1 FROM borrow_approvals
                  WHERE request_id=p_request_id AND step_no > r.current_step) INTO v_has_next;
    IF v_has_next THEN
      v_next := r.current_step + 1; v_status := 'pending_approval';
    ELSE
      v_status := 'approved';
      -- อนุมัติจำนวนเท่าที่ขอ (เจ้าหน้าที่ปรับได้ตอนจ่ายจริง)
      UPDATE borrow_request_items SET qty_approved = qty_requested WHERE request_id=p_request_id;
    END IF;
  END IF;

  UPDATE borrow_requests
     SET status=v_status,
         current_step=COALESCE(v_next, current_step),
         decided_at = CASE WHEN v_status IN ('approved','rejected') THEN now() ELSE decided_at END,
         updated_by=p_actor
   WHERE id=p_request_id;

  IF v_status='pending_approval' AND v_next IS NOT NULL THEN
    PERFORM fn_notify_approvers('borrow_request', p_request_id, v_next,
      'มีคำขอยืมอุปกรณ์รอพิจารณา', r.request_no);
  ELSE
    INSERT INTO notifications (user_id, type, title, body, link_page, link_id, severity)
    VALUES (r.requester_id, 'approval_result',
      CASE v_status WHEN 'approved' THEN 'คำขอยืมอุปกรณ์ได้รับอนุมัติ'
                    WHEN 'rejected' THEN 'คำขอยืมอุปกรณ์ไม่ได้รับอนุมัติ'
                    ELSE 'คำขอยืมอุปกรณ์ถูกส่งกลับแก้ไข' END,
      r.request_no || COALESCE(' · ' || p_comment,''), 'my_borrows', p_request_id,
      CASE WHEN v_status='approved' THEN 'info' ELSE 'warning' END);
  END IF;

  RETURN jsonb_build_object('id', p_request_id, 'status', v_status);
END;
$$;

-- 10.10 จ่ายอุปกรณ์ (ตัดสต็อกแบบ atomic กันจ่ายซ้ำ/ติดลบ)
-- p_items = [{"item_id":"...","qty":2,"unit_ids":["..."],"condition":"good","note":""}]
CREATE OR REPLACE FUNCTION fn_issue_equipment(p_request_id uuid, p_actor uuid, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  r        borrow_requests%ROWTYPE;
  it       jsonb;
  v_item   borrow_request_items%ROWTYPE;
  v_eq     equipment%ROWTYPE;
  v_qty    int;
  v_total  int := 0;
  u        jsonb;
BEGIN
  SELECT * INTO r FROM borrow_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบคำขอยืม' USING ERRCODE='22000'; END IF;
  IF r.status NOT IN ('approved','ready_for_pickup','borrowed','partially_returned') THEN
    RAISE EXCEPTION 'คำขอนี้ยังจ่ายอุปกรณ์ไม่ได้ (สถานะ: %)', r.status USING ERRCODE='22000';
  END IF;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := (it->>'qty')::int;
    CONTINUE WHEN v_qty IS NULL OR v_qty <= 0;

    SELECT * INTO v_item FROM borrow_request_items
      WHERE id=(it->>'item_id')::uuid AND request_id=p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบรายการอุปกรณ์ในคำขอนี้' USING ERRCODE='22000'; END IF;

    IF v_item.qty_issued + v_qty > v_item.qty_approved THEN
      RAISE EXCEPTION 'จ่ายเกินจำนวนที่อนุมัติ (อนุมัติ % จ่ายแล้ว %)',
        v_item.qty_approved, v_item.qty_issued USING ERRCODE='22000';
    END IF;

    -- ล็อกแถวอุปกรณ์เพื่อกันการตัดสต็อกพร้อมกัน
    SELECT * INTO v_eq FROM equipment WHERE id=v_item.equipment_id FOR UPDATE;
    IF v_eq.qty_available < v_qty THEN
      RAISE EXCEPTION 'อุปกรณ์ % คงเหลือ % ไม่พอจ่าย %', v_eq.code, v_eq.qty_available, v_qty
        USING ERRCODE='22000';
    END IF;

    UPDATE equipment
       SET qty_available = qty_available - v_qty,
           qty_borrowed  = qty_borrowed  + v_qty,
           updated_by    = p_actor
     WHERE id = v_eq.id;

    UPDATE borrow_request_items SET qty_issued = qty_issued + v_qty WHERE id = v_item.id;

    INSERT INTO borrow_transactions
      (request_id, item_id, equipment_id, txn_type, qty, condition, actor_id, counterpart_id, note)
    VALUES (p_request_id, v_item.id, v_eq.id, 'issue', v_qty,
            COALESCE(NULLIF(it->>'condition',''),'good'), p_actor, r.requester_id, NULLIF(it->>'note',''));

    INSERT INTO equipment_condition_logs (equipment_id, item_id, phase, condition, qty, detail, actor_id)
    VALUES (v_eq.id, v_item.id, 'before_issue',
            COALESCE(NULLIF(it->>'condition',''),'good'), v_qty, NULLIF(it->>'note',''), p_actor);

    -- อุปกรณ์รายชิ้น
    IF v_eq.track_mode = 'serial' THEN
      FOR u IN SELECT * FROM jsonb_array_elements(COALESCE(it->'unit_ids','[]'::jsonb)) LOOP
        UPDATE equipment_units SET status='borrowed'
          WHERE id = (u #>> '{}')::uuid AND equipment_id = v_eq.id AND status='available';
        IF NOT FOUND THEN
          RAISE EXCEPTION 'อุปกรณ์รายชิ้นที่เลือกไม่พร้อมจ่าย' USING ERRCODE='22000';
        END IF;
        INSERT INTO borrow_item_units (item_id, unit_id, issued_at)
        VALUES (v_item.id, (u #>> '{}')::uuid, now());
      END LOOP;
    END IF;

    v_total := v_total + v_qty;
  END LOOP;

  IF v_total = 0 THEN
    RAISE EXCEPTION 'ไม่มีรายการที่จ่าย' USING ERRCODE='22000';
  END IF;

  UPDATE borrow_requests SET status='borrowed', updated_by=p_actor WHERE id=p_request_id;

  INSERT INTO notifications (user_id, type, title, body, link_page, link_id)
  VALUES (r.requester_id, 'equipment_issue', 'รับอุปกรณ์เรียบร้อย',
          r.request_no || ' · กำหนดคืน ' ||
          to_char(r.due_at AT TIME ZONE 'Asia/Bangkok','DD/MM/YYYY HH24:MI'),
          'my_borrows', p_request_id);

  RETURN jsonb_build_object('id', p_request_id, 'issued', v_total, 'status','borrowed');
END;
$$;

-- 10.11 รับคืนอุปกรณ์ (รองรับคืนบางส่วน / ชำรุด / สูญหาย)
-- p_items = [{"item_id":"...","qty_good":2,"qty_damaged":0,"qty_lost":0,"note":"","unit_ids":[...]}]
CREATE OR REPLACE FUNCTION fn_return_equipment(p_request_id uuid, p_actor uuid, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  r         borrow_requests%ROWTYPE;
  it        jsonb;
  v_item    borrow_request_items%ROWTYPE;
  v_eq      equipment%ROWTYPE;
  g int; d int; l int; tot int;
  v_outstanding int;
  v_status  text;
  u         jsonb;
BEGIN
  SELECT * INTO r FROM borrow_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบคำขอยืม' USING ERRCODE='22000'; END IF;
  IF r.status NOT IN ('borrowed','partially_returned','overdue') THEN
    RAISE EXCEPTION 'คำขอนี้ยังรับคืนไม่ได้ (สถานะ: %)', r.status USING ERRCODE='22000';
  END IF;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    g := COALESCE((it->>'qty_good')::int, 0);
    d := COALESCE((it->>'qty_damaged')::int, 0);
    l := COALESCE((it->>'qty_lost')::int, 0);
    tot := g + d + l;
    CONTINUE WHEN tot <= 0;
    IF g < 0 OR d < 0 OR l < 0 THEN
      RAISE EXCEPTION 'จำนวนที่คืนต้องไม่ติดลบ' USING ERRCODE='22000';
    END IF;

    SELECT * INTO v_item FROM borrow_request_items
      WHERE id=(it->>'item_id')::uuid AND request_id=p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบรายการอุปกรณ์ในคำขอนี้' USING ERRCODE='22000'; END IF;

    IF v_item.qty_returned + v_item.qty_damaged + v_item.qty_lost + tot > v_item.qty_issued THEN
      RAISE EXCEPTION 'คืนเกินจำนวนที่จ่ายไป (จ่าย % คืนแล้ว %)',
        v_item.qty_issued, v_item.qty_returned + v_item.qty_damaged + v_item.qty_lost
        USING ERRCODE='22000';
    END IF;

    SELECT * INTO v_eq FROM equipment WHERE id=v_item.equipment_id FOR UPDATE;

    UPDATE equipment
       SET qty_borrowed  = qty_borrowed - tot,
           qty_available = qty_available + g,
           qty_damaged   = qty_damaged + d,
           qty_lost      = qty_lost + l,
           qty_total     = qty_total - l,     -- ของหายถือว่าออกจากทะเบียน
           updated_by    = p_actor
     WHERE id = v_eq.id;

    UPDATE borrow_request_items
       SET qty_returned = qty_returned + g,
           qty_damaged  = qty_damaged  + d,
           qty_lost     = qty_lost     + l
     WHERE id = v_item.id;

    IF g > 0 THEN
      INSERT INTO borrow_transactions (request_id,item_id,equipment_id,txn_type,qty,condition,actor_id,counterpart_id,note)
      VALUES (p_request_id, v_item.id, v_eq.id, 'return', g,
              COALESCE(NULLIF(it->>'condition',''),'good'), p_actor, r.requester_id, NULLIF(it->>'note',''));
    END IF;
    IF d > 0 THEN
      INSERT INTO borrow_transactions (request_id,item_id,equipment_id,txn_type,qty,condition,actor_id,counterpart_id,note)
      VALUES (p_request_id, v_item.id, v_eq.id, 'damage', d, 'broken', p_actor, r.requester_id, NULLIF(it->>'note',''));
    END IF;
    IF l > 0 THEN
      INSERT INTO borrow_transactions (request_id,item_id,equipment_id,txn_type,qty,condition,actor_id,counterpart_id,note)
      VALUES (p_request_id, v_item.id, v_eq.id, 'lost', l, 'lost', p_actor, r.requester_id, NULLIF(it->>'note',''));
    END IF;

    INSERT INTO equipment_condition_logs (equipment_id, item_id, phase, condition, qty, detail, actor_id)
    VALUES (v_eq.id, v_item.id, 'on_return',
            CASE WHEN l>0 THEN 'lost' WHEN d>0 THEN 'broken'
                 ELSE COALESCE(NULLIF(it->>'condition',''),'good') END,
            tot, NULLIF(it->>'note',''), p_actor);

    IF v_eq.track_mode='serial' THEN
      FOR u IN SELECT * FROM jsonb_array_elements(COALESCE(it->'unit_ids','[]'::jsonb)) LOOP
        UPDATE borrow_item_units
           SET returned_at=now(),
               return_condition = CASE WHEN l>0 THEN 'lost' WHEN d>0 THEN 'broken' ELSE 'good' END
         WHERE item_id=v_item.id AND unit_id=(u #>> '{}')::uuid AND returned_at IS NULL;
        UPDATE equipment_units
           SET status = CASE WHEN l>0 THEN 'lost' WHEN d>0 THEN 'damaged' ELSE 'available' END
         WHERE id=(u #>> '{}')::uuid;
      END LOOP;
    END IF;
  END LOOP;

  SELECT COALESCE(SUM(qty_issued - qty_returned - qty_damaged - qty_lost),0)
    INTO v_outstanding
  FROM borrow_request_items WHERE request_id=p_request_id;

  IF v_outstanding <= 0 THEN
    v_status := 'returned';
    UPDATE borrow_requests SET status=v_status, returned_at=now(), updated_by=p_actor WHERE id=p_request_id;
  ELSE
    v_status := 'partially_returned';
    UPDATE borrow_requests SET status=v_status, updated_by=p_actor WHERE id=p_request_id;
  END IF;

  RETURN jsonb_build_object('id', p_request_id, 'status', v_status, 'outstanding', v_outstanding);
END;
$$;

-- 10.12 ทำเครื่องหมายรายการเกินกำหนดคืน (เรียกจาก GAS Time-driven Trigger รายวัน)
CREATE OR REPLACE FUNCTION fn_mark_overdue()
RETURNS int
LANGUAGE plpgsql
AS $$
DECLARE v_cnt int;
BEGIN
  WITH upd AS (
    UPDATE borrow_requests
       SET status='overdue'
     WHERE status IN ('borrowed','partially_returned')
       AND due_at < now()
    RETURNING id, requester_id, request_no
  )
  INSERT INTO notifications (user_id, type, title, body, link_page, link_id, severity)
  SELECT requester_id, 'borrow_overdue', 'อุปกรณ์เกินกำหนดคืน',
         request_no || ' เกินกำหนดคืนแล้ว กรุณาติดต่อเจ้าหน้าที่', 'my_borrows', id, 'critical'
  FROM upd;

  GET DIAGNOSTICS v_cnt = ROW_COUNT;

  -- แจ้งเตือนล่วงหน้า 1 วันสำหรับรายการที่ใกล้ครบกำหนด (กันซ้ำรายวัน)
  INSERT INTO notifications (user_id, type, title, body, link_page, link_id, severity)
  SELECT b.requester_id, 'borrow_due_soon', 'ใกล้ครบกำหนดคืนอุปกรณ์',
         b.request_no || ' กำหนดคืน ' ||
         to_char(b.due_at AT TIME ZONE 'Asia/Bangkok','DD/MM/YYYY HH24:MI'),
         'my_borrows', b.id, 'warning'
  FROM borrow_requests b
  WHERE b.status IN ('borrowed','partially_returned')
    AND b.due_at BETWEEN now() AND now() + interval '24 hours'
    AND NOT EXISTS (
      SELECT 1 FROM notifications n
      WHERE n.link_id = b.id AND n.type='borrow_due_soon'
        AND n.created_at > now() - interval '20 hours');

  -- ปิดรายการจองที่ผ่านพ้นเวลาแล้ว
  UPDATE room_bookings SET status='completed'
   WHERE status IN ('approved','in_use') AND end_at < now();

  RETURN v_cnt;
END;
$$;

-- 10.13 ข้อมูล Dashboard ทั้งหมดใน RPC เดียว (ลดจำนวน UrlFetch จาก GAS)
CREATE OR REPLACE FUNCTION fn_dashboard_summary(p_user_id uuid, p_is_admin boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_today_start timestamptz := (date_trunc('day', now() AT TIME ZONE 'Asia/Bangkok')) AT TIME ZONE 'Asia/Bangkok';
  v_today_end   timestamptz := v_today_start + interval '1 day';
  v_result jsonb;
BEGIN
  SELECT jsonb_build_object(

    'rooms', (
      SELECT jsonb_build_object(
        'total',       count(*),
        'available',   count(*) FILTER (WHERE status='available'),
        'maintenance', count(*) FILTER (WHERE status='maintenance'),
        'closed',      count(*) FILTER (WHERE status='closed'),
        'in_use',      (SELECT count(DISTINCT room_id) FROM room_bookings
                         WHERE status IN ('approved','in_use')
                           AND now() BETWEEN start_at AND end_at)
      ) FROM rooms WHERE is_active),

    'bookings', (
      SELECT jsonb_build_object(
        'today',   count(*) FILTER (WHERE start_at >= v_today_start AND start_at < v_today_end),
        'pending', count(*) FILTER (WHERE status IN ('pending_approval','partially_approved','pending_endorsement')),
        'approved_month', count(*) FILTER (
            WHERE status IN ('approved','in_use','completed')
              AND start_at >= date_trunc('month', now()))
      ) FROM room_bookings),

    'equipment', (
      SELECT jsonb_build_object(
        'total',     COALESCE(sum(qty_total),0),
        'available', COALESCE(sum(qty_available),0),
        'borrowed',  COALESCE(sum(qty_borrowed),0),
        'damaged',   COALESCE(sum(qty_damaged),0),
        'repair',    COALESCE(sum(qty_repair),0),
        'lost',      COALESCE(sum(qty_lost),0),
        'items',     count(*)
      ) FROM equipment WHERE is_active),

    'borrow', (
      SELECT jsonb_build_object(
        'active',   count(*) FILTER (WHERE status IN ('borrowed','partially_returned')),
        'overdue',  count(*) FILTER (WHERE status='overdue'),
        'due_soon', count(*) FILTER (WHERE status IN ('borrowed','partially_returned')
                                       AND due_at BETWEEN now() AND now() + interval '3 days'),
        'pending',  count(*) FILTER (WHERE status IN ('pending_approval','pending_endorsement'))
      ) FROM borrow_requests),

    -- งานที่รอ "ผู้ใช้คนนี้" พิจารณา
    'my_tasks', (
      SELECT jsonb_build_object(
        'booking_approvals', (
          SELECT count(*) FROM booking_approvals ba
          JOIN room_bookings b ON b.id = ba.booking_id
          WHERE ba.decision='pending' AND b.current_step = ba.step_no
            AND b.status IN ('pending_approval','partially_approved','pending_endorsement')
            AND ( ba.expected_user_id = p_user_id
               OR (ba.expected_user_id IS NULL AND ba.expected_role_id IN
                   (SELECT role_id FROM user_roles WHERE user_id=p_user_id)) )),
        'borrow_approvals', (
          SELECT count(*) FROM borrow_approvals ra
          JOIN borrow_requests r ON r.id = ra.request_id
          WHERE ra.decision='pending' AND r.current_step = ra.step_no
            AND r.status='pending_approval'
            AND ( ra.expected_user_id = p_user_id
               OR (ra.expected_user_id IS NULL AND ra.expected_role_id IN
                   (SELECT role_id FROM user_roles WHERE user_id=p_user_id)) )),
        'unread_notifications', (
          SELECT count(*) FROM notifications WHERE user_id=p_user_id AND NOT is_read)
      )),

    -- สถิติ 6 เดือนย้อนหลัง
    'monthly', (
      SELECT COALESCE(jsonb_agg(x ORDER BY x->>'ym'), '[]'::jsonb) FROM (
        SELECT jsonb_build_object(
          'ym',     to_char(m.mon,'YYYY-MM'),
          'month',  EXTRACT(MONTH FROM m.mon)::int,
          'year_be', EXTRACT(YEAR FROM m.mon)::int + 543,
          'bookings', (SELECT count(*) FROM room_bookings b
                        WHERE b.start_at >= m.mon AND b.start_at < m.mon + interval '1 month'
                          AND b.status IN ('approved','in_use','completed')),
          'borrows',  (SELECT count(*) FROM borrow_requests r
                        WHERE r.pickup_at >= m.mon AND r.pickup_at < m.mon + interval '1 month'
                          AND r.status NOT IN ('draft','rejected','cancelled'))
        ) AS x
        FROM generate_series(date_trunc('month', now()) - interval '5 months',
                             date_trunc('month', now()), interval '1 month') AS m(mon)
      ) s),

    -- ตารางวันนี้
    'today_bookings', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', b.id, 'booking_no', b.booking_no,
        'room_code', rm.code, 'room_name', rm.name,
        'start_at', b.start_at, 'end_at', b.end_at,
        'purpose', b.purpose, 'status', b.status,
        'requester', pr.full_name
      ) ORDER BY b.start_at), '[]'::jsonb)
      FROM room_bookings b
      JOIN rooms rm ON rm.id=b.room_id
      JOIN profiles pr ON pr.id=b.requester_id
      WHERE b.start_at >= v_today_start AND b.start_at < v_today_end
        AND b.status IN ('approved','in_use','completed')),

    -- รายการเกินกำหนด/ใกล้ครบกำหนด
    'overdue_list', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', r.id, 'request_no', r.request_no, 'due_at', r.due_at,
        'requester', pr.full_name, 'status', r.status,
        'days_late', GREATEST(0, (now()::date - r.due_at::date)),
        'items', (SELECT count(*) FROM borrow_request_items i WHERE i.request_id=r.id)
      ) ORDER BY r.due_at), '[]'::jsonb)
      FROM borrow_requests r JOIN profiles pr ON pr.id=r.requester_id
      WHERE r.status IN ('overdue','borrowed','partially_returned')
        AND r.due_at < now() + interval '3 days'),

    -- อัตราการใช้ห้อง 30 วัน
    'utilization', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'room_code', rm.code, 'room_name', rm.name,
        'hours', ROUND(COALESCE(u.hrs,0)::numeric, 1),
        'capacity_hours', ROUND(cap.h::numeric, 1),
        'pct', CASE WHEN cap.h > 0
                    THEN LEAST(100, ROUND((COALESCE(u.hrs,0) / cap.h * 100)::numeric, 1))
                    ELSE 0 END
      ) ORDER BY COALESCE(u.hrs,0) DESC), '[]'::jsonb)
      FROM rooms rm
      CROSS JOIN LATERAL (
        SELECT EXTRACT(EPOCH FROM (rm.close_time - rm.open_time))/3600 * 22 AS h
      ) cap
      LEFT JOIN LATERAL (
        SELECT SUM(EXTRACT(EPOCH FROM (b.end_at - b.start_at))/3600) AS hrs
        FROM room_bookings b
        WHERE b.room_id = rm.id
          AND b.status IN ('approved','in_use','completed')
          AND b.start_at >= now() - interval '30 days'
      ) u ON true
      WHERE rm.is_active AND rm.is_bookable),

    'recent_activity', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'action', a.action, 'summary', a.summary,
        'actor', COALESCE(p.full_name, a.actor_email), 'at', a.created_at
      ) ORDER BY a.created_at DESC), '[]'::jsonb)
      FROM (SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 12) a
      LEFT JOIN profiles p ON p.id = a.actor_id),

    'generated_at', now()
  ) INTO v_result;

  RETURN v_result;
END;
$$;

-- =============================================================================
-- 11) ROW LEVEL SECURITY
-- -----------------------------------------------------------------------------
-- เปิด RLS ทุกตารางโดย "ไม่สร้าง policy" = ปฏิเสธการเข้าถึงทั้งหมด
-- สภาพนี้ปลอดภัยแบบปิดสนิท แต่ใช้งานไม่ได้ เป็นจุดตั้งต้นที่ถูกต้อง
-- policy จริง 62 ข้อ อยู่ในหัวข้อ 5 ของ BCNB_LABs_security.sql
-- ซึ่งต้องรันต่อจากไฟล์นี้ และตรวจผลด้วย BCNB_LABs_security_test.sql
-- =============================================================================
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables
    WHERE schemaname='public'
      AND tablename IN (
        'roles','permissions','role_permissions','profiles','user_roles','user_permissions',
        'app_sessions','buildings','room_types','rooms','room_resources','room_maintenance',
        'approval_workflows','approval_workflow_steps','room_bookings','booking_participants',
        'booking_approvals','booking_status_history','booking_attachments',
        'equipment_categories','equipment','equipment_units','equipment_maintenance',
        'borrow_requests','borrow_request_items','borrow_item_units','borrow_approvals',
        'borrow_transactions','equipment_condition_logs','notifications','audit_logs',
        'system_settings','document_counters')
  LOOP
    -- ENABLE อย่างเดียว ไม่ใช้ FORCE เพราะ FORCE จะบังคับ RLS กับ owner ของตารางด้วย
    -- ซึ่งอาจทำให้เปิดดูข้อมูลใน Supabase SQL Editor ไม่ได้ในบาง project
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', t);
  END LOOP;
END;
$$;

-- ปิดสิทธิ์ตั้งต้นของ role สาธารณะ
-- หมายเหตุสำคัญ: การ REVOKE จาก anon กับ authenticated "ไม่พอ" สำหรับฟังก์ชัน
-- เพราะ PostgreSQL ให้ EXECUTE แก่ PUBLIC เป็นค่าตั้งต้นของทุกฟังก์ชันที่สร้างใหม่
-- ไฟล์ security จึง REVOKE จาก PUBLIC ด้วย ดูหัวข้อ 3 ของไฟล์นั้น
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

-- =============================================================================
-- 12) SEED DATA
-- -----------------------------------------------------------------------------
-- ข้อมูลตั้งต้นที่จำเป็นต่อการทำงาน (บทบาท สิทธิ์ ลำดับอนุมัติ ค่าระบบ)
-- ส่วนที่เป็น "ตัวอย่าง" มีหมายเหตุกำกับไว้ และลบ/แก้ไขได้ทั้งหมด
-- =============================================================================

-- 12.1 บทบาท ------------------------------------------------------------------
INSERT INTO roles (code, name_th, name_en, is_system, sort_order) VALUES
  ('admin',           'ผู้ดูแลระบบ',              'Administrator',   true,  10),
  ('executive',       'ผู้บริหาร',                 'Executive',       true,  20),
  ('instructor',      'อาจารย์',                   'Instructor',      true,  30),
  ('lab_staff',       'เจ้าหน้าที่ห้องปฏิบัติการ', 'Lab Staff',       true,  40),
  ('equipment_staff', 'เจ้าหน้าที่อุปกรณ์',        'Equipment Staff', true,  50),
  ('student',         'นักศึกษา',                  'Student',         true,  60)
ON CONFLICT (code) DO UPDATE SET name_th=EXCLUDED.name_th, name_en=EXCLUDED.name_en;

-- 12.2 สิทธิ์ ------------------------------------------------------------------
INSERT INTO permissions (code, module, action, name_th) VALUES
  ('dashboard.view',    'dashboard','view',    'ดูแดชบอร์ด'),
  ('room.view',         'room','view',         'ดูข้อมูลห้อง'),
  ('room.create',       'room','create',       'เพิ่มห้อง/อาคาร'),
  ('room.edit',         'room','edit',         'แก้ไขห้อง/อาคาร'),
  ('room.delete',       'room','delete',       'ปิดใช้งานห้อง'),
  ('booking.view',      'booking','view',      'ดูคำขอจองของตนเอง'),
  ('booking.view_all',  'booking','view_all',  'ดูคำขอจองทั้งหมด'),
  ('booking.create',    'booking','create',    'สร้างคำขอจองห้อง'),
  ('booking.edit',      'booking','edit',      'แก้ไขคำขอจองห้อง'),
  ('booking.cancel',    'booking','cancel',    'ยกเลิกคำขอจองห้อง'),
  ('booking.endorse',   'booking','endorse',   'รับรองคำขอของนักศึกษา'),
  ('booking.approve',   'booking','approve',   'อนุมัติคำขอจองห้อง'),
  ('booking.export',    'booking','export',    'ส่งออกข้อมูลการจอง'),
  ('equipment.view',    'equipment','view',    'ดูทะเบียนอุปกรณ์'),
  ('equipment.create',  'equipment','create',  'เพิ่มอุปกรณ์'),
  ('equipment.edit',    'equipment','edit',    'แก้ไขอุปกรณ์'),
  ('equipment.delete',  'equipment','delete',  'ปิดใช้งานอุปกรณ์'),
  ('equipment.import',  'equipment','import',  'นำเข้าอุปกรณ์จาก CSV'),
  ('borrow.view',       'borrow','view',       'ดูคำขอยืมของตนเอง'),
  ('borrow.view_all',   'borrow','view_all',   'ดูคำขอยืมทั้งหมด'),
  ('borrow.create',     'borrow','create',     'สร้างคำขอยืมอุปกรณ์'),
  ('borrow.edit',       'borrow','edit',       'แก้ไขคำขอยืม'),
  ('borrow.cancel',     'borrow','cancel',     'ยกเลิกคำขอยืม'),
  ('borrow.endorse',    'borrow','endorse',    'รับรองคำขอยืมของนักศึกษา'),
  ('borrow.approve',    'borrow','approve',    'อนุมัติคำขอยืม'),
  ('borrow.issue',      'borrow','issue',      'จ่ายอุปกรณ์'),
  ('borrow.return',     'borrow','return',     'รับคืนอุปกรณ์'),
  ('borrow.export',     'borrow','export',     'ส่งออกข้อมูลการยืม'),
  ('report.view',       'report','view',       'ดูรายงาน'),
  ('report.export',     'report','export',     'ส่งออกรายงาน'),
  ('user.view',         'user','view',         'ดูรายชื่อผู้ใช้'),
  ('user.manage',       'user','manage',       'จัดการผู้ใช้และบทบาท'),
  ('setting.manage',    'setting','manage',    'ตั้งค่าระบบ'),
  ('audit.view',        'audit','view',        'ดู Audit Log')
ON CONFLICT (code) DO UPDATE SET name_th=EXCLUDED.name_th;

-- 12.3 ผูกสิทธิ์กับบทบาท --------------------------------------------------------
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p WHERE r.code='admin'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard.view','room.view','booking.view','booking.view_all','booking.approve','booking.export',
  'equipment.view','borrow.view','borrow.view_all','borrow.approve','borrow.export',
  'report.view','report.export'])
WHERE r.code='executive' ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard.view','room.view','booking.view','booking.create','booking.edit','booking.cancel',
  'booking.endorse','equipment.view','borrow.view','borrow.create','borrow.edit','borrow.cancel',
  'borrow.endorse','report.view'])
WHERE r.code='instructor' ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard.view','room.view','room.edit','booking.view','booking.view_all','booking.create',
  'booking.edit','booking.cancel','booking.approve','booking.export','equipment.view',
  'report.view','report.export'])
WHERE r.code='lab_staff' ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard.view','equipment.view','equipment.create','equipment.edit','equipment.delete',
  'equipment.import','borrow.view','borrow.view_all','borrow.approve','borrow.issue',
  'borrow.return','borrow.export','report.view','report.export'])
WHERE r.code='equipment_staff' ON CONFLICT DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = ANY (ARRAY[
  'dashboard.view','room.view','booking.view','booking.create','booking.cancel',
  'equipment.view','borrow.view','borrow.create','borrow.cancel'])
WHERE r.code='student' ON CONFLICT DO NOTHING;

-- 12.4 ประเภทห้อง ---------------------------------------------------------------
INSERT INTO room_types (code, name) VALUES
  ('SIM',       'ห้องปฏิบัติการ Simulation'),
  ('FUND',      'ห้องฝึกปฏิบัติการพยาบาลพื้นฐาน'),
  ('ADULT',     'ห้องฝึกปฏิบัติการผู้ใหญ่/ผู้สูงอายุ'),
  ('MATERNAL',  'ห้องฝึกปฏิบัติการสูติกรรม'),
  ('PEDIATRIC', 'ห้องฝึกปฏิบัติการเด็กและวัยรุ่น'),
  ('COMMUNITY', 'ห้องฝึกปฏิบัติการอนามัยชุมชน'),
  ('OSCE',      'ห้องสอบ OSCE'),
  ('GENERAL',   'ห้องอเนกประสงค์')
ON CONFLICT (code) DO NOTHING;

-- 12.5 หมวดหมู่อุปกรณ์ ----------------------------------------------------------
INSERT INTO equipment_categories (code, name, sort_order) VALUES
  ('MANIKIN',   'หุ่นฝึกปฏิบัติการ',      10),
  ('MONITOR',   'เครื่องมือวัดสัญญาณชีพ', 20),
  ('PROCEDURE', 'ชุดฝึกหัตถการ',          30),
  ('MEDDEVICE', 'เครื่องมือแพทย์',        40),
  ('CONSUME',   'วัสดุสิ้นเปลือง',        50),
  ('AV',        'โสตทัศนูปกรณ์',          60),
  ('FURNITURE', 'ครุภัณฑ์ประจำห้อง',      70),
  ('OTHER',     'อื่น ๆ',                 99)
ON CONFLICT (code) DO NOTHING;

-- 12.6 ลำดับการอนุมัติ ----------------------------------------------------------
INSERT INTO approval_workflows (code, name, target_type, applies_to, is_default, description) VALUES
  ('BK_STAFF',   'จองห้อง – อาจารย์/เจ้าหน้าที่',   'room_booking',    'staff',   true,
   '2 ขั้น: หัวหน้าห้องปฏิบัติการ -> รองผู้อำนวยการฝ่ายวิชาการ'),
  ('BK_STUDENT', 'จองห้อง – นักศึกษา',              'room_booking',    'student', true,
   '3 ขั้น: อาจารย์ผู้รับรอง -> หัวหน้าห้องปฏิบัติการ -> รองผู้อำนวยการฝ่ายวิชาการ'),
  ('BR_STAFF',   'ยืมอุปกรณ์ – อาจารย์/เจ้าหน้าที่','borrow_request',  'staff',   true,
   '1 ขั้น: เจ้าหน้าที่อุปกรณ์'),
  ('BR_STUDENT', 'ยืมอุปกรณ์ – นักศึกษา',           'borrow_request',  'student', true,
   '2 ขั้น: อาจารย์ผู้รับรอง -> เจ้าหน้าที่อุปกรณ์')
ON CONFLICT (code) DO NOTHING;

INSERT INTO approval_workflow_steps (workflow_id, step_no, name, approver_mode, role_id)
SELECT w.id, s.step_no, s.name, s.mode,
       CASE WHEN s.role_code IS NULL THEN NULL ELSE (SELECT id FROM roles WHERE code=s.role_code) END
FROM approval_workflows w
JOIN (VALUES
  ('BK_STAFF',   1, 'หัวหน้าห้องปฏิบัติการ',      'role',    'lab_staff'),
  ('BK_STAFF',   2, 'รองผู้อำนวยการฝ่ายวิชาการ',  'role',    'executive'),
  ('BK_STUDENT', 1, 'อาจารย์ผู้รับรอง',           'advisor', NULL),
  ('BK_STUDENT', 2, 'หัวหน้าห้องปฏิบัติการ',      'role',    'lab_staff'),
  ('BK_STUDENT', 3, 'รองผู้อำนวยการฝ่ายวิชาการ',  'role',    'executive'),
  ('BR_STAFF',   1, 'เจ้าหน้าที่อุปกรณ์',         'role',    'equipment_staff'),
  ('BR_STUDENT', 1, 'อาจารย์ผู้รับรอง',           'advisor', NULL),
  ('BR_STUDENT', 2, 'เจ้าหน้าที่อุปกรณ์',         'role',    'equipment_staff')
) AS s(wf_code, step_no, name, mode, role_code) ON s.wf_code = w.code
ON CONFLICT (workflow_id, step_no) DO NOTHING;

-- 12.7 ค่าตั้งต้นระบบ ------------------------------------------------------------
INSERT INTO system_settings (key, value, description) VALUES
  ('allowed_domains',      '["bcn.ac.th"]'::jsonb,  'โดเมนอีเมลที่อนุญาตให้เข้าระบบ'),
  ('session_hours',        '8'::jsonb,              'อายุ Session ของแอป (ชั่วโมง)'),
  ('student_login_enabled','false'::jsonb,          'เปิด/ปิดการเข้าระบบของนักศึกษา'),
  ('auto_create_profile',  'true'::jsonb,           'สร้าง profile สถานะ pending อัตโนมัติเมื่อผู้ใช้โดเมนที่อนุญาตเข้าครั้งแรก'),
  ('default_borrow_days',  '7'::jsonb,              'จำนวนวันยืมเริ่มต้น'),
  ('org_name',             '"วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ"'::jsonb, 'ชื่อหน่วยงานที่แสดงในระบบ'),
  ('app_name',             '"BCNB-LABs"'::jsonb,    'ชื่อระบบ'),
  ('external_room_system', '"https://app.bcn.ac.th/bcnbroomreservation"'::jsonb,
   'ระบบจองห้องเดิมของวิทยาลัย — ต้องตรวจสอบการจองซ้อนด้วยมือ เพราะไม่มี API เชื่อมต่อ'),
  ('timezone',             '"Asia/Bangkok"'::jsonb, 'เขตเวลาสำหรับการแสดงผล')
ON CONFLICT (key) DO NOTHING;

-- =============================================================================
-- 13) ข้อมูลตัวอย่าง (SAMPLE) — ลบทิ้งได้ทั้งบล็อก
-- -----------------------------------------------------------------------------
-- อาคารและห้องชุดนี้อิงรหัสห้อง LC 401–408 เพื่อให้ทดสอบได้ทันที
-- กรุณาตรวจสอบและแก้ไขให้ตรงกับข้อมูลจริงของวิทยาลัยก่อนใช้งานจริง
-- =============================================================================

INSERT INTO buildings (code, name, description, location, sort_order) VALUES
  ('LC', 'อาคารเรียนและปฏิบัติการ', 'อาคารหลักสำหรับห้องปฏิบัติการพยาบาล (ข้อมูลตัวอย่าง)', 'วพบ.กรุงเทพ', 10)
ON CONFLICT (code) DO NOTHING;

INSERT INTO rooms (code, name, building_id, room_type_id, floor, capacity, status, external_ref, description)
SELECT v.code, v.name, b.id, rt.id, '4', v.cap, 'available', v.code,
       'ข้อมูลตัวอย่าง — แก้ไขให้ตรงกับข้อมูลจริงก่อนเปิดใช้งาน'
FROM (VALUES
  ('LC 401','ห้องปฏิบัติการ Simulation',            'SIM',       24),
  ('LC 402','ห้องฝึกปฏิบัติการพยาบาลพื้นฐาน 1',     'FUND',      48),
  ('LC 403','ห้องฝึกปฏิบัติการพยาบาลพื้นฐาน 2',     'FUND',      48),
  ('LC 404','ห้องฝึกปฏิบัติการผู้ใหญ่และผู้สูงอายุ','ADULT',     40),
  ('LC 405','ห้องฝึกปฏิบัติการเด็กและวัยรุ่น',      'PEDIATRIC', 40),
  ('LC 406','ห้องสอบ OSCE',                         'OSCE',      20),
  ('LC 407','ห้องฝึกปฏิบัติการสูติกรรม',            'MATERNAL',  36),
  ('LC 408','ห้องฝึกปฏิบัติการอนามัยชุมชน',         'COMMUNITY', 36)
) AS v(code, name, type_code, cap)
JOIN buildings b ON b.code='LC'
LEFT JOIN room_types rt ON rt.code = v.type_code
ON CONFLICT (code) DO NOTHING;

-- =============================================================================
-- 14) ผู้ดูแลระบบคนแรก  ***ต้องแก้ไขก่อนรัน***
-- -----------------------------------------------------------------------------
-- เปลี่ยน 'CHANGE-ME@bcn.ac.th' และชื่อด้านล่างเป็นบัญชีจริงของผู้ดูแลระบบ
-- ถ้าไม่แก้ บล็อกนี้จะไม่สร้างผู้ใช้ให้ และจะไม่มีใครเข้าระบบได้
-- =============================================================================
DO $$
DECLARE
  v_email text := lower('CHANGE-ME@bcn.ac.th');   -- <<< แก้ตรงนี้
  v_name  text := 'ผู้ดูแลระบบ BCNB-LABs';          -- <<< และตรงนี้
  v_id    uuid;
BEGIN
  IF v_email = lower('CHANGE-ME@bcn.ac.th') THEN
    RAISE WARNING 'ยังไม่ได้ตั้งค่าอีเมลผู้ดูแลระบบ — ข้ามการสร้างบัญชีผู้ดูแลระบบ (ดูหัวข้อ 14 ในไฟล์ SQL)';
    RETURN;
  END IF;

  INSERT INTO profiles (email, full_name, position, status)
  VALUES (v_email, v_name, 'ผู้ดูแลระบบ', 'active')
  ON CONFLICT (email) DO UPDATE SET status='active', full_name=EXCLUDED.full_name
  RETURNING id INTO v_id;

  INSERT INTO user_roles (user_id, role_id)
  SELECT v_id, id FROM roles WHERE code='admin'
  ON CONFLICT DO NOTHING;

  RAISE NOTICE 'สร้างผู้ดูแลระบบเรียบร้อย: %', v_email;
END;
$$;

-- =============================================================================
-- จบไฟล์ — ตรวจสอบผลลัพธ์ได้ด้วยคำสั่งด้านล่าง
--   SELECT code, name_th FROM roles ORDER BY sort_order;
--   SELECT code, name FROM rooms ORDER BY code;
--   SELECT key, value FROM system_settings ORDER BY key;
-- =============================================================================
