# DATABASE_GUIDE — การสร้างฐานข้อมูล Supabase

## 1. สร้าง Project

1. เข้า https://supabase.com แล้วสร้าง Project ใหม่
   - Region: แนะนำ **Southeast Asia (Singapore)** เพื่อลด latency จากประเทศไทย
   - ตั้งรหัสผ่านฐานข้อมูลและเก็บไว้ในที่ปลอดภัย
2. รอจน Project พร้อมใช้งาน (ประมาณ 2 นาที)

## 2. แก้ไขไฟล์ SQL ก่อน Run

เปิด `database/BCNB_LABs_supabase.sql` แล้วแก้ **หัวข้อ 14** ที่ท้ายไฟล์

```sql
v_email text := lower('CHANGE-ME@bcn.ac.th');   -- <<< แก้เป็นอีเมลจริง
v_name  text := 'ผู้ดูแลระบบ BCNB-LABs';          -- <<< แก้เป็นชื่อจริง
```

ถ้าไม่แก้ สคริปต์จะขึ้น `WARNING` และ **ไม่สร้างบัญชีผู้ดูแลระบบให้** ซึ่งจะทำให้ไม่มีใครเข้าระบบได้

หากต้องการใช้ข้อมูลห้องจริงตั้งแต่ต้น ให้แก้หัวข้อ 13 (ข้อมูลตัวอย่าง LC 401–408) ด้วย
หรือจะลบทั้งบล็อกแล้วเพิ่มห้องผ่านหน้าเว็บภายหลังก็ได้

## 3. Run SQL

1. เปิด **SQL Editor** > **New query**
2. คัดลอกเนื้อหาทั้งไฟล์มาวาง แล้วกด **Run**
3. ไฟล์นี้ออกแบบให้รันซ้ำได้ (idempotent) หาก Run ซ้ำจะไม่สร้างข้อมูลซ้ำ

ตรวจผลลัพธ์

```sql
SELECT code, name_th FROM roles ORDER BY sort_order;
SELECT code, name FROM rooms ORDER BY code;
SELECT key, value FROM system_settings ORDER BY key;
SELECT p.email, r.code FROM profiles p
  JOIN user_roles ur ON ur.user_id = p.id
  JOIN roles r ON r.id = ur.role_id;
```

ควรได้ 6 บทบาท, ห้องตามที่ Seed ไว้, ค่าตั้งต้น 9 รายการ และผู้ดูแลระบบ 1 คน

## 4. นำค่าไปตั้งใน js/config.js

**Settings** > **API** และ **Settings** > **API Keys**

| ค่าใน Supabase | นำไปใส่ที่ | commit ลง repo ได้ไหม |
|---|---|---|
| Project URL | `js/config.js` > `SUPABASE_URL` | ได้ |
| **publishable** key (`sb_publishable_...`) | `js/config.js` > `SUPABASE_KEY` | ได้ |

> **คำเตือนที่สำคัญที่สุดของไฟล์นี้**
> Supabase มีคีย์สองชนิด และหยิบผิดตัวเท่ากับเปิดฐานข้อมูลทั้งวิทยาลัย
>
> * **publishable** (`sb_publishable_...`) — ไม่มีสิทธิ์ในตัวเอง ทุกคำขอยังถูก RLS บังคับ
>   เปิดเผยได้โดยการออกแบบ และ **ต้อง** commit ลง repo เพราะหน้าเว็บต้องใช้
> * **secret** (`sb_secret_...`) หรือ legacy `service_role` (`eyJ...`) — **ข้าม RLS ได้ทั้งหมด**
>   ห้ามใส่ใน `js/config.js` ห้ามใส่ในไฟล์ใด ๆ ใน repo ห้ามส่งทางแชต
>   ถ้าใส่ลงไป ใครเปิดหน้าเว็บก็กด View Source อ่านคีย์ แล้วอ่านและแก้ข้อมูล
>   บุคลากรและนักศึกษาทั้งวิทยาลัยได้ทันที โดยไม่ต้องล็อกอิน
>
> สถาปัตยกรรมนี้ไม่มีที่ใดต้องใช้ secret key เลย ถ้าพบว่าต้องใช้ แปลว่าออกแบบผิด

