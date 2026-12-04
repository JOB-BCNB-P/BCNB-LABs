/* ไฟล์นี้แปลงมาจาก gas/Page_Bookings.html ของสถาปัตยกรรม Apps Script เดิม
   โครงสร้างและการแสดงผลคงเดิม เปลี่ยนเฉพาะชั้นเรียก Backend */

/* =============================================================
   Page_Bookings.html — สร้างคำขอจองห้อง / รายการของฉัน /
                        กล่องงานรออนุมัติ / รายละเอียดคำขอ
   ============================================================= */

/** รายชื่ออาจารย์สำหรับเลือกเป็นผู้รับรอง (ต้องมีสิทธิ์ user.view) */
var ENDORSER_CACHE = null;
function loadEndorsers() {
  if (ENDORSER_CACHE) return Promise.resolve(ENDORSER_CACHE);
  if (!APP.can('user.view')) { ENDORSER_CACHE = []; return Promise.resolve([]); }
  return APP.api('listUsers', { status: 'active', limit: 300 }).then(function (r) {
    ENDORSER_CACHE = r.data.filter(function (u) {
      return !u.isStudent && u.roles.some(function (x) {
        return ['instructor', 'admin', 'executive'].indexOf(x.code) >= 0;
      });
    });
    return ENDORSER_CACHE;
  }).catch(function () { ENDORSER_CACHE = []; return []; });
}

/** วันที่+เวลาตามเวลาไทย -> ISO UTC (เซิร์ฟเวอร์ตรวจซ้ำอีกชั้นเสมอ) */
function thaiLocalToIso(ymd, hm) {
  var d = String(ymd).split('-'), t = String(hm).split(':');
  return new Date(Date.UTC(+d[0], +d[1] - 1, +d[2], +t[0], +t[1], 0) - 7 * 3600000).toISOString();
}

/* ============================ สร้างคำขอจอง ============================ */

