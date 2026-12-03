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

## 4. นำค่าไปตั้งใน Apps Script

**Project Settings** > **Data API** (หรือ **API**)

| ค่าใน Supabase | นำไปใส่ที่ |
|---|---|
| Project URL | Script Property `SUPABASE_URL` |
| `service_role` secret | Script Property `SUPABASE_SERVICE_ROLE_KEY` |

> **คำเตือน** `service_role` key ข้าม RLS ได้ทั้งฐานข้อมูล ห้ามนำไปวางในโค้ดฝั่ง Browser
> ห้ามส่งทางแชต และห้าม commit ลง Git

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
  เพราะ Apps Script รันหลาย instance พร้อมกันได้ (race condition)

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

### 6.4 ลำดับการอนุมัติ

`fn_decide_booking` และ `fn_decide_borrow` ตรวจซ้ำว่าผู้กระทำคือผู้อนุมัติของขั้นตอนปัจจุบันจริง
(ตรงกับ `expected_user_id` หรือมีบทบาทตรงกับ `expected_role_id`) มิฉะนั้นปฏิเสธด้วย `ERRCODE 42501`

## 7. RLS และความปลอดภัย

- เปิด RLS ทุกตาราง **โดยไม่สร้าง policy** = ปฏิเสธ `anon` และ `authenticated` ทั้งหมด
  ซึ่งเป็นสิ่งที่ต้องการ เพราะ Browser ไม่ได้ต่อ Supabase โดยตรง
- `REVOKE ALL ... FROM anon, authenticated` บนทุกตาราง ฟังก์ชัน และ sequence
- ระบบเข้าถึงผ่าน GAS ด้วย `service_role` ซึ่ง bypass RLS โดยออกแบบ
  **ดังนั้นความปลอดภัยทั้งหมดอยู่ที่การตรวจสิทธิ์ใน GAS** — ดู `SECURITY_CHECKLIST.md`
- หากภายหลังต้องการให้ Browser ต่อ Supabase ตรง ต้องใช้ `anon` key และเขียน policy
  ที่จำกัดสิทธิ์ตามผู้ใช้จริงก่อนเท่านั้น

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

เรียกผ่าน Time-driven Trigger ของ Apps Script (`dailyMaintenanceJob`) — ดู `GAS_SETUP_GUIDE.md`
