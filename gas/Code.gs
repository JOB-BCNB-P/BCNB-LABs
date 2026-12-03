/**
 * Code.gs — Entry point, Routing และ API ทั้งหมดที่ Browser เรียกได้
 * BCNB-LABs | วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ
 *
 * ทุกฟังก์ชัน api* ทำตามลำดับเดียวกันเสมอ
 *   1) guard()            ครอบ error ไม่ให้รายละเอียดภายในหลุดไปฝั่ง Browser
 *   2) requireSession_()  ตรวจตัวตนจาก Google + token ของแอป
 *   3) require_()         ตรวจสิทธิ์ของผู้ใช้
 *   4) validate input     ตรวจข้อมูลฝั่งเซิร์ฟเวอร์อีกครั้ง
 *   5) เรียกโมดูล         ทำธุรกรรมผ่าน RPC ที่เป็น atomic
 *   6) writeAudit_()      บันทึกประวัติสำหรับรายการสำคัญ
 *
 * ห้ามเชื่อค่า userId / role / email / approvedBy ที่ส่งมาจาก Browser เด็ดขาด
 * ค่าเหล่านี้ต้องมาจาก user context ที่สร้างฝั่งเซิร์ฟเวอร์เท่านั้น
 */

/* ===========================================================================
 * Web App entry
 * ======================================================================== */

