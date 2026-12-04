-- =============================================================================
-- BCNB_LABs_security.sql
-- ชั้นความปลอดภัยสำหรับสถาปัตยกรรม GitHub Pages + Supabase (ไม่มี Apps Script)
-- -----------------------------------------------------------------------------
-- รันไฟล์นี้ "หลัง" BCNB_LABs_supabase.sql เสมอ
--
-- สิ่งที่เปลี่ยนไปจากสถาปัตยกรรมเดิม
--   เดิม : Browser -> Apps Script (ด่านสิทธิ์) -> Supabase ด้วย service_role
--   ใหม่ : Browser -> Supabase โดยตรง ด้วย publishable key
--
-- ผลที่ตามมา ซึ่งเป็นหัวใจของไฟล์นี้
--   * ไม่มีชั้นเซิร์ฟเวอร์ที่เชื่อถือได้อีกต่อไป  **RLS คือด่านเดียวที่เหลือ**
--   * ค่าใด ๆ ที่ Browser ส่งมาถือว่าปลอมได้ทั้งหมด รวมถึง user id
--   * ตัวตนที่เชื่อถือได้มีเพียง auth.uid() ซึ่ง Supabase Auth เป็นผู้รับรอง
--
-- โครงสร้าง
--   1. schema lab + ฟังก์ชันตัวช่วย (ใครคือใคร มีบทบาทอะไร มีสิทธิ์อะไร)
--   2. ผูก auth.users เข้ากับ profiles + บังคับโดเมน @bcn.ac.th
--   3. ปิดการเรียก fn_* โดยตรงจาก Browser
--   4. api_* : ฟังก์ชันที่ Browser เรียกได้ ตรวจสิทธิ์เองทุกตัว
--   5. RLS policy ครบทุกตาราง
--   6. สิทธิ์ระดับ GRANT
-- =============================================================================

-- =============================================================================
-- 1) SCHEMA และฟังก์ชันตัวช่วย
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS lab;

-- 1.1 เพิ่มคอลัมน์เชื่อม profiles กับบัญชี Supabase Auth
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ix_profiles_auth_user ON public.profiles (auth_user_id);

-- 1.2 แถว profiles ของผู้ที่ล็อกอินอยู่
--     คืนค่าเฉพาะบัญชีที่สถานะ active เท่านั้น
--     บัญชี pending หรือ suspended จะไม่คืนค่า => ทุก policy ปฏิเสธโดยอัตโนมัติ
CREATE OR REPLACE FUNCTION lab.me()
RETURNS public.profiles
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT * FROM public.profiles
   WHERE auth_user_id = auth.uid()
     AND status = 'active'
   LIMIT 1
$$;

-- 1.3 id ของผู้ใช้ในตาราง profiles (ไม่ใช่ auth.uid())
CREATE OR REPLACE FUNCTION lab.uid()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT id FROM public.profiles
   WHERE auth_user_id = auth.uid() AND status = 'active'
   LIMIT 1
$$;

-- 1.4 บทบาททั้งหมดของผู้ที่ล็อกอิน
--     เก็บผลไว้ในตัวแปรเซสชัน เพื่อไม่ให้ RLS ยิงตารางซ้ำทุกแถวที่ตรวจ
CREATE OR REPLACE FUNCTION lab.my_roles()
RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE c text; arr text[];
BEGIN
  c := current_setting('lab.c_roles', true);
  IF c IS NOT NULL AND c LIKE 'v:%' THEN
    RETURN substr(c, 3)::text[];
  END IF;

  SELECT COALESCE(array_agg(DISTINCT r.code), '{}'::text[]) INTO arr
  FROM public.profiles p
  JOIN public.user_roles ur ON ur.user_id = p.id
  JOIN public.roles r       ON r.id = ur.role_id
  WHERE p.auth_user_id = auth.uid() AND p.status = 'active';

  PERFORM set_config('lab.c_roles', 'v:' || arr::text, true);
  RETURN arr;
END $$;

-- 1.5 สิทธิ์ทั้งหมดที่ใช้ได้จริง = (สิทธิ์จากบทบาท + allow รายบุคคล) - deny รายบุคคล
--     deny มีลำดับความสำคัญเหนือ allow เสมอ
CREATE OR REPLACE FUNCTION lab.my_perms()
RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE c text; arr text[]; v_uid uuid;
BEGIN
  c := current_setting('lab.c_perms', true);
  IF c IS NOT NULL AND c LIKE 'v:%' THEN
    RETURN substr(c, 3)::text[];
  END IF;

  SELECT id INTO v_uid FROM public.profiles
   WHERE auth_user_id = auth.uid() AND status = 'active' LIMIT 1;

  IF v_uid IS NULL THEN
    PERFORM set_config('lab.c_perms', 'v:{}', true);
    RETURN '{}'::text[];
  END IF;

  WITH from_roles AS (
    SELECT pm.code
    FROM public.user_roles ur
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id
    JOIN public.permissions pm      ON pm.id = rp.permission_id
    WHERE ur.user_id = v_uid
  ),
  allowed AS (
    SELECT pm.code FROM public.user_permissions up
    JOIN public.permissions pm ON pm.id = up.permission_id
    WHERE up.user_id = v_uid AND up.effect = 'allow'
  ),
  denied AS (
    SELECT pm.code FROM public.user_permissions up
    JOIN public.permissions pm ON pm.id = up.permission_id
    WHERE up.user_id = v_uid AND up.effect = 'deny'
  )
  SELECT COALESCE(array_agg(DISTINCT code), '{}'::text[]) INTO arr
  FROM (SELECT code FROM from_roles UNION SELECT code FROM allowed) u
  WHERE code NOT IN (SELECT code FROM denied);

  PERFORM set_config('lab.c_perms', 'v:' || arr::text, true);
  RETURN arr;
END $$;

CREATE OR REPLACE FUNCTION lab.has_role(p_role text)
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT p_role = ANY (lab.my_roles()) $$;

CREATE OR REPLACE FUNCTION lab.is_admin()
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT 'admin' = ANY (lab.my_roles()) $$;

-- 1.6 ตัวตัดสินสิทธิ์หลัก ใช้ในทุก policy — admin ผ่านทุกสิทธิ์
CREATE OR REPLACE FUNCTION lab.can(p_perm text)
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT lab.is_admin() OR p_perm = ANY (lab.my_perms()) $$;

CREATE OR REPLACE FUNCTION lab.can_any(p_perms text[])
RETURNS boolean LANGUAGE sql STABLE
AS $$ SELECT lab.is_admin() OR lab.my_perms() && p_perms $$;

-- 1.7 บังคับสิทธิ์ในฟังก์ชัน api_* — โยน error ถ้าไม่ผ่าน
CREATE OR REPLACE FUNCTION lab.require(p_perm text)
RETURNS uuid LANGUAGE plpgsql STABLE
AS $$
DECLARE v uuid;
BEGIN
  v := lab.uid();
  IF v IS NULL THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้ที่ใช้งานได้ กรุณาติดต่อผู้ดูแลระบบ' USING ERRCODE = '42501';
  END IF;
  IF NOT lab.can(p_perm) THEN
    RAISE EXCEPTION 'ท่านไม่มีสิทธิ์ดำเนินการนี้' USING ERRCODE = '42501';
  END IF;
  RETURN v;
