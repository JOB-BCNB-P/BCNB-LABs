# BCNB-LABs

ระบบบริหารจัดการห้องปฏิบัติการและอุปกรณ์
**วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ**

จองห้องปฏิบัติการพยาบาลพร้อมการอนุมัติหลายระดับ และบริหารการยืม–คืนอุปกรณ์
พัฒนาเป็น Google Apps Script Web App ต่อกับ Supabase PostgreSQL

---

## สถาปัตยกรรม

```
Browser (HtmlService)
      │  google.script.run
      ▼
Google Apps Script  ── ยืนยันตัวตน + ตรวจสิทธิ์ + Validate + Audit
      │  UrlFetchApp + secret key (Script Properties)
      ▼
Supabase PostgreSQL ── Constraint / RPC / Trigger (ชั้นความถูกต้องของข้อมูล)
```

| ชั้น | รับผิดชอบ |
|---|---|
| Browser | แสดงผลและความสะดวก **ไม่ใช่ชั้นความปลอดภัย** |
| Apps Script | ยืนยันตัวตน Google Workspace, ตรวจสิทธิ์, บันทึก Audit Log |
| PostgreSQL | กันจองซ้อน, กันสต็อกติดลบ, บังคับลำดับอนุมัติ, Audit Log แก้ไม่ได้ |

**การยืนยันตัวตน** ใช้ `Session.getActiveUser().getEmail()` ร่วมกับการ Deploy แบบ
`Execute as: User accessing` + `Who has access: โดเมนของวิทยาลัย`
จึงจำกัดเฉพาะบัญชี `@bcn.ac.th` โดยไม่ต้องมี Google OAuth Client ID

---

## โครงสร้าง repository

| โฟลเดอร์ | เนื้อหา |
|---|---|
| `database/` | `BCNB_LABs_supabase.sql` — Schema, RPC, Trigger, RLS, Seed ครบในไฟล์เดียว |
| `gas/` | โค้ด Apps Script ทั้งหมด (15 `.gs` + 11 `.html` + `appsscript.json`) |
| `docs/` | คู่มือติดตั้ง ใช้งาน ทดสอบ และ Security Checklist |
| `templates/` | เทมเพลต CSV สำหรับนำเข้าทะเบียนอุปกรณ์ |

## เริ่มต้นที่ไหน

| ต้องการ | อ่านไฟล์ |
|---|---|
| ภาพรวมและข้อจำกัดของระบบ | [`docs/README.md`](docs/README.md) |
| ติดตั้งฐานข้อมูล + ER Diagram | [`docs/DATABASE_GUIDE.md`](docs/DATABASE_GUIDE.md) |
| ติดตั้งและ Deploy Apps Script | [`docs/GAS_SETUP_GUIDE.md`](docs/GAS_SETUP_GUIDE.md) |
| ตารางสิทธิ์แต่ละบทบาท | [`docs/PERMISSION_MATRIX.md`](docs/PERMISSION_MATRIX.md) |
| Workflow การอนุมัติ | [`docs/WORKFLOW.md`](docs/WORKFLOW.md) |
| คู่มือผู้ใช้ / ผู้ดูแลระบบ | [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md) · [`docs/ADMIN_MANUAL.md`](docs/ADMIN_MANUAL.md) |
| ชุดทดสอบ | [`docs/TEST_CASES.md`](docs/TEST_CASES.md) |
| ตรวจก่อนเปิดใช้งานจริง | [`docs/SECURITY_CHECKLIST.md`](docs/SECURITY_CHECKLIST.md) |

---

## สิ่งที่ต้องตั้งค่าเอง (ไม่มีอยู่ใน repository นี้)

ระบบไม่มีค่า Secret ใดฝังในโค้ด ต้องตั้งที่ **Apps Script > Project Settings > Script Properties**

| Property | คำอธิบาย | บังคับ |
|---|---|---|
| `SUPABASE_URL` | Project URL ของ Supabase | ใช่ |
| `SUPABASE_SERVICE_ROLE_KEY` | secret key (`sb_secret_...`) หรือ legacy `service_role` | ใช่ |
| `ALLOWED_DOMAINS` | ค่าเริ่มต้น `bcn.ac.th` | ไม่ |
| `SESSION_HOURS` | ค่าเริ่มต้น `8` | ไม่ |
| `DEBUG_MODE` | `true` เฉพาะตอนแก้ปัญหา | ไม่ |

อ่าน [`SECURITY.md`](SECURITY.md) ก่อน commit ทุกครั้ง

---

## พัฒนาต่อด้วย clasp (ไม่บังคับ)

ซิงก์โค้ดระหว่าง repo นี้กับ Apps Script โดยไม่ต้องคัดลอกวางทีละไฟล์

```bash
npm install -g @google/clasp
clasp login

cp .clasp.json.example .clasp.json
# แก้ scriptId ในไฟล์ (หาได้จาก Apps Script > Project Settings > IDs)

clasp push     # ส่งโค้ดจาก repo ขึ้น Apps Script
clasp pull     # ดึงโค้ดจาก Apps Script ลง repo
```

`.clasp.json` อยู่ใน `.gitignore` เพราะ scriptId ผูกกับโปรเจกต์เฉพาะเครื่อง

---

## สถานะการทดสอบ

| ส่วน | สถานะ |
|---|---|
| ฐานข้อมูล | รันบน PostgreSQL 16 จริง — 33 ตาราง, RLS ครบทุกตาราง, ทดสอบ 20 กรณีผ่านทั้งหมด |
| Frontend | ทดสอบระดับ DOM 31 รายการ ผ่านทั้งหมด ไม่มี JavaScript error |
| Backend (GAS) | ตรวจ syntax และความสอดคล้องของ API 39 ตัวครบ **ยังไม่ได้รันกับ Supabase จริง** |
| การยืนยันตัวตนจริง | **ยังไม่ได้ทดสอบ** ต้องทำตาม `docs/TEST_CASES.md` ส่วนที่ 1 |

กรณีทดสอบที่สำคัญซึ่งผ่านแล้ว: กันการจองซ้อนแบบ race condition (`EXCLUDE USING gist`),
กันสต็อกติดลบและการจ่ายซ้ำ (`SELECT ... FOR UPDATE`), กันการอนุมัติข้ามสิทธิ์,
บังคับให้อาจารย์รับรองคำขอนักศึกษาก่อน, Audit Log แก้ไขไม่ได้

---

## ข้อจำกัดที่ต้องทราบ

1. **ซ้ำซ้อนกับระบบจองห้องเดิมของวิทยาลัย** (`app.bcn.ac.th/bcnbroomreservation`)
   ซึ่งไม่มี API ให้เชื่อมต่อ ระบบนี้จึงตรวจจับการจองซ้อนข้ามระบบไม่ได้
   ต้องจัดการด้วยกระบวนการ — ดู `docs/SECURITY_CHECKLIST.md` ข้อ 1
2. **แจ้งเตือนภายในแอปเท่านั้น** ยังไม่ได้เชื่อม Email หรือ LINE
3. **บัญชีนักศึกษายังปิดอยู่** รอนโยบายของวิทยาลัย
4. **ผู้มีสิทธิ์แก้ไขโปรเจกต์ Apps Script อ่าน secret key ได้** จึงต้องจำกัดสิทธิ์ Editor

---

## License

ใช้ภายในวิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ
