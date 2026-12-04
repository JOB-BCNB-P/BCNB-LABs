/* =============================================================
   api.js — ตัวแปลงชื่อ API เดิมให้เรียกชั้นโดเมนฝั่ง browser
   -------------------------------------------------------------
   ทำไมต้องมีไฟล์นี้

   หน้าเว็บเดิมเรียก Backend ผ่าน APP.api('<ชื่อฟังก์ชัน>', ...) ซึ่ง
   google.script.run ส่งไปรันบนเซิร์ฟเวอร์ Apps Script แล้วคืนค่าเป็น
   { success, data, message } รูปแบบเดียวกันทุกครั้ง

   ไฟล์นี้รับชื่อเดิมทั้ง 48 ชื่อ แล้วเรียกฟังก์ชันในชั้นโดเมนแทน
   พร้อมห่อผลลัพธ์ให้เป็นรูปแบบเดิม ผลคือไฟล์ js/pages/*.js และ js/ui.js
   ที่ย้ายมาจาก Page_*.html กับ Components.html ใช้ต่อได้โดยไม่ต้องแก้

   นี่เป็นการตัดสินใจโดยเจตนา ไม่ใช่ทางลัด การเขียนหน้าเว็บใหม่ทั้ง 6 หน้า
   เพื่อเปลี่ยนรูปแบบการเรียกเท่านั้น มีแต่เพิ่มความเสี่ยงที่จะพลาด
   โดยไม่ได้อะไรกลับมา ส่วนที่ต้องเขียนใหม่จริงคือชั้นสิทธิ์ ซึ่งย้ายลง
   ฐานข้อมูลไปแล้วทั้งหมด

   สิ่งที่เปลี่ยนจริงในชั้นนี้
     * ไม่มี token แนบไปกับทุกคำขออีกแล้ว Supabase Auth แนบ JWT ให้เอง
     * ชื่อที่หายไปจากฉบับเดิมคือ loginWithGoogle และ logout
       ย้ายไปอยู่ใน AUTH เพราะเป็นเรื่องของ Supabase Auth ไม่ใช่ API ของแอป
   ============================================================= */

