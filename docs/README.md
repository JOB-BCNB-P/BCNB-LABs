# BCNB-LABs
## ระบบบริหารจัดการห้องปฏิบัติการและอุปกรณ์ วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ

ระบบศูนย์กลางสำหรับจองห้องปฏิบัติการพยาบาล อนุมัติหลายระดับ และบริหารการยืม–คืนอุปกรณ์
พัฒนาเป็น Google Apps Script Web App ต่อกับฐานข้อมูล Supabase PostgreSQL

---

## 1. สถาปัตยกรรม

```
Browser (HTML/CSS/JS ใน HtmlService)
        │  google.script.run
        ▼
Google Apps Script  ── ด่านตรวจตัวตน + สิทธิ์ + Validate + Audit
        │  UrlFetchApp + service_role key (เก็บใน Script Properties)
        ▼
Supabase PostgreSQL ── ด่านความถูกต้องของข้อมูล (Constraint / RPC / Trigger)
```

หลักการที่ยึดตลอดทั้งระบบ

| ชั้น | รับผิดชอบ |
|---|---|
| Browser | แสดงผลและความสะดวกในการใช้งาน **ไม่ใช่** ชั้นความปลอดภัย |
| Google Apps Script | ยืนยันตัวตน ตรวจสิทธิ์ ตรวจข้อมูล บันทึก Audit Log |
| PostgreSQL | กันจองซ้อน กันสต็อกติดลบ บังคับลำดับอนุมัติ บังคับ Audit Log แก้ไขไม่ได้ |

สิ่งสำคัญที่ **ไม่** พึ่งชั้นใดชั้นเดียว

- **การจองซ้อน** กันด้วย `EXCLUDE USING gist` ที่ฐานข้อมูล ไม่ใช่การตรวจด้วย JavaScript
- **สต็อกติดลบ** กันด้วย `CHECK (qty_available >= 0)` + `SELECT ... FOR UPDATE` ใน RPC
- **การอนุมัติแทนผู้อื่น** กันทั้งที่ GAS และตรวจซ้ำในฟังก์ชันฐานข้อมูล

---

## 2. โครงสร้างไฟล์ที่ส่งมอบ

```
BCNB-LABs/
├─ database/
│  └─ BCNB_LABs_supabase.sql     SQL ครบทั้งระบบ (Schema + RPC + Trigger + RLS + Seed)
├─ gas/                           โค้ด Google Apps Script ทั้งหมด (คัดลอกไปวางใน Editor)
│  ├─ Code.gs        doGet, routing และ API ทั้งหมดที่ Browser เรียกได้
│  ├─ Config.gs      อ่าน Script Properties
│  ├─ Auth.gs        ยืนยันตัวตน Google + Session ของแอป
│  ├─ Authorization.gs  ตรวจบทบาทและสิทธิ์
│  ├─ Supabase.gs    เรียก Supabase REST / RPC
│  ├─ Utils.gs       Response, Validation, วันที่ไทย
│  ├─ Audit.gs       บันทึกประวัติ
│  ├─ Dashboard.gs / Rooms.gs / Bookings.gs / Equipment.gs
│  ├─ BorrowReturn.gs / Reports.gs / Notifications.gs / Admin.gs
│  ├─ Index.html     โครงหน้าเว็บ
│  ├─ Styles.html    CSS ทั้งหมด (Glassmorphism + Light/Dark + Responsive)
│  ├─ Components.html  ไอคอนและคอมโพเนนต์ที่ใช้ซ้ำ
│  ├─ Scripts.html   แกน SPA (router, api, theme, session)
│  ├─ Login.html     หน้าเข้าสู่ระบบ
│  └─ Page_*.html    หน้าแต่ละโมดูล
├─ templates/
│  └─ equipment_import_template.csv
└─ docs/
   ├─ README.md              ไฟล์นี้
   ├─ DATABASE_GUIDE.md      วิธีสร้างฐานข้อมูล + ER Diagram
   ├─ GAS_SETUP_GUIDE.md     วิธีสร้างโปรเจกต์และ Deploy
   ├─ PERMISSION_MATRIX.md   ตารางสิทธิ์
   ├─ WORKFLOW.md            Workflow จองห้องและยืม–คืน
   ├─ USER_MANUAL.md         คู่มือผู้ใช้แยกตามบทบาท
   ├─ ADMIN_MANUAL.md        คู่มือผู้ดูแลระบบ
   ├─ TEST_CASES.md          ชุดทดสอบ
   └─ SECURITY_CHECKLIST.md  รายการตรวจก่อนเปิดใช้งานจริง
```

---

## 3. ติดตั้งโดยสรุป (รายละเอียดอยู่ในคู่มือแต่ละไฟล์)

| ลำดับ | สิ่งที่ต้องทำ | คู่มือ |
|---|---|---|
| 1 | สร้าง Supabase project และ Run `BCNB_LABs_supabase.sql` | `DATABASE_GUIDE.md` |
| 2 | แก้อีเมลผู้ดูแลระบบในหัวข้อ 14 ของไฟล์ SQL **ก่อน** Run | `DATABASE_GUIDE.md` |
| 3 | สร้างโปรเจกต์ Apps Script และวางไฟล์ทั้งหมดในโฟลเดอร์ `gas/` | `GAS_SETUP_GUIDE.md` |
| 4 | ตั้ง Script Properties: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `GAS_SETUP_GUIDE.md` |
| 5 | ตั้ง Timezone ของโปรเจกต์เป็น `Asia/Bangkok` | `GAS_SETUP_GUIDE.md` |
| 6 | Deploy เป็น Web App: **Execute as: User accessing** + **Who has access: bcn.ac.th** | `GAS_SETUP_GUIDE.md` |
| 7 | ตั้ง Time-driven Trigger รายวันให้ `dailyMaintenanceJob` | `GAS_SETUP_GUIDE.md` |
| 8 | ทดสอบตาม `TEST_CASES.md` และตรวจ `SECURITY_CHECKLIST.md` | — |