## 5. ER Diagram

```mermaid
erDiagram
    profiles ||--o{ user_roles : "มีบทบาท"
    roles ||--o{ user_roles : ""
    roles ||--o{ role_permissions : ""
    permissions ||--o{ role_permissions : ""
    profiles ||--o{ user_permissions : "สิทธิ์รายบุคคล"
    permissions ||--o{ user_permissions : ""
    profiles ||--o{ app_sessions : "session ของแอป"
    profiles ||--o{ profiles : "advisor_id (อาจารย์ที่ปรึกษา)"

    buildings ||--o{ rooms : "มีห้อง"
    room_types ||--o{ rooms : ""
    rooms ||--o{ room_resources : ""
    rooms ||--o{ room_maintenance : "ช่วงปิดปรับปรุง"

    approval_workflows ||--o{ approval_workflow_steps : "ลำดับขั้น"

    rooms ||--o{ room_bookings : "ถูกจอง"
    profiles ||--o{ room_bookings : "ผู้ขอ / ผู้รับรอง"
    approval_workflows ||--o{ room_bookings : ""
    room_bookings ||--o{ booking_approvals : "ขั้นอนุมัติ"
    room_bookings ||--o{ booking_status_history : "ประวัติสถานะ"
    room_bookings ||--o{ booking_attachments : ""
    room_bookings ||--o{ booking_participants : ""

    equipment_categories ||--o{ equipment : ""
    rooms ||--o{ equipment : "สถานที่จัดเก็บ"
    equipment ||--o{ equipment_units : "รายชิ้น"
    equipment ||--o{ equipment_maintenance : "ส่งซ่อม"

    profiles ||--o{ borrow_requests : "ผู้ยืม / ผู้รับรอง"
    approval_workflows ||--o{ borrow_requests : ""
    borrow_requests ||--o{ borrow_request_items : "รายการ"
    equipment ||--o{ borrow_request_items : ""
    borrow_request_items ||--o{ borrow_item_units : "ผูกรายชิ้น"
    equipment_units ||--o{ borrow_item_units : ""
    borrow_requests ||--o{ borrow_approvals : "ขั้นอนุมัติ"
    borrow_requests ||--o{ borrow_transactions : "จ่าย/คืน/ชำรุด/สูญหาย"
    equipment ||--o{ equipment_condition_logs : "ตรวจสภาพ"

    profiles ||--o{ notifications : ""
    profiles ||--o{ audit_logs : "ผู้กระทำ"
```

## 6. กลไกความถูกต้องที่ฝังอยู่ในฐานข้อมูล

### 6.1 กันการจองห้องทับซ้อน

```sql
ALTER TABLE room_bookings ADD CONSTRAINT ex_room_bookings_no_overlap
  EXCLUDE USING gist (
    room_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  )
  WHERE (status IN ('approved','in_use','completed'));
```

- `'[)'` = รวมเวลาเริ่มต้น ไม่รวมเวลาสิ้นสุด → จอง 09:00–12:00 และ 12:00–15:00 ต่อเนื่องกันได้
- ครอบเฉพาะสถานะที่ยึดครองห้องจริง คำขอที่ยังรออนุมัติจึงยื่นซ้อนกันได้หลายราย
  แต่ **อนุมัติได้เพียงรายเดียว** รายที่สองจะถูกฐานข้อมูลปฏิเสธและ `fn_decide_booking`
  จะแปลงเป็นข้อความภาษาไทยที่เข้าใจง่าย
- จุดสำคัญ: การตรวจด้วย `SELECT` แล้วค่อย `INSERT` ในโค้ดแอปกันไม่ได้
  เพราะผู้ใช้หลายคนกดพร้อมกันได้ และในสถาปัตยกรรมนี้โค้ดนั้นรันในเครื่องผู้ใช้
  ซึ่งแก้ได้ด้วย จึงต้องให้ฐานข้อมูลเป็นผู้ปฏิเสธเท่านั้น (race condition)

### 6.2 กันจำนวนอุปกรณ์ติดลบ

