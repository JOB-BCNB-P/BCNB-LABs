/* =============================================================
   config.js — ค่าตั้งต้นของหน้าเว็บ BCNB-LABs
   -------------------------------------------------------------
   ไฟล์นี้อยู่ใน repo แบบ public และผู้ใช้ทุกคนเปิดอ่านได้
   จึงใส่ได้เฉพาะค่าที่เปิดเผยได้โดยการออกแบบ

   SUPABASE_KEY ต้องเป็นคีย์ชนิด publishable (ขึ้นต้น sb_publishable_)
   เท่านั้น คีย์ชนิดนี้ไม่มีสิทธิ์ใด ๆ ในตัวเอง ทุกคำขอยังต้องผ่าน
   RLS และสิทธิ์ของผู้ล็อกอิน

   ห้ามนำคีย์ sb_secret_ (เดิมคือ service_role) มาใส่ไฟล์นี้เด็ดขาด
   คีย์นั้นข้าม RLS ได้ทั้งหมด ใครเปิดหน้าเว็บก็อ่านและแก้ข้อมูล
   บุคลากรและนักศึกษาทั้งวิทยาลัยได้ทันที
   ============================================================= */
window.LABS_CONFIG = {
  // TODO: ใส่ค่าจาก Supabase project ที่สร้างใหม่
  //        Settings -> API  (Project URL)
  //        Settings -> API Keys  (publishable key)
  SUPABASE_URL: 'https://nmiptxdhmmeumbgfswkq.supabase.co',
  SUPABASE_KEY: 'sb_publishable_cjube4Hs0UMxWI1YMY7oNQ_o1HobjuU',

  ALLOWED_DOMAIN: 'bcn.ac.th',
  APP_NAME: 'BCNB-LABs',
  ORG_NAME: 'วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ',
  VERSION:  '2.0.0',
  TIMEZONE: 'Asia/Bangkok',
  PAGE_SIZE: 25
};