PAGES['booking_new'] = {
  title: 'สร้างคำขอจองห้อง',
  sub: 'กรอกรายละเอียดการขอใช้ห้องปฏิบัติการ',

  render: function (view, params) {
    return APP.all({ rooms: loadRooms(), users: loadEndorsers() }).then(function (ctx) {
      var me = APP.user();
      var today = UI.todayYmd();
      var bookable = ctx.rooms.filter(function (r) {
        return r.isBookable && r.status === 'available';
      });

      var h = '<form id="bkForm" autocomplete="off"><div class="card">';
      h += '<div class="card-head"><div><h3>รายละเอียดคำขอ</h3>' +
           '<div class="sub">ผู้ขอ: ' + UI.esc(me.fullName) +
           ' · ระบบจะตรวจสอบเวลาซ้ำก่อนรับคำขอ</div></div></div>';

      h += '<div class="form-grid">' +
        UI.field({ name: 'roomId', label: 'ห้องปฏิบัติการ', type: 'select', required: true,
          placeholder: '— เลือกห้อง —', value: params.roomId || '',
          options: bookable.map(function (r) {
            return { value: r.id, label: r.code + ' — ' + r.name +
                     (r.capacity ? ' (' + r.capacity + ' คน)' : '') };
          }) }) +
        UI.field({ name: 'bookingType', label: 'ประเภทการใช้ห้อง', type: 'select', required: true,
          value: 'class', options: [
            { value: 'class', label: 'การเรียนการสอน' },
            { value: 'activity', label: 'กิจกรรม' },
            { value: 'exam', label: 'การสอบ' },
            { value: 'meeting', label: 'ประชุม' },
            { value: 'other', label: 'อื่น ๆ' }] }) +
        UI.field({ name: 'date', label: 'วันที่ใช้งาน', type: 'date', required: true,
          value: today, min: today }) +
        UI.field({ name: 'startTime', label: 'เวลาเริ่มต้น', type: 'time', required: true, value: '09:00' }) +
        UI.field({ name: 'endTime', label: 'เวลาสิ้นสุด', type: 'time', required: true, value: '12:00',
          hint: 'เวลาสิ้นสุดไม่นับรวม จึงจองต่อเนื่อง 09:00–12:00 และ 12:00–15:00 ได้' }) +
        UI.field({ name: 'attendeeCount', label: 'จำนวนผู้ใช้งาน (คน)', type: 'number', min: 0 }) +
        UI.field({ name: 'courseCode', label: 'รหัสวิชา', maxlength: 50 }) +
        UI.field({ name: 'courseName', label: 'ชื่อวิชา / กิจกรรม', maxlength: 200 }) +
        UI.field({ name: 'studentGroup', label: 'กลุ่มเรียน / ชั้นปี', maxlength: 100 }) +
        UI.field({ name: 'purpose', label: 'วัตถุประสงค์การใช้ห้อง', required: true, span2: true,
          type: 'textarea', rows: 2 }) +
        UI.field({ name: 'needResources', label: 'อุปกรณ์ / สิ่งอำนวยความสะดวกที่ต้องการ',
          span2: true, type: 'textarea', rows: 2 }) +
        UI.field({ name: 'note', label: 'รายละเอียดเพิ่มเติม', span2: true, type: 'textarea', rows: 2 }) +
        '</div>';

      h += '<div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--line)">';
      if (me.isStudent) {
        h += '<div class="notice info"><span data-icon="info"></span><div>' +
             'คำขอของนักศึกษาต้องผ่านการรับรองจากอาจารย์ก่อน จึงจะเข้าสู่ขั้นตอนอนุมัติ</div></div>' +
             '<div class="form-grid">' +
          UI.field({ name: 'endorserId', label: 'อาจารย์ผู้รับรอง', type: 'select', required: true,
            value: me.advisorId || '', placeholder: '— เลือกอาจารย์ —',
            options: ctx.users.map(function (u) { return { value: u.id, label: u.fullName }; }) }) +
          '</div>';
      } else {
        h += '<div class="form-grid">' +
          UI.field({ name: 'isStudentReq', label: 'บันทึกคำขอแทนนักศึกษา', type: 'checkbox', span2: true,
            hint: 'เลือกเมื่อผู้ใช้ห้องจริงเป็นนักศึกษา ระบบจะบังคับให้ระบุอาจารย์ผู้รับรอง' }) +
          '</div><div class="form-grid" id="stuBlock" hidden>' +
          UI.field({ name: 'onBehalfName', label: 'ชื่อ-นามสกุลนักศึกษา', maxlength: 200 }) +
          UI.field({ name: 'onBehalfCode', label: 'รหัสนักศึกษา', maxlength: 50 }) +
          UI.field({ name: 'endorserId', label: 'อาจารย์ผู้รับรอง', type: 'select',
            placeholder: '— เลือกอาจารย์ —',
            options: ctx.users.map(function (u) { return { value: u.id, label: u.fullName }; }) }) +
          '</div>';
      }
      h += '</div><div id="availBox" style="margin-top:14px"></div>';

      h += '<div class="btn-row" style="margin-top:18px;justify-content:flex-end">' +
        '<button type="button" class="btn btn-g" id="btnCheck">' +
        '<span data-icon="search"></span> ตรวจสอบห้องว่าง</button>' +
        '<button type="submit" class="btn btn-p" id="btnSubmit">' +
        '<span data-icon="check"></span> ส่งคำขอ</button></div></div></form>';

      view.innerHTML = h;
      UI.paintIcons(view);
      UI.attachBeHints(view);

      var chk = view.querySelector('[name="isStudentReq"]');
      if (chk) chk.addEventListener('change', function () {
        document.getElementById('stuBlock').hidden = !chk.checked;
      });

      document.getElementById('btnCheck').addEventListener('click', function () {
        checkAvailability(view, this);
      });
      document.getElementById('bkForm').addEventListener('submit', function (e) {
        e.preventDefault();
        submitBooking(view, document.getElementById('btnSubmit'));
      });
    });
  }
};

