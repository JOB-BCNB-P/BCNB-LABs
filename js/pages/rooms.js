/* ไฟล์นี้แปลงมาจาก gas/Page_Rooms.html ของสถาปัตยกรรม Apps Script เดิม
   โครงสร้างและการแสดงผลคงเดิม เปลี่ยนเฉพาะชั้นเรียก Backend */

/* =============================================================
   Page_Rooms.html — ปฏิทินการใช้ห้อง / ทะเบียนห้อง / รายละเอียดห้อง
   ============================================================= */

var ROOMS_CACHE = { buildings: null, rooms: null };

function loadBuildings() {
  if (ROOMS_CACHE.buildings) return Promise.resolve(ROOMS_CACHE.buildings);
  return APP.api('listBuildings').then(function (r) {
    ROOMS_CACHE.buildings = r.data; return r.data;
  });
}
function loadRooms(force) {
  if (ROOMS_CACHE.rooms && !force) return Promise.resolve(ROOMS_CACHE.rooms);
  return APP.api('listRooms', { limit: 300 }).then(function (r) {
    ROOMS_CACHE.rooms = r.data; return r.data;
  });
}

/* ============================ ปฏิทิน ============================ */

PAGES['calendar'] = {
  title: 'ปฏิทินการใช้ห้อง',
  sub: 'ตารางการใช้ห้องรายเดือน',

  render: function (view) {
    var today = UI.todayYmd();
    var ym = (PAGES['calendar']._ym) || today.substring(0, 7);
    PAGES['calendar']._ym = ym;

    return APP.all({ rooms: loadRooms(), buildings: loadBuildings() }).then(function (ctx) {
      var roomOpts = [{ value: '', label: 'ทุกห้อง' }].concat(ctx.rooms.map(function (r) {
        return { value: r.id, label: r.code + ' — ' + r.name };
      }));

      var h = '<div class="card">';
      h += '<div class="filters">' +
        UI.field({ name: 'month', label: 'เดือน', type: 'month', value: ym }) +
        UI.field({ name: 'roomId', label: 'ห้องปฏิบัติการ', type: 'select',
                   options: roomOpts, value: PAGES['calendar']._roomId || '' }) +
        '<button class="btn btn-p" id="btnCalGo"><span data-icon="search"></span> แสดง</button>' +
        (APP.can('booking.create')
          ? '<button class="btn btn-g" onclick="APP.go(\'booking_new\')">' +
            '<span data-icon="plus"></span> สร้างคำขอจอง</button>' : '') +
        '</div>';
      h += '<div id="calBox">' + UI.skeletonRows(4) + '</div></div>';
      view.innerHTML = h;
      UI.paintIcons(view);

      document.getElementById('btnCalGo').addEventListener('click', function () {
        PAGES['calendar']._ym = view.querySelector('[name="month"]').value || today.substring(0, 7);
        PAGES['calendar']._roomId = view.querySelector('[name="roomId"]').value;
        drawCalendar(view);
      });

      return drawCalendar(view);
    });
  }
};