function doGet(e) {
  var tpl = HtmlService.createTemplateFromFile('Index');
  tpl.appName  = CFG.APP_NAME;
  tpl.orgName  = CFG.ORG_NAME;
  tpl.version  = CFG.VERSION;
  tpl.configured = CFG.isConfigured();

  return tpl.evaluate()
    .setTitle(CFG.APP_NAME + ' | ' + CFG.ORG_NAME)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** ใช้ใน Index.html เพื่อรวมไฟล์ CSS/JS/Component */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/* ===========================================================================
 * Authentication
 * ======================================================================== */

function loginWithGoogle() {
  return guard('loginWithGoogle', function () {
    if (!CFG.isConfigured()) {
      return fail('ระบบยังไม่ได้ตั้งค่าการเชื่อมต่อฐานข้อมูล กรุณาติดต่อผู้ดูแลระบบ', 'CONFIG_MISSING');
    }
    var res = doLogin_();
    return ok({ token: res.token, user: res.user, expiresAt: res.expiresAt,
                menu: buildMenu_(res.user) }, 'เข้าสู่ระบบสำเร็จ');
  });
}

function getCurrentUser(token) {
  return guard('getCurrentUser', function () {
    var user = requireSession_(token);
    return ok({ user: user, menu: buildMenu_(user) });
  });
}

function logout(token) {
  return guard('logout', function () {
    var email = '';
    try { var u = requireSession_(token); email = u.email; audit_(u, 'auth.logout', 'profiles', u.id, 'ออกจากระบบ'); }
    catch (e) { /* session อาจหมดอายุไปแล้ว ก็ยังต้องล้างให้เรียบร้อย */ }
    doLogout_(token);
    return ok(null, 'ออกจากระบบเรียบร้อย');
  });
}

/* ===========================================================================
 * Dashboard
 * ======================================================================== */

function getDashboardSummary(token) {
  return guard('getDashboardSummary', function () {
    var user = requireSession_(token);
    require_(user, 'dashboard.view');
    return ok(Dashboard_summary(user));
  });
}

/* ===========================================================================
 * อาคารและห้อง
 * ======================================================================== */

function listBuildings(token) {
  return guard('listBuildings', function () {
    var user = requireSession_(token);
    require_(user, 'room.view');
    return ok(Rooms_listBuildings());
  });
}

function listRooms(token, filters) {
  return guard('listRooms', function () {
    var user = requireSession_(token);
    require_(user, 'room.view');
    return ok(Rooms_list(filters || {}));
  });
}

function getRoomDetail(token, roomId) {
  return guard('getRoomDetail', function () {
    var user = requireSession_(token);
    require_(user, 'room.view');
    return ok(Rooms_detail(vUuid(roomId, 'รหัสห้อง')));
  });
}

function saveBuilding(token, payload) {
  return guard('saveBuilding', function () {
    var user = requireSession_(token);
    requireAny_(user, ['room.create', 'room.edit']);
    return ok(Rooms_saveBuilding(user, payload || {}), 'บันทึกข้อมูลอาคารเรียบร้อย');
  });
}

function saveRoom(token, payload) {
  return guard('saveRoom', function () {
    var user = requireSession_(token);
    requireAny_(user, ['room.create', 'room.edit']);
    return ok(Rooms_save(user, payload || {}), 'บันทึกข้อมูลห้องเรียบร้อย');
  });
}

function setRoomActive(token, roomId, isActive) {
  return guard('setRoomActive', function () {
    var user = requireSession_(token);
    require_(user, 'room.delete');
    return ok(Rooms_setActive(user, vUuid(roomId, 'รหัสห้อง'), !!isActive), 'ปรับสถานะห้องเรียบร้อย');
  });
}

function getRoomCalendar(token, params) {
  return guard('getRoomCalendar', function () {
    var user = requireSession_(token);
    require_(user, 'room.view');
    return ok(Rooms_calendar(user, params || {}));
  });
}

function checkRoomAvailability(token, roomId, startIso, endIso, excludeId) {
  return guard('checkRoomAvailability', function () {
    var user = requireSession_(token);
    require_(user, 'room.view');
    return ok(Rooms_checkAvailability(
      vUuid(roomId, 'รหัสห้อง'),
      vIsoDateTime(startIso, 'เวลาเริ่มต้น'),
      vIsoDateTime(endIso, 'เวลาสิ้นสุด'),
      vUuidOrNull(excludeId, 'รหัสคำขอ')));
  });
}

/* ===========================================================================
 * การจองห้อง
 * ======================================================================== */

function createRoomBooking(token, payload) {
  return guard('createRoomBooking', function () {
    var user = requireSession_(token);
    require_(user, 'booking.create');
    return ok(Bookings_create(user, payload || {}), 'ส่งคำขอจองห้องเรียบร้อย');
  });
}

function listMyBookings(token, filters) {
  return guard('listMyBookings', function () {
    var user = requireSession_(token);
    require_(user, 'booking.view');
    return ok(Bookings_listMine(user, filters || {}));
  });
}

function listAllBookings(token, filters) {
  return guard('listAllBookings', function () {
    var user = requireSession_(token);
    require_(user, 'booking.view_all');
    return ok(Bookings_listAll(filters || {}));
  });
}

function getBookingDetails(token, bookingId) {
  return guard('getBookingDetails', function () {
    var user = requireSession_(token);
    require_(user, 'booking.view');
    return ok(Bookings_detail(user, vUuid(bookingId, 'รหัสคำขอ')));
  });
}

function listPendingApprovals(token) {
  return guard('listPendingApprovals', function () {
    var user = requireSession_(token);
    requireAny_(user, ['booking.approve', 'booking.endorse', 'borrow.approve']);
    return ok(Bookings_pendingForUser(user));
  });
}

function endorseBooking(token, bookingId, comment) {
  return guard('endorseBooking', function () {
    var user = requireSession_(token);
    require_(user, 'booking.endorse');
    return ok(Bookings_endorse(user, vUuid(bookingId, 'รหัสคำขอ'), vString(comment, 'ความเห็น', 500)),
              'รับรองคำขอเรียบร้อย');
  });
}

function approveBooking(token, bookingId, comment) {
  return guard('approveBooking', function () {
    var user = requireSession_(token);
    require_(user, 'booking.approve');
    return ok(Bookings_decide(user, vUuid(bookingId, 'รหัสคำขอ'), 'approved',
              vString(comment, 'ความเห็น', 500)), 'อนุมัติคำขอเรียบร้อย');
  });
}

function rejectBooking(token, bookingId, comment) {
  return guard('rejectBooking', function () {
    var user = requireSession_(token);
    require_(user, 'booking.approve');
    var c = vRequired(comment, 'เหตุผลที่ไม่อนุมัติ');
    return ok(Bookings_decide(user, vUuid(bookingId, 'รหัสคำขอ'), 'rejected', c),
              'บันทึกผลไม่อนุมัติเรียบร้อย');
  });
}

function returnBookingForRevision(token, bookingId, comment) {
  return guard('returnBookingForRevision', function () {
    var user = requireSession_(token);
    require_(user, 'booking.approve');
    var c = vRequired(comment, 'สิ่งที่ต้องแก้ไข');
    return ok(Bookings_decide(user, vUuid(bookingId, 'รหัสคำขอ'), 'returned', c),
              'ส่งกลับให้แก้ไขเรียบร้อย');
  });
}

function cancelBooking(token, bookingId, reason) {
  return guard('cancelBooking', function () {
    var user = requireSession_(token);
    require_(user, 'booking.cancel');
    var r = vRequired(reason, 'เหตุผลการยกเลิก');
    return ok(Bookings_cancel(user, vUuid(bookingId, 'รหัสคำขอ'), r), 'ยกเลิกคำขอเรียบร้อย');
  });
}

/* ===========================================================================
 * ทะเบียนอุปกรณ์
 * ======================================================================== */

function listEquipmentCategories(token) {
  return guard('listEquipmentCategories', function () {
    var user = requireSession_(token);
    require_(user, 'equipment.view');
    return ok(Equipment_categories());
  });
}

function listEquipment(token, filters) {
  return guard('listEquipment', function () {
    var user = requireSession_(token);
    require_(user, 'equipment.view');
    return ok(Equipment_list(filters || {}));
  });
}

function getEquipmentDetail(token, equipmentId) {
  return guard('getEquipmentDetail', function () {
    var user = requireSession_(token);
    require_(user, 'equipment.view');
    return ok(Equipment_detail(vUuid(equipmentId, 'รหัสอุปกรณ์')));
  });
}

function saveEquipment(token, payload) {
  return guard('saveEquipment', function () {
    var user = requireSession_(token);
    requireAny_(user, ['equipment.create', 'equipment.edit']);
    return ok(Equipment_save(user, payload || {}), 'บันทึกข้อมูลอุปกรณ์เรียบร้อย');
  });
}

function setEquipmentActive(token, equipmentId, isActive) {
  return guard('setEquipmentActive', function () {
    var user = requireSession_(token);
    require_(user, 'equipment.delete');
    return ok(Equipment_setActive(user, vUuid(equipmentId, 'รหัสอุปกรณ์'), !!isActive),
              'ปรับสถานะอุปกรณ์เรียบร้อย');
  });
}

function previewEquipmentImport(token, csvText) {
  return guard('previewEquipmentImport', function () {
    var user = requireSession_(token);
    require_(user, 'equipment.import');
    return ok(Equipment_importPreview(csvText || ''));
  });
}

function commitEquipmentImport(token, csvText) {
  return guard('commitEquipmentImport', function () {
    var user = requireSession_(token);
    require_(user, 'equipment.import');
    return ok(Equipment_importCommit(user, csvText || ''), 'นำเข้าข้อมูลอุปกรณ์เรียบร้อย');
  });
}

function getEquipmentImportTemplate(token) {
  return guard('getEquipmentImportTemplate', function () {
    var user = requireSession_(token);
    require_(user, 'equipment.import');
    return ok({ filename: 'equipment_import_template.csv', csv: Equipment_importTemplate() });
  });
}

/* ===========================================================================
 * ยืม–คืนอุปกรณ์
 * ======================================================================== */

function createBorrowRequest(token, payload) {
  return guard('createBorrowRequest', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.create');
    return ok(Borrow_create(user, payload || {}), 'ส่งคำขอยืมอุปกรณ์เรียบร้อย');
  });
}