function validateBooking(view, f) {
  UI.clearFormErrors(view);
  var okFlag = true;
  if (!f.roomId)    { UI.setFieldError(view, 'roomId', 'กรุณาเลือกห้อง'); okFlag = false; }
  if (!f.date)      { UI.setFieldError(view, 'date', 'กรุณาเลือกวันที่'); okFlag = false; }
  if (!f.startTime) { UI.setFieldError(view, 'startTime', 'กรุณาระบุเวลาเริ่มต้น'); okFlag = false; }
  if (!f.endTime)   { UI.setFieldError(view, 'endTime', 'กรุณาระบุเวลาสิ้นสุด'); okFlag = false; }
  if (f.startTime && f.endTime && f.endTime <= f.startTime) {
    UI.setFieldError(view, 'endTime', 'เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น'); okFlag = false;
  }
  if (!f.purpose)   { UI.setFieldError(view, 'purpose', 'กรุณาระบุวัตถุประสงค์'); okFlag = false; }
  if ((f.isStudentReq || APP.user().isStudent) && !f.endorserId) {
    UI.setFieldError(view, 'endorserId', 'คำขอของนักศึกษาต้องระบุอาจารย์ผู้รับรอง'); okFlag = false;
  }
  return okFlag;
}

function checkAvailability(view, btn) {
  var f = UI.readForm(view);
  if (!f.roomId || !f.date || !f.startTime || !f.endTime) {
    UI.toast('warn', 'กรุณาเลือกห้อง วันที่ และเวลาให้ครบก่อนตรวจสอบ');
    return;
  }
  var box = document.getElementById('availBox');
  UI.busyBtn(btn, true, 'กำลังตรวจสอบ');
  APP.api('checkRoomAvailability', f.roomId,
          thaiLocalToIso(f.date, f.startTime), thaiLocalToIso(f.date, f.endTime), null)
    .then(function (res) {
      if (res.data.available) {
        box.innerHTML = '<div class="notice info"><span data-icon="check"></span>' +
          '<div>ช่วงเวลานี้ว่าง สามารถส่งคำขอได้</div></div>';
      } else {
        box.innerHTML = '<div class="notice warn"><span data-icon="warn"></span><div><b>' +
          'ช่วงเวลานี้ไม่ว่าง</b><br>' +
          (res.data.conflicts.length
            ? 'ทับซ้อนกับ ' + res.data.conflicts.map(function (c) {
                return UI.esc(c.bookingNo + ' (' + c.timeTxt + ')'); }).join(', ')
            : 'อยู่ในช่วงปิดปรับปรุงห้อง') + '</div></div>';
      }
      UI.paintIcons(box);
    })
    .catch(APP.reportError)
    .then(function () { UI.busyBtn(btn, false); });
}

function submitBooking(view, btn) {
  var f = UI.readForm(view);
  if (!validateBooking(view, f)) { UI.toast('warn', 'กรุณาตรวจสอบข้อมูลที่กรอก'); return; }
  UI.busyBtn(btn, true, 'กำลังส่งคำขอ');
  APP.api('createRoomBooking', f)
    .then(function (res) {
      UI.toast('ok', 'ส่งคำขอ ' + res.data.bookingNo + ' เรียบร้อย — ' + res.data.statusText);
      APP.refreshBell();
      APP.go('booking_detail', { id: res.data.id });
    })
    .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
}

/* ============================ รายการจองของฉัน ============================ */

PAGES['my_bookings'] = {
  title: 'รายการจองของฉัน',
  sub: 'คำขอจองห้องที่ท่านสร้าง หรือเป็นอาจารย์ผู้รับรอง',
  render: function (view) { return renderBookingList(view, false); }
};

