/* ไฟล์นี้แปลงมาจาก gas/Page_Dashboard.html ของสถาปัตยกรรม Apps Script เดิม
   โครงสร้างและการแสดงผลคงเดิม เปลี่ยนเฉพาะชั้นเรียก Backend */

/* =============================================================
   Page_Dashboard.html — แดชบอร์ด และศูนย์การแจ้งเตือน
   ============================================================= */

PAGES['dashboard'] = {
  title: 'แดชบอร์ด',
  sub: 'ภาพรวมการใช้ห้องปฏิบัติการและอุปกรณ์',
  skeleton: function () { return UI.skeletonCards(6) + UI.skeletonRows(5); },

  render: function (view) {
    return APP.api('getDashboardSummary').then(function (res) {
      var d = res.data;
      var h = '';

      /* ---------- KPI ---------- */
      var cards = [];
      if (APP.can('room.view')) {
        cards.push(kpi({
          icon: 'rooms', color: 'var(--c-primary)', tint: 'rgba(15,143,201,.12)',
          value: UI.nf(d.rooms.total), unit: 'ห้อง', label: 'ห้องปฏิบัติการทั้งหมด',
          sub: 'พร้อมใช้ ' + (d.rooms.available || 0) + ' · กำลังใช้ ' + (d.rooms.in_use || 0) +
               ' · ปิดปรับปรุง ' + (d.rooms.maintenance || 0)
        }));
        cards.push(kpi({
          icon: 'calendar', color: 'var(--c-teal)', tint: 'rgba(20,168,160,.12)',
          value: UI.nf(d.bookings.today), unit: 'รายการ', label: 'การจองห้องวันนี้',
          sub: 'เดือนนี้อนุมัติแล้ว ' + UI.nf(d.bookings.approved_month || 0) + ' รายการ'
        }));
      }

      var myTasks = (d.myTasks.booking_approvals || 0) + (d.myTasks.borrow_approvals || 0);
      cards.push(kpi({
        icon: 'approve', color: 'var(--c-gold)', tint: 'rgba(246,180,20,.14)',
        value: UI.nf(myTasks), unit: 'คำขอ', label: 'รอการพิจารณาของท่าน',
        sub: 'จองห้อง ' + (d.myTasks.booking_approvals || 0) +
             ' · ยืมอุปกรณ์ ' + (d.myTasks.borrow_approvals || 0),
        onClick: myTasks ? "APP.go('approve')" : ''
      }));

      if (APP.can('equipment.view')) {
        cards.push(kpi({
          icon: 'equipment', color: 'var(--c-violet)', tint: 'rgba(122,92,240,.12)',
          value: UI.nf(d.equipment.total), unit: 'หน่วย', label: 'อุปกรณ์ในทะเบียน',
          sub: 'พร้อมให้ยืม ' + UI.nf(d.equipment.available || 0) +
               ' · ถูกยืม ' + UI.nf(d.equipment.borrowed || 0)
        }));
      }
      if (APP.can('borrow.view_all')) {
        cards.push(kpi({
          icon: 'overdue', color: 'var(--c-red)', tint: 'rgba(224,59,53,.12)',
          value: UI.nf(d.borrow.overdue), unit: 'รายการ', label: 'เกินกำหนดคืน',
          sub: 'ใกล้ครบกำหนดอีก ' + (d.borrow.due_soon || 0) + ' รายการ',
          onClick: "APP.go('overdue')"
        }));
      }
      cards.push(kpi({
        icon: 'notifications', color: 'var(--c-green)', tint: 'rgba(21,160,90,.12)',
        value: UI.nf(d.myTasks.unread_notifications || 0), unit: 'รายการ',
        label: 'การแจ้งเตือนที่ยังไม่อ่าน',
        onClick: "APP.go('notifications')"
      }));

      h += '<div class="section"><div class="kpi-grid">' + cards.join('') + '</div></div>';

      /* ---------- charts ---------- */
      h += '<div class="row c2">';
      h += '<div class="card"><div class="card-head"><div><h3>สถิติการใช้งาน 6 เดือนล่าสุด</h3>' +
           '<div class="sub">หน่วย: จำนวนรายการ</div></div>' +
           '<div class="seg" id="segChart">' +
           '<button data-m="both" class="on">ทั้งสอง</button>' +
           '<button data-m="bookings">จองห้อง</button>' +
           '<button data-m="borrows">ยืมอุปกรณ์</button></div></div>' +
           '<div class="chart-wrap" id="chartBox">' + UI.barChart(d.monthly, 'both') + '</div>' +
           '<div class="legend"><span><i style="background:var(--c-primary)"></i>การจองห้อง</span>' +
           '<span><i style="background:var(--c-teal)"></i>การยืมอุปกรณ์</span></div></div>';

      if (APP.can('equipment.view')) {
        h += '<div class="card"><div class="card-head"><div><h3>สถานะอุปกรณ์</h3>' +
             '<div class="sub">รวม ' + UI.nf(d.equipment.items || 0) + ' รายการในทะเบียน</div></div></div>' +
             UI.donut([
               { n: 'พร้อมให้ยืม', v: d.equipment.available, c: '#15a05a' },
               { n: 'ถูกยืม',      v: d.equipment.borrowed,  c: '#0f8fc9' },
               { n: 'ชำรุด',       v: d.equipment.damaged,   c: '#e03b35' },
               { n: 'ส่งซ่อม',     v: d.equipment.repair,    c: '#7a5cf0' },
               { n: 'สูญหาย',      v: d.equipment.lost,      c: '#8aa0ad' }
             ]) + '</div>';
      }
      h += '</div>';

      /* ---------- today + overdue ---------- */
      h += '<div class="row c2">';
      h += '<div class="card"><div class="card-head"><div><h3>ตารางการใช้ห้องวันนี้</h3>' +
           '<div class="sub">' + UI.esc(d.todayTxt) + '</div></div>' +
           (APP.can('room.view') ? '<button class="btn btn-g btn-sm" onclick="APP.go(\'calendar\')">' +
            'เปิดปฏิทิน</button>' : '') + '</div>';
      if (!d.todayBookings.length) {
        h += UI.empty('วันนี้ยังไม่มีการจองห้อง');
      } else {
        h += '<div class="feed">' + d.todayBookings.map(function (b) {
          var now = new Date();
          var on = (new Date(b.start_at) <= now && now <= new Date(b.end_at));
          return '<div class="feed-item"><div class="feed-ico" style="background:' +
            (on ? 'var(--c-green)' : 'var(--c-primary)') + '">' + UI.icon('clock', 17) + '</div>' +
            '<div class="feed-body"><p><b>' + UI.esc(b.room_code) + '</b> · ' +
            UI.esc(b.start_txt) + ' – ' + UI.esc(b.end_txt) + ' ' +
            UI.statusPill(on ? 'in_use' : b.status, on ? 'กำลังใช้งาน' : 'ตามกำหนด') + '</p>' +
            '<p style="color:var(--text-2);font-size:13px">' + UI.esc(b.purpose) + '</p>' +
            (b.requester ? '<time>' + UI.esc(b.requester) + '</time>' : '') +
            '</div></div>';
        }).join('') + '</div>';
      }
      h += '</div>';

      if (APP.can('borrow.view_all')) {
        h += '<div class="card"><div class="card-head"><div><h3>ใกล้ครบกำหนด / เกินกำหนดคืน</h3>' +
             '<div class="sub">ภายใน 3 วันข้างหน้า</div></div>' +
             '<button class="btn btn-g btn-sm" onclick="APP.go(\'overdue\')">ดูทั้งหมด</button></div>';
        h += UI.table([
          { label: 'เลขที่', render: function (r) {
              return '<a href="#" onclick="APP.go(\'borrow_detail\',{id:\'' + r.id +
                     '\'});return false">' + UI.esc(r.request_no) + '</a>'; } },
          { label: 'ผู้ยืม', key: 'requester' },
          { label: 'กำหนดคืน', key: 'due_txt' },
          { label: 'สถานะ', render: function (r) {
              return r.days_late > 0
                ? UI.statusPill('overdue', 'เกิน ' + r.days_late + ' วัน')
                : UI.statusPill('borrowed', 'ใกล้ครบกำหนด'); } }
        ], d.overdueList, 'ไม่มีรายการค้างคืน');
        h += '</div>';
      }
      h += '</div>';

      /* ---------- utilization ---------- */
      if (APP.can('report.view') && d.utilization.length) {
        h += '<div class="row"><div class="card"><div class="card-head"><div>' +
             '<h3>อัตราการใช้ห้อง 30 วันล่าสุด</h3>' +
             '<div class="sub">คิดจากชั่วโมงที่จองเทียบชั่วโมงที่เปิดให้บริการ</div></div></div>' +
             d.utilization.map(function (u) {
               return '<div class="util-row"><div class="util-top">' +
                 '<span>' + UI.esc(u.room_code + ' ' + u.room_name) + '</span>' +
                 '<span>' + u.pct + '%</span></div>' +
                 '<div class="prog"><i style="width:' + Math.min(100, u.pct) + '%"></i></div></div>';
             }).join('') + '</div></div>';
      }

      /* ---------- activity ---------- */
      if (d.recentActivity && d.recentActivity.length) {
        h += '<div class="row"><div class="card"><div class="card-head"><div>' +
             '<h3>กิจกรรมล่าสุด</h3><div class="sub">ข้อมูลจาก Audit Log</div></div>' +
             (APP.can('audit.view') ? '<button class="btn btn-g btn-sm" onclick="APP.go(\'audit\')">' +
              'เปิด Audit Log</button>' : '') + '</div><div class="feed">' +
             d.recentActivity.map(function (a) {
               return '<div class="feed-item"><div class="feed-ico" style="background:var(--c-primary)">' +
                 UI.icon('audit', 17) + '</div><div class="feed-body">' +
                 '<p><b>' + UI.esc(a.actor) + '</b> ' + UI.esc(a.summary || a.action) + '</p>' +
                 '<time>' + UI.esc(a.at_txt) + '</time></div></div>';
             }).join('') + '</div></div></div>';
      }

      h += '<p style="text-align:center;font-size:11.5px;color:var(--text-3);margin:4px 0 0">' +
           'ข้อมูล ณ ' + UI.esc(d.generatedAtTxt) + '</p>';

      view.innerHTML = h;

      // ปุ่มสลับกราฟ
      var seg = document.getElementById('segChart');
      if (seg) {
        Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) {
          b.addEventListener('click', function () {
            Array.prototype.forEach.call(seg.querySelectorAll('button'), function (x) {
              x.classList.remove('on');
            });
            b.classList.add('on');
            document.getElementById('chartBox').innerHTML = UI.barChart(d.monthly, b.dataset.m);
          });
        });
      }
    });
  }
};

