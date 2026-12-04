/* ไฟล์นี้แปลงมาจาก gas/Page_Borrow.html ของสถาปัตยกรรม Apps Script เดิม
   โครงสร้างและการแสดงผลคงเดิม เปลี่ยนเฉพาะชั้นเรียก Backend */

/* =============================================================
   Page_Borrow.html — ยืม–คืนอุปกรณ์
   สร้างคำขอ / รายการของฉัน / จ่าย / รับคืน / ค้างคืน / รายละเอียด
   ============================================================= */

/* ============================ สร้างคำขอยืม ============================ */

PAGES['borrow_new'] = {
  title: 'สร้างคำขอยืมอุปกรณ์',
  sub: 'เลือกอุปกรณ์และระบุกำหนดคืน',

  render: function (view, params) {
    return APP.all({
      eq: APP.api('listEquipment', { lendableOnly: true, limit: 300 }),
      users: loadEndorsers()
    }).then(function (ctx) {
      var me = APP.user();
      var list = ctx.eq.data;
      var today = UI.todayYmd();

      var h = '<form id="brForm" autocomplete="off"><div class="card">' +
        '<div class="card-head"><div><h3>รายละเอียดคำขอยืม</h3>' +
        '<div class="sub">ผู้ยืม: ' + UI.esc(me.fullName) + '</div></div></div>';

      h += '<div class="form-grid">' +
        UI.field({ name: 'purpose', label: 'วัตถุประสงค์', required: true, span2: true,
                   type: 'textarea', rows: 2 }) +
        UI.field({ name: 'activity', label: 'กิจกรรม / รายวิชา', maxlength: 200 }) +
        UI.field({ name: 'department', label: 'หน่วยงาน', maxlength: 200,
                   value: me.department || '' }) +
        UI.field({ name: 'useLocation', label: 'สถานที่นำไปใช้งาน', maxlength: 300, span2: true }) +
        UI.field({ name: 'pickupDate', label: 'วันที่รับอุปกรณ์', type: 'date', required: true,
                   value: today, min: today }) +
        UI.field({ name: 'pickupTime', label: 'เวลารับ', type: 'time', value: '09:00' }) +
        UI.field({ name: 'dueDate', label: 'วันกำหนดคืน', type: 'date', required: true,
                   value: UI.addDaysYmd(today, 7), min: today }) +
        UI.field({ name: 'dueTime', label: 'เวลาคืน', type: 'time', value: '16:00' }) +
        UI.field({ name: 'note', label: 'หมายเหตุ', span2: true, type: 'textarea', rows: 2 }) +
        '</div>';

      h += '<div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--line)">';
      if (me.isStudent) {
        h += '<div class="notice info"><span data-icon="info"></span><div>' +
             'คำขอของนักศึกษาต้องผ่านการรับรองจากอาจารย์ก่อนเข้าสู่ขั้นตอนอนุมัติ</div></div>' +
             '<div class="form-grid">' +
          UI.field({ name: 'endorserId', label: 'อาจารย์ผู้รับรอง', type: 'select', required: true,
            value: me.advisorId || '', placeholder: '— เลือกอาจารย์ —',
            options: ctx.users.map(function (u) { return { value: u.id, label: u.fullName }; }) }) +
          '</div>';
      } else {
        h += '<div class="form-grid">' +
          UI.field({ name: 'isStudentReq', label: 'บันทึกคำขอแทนนักศึกษา', type: 'checkbox', span2: true }) +
          '</div><div class="form-grid" id="stuBlockB" hidden>' +
          UI.field({ name: 'onBehalfName', label: 'ชื่อ-นามสกุลนักศึกษา', maxlength: 200 }) +
          UI.field({ name: 'onBehalfCode', label: 'รหัสนักศึกษา', maxlength: 50 }) +
          UI.field({ name: 'endorserId', label: 'อาจารย์ผู้รับรอง', type: 'select',
            placeholder: '— เลือกอาจารย์ —',
            options: ctx.users.map(function (u) { return { value: u.id, label: u.fullName }; }) }) +
          '</div>';
      }
      h += '</div></div>';

      /* ----- ตัวเลือกอุปกรณ์ ----- */
      h += '<div class="card" style="margin-top:16px">' +
        '<div class="card-head"><div><h3>รายการอุปกรณ์ที่ขอยืม</h3>' +
        '<div class="sub">เลือกได้สูงสุด 50 รายการต่อคำขอ</div></div></div>' +
        '<div class="filters"><div class="field" style="flex:1 1 240px">' +
        '<label for="eqPick">ค้นหาและเพิ่มอุปกรณ์</label>' +
        '<select id="eqPick"><option value="">— เลือกอุปกรณ์ —</option>' +
        list.map(function (e) {
          return '<option value="' + UI.esc(e.id) + '" data-unit="' + UI.esc(e.unit) +
                 '" data-avail="' + e.qtyAvailable + '" data-code="' + UI.esc(e.code) +
                 '" data-name="' + UI.esc(e.name) + '">' +
                 UI.esc(e.code + ' — ' + e.name + ' (คงเหลือ ' + e.qtyAvailable + ' ' + e.unit + ')') +
                 '</option>';
        }).join('') + '</select></div>' +
        '<button type="button" class="btn btn-g" id="btnAddEq">' +
        '<span data-icon="plus"></span> เพิ่มรายการ</button></div>' +
        '<div id="pickedBox"></div></div>';

      h += '<div class="btn-row" style="margin-top:16px;justify-content:flex-end">' +
        '<button type="submit" class="btn btn-p" id="btnBrSubmit">' +
        '<span data-icon="check"></span> ส่งคำขอยืม</button></div></form>';

      view.innerHTML = h;
      UI.paintIcons(view);
      UI.attachBeHints(view);

      var picked = [];

      var chk = view.querySelector('[name="isStudentReq"]');
      if (chk) chk.addEventListener('change', function () {
        document.getElementById('stuBlockB').hidden = !chk.checked;
      });

      function renderPicked() {
        var box = document.getElementById('pickedBox');
        if (!picked.length) {
          box.innerHTML = UI.empty('ยังไม่ได้เลือกอุปกรณ์', 'เลือกอุปกรณ์จากรายการด้านบนแล้วกดเพิ่มรายการ');
          UI.paintIcons(box);
          return;
        }
        box.innerHTML = UI.table([
          { label: 'รหัส', render: function (r) { return UI.esc(r.code); } },
          { label: 'ชื่ออุปกรณ์', render: function (r) { return UI.esc(r.name); } },
          { label: 'คงเหลือ', align: 'right', render: function (r) {
              return UI.nf(r.avail) + ' ' + UI.esc(r.unit); } },
          { label: 'จำนวนที่ขอ', align: 'right', render: function (r) {
              return '<input type="number" min="1" max="' + r.avail + '" value="' + r.qty +
                     '" data-qty="' + UI.esc(r.id) + '" style="width:92px;min-height:36px;' +
                     'padding:6px 8px;border-radius:9px;border:1px solid var(--line);' +
                     'background:var(--input-bg);text-align:right">'; } },
          { label: '', render: function (r) {
              return '<button type="button" class="btn btn-g btn-sm" data-del="' + UI.esc(r.id) +
                     '">ลบ</button>'; } }
        ], picked);

        Array.prototype.forEach.call(box.querySelectorAll('[data-qty]'), function (inp) {
          inp.addEventListener('change', function () {
            var it = picked.filter(function (p) { return p.id === inp.dataset.qty; })[0];
            if (!it) return;
            var v = parseInt(inp.value, 10);
            if (isNaN(v) || v < 1) v = 1;
            if (v > it.avail) { v = it.avail; UI.toast('warn', 'จำนวนเกินที่คงเหลือ'); }
            it.qty = v; inp.value = v;
          });
        });
        Array.prototype.forEach.call(box.querySelectorAll('[data-del]'), function (b) {
          b.addEventListener('click', function () {
            picked = picked.filter(function (p) { return p.id !== b.dataset.del; });
            renderPicked();
          });
        });
      }

      function addFromSelect(id) {
        var sel = document.getElementById('eqPick');
        var opt = sel.querySelector('option[value="' + id + '"]');
        if (!opt) return;
        if (picked.some(function (p) { return p.id === id; })) {
          UI.toast('warn', 'เลือกอุปกรณ์นี้ไว้แล้ว'); return;
        }
        if (picked.length >= 50) { UI.toast('warn', 'เลือกได้ไม่เกิน 50 รายการ'); return; }
        var avail = parseInt(opt.dataset.avail, 10) || 0;
        if (avail <= 0) { UI.toast('warn', 'อุปกรณ์นี้ไม่มีคงเหลือให้ยืม'); return; }
        picked.push({ id: id, code: opt.dataset.code, name: opt.dataset.name,
                      unit: opt.dataset.unit, avail: avail, qty: 1 });
        sel.value = '';
        renderPicked();
      }

      document.getElementById('btnAddEq').addEventListener('click', function () {
        var id = document.getElementById('eqPick').value;
        if (!id) { UI.toast('warn', 'กรุณาเลือกอุปกรณ์ก่อน'); return; }
        addFromSelect(id);
      });

      if (params.equipmentId) addFromSelect(params.equipmentId);
      renderPicked();

      document.getElementById('brForm').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var btn = document.getElementById('btnBrSubmit');
        var f = UI.readForm(view);
        UI.clearFormErrors(view);

        var okFlag = true;
        if (!f.purpose) { UI.setFieldError(view, 'purpose', 'กรุณาระบุวัตถุประสงค์'); okFlag = false; }
        if (!f.pickupDate) { UI.setFieldError(view, 'pickupDate', 'กรุณาเลือกวันที่รับ'); okFlag = false; }
        if (!f.dueDate) { UI.setFieldError(view, 'dueDate', 'กรุณาเลือกวันกำหนดคืน'); okFlag = false; }
        if (f.dueDate && f.pickupDate && f.dueDate < f.pickupDate) {
          UI.setFieldError(view, 'dueDate', 'วันกำหนดคืนต้องไม่ก่อนวันรับ'); okFlag = false;
        }
        if ((f.isStudentReq || me.isStudent) && !f.endorserId) {
          UI.setFieldError(view, 'endorserId', 'ต้องระบุอาจารย์ผู้รับรอง'); okFlag = false;
        }
        if (!picked.length) { UI.toast('warn', 'กรุณาเลือกอุปกรณ์อย่างน้อย 1 รายการ'); okFlag = false; }
        if (!okFlag) return;

        f.items = picked.map(function (p) { return { equipmentId: p.id, qty: p.qty }; });

        UI.busyBtn(btn, true, 'กำลังส่งคำขอ');
        APP.api('createBorrowRequest', f)
          .then(function (res) {
            UI.toast('ok', 'ส่งคำขอ ' + res.data.requestNo + ' เรียบร้อย');
            APP.refreshBell();
            APP.go('borrow_detail', { id: res.data.id });
          })
          .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
      });
    });
  }
};

