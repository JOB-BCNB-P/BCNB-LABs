# DEPLOY_GUIDE — ตั้งค่า Google OAuth และนำขึ้น GitHub Pages

แทนไฟล์ `GAS_SETUP_GUIDE.md` เดิมซึ่งถูกลบไปแล้ว เพราะสถาปัตยกรรมเปลี่ยน
จาก Google Apps Script มาเป็นหน้าเว็บ static ต่อ Supabase โดยตรง

> **คำเตือนก่อนเริ่ม** คู่มือเดิมสอนให้ใส่ `service_role` key ใน Script Properties
> ของ Apps Script สถาปัตยกรรมใหม่ **ไม่มีที่ใดต้องใช้คีย์นั้นเลย**
> ถ้าพบคำแนะนำให้ใส่ `sb_secret_...` หรือ `service_role` ที่ใด ให้ถือว่าเป็น
> เอกสารเก่าและอย่าทำตาม คีย์นั้นข้าม RLS ได้ทั้งฐานข้อมูล

---

## ลำดับทั้งหมดโดยสรุป

| ขั้น | ทำที่ไหน | ข้ามได้ไหม |
|---|---|---|
| 1 | สร้างฐานข้อมูล (สองไฟล์ SQL) | ไม่ได้ |
| 2 | สร้าง Google OAuth Client | ไม่ได้ |
| 3 | เปิด Google provider ใน Supabase | ไม่ได้ |
| 4 | ตั้ง Site URL และ Redirect URLs | ไม่ได้ |
| 5 | แก้ `js/config.js` | ไม่ได้ |
| 6 | เปิด GitHub Pages และ push | ไม่ได้ |
| 7 | ตั้ง pg_cron ให้ `fn_mark_overdue()` | ได้ แต่รายงานค้างคืนจะไม่ตรง |
| 8 | ทดสอบตาม `TEST_CASES.md` และ `SECURITY_CHECKLIST.md` | **ไม่ควรข้าม** |

ขั้นที่ 2–4 ต้องทำก่อนขั้นที่ 6 ถ้า push ขึ้นไปก่อนตั้ง Redirect URL
ผู้ใช้จะกดเข้าสู่ระบบแล้วถูกพาไปหน้าที่ไม่ใช่ของระบบ

---

## 1. สร้างฐานข้อมูล

ทำตาม `DATABASE_GUIDE.md` ซึ่งต้องรัน **สองไฟล์** ตามลำดับ

```
database/BCNB_LABs_supabase.sql     ตาราง constraint trigger fn_* seed
database/BCNB_LABs_security.sql     schema lab + RLS policy + api_* + audit trigger
```

ไฟล์ที่สองข้ามไม่ได้ ถ้ารันแต่ไฟล์แรก ระบบจะล็อกอินได้แต่มองไม่เห็นข้อมูลใดเลย
เพราะ RLS เปิดอยู่โดยไม่มี policy อาการนี้ดูเหมือนระบบพัง และ **วิธีแก้ที่ผิด
คือการเขียน policy `USING (true)` เอง** ซึ่งเท่ากับเปิดฐานข้อมูลทั้งหมดให้ทุกคน
ที่ล็อกอินได้ ให้รันไฟล์ที่สองเท่านั้น

ก่อน Run ไฟล์แรก ต้องแก้อีเมลผู้ดูแลระบบในหัวข้อ 14 ของไฟล์ ให้เป็นอีเมล
`@bcn.ac.th` ที่จะใช้ล็อกอินจริง ถ้าไม่แก้ จะไม่มีใครเข้าระบบได้เลย

---

## 2. สร้าง Google OAuth Client

ทำที่ Google Cloud Console ด้วยบัญชีที่ดูแลโดเมนของวิทยาลัย

1. เข้า https://console.cloud.google.com เลือกหรือสร้างโปรเจกต์
2. **APIs & Services** > **OAuth consent screen**
   - User type เลือก **Internal** ถ้าทำได้ (จำกัดเฉพาะบัญชีในโดเมนตั้งแต่ต้น)
     ถ้าเลือก Internal ไม่ได้ ให้เลือก External แล้วใส่ Test users ไปก่อน
   - App name ใส่ `BCNB-LABs`
   - Scopes ใช้ค่าตั้งต้น ต้องการเพียง `email` และ `profile`
     **ไม่ต้องขอ scope อื่นเลย** ขอเกินความจำเป็นคือการเก็บสิทธิ์เข้าถึง
     ข้อมูลที่ระบบไม่ได้ใช้ ซึ่งเพิ่มความเสียหายหากบัญชีถูกยึด
3. **Credentials** > **Create Credentials** > **OAuth client ID**
   - Application type เลือก **Web application**
   - Authorized redirect URIs ใส่ค่าที่ Supabase บอก ซึ่งมีรูปแบบ
     `https://<project-ref>.supabase.co/auth/v1/callback`
     หาได้จาก Supabase > Authentication > Providers > Google
4. คัดลอก **Client ID** และ **Client Secret** ไว้

