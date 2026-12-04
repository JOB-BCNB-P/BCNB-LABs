/* =============================================================
   authz.js — บทบาท สิทธิ์ และการประกอบเมนู
   แปลงมาจาก gas/Authorization.gs
   -------------------------------------------------------------
   คำเตือนที่ต้องเข้าใจให้ตรงกัน

   ในสถาปัตยกรรมเดิม ไฟล์นี้ทำงานบนเซิร์ฟเวอร์ Apps Script
   จึงเป็นด่านบังคับสิทธิ์จริง ผู้ใช้แก้ไม่ได้

   ในสถาปัตยกรรมใหม่ ไฟล์นี้ทำงานในเครื่องผู้ใช้
   ผู้ใช้เปิด DevTools แก้ค่า ME.permissions เป็นอะไรก็ได้
   ดังนั้นทุกฟังก์ชันในไฟล์นี้มีผลเพียง "ซ่อนหรือแสดงปุ่มและเมนู"
   ไม่ใช่การบังคับสิทธิ์ ด่านจริงอยู่ที่

     * RLS policy 62 ข้อ บน 31 ตาราง
     * ฟังก์ชัน api_* ที่เรียก lab.require() และหา actor จาก auth.uid()
     * สิทธิ์ระดับ GRANT ที่ถอน INSERT/UPDATE/DELETE ของตารางธุรกรรมไปแล้ว

   ค่า ME ได้มาจาก api_whoami() ซึ่งคำนวณบทบาทและสิทธิ์ในฐานข้อมูล
   ไม่ใช่จาก JWT และไม่ใช่จากค่าที่หน้าเว็บส่งขึ้นไป
   ============================================================= */
var ME = null;   // ตัวตนของผู้ล็อกอิน ตั้งค่าโดย APP หลังเรียก api_whoami()

function setMe(u) { ME = u || null; }
function me()      { return ME; }

function can_(permCode) {
  if (!ME) return false;
  if (ME.is_admin) return true;
  return (ME.perms || []).indexOf(permCode) >= 0;
}
function canAny_(permCodes) {
  for (var i = 0; i < permCodes.length; i++) if (can_(permCodes[i])) return true;
  return false;
}
/** ใช้ตัดวงจรก่อนยิง API เพื่อให้ผู้ใช้เห็นข้อความทันที ไม่ใช่การบังคับสิทธิ์ */
function require_(permCode) {
  if (!can_(permCode)) throw new Error('FORBIDDEN');
  return true;
}
function requireAny_(permCodes) {
  if (!canAny_(permCodes)) throw new Error('FORBIDDEN');
  return true;
}
function hasRole_(roleCode) {
  return !!(ME && (ME.roles || []).indexOf(roleCode) >= 0);
}
function myId() { return ME ? ME.id : null; }

var MENU_DEF = [
  { key: 'dashboard',      label: 'แดชบอร์ด',             group: 'ภาพรวม',         perm: 'dashboard.view' },
  { key: 'calendar',       label: 'ปฏิทินการใช้ห้อง',      group: 'ห้องปฏิบัติการ', perm: 'room.view' },
  { key: 'rooms',          label: 'รายการห้องปฏิบัติการ',  group: 'ห้องปฏิบัติการ', perm: 'room.view' },
  { key: 'booking_new',    label: 'สร้างคำขอจองห้อง',      group: 'ห้องปฏิบัติการ', perm: 'booking.create' },
  { key: 'my_bookings',    label: 'รายการจองของฉัน',       group: 'ห้องปฏิบัติการ', perm: 'booking.view' },
  { key: 'approve',        label: 'กล่องงานรออนุมัติ',     group: 'ห้องปฏิบัติการ', perm: 'booking.approve', alt: 'booking.endorse' },
  { key: 'equipment',      label: 'ทะเบียนอุปกรณ์',        group: 'อุปกรณ์',        perm: 'equipment.view' },
  { key: 'borrow_new',     label: 'สร้างคำขอยืมอุปกรณ์',   group: 'อุปกรณ์',        perm: 'borrow.create' },
  { key: 'my_borrows',     label: 'รายการยืมของฉัน',       group: 'อุปกรณ์',        perm: 'borrow.view' },
  { key: 'borrow_approve', label: 'อนุมัติคำขอยืม',        group: 'อุปกรณ์',        perm: 'borrow.approve' },
  { key: 'issue',          label: 'จ่ายอุปกรณ์',           group: 'อุปกรณ์',        perm: 'borrow.issue' },
  { key: 'receive',        label: 'รับคืนอุปกรณ์',         group: 'อุปกรณ์',        perm: 'borrow.return' },
  { key: 'overdue',        label: 'ค้างคืน / เกินกำหนด',   group: 'อุปกรณ์',        perm: 'borrow.view_all' },
  { key: 'reports',        label: 'รายงาน',                group: 'รายงานและระบบ',  perm: 'report.view' },
  { key: 'notifications',  label: 'ศูนย์การแจ้งเตือน',     group: 'รายงานและระบบ',  perm: 'dashboard.view' },
  { key: 'users',          label: 'ผู้ใช้และบทบาท',        group: 'รายงานและระบบ',  perm: 'user.view' },
  { key: 'settings',       label: 'ตั้งค่าระบบ',           group: 'รายงานและระบบ',  perm: 'setting.manage' },
  { key: 'audit',          label: 'Audit Log',             group: 'รายงานและระบบ',  perm: 'audit.view' }
];

function buildMenu_() {
  return MENU_DEF.filter(function (m) {
    return can_(m.perm) || (m.alt ? can_(m.alt) : false);
  }).map(function (m) {
    return { key: m.key, label: m.label, group: m.group };
  });
}

/** ชื่อบทบาทไทย ใช้แสดงใต้ชื่อผู้ใช้บน topbar */
var ROLE_TEXT = {
  admin: 'ผู้ดูแลระบบ', executive: 'ผู้บริหาร', instructor: 'อาจารย์',
  lab_staff: 'เจ้าหน้าที่ห้องปฏิบัติการ', equipment_staff: 'เจ้าหน้าที่พัสดุ',
  student: 'นักศึกษา'
};
function myRoleText() {
  if (!ME) return '—';
  var codes = ME.roles || [];
  if (!codes.length) return 'ยังไม่กำหนดบทบาท';
  return codes.map(function (c) { return ROLE_TEXT[c] || c; }).join(' · ');
}