function renderBookingList(view, all) {
  var h = '<div class="card"><div class="filters">' +
    UI.field({ name: 'status', label: 'สถานะ', type: 'select', options: [
      { value: '', label: 'ทุกสถานะ' },
      { value: 'pending_endorsement', label: 'รออาจารย์รับรอง' },
      { value: 'pending_approval', label: 'รออนุมัติ' },
      { value: 'partially_approved', label: 'อนุมัติบางขั้นตอน' },
      { value: 'approved', label: 'อนุมัติแล้ว' },
      { value: 'rejected', label: 'ไม่อนุมัติ' },
      { value: 'returned', label: 'ส่งกลับแก้ไข' },
      { value: 'cancelled', label: 'ยกเลิก' },
      { value: 'completed', label: 'เสร็จสิ้น' }] }) +
    UI.field({ name: 'from', label: 'ตั้งแต่วันที่', type: 'date' }) +
    UI.field({ name: 'to', label: 'ถึงวันที่', type: 'date' }) +
    '<button class="btn btn-p" id="btnF"><span data-icon="search"></span> ค้นหา</button>' +
    (APP.can('booking.create') ? '<button class="btn btn-g" onclick="APP.go(\'booking_new\')">' +
      '<span data-icon="plus"></span> สร้างคำขอ</button>' : '') +
    '</div><div id="bkList">' + UI.skeletonRows(5) + '</div></div>';
  view.innerHTML = h;
  UI.paintIcons(view);
  UI.attachBeHints(view);

  function load() {
    var f = UI.readForm(view);
    var box = document.getElementById('bkList');
    box.innerHTML = UI.skeletonRows(4);
    return APP.api(all ? 'listAllBookings' : 'listMyBookings', f)
      .then(function (res) {
        box.innerHTML = UI.table([
          { label: 'เลขที่', render: function (r) {
              return '<a href="#" onclick="APP.go(\'booking_detail\',{id:\'' + r.id +
                     '\'});return false"><b>' + UI.esc(r.bookingNo) + '</b></a>' +
                     '<div class="cell-sub">' + UI.esc(r.createdAtTxt) + '</div>'; } },
          { label: 'ห้อง', render: function (r) {
              return '<div class="cell-main">' + UI.esc(r.roomCode) + '</div>' +
                     '<div class="cell-sub">' + UI.esc(r.roomName) + '</div>'; } },
          { label: 'วันเวลาใช้งาน', render: function (r) {
              return '<div class="cell-main">' + UI.esc(r.dateShortTxt) + '</div>' +
                     '<div class="cell-sub">' + UI.esc(r.timeTxt) + '</div>'; } },
          { label: 'ผู้ขอ / วัตถุประสงค์', render: function (r) {
              return '<div class="cell-main">' + UI.esc(r.requesterName) + '</div>' +
                     '<div class="cell-sub">' + UI.esc(r.purpose) + '</div>'; } },
          { label: 'สถานะ', render: function (r) { return UI.statusPill(r.status, r.statusText); } }
        ], res.data, 'ยังไม่มีคำขอจองห้อง');
      })
      .catch(function (e) { box.innerHTML = UI.errorState(e.message); });
  }

  document.getElementById('btnF').addEventListener('click', load);
  return load();
}

/* ============================ กล่องงานรออนุมัติ ============================ */