> Client Secret นี้ **ห้าม commit ลง repo** ใส่ในหน้า Supabase เท่านั้น
> ต่างจาก publishable key ซึ่ง commit ได้

---

## 3. เปิด Google provider ใน Supabase

Supabase > **Authentication** > **Providers** > **Google**

1. เปิดสวิตช์ Enable
2. ใส่ Client ID และ Client Secret จากขั้นที่ 2
3. กด Save

---

## 4. ตั้ง Site URL และ Redirect URLs

Supabase > **Authentication** > **URL Configuration**

| ช่อง | ค่า |
|---|---|
| Site URL | `https://job-bcnb-p.github.io/BCNB-LABs/` |
| Redirect URLs | `https://job-bcnb-p.github.io/BCNB-LABs/` |

ถ้าต้องการทดสอบในเครื่องด้วย ให้เพิ่มอีกบรรทัดเป็น `http://localhost:8000/`

> **ข้อนี้เป็นจุดที่พลาดแล้วเสียหายเงียบ ๆ**
> ห้ามใส่ `*` หรือรูปแบบกว้างอย่าง `https://*.github.io/**`
> Redirect URL คือที่อยู่ที่ Supabase ยอมส่ง token ของผู้ใช้ไปให้
> ถ้าตั้งกว้าง ผู้ไม่หวังดีสร้างหน้าเว็บของตนให้เข้าเงื่อนไข แล้วหลอกผู้ใช้
> ให้กดลิงก์ จะได้ token ของผู้ใช้นั้นไปใช้งานแทนได้ทันที
> ใส่เฉพาะที่อยู่จริงเท่าที่จำเป็น และทบทวนทุกครั้งที่เปลี่ยนชื่อ repo

---

## 5. แก้ js/config.js

Supabase > **Settings** > **API** และ **Settings** > **API Keys**

```js
window.LABS_CONFIG = {
  SUPABASE_URL: 'https://xxxxxxxxxxxxxxxxxxxx.supabase.co',
  SUPABASE_KEY: 'sb_publishable_xxxxxxxxxxxxxxxxxxxxxxxx',
  ...
};
```

| ค่า | หาได้จาก |
|---|---|
| `SUPABASE_URL` | Settings > API > Project URL |
| `SUPABASE_KEY` | Settings > API Keys > **publishable** key |

Supabase มีคีย์สองชนิดในหน้าเดียวกัน และหยิบผิดตัวเท่ากับเปิดฐานข้อมูล
ทั้งวิทยาลัยให้ทุกคนที่เปิดหน้าเว็บ

| ชนิด | ขึ้นต้นด้วย | สิทธิ์ | ใส่ใน config.js |
|---|---|---|---|
| publishable | `sb_publishable_` | ไม่มีในตัวเอง ทุกคำขอผ่าน RLS | **ใช่** |
| secret | `sb_secret_` หรือ `eyJ...` | **ข้าม RLS ได้ทั้งหมด** | **ห้ามเด็ดขาด** |

ระบบมีด่านกันความผิดพลาดนี้ไว้สามชั้น

1. `pre-commit` hook ปฏิเสธการ commit ถ้าพบ `sb_secret_` หรือ JWT
2. GitHub Actions หยุด deploy ถ้าพบ หรือถ้า `config.js` ไม่ได้ใช้ publishable key
3. หน้าเว็บตรวจตอนเริ่มทำงาน ถ้าพบคีย์ชนิด secret จะหยุดและแสดงข้อความ
   ให้แจ้งผู้ดูแลระบบ โดยไม่ยอมทำงานต่อ

ทั้งสามชั้นไม่ได้ทำให้การใส่คีย์ผิดเป็นเรื่องเล็ก **ถ้าเคย commit คีย์ secret
ขึ้นไปแล้ว ต้อง revoke ที่ Supabase ทันที** การลบ commit ไม่พอ

---

## 6. เปิด GitHub Pages และ push

### 6.1 ตั้งค่า Pages

GitHub > repo > **Settings** > **Pages**

| ช่อง | ค่า |
|---|---|
| Source | **GitHub Actions** |

เลือก GitHub Actions ไม่ใช่ branch เพราะ workflow กรองไฟล์ที่ไม่ควรขึ้นเว็บออก
(`database/`, `docs/`, `templates/`, `*.csv`) ถ้าตั้งเป็น branch ไฟล์ทั้ง repo
จะถูกเสิร์ฟโดยไม่ผ่านการกรอง

repo ต้องเป็น **public** เพราะ GitHub Pages ของแผนฟรีไม่รองรับ repo แบบ private

### 6.2 push

```bash
cd D:\BCNB-LABs
git add -A
git commit -m "ย้ายสถาปัตยกรรมมาเป็น GitHub Pages + Supabase"
git push -u origin main
```

### 6.3 ตรวจผล

1. GitHub > **Actions** ดูว่า workflow `Deploy to GitHub Pages` สำเร็จ
   ถ้าล้มเหลวที่ขั้นตรวจคีย์ แปลว่า `config.js` ยังไม่ได้ตั้งค่าหรือใส่ผิดชนิด
