# GAS_SETUP_GUIDE — การติดตั้ง Google Apps Script

## 1. สร้างโปรเจกต์

1. เข้า https://script.google.com ด้วยบัญชี **@bcn.ac.th** ที่จะเป็นเจ้าของระบบ
   (ควรเป็นบัญชีของหน่วยงาน ไม่ใช่บัญชีส่วนตัว เพราะย้ายเจ้าของภายหลังยุ่งยาก)
2. **New project** แล้วตั้งชื่อ `BCNB-LABs`

## 2. ตั้ง Timezone

**Project Settings** (ไอคอนเฟือง) > **Time zone** > เลือก **(GMT+07:00) Bangkok**

ถ้าไม่ตั้ง การคำนวณขอบเขตวันในรายงานจะคลาดเคลื่อน หน้า **ตั้งค่าระบบ** ในแอปจะเตือนให้หากพบว่าไม่ตรง

## 3. เพิ่มไฟล์

Apps Script ไม่มีโฟลเดอร์ ไฟล์ทั้งหมดอยู่ระดับเดียวกัน ให้สร้างไฟล์ตามรายการนี้
แล้วคัดลอกเนื้อหาจากโฟลเดอร์ `gas/` มาวางทีละไฟล์

**ไฟล์สคริปต์** (กด **+** > **Script** แล้วตั้งชื่อ — Apps Script จะเติม `.gs` ให้เอง)

| ลำดับ | ชื่อไฟล์ที่ตั้งใน Editor | ไฟล์ต้นทาง |
|---|---|---|
| 1 | `Code` | `gas/Code.gs` |
| 2 | `Config` | `gas/Config.gs` |
| 3 | `Utils` | `gas/Utils.gs` |
| 4 | `Supabase` | `gas/Supabase.gs` |
| 5 | `Auth` | `gas/Auth.gs` |
| 6 | `Authorization` | `gas/Authorization.gs` |
| 7 | `Audit` | `gas/Audit.gs` |
| 8 | `Dashboard` | `gas/Dashboard.gs` |
| 9 | `Rooms` | `gas/Rooms.gs` |
| 10 | `Bookings` | `gas/Bookings.gs` |
| 11 | `Equipment` | `gas/Equipment.gs` |
| 12 | `BorrowReturn` | `gas/BorrowReturn.gs` |
| 13 | `Reports` | `gas/Reports.gs` |
| 14 | `Notifications` | `gas/Notifications.gs` |
| 15 | `Admin` | `gas/Admin.gs` |

> โปรเจกต์ใหม่จะมีไฟล์ `Code.gs` ที่มี `myFunction()` อยู่แล้ว ให้ลบเนื้อหาเดิมทิ้งแล้ววางของเราแทน

**ไฟล์ HTML** (กด **+** > **HTML** แล้วตั้งชื่อ — อย่าพิมพ์ `.html` ต่อท้าย)

`Index`, `Styles`, `Components`, `Scripts`, `Login`,
`Page_Dashboard`, `Page_Rooms`, `Page_Bookings`, `Page_Equipment`, `Page_Borrow`, `Page_Admin`

> ชื่อไฟล์ต้องตรงตามนี้ทุกตัวอักษร เพราะ `Index.html` เรียกด้วย `include('Styles')` เป็นต้น
> ถ้าพิมพ์ผิดจะขึ้นหน้าขาวหรือ error ตอนเปิด

## 4. ตั้ง Script Properties

**Project Settings** > เลื่อนลงถึง **Script Properties** > **Add script property**

| Property | Value | บังคับ |
|---|---|---|
| `SUPABASE_URL` | เช่น `https://xxxxxxxx.supabase.co` (ไม่ต้องมี `/` ท้าย) | ใช่ |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role secret จาก Supabase | ใช่ |
| `ALLOWED_DOMAINS` | `bcn.ac.th` (หลายโดเมนคั่นด้วย `,`) | ไม่ |
| `SESSION_HOURS` | `8` | ไม่ |
| `DEBUG_MODE` | `true` เฉพาะตอนแก้ปัญหา | ไม่ |