END $$;

-- 1.8 บันทึก audit log
-- เดิมชั้น Apps Script เป็นผู้เขียน audit_logs เมื่อเลิกใช้ Apps Script
-- ไม่มีใครเขียนตารางนี้อีก ร่องรอยการใช้งานจะว่างเปล่าทั้งระบบ
-- จึงย้ายหน้าที่นี้มาอยู่ในฟังก์ชัน api_* ทุกตัวที่เปลี่ยนแปลงข้อมูล
-- actor มาจาก auth.uid() ไม่ใช่จากพารามิเตอร์ ปลอมไม่ได้
CREATE OR REPLACE FUNCTION lab.audit(
  p_action text, p_entity_type text, p_entity_id text,
  p_summary text, p_after jsonb DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_id uuid; v_email text;
BEGIN
  SELECT id, email INTO v_id, v_email FROM public.profiles
   WHERE auth_user_id = auth.uid() LIMIT 1;
  INSERT INTO public.audit_logs
    (actor_id, actor_email, action, entity_type, entity_id, summary, after_data)
  VALUES (v_id, v_email, p_action, p_entity_type, p_entity_id, p_summary, p_after);
EXCEPTION WHEN others THEN
  -- การบันทึกร่องรอยต้องไม่ทำให้งานหลักล้ม แต่ต้องเห็นใน log ของเซิร์ฟเวอร์
  RAISE WARNING 'เขียน audit_logs ไม่สำเร็จ (% %): %', p_action, p_entity_id, SQLERRM;
END $$;

-- 1.9 ผู้ใช้คนนี้เป็นผู้อนุมัติของขั้นตอนที่รออยู่หรือไม่ (ใช้ในนโยบายอ่านคำขอ)
CREATE OR REPLACE FUNCTION lab.is_booking_approver(p_booking_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.booking_approvals a
    JOIN public.room_bookings b ON b.id = a.booking_id
    WHERE a.booking_id = p_booking_id
      AND a.step_no = b.current_step
      AND a.decision = 'pending'
      AND ( a.expected_user_id = lab.uid()
         OR (a.expected_user_id IS NULL AND a.expected_role_id IN (
              SELECT role_id FROM public.user_roles WHERE user_id = lab.uid())))
  )
$$;

CREATE OR REPLACE FUNCTION lab.is_borrow_approver(p_request_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.borrow_approvals a
    JOIN public.borrow_requests r ON r.id = a.request_id
    WHERE a.request_id = p_request_id
      AND a.step_no = r.current_step
      AND a.decision = 'pending'
      AND ( a.expected_user_id = lab.uid()
         OR (a.expected_user_id IS NULL AND a.expected_role_id IN (
              SELECT role_id FROM public.user_roles WHERE user_id = lab.uid())))
  )
$$;

-- =============================================================================
-- 2) ผูก auth.users เข้ากับ profiles และบังคับโดเมน @bcn.ac.th
-- =============================================================================
--
-- แนวทางที่เลือก คือ "เชิญก่อนใช้" (invite-first) และปฏิเสธเป็นค่าตั้งต้น
--   * อีเมลที่ไม่ใช่ @bcn.ac.th  -> ปฏิเสธการสมัครที่ชั้นฐานข้อมูล สร้างบัญชีไม่ได้เลย
--   * อีเมล @bcn.ac.th ที่มีแถว profiles อยู่แล้ว -> ผูก auth_user_id เข้ากับแถวนั้น
--   * อีเมล @bcn.ac.th ที่ยังไม่มีแถว -> สร้างแถวสถานะ 'pending' โดยไม่ให้บทบาทใด ๆ
--     ผู้ดูแลระบบต้องเปลี่ยนเป็น 'active' และกำหนดบทบาทเองก่อนจึงจะใช้งานได้
--     เพราะ lab.me() คืนค่าเฉพาะสถานะ 'active' ทุก policy จึงปฏิเสธคนกลุ่มนี้อยู่แล้ว
--
-- ข้อควรทราบที่ต้องยอมรับ
--   พารามิเตอร์ hd=bcn.ac.th ที่ส่งไปกับ Google OAuth เป็นเพียงการช่วยเลือกบัญชี
--   ในหน้าจอ ไม่ใช่มาตรการความปลอดภัย ผู้ใช้แก้ URL ข้ามได้ ด่านจริงคือ trigger นี้
--   เมื่อผู้ใช้โดเมนอื่นพยายามล็อกอิน Supabase จะตอบกลับเป็นข้อผิดพลาดการสมัคร
--   ("Database error saving new user") หน้าเว็บจึงต้องแปลงข้อความนี้ให้ผู้ใช้เข้าใจ

CREATE OR REPLACE FUNCTION lab.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_email  text := lower(trim(NEW.email));
  v_name   text := COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
                            NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
                            split_part(v_email, '@', 1));
  v_id     uuid;
BEGIN
  IF v_email IS NULL OR v_email NOT LIKE '%@bcn.ac.th' THEN
    RAISE EXCEPTION 'อนุญาตเฉพาะอีเมลโดเมน @bcn.ac.th เท่านั้น (%).', COALESCE(v_email, 'ไม่ระบุ')
      USING ERRCODE = '42501';
  END IF;

  SELECT id INTO v_id FROM public.profiles WHERE lower(email) = v_email LIMIT 1;

  IF v_id IS NULL THEN
    INSERT INTO public.profiles (email, full_name, status, auth_user_id, note)
    VALUES (v_email, v_name, 'pending', NEW.id,
            'สร้างอัตโนมัติเมื่อล็อกอินครั้งแรก รอผู้ดูแลระบบอนุมัติและกำหนดบทบาท');
  ELSE
    UPDATE public.profiles
       SET auth_user_id = NEW.id,
           full_name    = COALESCE(NULLIF(trim(full_name), ''), v_name),
           updated_at   = now()
     WHERE id = v_id;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_lab_on_auth_user_created ON auth.users;
CREATE TRIGGER trg_lab_on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION lab.handle_new_auth_user();

-- ผูกบัญชีที่มีอยู่แล้วเข้ากับ profiles ตามอีเมล (ใช้ซ้ำได้ ไม่เป็นอันตราย)
UPDATE public.profiles p
   SET auth_user_id = u.id
  FROM auth.users u
 WHERE lower(u.email) = lower(p.email)
   AND p.auth_user_id IS DISTINCT FROM u.id;

-- บันทึกเวลาล็อกอินล่าสุด เรียกจากหน้าเว็บหลังล็อกอินสำเร็จ
CREATE OR REPLACE FUNCTION public.api_touch_login()
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.profiles SET last_login_at = now()
   WHERE auth_user_id = auth.uid();