- `CHECK (qty_available >= 0)` และ CHECK อีก 6 คอลัมน์
- `CHECK` ยอดรวมทุกสถานะต้องไม่เกิน `qty_total`
- `fn_issue_equipment` / `fn_return_equipment` ใช้ `SELECT ... FOR UPDATE` ล็อกแถวอุปกรณ์
  ก่อนปรับยอดเสมอ ทำให้การจ่ายพร้อมกันหลายคนไม่ทำให้ยอดเพี้ยน
- อุปกรณ์รายชิ้นมี unique partial index กันไม่ให้ชิ้นเดียวถูกยืมค้างสองรายการพร้อมกัน

### 6.3 Audit Log แก้ไขไม่ได้

```sql
CREATE TRIGGER trg_audit_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION fn_audit_append_only();
```

trigger ทำงานแม้กับ `service_role` ซึ่ง bypass RLS ได้ จึงเป็นการป้องกันที่แท้จริง
ไม่ใช่เพียงการตั้ง policy ที่ผู้มีคีย์ระดับสูงข้ามได้

### 6.4 ลำดับการอนุมัติ

`fn_decide_booking` และ `fn_decide_borrow` ตรวจซ้ำว่าผู้กระทำคือผู้อนุมัติของขั้นตอนปัจจุบันจริง
(ตรงกับ `expected_user_id` หรือมีบทบาทตรงกับ `expected_role_id`) มิฉะนั้นปฏิเสธด้วย `ERRCODE 42501`

## 7. RLS และความปลอดภัย

หน้าเว็บต่อ Supabase โดยตรง ไม่มีชั้นเซิร์ฟเวอร์ที่เชื่อถือได้
**RLS คือด่านสิทธิ์เดียวที่เหลือ** ทุกค่าที่หน้าเว็บส่งมาถือว่าปลอมได้ทั้งหมด
ตัวตนที่เชื่อถือได้มีเพียง `auth.uid()` ซึ่ง Supabase Auth เป็นผู้รับรอง

### 7.1 สองไฟล์ ต้องรันทั้งคู่

| ไฟล์ | สร้างอะไร | ถ้ารันไม่ครบ |
|---|---|---|
| `BCNB_LABs_supabase.sql` | ตาราง constraint trigger `fn_*` seed · เปิด RLS โดยไม่มี policy | ปฏิเสธทุกอย่าง ใช้งานไม่ได้เลย |
| `BCNB_LABs_security.sql` | schema `lab` · policy 62 ข้อ · `api_*` · audit trigger | — |

รันไฟล์แรกอย่างเดียวแล้วเปิดเว็บ = ล็อกอินได้แต่มองไม่เห็นอะไรเลย ซึ่งปลอดภัย
แต่ถ้าแก้ปัญหานั้นด้วยการเขียน policy `USING (true)` เอง = เปิดฐานข้อมูลทั้งหมด
ให้รัน `BCNB_LABs_security.sql` เท่านั้น

### 7.2 ชั้นการป้องกันที่ได้

- `lab.me()` คืนค่าเฉพาะบัญชีสถานะ `active` บัญชี `pending` หรือ `suspended`
  จึงถูกทุก policy ปฏิเสธโดยอัตโนมัติ ไม่ต้องเขียนเงื่อนไขซ้ำ 31 ตาราง
- ตารางธุรกรรม (คำขอจอง คำขอยืม การอนุมัติ ประวัติ) เปิดเฉพาะ `SELECT`
  การเขียนถูกถอนสิทธิ์ระดับ `GRANT` ต้องผ่าน `api_*` เท่านั้น
  จึงข้ามการตรวจเวลาทับ สต็อก และลำดับขั้นอนุมัติไม่ได้
- `fn_*` ทุกตัวถูก `REVOKE ALL ... FROM PUBLIC, anon, authenticated`
  ข้อนี้พลาดง่ายที่สุด เพราะ PostgreSQL ให้ `EXECUTE` แก่ `PUBLIC`
  เป็นค่าตั้งต้นของทุกฟังก์ชันที่สร้างใหม่ การ REVOKE จาก `anon`
  กับ `authenticated` อย่างเดียว **ไม่มีผล** ยืนยันได้จาก `pg_proc.proacl`
  ที่ยังมี `=X/postgres` ค้างอยู่
