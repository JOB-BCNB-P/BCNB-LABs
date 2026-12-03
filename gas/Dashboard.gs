/**
 * Dashboard.gs — ข้อมูลสรุปสำหรับหน้าแดชบอร์ด
 * BCNB-LABs
 *
 * ใช้ RPC เดียว (fn_dashboard_summary) เพื่อให้ Postgres คำนวณทั้งหมดในครั้งเดียว
 * ลดจำนวน UrlFetch จาก Google Apps Script ซึ่งมีโควต้าจำกัด
 */

function Dashboard_summary(user) {
  var raw = SB.rpc('fn_dashboard_summary', {
    p_user_id: user.id,
    p_is_admin: !!user.isAdmin
  }) || {};

  // กรองข้อมูลตามสิทธิ์การมองเห็นก่อนส่งกลับ Browser
  var seeAllBooking = can_(user, 'booking.view_all');
  var seeAllBorrow  = can_(user, 'borrow.view_all');

  var today = (raw.today_bookings || []).map(function (b) {
    var o = {
      id: b.id, booking_no: b.booking_no, room_code: b.room_code, room_name: b.room_name,
      start_at: b.start_at, end_at: b.end_at, status: b.status,
      start_txt: thaiTime(b.start_at), end_txt: thaiTime(b.end_at)
    };
    // ไม่เปิดเผยชื่อผู้จองและวัตถุประสงค์แก่ผู้ที่ไม่มีสิทธิ์ดูทั้งหมด
    if (seeAllBooking) { o.purpose = b.purpose; o.requester = b.requester; }
    else { o.purpose = 'ใช้งานห้อง'; o.requester = ''; }
    return o;
  });

  var overdue = seeAllBorrow ? (raw.overdue_list || []).map(function (r) {
    return {
      id: r.id, request_no: r.request_no, requester: r.requester, status: r.status,
      due_at: r.due_at, due_txt: thaiDateTime(r.due_at, true),
      days_late: r.days_late, items: r.items
    };
  }) : [];

  var monthly = (raw.monthly || []).map(function (m) {
    return {
      label: TH_MONTHS_SHORT[(m.month || 1) - 1] + ' ' + String(m.year_be).slice(2),
      bookings: m.bookings, borrows: m.borrows
    };
  });

  var activity = can_(user, 'audit.view') ? (raw.recent_activity || []).map(function (a) {
    return { action: a.action, summary: a.summary, actor: a.actor,
             at: a.at, at_txt: thaiDateTime(a.at, true) };
  }) : [];

  return {
    rooms: raw.rooms || {},
    bookings: raw.bookings || {},
    equipment: raw.equipment || {},
    borrow: raw.borrow || {},
    myTasks: raw.my_tasks || {},
    monthly: monthly,
    todayBookings: today,
    overdueList: overdue,
    utilization: (raw.utilization || []).slice(0, 8),
    recentActivity: activity,
    generatedAt: raw.generated_at,
    generatedAtTxt: thaiDateTime(raw.generated_at, true),
    todayTxt: thaiDate(new Date())
  };
}
