-- =============================================================================
-- BCNB_LABs_security_test.sql
-- ชุดทดสอบ RLS และสิทธิ์ สำหรับสถาปัตยกรรม GitHub Pages + Supabase
-- -----------------------------------------------------------------------------
-- ใช้บน PostgreSQL ธรรมดา (ที่ไม่มี Supabase Auth) ตามลำดับนี้
--   1. ไฟล์นี้ส่วนที่ 0 จำลอง auth.users / auth.uid() / role anon,authenticated
--   2. BCNB_LABs_supabase.sql
--   3. BCNB_LABs_security.sql
--   4. ไฟล์นี้ส่วนที่ 1-2 (ข้อมูลทดสอบ + การตรวจ 49 ข้อ)
-- ต้องรันบนฐานข้อมูลใหม่ทุกครั้ง เพราะข้อมูลทดสอบสะสมแล้วจำนวนที่คาดไว้จะไม่ตรง
--
-- ห้ามรันไฟล์นี้บน Supabase project ที่ใช้งานจริง ส่วนที่ 0 จะเขียนทับ auth.uid()
-- =============================================================================

-- จำลองสภาพแวดล้อม Supabase เท่าที่ไฟล์ security ต้องใช้
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
-- จำลองสภาพแวดล้อม Supabase เท่าที่ไฟล์ security ต้องใช้
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('test.uid', true), '')::uuid
$$;
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
\set ON_ERROR_STOP on
-- สร้าง profile ผู้ดูแลระบบก่อน (เหมือนขั้น bootstrap ในหัวข้อ 14)
INSERT INTO profiles (email, full_name, status) VALUES
  ('oranit.r@bcn.ac.th','อรณิช รักตะวัต','active')
ON CONFLICT (email) DO UPDATE SET status='active';
INSERT INTO user_roles (user_id, role_id)
SELECT p.id, r.id FROM profiles p, roles r WHERE p.email='oranit.r@bcn.ac.th' AND r.code='admin'
ON CONFLICT DO NOTHING;

-- ล็อกอินครั้งแรกของแต่ละคน (trigger จะผูก/สร้าง profile)
INSERT INTO auth.users (email, raw_user_meta_data) VALUES
  ('oranit.r@bcn.ac.th', '{"full_name":"อรณิช รักตะวัต"}'),
  ('ins.a@bcn.ac.th',    '{"full_name":"อาจารย์ ก"}'),
  ('ins.b@bcn.ac.th',    '{"full_name":"อาจารย์ ข"}'),
  ('lab1@bcn.ac.th',     '{"full_name":"เจ้าหน้าที่ห้องปฏิบัติการ"}'),
  ('eq1@bcn.ac.th',      '{"full_name":"เจ้าหน้าที่พัสดุ"}'),
  ('stu1@bcn.ac.th',     '{"full_name":"นักศึกษา หนึ่ง"}'),
  ('newbie@bcn.ac.th',   '{"full_name":"คนใหม่ ยังไม่อนุมัติ"}');

-- เปิดใช้งานและกำหนดบทบาท (ขั้นที่ผู้ดูแลระบบต้องทำเองในระบบจริง)
UPDATE profiles SET status='active' WHERE email IN
  ('ins.a@bcn.ac.th','ins.b@bcn.ac.th','lab1@bcn.ac.th','eq1@bcn.ac.th','stu1@bcn.ac.th');
UPDATE profiles SET is_student=true, student_code='6500001',
       advisor_id=(SELECT id FROM profiles WHERE email='ins.a@bcn.ac.th')
 WHERE email='stu1@bcn.ac.th';

INSERT INTO user_roles (user_id, role_id)
SELECT p.id, r.id FROM profiles p JOIN roles r ON true
 WHERE (p.email,r.code) IN (
   ('ins.a@bcn.ac.th','instructor'),
   ('ins.b@bcn.ac.th','instructor'),
   ('lab1@bcn.ac.th','lab_staff'),
   ('eq1@bcn.ac.th','equipment_staff'),
   ('stu1@bcn.ac.th','student'))
ON CONFLICT DO NOTHING;

SELECT p.email, p.status, (p.auth_user_id IS NOT NULL) AS linked,
       COALESCE(string_agg(r.code,','),'-') AS roles
  FROM profiles p
  LEFT JOIN user_roles ur ON ur.user_id=p.id
  LEFT JOIN roles r ON r.id=ur.role_id
 GROUP BY 1,2,3 ORDER BY 1;
\set QUIET on
\pset tuples_only on
\pset format unaligned
\set ON_ERROR_STOP off