/* ============================ รายการยืม ============================ */

function borrowListPage(title, sub, apiName, extraFilter) {
  return {
    title: title, sub: sub,
    render: function (view) {
      var h = '<div class="card"><div class="filters">' +
        UI.field({ name: 'status', label: 'สถานะ', type: 'select', options: [
          { value: '', label: 'ทุกสถานะ' },
          { value: 'pending_endorsement', label: 'รออาจารย์รับรอง' },
          { value: 'pending_approval', label: 'รออนุมัติ' },
          { value: 'approved', label: 'อนุมัติแล้ว (รอจ่าย)' },
          { value: 'borrowed', label: 'ยืมอยู่' },
          { value: 'partially_returned', label: 'คืนบางส่วน' },
          { value: 'returned', label: 'คืนครบแล้ว' },
          { value: 'overdue', label: 'เกินกำหนดคืน' },
          { value: 'rejected', label: 'ไม่อนุมัติ' },
          { value: 'cancelled', label: 'ยกเลิก' }],
          value: extraFilter && extraFilter.status ? extraFilter.status : '' }) +
        UI.field({ name: 'from', label: 'ตั้งแต่วันที่', type: 'date' }) +
        UI.field({ name: 'to', label: 'ถึงวันที่', type: 'date' }) +
        '<button class="btn btn-p" id="btnBF"><span data-icon="search"></span> ค้นหา</button>' +
        (APP.can('borrow.create') ? '<button class="btn btn-g" onclick="APP.go(\'borrow_new\')">' +
          '<span data-icon="plus"></span> สร้างคำขอ</button>' : '') +
        '</div><div id="brList">' + UI.skeletonRows(5) + '</div></div>';
      view.innerHTML = h;
      UI.paintIcons(view);
      UI.attachBeHints(view);

      function load() {
        var f = UI.readForm(view);
        var box = document.getElementById('brList');
        box.innerHTML = UI.skeletonRows(4);
        return APP.api(apiName, f).then(function (res) {
          box.innerHTML = UI.table([
            { label: 'เลขที่', render: function (r) {
                return '<a href="#" onclick="APP.go(\'borrow_detail\',{id:\'' + r.id +
                       '\'});return false"><b>' + UI.esc(r.requestNo) + '</b></a>' +
                       '<div class="cell-sub">' + UI.esc(r.createdAtTxt) + '</div>'; } },
            { label: 'ผู้ยืม / วัตถุประสงค์', render: function (r) {
                return '<div class="cell-main">' + UI.esc(r.requesterName) + '</div>' +
                       '<div class="cell-sub">' + UI.esc(r.purpose) + '</div>'; } },
            { label: 'รับ', render: function (r) { return UI.esc(r.pickupTxt); } },
            { label: 'กำหนดคืน', render: function (r) {
                return UI.esc(r.dueTxt) +
                  (r.overdueDays > 0 ? '<div class="cell-sub" style="color:var(--c-red)">เกิน ' +
                   r.overdueDays + ' วัน</div>' : ''); } },
            { label: 'สถานะ', render: function (r) { return UI.statusPill(r.status, r.statusText); } }
          ], res.data, 'ยังไม่มีคำขอยืมอุปกรณ์');
        }).catch(function (e) { box.innerHTML = UI.errorState(e.message); });
      }

      document.getElementById('btnBF').addEventListener('click', load);
      return load();
    }
  };
}