PAGES['approve'] = {
  title: 'กล่องงานรออนุมัติ',
  sub: 'คำขอที่รอการพิจารณาของท่าน',

  render: function (view) {
    return APP.api('listPendingApprovals').then(function (res) {
      var d = res.data;
      var h = '<div class="card"><div class="card-head"><div><h3>คำขอจองห้อง</h3>' +
              '<div class="sub">' + d.bookings.length + ' รายการ</div></div></div>';
      h += UI.table([
        { label: 'เลขที่', render: function (r) {
            return '<a href="#" onclick="APP.go(\'booking_detail\',{id:\'' + r.id +
                   '\'});return false"><b>' + UI.esc(r.bookingNo) + '</b></a>'; } },
        { label: 'ห้อง / วันเวลา', render: function (r) {
            return '<div class="cell-main">' + UI.esc(r.roomCode) + '</div>' +
                   '<div class="cell-sub">' + UI.esc(r.dateShortTxt + ' ' + r.timeTxt) + '</div>'; } },
        { label: 'ผู้ขอ', render: function (r) {
            return '<div class="cell-main">' + UI.esc(r.requesterName) + '</div>' +
                   '<div class="cell-sub">' + UI.esc(r.purpose) + '</div>'; } },
        { label: 'ขั้นตอน', render: function (r) {
            return UI.statusPill(r.kind === 'endorse' ? 'pending_endorsement' : 'pending_approval',
                                 r.stepName) + '<div class="cell-sub">ขั้นที่ ' + r.stepNo + '</div>'; } },
        { label: '', render: function (r) {
            return '<button class="btn btn-p btn-sm" onclick="APP.go(\'booking_detail\',{id:\'' +
                   r.id + '\'})">พิจารณา</button>'; } }
      ], d.bookings, 'ไม่มีคำขอจองห้องรอพิจารณา');
      h += '</div>';

      if (APP.can('borrow.approve') || APP.can('borrow.endorse')) {
        h += '<div class="card" style="margin-top:16px"><div class="card-head"><div>' +
             '<h3>คำขอยืมอุปกรณ์</h3><div class="sub">' + d.borrows.length + ' รายการ</div></div></div>';
        h += UI.table([
          { label: 'เลขที่', render: function (r) {
              return '<a href="#" onclick="APP.go(\'borrow_detail\',{id:\'' + r.id +
                     '\'});return false"><b>' + UI.esc(r.requestNo) + '</b></a>'; } },
          { label: 'ผู้ยืม', render: function (r) {
              return '<div class="cell-main">' + UI.esc(r.requesterName) + '</div>' +
                     '<div class="cell-sub">' + UI.esc(r.purpose) + '</div>'; } },
          { label: 'รับ – คืน', render: function (r) {
              return '<div class="cell-main">' + UI.esc(r.pickupTxt) + '</div>' +
                     '<div class="cell-sub">ถึง ' + UI.esc(r.dueTxt) + '</div>'; } },
          { label: 'ขั้นตอน', render: function (r) {
              return UI.statusPill('pending_approval', r.stepName); } },
          { label: '', render: function (r) {
              return '<button class="btn btn-p btn-sm" onclick="APP.go(\'borrow_detail\',{id:\'' +
                     r.id + '\'})">พิจารณา</button>'; } }
        ], d.borrows, 'ไม่มีคำขอยืมอุปกรณ์รอพิจารณา');
        h += '</div>';
      }
      view.innerHTML = h;
    });
  }
};

/* ============================ รายละเอียดคำขอจอง ============================ */

