# BCNB-LABs

ระบบบริหารจัดการห้องปฏิบัติการและอุปกรณ์
**วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ**

จองห้องปฏิบัติการพยาบาลพร้อมการอนุมัติหลายระดับ และบริหารการยืม–คืนอุปกรณ์
เป็นหน้าเว็บแบบ static บน GitHub Pages ต่อกับ Supabase PostgreSQL โดยตรง

---

## สถาปัตยกรรม

```
Browser (GitHub Pages — static HTML/CSS/JS)
      │  supabase-js : publishable key + JWT ของผู้ล็อกอิน
      ▼
Supabase PostgreSQL
      ├── Supabase Auth + Google OAuth   ยืนยันตัวตน (@bcn.ac.th)
      ├── RLS policy 62 ข้อ / 31 ตาราง   เห็นแถวไหนได้
      ├── ฟังก์ชัน api_* (SECURITY DEFINER) ทำรายการอะไรได้
      ├── Constraint / Trigger            กันจองซ้อน กันสต็อกติดลบ
      └── audit_logs (append-only)        ร่องรอยที่แก้และลบไม่ได้
```

**ไม่มีชั้นเซิร์ฟเวอร์ที่เชื่อถือได้** นี่คือข้อที่ต่างจากสถาปัตยกรรมเดิมมากที่สุด
ทุกค่าที่ส่งจากหน้าเว็บถือว่าปลอมได้ทั้งหมด ตัวตนที่เชื่อถือได้มีเพียง `auth.uid()`
ซึ่ง Supabase Auth เป็นผู้รับรอง

| ชั้น | รับผิดชอบ | เป็นชั้นความปลอดภัยไหม |
|---|---|---|
| Browser (`js/`) | แสดงผล ตรวจค่าให้ผู้ใช้กรอกถูก ซ่อนเมนูตามสิทธิ์ | **ไม่ใช่** ผู้ใช้แก้ได้ทั้งหมด |
| Supabase Auth | ยืนยันว่าเป็นบัญชี `@bcn.ac.th` จริง | ใช่ |
| RLS + `api_*` | ตรวจสิทธิ์ทุกครั้งที่อ่านและเขียน | ใช่ ด่านเดียวที่เหลือ |
| Constraint / Trigger | ความถูกต้องของข้อมูลและ audit | ใช่ |

**การยืนยันตัวตน** ใช้ Supabase Auth + Google OAuth
พารามิเตอร์ `hd=bcn.ac.th` ที่ส่งไปกับคำขอ OAuth เป็นเพียงตัวช่วยกรองบัญชีในหน้าจอ
ผู้ใช้แก้ URL ข้ามได้ **ด่านจริงคือ trigger `lab.handle_new_auth_user()`**
ซึ่งปฏิเสธการสร้างบัญชีของอีเมลนอกโดเมนที่ชั้นฐานข้อมูล

บัญชีใหม่ที่ล็อกอินครั้งแรกได้สถานะ `pending` และยังไม่มีบทบาทใด ๆ
ผู้ดูแลระบบต้องเปลี่ยนเป็น `active` และกำหนดบทบาทก่อนจึงจะใช้งานได้ (invite-first)

---

## โครงสร้าง repository

| โฟลเดอร์ | เนื้อหา |
|---|---|
| `database/BCNB_LABs_supabase.sql` | Schema 33 ตาราง, Constraint, Trigger, `fn_*`, Seed |
| `database/BCNB_LABs_security.sql` | schema `lab`, RLS policy, `api_*`, audit trigger — **ต้องรันต่อจากไฟล์แรก** |
| `database/BCNB_LABs_security_test.sql` | ชุดทดสอบสิทธิ์ 60 ข้อ สำหรับ PostgreSQL ที่ไม่มี Supabase Auth |
| `index.html` · `css/` · `js/` | หน้าเว็บ static ที่ deploy ขึ้น GitHub Pages |
| `js/config.js` | Supabase URL + publishable key (เปิดเผยได้โดยการออกแบบ) |
| `docs/` | คู่มือติดตั้ง ใช้งาน ทดสอบ และ Security Checklist |
| `templates/` | เทมเพลต CSV สำหรับนำเข้าทะเบียนอุปกรณ์ |

## เริ่มต้นที่ไหน

| ต้องการ | อ่านไฟล์ |
|---|---|
| ภาพรวมและข้อจำกัดของระบบ | [`docs/README.md`](docs/README.md) |
| ติดตั้งฐานข้อมูล + ER Diagram | [`docs/DATABASE_GUIDE.md`](docs/DATABASE_GUIDE.md) |
| ตั้งค่า Supabase Auth + Google OAuth และ GitHub Pages | [`docs/DEPLOY_GUIDE.md`](docs/DEPLOY_GUIDE.md) |
| ตารางสิทธิ์แต่ละบทบาท | [`docs/PERMISSION_MATRIX.md`](docs/PERMISSION_MATRIX.md) |
| Workflow การอนุมัติ | [`docs/WORKFLOW.md`](docs/WORKFLOW.md) |
| คู่มือผู้ใช้ / ผู้ดูแลระบบ | [`docs/USER_MANUAL.md`](docs/USER_MANUAL.md) · [`docs/ADMIN_MANUAL.md`](docs/ADMIN_MANUAL.md) |
| ชุดทดสอบ | [`docs/TEST_CASES.md`](docs/TEST_CASES.md) |
| ตรวจก่อนเปิดใช้งานจริง | [`docs/SECURITY_CHECKLIST.md`](docs/SECURITY_CHECKLIST.md) |