PAGES['my_borrows'] = borrowListPage('รายการยืมของฉัน',
  'คำขอยืมอุปกรณ์ที่ท่านสร้างหรือเป็นผู้รับรอง', 'listMyBorrows');

PAGES['borrow_approve'] = borrowListPage('อนุมัติคำขอยืม',
  'คำขอยืมอุปกรณ์ทั้งหมด', 'listAllBorrows', { status: 'pending_approval' });

PAGES['issue'] = borrowListPage('จ่ายอุปกรณ์',
  'คำขอที่อนุมัติแล้ว รอจ่ายอุปกรณ์', 'listAllBorrows', { status: 'approved' });

PAGES['receive'] = borrowListPage('รับคืนอุปกรณ์',
  'คำขอที่ยังมีอุปกรณ์ค้างคืน', 'listAllBorrows', { status: 'borrowed' });

/* ============================ ค้างคืน / เกินกำหนด ============================ */

PAGES['overdue'] = {
  title: 'ค้างคืน / เกินกำหนด',
  sub: 'รายการที่ใกล้ครบกำหนดภายใน 3 วัน และที่เกินกำหนดแล้ว',

  render: function (view) {
    return APP.api('listOverdue').then(function (res) {
      var rows = res.data;
      var late = rows.filter(function (r) { return r.isOverdue; });
      var soon = rows.filter(function (r) { return !r.isOverdue; });

      var h = '<div class="card"><div class="card-head"><div><h3>เกินกำหนดคืน</h3>' +
        '<div class="sub">' + late.length + ' รายการ ต้องติดตามจากผู้ยืมโดยตรง</div></div></div>' +
        UI.table(overdueCols(), late, 'ไม่มีรายการเกินกำหนด') + '</div>';

      h += '<div class="card" style="margin-top:16px"><div class="card-head"><div>' +
        '<h3>ใกล้ครบกำหนดคืน</h3><div class="sub">' + soon.length + ' รายการ</div></div></div>' +
        UI.table(overdueCols(), soon, 'ไม่มีรายการใกล้ครบกำหนด') + '</div>';

      view.innerHTML = h;
    });
  }
};

