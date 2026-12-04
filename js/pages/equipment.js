/* ไฟล์นี้แปลงมาจาก gas/Page_Equipment.html ของสถาปัตยกรรม Apps Script เดิม
   โครงสร้างและการแสดงผลคงเดิม เปลี่ยนเฉพาะชั้นเรียก Backend */

/* =============================================================
   Page_Equipment.html — ทะเบียนอุปกรณ์ / รายละเอียด / นำเข้า CSV
   ============================================================= */

var EQ_CACHE = { categories: null };

function loadEqCategories() {
  if (EQ_CACHE.categories) return Promise.resolve(EQ_CACHE.categories);
  return APP.api('listEquipmentCategories').then(function (r) {
    EQ_CACHE.categories = r.data; return r.data;
  });
}

PAGES['equipment'] = {
  title: 'ทะเบียนอุปกรณ์',
  sub: 'ครุภัณฑ์และวัสดุที่ให้ยืม',

  render: function (view) {
    return APP.all({ cats: loadEqCategories(), rooms: loadRooms() }).then(function (ctx) {
      var h = '<div class="card"><div class="filters">' +
        UI.field({ name: 'q', label: 'ค้นหา', placeholder: 'รหัส ชื่อ หรือยี่ห้อ' }) +
        UI.field({ name: 'categoryId', label: 'หมวดหมู่', type: 'select',
          options: [{ value: '', label: 'ทุกหมวดหมู่' }].concat(ctx.cats.map(function (c) {
            return { value: c.id, label: c.name }; })) }) +
        UI.field({ name: 'lendableOnly', label: 'เฉพาะที่พร้อมให้ยืม', type: 'checkbox' }) +
        '<button class="btn btn-p" id="btnEqSearch"><span data-icon="search"></span> ค้นหา</button>' +
        (APP.can('equipment.create')
          ? '<button class="btn btn-g" id="btnNewEq"><span data-icon="plus"></span> เพิ่มอุปกรณ์</button>'
          : '') +
        (APP.can('equipment.import')
          ? '<button class="btn btn-g" id="btnImport"><span data-icon="upload"></span> นำเข้า CSV</button>'
          : '') +
        '</div><div id="eqList">' + UI.skeletonRows(5) + '</div></div>';
      view.innerHTML = h;
      UI.paintIcons(view);

      function search() {
        var f = UI.readForm(view);
        var box = document.getElementById('eqList');
        box.innerHTML = UI.skeletonRows(4);
        return APP.api('listEquipment', {
          q: f.q, categoryId: f.categoryId, lendableOnly: f.lendableOnly, limit: 200
        }).then(function (res) {
          box.innerHTML = UI.table([
            { label: 'รหัส', render: function (r) {
                return '<a href="#" onclick="APP.go(\'equipment_detail\',{id:\'' + r.id +
                       '\'});return false"><b>' + UI.esc(r.code) + '</b></a>'; } },
            { label: 'ชื่ออุปกรณ์', render: function (r) {
                return '<div class="cell-main">' + UI.esc(r.name) + '</div>' +
                       '<div class="cell-sub">' +
                       UI.esc([r.brand, r.model].filter(Boolean).join(' ') || r.categoryName || '-') +
                       '</div>'; } },
            { label: 'จัดเก็บ', render: function (r) { return UI.esc(r.roomCode || '-'); } },
            { label: 'ทั้งหมด', align: 'right', render: function (r) {
                return UI.nf(r.qtyTotal) + ' ' + UI.esc(r.unit); } },
            { label: 'พร้อมให้ยืม', align: 'right', render: function (r) {
                return '<b style="color:' + (r.qtyAvailable > 0 ? 'var(--c-green)' : 'var(--c-red)') +
                       '">' + UI.nf(r.qtyAvailable) + '</b>'; } },
            { label: 'ถูกยืม', align: 'right', render: function (r) { return UI.nf(r.qtyBorrowed); } },
            { label: 'สภาพ', render: function (r) {
                return UI.statusPill(r.condition === 'good' ? 'approved'
                     : (r.condition === 'broken' ? 'rejected' : 'partially_approved'),
                     r.conditionText); } }
          ], res.data, 'ไม่พบอุปกรณ์ที่ตรงกับเงื่อนไข');
        }).catch(function (e) { box.innerHTML = UI.errorState(e.message); });
      }

      document.getElementById('btnEqSearch').addEventListener('click', search);
      view.querySelector('[name="q"]').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') search();
      });
      var nb = document.getElementById('btnNewEq');
      if (nb) nb.addEventListener('click', function () { openEquipmentForm(null, ctx); });
      var ib = document.getElementById('btnImport');
      if (ib) ib.addEventListener('click', openImportDialog);

      return search();
    });
  }
};

