/* ไฟล์นี้แปลงมาจาก gas/Components.html ของสถาปัตยกรรม Apps Script เดิม
   โครงสร้างและการแสดงผลคงเดิม เปลี่ยนเฉพาะชั้นเรียก Backend */

/* =============================================================
   Components.html — ไอคอน และคอมโพเนนต์ UI ที่ใช้ซ้ำ
   BCNB-LABs
   ============================================================= */

var UI = (function () {

  /* ---------------------- ICONS ---------------------- */
  var P = {
    dashboard:'<path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z"/>',
    calendar:'<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><line x1="3" y1="9.5" x2="21" y2="9.5"/><line x1="8" y1="2.5" x2="8" y2="6.5"/><line x1="16" y1="2.5" x2="16" y2="6.5"/>',
    rooms:'<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><rect x="9.5" y="12" width="5" height="9"/>',
    booking_new:'<path d="M4 4.5h11a2 2 0 0 1 2 2V21l-4.5-2.5L8 21l-4-2.2z"/><path d="M17 6.5h3v12"/>',
    my_bookings:'<rect x="3" y="4.5" width="18" height="17" rx="2.5"/><line x1="7.5" y1="10" x2="16.5" y2="10"/><line x1="7.5" y1="14" x2="13" y2="14"/>',
    approve:'<path d="M9 11.5l2.2 2.2L15.5 9.4"/><rect x="3" y="3.5" width="18" height="17" rx="3"/>',
    equipment:'<path d="M21 8.5l-9-5-9 5 9 5 9-5z"/><path d="M3 8.5v7l9 5 9-5v-7"/><line x1="12" y1="13.5" x2="12" y2="20.5"/>',
    borrow_new:'<path d="M9 11V5.5a1.6 1.6 0 1 1 3.2 0V11"/><path d="M12.2 11V4.6a1.6 1.6 0 1 1 3.2 0V11"/><path d="M15.4 11.4V7.8a1.6 1.6 0 1 1 3.2 0V14a7 7 0 0 1-7 7h-.8a6 6 0 0 1-5-2.7L3.6 15a1.7 1.7 0 0 1 2.7-2l2.1 2.2"/>',
    my_borrows:'<path d="M4 7h16v13H4z"/><path d="M9 7V5a3 3 0 0 1 6 0v2"/>',
    borrow_approve:'<path d="M9 11.5l2.2 2.2L15.5 9.4"/><rect x="3" y="3.5" width="18" height="17" rx="3"/>',
    issue:'<path d="M3 12h13"/><polyline points="12 7 17 12 12 17"/><path d="M17 4h4v16h-4"/>',
    receive:'<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
    overdue:'<path d="M10.3 3.9L2.5 17.4a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9.5" x2="12" y2="13.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    reports:'<line x1="3.5" y1="20.5" x2="21" y2="20.5"/><rect x="5.5" y="11" width="3.4" height="9"/><rect x="10.8" y="6" width="3.4" height="14"/><rect x="16.1" y="14" width="3.4" height="6"/>',
    notifications:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    users:'<path d="M16 20v-1.6a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4V20"/><circle cx="9" cy="7.4" r="3.6"/><path d="M22 20v-1.6a4 4 0 0 0-3-3.87"/><path d="M16.5 4a4 4 0 0 1 0 7"/>',
    settings:'<circle cx="12" cy="12" r="3.2"/><path d="M19.4 14.6a1.6 1.6 0 0 0 .32 1.77l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.77-.32 1.6 1.6 0 0 0-1 1.47V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.47 1.6 1.6 0 0 0-1.78.32l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .32-1.77 1.6 1.6 0 0 0-1.47-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.47-1 1.6 1.6 0 0 0-.32-1.78l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.77.32H9a1.6 1.6 0 0 0 1-1.47V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.47 1.6 1.6 0 0 0 1.78-.32l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.32 1.77V9a1.6 1.6 0 0 0 1.47 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.47 1z"/>',
    audit:'<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><polyline points="14 2.5 14 8 19.5 8"/><line x1="8.5" y1="13" x2="15.5" y2="13"/><line x1="8.5" y1="17" x2="13" y2="17"/>',
    menu:'<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    logout:'<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    login:'<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/>',
    sun:'<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    close:'<line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/>',
    search:'<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    plus:'<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    check:'<polyline points="4 12.5 9.5 18 20 6.5"/>',
    back:'<polyline points="15 18 9 12 15 6"/>',
    edit:'<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    download:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    upload:'<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    clock:'<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>',
    shield:'<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    info:'<circle cx="12" cy="12" r="9.5"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.6" r=".7" fill="currentColor"/>',
    warn:'<path d="M10.3 3.9L2.5 17.4a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9.5" x2="12" y2="13.5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    eye:'<path d="M1.6 12S5.5 5 12 5s10.4 7 10.4 7-3.9 7-10.4 7S1.6 12 1.6 12z"/><circle cx="12" cy="12" r="3.2"/>',
    building:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M10 21v-4h4v4"/><line x1="9" y1="7" x2="9" y2="7.01"/><line x1="15" y1="7" x2="15" y2="7.01"/><line x1="9" y1="11" x2="9" y2="11.01"/><line x1="15" y1="11" x2="15" y2="11.01"/>',
    empty:'<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M3 10h18"/><line x1="8" y1="3" x2="8" y2="6"/><line x1="16" y1="3" x2="16" y2="6"/>'
  };

  function icon(name, size) {
    var p = P[name] || P.info;
    return '<svg width="' + (size || 19) + '" height="' + (size || 19) + '" viewBox="0 0 24 24" ' +
           'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" ' +
           'stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  }

  function paintIcons(root) {
    var scope = root || document;
    Array.prototype.forEach.call(scope.querySelectorAll('[data-icon]'), function (el) {
      if (el.getAttribute('data-icon-done') === '1') return;
      el.insertAdjacentHTML('afterbegin', icon(el.getAttribute('data-icon'),
                            parseInt(el.getAttribute('data-icon-size'), 10) || 19));
      el.setAttribute('data-icon-done', '1');
    });
  }

  /* ---------------------- ESCAPE / FORMAT ---------------------- */
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function nf(n) {
    if (n === null || n === undefined || n === '') return '0';
    return Number(n).toLocaleString('th-TH');
  }

  /* ---------------------- TOAST ---------------------- */
  function toast(kind, msg, ms) {
    var box = document.getElementById('toastBox');
    var el = document.createElement('div');
    el.className = 'toast ' + (kind === 'ok' ? '' : kind);
    var ic = (kind === 'err' || kind === 'warn') ? 'warn' : (kind === 'info' ? 'info' : 'check');
    el.innerHTML = '<span class="ti">' + icon(ic, 15) + '</span><span>' + esc(msg) + '</span>';
    box.appendChild(el);
    setTimeout(function () {
      el.classList.add('out');
      setTimeout(function () { if (el.parentNode) el.remove(); }, 240);
    }, ms || (kind === 'err' ? 6500 : 4200));
  }

  /* ---------------------- MODAL ---------------------- */
  var _mdPrevFocus = null, _mdOnClose = null;

  function openModal(opts) {
    var ov = document.getElementById('overlay');
    var md = document.getElementById('modal');
    _mdPrevFocus = document.activeElement;
    _mdOnClose = opts.onClose || null;

    md.className = 'modal' + (opts.wide ? ' wide' : '') + (opts.confirm ? ' confirm' : '');
    document.getElementById('mdTitle').textContent = opts.title || '';
    document.getElementById('mdBody').innerHTML = opts.body || '';
    document.getElementById('mdFoot').innerHTML = opts.footer || '';

    ov.hidden = false;
    requestAnimationFrame(function () { ov.classList.add('show'); });
    paintIcons(md);

    var focusable = md.querySelectorAll('button,input,select,textarea');
    if (focusable.length) focusable[0].focus();

    document.addEventListener('keydown', trapKey);
    if (opts.onReady) opts.onReady(md);
  }

  function closeModal() {
    var ov = document.getElementById('overlay');
    if (ov.hidden) return;
    ov.classList.remove('show');
    document.removeEventListener('keydown', trapKey);
    setTimeout(function () {
      ov.hidden = true;
      document.getElementById('mdBody').innerHTML = '';
      document.getElementById('mdFoot').innerHTML = '';
    }, 200);
    if (_mdPrevFocus && _mdPrevFocus.focus) { try { _mdPrevFocus.focus(); } catch (e) {} }
    if (_mdOnClose) { var f = _mdOnClose; _mdOnClose = null; f(); }
  }

  function trapKey(e) {
    if (e.key === 'Escape') { closeModal(); return; }
    if (e.key !== 'Tab') return;
    var md = document.getElementById('modal');
    var f = md.querySelectorAll('button:not([disabled]),input:not([disabled]),select,textarea,a[href]');
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  function confirmBox(opts) {
    return new Promise(function (resolve) {
      var answered = false;
      openModal({
        confirm: true,
        title: opts.title || 'ยืนยันการทำรายการ',
        body: '<div class="m-ico ' + (opts.kind || 'warn') + '">' +
                icon(opts.kind === 'danger' ? 'warn' : 'info', 26) + '</div>' +
              '<p style="margin:0;color:var(--text-2);font-size:13.5px;line-height:1.6">' +
                (opts.html || esc(opts.message || '')) + '</p>',
        footer: '<button class="btn btn-g" data-act="no">' + esc(opts.cancelText || 'ยกเลิก') + '</button>' +
                '<button class="btn ' + (opts.kind === 'danger' ? 'btn-d' : 'btn-p') + '" data-act="yes">' +
                esc(opts.okText || 'ยืนยัน') + '</button>',
        onClose: function () { if (!answered) { answered = true; resolve(false); } }
      });
      var foot = document.getElementById('mdFoot');
      foot.querySelector('[data-act="no"]').onclick = function () { closeModal(); };
      foot.querySelector('[data-act="yes"]').onclick = function () {
        answered = true; closeModal(); resolve(true);
      };
    });
  }

  /* ---------------------- STATES ---------------------- */
  function empty(title, text, iconName) {
    return '<div class="state"><div class="big">' + icon(iconName || 'empty', 30) + '</div>' +
           '<h3>' + esc(title) + '</h3>' + (text ? '<p>' + esc(text) + '</p>' : '') + '</div>';
  }
  function errorState(text) {
    return '<div class="state err"><div class="big">' + icon('warn', 30) + '</div>' +
           '<h3>เกิดข้อผิดพลาด</h3><p>' + esc(text) + '</p></div>';
  }
  function skeletonCards(n) {
    var s = '<div class="kpi-grid">';
    for (var i = 0; i < (n || 4); i++) s += '<div class="skeleton sk-card"></div>';
    return s + '</div>';
  }
  function skeletonRows(n) {
    var s = '<div class="card">';
    for (var i = 0; i < (n || 6); i++) s += '<div class="skeleton sk-line"></div>';
    return s + '</div>';
  }

  /* ---------------------- PILLS ---------------------- */
  var STATUS_COLOR = {
    draft:'grey', pending_endorsement:'violet', pending_approval:'gold',
    partially_approved:'gold', approved:'green', rejected:'red',
    returned:'violet', cancelled:'grey', in_use:'blue', completed:'grey',
    ready_for_pickup:'blue', borrowed:'blue', partially_returned:'gold',
    overdue:'red', available:'green', maintenance:'gold', closed:'grey'
  };
  function statusPill(status, text) {
    return '<span class="pill ' + (STATUS_COLOR[status] || 'grey') + '"><span class="d"></span>' +
           esc(text || status) + '</span>';
  }

  /* ---------------------- TABLE ---------------------- */
  function table(columns, rows, emptyText) {
    if (!rows || !rows.length) return empty(emptyText || 'ยังไม่มีข้อมูล');
    var h = '<div class="tbl-wrap"><table><thead><tr>';
    columns.forEach(function (c) {
      h += '<th' + (c.align === 'right' ? ' style="text-align:right"' : '') + '>' + esc(c.label) + '</th>';
    });
    h += '</tr></thead><tbody>';
    rows.forEach(function (r) {
      h += '<tr>';
      columns.forEach(function (c) {
        var v = c.render ? c.render(r) : esc(r[c.key]);
        h += '<td' + (c.align === 'right' ? ' class="num"' : '') + '>' + v + '</td>';
      });
      h += '</tr>';
    });
    return h + '</tbody></table></div>';
  }

  /* ---------------------- FORM ---------------------- */
  function field(f) {
    var id = 'f_' + f.name;
    var label = '<label for="' + id + '">' + esc(f.label) +
                (f.required ? '<span class="req">*</span>' : '') + '</label>';
    var attrs = 'id="' + id + '" name="' + f.name + '"' +
                (f.required ? ' required' : '') + (f.disabled ? ' disabled' : '') +
                (f.min !== undefined ? ' min="' + f.min + '"' : '') +
                (f.max !== undefined ? ' max="' + f.max + '"' : '') +
                (f.step !== undefined ? ' step="' + f.step + '"' : '') +
                (f.maxlength ? ' maxlength="' + f.maxlength + '"' : '') +
                (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '');
    var ctl;

    if (f.type === 'select') {
      ctl = '<select ' + attrs + '>' +
        (f.placeholder ? '<option value="">' + esc(f.placeholder) + '</option>' : '') +
        (f.options || []).map(function (o) {
          return '<option value="' + esc(o.value) + '"' +
                 (String(o.value) === String(f.value === null || f.value === undefined ? '' : f.value)
                   ? ' selected' : '') + '>' + esc(o.label) + '</option>';
        }).join('') + '</select>';
    } else if (f.type === 'textarea') {
      ctl = '<textarea ' + attrs + ' rows="' + (f.rows || 3) + '">' + esc(f.value || '') + '</textarea>';
    } else if (f.type === 'checkbox') {
      return '<div class="field' + (f.span2 ? ' span2' : '') + '"><label class="chk">' +
             '<input type="checkbox" id="' + id + '" name="' + f.name + '"' +
             (f.value ? ' checked' : '') + (f.disabled ? ' disabled' : '') + '> ' + esc(f.label) +
             '</label>' + (f.hint ? '<span class="hint">' + esc(f.hint) + '</span>' : '') + '</div>';
    } else {
      ctl = '<input type="' + (f.type || 'text') + '" ' + attrs +
            ' value="' + esc(f.value === null || f.value === undefined ? '' : f.value) + '">';
    }

    return '<div class="field' + (f.span2 ? ' span2' : '') + '">' + label + ctl +
           (f.hint ? '<span class="hint">' + esc(f.hint) + '</span>' : '') +
           '<span class="err" data-err="' + f.name + '" hidden></span></div>';
  }

  function readForm(root) {
    var out = {};
    Array.prototype.forEach.call(root.querySelectorAll('[name]'), function (el) {
      if (el.type === 'checkbox') out[el.name] = el.checked;
      else out[el.name] = el.value;
    });
    return out;
  }

  function setFieldError(root, name, msg) {
    var el = root.querySelector('[name="' + name + '"]');
    var er = root.querySelector('[data-err="' + name + '"]');
    if (el) el.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (er) { er.textContent = msg || ''; er.hidden = !msg; }
  }

  function clearFormErrors(root) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-err]'), function (e) {
      e.textContent = ''; e.hidden = true;
    });
    Array.prototype.forEach.call(root.querySelectorAll('[aria-invalid]'), function (e) {
      e.setAttribute('aria-invalid', 'false');
    });
  }

  /** ป้องกันการกดปุ่มซ้ำระหว่างรอผลจากเซิร์ฟเวอร์ */
  function busyBtn(btn, on, textWhenBusy) {
    if (!btn) return;
    if (on) {
      if (!btn.dataset.orig) btn.dataset.orig = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spin"></span>' + (textWhenBusy || 'กำลังทำงาน');
    } else {
      btn.disabled = false;
      if (btn.dataset.orig) { btn.innerHTML = btn.dataset.orig; delete btn.dataset.orig; }
    }
  }

  /* ---------------------- DATE (แสดงผล พ.ศ.) ---------------------- */
  var TH_M = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
              'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  var TH_MS = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  var TH_DOW = ['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'];

  /** 'YYYY-MM-DD' (ค.ศ.) -> '3 ธ.ค. 2569'  (แปลงเฉพาะชั้นแสดงผล) */
  function beDate(ymd, full) {
    if (!ymd) return '';
    var p = String(ymd).substring(0, 10).split('-');
    if (p.length !== 3) return String(ymd);
    var m = parseInt(p[1], 10) - 1;
    return parseInt(p[2], 10) + ' ' + (full ? TH_M[m] : TH_MS[m]) + ' ' + (parseInt(p[0], 10) + 543);
  }

  /** ใส่คำอธิบายปี พ.ศ. ใต้ช่อง input[type=date] */
  function attachBeHints(root) {
    Array.prototype.forEach.call(root.querySelectorAll('input[type="date"]'), function (inp) {
      var wrap = inp.closest('.field');
      if (!wrap) return;
      var hint = wrap.querySelector('.hint');
      if (!hint) {
        hint = document.createElement('span');
        hint.className = 'hint';
        inp.insertAdjacentElement('afterend', hint);
      }
      var base = hint.getAttribute('data-base');
      if (base === null) { base = hint.textContent; hint.setAttribute('data-base', base); }
      function upd() {
        hint.textContent = inp.value ? (base ? base + ' · ' : '') + 'ตรงกับ ' + beDate(inp.value, true)
                                     : base;
      }
      inp.addEventListener('change', upd);
      inp.addEventListener('input', upd);
      upd();
    });
  }

  /** วันที่วันนี้ตามเวลาไทย (YYYY-MM-DD ค.ศ.) */
  function todayYmd() {
    var now = new Date();
    var th = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + (7 * 3600000));
    return th.getFullYear() + '-' + ('0' + (th.getMonth() + 1)).slice(-2) + '-' +
           ('0' + th.getDate()).slice(-2);
  }
  function addDaysYmd(ymd, n) {
    var p = String(ymd).split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().substring(0, 10);
  }

  /* ---------------------- CHARTS (SVG ล้วน) ---------------------- */
  function barChart(data, mode) {
    if (!data || !data.length) return empty('ยังไม่มีข้อมูลสถิติ');
    var W = 620, H = 250, pl = 44, pr = 12, pt = 14, pb = 30;
    var iw = W - pl - pr, ih = H - pt - pb;
    var max = 0;
    data.forEach(function (x) { max = Math.max(max, x.bookings || 0, x.borrows || 0); });
    max = Math.ceil((max || 10) / 10) * 10;
    var n = data.length, slot = iw / n, bw = (mode === 'both') ? slot * 0.26 : slot * 0.42;

    var s = '<svg class="chart" viewBox="0 0 ' + W + ' ' + H +
            '" role="img" aria-label="กราฟสถิติการใช้งานรายเดือน">';
    for (var i = 0; i <= 4; i++) {
      var y = pt + ih - (ih * i / 4);
      s += '<line class="gridline" x1="' + pl + '" y1="' + y + '" x2="' + (W - pr) + '" y2="' + y + '"/>' +
           '<text class="axis-txt" x="' + (pl - 8) + '" y="' + (y + 4) + '" text-anchor="end">' +
           Math.round(max * i / 4) + '</text>';
    }
    data.forEach(function (x, i) {
      var cx = pl + slot * i + slot / 2;
      function bar(v, color, off) {
        var h = ih * ((v || 0) / max);
        return '<rect x="' + (cx + off - bw / 2) + '" y="' + (pt + ih - h) + '" width="' + bw +
               '" height="' + h + '" rx="5" fill="' + color + '"><title>' + esc(x.label) + ': ' +
               (v || 0) + '</title></rect>';
      }
      if (mode === 'bookings') s += bar(x.bookings, 'var(--c-primary)', 0);
      else if (mode === 'borrows') s += bar(x.borrows, 'var(--c-teal)', 0);
      else {
        s += bar(x.bookings, 'var(--c-primary)', -bw * 0.62);
        s += bar(x.borrows, 'var(--c-teal)', bw * 0.62);
      }
      s += '<text class="axis-txt" x="' + cx + '" y="' + (H - 10) + '" text-anchor="middle">' +
           esc(x.label) + '</text>';
    });
    return s + '</svg>';
  }

  function donut(segs) {
    var total = segs.reduce(function (a, b) { return a + (b.v || 0); }, 0);
    if (!total) return empty('ยังไม่มีข้อมูลอุปกรณ์');
    var R = 58, C = 2 * Math.PI * R, acc = 0;
    var s = '<div class="donut-wrap"><svg width="160" height="160" viewBox="0 0 150 150" role="img" ' +
            'aria-label="สัดส่วนสถานะอุปกรณ์"><g transform="rotate(-90 75 75)">';
    segs.forEach(function (x) {
      if (!x.v) return;
      var len = C * (x.v / total);
      s += '<circle cx="75" cy="75" r="' + R + '" fill="none" stroke="' + x.c + '" stroke-width="19" ' +
           'stroke-dasharray="' + len + ' ' + (C - len) + '" stroke-dashoffset="' + (-acc) + '">' +
           '<title>' + esc(x.n) + ': ' + nf(x.v) + '</title></circle>';
      acc += len;
    });
    s += '</g><text class="donut-mid" x="75" y="72" text-anchor="middle">' + nf(total) + '</text>' +
         '<text class="donut-sub" x="75" y="90" text-anchor="middle">หน่วยทั้งหมด</text></svg>' +
         '<div class="donut-list">';
    segs.forEach(function (x) {
      if (!x.v) return;
      s += '<div class="donut-row"><i style="background:' + x.c + '"></i><span>' + esc(x.n) + '</span>' +
           '<span class="n">' + nf(x.v) + '</span><span style="color:var(--text-3);font-size:11.5px;' +
           'width:46px;text-align:right">' + (x.v * 100 / total).toFixed(1) + '%</span></div>';
    });
    return s + '</div></div>';
  }

  /* ---------------------- DOWNLOAD ---------------------- */
  function downloadText(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: (mime || 'text/csv') + ';charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
      return true;
    } catch (e) {
      toast('err', 'ดาวน์โหลดไม่สำเร็จ กรุณาลองใหม่');
      return false;
    }
  }

  return {
    icon: icon, paintIcons: paintIcons, esc: esc, nf: nf,
    toast: toast, openModal: openModal, closeModal: closeModal, confirm: confirmBox,
    empty: empty, errorState: errorState, skeletonCards: skeletonCards, skeletonRows: skeletonRows,
    statusPill: statusPill, table: table, field: field, readForm: readForm,
    setFieldError: setFieldError, clearFormErrors: clearFormErrors, busyBtn: busyBtn,
    beDate: beDate, attachBeHints: attachBeHints, todayYmd: todayYmd, addDaysYmd: addDaysYmd,
    barChart: barChart, donut: donut, downloadText: downloadText,
    TH_M: TH_M, TH_MS: TH_MS, TH_DOW: TH_DOW
  };
})();