var API = (function () {

  /* ตารางแปลงชื่อเดิม -> ฟังก์ชันในชั้นโดเมน
     จัดกลุ่มตามหน้าเพื่อให้ไล่ตรวจกับ js/pages/*.js ได้ง่าย */
  var MAP = {

    /* ---------- แดชบอร์ด ---------- */
    getDashboardSummary: function ()            { return Dashboard_summary(); },

    /* ---------- ห้องและปฏิทิน ---------- */
    listBuildings:       function ()            { return Rooms_listBuildings(); },
    listRoomTypes:       function ()            { return Rooms_listTypes(); },
    listRooms:           function (f)           { return Rooms_list(f || {}); },
    getRoomDetail:       function (id)          { return Rooms_detail(id); },
    saveRoom:            function (p)           { return Rooms_save(p || {}); },
    saveBuilding:        function (p)           { return Rooms_saveBuilding(p || {}); },
    setRoomActive:       function (id, on)      { return Rooms_setActive(id, on); },
    getRoomCalendar:     function (p)           { return Rooms_calendar(p || {}); },
    checkRoomAvailability: function (roomId, s, e, ex) { return Rooms_checkAvailability(roomId, s, e, ex); },

    /* ---------- คำขอจองห้อง ---------- */
    createRoomBooking:   function (p)           { return Bookings_create(p || {}); },
    listMyBookings:      function (f)           { return Bookings_listMine(f || {}); },
    listAllBookings:     function (f)           { return Bookings_listAll(f || {}); },
    getBookingDetails:   function (id)          { return Bookings_detail(id); },
    listPendingApprovals: function ()           { return Bookings_pendingForUser(); },
    endorseBooking:      function (id, c)       { return Bookings_endorse(id, c); },
    approveBooking:      function (id, c)       { return Bookings_decide(id, 'approved', c); },
    rejectBooking:       function (id, c)       { return Bookings_decide(id, 'rejected', c); },
    returnBookingForRevision: function (id, c)  { return Bookings_decide(id, 'returned', c); },
    cancelBooking:       function (id, r)       { return Bookings_cancel(id, r); },

    /* ---------- ทะเบียนอุปกรณ์ ---------- */
    listEquipmentCategories: function ()        { return Equipment_categories(); },
    listEquipment:       function (f)           { return Equipment_list(f || {}); },
    getEquipmentDetail:  function (id)          { return Equipment_detail(id); },
    saveEquipment:       function (p)           { return Equipment_save(p || {}); },
    setEquipmentActive:  function (id, on)      { return Equipment_setActive(id, on); },
    getEquipmentImportTemplate: function ()     { return Equipment_importTemplate(); },
    previewEquipmentImport: function (csv)      { return Equipment_importPreview(csv); },
    commitEquipmentImport:  function (csv)      { return Equipment_importCommit(csv); },

    /* ---------- คำขอยืม-คืน ---------- */
    createBorrowRequest: function (p)           { return Borrow_create(p || {}); },
    listMyBorrows:       function (f)           { return Borrow_listMine(f || {}); },
    listAllBorrows:      function (f)           { return Borrow_listAll(f || {}); },
    getBorrowDetail:     function (id)          { return Borrow_detail(id); },
    endorseBorrowRequest: function (id, c)      { return Borrow_endorse(id, c); },
    approveBorrowRequest: function (id, c)      { return Borrow_decide(id, 'approved', c); },
    rejectBorrowRequest:  function (id, c)      { return Borrow_decide(id, 'rejected', c); },
    cancelBorrowRequest:  function (id, r)      { return Borrow_cancel(id, r); },
    recordEquipmentIssue: function (id, items)  { return Borrow_issue(id, items); },
    recordEquipmentReturn: function (id, items) { return Borrow_return(id, items); },
    listOverdue:         function ()            { return Borrow_overdue(); },

    /* ---------- การแจ้งเตือน ---------- */
    listNotifications:   function (unread)      { return Notifications_list(unread); },
    markNotificationRead: function (id)         { return Notifications_markRead(id); },
    markAllNotificationsRead: function ()       { return Notifications_markAllRead(); },

    /* ---------- รายงาน ---------- */
    listReportTypes:     function ()            { return Promise.resolve(Reports_list()); },
    getReports:          function (key, p)      { return Reports_run(key, p || {}); },
    exportReportCsv:     function (key, p)      { return Reports_exportCsv(key, p || {}); },

    /* ---------- ผู้ใช้ บทบาท ตั้งค่า ---------- */
    listUsers:           function (f)           { return Admin_listUsers(f || {}); },
    saveUser:            function (p)           { return Admin_saveUser(p || {}); },
    setUserRoles:        function (id, codes)   { return Admin_setUserRoles(id, codes); },
    setUserStatus:       function (id, st)      { return Admin_setUserStatus(id, st); },
    listRoles:           function ()            { return Admin_listRoles(); },
    getSystemSettings:   function ()            { return Admin_getSettings(); },
    saveSystemSetting:   function (k, v)        { return Admin_saveSetting(k, v); },
    listWorkflows:       function ()            { return Admin_listWorkflows(); },
    listAuditLogs:       function (f)           { return Admin_listAuditLogs(f || {}); },
    checkSystemHealth:   function ()            { return Admin_health(); },

    /* ---------- ข้อมูลตัวตน ---------- */
    whoami:              function ()            { return AUTH.whoami(); },
    updateMyProfile:     function (p)           { return SB.rpc('api_update_my_profile', { p_payload: p || {} }); }
  };

  // ชื่อเดิมบางชื่อที่หน้าเว็บเรียกไม่ตรงกับตารางข้างบน
  MAP.saveSystemSetting = MAP.saveSystemSetting;
  MAP.saveSetting       = MAP.saveSystemSetting;

  var inflight = {};   // กันการยิงซ้ำด้วยคีย์เดียวกัน

  /**
   * เรียก API ตามชื่อเดิม และคืนค่าเป็นรูปแบบ { success, data, message }
   * เหมือนที่ฝั่งหน้าเว็บคาดหวังไว้ตั้งแต่ฉบับ Apps Script
   */
  function call(name, args, opts) {
    opts = opts || {};
    var fn = MAP[name];

    if (!fn) {
      // ถือเป็นข้อผิดพลาดของโปรแกรม ไม่ใช่ของผู้ใช้ จึงบอกตรง ๆ ว่าชื่อใด
      // เพื่อให้แก้ได้เร็ว ไม่ต้องเดา
      console.error('ไม่พบ API ชื่อ ' + name + ' ในตารางแปลงชื่อของ js/api.js');
      return Promise.reject(Object.assign(
        new Error('ฟังก์ชัน ' + name + ' ยังไม่ได้เชื่อมต่อในเวอร์ชันนี้'),
        { code: 'NOT_IMPLEMENTED' }));
    }

    var key = opts.dedupeKey || (name + ':' + JSON.stringify(args || []));
    if (inflight[key]) return inflight[key];

    var p = (async function () {
      try {
        var data = await fn.apply(null, args || []);
        return { success: true, data: data };
      } catch (e) {
        throw normalizeError(e);
      }
    })();

    inflight[key] = p;
    p.then(function () { delete inflight[key]; },
           function () { delete inflight[key]; });
    return p;
  }

  /**
   * แปลง error ทุกชนิดให้เป็นข้อความภาษาไทยที่แสดงต่อผู้ใช้ได้
   *
   * รูปแบบที่ชั้นล่างส่งขึ้นมา
   *   VALIDATION:<ข้อความ>  ผู้ใช้กรอกข้อมูลไม่ถูก แสดงข้อความตรง ๆ ได้
   *   DB:<ข้อความ>          ฐานข้อมูลปฏิเสธ แสดงข้อความตรง ๆ ได้
   *   FORBIDDEN             ไม่มีสิทธิ์ ไม่เปิดเผยว่าขาดสิทธิ์ใด
   *   อื่น ๆ                 ไม่คาดหมาย ไม่เปิดเผยรายละเอียดภายใน
   */
  function normalizeError(e) {
    var raw = (e && e.message) ? String(e.message) : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
    var out, code = null;

    if (raw.indexOf('VALIDATION:') === 0) {
      out = raw.slice('VALIDATION:'.length); code = 'VALIDATION';
    } else if (raw.indexOf('DB:') === 0) {
      out = raw.slice('DB:'.length); code = 'DB';
    } else if (raw === 'FORBIDDEN' || raw.indexOf('ท่านไม่มีสิทธิ์') === 0) {
      out = 'ท่านไม่มีสิทธิ์ดำเนินการนี้'; code = 'FORBIDDEN';
    } else if (/ไม่พบบัญชีผู้ใช้ที่ใช้งานได้/.test(raw)) {
      out = 'บัญชีของท่านยังไม่ได้รับอนุมัติ หรือถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ';
      code = 'NO_PROFILE';
    } else if (/หมดเวลาการใช้งาน/.test(raw)) {
      out = raw; code = 'AUTH_EXPIRED';
    } else if (e && e.code === 'NOT_IMPLEMENTED') {
      out = raw; code = 'NOT_IMPLEMENTED';
    } else {
      // ไม่ส่งรายละเอียดภายในให้ผู้ใช้ แต่ต้องเห็นใน console เพื่อแก้ปัญหา
      console.error('ข้อผิดพลาดที่ไม่คาดหมาย:', e);
      out = 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง หากยังเกิดซ้ำกรุณาแจ้งผู้ดูแลระบบ';
      code = 'UNEXPECTED';
    }

    var err = new Error(out);
    err.code = code;
    return err;
  }

  /** ชื่อ API ทั้งหมดที่รองรับ ใช้ตรวจความครบถ้วนในชุดทดสอบ */
  function names() { return Object.keys(MAP).sort(); }

  return { call: call, names: names, normalizeError: normalizeError };
})();