function listMyBorrows(token, filters) {
  return guard('listMyBorrows', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.view');
    return ok(Borrow_listMine(user, filters || {}));
  });
}

function listAllBorrows(token, filters) {
  return guard('listAllBorrows', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.view_all');
    return ok(Borrow_listAll(filters || {}));
  });
}

function getBorrowDetail(token, requestId) {
  return guard('getBorrowDetail', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.view');
    return ok(Borrow_detail(user, vUuid(requestId, 'รหัสคำขอ')));
  });
}

function approveBorrowRequest(token, requestId, comment) {
  return guard('approveBorrowRequest', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.approve');
    return ok(Borrow_decide(user, vUuid(requestId, 'รหัสคำขอ'), 'approved',
              vString(comment, 'ความเห็น', 500)), 'อนุมัติคำขอยืมเรียบร้อย');
  });
}

function rejectBorrowRequest(token, requestId, comment) {
  return guard('rejectBorrowRequest', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.approve');
    var c = vRequired(comment, 'เหตุผลที่ไม่อนุมัติ');
    return ok(Borrow_decide(user, vUuid(requestId, 'รหัสคำขอ'), 'rejected', c),
              'บันทึกผลไม่อนุมัติเรียบร้อย');
  });
}

function endorseBorrowRequest(token, requestId, comment) {
  return guard('endorseBorrowRequest', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.endorse');
    return ok(Borrow_endorse(user, vUuid(requestId, 'รหัสคำขอ'), vString(comment, 'ความเห็น', 500)),
              'รับรองคำขอเรียบร้อย');
  });
}