2. เปิด `https://job-bcnb-p.github.io/BCNB-LABs/`
3. กด **เข้าสู่ระบบด้วยบัญชี Google** แล้วเลือกบัญชี `@bcn.ac.th`

### 6.4 ตั้ง Branch protection

**Settings** > **Branches** > Add rule บน `main`

push ขึ้น `main` คือการ deploy ทันที ผู้ที่ push ได้จึงเปลี่ยนหน้าเว็บที่
ผู้ใช้ทุกคนเห็นได้ทันทีโดยไม่มีใครตรวจ

---

## 7. ตั้ง pg_cron ให้ fn_mark_overdue()

Supabase > **SQL Editor**

```sql
CREATE EXTENSION IF NOT EXISTS pg_cron;

SELECT cron.schedule('bcnb-labs-mark-overdue', '0 1 * * *',
                     $$SELECT public.fn_mark_overdue()$$);
```

`0 1 * * *` เป็นเวลา UTC เท่ากับ 08:00 ตามเวลาไทย

ถ้าไม่ตั้ง คำขอที่เลยกำหนดคืนจะไม่เปลี่ยนสถานะเป็น `overdue` เอง
และรายงานค้างคืนจะไม่ตรงกับความจริง ซึ่งเป็นปัญหาเมื่อถูกตรวจสอบ

ตรวจว่าทำงานจริงด้วย

```sql
SELECT jobname, schedule, active FROM cron.job;
SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
```

---

## 8. ทดสอบก่อนประกาศใช้

ไล่ `docs/TEST_CASES.md` และ `docs/SECURITY_CHECKLIST.md` ให้ครบ

ข้อที่ขอเน้นเป็นพิเศษ เพราะเป็นข้อที่พิสูจน์ว่าสถาปัตยกรรมใหม่ปลอดภัยจริง

1. **ทดสอบข้าม `hd`** เปิดหน้าล็อกอิน ลบ `hd=bcn.ac.th` ออกจาก URL ของ Google
   ด้วยมือ เลือกบัญชี Gmail ส่วนตัว แล้วต้องยังเข้าไม่ได้
   ข้อนี้พิสูจน์ว่าด่านโดเมนอยู่ที่ฐานข้อมูล ไม่ใช่พารามิเตอร์ใน URL
2. **ทดสอบด้วยการข้ามหน้าเว็บ** ล็อกอินด้วยบัญชีที่สิทธิ์ต่ำ เปิด DevTools
   Console แล้วเรียก

   ```js
   // ต้องถูกปฏิเสธทั้งสองคำสั่ง
   await AUTH.sb().rpc('api_decide_booking',
         { p_booking_id: '<uuid ของคำขอผู้อื่น>', p_decision: 'approved' })
   await AUTH.sb().rpc('fn_dashboard_summary',
         { p_user_id: '<uuid ใครก็ได้>', p_is_admin: true })
   ```

3. **ทดสอบแก้สิทธิ์ในเครื่องตัวเอง** ใน Console สั่ง
   `ME.is_admin = true` แล้วรีเฟรชเมนู เมนูจะโผล่ขึ้นมา (คาดไว้แล้ว)
   แต่กดใช้งานจริงต้องยังถูกปฏิเสธทุกปุ่ม

การทดสอบผ่านหน้าจออย่างเดียวไม่พิสูจน์อะไรเลยในสถาปัตยกรรมนี้
เพราะโค้ดหน้าเว็บทั้งหมดอยู่ในมือผู้ใช้

---

## แก้ปัญหาที่พบบ่อย

| อาการ | สาเหตุ |
|---|---|
| หน้าขาวเปล่า | ดู Console ปกติเป็นเพราะโหลด supabase-js จาก CDN ไม่ได้ |
| "ยังไม่ได้ตั้งค่า SUPABASE_URL" | ยังไม่แก้ `js/config.js` หรือ deploy ไม่สำเร็จ |
| "การตั้งค่าระบบไม่ปลอดภัย" | ใส่คีย์ชนิด secret ใน `config.js` — revoke คีย์นั้นทันที |
| กดเข้าสู่ระบบแล้วไปหน้าอื่น | Redirect URLs ใน Supabase ไม่ตรงกับที่อยู่จริงของเว็บ |
| "Database error saving new user" | อีเมลไม่ใช่ `@bcn.ac.th` — trigger ปฏิเสธถูกต้องแล้ว |
| ล็อกอินได้แต่ "รอผู้ดูแลระบบอนุมัติ" | บัญชีสถานะ `pending` ไปเปลี่ยนเป็น `active` ที่หน้าผู้ใช้และบทบาท |
| ล็อกอินได้แต่มองไม่เห็นข้อมูลเลยทุกคน | ยังไม่ได้รัน `BCNB_LABs_security.sql` |
| หน้าเว็บเป็นเวอร์ชันเก่า | ดู Actions ว่า deploy สำเร็จ แล้วกด Ctrl+Shift+R |