function kpi(o) {
  return '<div class="kpi"' + (o.onClick ? ' onclick="' + o.onClick + '" style="cursor:pointer"' : '') +
    ' style="--kpi-c:' + o.color + ';--kpi-tint:' + o.tint + '">' +
    '<div class="kpi-top"><div class="kpi-ico">' + UI.icon(o.icon, 19) + '</div></div>' +
    '<div class="kpi-val">' + o.value + (o.unit ? '<small> ' + UI.esc(o.unit) + '</small>' : '') + '</div>' +
    '<div class="kpi-lbl">' + UI.esc(o.label) + '</div>' +
    (o.sub ? '<div class="kpi-sub">' + UI.esc(o.sub) + '</div>' : '') + '</div>';
}

/* ============================ การแจ้งเตือน ============================ */

PAGES['notifications'] = {
  title: 'ศูนย์การแจ้งเตือน',
  sub: 'การแจ้งเตือนภายในระบบ',

  render: function (view) {
    return APP.api('listNotifications', false).then(function (res) {
      var d = res.data;
      var h = '<div class="notice info"><span data-icon="info"></span><div>' +
              'ระบบแจ้งเตือนภายในแอปเท่านั้น ยังไม่ได้เชื่อมต่อการส่ง Email หรือ LINE ' +
              'โครงสร้างข้อมูลเตรียมรองรับไว้แล้ว แต่ต้องตั้งค่าและทดสอบการเชื่อมต่อจริงก่อนใช้งาน' +
              '</div></div>';

      h += '<div class="card"><div class="card-head"><div><h3>การแจ้งเตือนทั้งหมด</h3>' +
           '<div class="sub">ยังไม่อ่าน ' + d.unreadCount + ' รายการ</div></div>' +
           (d.unreadCount ? '<button class="btn btn-g btn-sm" id="btnReadAll">' +
            'ทำเครื่องหมายอ่านทั้งหมด</button>' : '') + '</div>';

      if (!d.items.length) {
        h += UI.empty('ยังไม่มีการแจ้งเตือน');
      } else {
        h += d.items.map(function (n) {
          var color = n.severity === 'critical' ? 'var(--c-red)'
                    : (n.severity === 'warning' ? 'var(--c-gold)' : 'var(--c-primary)');
          return '<div class="list-item' + (n.isRead ? '' : ' unread') + '" data-nid="' + n.id +
            '" data-page="' + UI.esc(n.linkPage) + '" data-lid="' + UI.esc(n.linkId) + '">' +
            '<span class="feed-ico" style="background:' + color + '">' +
            UI.icon(n.severity === 'info' ? 'info' : 'warn', 17) + '</span>' +
            '<span class="grow"><b>' + UI.esc(n.title) + '</b>' +
            '<span>' + UI.esc(n.body) + '</span>' +
            '<span style="color:var(--text-3);font-size:11.5px">' + UI.esc(n.agoTxt) + '</span></span>' +
            (n.isRead ? '' : '<span class="pill blue"><span class="d"></span>ใหม่</span>') + '</div>';
        }).join('');
      }
      h += '</div>';
      view.innerHTML = h;

      var btn = document.getElementById('btnReadAll');
      if (btn) btn.addEventListener('click', function () {
        UI.busyBtn(btn, true);
        APP.api('markAllNotificationsRead')
          .then(function () { APP.refreshBell(); APP.reload(); })
          .catch(APP.reportError);
      });

      Array.prototype.forEach.call(view.querySelectorAll('[data-nid]'), function (el) {
        el.addEventListener('click', function () {
          var id = el.dataset.nid, page = el.dataset.page, lid = el.dataset.lid;
          APP.api('markNotificationRead', id).then(function () {
            APP.refreshBell();
            if (page === 'my_bookings' && lid) APP.go('booking_detail', { id: lid });
            else if (page === 'my_borrows' && lid) APP.go('borrow_detail', { id: lid });
            else if (page === 'approve') APP.go('approve');
            else APP.reload();
          }).catch(APP.reportError);
        });
      });
    });
  }
};