function drawCalendar(view) {
  var ym = PAGES['calendar']._ym;
  var roomId = PAGES['calendar']._roomId || '';
  var y = parseInt(ym.substring(0, 4), 10), m = parseInt(ym.substring(5, 7), 10);
  var first = ym + '-01';
  var daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  var last = ym + '-' + ('0' + daysInMonth).slice(-2);
  var box = document.getElementById('calBox');
  box.innerHTML = UI.skeletonRows(4);

  var params = { from: first, to: last };
  if (roomId) params.roomId = roomId;

  return APP.api('getRoomCalendar', params).then(function (res) {
    var byDay = {};
    res.data.events.forEach(function (e) {
      var d = e.start.substring(0, 10);
      // เวลา UTC -> วันตามเวลาไทย
      var th = new Date(new Date(e.start).getTime() + 7 * 3600000);
      d = th.toISOString().substring(0, 10);
      (byDay[d] = byDay[d] || []).push(e);
    });

    var startDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    var today = UI.todayYmd();

    var h = '<h3 style="margin:0 0 12px;font-size:16px">' +
            UI.TH_M[m - 1] + ' ' + (y + 543) + '</h3>';
    h += '<div class="cal-grid">';
    UI.TH_DOW.forEach(function (d) { h += '<div class="cal-head">' + d + '</div>'; });

    for (var i = 0; i < startDow; i++) h += '<div class="cal-day out"></div>';

    for (var day = 1; day <= daysInMonth; day++) {
      var ymd = ym + '-' + ('0' + day).slice(-2);
      var evs = byDay[ymd] || [];
      h += '<div class="cal-day' + (ymd === today ? ' today' : '') + '">' +
           '<div class="cal-num">' + day + '</div>';
      evs.slice(0, 3).forEach(function (e) {
        var cls = e.isMaintenance ? 'maint'
                : (['pending_approval','partially_approved'].indexOf(e.status) >= 0 ? 'pending' : '');
        h += '<div class="cal-ev ' + cls + '" data-eid="' + UI.esc(e.id) + '" title="' +
             UI.esc(e.roomCode + ' ' + e.timeTxt + ' ' + e.purpose) + '">' +
             UI.esc(e.timeTxt.split('–')[0]) + ' ' + UI.esc(e.roomCode) + '</div>';
      });
      if (evs.length > 3) h += '<div class="cal-more">+ อีก ' + (evs.length - 3) + ' รายการ</div>';
      h += '</div>';
    }
    h += '</div>';

    h += '<div class="legend" style="margin-top:16px">' +
         '<span><i style="background:var(--c-primary-050);border:1px solid var(--c-primary)"></i>อนุมัติแล้ว</span>' +
         '<span><i style="background:rgba(246,180,20,.3)"></i>รออนุมัติ / ปิดปรับปรุง</span></div>';

    if (!res.data.events.length) h += UI.empty('เดือนนี้ยังไม่มีรายการจอง');

    box.innerHTML = h;

    Array.prototype.forEach.call(box.querySelectorAll('[data-eid]'), function (el) {
      el.addEventListener('click', function () {
        var id = el.dataset.eid;
        if (String(id).indexOf('maint-') === 0) {
          UI.toast('info', 'ช่วงเวลาปิดปรับปรุงห้อง');
          return;
        }
        APP.go('booking_detail', { id: id });
      });
    });
  });
}

/* ============================ ทะเบียนห้อง ============================ */

PAGES['rooms'] = {
  title: 'รายการห้องปฏิบัติการ',
  sub: 'ทะเบียนอาคารและห้องปฏิบัติการ',

  render: function (view) {
    return loadBuildings().then(function (buildings) {
      var h = '<div class="card">';
      h += '<div class="filters">' +
        UI.field({ name: 'q', label: 'ค้นหา', placeholder: 'รหัสห้อง หรือชื่อห้อง' }) +
        UI.field({ name: 'buildingId', label: 'อาคาร', type: 'select',
          options: [{ value: '', label: 'ทุกอาคาร' }].concat(buildings.map(function (b) {
            return { value: b.id, label: b.code + ' — ' + b.name };
          })) }) +
        UI.field({ name: 'status', label: 'สถานะ', type: 'select', options: [
          { value: '', label: 'ทุกสถานะ' },
          { value: 'available', label: 'พร้อมใช้งาน' },
          { value: 'maintenance', label: 'ปิดปรับปรุง' },
          { value: 'closed', label: 'ไม่เปิดให้จอง' }] }) +
        '<button class="btn btn-p" id="btnSearch"><span data-icon="search"></span> ค้นหา</button>' +
        (APP.can('room.create')
          ? '<button class="btn btn-g" id="btnNewRoom"><span data-icon="plus"></span> เพิ่มห้อง</button>'
          : '') +
        '</div><div id="roomList">' + UI.skeletonRows(5) + '</div></div>';
      view.innerHTML = h;
      UI.paintIcons(view);

      function search() {
        var f = UI.readForm(view);
        var box = document.getElementById('roomList');
        box.innerHTML = UI.skeletonRows(4);
        APP.api('listRooms', { q: f.q, buildingId: f.buildingId, status: f.status, limit: 200 })
          .then(function (res) {
            box.innerHTML = UI.table([
              { label: 'รหัส', render: function (r) {
                  return '<a href="#" onclick="APP.go(\'room_detail\',{id:\'' + r.id +
                         '\'});return false"><b>' + UI.esc(r.code) + '</b></a>'; } },
              { label: 'ชื่อห้อง', render: function (r) {
                  return '<div class="cell-main">' + UI.esc(r.name) + '</div>' +
                         '<div class="cell-sub">' + UI.esc(r.roomTypeName || '-') + '</div>'; } },
              { label: 'อาคาร / ชั้น', render: function (r) {
                  return UI.esc(r.buildingCode) + (r.floor ? ' · ชั้น ' + UI.esc(r.floor) : ''); } },
              { label: 'ความจุ', align: 'right', render: function (r) {
                  return r.capacity ? UI.nf(r.capacity) + ' คน' : '-'; } },
              { label: 'เวลาเปิด-ปิด', render: function (r) {
                  return UI.esc(String(r.openTime).substring(0,5) + '–' +
                                String(r.closeTime).substring(0,5)); } },
              { label: 'สถานะ', render: function (r) {
                  return UI.statusPill(r.status, r.statusText) +
                         (r.isBookable ? '' : ' <span class="pill grey"><span class="d"></span>ไม่เปิดจอง</span>'); } }
            ], res.data, 'ไม่พบห้องที่ตรงกับเงื่อนไข');
            UI.paintIcons(box);
          })
          .catch(function (e) { box.innerHTML = UI.errorState(e.message); });
      }

      document.getElementById('btnSearch').addEventListener('click', search);
      view.querySelector('[name="q"]').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') search();
      });
      var nb = document.getElementById('btnNewRoom');
      if (nb) nb.addEventListener('click', function () { openRoomForm(null, buildings); });

      return search();
    });
  }
};

