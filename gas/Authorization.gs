/**
 * Authorization.gs — ตรวจสอบบทบาทและสิทธิ์
 * BCNB-LABs
 *
 * หลักการ
 *  - สิทธิ์ที่เชื่อถือได้มาจาก user context ที่สร้างฝั่งเซิร์ฟเวอร์เท่านั้น
 *  - ห้ามเชื่อ role / permission / userId ที่ส่งมาจาก Browser
 *  - การซ่อนเมนูบนหน้าเว็บเป็นเพียงเรื่อง UX ไม่ใช่มาตรการความปลอดภัย
 */

/** ผู้ใช้มีสิทธิ์นี้หรือไม่ (admin มีทุกสิทธิ์) */
function can_(user, permCode) {
  if (!user) return false;
  if (user.isAdmin) return true;
  return (user.permissions || []).indexOf(permCode) >= 0;
}

/** มีสิทธิ์อย่างน้อยหนึ่งข้อในรายการ */
function canAny_(user, permCodes) {
  for (var i = 0; i < permCodes.length; i++) {
    if (can_(user, permCodes[i])) return true;
  }
  return false;
}

/** บังคับสิทธิ์ — โยน FORBIDDEN ถ้าไม่ผ่าน */
function require_(user, permCode) {
  if (!can_(user, permCode)) {
    console.warn('FORBIDDEN ' + (user ? user.email : 'unknown') + ' -> ' + permCode);
    throw new Error('FORBIDDEN');
  }
  return true;
}

function requireAny_(user, permCodes) {
  if (!canAny_(user, permCodes)) {
    console.warn('FORBIDDEN ' + (user ? user.email : 'unknown') + ' -> ' + permCodes.join('|'));
    throw new Error('FORBIDDEN');
  }
  return true;
}

function hasRole_(user, roleCode) {
  return !!(user && (user.roleCodes || []).indexOf(roleCode) >= 0);
}

/**
 * ผู้ใช้เห็นรายการนี้ได้หรือไม่
 * เห็นได้เมื่อ: เป็นเจ้าของ / เป็นอาจารย์ผู้รับรอง / มีสิทธิ์ดูทั้งหมด
 */
function canSeeRecord_(user, record, viewAllPerm) {
  if (!record) return false;
  if (can_(user, viewAllPerm)) return true;
  if (record.requester_id === user.id) return true;
  if (record.endorser_id === user.id) return true;
  return false;
}

/**
 * รายการเมนูที่ผู้ใช้เข้าถึงได้ ใช้ประกอบ Sidebar ฝั่ง Browser
 * ทุกเมนูที่ส่งไปต้องมีการตรวจสิทธิ์ซ้ำที่ API ปลายทางเสมอ
 */
function buildMenu_(user) {
  var all = [
    { key: 'dashboard',   label: 'แดชบอร์ด',             group: 'ภาพรวม',          perm: 'dashboard.view' },
    { key: 'calendar',    label: 'ปฏิทินการใช้ห้อง',      group: 'ห้องปฏิบัติการ',  perm: 'room.view' },
    { key: 'rooms',       label: 'รายการห้องปฏิบัติการ',  group: 'ห้องปฏิบัติการ',  perm: 'room.view' },
    { key: 'booking_new', label: 'สร้างคำขอจองห้อง',      group: 'ห้องปฏิบัติการ',  perm: 'booking.create' },
    { key: 'my_bookings', label: 'รายการจองของฉัน',       group: 'ห้องปฏิบัติการ',  perm: 'booking.view' },
    { key: 'approve',     label: 'กล่องงานรออนุมัติ',     group: 'ห้องปฏิบัติการ',  perm: 'booking.approve', alt: 'booking.endorse' },
    { key: 'equipment',   label: 'ทะเบียนอุปกรณ์',        group: 'อุปกรณ์',         perm: 'equipment.view' },
    { key: 'borrow_new',  label: 'สร้างคำขอยืมอุปกรณ์',   group: 'อุปกรณ์',         perm: 'borrow.create' },
    { key: 'my_borrows',  label: 'รายการยืมของฉัน',       group: 'อุปกรณ์',         perm: 'borrow.view' },
    { key: 'borrow_approve', label: 'อนุมัติคำขอยืม',     group: 'อุปกรณ์',         perm: 'borrow.approve' },
    { key: 'issue',       label: 'จ่ายอุปกรณ์',           group: 'อุปกรณ์',         perm: 'borrow.issue' },
    { key: 'receive',     label: 'รับคืนอุปกรณ์',         group: 'อุปกรณ์',         perm: 'borrow.return' },
    { key: 'overdue',     label: 'ค้างคืน / เกินกำหนด',   group: 'อุปกรณ์',         perm: 'borrow.view_all' },
    { key: 'reports',     label: 'รายงาน',                group: 'รายงานและระบบ',   perm: 'report.view' },
    { key: 'notifications', label: 'ศูนย์การแจ้งเตือน',   group: 'รายงานและระบบ',   perm: 'dashboard.view' },
    { key: 'users',       label: 'ผู้ใช้และบทบาท',        group: 'รายงานและระบบ',   perm: 'user.view' },
    { key: 'settings',    label: 'ตั้งค่าระบบ',           group: 'รายงานและระบบ',   perm: 'setting.manage' },
    { key: 'audit',       label: 'Audit Log',             group: 'รายงานและระบบ',   perm: 'audit.view' }
  ];

  return all.filter(function (m) {
    if (can_(user, m.perm)) return true;
    return m.alt ? can_(user, m.alt) : false;
  }).map(function (m) {
    return { key: m.key, label: m.label, group: m.group };
  });
}
