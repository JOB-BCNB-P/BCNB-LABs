/**
 * Notifications.gs — ศูนย์การแจ้งเตือนภายในระบบ
 * BCNB-LABs
 *
 * หมายเหตุสำคัญ
 *   ระบบนี้แจ้งเตือน "ภายในแอป" เท่านั้น ยังไม่ได้ส่ง Email หรือ LINE
 *   โครงสร้างข้อมูลเตรียมรองรับไว้แล้ว แต่ต้องเชื่อมต่อจริงก่อนจึงจะใช้งานได้
 *   ห้ามแจ้งผู้ใช้ว่ามีการส่งแจ้งเตือนภายนอกจนกว่าจะเชื่อมต่อและทดสอบเรียบร้อย
 */

var NOTIFICATION_TYPE_TEXT = {
  approval_pending: 'มีคำขอรอพิจารณา',
  approval_result: 'ผลการพิจารณา',
  booking_upcoming: 'ใกล้ถึงวันใช้ห้อง',
  borrow_due_soon: 'ใกล้ครบกำหนดคืน',
  borrow_overdue: 'เกินกำหนดคืน',
  equipment_issue: 'อุปกรณ์',
  system: 'ระบบ'
};

function Notifications_list(user, onlyUnread) {
  var f = [['user_id', 'eq', user.id]];
  if (onlyUnread) f.push(['is_read', 'eq', 'false']);

  var rows = SB.select('notifications', {
    select: 'id,type,title,body,link_page,link_id,severity,is_read,created_at',
    filters: f, order: 'created_at.desc', limit: 100
  }) || [];

  var unread = SB.select('notifications', {
    select: 'id', filters: [['user_id', 'eq', user.id], ['is_read', 'eq', 'false']], limit: 200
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

function relativeThai_(iso) {
  var mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1)    return 'เมื่อสักครู่';
  if (mins < 60)   return mins + ' นาทีที่แล้ว';
  if (mins < 1440) return Math.floor(mins / 60) + ' ชั่วโมงที่แล้ว';
  if (mins < 43200) return Math.floor(mins / 1440) + ' วันที่แล้ว';
  return thaiDate(iso, true);
}

function Notifications_markRead(user, notificationId) {
  var id = parseInt(notificationId, 10);
  if (isNaN(id)) throw new Error('VALIDATION:รหัสการแจ้งเตือนไม่ถูกต้อง');

  // จำกัดเฉพาะการแจ้งเตือนของผู้ใช้คนนี้เท่านั้น
  SB.update('notifications',
    [['id', 'eq', String(id)], ['user_id', 'eq', user.id]],
    { is_read: true, read_at: new Date().toISOString() });

  return { id: id, isRead: true };
}

function Notifications_markAllRead(user) {
  SB.update('notifications',
    [['user_id', 'eq', user.id], ['is_read', 'eq', 'false']],
    { is_read: true, read_at: new Date().toISOString() });
  return { ok: true };
}