function openEquipmentForm(eq, ctx) {
  UI.openModal({
    wide: true,
    title: eq ? 'แก้ไขอุปกรณ์ ' + eq.code : 'เพิ่มอุปกรณ์',
    body: '<div class="form-grid">' +
      UI.field({ name: 'code', label: 'รหัสอุปกรณ์/ครุภัณฑ์', required: true,
                 value: eq ? eq.code : '', maxlength: 50 }) +
      UI.field({ name: 'name', label: 'ชื่ออุปกรณ์', required: true, value: eq ? eq.name : '',
                 maxlength: 200 }) +
      UI.field({ name: 'categoryId', label: 'หมวดหมู่', type: 'select', value: eq ? eq.categoryId : '',
                 placeholder: '— เลือกหมวดหมู่ —',
                 options: ctx.cats.map(function (c) { return { value: c.id, label: c.name }; }) }) +
      UI.field({ name: 'brand', label: 'ยี่ห้อ', value: eq ? eq.brand : '', maxlength: 100 }) +
      UI.field({ name: 'model', label: 'รุ่น', value: eq ? eq.model : '', maxlength: 100 }) +
      UI.field({ name: 'unit', label: 'หน่วยนับ', value: eq ? eq.unit : 'ชิ้น', maxlength: 30 }) +
      UI.field({ name: 'trackMode', label: 'รูปแบบการจัดการ', type: 'select',
                 value: eq ? eq.trackMode : 'bulk',
                 options: [{ value: 'bulk', label: 'นับเป็นจำนวนคงเหลือ' },
                           { value: 'serial', label: 'จัดการรายชิ้น (มีรหัสครุภัณฑ์)' }] }) +
      UI.field({ name: 'qtyTotal', label: 'จำนวนทั้งหมด', type: 'number', min: 0, required: true,
                 value: eq ? eq.qtyTotal : 0,
                 hint: eq ? 'ปรับเพิ่ม/ลดได้ ระบบจะปรับยอดคงเหลือให้ และไม่ยอมให้ติดลบ' : '' }) +
      UI.field({ name: 'roomId', label: 'สถานที่จัดเก็บ', type: 'select', value: eq ? eq.roomId : '',
                 placeholder: '— เลือกห้อง —',
                 options: ctx.rooms.map(function (r) {
                   return { value: r.id, label: r.code + ' — ' + r.name }; }) }) +
      UI.field({ name: 'condition', label: 'สภาพปัจจุบัน', type: 'select',
                 value: eq ? eq.condition : 'good',
                 options: [{ value: 'good', label: 'ดี' }, { value: 'fair', label: 'พอใช้' },
                           { value: 'poor', label: 'ควรซ่อม' }, { value: 'broken', label: 'ชำรุด' }] }) +
      UI.field({ name: 'acquiredDate', label: 'วันที่รับเข้า', type: 'date',
                 value: eq ? eq.acquiredDate : '' }) +
      UI.field({ name: 'warrantyUntil', label: 'วันหมดประกัน', type: 'date',
                 value: eq ? eq.warrantyUntil : '' }) +
      UI.field({ name: 'maxBorrowDays', label: 'ยืมได้ไม่เกิน (วัน)', type: 'number', min: 1,
                 value: eq ? eq.maxBorrowDays : '' }) +
      UI.field({ name: 'isLendable', label: 'เปิดให้ยืม', type: 'checkbox',
                 value: eq ? eq.isLendable : true }) +
      UI.field({ name: 'note', label: 'หมายเหตุ', span2: true, type: 'textarea', rows: 2,
                 value: eq ? eq.note : '' }) +
      '</div>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn btn-p" id="btnSaveEq">บันทึก</button>',
    onReady: function (md) { UI.attachBeHints(md); }
  });

  document.getElementById('btnSaveEq').addEventListener('click', function () {
    var btn = this;
    var md = document.getElementById('mdBody');
    UI.clearFormErrors(md);
    var f = UI.readForm(md);
    if (!f.code) { UI.setFieldError(md, 'code', 'กรุณากรอกรหัสอุปกรณ์'); return; }
    if (!f.name) { UI.setFieldError(md, 'name', 'กรุณากรอกชื่ออุปกรณ์'); return; }
    if (f.qtyTotal === '' || Number(f.qtyTotal) < 0) {
      UI.setFieldError(md, 'qtyTotal', 'จำนวนต้องเป็นตัวเลขไม่ติดลบ'); return;
    }
    if (eq) f.id = eq.id;

    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api('saveEquipment', f)
      .then(function (res) {
        UI.closeModal();
        UI.toast('ok', res.message || 'บันทึกเรียบร้อย');
        APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}

/* ============================ รายละเอียดอุปกรณ์ ============================ */

PAGES['equipment_detail'] = {
  title: 'รายละเอียดอุปกรณ์',
  sub: '',
  inMenu: false,
  menuKey: 'equipment',

  render: function (view, params) {
    if (!params.id) { view.innerHTML = UI.errorState('ไม่ได้ระบุอุปกรณ์'); return; }

    return APP.all({
      eq: APP.api('getEquipmentDetail', params.id),
      cats: loadEqCategories(),
      rooms: loadRooms()
    }).then(function (ctx) {
      var e = ctx.eq.data;
      document.getElementById('pgTitle').textContent = e.code + ' — ' + e.name;
      document.getElementById('pgSub').textContent = e.categoryName || '';

      var h = '<div class="btn-row" style="margin-bottom:14px">' +
        '<button class="btn btn-g btn-sm" onclick="APP.go(\'equipment\')">' +
        '<span data-icon="back"></span> กลับทะเบียน</button>' +
        (APP.can('equipment.edit')
          ? '<button class="btn btn-g btn-sm" id="btnEditEq"><span data-icon="edit"></span> แก้ไข</button>'
          : '') +
        (APP.can('borrow.create') && e.isLendable && e.qtyAvailable > 0
          ? '<button class="btn btn-p btn-sm" onclick="APP.go(\'borrow_new\',{equipmentId:\'' + e.id +
            '\'})"><span data-icon="plus"></span> ขอยืมอุปกรณ์นี้</button>' : '') +
        '</div>';

      h += '<div class="row c2"><div class="card"><div class="card-head"><h3>ข้อมูลอุปกรณ์</h3></div>' +
        '<dl class="kv">' +
        '<dt>รหัส</dt><dd>' + UI.esc(e.code) + '</dd>' +
        '<dt>ชื่อ</dt><dd>' + UI.esc(e.name) + '</dd>' +
        '<dt>หมวดหมู่</dt><dd>' + UI.esc(e.categoryName || '-') + '</dd>' +
        '<dt>ยี่ห้อ / รุ่น</dt><dd>' + UI.esc([e.brand, e.model].filter(Boolean).join(' ') || '-') + '</dd>' +
        '<dt>รูปแบบการจัดการ</dt><dd>' +
          (e.trackMode === 'serial' ? 'รายชิ้น (มีรหัสครุภัณฑ์)' : 'นับเป็นจำนวนคงเหลือ') + '</dd>' +
        '<dt>สถานที่จัดเก็บ</dt><dd>' + UI.esc(e.roomCode || '-') +
          (e.storageNote ? ' · ' + UI.esc(e.storageNote) : '') + '</dd>' +
        '<dt>สภาพ</dt><dd>' + UI.esc(e.conditionText) + '</dd>' +
        '<dt>วันที่รับเข้า</dt><dd>' + UI.esc(e.acquiredDateTxt || '-') + '</dd>' +
        '<dt>หมดประกัน</dt><dd>' + UI.esc(e.warrantyTxt || '-') + '</dd>' +
        '<dt>ยืมได้ไม่เกิน</dt><dd>' + (e.maxBorrowDays ? e.maxBorrowDays + ' วัน' : 'ไม่จำกัด') + '</dd>' +
        '<dt>เปิดให้ยืม</dt><dd>' + (e.isLendable ? 'เปิด' : 'ปิด') + '</dd>' +
        (e.note ? '<dt>หมายเหตุ</dt><dd>' + UI.esc(e.note) + '</dd>' : '') +
        '</dl></div>';

      h += '<div class="card"><div class="card-head"><h3>จำนวนคงเหลือ</h3></div>' +
        UI.donut([
          { n: 'พร้อมให้ยืม', v: e.qtyAvailable, c: '#15a05a' },
          { n: 'ถูกยืม',      v: e.qtyBorrowed,  c: '#0f8fc9' },
          { n: 'ชำรุด',       v: e.qtyDamaged,   c: '#e03b35' },
          { n: 'ส่งซ่อม',     v: e.qtyRepair,    c: '#7a5cf0' }
        ]) +
        '<p style="margin:14px 0 0;font-size:12.5px;color:var(--text-3)">จำนวนในทะเบียน ' +
        UI.nf(e.qtyTotal) + ' ' + UI.esc(e.unit) +
        (e.qtyLost ? ' · เคยสูญหาย ' + UI.nf(e.qtyLost) : '') + '</p></div></div>';

      if (e.trackMode === 'serial') {
        h += '<div class="card" style="margin-bottom:16px"><div class="card-head">' +
          '<h3>อุปกรณ์รายชิ้น</h3><div class="sub">' + e.units.length + ' ชิ้น</div></div>' +
          UI.table([
            { label: 'รหัสครุภัณฑ์', key: 'asset_code' },
            { label: 'Serial', key: 'serial_no' },
            { label: 'สถานะ', render: function (u) {
                return UI.statusPill(u.status === 'available' ? 'approved'
                     : (u.status === 'borrowed' ? 'borrowed' : 'rejected'), u.status); } },
            { label: 'สภาพ', key: 'condition' },
            { label: 'หมายเหตุ', key: 'note' }
          ], e.units, 'ยังไม่ได้บันทึกอุปกรณ์รายชิ้น') + '</div>';
      }

      h += '<div class="card"><div class="card-head"><h3>ประวัติการตรวจสภาพ</h3></div>' +
        UI.table([
          { label: 'เวลา', key: 'atTxt' },
          { label: 'ช่วง', render: function (l) {
              return l.phase === 'before_issue' ? 'ก่อนจ่าย'
                   : (l.phase === 'on_return' ? 'ตอนรับคืน' : 'ตรวจประจำงวด'); } },
          { label: 'สภาพ', key: 'conditionText' },
          { label: 'จำนวน', key: 'qty', align: 'right' },
          { label: 'ผู้บันทึก', key: 'actor' },
          { label: 'รายละเอียด', key: 'detail' }
        ], e.conditionLogs, 'ยังไม่มีประวัติการตรวจสภาพ') + '</div>';

      view.innerHTML = h;
      UI.paintIcons(view);

      var eb = document.getElementById('btnEditEq');
      if (eb) eb.addEventListener('click', function () {
        openEquipmentForm(e, { cats: ctx.cats, rooms: ctx.rooms });
      });
    });
  }
};

/* ============================ นำเข้า CSV ============================ */

function openImportDialog() {
  UI.openModal({
    wide: true,
    title: 'นำเข้าทะเบียนอุปกรณ์จากไฟล์ CSV',
    body:
      '<div class="notice info"><span data-icon="info"></span><div>' +
      'SMS Academic ยังไม่มี API ให้เชื่อมต่อ จึงนำเข้าข้อมูลตั้งต้นด้วยไฟล์ CSV<br>' +
      'ระบบจะตรวจสอบทั้งไฟล์ก่อน และจะบันทึกก็ต่อเมื่อไม่พบข้อผิดพลาดเลย</div></div>' +
      '<div class="btn-row" style="margin-bottom:14px">' +
      '<button class="btn btn-g btn-sm" id="btnTpl"><span data-icon="download"></span> ' +
      'ดาวน์โหลดเทมเพลต CSV</button></div>' +
      '<div class="form-grid one"><div class="field">' +
      '<label for="csvFile">เลือกไฟล์ CSV</label>' +
      '<input type="file" id="csvFile" accept=".csv,text/csv">' +
      '<span class="hint">รหัสอุปกรณ์ที่มีอยู่แล้วจะถูกปรับปรุง รหัสใหม่จะถูกเพิ่ม</span>' +
      '</div></div><div id="impResult" style="margin-top:14px"></div>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ปิด</button>' +
            '<button class="btn btn-p" id="btnCommit" disabled>ยืนยันนำเข้า</button>'
  });

  var csvText = '';

  document.getElementById('btnTpl').addEventListener('click', function () {
    var b = this;
    UI.busyBtn(b, true, 'กำลังสร้าง');
    APP.api('getEquipmentImportTemplate')
      .then(function (res) { UI.downloadText(res.data.filename, res.data.csv); })
      .catch(APP.reportError)
      .then(function () { UI.busyBtn(b, false); });
  });

  document.getElementById('csvFile').addEventListener('change', function () {
    var file = this.files && this.files[0];
    var box = document.getElementById('impResult');
    var commit = document.getElementById('btnCommit');
    commit.disabled = true;
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      box.innerHTML = '<div class="notice err"><span data-icon="warn"></span>' +
        '<div>ไฟล์ใหญ่เกิน 3 MB กรุณาแบ่งไฟล์</div></div>';
      UI.paintIcons(box);
      return;
    }

    var reader = new FileReader();
    box.innerHTML = UI.skeletonRows(3);
    reader.onload = function () {
      csvText = String(reader.result || '');
      APP.api('previewEquipmentImport', csvText)
        .then(function (res) {
          var d = res.data;
          var h = '<div class="notice ' + (d.errorCount ? 'warn' : 'info') + '">' +
            '<span data-icon="' + (d.errorCount ? 'warn' : 'check') + '"></span><div>' +
            'ตรวจพบ ' + d.total + ' บรรทัด · เพิ่มใหม่ ' + d.insertCount +
            ' · ปรับปรุง ' + d.updateCount +
            (d.errorCount ? ' · <b>ผิดพลาด ' + d.errorCount + '</b>' : '') + '</div></div>';
          h += UI.table([
            { label: 'บรรทัด', key: 'line', align: 'right' },
            { label: 'รหัส', key: 'code' },
            { label: 'ชื่อ', key: 'name' },
            { label: 'จำนวน', key: 'qtyTotal', align: 'right' },
            { label: 'การทำงาน', render: function (r) {
                return r.errors.length ? UI.statusPill('rejected', 'ผิดพลาด')
                     : UI.statusPill(r.action === 'insert' ? 'approved' : 'partially_approved',
                                     r.action === 'insert' ? 'เพิ่มใหม่' : 'ปรับปรุง'); } },
            { label: 'ข้อผิดพลาด', render: function (r) {
                return r.errors.length
                  ? '<span style="color:var(--c-red)">' + UI.esc(r.errors.join(' · ')) + '</span>' : ''; } }
          ], d.rows, 'ไม่พบข้อมูล');
          box.innerHTML = h;
          UI.paintIcons(box);
          commit.disabled = !d.canCommit;
        })
        .catch(function (e) { box.innerHTML = UI.errorState(e.message); UI.paintIcons(box); });
    };
    reader.readAsText(file, 'UTF-8');
  });

  document.getElementById('btnCommit').addEventListener('click', function () {
    var btn = this;
    UI.confirm({
      title: 'ยืนยันนำเข้าข้อมูล',
      message: 'ระบบจะเพิ่มและปรับปรุงทะเบียนอุปกรณ์ตามไฟล์ที่ตรวจสอบแล้ว ต้องการดำเนินการต่อหรือไม่',
      okText: 'นำเข้าข้อมูล'
    }).then(function (yes) {
      if (!yes) return;
      UI.busyBtn(btn, true, 'กำลังนำเข้า');
      APP.api('commitEquipmentImport', csvText)
        .then(function (res) {
          var d = res.data;
          UI.closeModal();
          UI.toast('ok', 'นำเข้าเรียบร้อย — เพิ่ม ' + d.inserted + ' ปรับปรุง ' + d.updated +
                   (d.skipped.length ? ' ข้าม ' + d.skipped.length : ''));
          APP.reload();
        })
        .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
    });
  });
}