END $$;

-- ข้อมูลตัวตนที่หน้าเว็บต้องใช้ตอนเริ่มทำงาน (ใครคือใคร บทบาท สิทธิ์)
-- เรียกได้แม้สถานะยังเป็น pending เพื่อให้หน้าเว็บแสดงข้อความที่ถูกต้องได้
CREATE OR REPLACE FUNCTION public.api_whoami()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE p public.profiles; v jsonb;
BEGIN
  SELECT * INTO p FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1;
  IF p.id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'no_profile');
  END IF;
  IF p.status <> 'active' THEN
    RETURN jsonb_build_object('ok', false, 'reason', p.status,
                              'email', p.email, 'full_name', p.full_name);
  END IF;
  SELECT jsonb_build_object(
           'ok', true,
           'id', p.id, 'email', p.email, 'full_name', p.full_name,
           'title_prefix', p.title_prefix, 'position', p.position,
           'department', p.department, 'is_student', p.is_student,
           'student_code', p.student_code, 'advisor_id', p.advisor_id,
           'roles', to_jsonb(lab.my_roles()),
           'perms', to_jsonb(lab.my_perms()),
           'is_admin', lab.is_admin()
         ) INTO v;
  RETURN v;
END $$;

-- =============================================================================
-- 3) ปิดการเรียกฟังก์ชัน fn_* โดยตรงจากหน้าเว็บ
-- =============================================================================
--
-- ฟังก์ชัน fn_* ทุกตัวรับ p_actor uuid เป็นพารามิเตอร์ และ "เชื่อ" ค่าที่ส่งมา
-- ตอนที่ Apps Script เป็นผู้เรียกรายเดียว การออกแบบนี้ยอมรับได้
-- แต่เมื่อหน้าเว็บเรียก Supabase ตรง ค่าพารามิเตอร์มาจากผู้ใช้ทั้งหมด
-- ใครก็ส่ง p_actor เป็น uuid ของผู้อำนวยการแล้วอนุมัติคำขอของตัวเองได้
-- จึงต้องตัดสิทธิ์การเรียก fn_* ทิ้ง และเปิดเฉพาะ api_* ที่หา actor จาก auth.uid() เอง
--
-- fn_mark_overdue() ตั้งใจให้เรียกจากงานตั้งเวลา (pg_cron) ไม่ใช่จากหน้าเว็บ

REVOKE EXECUTE ON FUNCTION fn_create_room_booking(uuid, jsonb)                      FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_endorse_booking(uuid, uuid, text)                     FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_decide_booking(uuid, uuid, text, text, boolean)       FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_cancel_booking(uuid, uuid, text)                      FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_create_borrow_request(uuid, jsonb)                    FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_decide_borrow(uuid, uuid, text, text, boolean)        FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_issue_equipment(uuid, uuid, jsonb)                    FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_return_equipment(uuid, uuid, jsonb)                   FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_mark_overdue()                                        FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_dashboard_summary(uuid, boolean)                      FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_next_doc_no(text)                                     FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_build_approval_steps(text, uuid, uuid, uuid, uuid)     FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION fn_notify_approvers(text, uuid, int, text, text)          FROM anon, authenticated;

-- สำคัญ: PostgreSQL ให้ EXECUTE แก่ PUBLIC เป็นค่าตั้งต้นของทุกฟังก์ชันที่สร้างใหม่
-- การ REVOKE จาก anon กับ authenticated ข้างบนจึง "ไม่พอ" เพราะสิทธิ์ยังมาทาง PUBLIC
-- ยืนยันได้จาก pg_proc.proacl ที่ยังมีรายการ '=X/postgres'
-- ผลที่เกิดขึ้นจริงถ้าไม่ปิดจุดนี้: ผู้ล็อกอินคนใดก็เรียก fn_dashboard_summary(uuid, true)
-- เพื่อดูตัวเลขทั้งวิทยาลัยได้ และเรียก fn_decide_booking ด้วย p_actor ของคนอื่นได้
-- ฟังก์ชันที่เขียนตารางจะถูกสิทธิ์ระดับตารางสกัดไว้อีกชั้น แต่ฟังก์ชันอ่านอย่างเดียวหลุดทั้งหมด
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'fn\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END $$;

-- ฟังก์ชันที่ยังต้องเรียกได้ คือ trigger function และตัวแปลงวันที่ที่ใช้แสดงผล
-- trigger ทำงานในสิทธิ์ของผู้ที่ยิงคำสั่ง จึงต้องมี EXECUTE ไม่เช่นนั้น UPDATE ทุกตารางจะพัง
GRANT EXECUTE ON FUNCTION fn_touch_updated_at()      TO authenticated;
GRANT EXECUTE ON FUNCTION fn_audit_append_only()     TO authenticated;
GRANT EXECUTE ON FUNCTION fn_th_date(timestamptz)    TO authenticated;
GRANT EXECUTE ON FUNCTION fn_th_year(timestamptz)    TO authenticated;

-- =============================================================================
-- 4) ฟังก์ชัน api_* ที่หน้าเว็บเรียกได้ — ตรวจสิทธิ์ทุกตัว
-- =============================================================================
--
-- หลักการเดียวกันทุกตัว
--   1. lab.require('<สิทธิ์>')  คืน id ของผู้ใช้ และโยน error ถ้าไม่มีสิทธิ์
--   2. ส่ง id นั้นเข้า fn_* เป็น p_actor   -> ปลอม actor ไม่ได้
--   3. ค่า p_is_admin มาจาก lab.is_admin() -> ยกระดับสิทธิ์เองไม่ได้

