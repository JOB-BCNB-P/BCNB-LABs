/* =============================================================
   domain/notifications.js — ศูนย์การแจ้งเตือนภายในระบบ
   แปลงมาจาก gas/Notifications.gs
   -------------------------------------------------------------
   หมายเหตุสำคัญ
     ระบบนี้แจ้งเตือน "ภายในแอป" เท่านั้น ยังไม่ได้ส่ง Email หรือ LINE
     โครงสร้างข้อมูลเตรียมรองรับไว้แล้ว แต่ต้องเชื่อมต่อจริงก่อนจึงจะใช้งานได้
     ห้ามแจ้งผู้ใช้ว่ามีการส่งแจ้งเตือนภายนอกจนกว่าจะเชื่อมต่อและทดสอบเรียบร้อย

   การอ่านและการกดอ่านแล้ว ทำผ่าน PostgREST ตรงได้
   เพราะ policy ของ notifications จำกัดไว้ที่ user_id = lab.uid() ทั้ง
   SELECT และ UPDATE ผู้ใช้จึงแตะได้แต่แถวของตัวเอง
   ความเสี่ยงที่เหลือคือผู้ใช้แก้ข้อความแจ้งเตือนของตัวเองได้ ซึ่งกระทบแค่ตัวเขา
   ============================================================= */

var NOTIFICATION_TYPE_TEXT = {
  approval_pending: 'มีคำขอรอพิจารณา',
  approval_result: 'ผลการพิจารณา',
  booking_upcoming: 'ใกล้ถึงวันใช้ห้อง',
  borrow_due_soon: 'ใกล้ครบกำหนดคืน',
  borrow_overdue: 'เกินกำหนดคืน',
  equipment_issue: 'อุปกรณ์',
  system: 'ระบบ'
};

function relativeThai_(iso) {
  var mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1)     return 'เมื่อสักครู่';
  if (mins < 60)    return mins + ' นาทีที่แล้ว';
  if (mins < 1440)  return Math.floor(mins / 60) + ' ชั่วโมงที่แล้ว';
  if (mins < 43200) return Math.floor(mins / 1440) + ' วันที่แล้ว';
  return thaiDate(iso, true);
}

async function Notifications_list(onlyUnread) {
  var uid = myId();
  var f = [['user_id', 'eq', uid]];
  if (onlyUnread) f.push(['is_read', 'eq', 'false']);

  var rows = await SB.select('notifications', {
    select: 'id,type,title,body,link_page,link_id,severity,is_read,created_at',
    filters: f, order: 'created_at.desc', limit: 100
  }) || [];

  var unread = await SB.select('notifications', {
    select: 'id', filters: [['user_id', 'eq', uid], ['is_read', 'eq', 'false']], limit: 200
  }) || [];

  return {
    unreadCount: unread.length,
    items: rows.map(function (n) {
      return {
        id: n.id, type: n.type, typeText: NOTIFICATION_TYPE_TEXT[n.type] || n.type,
        title: n.title, body: n.body || '',
        linkPage: n.link_page || '', linkId: n.link_id || '',
        severity: n.severity, isRead: n.is_read,
        atTxt: thaiDateTime(n.created_at, true),
        agoTxt: relativeThai_(n.created_at)
      };
    })
  };
}

async function Notifications_markRead(notificationId) {
  var id = parseInt(notificationId, 10);
  if (isNaN(id)) throw new Error('VALIDATION:รหัสการแจ้งเตือนไม่ถูกต้อง');

  // ใส่เงื่อนไข user_id ซ้ำ ทั้งที่ policy บังคับอยู่แล้ว
  // เพื่อให้เจตนาชัดเจนและกันพลาดถ้ามีการแก้ policy ในอนาคต
  await SB.update('notifications',
    [['id', 'eq', String(id)], ['user_id', 'eq', myId()]],
    { is_read: true, read_at: new Date().toISOString() });

  return { id: id, isRead: true };
}

async function Notifications_markAllRead() {
  await SB.update('notifications',
    [['user_id', 'eq', myId()], ['is_read', 'eq', 'false']],
    { is_read: true, read_at: new Date().toISOString() });
  return { ok: true };
}