PAGES['booking_detail'] = {
  title: 'รายละเอียดคำขอจองห้อง',
  sub: '',
  inMenu: false,
  menuKey: 'my_bookings',

  render: function (view, params) {
    if (!params.id) { view.innerHTML = UI.errorState('ไม่ได้ระบุคำขอ'); return; }

    return APP.api('getBookingDetails', params.id).then(function (res) {
      var b = res.data;
      document.getElementById('pgTitle').textContent = b.bookingNo;
      document.getElementById('pgSub').textContent = b.roomCode + ' · ' + b.dateShortTxt;

      var h = '<div class="btn-row" style="margin-bottom:14px">' +
        '<button class="btn btn-g btn-sm" onclick="APP.go(\'my_bookings\')">' +
        '<span data-icon="back"></span> กลับรายการ</button></div>';

      h += '<div class="row c2"><div class="card">' +
        '<div class="card-head"><div><h3>ข้อมูลคำขอ</h3></div>' +
        UI.statusPill(b.status, b.statusText) + '</div><dl class="kv">' +
        '<dt>เลขที่คำขอ</dt><dd>' + UI.esc(b.bookingNo) + '</dd>' +
        '<dt>ห้อง</dt><dd>' + UI.esc(b.roomCode + ' — ' + b.roomName) + '</dd>' +
        '<dt>วันที่ใช้งาน</dt><dd>' + UI.esc(b.dateTxt) + '</dd>' +
        '<dt>เวลา</dt><dd>' + UI.esc(b.timeTxt) + '</dd>' +
        '<dt>ประเภท</dt><dd>' + UI.esc(b.bookingTypeText) + '</dd>' +
        '<dt>ผู้ขอ</dt><dd>' + UI.esc(b.requesterName) + '</dd>' +
        (b.onBehalfName ? '<dt>ผู้ใช้ห้อง (นักศึกษา)</dt><dd>' + UI.esc(b.onBehalfName) +
          (b.onBehalfCode ? ' (' + UI.esc(b.onBehalfCode) + ')' : '') + '</dd>' : '') +
        (b.endorsedAtTxt ? '<dt>อาจารย์รับรองเมื่อ</dt><dd>' + UI.esc(b.endorsedAtTxt) + '</dd>' : '') +
        (b.courseCode || b.courseName ? '<dt>รายวิชา</dt><dd>' +
          UI.esc([b.courseCode, b.courseName].filter(Boolean).join(' ')) + '</dd>' : '') +
        (b.studentGroup ? '<dt>กลุ่มเรียน</dt><dd>' + UI.esc(b.studentGroup) + '</dd>' : '') +
        (b.attendeeCount ? '<dt>จำนวนผู้ใช้</dt><dd>' + UI.nf(b.attendeeCount) + ' คน</dd>' : '') +
        '<dt>วัตถุประสงค์</dt><dd>' + UI.esc(b.purpose) + '</dd>' +
        (b.needResources ? '<dt>อุปกรณ์ที่ต้องการ</dt><dd>' + UI.esc(b.needResources) + '</dd>' : '') +
        (b.note ? '<dt>หมายเหตุ</dt><dd>' + UI.esc(b.note) + '</dd>' : '') +
        (b.cancelReason ? '<dt>เหตุผลการยกเลิก</dt><dd>' + UI.esc(b.cancelReason) + '</dd>' : '') +
        '<dt>สร้างเมื่อ</dt><dd>' + UI.esc(b.createdAtTxt) + '</dd></dl></div>';

      h += '<div class="card"><div class="card-head"><h3>ลำดับการอนุมัติ</h3></div><div class="steps">';
      b.approvals.forEach(function (a) {
        var cls = a.decision === 'approved' ? 'ok'
                : a.decision === 'rejected' ? 'no'
                : a.decision === 'returned' ? 'ret'
                : (a.stepNo === b.currentStep ? 'wait' : '');
        h += '<div class="step"><div class="step-dot ' + cls + '">' + a.stepNo + '</div>' +
          '<div class="step-body"><b>' + UI.esc(a.stepName) + '</b>' +
          '<span class="meta">' + UI.esc(a.decisionText) +
          (a.decidedBy ? ' · ' + UI.esc(a.decidedBy) : '') +
          (a.decidedAtTxt ? ' · ' + UI.esc(a.decidedAtTxt) : '') + '</span>' +
          (a.comment ? '<div class="cmt">' + UI.esc(a.comment) + '</div>' : '') + '</div></div>';
      });
      h += '</div></div></div>';

      var acts = [];
      if (b.canEndorse) acts.push('<button class="btn btn-p" data-act="endorse">' +
        '<span data-icon="check"></span> รับรองคำขอ</button>');
      if (b.canDecide) {
        acts.push('<button class="btn btn-ok" data-act="approve"><span data-icon="check"></span> อนุมัติ</button>');
        acts.push('<button class="btn btn-warn" data-act="return">ส่งกลับแก้ไข</button>');
        acts.push('<button class="btn btn-d" data-act="reject">ไม่อนุมัติ</button>');
      }
      if (b.canCancel) acts.push('<button class="btn btn-g" data-act="cancel">ยกเลิกคำขอ</button>');

      if (acts.length) {
        h += '<div class="card" style="margin-bottom:16px"><div class="card-head">' +
             '<h3>การดำเนินการ</h3></div><div class="btn-row">' + acts.join('') + '</div></div>';
      }

      h += '<div class="card"><div class="card-head"><h3>ประวัติการเปลี่ยนสถานะ</h3></div>' +
        UI.table([
          { label: 'เวลา', key: 'atTxt' },
          { label: 'จาก', key: 'fromText' },
          { label: 'เป็น', key: 'toText' },
          { label: 'ผู้ดำเนินการ', key: 'actor' },
          { label: 'หมายเหตุ', key: 'note' }
        ], b.history, 'ยังไม่มีประวัติ') + '</div>';

      view.innerHTML = h;
      UI.paintIcons(view);

      Array.prototype.forEach.call(view.querySelectorAll('[data-act]'), function (btn) {
        btn.addEventListener('click', function () { bookingAction(b, btn.dataset.act); });
      });
    });
  }
};

