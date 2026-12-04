/* =============================================================
   domain/dashboard.js — ข้อมูลสรุปสำหรับหน้าแดชบอร์ด
   แปลงมาจาก gas/Dashboard.gs
   -------------------------------------------------------------
   ใช้ RPC เดียว (api_dashboard_summary) เพื่อให้ Postgres คำนวณทั้งหมด
   ในครั้งเดียว ลดจำนวนคำขอจากหน้าเว็บ

   เปลี่ยนจากฉบับเดิม
     fn_dashboard_summary(p_user_id, p_is_admin) -> api_dashboard_summary()
     ฐานข้อมูลหา user_id จาก auth.uid() และ is_admin จาก lab.is_admin() เอง

   ข้อที่ต้องเข้าใจเรื่องการกรองข้อมูลส่วนบุคคล
     เดิมโค้ดนี้รันบนเซิร์ฟเวอร์ การกรองชื่อผู้จองออกจึงเป็นการกรองจริง
     ตอนนี้โค้ดนี้รันในเครื่องผู้ใช้ การกรองที่นี่จึงกรองได้แต่ "สิ่งที่แสดง"
     ไม่ใช่ "สิ่งที่ส่งมา"
     ด่านจริงอยู่ใน fn_dashboard_summary ซึ่งรับ p_is_admin จาก lab.is_admin()
     และเลือกข้อมูลตามสิทธิ์ก่อนส่งกลับ การกรองในไฟล์นี้จึงเป็นชั้นที่สอง
     ไม่ใช่ชั้นเดียว แต่ก็ไม่ควรถือว่าเป็นหลักประกัน
   ============================================================= */

async function Dashboard_summary() {
  var raw = await SB.rpc('api_dashboard_summary') || {};

  var seeAllBooking = can_('booking.view_all');
  var seeAllBorrow  = can_('borrow.view_all');

  var today = (raw.today_bookings || []).map(function (b) {
    var o = {
      id: b.id, booking_no: b.booking_no, room_code: b.room_code, room_name: b.room_name,
      start_at: b.start_at, end_at: b.end_at, status: b.status,
      start_txt: thaiTime(b.start_at), end_txt: thaiTime(b.end_at)
    };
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

  var activity = can_('audit.view') ? (raw.recent_activity || []).map(function (a) {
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