- ผู้มีสิทธิ์ `user.manage` ให้บทบาท `admin` แก่ใครไม่ได้ เว้นแต่เป็น `admin` เอง
  (เงื่อนไขใน policy `p_write` ของ `user_roles`) ไม่เช่นนั้นจะยกตัวเองได้ทันที
- `profiles` ไม่เปิด `UPDATE` ให้ผู้ใช้แก้แถวตัวเอง เพราะ RLS ไม่คุมระดับคอลัมน์
  ถ้าเปิด ผู้ใช้จะตั้ง `status='active'` หรือเปลี่ยน `email` ของตัวเองได้
  การแก้ข้อมูลส่วนตัวใช้ `api_update_my_profile()` ที่จำกัดคอลัมน์ไว้แล้ว

### 7.3 ตรวจผลด้วยของจริง

```bash
# บน PostgreSQL ที่ไม่มี Supabase Auth — ไฟล์ทดสอบจำลอง auth.uid() ให้
psql -d ฐานข้อมูลใหม่ -f database/BCNB_LABs_security_test.sql
```

ต้องได้ 60 ข้อผ่านทั้งหมด **ห้ามรันไฟล์นี้บน project ที่ใช้งานจริง**
เพราะส่วนที่ 0 เขียนทับ `auth.uid()`

## 8. สำรองข้อมูลและการกู้คืน

- Supabase มี automated backup ตาม plan ที่ใช้ — ตรวจรอบการสำรองใน Project Settings > Database
- แนะนำให้ทำ manual export รายเดือนเพิ่ม: **Database** > **Backups** หรือใช้
  `pg_dump` ผ่าน connection string แล้วเก็บไฟล์ไว้ใน Google Drive ของวิทยาลัย
- ทดสอบการกู้คืนอย่างน้อยปีละครั้ง โดย restore ลง project ทดสอบ ไม่ใช่ project จริง
- ข้อมูลธุรกรรมใช้ soft delete / สถานะยกเลิก ไม่มีการลบจริง จึงย้อนดูได้เสมอ

## 9. งานประจำวัน

ฟังก์ชัน `fn_mark_overdue()` ทำสามอย่าง

1. เปลี่ยนสถานะคำขอยืมที่เลยกำหนดเป็น `overdue` และแจ้งเตือนผู้ยืม
2. แจ้งเตือนล่วงหน้า 24 ชั่วโมงสำหรับรายการที่ใกล้ครบกำหนด (กันแจ้งซ้ำในรอบ 20 ชั่วโมง)
3. ปิดรายการจองที่ผ่านพ้นเวลาแล้วเป็น `completed`

**ยังต้องเรียกด้วยมือ** — เป็นงานค้างที่ต้องทำก่อนเปิดใช้จริง

เดิมเรียกผ่าน Time-driven Trigger ของ Apps Script เมื่อเลิกใช้ Apps Script
ไม่มีอะไรเรียกฟังก์ชันนี้แล้ว คำขอที่เลยกำหนดคืนจะไม่เปลี่ยนเป็น `overdue` เอง
และรายงานค้างคืนจะไม่ตรงกับความจริง

ทางเลือกที่ถูกต้องสองทาง

1. **pg_cron ใน Supabase** (แนะนำ) ทำงานในฐานข้อมูล ไม่พึ่งอะไรภายนอก
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_cron;
   SELECT cron.schedule('bcnb-labs-mark-overdue', '0 1 * * *',
                        $$SELECT public.fn_mark_overdue()$$);
   ```
   เวลา `0 1 * * *` เป็น UTC = 08:00 ตามเวลาไทย
2. **GitHub Actions ตั้งเวลา** เรียก `api_mark_overdue()` ด้วยบัญชีผู้ดูแลระบบ
   ทางนี้ต้องเก็บ credential ไว้ใน repo secrets และ repo นี้เป็น public
   จึงเสี่ยงกว่าและไม่แนะนำ

ระหว่างที่ยังไม่ได้ตั้ง ผู้ดูแลระบบกด `api_mark_overdue()` จากหน้าตั้งค่าระบบได้
(เฉพาะบทบาท `admin`)