function overdueCols() {
  return [
    { label: 'เลขที่', render: function (r) {
        return '<a href="#" onclick="APP.go(\'borrow_detail\',{id:\'' + r.id +
               '\'});return false"><b>' + UI.esc(r.requestNo) + '</b></a>'; } },
    { label: 'ผู้ยืม', render: function (r) {
        return '<div class="cell-main">' + UI.esc(r.requesterName) + '</div>' +
               '<div class="cell-sub">' + UI.esc(r.purpose) + '</div>'; } },
    { label: 'กำหนดคืน', render: function (r) { return UI.esc(r.dueTxt); } },
    { label: 'สถานะ', render: function (r) {
        return r.overdueDays > 0 ? UI.statusPill('overdue', 'เกิน ' + r.overdueDays + ' วัน')
                                 : UI.statusPill('borrowed', r.statusText); } },
    { label: '', render: function (r) {
        return APP.can('borrow.return')
          ? '<button class="btn btn-p btn-sm" onclick="APP.go(\'borrow_detail\',{id:\'' + r.id +
            '\'})">รับคืน</button>' : ''; } }
  ];
}

/* ============================ รายละเอียดคำขอยืม ============================ */

PAGES['borrow_detail'] = {
  title: 'รายละเอียดคำขอยืมอุปกรณ์',
  sub: '',
  inMenu: false,
  menuKey: 'my_borrows',

  render: function (view, params) {
    if (!params.id) { view.innerHTML = UI.errorState('ไม่ได้ระบุคำขอ'); return; }

    return APP.api('getBorrowDetail', params.id).then(function (res) {
      var r = res.data;
      document.getElementById('pgTitle').textContent = r.requestNo;
      document.getElementById('pgSub').textContent = r.requesterName + ' · ' + r.statusText;

      var h = '<div class="btn-row" style="margin-bottom:14px">' +
        '<button class="btn btn-g btn-sm" onclick="APP.go(\'my_borrows\')">' +
        '<span data-icon="back"></span> กลับรายการ</button></div>';

      h += '<div class="row c2"><div class="card">' +
        '<div class="card-head"><div><h3>ข้อมูลคำขอ</h3></div>' +
        UI.statusPill(r.status, r.statusText) + '</div><dl class="kv">' +
        '<dt>เลขที่คำขอ</dt><dd>' + UI.esc(r.requestNo) + '</dd>' +
        '<dt>ผู้ยืม</dt><dd>' + UI.esc(r.requesterName) + '</dd>' +
        (r.onBehalfName ? '<dt>ผู้ใช้จริง (นักศึกษา)</dt><dd>' + UI.esc(r.onBehalfName) +
          (r.onBehalfCode ? ' (' + UI.esc(r.onBehalfCode) + ')' : '') + '</dd>' : '') +
        (r.endorsedAtTxt ? '<dt>อาจารย์รับรองเมื่อ</dt><dd>' + UI.esc(r.endorsedAtTxt) + '</dd>' : '') +
        '<dt>วัตถุประสงค์</dt><dd>' + UI.esc(r.purpose) + '</dd>' +
        (r.activity ? '<dt>กิจกรรม/รายวิชา</dt><dd>' + UI.esc(r.activity) + '</dd>' : '') +
        (r.useLocation ? '<dt>สถานที่ใช้งาน</dt><dd>' + UI.esc(r.useLocation) + '</dd>' : '') +
        '<dt>วันเวลารับ</dt><dd>' + UI.esc(r.pickupTxt) + '</dd>' +
        '<dt>กำหนดคืน</dt><dd>' + UI.esc(r.dueTxt) +
          (r.overdueDays > 0 ? ' <span class="pill red"><span class="d"></span>เกิน ' +
           r.overdueDays + ' วัน</span>' : '') + '</dd>' +
        (r.returnedTxt ? '<dt>คืนครบเมื่อ</dt><dd>' + UI.esc(r.returnedTxt) + '</dd>' : '') +
        (r.note ? '<dt>หมายเหตุ</dt><dd>' + UI.esc(r.note) + '</dd>' : '') +
        (r.cancelReason ? '<dt>เหตุผลการยกเลิก</dt><dd>' + UI.esc(r.cancelReason) + '</dd>' : '') +
        '</dl></div>';

      h += '<div class="card"><div class="card-head"><h3>ลำดับการอนุมัติ</h3></div><div class="steps">';
      r.approvals.forEach(function (a) {
        var cls = a.decision === 'approved' ? 'ok'
                : a.decision === 'rejected' ? 'no'
                : (a.stepNo === r.currentStep ? 'wait' : '');
        h += '<div class="step"><div class="step-dot ' + cls + '">' + a.stepNo + '</div>' +
          '<div class="step-body"><b>' + UI.esc(a.stepName) + '</b><span class="meta">' +
          UI.esc(a.decisionText) + (a.decidedBy ? ' · ' + UI.esc(a.decidedBy) : '') +
          (a.decidedAtTxt ? ' · ' + UI.esc(a.decidedAtTxt) : '') + '</span>' +
          (a.comment ? '<div class="cmt">' + UI.esc(a.comment) + '</div>' : '') + '</div></div>';
      });
      h += '</div></div></div>';

      h += '<div class="card" style="margin-bottom:16px"><div class="card-head">' +
        '<h3>รายการอุปกรณ์</h3></div>' +
        UI.table([
          { label: 'รหัส', key: 'code' },
          { label: 'ชื่ออุปกรณ์', render: function (i) {
              return '<div class="cell-main">' + UI.esc(i.name) + '</div>' +
                     '<div class="cell-sub">คงเหลือในคลัง ' + UI.nf(i.stockAvailable) + ' ' +
                     UI.esc(i.unit) + '</div>'; } },
          { label: 'ขอยืม', align: 'right', key: 'qtyRequested' },
          { label: 'อนุมัติ', align: 'right', key: 'qtyApproved' },
          { label: 'จ่ายแล้ว', align: 'right', key: 'qtyIssued' },
          { label: 'คืนดี', align: 'right', key: 'qtyReturned' },
          { label: 'ชำรุด', align: 'right', key: 'qtyDamaged' },
          { label: 'สูญหาย', align: 'right', key: 'qtyLost' },
          { label: 'ค้างคืน', align: 'right', render: function (i) {
              return i.outstanding > 0
                ? '<b style="color:var(--c-red)">' + i.outstanding + '</b>' : '0'; } }
        ], r.items) + '</div>';

      var acts = [];
      if (r.canEndorse) acts.push('<button class="btn btn-p" data-bact="endorse">' +
        '<span data-icon="check"></span> รับรองคำขอ</button>');
      if (r.canDecide) {
        acts.push('<button class="btn btn-ok" data-bact="approve">อนุมัติ</button>');
        acts.push('<button class="btn btn-d" data-bact="reject">ไม่อนุมัติ</button>');
      }
      if (r.canIssue)   acts.push('<button class="btn btn-p" data-bact="issue">' +
        '<span data-icon="issue"></span> จ่ายอุปกรณ์</button>');
      if (r.canReceive) acts.push('<button class="btn btn-ok" data-bact="receive">' +
        '<span data-icon="receive"></span> รับคืนอุปกรณ์</button>');
      if (r.canCancel)  acts.push('<button class="btn btn-g" data-bact="cancel">ยกเลิกคำขอ</button>');

      if (acts.length) {
        h += '<div class="card" style="margin-bottom:16px"><div class="card-head">' +
          '<h3>การดำเนินการ</h3></div><div class="btn-row">' + acts.join('') + '</div></div>';
      }

      h += '<div class="card"><div class="card-head"><h3>ประวัติธุรกรรม</h3></div>' +
        UI.table([
          { label: 'เวลา', key: 'atTxt' },
          { label: 'รายการ', key: 'typeText' },
          { label: 'อุปกรณ์', key: 'equipment' },
          { label: 'จำนวน', key: 'qty', align: 'right' },
          { label: 'เจ้าหน้าที่', key: 'actor' },
          { label: 'หมายเหตุ', key: 'note' }
        ], r.transactions, 'ยังไม่มีธุรกรรม') + '</div>';

      view.innerHTML = h;
      UI.paintIcons(view);

      Array.prototype.forEach.call(view.querySelectorAll('[data-bact]'), function (b) {
        b.addEventListener('click', function () { borrowAction(r, b.dataset.bact); });
      });
    });
  }
};