function openRoomForm(room, buildings) {
  var isNew = !room;
  UI.openModal({
    wide: true,
    title: isNew ? 'เพิ่มห้องปฏิบัติการ' : 'แก้ไขห้อง ' + room.code,
    body: '<div class="form-grid">' +
      UI.field({ name: 'code', label: 'รหัสห้อง', required: true, value: room ? room.code : '',
                 placeholder: 'เช่น LC 401', maxlength: 30 }) +
      UI.field({ name: 'name', label: 'ชื่อห้อง', required: true, value: room ? room.name : '',
                 maxlength: 150 }) +
      UI.field({ name: 'buildingId', label: 'อาคาร', type: 'select', required: true,
                 value: room ? room.buildingId : '',
                 options: buildings.map(function (b) { return { value: b.id, label: b.name }; }) }) +
      UI.field({ name: 'floor', label: 'ชั้น', value: room ? room.floor : '', maxlength: 20 }) +
      UI.field({ name: 'capacity', label: 'ความจุ (คน)', type: 'number', min: 0,
                 value: room ? room.capacity : '' }) +
      UI.field({ name: 'status', label: 'สถานะ', type: 'select', value: room ? room.status : 'available',
                 options: [{ value: 'available', label: 'พร้อมใช้งาน' },
                           { value: 'maintenance', label: 'ปิดปรับปรุง' },
                           { value: 'closed', label: 'ไม่เปิดให้จอง' }] }) +
      UI.field({ name: 'openTime', label: 'เวลาเปิด', type: 'time',
                 value: room ? String(room.openTime).substring(0,5) : '08:00', required: true }) +
      UI.field({ name: 'closeTime', label: 'เวลาปิด', type: 'time',
                 value: room ? String(room.closeTime).substring(0,5) : '20:00', required: true }) +
      UI.field({ name: 'facilities', label: 'สิ่งอำนวยความสะดวก', span2: true, type: 'textarea',
                 rows: 2, value: room ? room.facilities : '' }) +
      UI.field({ name: 'description', label: 'รายละเอียด', span2: true, type: 'textarea',
                 rows: 2, value: room ? room.description : '' }) +
      UI.field({ name: 'externalRef', label: 'รหัสอ้างอิงในระบบจองเดิม', value: room ? room.externalRef : '',
                 hint: 'ใช้ตรวจสอบการจองซ้อนกับระบบเดิมด้วยมือ เพราะไม่มี API เชื่อมต่อ' }) +
      UI.field({ name: 'isBookable', label: 'เปิดให้จองผ่านระบบนี้', type: 'checkbox',
                 value: room ? room.isBookable : true }) +
      '</div>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn btn-p" id="btnSaveRoom">บันทึก</button>'
  });

  document.getElementById('btnSaveRoom').addEventListener('click', function () {
    var btn = this;
    var md = document.getElementById('mdBody');
    UI.clearFormErrors(md);
    var f = UI.readForm(md);

    if (!f.code) { UI.setFieldError(md, 'code', 'กรุณากรอกรหัสห้อง'); return; }
    if (!f.name) { UI.setFieldError(md, 'name', 'กรุณากรอกชื่อห้อง'); return; }
    if (!f.buildingId) { UI.setFieldError(md, 'buildingId', 'กรุณาเลือกอาคาร'); return; }
    if (f.closeTime <= f.openTime) {
      UI.setFieldError(md, 'closeTime', 'เวลาปิดต้องหลังเวลาเปิด'); return;
    }

    if (room) f.id = room.id;
    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api('saveRoom', f)
      .then(function (res) {
        UI.closeModal();
        UI.toast('ok', res.message || 'บันทึกเรียบร้อย');
        ROOMS_CACHE.rooms = null;
        APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}

/* ============================ รายละเอียดห้อง ============================ */

PAGES['room_detail'] = {
  title: 'รายละเอียดห้อง',
  sub: '',
  inMenu: false,
  menuKey: 'rooms',

  render: function (view, params) {
    if (!params.id) { view.innerHTML = UI.errorState('ไม่ได้ระบุห้อง'); return; }

    return APP.all({
      room: APP.api('getRoomDetail', params.id),
      buildings: loadBuildings()
    }).then(function (ctx) {
      var r = ctx.room.data;
      document.getElementById('pgTitle').textContent = r.code + ' — ' + r.name;
      document.getElementById('pgSub').textContent = r.buildingName || '';

      var h = '<div class="btn-row" style="margin-bottom:14px">' +
        '<button class="btn btn-g btn-sm" onclick="APP.go(\'rooms\')">' +
        '<span data-icon="back"></span> กลับรายการห้อง</button>' +
        (APP.can('booking.create') && r.isBookable && r.status === 'available'
          ? '<button class="btn btn-p btn-sm" onclick="APP.go(\'booking_new\',{roomId:\'' + r.id +
            '\'})"><span data-icon="plus"></span> จองห้องนี้</button>' : '') +
        (APP.can('room.edit') ? '<button class="btn btn-g btn-sm" id="btnEditRoom">' +
          '<span data-icon="edit"></span> แก้ไข</button>' : '') +
        '</div>';

      h += '<div class="row c2"><div class="card"><div class="card-head"><h3>ข้อมูลห้อง</h3></div>' +
        '<dl class="kv">' +
        '<dt>รหัสห้อง</dt><dd>' + UI.esc(r.code) + '</dd>' +
        '<dt>ชื่อห้อง</dt><dd>' + UI.esc(r.name) + '</dd>' +
        '<dt>อาคาร / ชั้น</dt><dd>' + UI.esc(r.buildingName) +
          (r.floor ? ' · ชั้น ' + UI.esc(r.floor) : '') + '</dd>' +
        '<dt>ประเภทห้อง</dt><dd>' + UI.esc(r.roomTypeName || '-') + '</dd>' +
        '<dt>ความจุ</dt><dd>' + (r.capacity ? UI.nf(r.capacity) + ' คน' : '-') + '</dd>' +
        '<dt>เวลาให้บริการ</dt><dd>' + UI.esc(String(r.openTime).substring(0,5)) + ' – ' +
          UI.esc(String(r.closeTime).substring(0,5)) + ' น.</dd>' +
        '<dt>สถานะ</dt><dd>' + UI.statusPill(r.status, r.statusText) + '</dd>' +
        '<dt>เปิดให้จอง</dt><dd>' + (r.isBookable ? 'เปิด' : 'ปิด') + '</dd>' +
        (r.externalRef ? '<dt>อ้างอิงระบบเดิม</dt><dd>' + UI.esc(r.externalRef) + '</dd>' : '') +
        (r.facilities ? '<dt>สิ่งอำนวยความสะดวก</dt><dd>' + UI.esc(r.facilities) + '</dd>' : '') +
        (r.description ? '<dt>รายละเอียด</dt><dd>' + UI.esc(r.description) + '</dd>' : '') +
        '</dl></div>';

      h += '<div class="card"><div class="card-head"><h3>ช่วงปิดปรับปรุงที่กำลังจะถึง</h3></div>';
      if (!r.maintenance.length) h += UI.empty('ไม่มีช่วงปิดปรับปรุง');
      else h += r.maintenance.map(function (m) {
        return '<div class="list-item"><span class="grow"><b>' + UI.esc(m.reason) + '</b>' +
               '<span>' + UI.esc(m.rangeTxt) + '</span></span></div>';
      }).join('');
      h += '</div></div>';

      if (r.resources && r.resources.length) {
        h += '<div class="card"><div class="card-head"><h3>ทรัพยากรประจำห้อง</h3></div>' +
          UI.table([
            { label: 'รายการ', key: 'name' },
            { label: 'จำนวน', key: 'quantity', align: 'right' },
            { label: 'หมายเหตุ', key: 'note' }
          ], r.resources) + '</div>';
      }

      view.innerHTML = h;
      UI.paintIcons(view);

      var eb = document.getElementById('btnEditRoom');
      if (eb) eb.addEventListener('click', function () { openRoomForm(r, ctx.buildings); });
    });
  }
};