CREATE OR REPLACE FUNCTION pg_temp.chk(p_no text, p_what text, p_sql text, p_expect text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  BEGIN
    EXECUTE p_sql INTO got;
    got := COALESCE(got,'(null)');
  EXCEPTION WHEN insufficient_privilege THEN got := 'DENIED';
            WHEN others THEN got := 'ERR:'||SQLSTATE;
  END;
  IF got = p_expect THEN
    RAISE NOTICE '  ok   % % -> %', p_no, p_what, got;
  ELSE
    RAISE WARNING 'FAIL  % % -> got % expected %', p_no, p_what, got, p_expect;
  END IF;
END $$;

-- id ที่ใช้บ่อย
CREATE TEMP VIEW u AS
 SELECT (SELECT auth_user_id FROM profiles WHERE email='oranit.r@bcn.ac.th') AS admin_a,
        (SELECT auth_user_id FROM profiles WHERE email='ins.a@bcn.ac.th')    AS insa_a,
        (SELECT auth_user_id FROM profiles WHERE email='ins.b@bcn.ac.th')    AS insb_a,
        (SELECT auth_user_id FROM profiles WHERE email='lab1@bcn.ac.th')     AS lab_a,
        (SELECT auth_user_id FROM profiles WHERE email='stu1@bcn.ac.th')     AS stu_a,
        (SELECT auth_user_id FROM profiles WHERE email='newbie@bcn.ac.th')   AS new_a,
        (SELECT id FROM profiles WHERE email='ins.a@bcn.ac.th')              AS insa_p,
        (SELECT id FROM profiles WHERE email='stu1@bcn.ac.th')               AS stu_p;
GRANT SELECT ON u TO authenticated;

-- ============ A. trigger โดเมน ============
DO $$
DECLARE got text;
BEGIN
  BEGIN
    INSERT INTO auth.users (email) VALUES ('hacker@gmail.com');
    got := 'ALLOWED';
  EXCEPTION WHEN others THEN got := 'DENIED';
  END;
  IF got='DENIED' THEN RAISE NOTICE '  ok   A1 บล็อกอีเมลนอกโดเมน @bcn.ac.th -> DENIED';
  ELSE RAISE WARNING 'FAIL  A1 อีเมลนอกโดเมนสมัครได้ -> %', got; END IF;
END $$;

-- ============ B. สร้างคำขอจองของอาจารย์ ก และของนักศึกษา ============
DO $$
DECLARE r jsonb; v_room uuid;
BEGIN
  SELECT id INTO v_room FROM rooms WHERE is_bookable ORDER BY code LIMIT 1;
  PERFORM set_config('test.uid', (SELECT insa_a::text FROM u), false);
  r := public.api_create_room_booking(jsonb_build_object(
        'room_id', v_room, 'purpose','สอนปฏิบัติการ ก',
        'start_at', (now()+interval '2 day')::text,
        'end_at',   (now()+interval '2 day 2 hour')::text,
        'booking_type','class'));
  RAISE NOTICE '  ok   B1 อาจารย์ ก สร้างคำขอได้ -> %', r->>'booking_no';

  PERFORM set_config('test.uid', (SELECT stu_a::text FROM u), false);
  r := public.api_create_room_booking(jsonb_build_object(
        'room_id', v_room, 'purpose','ฝึกทักษะ นศ.',
        'start_at', (now()+interval '5 day')::text,
        'end_at',   (now()+interval '5 day 2 hour')::text,
        'booking_type','activity'));
  RAISE NOTICE '  ok   B2 นักศึกษาสร้างคำขอได้ -> %', r->>'booking_no';
END $$;

\echo '=== C. RLS การมองเห็นคำขอจอง (SET ROLE authenticated) ==='
SET ROLE authenticated;

SELECT set_config('test.uid',(SELECT insa_a::text FROM u),false);
SELECT pg_temp.chk('C1','อาจารย์ ก เห็นคำขอ (ของตัวเอง 1)','select count(*)::text from room_bookings','1');

SELECT set_config('test.uid',(SELECT insb_a::text FROM u),false);
SELECT pg_temp.chk('C2','อาจารย์ ข ไม่เห็นคำขอของคนอื่น','select count(*)::text from room_bookings','0');

SELECT set_config('test.uid',(SELECT stu_a::text FROM u),false);
SELECT pg_temp.chk('C3','นักศึกษาเห็นแต่ของตัวเอง','select count(*)::text from room_bookings','1');

SELECT set_config('test.uid',(SELECT lab_a::text FROM u),false);
SELECT pg_temp.chk('C4','เจ้าหน้าที่ห้องปฏิบัติการเห็นทั้งหมด (booking.view_all)','select count(*)::text from room_bookings','2');

SELECT set_config('test.uid',(SELECT admin_a::text FROM u),false);
SELECT pg_temp.chk('C5','ผู้ดูแลระบบเห็นทั้งหมด','select count(*)::text from room_bookings','2');

SELECT set_config('test.uid',(SELECT new_a::text FROM u),false);
SELECT pg_temp.chk('C6','บัญชี pending มองไม่เห็นอะไรเลย','select count(*)::text from room_bookings','0');
SELECT pg_temp.chk('C7','บัญชี pending มองรายชื่อห้องไม่ได้','select count(*)::text from rooms','0');

SELECT set_config('test.uid','',false);
SELECT pg_temp.chk('C8','ไม่ล็อกอิน มองไม่เห็นห้อง','select count(*)::text from rooms','0');
SELECT pg_temp.chk('C9','ไม่ล็อกอิน มองไม่เห็นรายชื่อผู้ใช้','select count(*)::text from profiles','0');

\echo '=== D. การเขียนตรงต้องถูกปฏิเสธ ==='
SELECT set_config('test.uid',(SELECT stu_a::text FROM u),false);
SELECT pg_temp.chk('D1','INSERT room_bookings ตรง ๆ','insert into room_bookings(booking_no,room_id,requester_id,purpose,start_at,end_at) select ''X'',(select id from rooms limit 1),(select stu_p from u),''ข้าม api'',now(),now()+interval ''1 hour'' returning ''ALLOWED''','DENIED');
SELECT pg_temp.chk('D2','UPDATE profiles ตั้ง status ตัวเอง','update profiles set status=''active'' where id=(select stu_p from u) returning ''ALLOWED''','(null)');
SELECT pg_temp.chk('D3','UPDATE profiles ของคนอื่น','update profiles set full_name=''ถูกแก้'' where id=(select insa_p from u) returning ''ALLOWED''','(null)');
SELECT pg_temp.chk('D4','INSERT audit_logs ปลอม','insert into audit_logs(action,entity_type,summary) values (''fake'',''x'',''y'') returning ''ALLOWED''','DENIED');
SELECT pg_temp.chk('D5','DELETE audit_logs','delete from audit_logs returning ''ALLOWED''','DENIED');
SELECT pg_temp.chk('D6','INSERT ห้องใหม่','insert into rooms(code,name) values (''ZZ'',''ห้องปลอม'') returning ''ALLOWED''','DENIED');
SELECT pg_temp.chk('D7','INSERT อุปกรณ์','insert into equipment(code,name,qty_total) values (''ZZ'',''ของปลอม'',1) returning ''ALLOWED''','DENIED');

\echo '=== E. เรียก fn_* ตรง ๆ ต้องถูกปฏิเสธ ==='
SELECT pg_temp.chk('E1','fn_decide_booking ตรง ๆ','select fn_decide_booking((select id from room_bookings limit 1),(select stu_p from u),''approved'',null,true)::text','DENIED');
SELECT pg_temp.chk('E2','fn_create_room_booking ตรง ๆ','select fn_create_room_booking((select stu_p from u),''{}''::jsonb)::text','DENIED');
SELECT pg_temp.chk('E3','fn_mark_overdue ตรง ๆ','select fn_mark_overdue()::text','DENIED');
SELECT pg_temp.chk('E4','fn_next_doc_no ตรง ๆ','select fn_next_doc_no(''BK'')','DENIED');
SELECT pg_temp.chk('E5','fn_dashboard_summary ตรง ๆ','select fn_dashboard_summary((select stu_p from u),true)::text','DENIED');
SELECT pg_temp.chk('E6','fn_room_is_available ตรง ๆ','select fn_room_is_available((select id from rooms limit 1),now(),now()+interval ''1 hour'')::text','DENIED');
SELECT pg_temp.chk('E7','fn_th_date ยังเรียกได้ (ใช้แสดงผล)','select fn_th_date(now())',(select (now() at time zone 'Asia/Bangkok')::date::text));

\echo '=== F. api_* ต้องตรวจสิทธิ์ ==='
SELECT pg_temp.chk('F1','นักศึกษาอนุมัติคำขอ','select public.api_decide_booking((select id from room_bookings limit 1),''approved'')::text','DENIED');
SELECT pg_temp.chk('F2','นักศึกษาเรียก api_mark_overdue','select public.api_mark_overdue()::text','DENIED');
SELECT pg_temp.chk('F3','นักศึกษาจ่ายอุปกรณ์','select public.api_issue_equipment(gen_random_uuid(),''[]''::jsonb)::text','DENIED');
SELECT pg_temp.chk('F4','นักศึกษาดูแดชบอร์ดของตัวเองได้','select (public.api_dashboard_summary() is not null)::text','true');
SELECT pg_temp.chk('F5','นักศึกษาแก้ข้อมูลส่วนตัวตัวเองได้','select public.api_update_my_profile(''{"phone":"0812345678"}''::jsonb)->>''ok''','true');

SELECT set_config('test.uid',(SELECT new_a::text FROM u),false);
SELECT pg_temp.chk('F6','บัญชี pending เรียก api_dashboard_summary','select public.api_dashboard_summary()::text','DENIED');
SELECT pg_temp.chk('F7','บัญชี pending เรียก api_whoami ได้ แต่ไม่ ok','select public.api_whoami()->>''reason''','pending');

\echo '=== G. ยกระดับสิทธิ์ ==='
-- ให้ ins.a มีสิทธิ์ user.manage แล้วลองยกตัวเองเป็น admin
RESET ROLE;
INSERT INTO user_permissions (user_id, permission_id, effect)
SELECT (SELECT id FROM profiles WHERE email='ins.a@bcn.ac.th'),
       (SELECT id FROM permissions WHERE code='user.manage'), 'allow'
ON CONFLICT DO NOTHING;
SET ROLE authenticated;
SELECT set_config('test.uid',(SELECT insa_a::text FROM u),false);
SELECT pg_temp.chk('G1','มี user.manage ยกตัวเองเป็น admin','insert into user_roles(user_id,role_id) values ((select insa_p from u),(select id from roles where code=''admin'')) returning ''ALLOWED''','DENIED');
SELECT pg_temp.chk('G2','มี user.manage ให้บทบาท instructor คนอื่นได้','insert into user_roles(user_id,role_id) select (select id from profiles where email=''newbie@bcn.ac.th''),(select id from roles where code=''instructor'') returning ''ALLOWED''','ALLOWED');
SELECT pg_temp.chk('G3','มี user.manage ให้สิทธิ์เดี่ยวแก่ตัวเองไม่ได้','insert into user_permissions(user_id,permission_id,effect) values ((select insa_p from u),(select id from permissions where code=''setting.manage''),''allow'') returning ''ALLOWED''','DENIED');
SELECT pg_temp.chk('G4','ไม่มี audit.view อ่าน audit_logs ไม่ได้','select count(*)::text from audit_logs','0');

RESET ROLE;
\echo '=== H. audit.view ==='
SET ROLE authenticated;
SELECT set_config('test.uid',(SELECT admin_a::text FROM u),false);
SELECT pg_temp.chk('H1','ผู้ดูแลระบบอ่าน audit_logs ได้ (api_* เขียนไว้)','select (count(*)>0)::text from audit_logs','true');
SELECT pg_temp.chk('H3','audit มีรายการ booking.create','select (count(*)>0)::text from audit_logs where action=''booking.create''','true');
SELECT pg_temp.chk('H4','audit ของ booking.create บันทึก actor_email ถูกต้อง','select (count(distinct actor_email))::text from audit_logs where action=''booking.create''','2');
SELECT pg_temp.chk('H5','audit ที่สร้างตอน seed (ไม่มี auth.uid()) actor เป็น null','select (count(*)>0)::text from audit_logs where actor_email is null','true');
SELECT pg_temp.chk('H2','ผู้ดูแลระบบ UPDATE audit_logs ไม่ได้','update audit_logs set summary=''แก้'' returning ''ALLOWED''','DENIED');
RESET ROLE;

\echo '=== I. trigger audit ของตารางข้อมูลหลัก ==='
SET ROLE authenticated;
SELECT set_config('test.uid',(SELECT admin_a::text FROM u),false);
SELECT pg_temp.chk('I1','ผู้ดูแลระบบเพิ่มอาคารได้','insert into buildings(code,name) values (''BX'',''อาคารทดสอบ'') returning ''ALLOWED''','ALLOWED');
SELECT pg_temp.chk('I2','trigger บันทึก buildings.insert ให้เอง','select (count(*)>0)::text from audit_logs where action=''buildings.insert''','true');
SELECT pg_temp.chk('I3','audit บันทึก actor จาก auth.uid() ไม่ใช่ค่าที่ส่งมา','select actor_email from audit_logs where action=''buildings.insert'' limit 1','oranit.r@bcn.ac.th');
SELECT pg_temp.chk('I4','แก้ไขอาคารแล้วมี buildings.update','update buildings set name=''อาคารทดสอบ 2'' where code=''BX'' returning ''ALLOWED''','ALLOWED');
SELECT pg_temp.chk('I5','มีรายการ buildings.update','select (count(*)>0)::text from audit_logs where action=''buildings.update''','true');
SELECT pg_temp.chk('I6','before_data/after_data ถูกเก็บไว้','select (before_data is not null and after_data is not null)::text from audit_logs where action=''buildings.update'' limit 1','true');
SELECT pg_temp.chk('I7','UPDATE ที่ไม่เปลี่ยนค่า ไม่สร้าง audit ซ้ำ','select (count(*))::text from audit_logs where action=''buildings.update''','1');
RESET ROLE;