> **ห้าม** ใส่ค่าเหล่านี้ลงในโค้ด และห้ามส่งออกไปฝั่ง Browser
> ผู้ที่มีสิทธิ์ **แก้ไข** โปรเจกต์นี้จะอ่าน Script Properties ได้ จึงต้องจำกัดสิทธิ์ Editor อย่างเข้มงวด

## 5. Deploy เป็น Web App — ขั้นตอนที่สำคัญที่สุด

กด **Deploy** > **New deployment** > เลือกชนิด **Web app**

| ตัวเลือก | ค่าที่ต้องตั้ง | เหตุผล |
|---|---|---|
| Execute as | **User accessing the web app** | เพื่อให้ `Session.getActiveUser().getEmail()` คืนอีเมลของผู้ใช้จริง |
| Who has access | **Anyone within &lt;โดเมนของวิทยาลัย&gt;** | ให้ Google กรองโดเมนให้ก่อนโค้ดเริ่มทำงาน |

### ทำไมต้องตั้งแบบนี้

ระบบนี้ยืนยันตัวตนด้วย `Session.getActiveUser().getEmail()` ของ Apps Script
ซึ่งจะได้อีเมลจริงของผู้ใช้ **เฉพาะเมื่อ Deploy แบบ "Execute as: User accessing"** เท่านั้น
ด้วยการตั้งค่านี้ Google เป็นผู้ยืนยันตัวตนให้ก่อนที่โค้ดจะเริ่มทำงาน
ผู้ใช้ไม่สามารถกรอกอีเมลเองแล้วเข้าระบบได้

**ถ้าตั้งผิดเป็น "Execute as: Me" ร่วมกับ "Anyone"** `getActiveUser()` จะคืนค่าว่าง
ระบบจะปฏิเสธการเข้าถึงทั้งหมด (fail closed) ซึ่งเป็นพฤติกรรมที่ตั้งใจ ไม่ใช่บั๊ก
โค้ดตั้งใจ **ไม่** fallback ไป `getEffectiveUser()` เพราะค่านั้นคืออีเมลของเจ้าของสคริปต์
ถ้านำมาใช้ ทุกคนจะเข้าระบบในฐานะเจ้าของสคริปต์ได้ ซึ่งเป็นช่องโหว่ร้ายแรง

### ข้อจำกัดที่ต้องยอมรับ

- ผู้ใช้แต่ละคนต้องกด **Authorize** ให้สิทธิ์สคริปต์ในครั้งแรก (เป็นเรื่องปกติของ GAS)
- ระบบนี้ **ไม่ได้** ใช้ Google Identity Services / ID Token เพราะยังไม่มี OAuth Client ID
  จาก Google Cloud หากภายหลังได้ Client ID มา สามารถเพิ่มการตรวจ ID Token
  (`iss`, `aud`, `exp`, `email_verified`, `hd`) ในฟังก์ชัน `resolveGoogleEmail_()` ใน `Auth.gs`
  ได้โดยไม่กระทบส่วนอื่น
- ทุกครั้งที่แก้โค้ด ต้อง **Deploy** > **Manage deployments** > แก้ไข > **New version**
  มิฉะนั้นผู้ใช้จะยังเห็นเวอร์ชันเดิม

## 6. ทดสอบการยืนยันตัวตนก่อนใช้งานจริง

อย่าถือว่าได้อีเมลผู้ใช้จริงจนกว่าจะทดสอบแล้ว

1. เปิด Web App URL ด้วยบัญชี `@bcn.ac.th` **บัญชีอื่น** ที่ไม่ใช่เจ้าของสคริปต์
2. กดเข้าสู่ระบบ ควรได้ข้อความ *"บัญชีของท่านรอการอนุมัติจากผู้ดูแลระบบ"*
   ซึ่งแปลว่าระบบอ่านอีเมลได้ถูกต้องและสร้าง profile สถานะ `pending` ให้แล้ว
3. ให้ผู้ดูแลระบบเข้าหน้า **ผู้ใช้และบทบาท** กำหนดบทบาทและเปลี่ยนสถานะเป็น **ใช้งานได้**
4. ให้บัญชีนั้นกดเข้าสู่ระบบอีกครั้ง ต้องเข้าได้
5. ทดสอบด้วยบัญชี Gmail นอกโดเมน — Google ควรปฏิเสธตั้งแต่หน้าเข้าถึง