---

## 4. สิ่งที่ต้องตั้งค่าเองทั้งหมด

ระบบ **ไม่มี** ค่า Secret ใดฝังอยู่ในโค้ด ผู้ติดตั้งต้องกำหนดค่าเหล่านี้เอง

| ค่า | ตั้งที่ไหน | บังคับ |
|---|---|---|
| `SUPABASE_URL` | Apps Script > Project Settings > Script Properties | ใช่ |
| `SUPABASE_SERVICE_ROLE_KEY` | เช่นเดียวกัน | ใช่ |
| `ALLOWED_DOMAINS` | เช่นเดียวกัน (ไม่ตั้งจะใช้ `bcn.ac.th`) | ไม่ |
| `SESSION_HOURS` | เช่นเดียวกัน (ค่าเริ่มต้น 8) | ไม่ |
| `DEBUG_MODE` | เช่นเดียวกัน (`true` เพื่อ log ละเอียด) | ไม่ |
| อีเมลผู้ดูแลระบบคนแรก | หัวข้อ 14 ในไฟล์ SQL | ใช่ |
| ข้อมูลอาคาร/ห้องจริง | หน้า **รายการห้องปฏิบัติการ** หรือแก้ Seed ในไฟล์ SQL | ใช่ |
| ผู้อนุมัติแต่ละขั้น | กำหนดผ่าน **บทบาท** ในหน้าผู้ใช้และบทบาท | ใช่ |
| ทะเบียนอุปกรณ์ | นำเข้าด้วย CSV (`templates/equipment_import_template.csv`) | ใช่ |

---

## 5. ข้อจำกัดที่ต้องทราบก่อนใช้งานจริง

ส่วนนี้เขียนไว้อย่างตรงไปตรงมาเพื่อไม่ให้เกิดความเข้าใจผิด

1. **ยังไม่ได้เชื่อมต่อระบบจริง** โค้ดชุดนี้ยังไม่เคยรันกับ Supabase หรือบัญชี Google Workspace
   ของวิทยาลัย ต้องตั้งค่าและทดสอบตาม `TEST_CASES.md` ก่อนประกาศใช้
2. **ซ้ำซ้อนกับระบบจองห้องเดิม** วิทยาลัยมีระบบที่ `app.bcn.ac.th/bcnbroomreservation`
   ครอบคลุมห้อง LC 401–408 และไม่มี API ให้เชื่อมต่อ ระบบนี้จึง **ตรวจจับการจองซ้อนข้ามระบบไม่ได้**
   มีช่อง `rooms.external_ref` ไว้ให้บันทึกรหัสอ้างอิง แต่การตรวจสอบต้องทำด้วยกระบวนการของคน
   ดูมาตรการที่แนะนำใน `SECURITY_CHECKLIST.md` ข้อ 1
3. **การแจ้งเตือนภายในแอปเท่านั้น** ยังไม่ได้ส่ง Email หรือ LINE โครงสร้างข้อมูลรองรับไว้แล้ว
   แต่ต้องเขียนส่วนเชื่อมต่อและทดสอบเพิ่มก่อน
4. **บัญชีนักศึกษายังปิดอยู่** (`student_login_enabled = false`) โครงสร้างและ Workflow
   รองรับครบ แต่ต้องมีนโยบายของวิทยาลัยก่อนเปิด
5. **service_role key อ่านได้โดยผู้ที่มีสิทธิ์แก้ไขโปรเจกต์ Apps Script** จึงต้องจำกัดสิทธิ์
   Editor ของโปรเจกต์ให้น้อยที่สุด และ rotate key เมื่อมีคนออกจากตำแหน่ง
6. **ไม่มีการชำระเงินออนไลน์** ค่าปรับหรือการชดใช้บันทึกเป็นข้อมูลเท่านั้น
7. **รีเฟรชหน้าเว็บแล้วต้องกดเข้าสู่ระบบใหม่** เพราะ token ของแอปเก็บในหน่วยความจำ ไม่เก็บใน
   localStorage โดยตั้งใจ (Google ยืนยันตัวตนให้อยู่แล้ว การกดเข้าใหม่ใช้เวลาไม่ถึงวินาที)

---

## 6. สถานะการพัฒนา

| ส่วน | สถานะ | หมายเหตุ |
|---|---|---|
| ฐานข้อมูลและ RPC | เสร็จ และผ่านการทดสอบบน PostgreSQL 16 | 33 ตาราง, ทดสอบกันจองซ้อน/สต็อก/สิทธิ์ผ่าน |
| Backend (GAS) | เสร็จ ยังไม่ได้รันกับ Supabase จริง | ตรวจ syntax และความสอดคล้องของชื่อฟังก์ชันแล้ว |
| Frontend | เสร็จ ผ่านการทดสอบ DOM 31 รายการ ไม่มี JS error | ยังไม่ได้ทดสอบบนอุปกรณ์จริง |
| การแจ้งเตือนภายนอก | ยังไม่ทำ | เตรียมโครงสร้างไว้ |
| บัญชีนักศึกษา | โครงสร้างเสร็จ ปิดการใช้งานไว้ | รอนโยบาย |
