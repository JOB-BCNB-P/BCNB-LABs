# นโยบายความปลอดภัยของ repository นี้

## ห้าม commit สิ่งเหล่านี้เด็ดขาด

| สิ่งที่ห้าม | ต้องเก็บไว้ที่ไหนแทน |
|---|---|
| Supabase secret key (`sb_secret_...`) หรือ legacy `service_role` (`eyJ...`) | Script Properties ของ Apps Script |
| Supabase Project URL จริง | Script Properties |
| รหัสผ่านฐานข้อมูล Supabase | ที่เก็บรหัสผ่านของหน่วยงาน |
| ไฟล์ `.clasp.json` | สร้างจาก `.clasp.json.example` บนเครื่องตัวเอง |
| ข้อมูลจริงของผู้ใช้ นักศึกษา หรือทะเบียนอุปกรณ์ | ฐานข้อมูลเท่านั้น |

`.gitignore` ครอบคลุมไฟล์เหล่านี้ไว้แล้ว แต่ **ยังต้องตรวจก่อน commit ทุกครั้ง**

## ตรวจก่อน push

```bash
# ไม่ควรมีผลลัพธ์ใด ๆ
git diff --cached | grep -nE "eyJ[A-Za-z0-9_-]{20,}|sb_secret_|https://[a-z0-9]{20}\.supabase\.co"
```

## ถ้า key หลุดขึ้น repo แล้ว

การลบ commit ไม่พอ เพราะ GitHub เก็บ object ไว้และอาจมีคน fork ไปแล้ว ต้องทำตามลำดับนี้

1. เข้า Supabase > Settings > API Keys แล้ว **revoke / rotate key ทันที** (ทำก่อนอย่างอื่นเสมอ)
2. ใส่ key ใหม่ใน Script Properties
3. ค่อยลบออกจากประวัติ Git (`git filter-repo` หรือ BFG Repo-Cleaner)
4. บันทึกเหตุการณ์และแจ้งผู้ดูแลระบบของวิทยาลัย

## การตั้งค่า repository ที่แนะนำ

- ตั้งเป็น **Private** — โค้ดชุดนี้เปิดเผยโครงสร้างระบบภายในและลำดับการอนุมัติของวิทยาลัย
- เปิด **Secret scanning** และ **Push protection** ที่ Settings > Code security
- จำกัดผู้ร่วมพัฒนา (Collaborators) เท่าที่จำเป็น และทบทวนทุก 6 เดือน

## รายงานช่องโหว่

พบปัญหาด้านความปลอดภัย กรุณาแจ้งผู้ดูแลระบบของวิทยาลัยโดยตรง **อย่าเปิดเป็น public issue**