หากขั้นตอนที่ 2 ขึ้นว่า *"ไม่สามารถยืนยันตัวตนได้"* แปลว่าตั้งค่า Deploy ผิด ให้กลับไปตรวจข้อ 5

## 7. ตั้ง Trigger งานประจำวัน

**Triggers** (ไอคอนนาฬิกาด้านซ้าย) > **Add Trigger**

| ช่อง | ค่า |
|---|---|
| Function to run | `dailyMaintenanceJob` |
| Deployment | Head |
| Event source | Time-driven |
| Type | Day timer |
| Time of day | 1am to 2am |

Trigger นี้ทำเครื่องหมายรายการเกินกำหนดคืน แจ้งเตือนล่วงหน้า และปิดรายการจองที่ผ่านพ้นเวลาแล้ว

## 8. ข้อจำกัดของ Apps Script ที่กระทบการออกแบบ

| ข้อจำกัด | ผลกระทบ | วิธีที่ระบบรับมือ |
|---|---|---|
| รันได้ไม่เกิน 6 นาทีต่อครั้ง | งานใหญ่อาจไม่เสร็จ | นำเข้า CSV จำกัด 1,000 แถว/ครั้ง และแบ่ง insert ชุดละ 100 |
| โควต้า UrlFetch รายวัน | เรียก Supabase มากเกินจะถูกตัด | Dashboard รวมเป็น RPC เดียว (`fn_dashboard_summary`) แทนการยิง REST หลายครั้ง |
| ไม่มี connection pooling | ทุกคำสั่งเป็น HTTP ใหม่ | ลดจำนวนคำสั่งต่อหน้า ใช้ cache ฝั่ง Browser สำหรับข้อมูลที่ไม่อ่อนไหว (อาคาร/ห้อง/หมวดหมู่) |
| รันหลาย instance พร้อมกันได้ | เกิด race condition ได้ | ความถูกต้องบังคับที่ฐานข้อมูล ไม่ใช่ที่โค้ด |
| `CacheService` มีอายุสูงสุด 6 ชั่วโมง | Session cache หมดก่อน token | เมื่อ cache หมดจะอ่าน `app_sessions` จากฐานข้อมูลแทนโดยอัตโนมัติ |

## 9. แก้ปัญหาที่พบบ่อย

| อาการ | สาเหตุที่เป็นไปได้ | วิธีแก้ |
|---|---|---|
| หน้าขาว เปิดไม่ขึ้น | ชื่อไฟล์ HTML ไม่ตรง | ตรวจชื่อไฟล์ทั้ง 11 ไฟล์ให้ตรงตามข้อ 3 |
| *"ระบบยังตั้งค่าไม่ครบ"* | ยังไม่ได้ตั้ง Script Properties | ตรวจข้อ 4 |
| *"ไม่สามารถยืนยันตัวตนได้"* | Deploy ผิดรูปแบบ | ตรวจข้อ 5 |
| *"ยังไม่มีบัญชีผู้ใช้ในระบบ"* | ยังไม่มี profile และปิด auto_create | ผู้ดูแลเพิ่มผู้ใช้จากหน้า **ผู้ใช้และบทบาท** |
| *"ไม่สามารถติดต่อฐานข้อมูลได้"* | URL/key ผิด หรือ Supabase หยุดทำงาน | ดูหน้า **ตั้งค่าระบบ** > สถานะระบบ |
| *"ไม่พบปลายทางที่เรียก"* | ยังไม่ได้ Run SQL ครบ | Run `BCNB_LABs_supabase.sql` ใหม่ทั้งไฟล์ |
| แก้โค้ดแล้วไม่เปลี่ยน | ยังไม่ได้ Deploy version ใหม่ | Manage deployments > แก้ไข > New version |

ดู log ฝั่งเซิร์ฟเวอร์ได้ที่ **Executions** ในเมนูด้านซ้าย
ระบบตั้งใจไม่ส่งรายละเอียดข้อผิดพลาดภายในกลับไปที่หน้าเว็บ รายละเอียดทั้งหมดอยู่ใน Executions