function cancelBorrowRequest(token, requestId, reason) {
  return guard('cancelBorrowRequest', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.cancel');
    return ok(Borrow_cancel(user, vUuid(requestId, 'รหัสคำขอ'), vRequired(reason, 'เหตุผลการยกเลิก')),
              'ยกเลิกคำขอเรียบร้อย');
  });
}

function recordEquipmentIssue(token, requestId, items) {
  return guard('recordEquipmentIssue', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.issue');
    return ok(Borrow_issue(user, vUuid(requestId, 'รหัสคำขอ'), items || []), 'บันทึกการจ่ายอุปกรณ์เรียบร้อย');
  });
}

function recordEquipmentReturn(token, requestId, items) {
  return guard('recordEquipmentReturn', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.return');
    return ok(Borrow_return(user, vUuid(requestId, 'รหัสคำขอ'), items || []), 'บันทึกการรับคืนเรียบร้อย');
  });
}

function listOverdue(token) {
  return guard('listOverdue', function () {
    var user = requireSession_(token);
    require_(user, 'borrow.view_all');
    return ok(Borrow_overdue());
  });
}

/* ===========================================================================
 * รายงาน
 * ======================================================================== */

function listReportTypes(token) {
  return guard('listReportTypes', function () {
    var user = requireSession_(token);
    require_(user, 'report.view');
    return ok(Reports_list().filter(function (r) {
      return can_(user, REPORT_DEFS[r.key].perm);
    }));
  });
}

function getReports(token, reportKey, params) {
  return guard('getReports', function () {
    var user = requireSession_(token);
    require_(user, 'report.view');
    return ok(Reports_run(user, String(reportKey || ''), params || {}));
  });
}

function exportReportCsv(token, reportKey, params) {
  return guard('exportReportCsv', function () {
    var user = requireSession_(token);
    require_(user, 'report.export');
    var res = Reports_exportCsv(user, String(reportKey || ''), params || {});
    audit_(user, 'report.export', 'report', reportKey, 'ส่งออกรายงาน ' + reportKey);
    return ok(res);
  });
}

/* ===========================================================================
 * การแจ้งเตือน
 * ======================================================================== */