---

## สิ่งที่ต้องตั้งค่าเอง

แก้ `js/config.js` สองค่า

| ค่า | หาได้จาก | commit ลง repo ได้ไหม |
|---|---|---|
| `SUPABASE_URL` | Supabase > Settings > API > Project URL | ได้ |
| `SUPABASE_KEY` | Supabase > Settings > API Keys > **publishable** key | ได้ |

**ห้ามใส่ secret key (`sb_secret_...`) หรือ legacy `service_role` ลงไฟล์นี้เด็ดขาด**
คีย์นั้นข้าม RLS ได้ทั้งฐานข้อมูล และ repo นี้เป็น public
อ่าน [`SECURITY.md`](SECURITY.md) ก่อน commit ทุกครั้ง

---

## Deploy

push ขึ้น `main` แล้ว GitHub Actions deploy ให้เองที่ `.github/workflows/deploy.yml`
ตั้ง Settings > Pages > Source เป็น **GitHub Actions**

การ push ขึ้น `main` คือการ deploy ทันที ควรตั้ง Branch protection ไว้

---

## สถานะการทดสอบ

| ส่วน | สถานะ |
|---|---|
| ฐานข้อมูล (schema) | รันบน PostgreSQL 16 จริง — 33 ตาราง, 195 constraint, ทดสอบ 20 กรณีผ่านทั้งหมด |
| ฐานข้อมูล (สิทธิ์) | รันบน PostgreSQL 16 จริง — RLS 62 policy, ทดสอบ 60 กรณีผ่านทั้งหมด |
| Frontend | ทดสอบระดับ DOM 31 รายการ ผ่านทั้งหมด ไม่มี JavaScript error |
| Supabase Auth + Google OAuth จริง | **ยังไม่ได้ทดสอบ** ต้องทำตาม `docs/TEST_CASES.md` ส่วนที่ 1 |
| หน้าเว็บต่อ Supabase project จริง | **ยังไม่ได้ทดสอบ** |

กรณีทดสอบที่สำคัญซึ่งผ่านแล้ว: กันการจองซ้อนแบบ race condition (`EXCLUDE USING gist`),
กันสต็อกติดลบและการจ่ายซ้ำ (`SELECT ... FOR UPDATE`), อีเมลนอกโดเมนสมัครไม่ได้,
บัญชี `pending` มองไม่เห็นข้อมูลใด, อาจารย์คนอื่นมองคำขอข้ามกันไม่ได้,
ผู้มีสิทธิ์ `user.manage` ยกตัวเองเป็น admin ไม่ได้, เรียก `fn_*` ตรง ๆ ไม่ได้,
Audit Log แก้ไขและลบไม่ได้

---

## ข้อจำกัดที่ต้องทราบ

1. **ซ้ำซ้อนกับระบบจองห้องเดิมของวิทยาลัย** (`app.bcn.ac.th/bcnbroomreservation`)
   ซึ่งไม่มี API ให้เชื่อมต่อ ระบบนี้จึงตรวจจับการจองซ้อนข้ามระบบไม่ได้
   ต้องจัดการด้วยกระบวนการ — ดู `docs/SECURITY_CHECKLIST.md` ข้อ 1
2. **แจ้งเตือนภายในแอปเท่านั้น** ยังไม่ได้เชื่อม Email หรือ LINE
3. **บัญชีนักศึกษายังปิดอยู่** รอนโยบายของวิทยาลัย
4. **repo เป็น public** เพราะ GitHub Pages แผนฟรีต้องการ repo แบบ public
   ความปลอดภัยไม่พึ่งการปิดโค้ด แต่ถ้าหลุดความลับลงไปแม้ครั้งเดียว
   ต้องถือว่ารั่วแล้วและ rotate key ทันที ไม่ใช่แค่ลบ commit
5. **การปรับจำนวนอุปกรณ์ (`qty_total`) ยังทำแบบ read-modify-write ที่หน้าเว็บ**
   ถ้าเจ้าหน้าที่สองคนแก้พร้อมกัน ยอดคงเหลืออาจคลาด — ดู `docs/SECURITY_CHECKLIST.md`
6. **`fn_mark_overdue()` ยังต้องเรียกด้วยมือ** ควรตั้ง pg_cron ให้ทำงานอัตโนมัติ

---

## License

ใช้ภายในวิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ
