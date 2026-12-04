/* ไฟล์นี้แปลงมาจาก gas/Page_Admin.html ของสถาปัตยกรรม Apps Script เดิม
   โครงสร้างและการแสดงผลคงเดิม เปลี่ยนเฉพาะชั้นเรียก Backend */

/* =============================================================
   Page_Admin.html — รายงาน / ผู้ใช้และบทบาท / ตั้งค่าระบบ / Audit Log
   ============================================================= */

/* ============================ รายงาน ============================ */

PAGES['reports'] = {
  title: 'รายงาน',
  sub: 'เลือกรายงานและช่วงเวลา แล้วดูผลหรือส่งออกเป็น CSV',

  render: function (view) {
    return APP.api('listReportTypes').then(function (res) {
      var types = res.data;
      var today = UI.todayYmd();
      var monthStart = today.substring(0, 8) + '01';

      var h = '<div class="card"><div class="filters">' +
        UI.field({ name: 'reportKey', label: 'รายงาน', type: 'select', required: true,
          options: types.map(function (t) { return { value: t.key, label: t.name }; }) }) +
        UI.field({ name: 'from', label: 'ตั้งแต่วันที่', type: 'date', value: monthStart }) +
        UI.field({ name: 'to', label: 'ถึงวันที่', type: 'date', value: today }) +
        '<button class="btn btn-p" id="btnRun"><span data-icon="search"></span> แสดงรายงาน</button>' +
        (APP.can('report.export')
          ? '<button class="btn btn-g" id="btnCsv"><span data-icon="download"></span> ส่งออก CSV</button>'
          : '') +
        '</div>' +
        '<p class="hint" style="margin:0 0 10px">ตัวกรองวันที่แสดงเป็นปฏิทินของเครื่อง ' +
        'ระบบจะแปลงเป็นช่วงเวลาไทยให้อัตโนมัติ และแสดงผลเป็น พ.ศ.</p>' +
        '<div id="repBox">' + UI.empty('เลือกรายงานแล้วกดแสดงรายงาน') + '</div></div>';

      view.innerHTML = h;
      UI.paintIcons(view);
      UI.attachBeHints(view);

      function run() {
        var f = UI.readForm(view);
        if (!f.reportKey) { UI.toast('warn', 'กรุณาเลือกรายงาน'); return; }
        var box = document.getElementById('repBox');
        box.innerHTML = UI.skeletonRows(6);
        return APP.api('getReports', f.reportKey, { from: f.from, to: f.to })
          .then(function (r) {
            var d = r.data;
            var head = '<div class="card-head"><div><h3>' + UI.esc(d.name) + '</h3>' +
              '<div class="sub">' + UI.nf(d.total) + ' รายการ · ข้อมูล ณ ' +
              UI.esc(d.generatedAtTxt) + (d.truncated ? ' · แสดงบางส่วน' : '') + '</div></div></div>';
            box.innerHTML = head + UI.table(
              d.columns.map(function (c) { return { key: c.key, label: c.label }; }),
              d.rows, 'ไม่พบข้อมูลในช่วงเวลาที่เลือก');
          })
          .catch(function (e) { box.innerHTML = UI.errorState(e.message); });
      }

      document.getElementById('btnRun').addEventListener('click', run);

      var csvBtn = document.getElementById('btnCsv');
      if (csvBtn) csvBtn.addEventListener('click', function () {
        var f = UI.readForm(view);
        if (!f.reportKey) { UI.toast('warn', 'กรุณาเลือกรายงาน'); return; }
        var b = this;
        UI.busyBtn(b, true, 'กำลังสร้างไฟล์');
        APP.api('exportReportCsv', f.reportKey, { from: f.from, to: f.to })
          .then(function (r) {
            UI.downloadText(r.data.filename, r.data.csv);
            UI.toast('ok', 'ส่งออก ' + UI.nf(r.data.total) + ' รายการเรียบร้อย');
          })
          .catch(APP.reportError)
          .then(function () { UI.busyBtn(b, false); });
      });

      return run();
    });
  }
};

/* ============================ ผู้ใช้และบทบาท ============================ */

PAGES['users'] = {
  title: 'ผู้ใช้และบทบาท',
  sub: 'จัดการบัญชีผู้ใช้ สถานะ และสิทธิ์',

  render: function (view) {
    return APP.all({ roles: APP.api('listRoles') }).then(function (ctx) {
      var roles = ctx.roles.data;

      var h = '<div class="notice info"><span data-icon="shield"></span><div>' +
        'ผู้ใช้จะเข้าระบบได้เมื่อมีสถานะ <b>ใช้งานได้</b> เท่านั้น ' +
        'ผู้ที่เข้าครั้งแรกจะถูกสร้างบัญชีสถานะ <b>รออนุมัติ</b> ให้อัตโนมัติ<br>' +
        'ผู้ดูแลระบบแก้บทบาทของตนเองไม่ได้ และระบบจะคงผู้ดูแลที่ใช้งานได้ไว้อย่างน้อย 1 คนเสมอ' +
        '</div></div>';

      h += '<div class="card"><div class="filters">' +
        UI.field({ name: 'q', label: 'ค้นหา', placeholder: 'ชื่อ หรืออีเมล' }) +
        UI.field({ name: 'status', label: 'สถานะ', type: 'select', options: [
          { value: '', label: 'ทุกสถานะ' },
          { value: 'pending', label: 'รออนุมัติ' },
          { value: 'active', label: 'ใช้งานได้' },
          { value: 'suspended', label: 'ระงับการใช้งาน' }] }) +
        '<button class="btn btn-p" id="btnUSearch"><span data-icon="search"></span> ค้นหา</button>' +
        (APP.can('user.manage')
          ? '<button class="btn btn-g" id="btnNewUser"><span data-icon="plus"></span> เพิ่มผู้ใช้</button>'
          : '') +
        '</div><div id="userList">' + UI.skeletonRows(6) + '</div></div>';

      view.innerHTML = h;
      UI.paintIcons(view);

      function search() {
        var f = UI.readForm(view);
        var box = document.getElementById('userList');
        box.innerHTML = UI.skeletonRows(5);
        return APP.api('listUsers', { q: f.q, status: f.status, limit: 200 })
          .then(function (res) {
            box.innerHTML = UI.table([
              { label: 'ชื่อ-นามสกุล', render: function (u) {
                  return '<div class="cell-main">' +
                    UI.esc((u.titlePrefix ? u.titlePrefix + ' ' : '') + u.fullName) + '</div>' +
                    '<div class="cell-sub">' + UI.esc(u.email) + '</div>'; } },
              { label: 'ตำแหน่ง / หน่วยงาน', render: function (u) {
                  return UI.esc([u.position, u.department].filter(Boolean).join(' · ') || '-'); } },
              { label: 'บทบาท', render: function (u) {
                  return u.roles.length ? u.roles.map(function (r) {
                    return '<span class="pill blue" style="margin:2px 4px 2px 0">' +
                           '<span class="d"></span>' + UI.esc(r.name) + '</span>';
                  }).join('') : '<span class="cell-sub">ยังไม่กำหนด</span>'; } },
              { label: 'เข้าระบบล่าสุด', render: function (u) {
                  return '<span class="cell-sub">' + UI.esc(u.lastLoginTxt) + '</span>'; } },
              { label: 'สถานะ', render: function (u) {
                  return UI.statusPill(u.status === 'active' ? 'approved'
                       : (u.status === 'pending' ? 'pending_approval' : 'rejected'), u.statusText); } },
              { label: '', render: function (u) {
                  if (!APP.can('user.manage')) return '';
                  return '<button class="btn btn-g btn-sm" data-uid="' + u.id + '">จัดการ</button>'; } }
            ], res.data, 'ไม่พบผู้ใช้');

            Array.prototype.forEach.call(box.querySelectorAll('[data-uid]'), function (b) {
              b.addEventListener('click', function () {
                var u = res.data.filter(function (x) { return x.id === b.dataset.uid; })[0];
                if (u) openUserDialog(u, roles);
              });
            });
          })
          .catch(function (e) { box.innerHTML = UI.errorState(e.message); });
      }

      document.getElementById('btnUSearch').addEventListener('click', search);
      view.querySelector('[name="q"]').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') search();
      });
      var nb = document.getElementById('btnNewUser');
      if (nb) nb.addEventListener('click', function () { openNewUserDialog(); });

      return search();
    });
  }
};

function openNewUserDialog() {
  UI.openModal({
    title: 'เพิ่มผู้ใช้',
    body: '<div class="form-grid">' +
      UI.field({ name: 'email', label: 'อีเมลของวิทยาลัย', type: 'email', required: true,
                 span2: true, placeholder: 'name@bcn.ac.th',
                 hint: 'ต้องเป็นโดเมนที่อนุญาตเท่านั้น และผู้ใช้ต้องเข้าระบบด้วยบัญชี Google นี้' }) +
      UI.field({ name: 'fullName', label: 'ชื่อ-นามสกุล', required: true, span2: true }) +
      UI.field({ name: 'titlePrefix', label: 'คำนำหน้า / ตำแหน่งวิชาการ' }) +
      UI.field({ name: 'position', label: 'ตำแหน่งงาน' }) +
      UI.field({ name: 'department', label: 'หน่วยงาน / กลุ่มวิชา', span2: true }) +
      '</div><p class="hint" style="margin:12px 0 0">' +
      'ผู้ใช้ใหม่จะมีสถานะ “รออนุมัติ” กำหนดบทบาทและเปิดใช้งานได้หลังบันทึก</p>',
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn btn-p" id="btnSaveUser">บันทึก</button>'
  });

  document.getElementById('btnSaveUser').addEventListener('click', function () {
    var md = document.getElementById('mdBody');
    UI.clearFormErrors(md);
    var f = UI.readForm(md);
    if (!f.email) { UI.setFieldError(md, 'email', 'กรุณากรอกอีเมล'); return; }
    if (!f.fullName) { UI.setFieldError(md, 'fullName', 'กรุณากรอกชื่อ-นามสกุล'); return; }
    var btn = this;
    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api('saveUser', f)
      .then(function (res) {
        UI.closeModal(); UI.toast('ok', res.message || 'บันทึกเรียบร้อย'); APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}

function openUserDialog(u, roles) {
  var me = APP.user();
  var isSelf = (u.id === me.id);

  UI.openModal({
    wide: true,
    title: 'จัดการผู้ใช้ — ' + u.fullName,
    body:
      (isSelf ? '<div class="notice warn"><span data-icon="warn"></span><div>' +
        'นี่คือบัญชีของท่านเอง ระบบไม่อนุญาตให้แก้บทบาทหรือระงับบัญชีตนเอง' +
        '</div></div>' : '') +
      '<dl class="kv" style="margin-bottom:16px">' +
      '<dt>อีเมล</dt><dd>' + UI.esc(u.email) + '</dd>' +
      '<dt>สถานะปัจจุบัน</dt><dd>' + UI.esc(u.statusText) + '</dd>' +
      '<dt>เข้าระบบล่าสุด</dt><dd>' + UI.esc(u.lastLoginTxt) + '</dd></dl>' +
      '<div class="form-grid">' +
      UI.field({ name: 'fullName', label: 'ชื่อ-นามสกุล', required: true, value: u.fullName }) +
      UI.field({ name: 'titlePrefix', label: 'คำนำหน้า', value: u.titlePrefix }) +
      UI.field({ name: 'position', label: 'ตำแหน่งงาน', value: u.position }) +
      UI.field({ name: 'department', label: 'หน่วยงาน', value: u.department }) +
      UI.field({ name: 'phone', label: 'เบอร์โทรศัพท์', value: u.phone }) +
      UI.field({ name: 'isStudent', label: 'เป็นบัญชีนักศึกษา', type: 'checkbox', value: u.isStudent }) +
      UI.field({ name: 'studentCode', label: 'รหัสนักศึกษา', value: u.studentCode }) +
      '</div>' +
      '<h4 style="margin:20px 0 10px;font-size:14px">บทบาท</h4>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px">' +
      roles.map(function (r) {
        var on = u.roles.some(function (x) { return x.code === r.code; });
        return '<label class="chk" style="min-height:36px;padding:6px 12px;border-radius:11px;' +
          'background:var(--surface-2);border:1px solid var(--line)">' +
          '<input type="checkbox" data-role="' + UI.esc(r.code) + '"' + (on ? ' checked' : '') +
          (isSelf ? ' disabled' : '') + '> ' + UI.esc(r.name) + '</label>';
      }).join('') + '</div>',
    footer:
      (isSelf ? '' :
        (u.status === 'active'
          ? '<button class="btn btn-d" id="btnSuspend">ระงับการใช้งาน</button>'
          : '<button class="btn btn-ok" id="btnActivate">เปิดใช้งาน</button>')) +
      '<button class="btn btn-g" onclick="UI.closeModal()">ปิด</button>' +
      '<button class="btn btn-p" id="btnSaveU">บันทึก</button>'
  });

  var md = document.getElementById('mdBody');

  document.getElementById('btnSaveU').addEventListener('click', function () {
    var btn = this;
    UI.clearFormErrors(md);
    var f = UI.readForm(md);
    f.id = u.id;
    if (!f.fullName) { UI.setFieldError(md, 'fullName', 'กรุณากรอกชื่อ-นามสกุล'); return; }

    var roleCodes = [];
    Array.prototype.forEach.call(md.querySelectorAll('[data-role]'), function (c) {
      if (c.checked) roleCodes.push(c.dataset.role);
    });

    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api('saveUser', f)
      .then(function () {
        if (isSelf) return null;
        return APP.api('setUserRoles', u.id, roleCodes);
      })
      .then(function () {
        UI.closeModal(); UI.toast('ok', 'บันทึกข้อมูลผู้ใช้เรียบร้อย'); APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });

  function setStatus(status, label, kind) {
    UI.confirm({
      title: label, kind: kind,
      message: label + 'สำหรับ ' + u.fullName + ' ใช่หรือไม่' +
        (status !== 'active' ? ' — ระบบจะยกเลิก Session ที่ใช้งานอยู่ทั้งหมดของผู้ใช้รายนี้' : ''),
      okText: label
    }).then(function (yes) {
      if (!yes) return;
      APP.api('setUserStatus', u.id, status)
        .then(function () { UI.closeModal(); UI.toast('ok', label + 'เรียบร้อย'); APP.reload(); })
        .catch(APP.reportError);
    });
  }

  var sb = document.getElementById('btnSuspend');
  if (sb) sb.addEventListener('click', function () {
    setStatus('suspended', 'ระงับการใช้งาน', 'danger');
  });
  var ab = document.getElementById('btnActivate');
  if (ab) ab.addEventListener('click', function () { setStatus('active', 'เปิดใช้งาน'); });
}

/* ============================ ตั้งค่าระบบ ============================ */

PAGES['settings'] = {
  title: 'ตั้งค่าระบบ',
  sub: 'ค่าตั้งต้น ลำดับการอนุมัติ และการตรวจสุขภาพระบบ',

  render: function (view) {
    return APP.all({
      settings: APP.api('getSystemSettings'),
      workflows: APP.api('listWorkflows'),
      health: APP.api('checkSystemHealth')
    }).then(function (ctx) {
      var st = ctx.settings.data;
      var wfs = ctx.workflows.data;
      var hl = ctx.health.data;

      /* ---- สุขภาพระบบ ---- */
      var h = '<div class="card" style="margin-bottom:16px"><div class="card-head">' +
        '<h3>สถานะระบบ</h3></div><dl class="kv">' +
        '<dt>เวอร์ชัน</dt><dd>' + UI.esc(hl.appVersion) + '</dd>' +
        '<dt>เขตเวลาที่ใช้แสดงผล</dt><dd>' + UI.esc(hl.timezone) + '</dd>' +
        '<dt>เขตเวลาของ Apps Script</dt><dd>' + UI.esc(hl.scriptTimezone) + '</dd>' +
        '<dt>โดเมนที่อนุญาต</dt><dd>' + UI.esc((hl.allowedDomains || []).join(', ')) + '</dd>' +
        '<dt>อายุ Session</dt><dd>' + hl.sessionHours + ' ชั่วโมง</dd>' +
        '<dt>ตั้งค่า Supabase</dt><dd>' +
          (hl.supabaseConfigured ? UI.statusPill('approved', 'ตั้งค่าแล้ว')
                                 : UI.statusPill('rejected', 'ยังไม่ได้ตั้งค่า')) + '</dd>' +
        '<dt>เชื่อมต่อฐานข้อมูล</dt><dd>' +
          (hl.supabaseReachable ? UI.statusPill('approved', 'เชื่อมต่อได้')
                                : UI.statusPill('rejected', 'เชื่อมต่อไม่ได้')) + '</dd>' +
        (hl.activeAdmins !== undefined
          ? '<dt>ผู้ดูแลระบบที่ใช้งานได้</dt><dd>' + hl.activeAdmins + ' คน</dd>' : '') +
        '</dl>';

      if (hl.warnings && hl.warnings.length) {
        h += '<div class="notice warn" style="margin:14px 0 0"><span data-icon="warn"></span><div>' +
          '<b>ข้อควรตรวจสอบ</b><br>' +
          hl.warnings.map(function (w) { return '· ' + UI.esc(w); }).join('<br>') + '</div></div>';
      }
      h += '</div>';

      /* ---- ค่าตั้งต้น ---- */
      h += '<div class="card" style="margin-bottom:16px"><div class="card-head"><div>' +
        '<h3>ค่าตั้งต้นของระบบ</h3>' +
        '<div class="sub">แก้ไขแล้วมีผลทันที ค่าที่เป็นความลับจะไม่ถูกส่งมาแสดง</div></div></div>';

      h += '<div class="tbl-wrap"><table><thead><tr><th>คีย์</th><th>คำอธิบาย</th>' +
        '<th>ค่าปัจจุบัน</th><th>แก้ไขล่าสุด</th><th></th></tr></thead><tbody>';
      st.forEach(function (s) {
        var shown = s.isSecret ? '<span class="cell-sub">(ซ่อนไว้)</span>'
                               : '<code>' + UI.esc(JSON.stringify(s.value)) + '</code>';
        h += '<tr><td><b>' + UI.esc(s.key) + '</b></td>' +
          '<td><span class="cell-sub">' + UI.esc(s.description) + '</span></td>' +
          '<td>' + shown + '</td>' +
          '<td><span class="cell-sub">' + UI.esc(s.updatedAtTxt) + '</span></td>' +
          '<td>' + (s.isSecret ? '' :
            '<button class="btn btn-g btn-sm" data-skey="' + UI.esc(s.key) + '">แก้ไข</button>') +
          '</td></tr>';
      });
      h += '</tbody></table></div></div>';

      /* ---- ลำดับการอนุมัติ ---- */
      h += '<div class="card"><div class="card-head"><div><h3>ลำดับการอนุมัติ</h3>' +
        '<div class="sub">ปรับลำดับขั้นได้โดยแก้ไขตาราง approval_workflow_steps ในฐานข้อมูล</div>' +
        '</div></div>';
      wfs.forEach(function (w) {
        h += '<div style="padding:12px 0;border-bottom:1px solid var(--line)">' +
          '<b style="font-size:14px">' + UI.esc(w.name) + '</b> ' +
          UI.statusPill(w.isActive ? 'approved' : 'cancelled', w.isActive ? 'ใช้งาน' : 'ปิด') +
          '<div class="cell-sub" style="margin:3px 0 8px">' + UI.esc(w.targetTypeText) + ' · ' +
          UI.esc(w.appliesToText) + ' · รหัส ' + UI.esc(w.code) + '</div>' +
          '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">' +
          w.steps.map(function (s, i) {
            return (i ? '<span style="color:var(--text-3)">→</span>' : '') +
              '<span class="pill blue"><span class="d"></span>' + s.stepNo + '. ' +
              UI.esc(s.name) + ' (' + UI.esc(s.who) + ')</span>';
          }).join('') + '</div></div>';
      });
      h += '</div>';

      view.innerHTML = h;
      UI.paintIcons(view);

      Array.prototype.forEach.call(view.querySelectorAll('[data-skey]'), function (b) {
        b.addEventListener('click', function () {
          var s = st.filter(function (x) { return x.key === b.dataset.skey; })[0];
          if (s) openSettingDialog(s);
        });
      });
    });
  }
};

function openSettingDialog(s) {
  var isBool  = (typeof s.value === 'boolean');
  var isNum   = (typeof s.value === 'number');
  var isArray = Array.isArray(s.value);
  var current = isArray ? s.value.join(', ')
              : (typeof s.value === 'string' ? s.value : JSON.stringify(s.value));

  var body = '<p style="margin:0 0 14px;color:var(--text-2);font-size:13.5px">' +
             UI.esc(s.description) + '</p><div class="form-grid one">';

  if (isBool) {
    body += UI.field({ name: 'val', label: 'เปิดใช้งาน', type: 'checkbox', value: s.value });
  } else if (isNum) {
    body += UI.field({ name: 'val', label: 'ค่า', type: 'number', value: s.value, required: true });
  } else if (isArray) {
    body += UI.field({ name: 'val', label: 'ค่า (คั่นแต่ละรายการด้วยเครื่องหมายจุลภาค)',
                       value: current, required: true,
                       hint: 'ตัวอย่าง: bcn.ac.th, bcnbangkok.ac.th' });
  } else {
    body += UI.field({ name: 'val', label: 'ค่า', value: current, required: true });
  }
  body += '</div>';

  if (s.key === 'allowed_domains') {
    body += '<div class="notice warn" style="margin-top:14px"><span data-icon="warn"></span><div>' +
      'การเพิ่มโดเมนทำให้บัญชีในโดเมนนั้นเข้าระบบได้ กรุณาตรวจสอบให้แน่ใจก่อนบันทึก' +
      '</div></div>';
  }
  if (s.key === 'student_login_enabled') {
    body += '<div class="notice warn" style="margin-top:14px"><span data-icon="warn"></span><div>' +
      'เปิดใช้งานเมื่อวิทยาลัยมีนโยบายให้นักศึกษาเข้าระบบได้แล้วเท่านั้น ' +
      'บัญชีนักศึกษาจะเห็นเฉพาะข้อมูลของตนเอง' + '</div></div>';
  }

  UI.openModal({
    title: 'แก้ไขการตั้งค่า — ' + s.key,
    body: body,
    footer: '<button class="btn btn-g" onclick="UI.closeModal()">ยกเลิก</button>' +
            '<button class="btn btn-p" id="btnSaveSetting">บันทึก</button>'
  });

  document.getElementById('btnSaveSetting').addEventListener('click', function () {
    var md = document.getElementById('mdBody');
    var el = md.querySelector('[name="val"]');
    var v;
    if (isBool)       v = el.checked;
    else if (isNum)   v = Number(el.value);
    else if (isArray) v = String(el.value).split(',').map(function (x) { return x.trim(); })
                           .filter(function (x) { return x; });
    else              v = String(el.value);

    var btn = this;
    UI.busyBtn(btn, true, 'กำลังบันทึก');
    APP.api('saveSystemSetting', s.key, v)
      .then(function (res) {
        UI.closeModal(); UI.toast('ok', res.message || 'บันทึกเรียบร้อย'); APP.reload();
      })
      .catch(function (e) { UI.busyBtn(btn, false); APP.reportError(e); });
  });
}

/* ============================ Audit Log ============================ */

PAGES['audit'] = {
  title: 'Audit Log',
  sub: 'ประวัติการทำรายการทั้งระบบ (เพิ่มได้อย่างเดียว แก้ไขหรือลบไม่ได้)',

  render: function (view) {
    var today = UI.todayYmd();
    var h = '<div class="notice info"><span data-icon="shield"></span><div>' +
      'ตาราง audit_logs ถูกบังคับให้เป็นแบบเพิ่มได้อย่างเดียวด้วย trigger ในฐานข้อมูล ' +
      'แม้ผู้ดูแลระบบหรือ service_role ก็แก้ไขหรือลบไม่ได้</div></div>';

    h += '<div class="card"><div class="filters">' +
      UI.field({ name: 'action', label: 'การกระทำ', placeholder: 'เช่น booking.approve' }) +
      UI.field({ name: 'entityType', label: 'ประเภทข้อมูล', placeholder: 'เช่น room_bookings' }) +
      UI.field({ name: 'from', label: 'ตั้งแต่วันที่', type: 'date',
                 value: UI.addDaysYmd(today, -7) }) +
      UI.field({ name: 'to', label: 'ถึงวันที่', type: 'date', value: today }) +
      '<button class="btn btn-p" id="btnAudit"><span data-icon="search"></span> ค้นหา</button>' +
      '</div><div id="auditBox">' + UI.skeletonRows(8) + '</div></div>';

    view.innerHTML = h;
    UI.paintIcons(view);
    UI.attachBeHints(view);

    function load() {
      var f = UI.readForm(view);
      var box = document.getElementById('auditBox');
      box.innerHTML = UI.skeletonRows(6);
      return APP.api('listAuditLogs', {
        action: f.action, entityType: f.entityType, from: f.from, to: f.to, limit: 300
      }).then(function (res) {
        box.innerHTML = UI.table([
          { label: 'เวลา', key: 'atTxt' },
          { label: 'ผู้กระทำ', render: function (a) {
              return '<div class="cell-main">' + UI.esc(a.actor) + '</div>' +
                     '<div class="cell-sub">' + UI.esc(a.actorEmail) + '</div>'; } },
          { label: 'การกระทำ', render: function (a) {
              return '<code style="font-size:12px">' + UI.esc(a.action) + '</code>'; } },
          { label: 'ข้อมูล', render: function (a) {
              return '<span class="cell-sub">' + UI.esc(a.entityType) + '</span>'; } },
          { label: 'สรุป', key: 'summary' }
        ], res.data, 'ไม่พบรายการในช่วงเวลาที่เลือก');
      }).catch(function (e) { box.innerHTML = UI.errorState(e.message); });
    }

    document.getElementById('btnAudit').addEventListener('click', load);
    return load();
  }
};