CREATE OR REPLACE FUNCTION public.api_create_room_booking(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.require('booking.create');
  r := fn_create_room_booking(v, p_payload);
  PERFORM lab.audit('booking.create', 'room_booking', r->>'id',
                    'สร้างคำขอจองห้อง ' || COALESCE(r->>'booking_no','-'), r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_endorse_booking(p_booking_id uuid, p_comment text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.require('booking.endorse');
  -- ต้องเป็นผู้ที่คำขอระบุให้เป็นผู้รับรอง หรือเป็นผู้ดูแลระบบ
  IF NOT lab.is_admin()
     AND NOT EXISTS (SELECT 1 FROM room_bookings b
                      WHERE b.id = p_booking_id AND b.endorser_id = v) THEN
    RAISE EXCEPTION 'ท่านไม่ใช่ผู้รับรองของคำขอนี้' USING ERRCODE = '42501';
  END IF;
  r := fn_endorse_booking(p_booking_id, v, p_comment);
  PERFORM lab.audit('booking.endorse', 'room_booking', p_booking_id::text,
                    'รับรองคำขอจองห้อง', r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_decide_booking(p_booking_id uuid, p_decision text, p_comment text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.require('booking.approve');
  r := fn_decide_booking(p_booking_id, v, p_decision, p_comment, lab.is_admin());
  PERFORM lab.audit('booking.' || p_decision, 'room_booking', p_booking_id::text,
                    'ตัดสินคำขอจองห้อง: ' || p_decision, r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_cancel_booking(p_booking_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.uid();
  IF v IS NULL THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้ที่ใช้งานได้' USING ERRCODE = '42501';
  END IF;
  -- เจ้าของคำขอยกเลิกของตัวเองได้ คนอื่นต้องมีสิทธิ์ booking.cancel
  IF NOT EXISTS (SELECT 1 FROM room_bookings b WHERE b.id = p_booking_id AND b.requester_id = v)
     AND NOT lab.can('booking.cancel') THEN
    RAISE EXCEPTION 'ท่านไม่มีสิทธิ์ยกเลิกคำขอนี้' USING ERRCODE = '42501';
  END IF;
  r := fn_cancel_booking(p_booking_id, v, p_reason);
  PERFORM lab.audit('booking.cancel', 'room_booking', p_booking_id::text,
                    'ยกเลิกคำขอจองห้อง: ' || COALESCE(p_reason,'-'), r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_create_borrow_request(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.require('borrow.create');
  r := fn_create_borrow_request(v, p_payload);
  PERFORM lab.audit('borrow.create', 'borrow_request', r->>'id',
                    'สร้างคำขอยืมอุปกรณ์ ' || COALESCE(r->>'request_no','-'), r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_decide_borrow(p_request_id uuid, p_decision text, p_comment text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.require('borrow.approve');
  r := fn_decide_borrow(p_request_id, v, p_decision, p_comment, lab.is_admin());
  PERFORM lab.audit('borrow.' || p_decision, 'borrow_request', p_request_id::text,
                    'ตัดสินคำขอยืม: ' || p_decision, r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_issue_equipment(p_request_id uuid, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.require('borrow.issue');
  r := fn_issue_equipment(p_request_id, v, p_items);
  PERFORM lab.audit('borrow.issue', 'borrow_request', p_request_id::text,
                    'จ่ายอุปกรณ์ตามคำขอ', r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_return_equipment(p_request_id uuid, p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r jsonb;
BEGIN
  v := lab.require('borrow.return');
  r := fn_return_equipment(p_request_id, v, p_items);
  PERFORM lab.audit('borrow.return', 'borrow_request', p_request_id::text,
                    'รับคืนอุปกรณ์ตามคำขอ', r);
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION public.api_dashboard_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid;
BEGIN
  v := lab.require('dashboard.view');
  RETURN fn_dashboard_summary(v, lab.is_admin());
END $$;

CREATE OR REPLACE FUNCTION public.api_room_is_available(
  p_room_id uuid, p_start timestamptz, p_end timestamptz, p_exclude_id uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  PERFORM lab.require('room.view');
  RETURN fn_room_is_available(p_room_id, p_start, p_end, p_exclude_id);
END $$;

-- รับรองคำขอยืมของนักศึกษา และยกเลิกคำขอยืม
-- ฐานข้อมูลเดิมไม่มี fn_* สองตัวนี้ เพราะฉบับ Apps Script เขียนตารางตรงจาก
-- โค้ดเซิร์ฟเวอร์ เมื่อถอนสิทธิ์ INSERT/UPDATE ของ borrow_approvals และ
-- borrow_requests ไปแล้ว ตรรกะนั้นต้องย้ายลงมาอยู่ในฐานข้อมูล
-- ไม่ใช่เพียงเพื่อให้ทำงานได้ แต่เพราะการเปลี่ยนสถานะคำขอกับการบันทึกผล
-- การรับรองต้องเกิดขึ้นพร้อมกันหรือไม่เกิดเลย ถ้าทำแยกสองคำสั่งจากหน้าเว็บ
-- แล้วคำสั่งที่สองล้มหรือผู้ใช้ปิดหน้าเว็บกลางทาง คำขอจะค้างในสถานะที่ขัดแย้งกัน

CREATE OR REPLACE FUNCTION public.api_endorse_borrow(p_request_id uuid, p_comment text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r record; v_next int;
BEGIN
  v := lab.require('borrow.endorse');

  SELECT id, request_no, status, endorser_id, current_step INTO r
    FROM borrow_requests WHERE id = p_request_id FOR UPDATE;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'ไม่พบคำขอที่ระบุ' USING ERRCODE = '22000';
  END IF;
  IF r.status <> 'pending_endorsement' THEN
    RAISE EXCEPTION 'คำขอนี้ไม่ได้อยู่ในสถานะรออาจารย์รับรอง' USING ERRCODE = '22000';
  END IF;
  IF r.endorser_id <> v AND NOT lab.is_admin() THEN
    RAISE EXCEPTION 'ท่านไม่ใช่ผู้รับรองของคำขอนี้' USING ERRCODE = '42501';
  END IF;

  UPDATE borrow_approvals
     SET decision = 'approved', decided_by = v, decided_at = now(), comment = p_comment
   WHERE request_id = p_request_id AND step_no = r.current_step AND decision = 'pending';

  v_next := r.current_step + 1;
  UPDATE borrow_requests
     SET endorsed_at = now(), status = 'pending_approval',
         current_step = v_next, updated_by = v, updated_at = now()
   WHERE id = p_request_id;

  PERFORM lab.audit('borrow.endorse', 'borrow_request', p_request_id::text,
                    'อาจารย์รับรองคำขอยืม ' || COALESCE(r.request_no, '-'), NULL);

  RETURN jsonb_build_object('id', p_request_id, 'status', 'pending_approval');
END $$;

CREATE OR REPLACE FUNCTION public.api_cancel_borrow(p_request_id uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid; r record;
BEGIN
  v := lab.uid();
  IF v IS NULL THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้ที่ใช้งานได้' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'กรุณาระบุเหตุผลการยกเลิก' USING ERRCODE = '22000';
  END IF;

  SELECT id, request_no, requester_id, status INTO r
    FROM borrow_requests WHERE id = p_request_id FOR UPDATE;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'ไม่พบคำขอที่ระบุ' USING ERRCODE = '22000';
  END IF;
  IF r.requester_id <> v AND NOT lab.can('borrow.view_all') THEN
    RAISE EXCEPTION 'ท่านไม่มีสิทธิ์ยกเลิกคำขอนี้' USING ERRCODE = '42501';
  END IF;
  IF NOT lab.can('borrow.cancel') AND r.requester_id <> v THEN
    RAISE EXCEPTION 'ท่านไม่มีสิทธิ์ยกเลิกคำขอนี้' USING ERRCODE = '42501';
  END IF;
  -- จ่ายอุปกรณ์ไปแล้วยกเลิกไม่ได้ ต้องรับคืนให้ครบก่อน ไม่เช่นนั้นสต็อกจะคลาด
  IF r.status IN ('borrowed', 'partially_returned', 'returned', 'overdue') THEN
    RAISE EXCEPTION 'ยกเลิกไม่ได้ เพราะมีการจ่ายอุปกรณ์ไปแล้ว' USING ERRCODE = '22000';
  END IF;
  IF r.status = 'cancelled' THEN
    RAISE EXCEPTION 'คำขอนี้ถูกยกเลิกไปแล้ว' USING ERRCODE = '22000';
  END IF;

  UPDATE borrow_requests
     SET status = 'cancelled', cancel_reason = p_reason, updated_by = v, updated_at = now()
   WHERE id = p_request_id;

  PERFORM lab.audit('borrow.cancel', 'borrow_request', p_request_id::text,
                    'ยกเลิกคำขอยืม ' || COALESCE(r.request_no,'-') || ' — ' || p_reason, NULL);

  RETURN jsonb_build_object('id', p_request_id, 'status', 'cancelled');
END $$;

-- ผู้ดูแลระบบเรียกด้วยมือได้ ส่วนการทำงานประจำวันควรตั้ง pg_cron แยก
CREATE OR REPLACE FUNCTION public.api_mark_overdue()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NOT lab.is_admin() THEN
    RAISE EXCEPTION 'เฉพาะผู้ดูแลระบบเท่านั้น' USING ERRCODE = '42501';
  END IF;
  RETURN fn_mark_overdue();
END $$;

-- =============================================================================
-- 5) RLS POLICY ครบทุกตาราง
-- =============================================================================
--
-- หลักการ
--   * RLS เปิดอยู่แล้วทั้ง 33 ตารางจาก BCNB_LABs_supabase.sql และยังไม่มี policy
--     สภาพปัจจุบันคือ "ปฏิเสธทุกอย่าง" ไฟล์นี้จึงเปิดเฉพาะเท่าที่จำเป็น
--   * ตารางธุรกรรม (คำขอจอง คำขอยืม การอนุมัติ ประวัติ) เปิดเฉพาะ SELECT
--     การเขียนต้องผ่าน api_* เท่านั้น เพื่อไม่ให้ข้ามการตรวจเวลาทับ สต็อก และขั้นอนุมัติ
--   * ตารางบันทึก (audit_logs, borrow_transactions, document_counters) ไม่เปิดให้เขียนเลย
--   * anon ไม่ได้รับ policy ใด ๆ -> ผู้ที่ยังไม่ล็อกอินมองไม่เห็นอะไรทั้งสิ้น

-- ตัวช่วยตัดสินว่ามองคำขอนี้ได้หรือไม่
-- ตรวจว่าเป็นผู้ร่วมการจองหรือไม่ ต้องเป็น SECURITY DEFINER
-- ถ้าเขียนเป็น subquery ตรง ๆ ใน policy ของ room_bookings จะเกิดการวนซ้ำไม่สิ้นสุด
-- (room_bookings -> booking_participants -> can_see_booking -> room_bookings)
-- PostgreSQL จะตอบ 42P17 infinite recursion detected in policy
CREATE OR REPLACE FUNCTION lab.is_booking_participant(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS (SELECT 1 FROM public.booking_participants bp
                  WHERE bp.booking_id = p_id AND bp.user_id = lab.uid())
$$;

CREATE OR REPLACE FUNCTION lab.can_see_booking(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT lab.can('booking.view_all')
      OR lab.is_booking_approver(p_id)
      OR EXISTS (SELECT 1 FROM public.room_bookings b
                  WHERE b.id = p_id
                    AND (b.requester_id = lab.uid() OR b.endorser_id = lab.uid()))
      OR lab.is_booking_participant(p_id)
$$;

CREATE OR REPLACE FUNCTION lab.can_see_borrow(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT lab.can('borrow.view_all')
      OR lab.is_borrow_approver(p_id)
      OR EXISTS (SELECT 1 FROM public.borrow_requests r
                  WHERE r.id = p_id
                    AND (r.requester_id = lab.uid() OR r.endorser_id = lab.uid()))
$$;

-- 5.1 ตารางอ้างอิงสิทธิ์ -------------------------------------------------------
DROP POLICY IF EXISTS p_read   ON roles;
DROP POLICY IF EXISTS p_write  ON roles;
CREATE POLICY p_read  ON roles FOR SELECT TO authenticated USING (lab.uid() IS NOT NULL);
CREATE POLICY p_write ON roles FOR ALL    TO authenticated
  USING (lab.is_admin()) WITH CHECK (lab.is_admin());

DROP POLICY IF EXISTS p_read  ON permissions;
DROP POLICY IF EXISTS p_write ON permissions;
CREATE POLICY p_read  ON permissions FOR SELECT TO authenticated USING (lab.uid() IS NOT NULL);
CREATE POLICY p_write ON permissions FOR ALL    TO authenticated
  USING (lab.is_admin()) WITH CHECK (lab.is_admin());

DROP POLICY IF EXISTS p_read  ON role_permissions;
DROP POLICY IF EXISTS p_write ON role_permissions;
CREATE POLICY p_read  ON role_permissions FOR SELECT TO authenticated USING (lab.uid() IS NOT NULL);
CREATE POLICY p_write ON role_permissions FOR ALL    TO authenticated
  USING (lab.is_admin()) WITH CHECK (lab.is_admin());

-- 5.2 ผู้ใช้ -------------------------------------------------------------------
-- ไม่เปิด UPDATE ให้ผู้ใช้แก้แถวตัวเอง เพราะ RLS ไม่คุมระดับคอลัมน์
-- ถ้าเปิด ผู้ใช้จะตั้ง status='active' หรือเปลี่ยน email ของตัวเองได้
-- การแก้ข้อมูลส่วนตัวให้ใช้ api_update_my_profile() ซึ่งจำกัดคอลัมน์ไว้แล้ว
DROP POLICY IF EXISTS p_read  ON profiles;
DROP POLICY IF EXISTS p_write ON profiles;
CREATE POLICY p_read ON profiles FOR SELECT TO authenticated
  USING (auth_user_id = auth.uid() OR lab.can('user.view'));
CREATE POLICY p_write ON profiles FOR ALL TO authenticated
  USING (lab.can('user.manage')) WITH CHECK (lab.can('user.manage'));

CREATE OR REPLACE FUNCTION public.api_update_my_profile(p_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE v uuid;
BEGIN
  v := lab.uid();
  IF v IS NULL THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้ที่ใช้งานได้' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profiles SET
    full_name    = COALESCE(NULLIF(trim(p_payload->>'full_name'), ''), full_name),
    title_prefix = COALESCE(p_payload->>'title_prefix', title_prefix),
    position     = COALESCE(p_payload->>'position',     position),
    department   = COALESCE(p_payload->>'department',   department),
    phone        = COALESCE(p_payload->>'phone',        phone),
    updated_at   = now(),
    updated_by   = v
  WHERE id = v;
  PERFORM lab.audit('profile.update', 'profile', v::text, 'แก้ไขข้อมูลส่วนตัว', p_payload);
  RETURN jsonb_build_object('ok', true);
END $$;

-- การให้บทบาท ต้องมีสิทธิ์ user.manage และห้ามให้บทบาท admin เว้นแต่เป็น admin เอง
-- ถ้าไม่กันข้อนี้ ผู้ที่มี user.manage จะยกตัวเองเป็น admin ได้ทันที
DROP POLICY IF EXISTS p_read   ON user_roles;
DROP POLICY IF EXISTS p_write  ON user_roles;
CREATE POLICY p_read ON user_roles FOR SELECT TO authenticated
  USING (user_id = lab.uid() OR lab.can('user.view'));
CREATE POLICY p_write ON user_roles FOR ALL TO authenticated
  USING (lab.can('user.manage')
         AND (lab.is_admin() OR role_id NOT IN (SELECT id FROM roles WHERE code = 'admin')))
  WITH CHECK (lab.can('user.manage')
         AND (lab.is_admin() OR role_id NOT IN (SELECT id FROM roles WHERE code = 'admin')));

DROP POLICY IF EXISTS p_read  ON user_permissions;
DROP POLICY IF EXISTS p_write ON user_permissions;
CREATE POLICY p_read ON user_permissions FOR SELECT TO authenticated
  USING (user_id = lab.uid() OR lab.can('user.view'));
CREATE POLICY p_write ON user_permissions FOR ALL TO authenticated
  USING (lab.is_admin()) WITH CHECK (lab.is_admin());

-- ตารางนี้เป็นของสถาปัตยกรรม Apps Script เดิม Supabase Auth ดูแลเซสชันเองแล้ว
-- ไม่เปิด policy ใด ๆ -> หน้าเว็บเข้าไม่ถึง (คงไว้เพื่อไม่ให้ schema เปลี่ยน)
-- app_sessions : ไม่มี policy โดยเจตนา

-- 5.3 อาคาร ห้อง ทรัพยากร -----------------------------------------------------
DROP POLICY IF EXISTS p_read   ON buildings;
DROP POLICY IF EXISTS p_insert ON buildings;
DROP POLICY IF EXISTS p_update ON buildings;
DROP POLICY IF EXISTS p_delete ON buildings;
CREATE POLICY p_read   ON buildings FOR SELECT TO authenticated USING (lab.can('room.view'));
CREATE POLICY p_insert ON buildings FOR INSERT TO authenticated WITH CHECK (lab.can('room.create'));
CREATE POLICY p_update ON buildings FOR UPDATE TO authenticated USING (lab.can('room.edit')) WITH CHECK (lab.can('room.edit'));
CREATE POLICY p_delete ON buildings FOR DELETE TO authenticated USING (lab.can('room.delete'));

DROP POLICY IF EXISTS p_read  ON room_types;
DROP POLICY IF EXISTS p_write ON room_types;
CREATE POLICY p_read  ON room_types FOR SELECT TO authenticated USING (lab.can('room.view'));
CREATE POLICY p_write ON room_types FOR ALL    TO authenticated
  USING (lab.can('room.edit')) WITH CHECK (lab.can('room.edit'));

DROP POLICY IF EXISTS p_read   ON rooms;
DROP POLICY IF EXISTS p_insert ON rooms;
DROP POLICY IF EXISTS p_update ON rooms;
DROP POLICY IF EXISTS p_delete ON rooms;
CREATE POLICY p_read   ON rooms FOR SELECT TO authenticated USING (lab.can('room.view'));
CREATE POLICY p_insert ON rooms FOR INSERT TO authenticated WITH CHECK (lab.can('room.create'));
CREATE POLICY p_update ON rooms FOR UPDATE TO authenticated
  USING (lab.can('room.edit') OR owner_id = lab.uid())
  WITH CHECK (lab.can('room.edit') OR owner_id = lab.uid());
CREATE POLICY p_delete ON rooms FOR DELETE TO authenticated USING (lab.can('room.delete'));

DROP POLICY IF EXISTS p_read  ON room_resources;
DROP POLICY IF EXISTS p_write ON room_resources;
CREATE POLICY p_read  ON room_resources FOR SELECT TO authenticated USING (lab.can('room.view'));
CREATE POLICY p_write ON room_resources FOR ALL    TO authenticated
  USING (lab.can('room.edit')) WITH CHECK (lab.can('room.edit'));

DROP POLICY IF EXISTS p_read  ON room_maintenance;
DROP POLICY IF EXISTS p_write ON room_maintenance;
CREATE POLICY p_read  ON room_maintenance FOR SELECT TO authenticated USING (lab.can('room.view'));
CREATE POLICY p_write ON room_maintenance FOR ALL    TO authenticated
  USING (lab.can('room.edit')) WITH CHECK (lab.can('room.edit'));

-- 5.4 ขั้นตอนอนุมัติ (ตั้งค่าระบบ) ----------------------------------------------
DROP POLICY IF EXISTS p_read  ON approval_workflows;
DROP POLICY IF EXISTS p_write ON approval_workflows;
CREATE POLICY p_read  ON approval_workflows FOR SELECT TO authenticated USING (lab.uid() IS NOT NULL);
CREATE POLICY p_write ON approval_workflows FOR ALL    TO authenticated
  USING (lab.can('setting.manage')) WITH CHECK (lab.can('setting.manage'));

DROP POLICY IF EXISTS p_read  ON approval_workflow_steps;
DROP POLICY IF EXISTS p_write ON approval_workflow_steps;
CREATE POLICY p_read  ON approval_workflow_steps FOR SELECT TO authenticated USING (lab.uid() IS NOT NULL);
CREATE POLICY p_write ON approval_workflow_steps FOR ALL    TO authenticated
  USING (lab.can('setting.manage')) WITH CHECK (lab.can('setting.manage'));

-- 5.5 คำขอจองห้อง --------------------------------------------------------------
-- อ่านได้ถ้าเป็นเจ้าของ ผู้รับรอง ผู้ร่วม ผู้อนุมัติที่ถึงคิว หรือมีสิทธิ์ booking.view_all
-- เขียนไม่ได้โดยตรง ต้องผ่าน api_create_room_booking / api_decide_booking /
-- api_endorse_booking / api_cancel_booking เท่านั้น
DROP POLICY IF EXISTS p_read   ON room_bookings;
DROP POLICY IF EXISTS p_update ON room_bookings;
CREATE POLICY p_read ON room_bookings FOR SELECT TO authenticated
  USING (requester_id = lab.uid()
         OR endorser_id = lab.uid()
         OR lab.can('booking.view_all')
         OR lab.is_booking_approver(id)
         OR lab.is_booking_participant(id));
-- แก้ไขรายละเอียดคำขอที่ยังเป็นร่างของตัวเองได้ (วันเวลาและสถานะต้องผ่าน api_*)
CREATE POLICY p_update ON room_bookings FOR UPDATE TO authenticated
  USING (requester_id = lab.uid() AND status = 'draft' AND lab.can('booking.edit'))
  WITH CHECK (requester_id = lab.uid() AND status = 'draft');

DROP POLICY IF EXISTS p_read  ON booking_participants;
DROP POLICY IF EXISTS p_write ON booking_participants;
CREATE POLICY p_read  ON booking_participants FOR SELECT TO authenticated
  USING (user_id = lab.uid() OR lab.can_see_booking(booking_id));
CREATE POLICY p_write ON booking_participants FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM room_bookings b
                  WHERE b.id = booking_id AND b.requester_id = lab.uid() AND b.status = 'draft'))
  WITH CHECK (EXISTS (SELECT 1 FROM room_bookings b
                  WHERE b.id = booking_id AND b.requester_id = lab.uid() AND b.status = 'draft'));

DROP POLICY IF EXISTS p_read ON booking_approvals;
CREATE POLICY p_read ON booking_approvals FOR SELECT TO authenticated
  USING (lab.can_see_booking(booking_id)
         OR expected_user_id = lab.uid()
         OR decided_by = lab.uid());

DROP POLICY IF EXISTS p_read ON booking_status_history;
CREATE POLICY p_read ON booking_status_history FOR SELECT TO authenticated
  USING (lab.can_see_booking(booking_id));

DROP POLICY IF EXISTS p_read   ON booking_attachments;
DROP POLICY IF EXISTS p_insert ON booking_attachments;
DROP POLICY IF EXISTS p_delete ON booking_attachments;
CREATE POLICY p_read   ON booking_attachments FOR SELECT TO authenticated
  USING (lab.can_see_booking(booking_id));
CREATE POLICY p_insert ON booking_attachments FOR INSERT TO authenticated
  WITH CHECK (uploaded_by = lab.uid()
              AND EXISTS (SELECT 1 FROM room_bookings b
                           WHERE b.id = booking_id AND b.requester_id = lab.uid()));
CREATE POLICY p_delete ON booking_attachments FOR DELETE TO authenticated
  USING (uploaded_by = lab.uid() OR lab.is_admin());

-- 5.6 ทะเบียนอุปกรณ์ -----------------------------------------------------------
DROP POLICY IF EXISTS p_read  ON equipment_categories;
DROP POLICY IF EXISTS p_write ON equipment_categories;
CREATE POLICY p_read  ON equipment_categories FOR SELECT TO authenticated USING (lab.can('equipment.view'));
CREATE POLICY p_write ON equipment_categories FOR ALL    TO authenticated
  USING (lab.can('equipment.edit')) WITH CHECK (lab.can('equipment.edit'));

DROP POLICY IF EXISTS p_read   ON equipment;
DROP POLICY IF EXISTS p_insert ON equipment;
DROP POLICY IF EXISTS p_update ON equipment;
DROP POLICY IF EXISTS p_delete ON equipment;
CREATE POLICY p_read   ON equipment FOR SELECT TO authenticated USING (lab.can('equipment.view'));
CREATE POLICY p_insert ON equipment FOR INSERT TO authenticated
  WITH CHECK (lab.can_any(ARRAY['equipment.create','equipment.import']));
CREATE POLICY p_update ON equipment FOR UPDATE TO authenticated
  USING (lab.can('equipment.edit')) WITH CHECK (lab.can('equipment.edit'));
CREATE POLICY p_delete ON equipment FOR DELETE TO authenticated USING (lab.can('equipment.delete'));

DROP POLICY IF EXISTS p_read  ON equipment_units;
DROP POLICY IF EXISTS p_write ON equipment_units;
CREATE POLICY p_read  ON equipment_units FOR SELECT TO authenticated USING (lab.can('equipment.view'));
CREATE POLICY p_write ON equipment_units FOR ALL    TO authenticated
  USING (lab.can_any(ARRAY['equipment.edit','equipment.import']))
  WITH CHECK (lab.can_any(ARRAY['equipment.edit','equipment.import']));

DROP POLICY IF EXISTS p_read  ON equipment_maintenance;
DROP POLICY IF EXISTS p_write ON equipment_maintenance;
CREATE POLICY p_read  ON equipment_maintenance FOR SELECT TO authenticated USING (lab.can('equipment.view'));
CREATE POLICY p_write ON equipment_maintenance FOR ALL    TO authenticated
  USING (lab.can('equipment.edit')) WITH CHECK (lab.can('equipment.edit'));

-- 5.7 คำขอยืม-คืน --------------------------------------------------------------
DROP POLICY IF EXISTS p_read   ON borrow_requests;
DROP POLICY IF EXISTS p_update ON borrow_requests;
CREATE POLICY p_read ON borrow_requests FOR SELECT TO authenticated
  USING (requester_id = lab.uid()
         OR endorser_id = lab.uid()
         OR lab.can('borrow.view_all')
         OR lab.is_borrow_approver(id));
CREATE POLICY p_update ON borrow_requests FOR UPDATE TO authenticated
  USING (requester_id = lab.uid() AND status = 'draft' AND lab.can('borrow.edit'))
  WITH CHECK (requester_id = lab.uid() AND status = 'draft');

DROP POLICY IF EXISTS p_read  ON borrow_request_items;
DROP POLICY IF EXISTS p_write ON borrow_request_items;
CREATE POLICY p_read  ON borrow_request_items FOR SELECT TO authenticated
  USING (lab.can_see_borrow(request_id));
CREATE POLICY p_write ON borrow_request_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM borrow_requests r
                  WHERE r.id = request_id AND r.requester_id = lab.uid() AND r.status = 'draft'))
  WITH CHECK (EXISTS (SELECT 1 FROM borrow_requests r
                  WHERE r.id = request_id AND r.requester_id = lab.uid() AND r.status = 'draft'));

DROP POLICY IF EXISTS p_read ON borrow_item_units;
CREATE POLICY p_read ON borrow_item_units FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM borrow_request_items i
                  WHERE i.id = item_id AND lab.can_see_borrow(i.request_id)));

DROP POLICY IF EXISTS p_read ON borrow_approvals;
CREATE POLICY p_read ON borrow_approvals FOR SELECT TO authenticated
  USING (lab.can_see_borrow(request_id)
         OR expected_user_id = lab.uid()
         OR decided_by = lab.uid());

-- ตารางบันทึกธุรกรรม อ่านได้เท่านั้น เขียนผ่าน api_issue/api_return
DROP POLICY IF EXISTS p_read ON borrow_transactions;
CREATE POLICY p_read ON borrow_transactions FOR SELECT TO authenticated
  USING (lab.can_see_borrow(request_id));

DROP POLICY IF EXISTS p_read ON equipment_condition_logs;
CREATE POLICY p_read ON equipment_condition_logs FOR SELECT TO authenticated
  USING (lab.can('equipment.view'));

-- 5.8 การแจ้งเตือน -------------------------------------------------------------
-- เปิด UPDATE แถวของตัวเองเพื่อกดอ่าน ความเสี่ยงจำกัดอยู่แค่การแก้ข้อความของตัวเอง
DROP POLICY IF EXISTS p_read   ON notifications;
DROP POLICY IF EXISTS p_update ON notifications;
CREATE POLICY p_read   ON notifications FOR SELECT TO authenticated USING (user_id = lab.uid());
CREATE POLICY p_update ON notifications FOR UPDATE TO authenticated
  USING (user_id = lab.uid()) WITH CHECK (user_id = lab.uid());

-- 5.9 Audit log -- อ่านได้เฉพาะผู้มีสิทธิ์ audit.view ไม่เปิดเขียนให้ใครเลย
-- การเขียนเกิดใน fn_*/api_* ซึ่งเป็น SECURITY DEFINER และ trigger กันแก้/ลบอยู่แล้ว
DROP POLICY IF EXISTS p_read ON audit_logs;
CREATE POLICY p_read ON audit_logs FOR SELECT TO authenticated USING (lab.can('audit.view'));

-- 5.10 ค่าตั้งระบบ -- ค่าที่ทำเครื่องหมาย is_secret เห็นได้เฉพาะผู้ตั้งค่าระบบ
DROP POLICY IF EXISTS p_read  ON system_settings;
DROP POLICY IF EXISTS p_write ON system_settings;
CREATE POLICY p_read ON system_settings FOR SELECT TO authenticated
  USING ((is_secret = false AND lab.uid() IS NOT NULL) OR lab.can('setting.manage'));
CREATE POLICY p_write ON system_settings FOR ALL TO authenticated
  USING (lab.can('setting.manage')) WITH CHECK (lab.can('setting.manage'));

-- 5.11 document_counters -- ใช้ภายในโดย fn_next_doc_no เท่านั้น ไม่มี policy โดยเจตนา

-- =============================================================================
-- 6) สิทธิ์ระดับ GRANT
-- =============================================================================
-- RLS ตัดสินว่า "แถวไหน" GRANT ตัดสินว่า "ตารางไหน/คำสั่งไหน" ต้องถูกทั้งสองชั้น

REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT INSERT, UPDATE, DELETE ON
  buildings, room_types, rooms, room_resources, room_maintenance,
  approval_workflows, approval_workflow_steps,
  equipment_categories, equipment, equipment_units, equipment_maintenance,
  profiles, user_roles, user_permissions,
  roles, permissions, role_permissions, system_settings,
  booking_participants, booking_attachments, borrow_request_items
  TO authenticated;
GRANT UPDATE ON room_bookings, borrow_requests, notifications TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ฟังก์ชันตัวช่วย policy ต้องเรียกได้ เพราะ policy ทำงานในสิทธิ์ของผู้ query
REVOKE ALL ON SCHEMA lab FROM PUBLIC, anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA lab FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA lab TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA lab TO authenticated;

-- เปิดเฉพาะ api_* ให้หน้าเว็บเรียก (fn_* ถูก REVOKE ไปแล้วในข้อ 3)
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname LIKE 'api\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
  END LOOP;
END $$;

-- ตารางที่ไม่ควรให้หน้าเว็บแตะเลย
REVOKE ALL ON document_counters, app_sessions, audit_logs, borrow_transactions,
             equipment_condition_logs, booking_status_history,
             booking_approvals, borrow_approvals, borrow_item_units
  FROM authenticated;
GRANT SELECT ON audit_logs, borrow_transactions, equipment_condition_logs,
                booking_status_history, booking_approvals, borrow_approvals,
                borrow_item_units
  TO authenticated;

-- =============================================================================
-- 7) บันทึก audit อัตโนมัติสำหรับตารางข้อมูลหลัก
-- =============================================================================
--
-- ตารางธุรกรรมเขียนผ่าน api_* ซึ่งเรียก lab.audit() ให้แล้ว
-- แต่ตารางข้อมูลหลัก (ห้อง อุปกรณ์ ผู้ใช้ บทบาท ค่าตั้งระบบ) หน้าเว็บเขียน
-- เข้า PostgREST ตรง ๆ ตาม policy ถ้าพึ่งให้หน้าเว็บเรียกบันทึกเองหลังเขียนสำเร็จ
-- ผู้ใช้ที่มีสิทธิ์จะข้ามขั้นนั้นได้ หรือใส่ข้อความสรุปที่ไม่ตรงกับของจริง
-- จึงบังคับด้วย trigger ที่ฐานข้อมูล ข้ามไม่ได้ และ actor มาจาก auth.uid()
--
-- ตารางธุรกรรมไม่อยู่ในรายการนี้ เพื่อไม่ให้เกิดรายการ audit ซ้ำสองชั้น

CREATE OR REPLACE FUNCTION lab.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_id uuid; v_email text; v_key text; v_label text;
  v_before jsonb; v_after jsonb;
BEGIN
  SELECT id, email INTO v_id, v_email FROM public.profiles
   WHERE auth_user_id = auth.uid() LIMIT 1;

  IF TG_OP = 'DELETE' THEN
    v_before := to_jsonb(OLD); v_after := NULL;
  ELSIF TG_OP = 'UPDATE' THEN
    v_before := to_jsonb(OLD); v_after := to_jsonb(NEW);
    IF v_before = v_after THEN RETURN NULL; END IF;   -- ไม่มีอะไรเปลี่ยน ไม่ต้องบันทึก
  ELSE
    v_before := NULL; v_after := to_jsonb(NEW);
  END IF;

  -- หาคอลัมน์ที่อ่านเข้าใจได้ไว้ทำข้อความสรุป ไม่ทุกตารางมีครบ
  v_key := COALESCE(v_after->>'code', v_before->>'code',
                    v_after->>'key',  v_before->>'key',
                    v_after->>'email', v_before->>'email',
                    v_after->>'id'::text, v_before->>'id'::text, '-');
  v_label := COALESCE(v_after->>'name', v_before->>'name',
                      v_after->>'full_name', v_before->>'full_name', '');

  INSERT INTO public.audit_logs
    (actor_id, actor_email, action, entity_type, entity_id, summary, before_data, after_data)
  VALUES (
    v_id, v_email,
    TG_TABLE_NAME || '.' || lower(TG_OP),
    TG_TABLE_NAME,
    COALESCE(v_after->>'id', v_before->>'id', v_after->>'key', v_before->>'key'),
    CASE TG_OP WHEN 'INSERT' THEN 'เพิ่ม' WHEN 'UPDATE' THEN 'แก้ไข' ELSE 'ลบ' END
      || ' ' || TG_TABLE_NAME || ' ' || v_key
      || CASE WHEN v_label <> '' THEN ' (' || v_label || ')' ELSE '' END,
    v_before, v_after);
  RETURN NULL;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'buildings','room_types','rooms','room_resources','room_maintenance',
    'approval_workflows','approval_workflow_steps',
    'equipment_categories','equipment','equipment_units','equipment_maintenance',
    'profiles','user_roles','user_permissions',
    'roles','permissions','role_permissions','system_settings'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_lab_audit ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER trg_lab_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION lab.audit_row_change()', t);
  END LOOP;
END $$;

-- =============================================================================
-- จบไฟล์ — ตรวจผลด้วยคำสั่งในส่วนทดสอบของ docs/SECURITY_CHECKLIST.md
-- =============================================================================