function bookingAction(b, act) {
  var cfg = {
    endorse: { api: 'endorseBooking', title: 'รับรองคำขอของนักศึกษา', needComment: false,
               okText: 'รับรอง', kind: 'info' },
    approve: { api: 'approveBooking', title: 'อนุมัติคำขอจองห้อง', needComment: false,
               okText: 'อนุมัติ', kind: 'info' },
    reject:  { api: 'rejectBooking', title: 'ไม่อนุมัติคำขอ', needComment: true,
               okText: 'บันทึกไม่อนุมัติ', kind: 'danger', label: 'เหตุผลที่ไม่อนุมัติ' },
    'return':{ api: 'returnBookingForRevision', title: 'ส่งกลับให้แก้ไข', needComment: true,
               okText: 'ส่งกลับแก้ไข', kind: 'warn', label: 'สิ่งที่ต้องแก้ไข' },
    cancel:  { api: 'cancelBooking', title: 'ยกเลิกคำขอ', needComment: true,
               okText: 'ยืนยันยกเลิก', kind: 'danger', label: 'เหตุผลการยกเลิก' }
  }[act];
  if (!cfg) return;

  UI.openModal({
    title: cfg.title,
    body: '<p style="margin:0 0 14px;color:var(--text-2);font-size:13.5px">' +
          UI.esc(b.bookingNo + ' · ' + b.roomCode + ' · ' + b.dateShortTxt + ' ' + b.timeTxt) + '</p>' +
          '<div class="form-grid one">' +
          UI.field({ name: 'comment', label: cfg.label || 'ความเห็น (ถ้ามี)',
                     type: 'textarea', rows: 3, required: !!cfg.needComment }) + '</div>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn ' + (cfg.kind === 'danger' ? 'btn-d' : 'btn-p') + '" id="btnDo">' +
            UI.esc(cfg.okText) + '</button>'
  });

  document.getElementById('btnDo').addEventListener('click', function () {
    var md = document.getElementById('mdBody');
    var comment = (md.querySelector('[name="comment"]').value || '').trim();
    if (cfg.needComment && !comment) {
      UI.setFieldError(md, 'comment', 'กรุณาระบุ' + (cfg.label || 'เหตุผล'));
      return;
    }
    var btn = this;
    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api(cfg.api, b.id, comment)
      .then(function (res) {
        UI.closeModal();
        UI.toast('ok', res.message || 'บันทึกเรียบร้อย');
        APP.refreshBell();
        APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}