function borrowAction(r, act) {
  if (act === 'issue')   { openIssueDialog(r); return; }
  if (act === 'receive') { openReturnDialog(r); return; }

  var cfg = {
    endorse: { api: 'endorseBorrowRequest', title: 'รับรองคำขอยืมของนักศึกษา',
               okText: 'รับรอง', needComment: false },
    approve: { api: 'approveBorrowRequest', title: 'อนุมัติคำขอยืม',
               okText: 'อนุมัติ', needComment: false },
    reject:  { api: 'rejectBorrowRequest', title: 'ไม่อนุมัติคำขอยืม', kind: 'danger',
               okText: 'บันทึกไม่อนุมัติ', needComment: true, label: 'เหตุผลที่ไม่อนุมัติ' },
    cancel:  { api: 'cancelBorrowRequest', title: 'ยกเลิกคำขอยืม', kind: 'danger',
               okText: 'ยืนยันยกเลิก', needComment: true, label: 'เหตุผลการยกเลิก' }
  }[act];
  if (!cfg) return;

  UI.openModal({
    title: cfg.title,
    body: '<p style="margin:0 0 14px;color:var(--text-2);font-size:13.5px">' +
          UI.esc(r.requestNo + ' · ' + r.requesterName) + '</p><div class="form-grid one">' +
          UI.field({ name: 'comment', label: cfg.label || 'ความเห็น (ถ้ามี)',
                     type: 'textarea', rows: 3 }) + '</div>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn ' + (cfg.kind === 'danger' ? 'btn-d' : 'btn-p') + '" id="btnBDo">' +
            UI.esc(cfg.okText) + '</button>'
  });

  document.getElementById('btnBDo').addEventListener('click', function () {
    var md = document.getElementById('mdBody');
    var comment = (md.querySelector('[name="comment"]').value || '').trim();
    if (cfg.needComment && !comment) {
      UI.setFieldError(md, 'comment', 'กรุณาระบุ' + (cfg.label || 'เหตุผล')); return;
    }
    var btn = this;
    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api(cfg.api, r.id, comment)
      .then(function (res) {
        UI.closeModal(); UI.toast('ok', res.message || 'บันทึกเรียบร้อย');
        APP.refreshBell(); APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}

/* ---------------------- จ่ายอุปกรณ์ ---------------------- */

function openIssueDialog(r) {
  var pend = r.items.filter(function (i) {
    return (i.qtyApproved - i.qtyIssued) > 0;
  });
  if (!pend.length) { UI.toast('warn', 'ไม่มีรายการที่ยังต้องจ่าย'); return; }

  var rows = pend.map(function (i) {
    var remain = i.qtyApproved - i.qtyIssued;
    return '<tr><td><div class="cell-main">' + UI.esc(i.code) + '</div>' +
      '<div class="cell-sub">' + UI.esc(i.name) + '</div></td>' +
      '<td class="num">' + remain + ' ' + UI.esc(i.unit) + '</td>' +
      '<td class="num">' + UI.nf(i.stockAvailable) + '</td>' +
      '<td><input type="number" min="0" max="' + Math.min(remain, i.stockAvailable) +
        '" value="' + Math.min(remain, i.stockAvailable) + '" data-iq="' + UI.esc(i.id) +
        '" style="width:88px;min-height:36px;padding:6px 8px;border-radius:9px;' +
        'border:1px solid var(--line);background:var(--input-bg);text-align:right"></td>' +
      '<td><select data-ic="' + UI.esc(i.id) + '" style="min-height:36px;padding:6px 8px;' +
        'border-radius:9px;border:1px solid var(--line);background:var(--input-bg)">' +
        '<option value="good">ดี</option><option value="fair">พอใช้</option>' +
        '<option value="poor">ควรซ่อม</option></select></td></tr>';
  }).join('');

  UI.openModal({
    wide: true,
    title: 'จ่ายอุปกรณ์ — ' + r.requestNo,
    body: '<div class="notice info"><span data-icon="info"></span><div>' +
      'ตรวจสภาพอุปกรณ์ก่อนจ่ายและบันทึกไว้ เพื่อใช้เทียบตอนรับคืน<br>' +
      'ระบบจะตัดยอดคงเหลือทันทีเมื่อบันทึก และจะไม่ยอมให้จ่ายเกินจำนวนคงเหลือ</div></div>' +
      '<div class="tbl-wrap"><table><thead><tr>' +
      '<th>อุปกรณ์</th><th style="text-align:right">ต้องจ่าย</th>' +
      '<th style="text-align:right">คงเหลือ</th><th>จ่ายจริง</th><th>สภาพก่อนจ่าย</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="form-grid one" style="margin-top:14px">' +
      UI.field({ name: 'issueNote', label: 'หมายเหตุการจ่าย', type: 'textarea', rows: 2 }) + '</div>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn btn-p" id="btnDoIssue">บันทึกการจ่าย</button>'
  });

  document.getElementById('btnDoIssue').addEventListener('click', function () {
    var md = document.getElementById('mdBody');
    var note = (md.querySelector('[name="issueNote"]').value || '').trim();
    var items = [];
    Array.prototype.forEach.call(md.querySelectorAll('[data-iq]'), function (inp) {
      var q = parseInt(inp.value, 10) || 0;
      if (q <= 0) return;
      var sel = md.querySelector('[data-ic="' + inp.dataset.iq + '"]');
      items.push({ itemId: inp.dataset.iq, qty: q,
                   condition: sel ? sel.value : 'good', note: note });
    });
    if (!items.length) { UI.toast('warn', 'กรุณาระบุจำนวนที่จ่ายอย่างน้อย 1 รายการ'); return; }

    var btn = this;
    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api('recordEquipmentIssue', r.id, items)
      .then(function (res) {
        UI.closeModal();
        UI.toast('ok', 'จ่ายอุปกรณ์แล้ว ' + res.data.issued + ' หน่วย');
        APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}

/* ---------------------- รับคืนอุปกรณ์ ---------------------- */

function openReturnDialog(r) {
  var pend = r.items.filter(function (i) { return i.outstanding > 0; });
  if (!pend.length) { UI.toast('warn', 'ไม่มีรายการค้างคืน'); return; }

  var rows = pend.map(function (i) {
    function numIn(kind, max, val) {
      return '<input type="number" min="0" max="' + max + '" value="' + val +
        '" data-' + kind + '="' + UI.esc(i.id) + '" style="width:76px;min-height:36px;' +
        'padding:6px 8px;border-radius:9px;border:1px solid var(--line);' +
        'background:var(--input-bg);text-align:right">';
    }
    return '<tr><td><div class="cell-main">' + UI.esc(i.code) + '</div>' +
      '<div class="cell-sub">' + UI.esc(i.name) + '</div></td>' +
      '<td class="num"><b>' + i.outstanding + '</b> ' + UI.esc(i.unit) + '</td>' +
      '<td>' + numIn('rg', i.outstanding, i.outstanding) + '</td>' +
      '<td>' + numIn('rd', i.outstanding, 0) + '</td>' +
      '<td>' + numIn('rl', i.outstanding, 0) + '</td>' +
      '<td><input type="text" data-rn="' + UI.esc(i.id) + '" placeholder="ระบุเมื่อชำรุด/สูญหาย" ' +
      'style="min-width:150px;min-height:36px;padding:6px 10px;border-radius:9px;' +
      'border:1px solid var(--line);background:var(--input-bg)"></td></tr>';
  }).join('');

  UI.openModal({
    wide: true,
    title: 'รับคืนอุปกรณ์ — ' + r.requestNo,
    body: '<div class="notice info"><span data-icon="info"></span><div>' +
      'รองรับการคืนบางส่วน — กรอกเฉพาะจำนวนที่รับคืนครั้งนี้<br>' +
      'กรณีชำรุดหรือสูญหายต้องระบุรายละเอียดเพื่อใช้เป็นหลักฐาน</div></div>' +
      '<div class="tbl-wrap"><table><thead><tr><th>อุปกรณ์</th>' +
      '<th style="text-align:right">ค้างคืน</th><th>คืนสภาพดี</th><th>ชำรุด</th>' +
      '<th>สูญหาย</th><th>รายละเอียด</th></tr></thead><tbody>' + rows + '</tbody></table></div>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn btn-ok" id="btnDoReturn">บันทึกการรับคืน</button>'
  });

  document.getElementById('btnDoReturn').addEventListener('click', function () {
    var md = document.getElementById('mdBody');
    var items = [], bad = false;

    Array.prototype.forEach.call(md.querySelectorAll('[data-rg]'), function (inp) {
      var id = inp.dataset.rg;
      var g = parseInt(inp.value, 10) || 0;
      var d = parseInt((md.querySelector('[data-rd="' + id + '"]') || {}).value, 10) || 0;
      var l = parseInt((md.querySelector('[data-rl="' + id + '"]') || {}).value, 10) || 0;
      var n = ((md.querySelector('[data-rn="' + id + '"]') || {}).value || '').trim();
      if (g + d + l <= 0) return;
      if ((d > 0 || l > 0) && !n) { bad = true; }
      items.push({ itemId: id, qtyGood: g, qtyDamaged: d, qtyLost: l,
                   condition: d > 0 ? 'broken' : 'good', note: n });
    });

    if (!items.length) { UI.toast('warn', 'กรุณาระบุจำนวนที่รับคืนอย่างน้อย 1 รายการ'); return; }
    if (bad) { UI.toast('warn', 'กรุณาระบุรายละเอียดกรณีอุปกรณ์ชำรุดหรือสูญหาย'); return; }

    var btn = this;
    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api('recordEquipmentReturn', r.id, items)
      .then(function (res) {
        UI.closeModal();
        UI.toast('ok', res.data.outstanding > 0
          ? 'บันทึกการคืนบางส่วนแล้ว คงค้างอีก ' + res.data.outstanding + ' หน่วย'
          : 'รับคืนครบถ้วนเรียบร้อย');
        APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}