function listNotifications(token, onlyUnread) {
  return guard('listNotifications', function () {
    var user = requireSession_(token);
    return ok(Notifications_list(user, !!onlyUnread));
  });
}

function markNotificationRead(token, notificationId) {
  return guard('markNotificationRead', function () {
    var user = requireSession_(token);
    return ok(Notifications_markRead(user, notificationId));
  });
}

function markAllNotificationsRead(token) {
  return guard('markAllNotificationsRead', function () {
    var user = requireSession_(token);
    return ok(Notifications_markAllRead(user), 'ทำเครื่องหมายอ่านทั้งหมดแล้ว');
  });
}

/* ===========================================================================
 * ผู้ดูแลระบบ
 * ======================================================================== */

function listUsers(token, filters) {
  return guard('listUsers', function () {
    var user = requireSession_(token);
    require_(user, 'user.view');
    return ok(Admin_listUsers(filters || {}));
  });
}

function saveUser(token, payload) {
  return guard('saveUser', function () {
    var user = requireSession_(token);
    require_(user, 'user.manage');
    return ok(Admin_saveUser(user, payload || {}), 'บันทึกข้อมูลผู้ใช้เรียบร้อย');
  });
}

function setUserRoles(token, userId, roleCodes) {
  return guard('setUserRoles', function () {
    var user = requireSession_(token);
    require_(user, 'user.manage');
    return ok(Admin_setUserRoles(user, vUuid(userId, 'รหัสผู้ใช้'), roleCodes || []),
              'ปรับบทบาทผู้ใช้เรียบร้อย');
  });
}

function setUserStatus(token, userId, status) {
  return guard('setUserStatus', function () {
    var user = requireSession_(token);
    require_(user, 'user.manage');
    return ok(Admin_setUserStatus(user, vUuid(userId, 'รหัสผู้ใช้'),
              vEnum(status, 'สถานะ', ['pending', 'active', 'suspended'])), 'ปรับสถานะผู้ใช้เรียบร้อย');
  });
}

function listRoles(token) {
  return guard('listRoles', function () {
    var user = requireSession_(token);
    require_(user, 'user.view');
    return ok(Admin_listRoles());
  });
}

function getSystemSettings(token) {
  return guard('getSystemSettings', function () {
    var user = requireSession_(token);
    require_(user, 'setting.manage');
    return ok(Admin_getSettings());
  });
}

function saveSystemSetting(token, key, value) {
  return guard('saveSystemSetting', function () {
    var user = requireSession_(token);
    require_(user, 'setting.manage');
    return ok(Admin_saveSetting(user, String(key || ''), value), 'บันทึกการตั้งค่าเรียบร้อย');
  });
}

function listWorkflows(token) {
  return guard('listWorkflows', function () {
    var user = requireSession_(token);
    require_(user, 'setting.manage');
    return ok(Admin_listWorkflows());
  });
}

function listAuditLogs(token, filters) {
  return guard('listAuditLogs', function () {
    var user = requireSession_(token);
    require_(user, 'audit.view');
    return ok(Admin_listAuditLogs(filters || {}));
  });
}

function checkSystemHealth(token) {
  return guard('checkSystemHealth', function () {
    var user = requireSession_(token);
    require_(user, 'setting.manage');
    return ok(Admin_health());
  });
}

/* ===========================================================================
 * Time-driven trigger (ตั้งใน Apps Script > Triggers ให้รันวันละครั้ง)
 * ======================================================================== */

function dailyMaintenanceJob() {
  try {
    var n = SB.rpc('fn_mark_overdue', {});
    console.log('fn_mark_overdue -> ' + JSON.stringify(n));
    writeAudit_(null, 'system', 'system.daily_job', 'system', null,
                'ตรวจรายการเกินกำหนดคืนและปิดรายการจองที่ผ่านพ้นเวลา');
  } catch (e) {
    console.error('dailyMaintenanceJob failed: ' + e);
  }
}
