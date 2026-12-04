/* =============================================================
   app.js — แกนหลักของ Single Page App
   แปลงมาจาก gas/Scripts.html
   -------------------------------------------------------------
   สิ่งที่เปลี่ยนจากฉบับ Apps Script

   1. การเข้าสู่ระบบเปลี่ยนจาก "เรียกฟังก์ชันแล้วได้ token กลับมา"
      เป็น "พาผู้ใช้ออกไปที่ Google แล้วกลับมาที่หน้าเดิม"
      ดังนั้น boot() ต้องตรวจก่อนว่ามีเซสชันค้างอยู่หรือไม่ ทุกครั้งที่เปิดหน้า
      ไม่ใช่รอให้ผู้ใช้กดปุ่ม

   2. ไม่มี state.token อีกแล้ว Supabase Auth เก็บ JWT และต่ออายุให้เอง
      การตรวจว่า "ล็อกอินอยู่ไหม" จึงถามจาก AUTH.getSession()

   3. รีเฟรชหน้าแล้วยังอยู่ในระบบ ต่างจากฉบับเดิมที่ต้องกดเข้าใหม่
      สะดวกขึ้น แต่ทำให้การกดออกจากระบบสำคัญขึ้นบนเครื่องที่ใช้ร่วมกัน
      ข้อความในกล่องยืนยันการออกจากระบบจึงเขียนใหม่ให้ตรงกับความจริง

   4. state.user ยังคงรูปร่างเดิมที่หน้าเว็บคาดหวัง (fullName, roles[].name,
      isAdmin, permissions[]) โดยแปลงจากผลของ api_whoami ในฟังก์ชัน
      shapeUser_() เพื่อให้ไฟล์ js/pages/*.js ใช้ต่อได้โดยไม่ต้องแก้

   หมายเหตุด้านความปลอดภัย
     * state.user และ ME เป็นข้อมูลในเครื่องผู้ใช้ แก้ได้ทั้งหมด
       การตรวจ APP.can() จึงมีผลเพียงซ่อนหรือแสดงปุ่มและเมนู
       ทุก API ตรวจสิทธิ์ซ้ำที่ฐานข้อมูลเสมอ
     * localStorage เก็บสองอย่าง คือค่าธีม และ JWT ที่ Supabase Auth จัดการเอง
       ไม่มีการเก็บข้อมูลบุคลากรหรือนักศึกษาไว้ในเครื่อง
   ============================================================= */

var PAGES = {};   // หน้าแต่ละหน้าลงทะเบียนไว้ที่นี่ (ดูไฟล์ js/pages/*.js)

var APP = (function () {

  var state = {
    signedIn: false,
    user: null,
    menu: [],
    page: null,
    params: {},
    unread: 0,
    booted: false
  };

  /* =========================================================
   * 1) สะพานเรียก Backend
   * ======================================================= */

  /** เรียก API ตามชื่อเดิม — ไม่ต้องแนบ token อีกแล้ว */
  function api(name) {
    var rest = Array.prototype.slice.call(arguments, 1);
    return API.call(name, rest).catch(function (e) {
      if (e && (e.code === 'AUTH_EXPIRED')) handleAuthLost(e.message);
      throw e;
    });
  }

  function handleAuthLost(message) {
    state.signedIn = false;
    state.user = null;
    setMe(null);
    showLogin(message || 'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่');
  }

  /** แปลงผลของ api_whoami ให้เป็นรูปร่างที่หน้าเว็บเดิมคาดหวัง */
  function shapeUser_(w, roleDefs) {
    var byCode = {};
    (roleDefs || []).forEach(function (r) { byCode[r.code] = r.name; });
    return {
      id: w.id,
      email: w.email,
      fullName: w.full_name,
      titlePrefix: w.title_prefix || '',
      position: w.position || '',
      department: w.department || '',
      isStudent: !!w.is_student,
      studentCode: w.student_code || '',
      advisorId: w.advisor_id || null,
      isAdmin: !!w.is_admin,
      permissions: w.perms || [],
      roleCodes: w.roles || [],
      roles: (w.roles || []).map(function (c) {
        return { code: c, name: byCode[c] || ROLE_TEXT[c] || c };
      })
    };
  }

  /* =========================================================
   * 2) Boot / Login / Logout
   * ======================================================= */

  async function boot() {
    if (state.booted) return;
    state.booted = true;

    // ทุกอย่างใน boot ต้องอยู่ใน try เพราะถ้ามีอะไรโยน error ออกมา
    // และไม่มีใครรับ ผู้ใช้จะเห็นหน้าขาวเปล่าโดยไม่มีข้อความบอกสาเหตุ
    // กรณีที่เกิดจริงที่สุดคือยังไม่ได้ตั้งค่า js/config.js หรือพิมพ์ผิด
    // ซึ่งเป็นสิ่งแรกที่ผู้ติดตั้งต้องทำ และพลาดได้ง่าย
    try {
      initTheme();
      UI.paintIcons(document);
      bindShell();

      document.getElementById('btnLogin').addEventListener('click', doLogin);
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !document.getElementById('loginView').hidden) {
          var b = document.getElementById('btnLogin');
          if (b && !b.disabled) b.click();
        }
      });

      // ตรวจค่าตั้งต้นก่อนทำอย่างอื่น เพื่อให้ข้อความที่ผู้ใช้เห็นตรงกับปัญหาจริง
      var cfgErr = configProblem_();
      if (cfgErr) {
        showLogin(cfgErr);
        document.getElementById('btnLogin').disabled = true;
        return;
      }

      AUTH.onAuthChange(function (event) {
        if (event === 'SIGNED_OUT') handleAuthLost();
      });

      await resume();

    } catch (e) {
      console.error('boot ล้มเหลว:', e);
      try {
        showLogin('ระบบเริ่มทำงานไม่สำเร็จ: ' +
                  ((e && e.message) ? e.message : 'ไม่ทราบสาเหตุ') +
                  ' กรุณาติดต่อผู้ดูแลระบบ');
      } catch (e2) {
        // ถึง showLogin ก็ล้ม ก็ยังต้องมีอะไรให้ผู้ใช้เห็น
        document.body.innerHTML =
          '<div style="padding:40px;font-family:Sarabun,sans-serif;text-align:center">' +
          '<h2>ระบบเริ่มทำงานไม่สำเร็จ</h2>' +
          '<p>กรุณาติดต่อผู้ดูแลระบบของวิทยาลัย</p></div>';
      }
    }
  }

  /** ตรวจว่า js/config.js ตั้งค่าครบและถูกชนิดหรือไม่ */
  function configProblem_() {
    var C = window.LABS_CONFIG || {};
    var url = String(C.SUPABASE_URL || '');
    var key = String(C.SUPABASE_KEY || '');

    if (!url || url.indexOf('PROJECT_REF') >= 0) {
      return 'ยังไม่ได้ตั้งค่า SUPABASE_URL ใน js/config.js กรุณาติดต่อผู้ดูแลระบบ ' +
             '(ดูขั้นตอนใน docs/DEPLOY_GUIDE.md)';
    }
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url)) {
      return 'ค่า SUPABASE_URL ใน js/config.js ไม่ถูกต้อง กรุณาติดต่อผู้ดูแลระบบ';
    }
    if (!key || key.indexOf('REPLACE_ME') >= 0) {
      return 'ยังไม่ได้ตั้งค่า SUPABASE_KEY ใน js/config.js กรุณาติดต่อผู้ดูแลระบบ ' +
             '(ดูขั้นตอนใน docs/DEPLOY_GUIDE.md)';
    }
    // ถ้าเผลอใส่คีย์ชนิด secret ต้องหยุดทันทีและพูดตรง ๆ
    // คีย์นั้นข้าม RLS ได้ทั้งฐานข้อมูล และทุกคนที่เปิดหน้านี้อ่านได้
    if (key.indexOf('sb_secret_') === 0 || /^eyJ[A-Za-z0-9_-]{10,}\./.test(key)) {
      console.error('js/config.js ใช้คีย์ชนิด secret ซึ่งข้าม RLS ได้ทั้งฐานข้อมูล');
      return 'การตั้งค่าระบบไม่ปลอดภัย จึงหยุดการทำงานไว้เพื่อความปลอดภัยของข้อมูล ' +
             'กรุณาแจ้งผู้ดูแลระบบให้ตรวจสอบชนิดคีย์ใน js/config.js โดยด่วน';
    }
    if (key.indexOf('sb_publishable_') !== 0) {
      return 'รูปแบบ SUPABASE_KEY ใน js/config.js ไม่ถูกต้อง กรุณาติดต่อผู้ดูแลระบบ';
    }
    return null;
  }

  /** ตรวจว่ามีเซสชันค้างอยู่หรือไม่ แล้วเข้าแอปให้เลยถ้ามี */
  async function resume() {
    var msg = document.getElementById('loginMsg');
    try {
      var session = await AUTH.getSession();

      // ล้าง token ออกจาก URL เพื่อไม่ให้ค้างในประวัติเบราว์เซอร์
      if (window.location.hash && window.location.hash.indexOf('access_token') >= 0) {
        history.replaceState(null, '', window.location.pathname + window.location.search);
      }

      if (!session) { showLogin(); return; }

      var w = await AUTH.whoami();

      if (!w || w.ok !== true) {
        // ล็อกอินกับ Google ผ่าน แต่ยังไม่มีสิทธิ์ใช้ระบบ
        var reason = w ? w.reason : 'no_profile';
        var text;
        if (reason === 'pending') {
          text = 'บัญชีของท่านเข้าสู่ระบบได้แล้ว แต่ยังรอผู้ดูแลระบบอนุมัติและกำหนดบทบาท ' +
                 'กรุณาติดต่อผู้ดูแลระบบของวิทยาลัย';
        } else if (reason === 'suspended') {
          text = 'บัญชีของท่านถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบของวิทยาลัย';
        } else {
          text = 'ยังไม่พบบัญชีของท่านในระบบ กรุณาติดต่อผู้ดูแลระบบของวิทยาลัยเพื่อขอสิทธิ์เข้าใช้งาน';
        }
        showLogin(text);
        return;
      }

      setMe(w);
      state.signedIn = true;

      // ดึงชื่อบทบาทภาษาไทยมาแสดง ถ้าไม่มีสิทธิ์อ่านก็ใช้ชื่อสำรองในโค้ด
      var roleDefs = [];
      try {
        roleDefs = (await SB.select('roles', {
          select: 'code,name_th', filters: [['is_active', 'eq', 'true']], limit: 50
        }) || []).map(function (r) { return { code: r.code, name: r.name_th }; });
      } catch (e) { /* ใช้ ROLE_TEXT แทน */ }

      state.user = shapeUser_(w, roleDefs);
      state.menu = buildMenu_();

      AUTH.touchLogin();
      enterApp();

    } catch (e) {
      var err = API.normalizeError(e);
      showLogin(err.message);
    }
  }

  function doLogin() {
    var btn = document.getElementById('btnLogin');
    var msg = document.getElementById('loginMsg');
    msg.hidden = true;
    UI.busyBtn(btn, true, 'กำลังพาไปยืนยันตัวตน');

    // หน้าเว็บจะถูกพาออกไปที่ Google แล้วกลับมาที่หน้าเดิม
    // ถ้าเรียกไม่สำเร็จจึงค่อยคืนปุ่มให้กดใหม่
    AUTH.signIn().catch(function (e) {
      UI.busyBtn(btn, false);
      msg.hidden = false;
      msg.className = 'login-msg';
      msg.textContent = AUTH.toError(e).message || 'เข้าสู่ระบบไม่สำเร็จ';
    });
  }

  function enterApp() {
    document.getElementById('loginView').hidden = true;
    document.getElementById('app').hidden = false;

    var u = state.user;
    document.getElementById('uName').textContent = (u.titlePrefix ? u.titlePrefix + ' ' : '') + u.fullName;
    document.getElementById('uRole').textContent = (u.roles && u.roles.length)
      ? u.roles.map(function (r) { return r.name; }).join(' · ')
      : 'ยังไม่ได้กำหนดบทบาท';
    document.getElementById('avInit').textContent = initials(u.fullName);

    renderNav();

    var first = state.menu.length ? state.menu[0].key : 'dashboard';
    go(first);
    refreshBell();
  }

  function initials(name) {
    var s = String(name || '').trim();
    if (!s) return '–';
    // ชื่อไทยใช้ 2 ตัวอักษรแรก อ่านง่ายกว่าตัวย่อแบบอังกฤษ
    return s.substring(0, 2);
  }

  function showLogin(message) {
    document.getElementById('app').hidden = true;
    document.getElementById('loginView').hidden = false;
    document.getElementById('view').innerHTML = '';
    UI.closeModal();
    var btn = document.getElementById('btnLogin');
    if (btn) UI.busyBtn(btn, false);
    var msg = document.getElementById('loginMsg');
    if (message) {
      msg.hidden = false;
      msg.className = 'login-msg info';
      msg.textContent = message;
    } else {
      msg.hidden = true;
    }
  }

  function confirmLogout() {
    UI.openModal({
      confirm: true,
      title: 'ท่านต้องการออกจากระบบหรือไม่?',
      body: '<div class="m-ico danger">' + UI.icon('logout', 26) + '</div>' +
            '<p style="margin:0;color:var(--text-2);font-size:13.5px;line-height:1.6">' +
            'ระบบจะล้างข้อมูลการเข้าสู่ระบบออกจากเบราว์เซอร์นี้<br>' +
            '<span style="color:var(--text-3);font-size:12.5px">' +
            'หมายเหตุ: ไม่ได้ออกจากบัญชี Google ทั้งหมดใน Browser<br>' +
            'หากใช้เครื่องร่วมกับผู้อื่น ควรออกจากบัญชี Google ด้วย</span></p>',
      footer: '<button class="btn btn-g" data-act="no">ยกเลิก</button>' +
              '<button class="btn btn-d" data-act="yes">ยืนยันออกจากระบบ</button>'
    });
    var foot = document.getElementById('mdFoot');
    foot.querySelector('[data-act="no"]').onclick = UI.closeModal;
    foot.querySelector('[data-act="yes"]').onclick = function () {
      var b = this;
      UI.busyBtn(b, true, 'กำลังออกจากระบบ');
      AUTH.signOut()
        .catch(function () { /* ถึงเรียกไม่สำเร็จก็ต้องล้างฝั่งหน้าเว็บ */ })
        .then(function () {
          UI.closeModal();
          state.signedIn = false; state.user = null; state.menu = []; state.page = null;
          setMe(null);
          showLogin('ออกจากระบบเรียบร้อย');
        });
    };
  }

  /* =========================================================
   * 3) Shell : theme / drawer / bell
   * ======================================================= */

  var THEME_KEY = 'bcnb_labs_theme';   // เก็บเฉพาะค่าธีม ไม่มีข้อมูลลับ

  function initTheme() {
    var t = 'light';
    try {
      t = localStorage.getItem(THEME_KEY) ||
          (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    } catch (e) { t = 'light'; }
    applyTheme(t);
  }

  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var btn = document.getElementById('btnTheme');
    if (btn) {
      btn.innerHTML = UI.icon(t === 'dark' ? 'moon' : 'sun', 20);
      btn.setAttribute('aria-label', t === 'dark' ? 'เปลี่ยนเป็นธีมสว่าง' : 'เปลี่ยนเป็นธีมมืด');
    }
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
  }

  function bindShell() {
    var app = document.getElementById('app');
    var scrim = document.getElementById('scrim');

    document.getElementById('btnTheme').addEventListener('click', function () {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('btnMenu').addEventListener('click', function () {
      if (window.innerWidth <= 1024) {
        var on = app.classList.toggle('drawer');
        scrim.classList.toggle('show', on);
      } else {
        app.classList.toggle('collapsed');
      }
    });
    scrim.addEventListener('click', function () {
      app.classList.remove('drawer'); scrim.classList.remove('show');
    });

    document.getElementById('btnLogout').addEventListener('click', confirmLogout);
    document.getElementById('mdClose').addEventListener('click', UI.closeModal);
    document.getElementById('overlay').addEventListener('click', function (e) {
      if (e.target === this) UI.closeModal();
    });
    document.getElementById('btnBell').addEventListener('click', function () { go('notifications'); });
    document.getElementById('btnUser').addEventListener('click', function () {
      if (!state.user) return;
      UI.openModal({
        title: 'บัญชีผู้ใช้',
        body: '<dl class="kv">' +
              '<dt>ชื่อ-นามสกุล</dt><dd>' + UI.esc(state.user.fullName) + '</dd>' +
              '<dt>อีเมล</dt><dd>' + UI.esc(state.user.email) + '</dd>' +
              '<dt>ตำแหน่ง</dt><dd>' + UI.esc(state.user.position || '-') + '</dd>' +
              '<dt>หน่วยงาน</dt><dd>' + UI.esc(state.user.department || '-') + '</dd>' +
              '<dt>บทบาท</dt><dd>' + (state.user.roles || []).map(function (r) {
                return '<span class="pill blue" style="margin:2px 4px 2px 0"><span class="d"></span>' +
                       UI.esc(r.name) + '</span>';
              }).join('') + '</dd></dl>',
        footer: '<button class="btn btn-g" onclick="UI.closeModal()">ปิด</button>'
      });
    });
  }

  function refreshBell() {
    if (!state.signedIn) return;
    api('listNotifications', true)
      .then(function (res) {
        state.unread = res.data.unreadCount || 0;
        var el = document.getElementById('bellCount');
        el.textContent = state.unread > 99 ? '99+' : state.unread;
        el.hidden = state.unread === 0;
      })
      .catch(function () { /* ไม่ต้องรบกวนผู้ใช้ */ });
  }

  /* =========================================================
   * 4) Navigation & Router
   * ======================================================= */

  var GROUP_ORDER = ['ภาพรวม', 'ห้องปฏิบัติการ', 'อุปกรณ์', 'รายงานและระบบ'];

  function renderNav() {
    var html = '';
    GROUP_ORDER.forEach(function (g) {
      var items = state.menu.filter(function (m) { return m.group === g; });
      if (!items.length) return;
      html += '<div class="nav-group"><div class="nav-label">' + UI.esc(g) + '</div>';
      items.forEach(function (m) {
        html += '<button class="nav-item" type="button" data-page="' + m.key + '" title="' +
                UI.esc(m.label) + '">' +
                '<span class="ico">' + UI.icon(m.key, 19) + '</span>' +
                '<span class="txt">' + UI.esc(m.label) + '</span></button>';
      });
      html += '</div>';
    });

    var nav = document.getElementById('nav');
    nav.innerHTML = html;
    Array.prototype.forEach.call(nav.querySelectorAll('[data-page]'), function (b) {
      b.addEventListener('click', function () { go(b.dataset.page); });
    });
    markActive();
  }

  function markActive() {
    Array.prototype.forEach.call(document.querySelectorAll('#nav [data-page]'), function (b) {
      b.classList.toggle('active', b.dataset.page === state.page);
    });
  }

  function allowed(pageKey) {
    return state.menu.some(function (m) { return m.key === pageKey; });
  }

  /**
   * เปลี่ยนหน้า
   * การตรวจสิทธิ์ที่นี่เป็นเรื่อง UX เท่านั้น ผู้ใช้แก้ state.menu ได้
   * ข้อมูลที่หน้านั้นดึงมาถูก RLS กรองตามสิทธิ์จริงอยู่แล้ว
   */
  function go(key, params) {
    if (!state.signedIn) { showLogin(); return; }

    var def = PAGES[key];
    if (!def) {
      UI.toast('err', 'ไม่พบหน้าที่ต้องการ');
      return;
    }
    if (def.menuKey ? !allowed(def.menuKey) : (def.inMenu !== false && !allowed(key))) {
      UI.toast('err', 'ท่านไม่มีสิทธิ์เข้าถึงหน้านี้');
      return;
    }

    state.page = key;
    state.params = params || {};

    document.getElementById('pgTitle').textContent = def.title || '';
    document.getElementById('pgSub').textContent = def.sub || '';
    markActive();

    var view = document.getElementById('view');
    view.innerHTML = def.skeleton ? def.skeleton() : UI.skeletonRows(5);

    if (window.innerWidth <= 1024) {
      document.getElementById('app').classList.remove('drawer');
      document.getElementById('scrim').classList.remove('show');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });

    Promise.resolve()
      .then(function () { return def.render(view, state.params); })
      .then(function () { UI.paintIcons(view); })
      .catch(function (e) {
        view.innerHTML = UI.errorState(e.message || 'โหลดข้อมูลไม่สำเร็จ');
        UI.paintIcons(view);
      });
  }

  /* =========================================================
   * 5) Helper ที่หน้าต่าง ๆ เรียกใช้
   * ======================================================= */

  function can(perm) {
    if (!state.user) return false;
    if (state.user.isAdmin) return true;
    return (state.user.permissions || []).indexOf(perm) >= 0;
  }

  function user() { return state.user; }
  function currentParams() { return state.params; }
  function reload() { go(state.page, state.params); }

  /** ดึงข้อมูลหลายชุดพร้อมกัน แล้วคืนเป็น object */
  function all(map) {
    var keys = Object.keys(map);
    return Promise.all(keys.map(function (k) { return map[k]; }))
      .then(function (vals) {
        var out = {};
        keys.forEach(function (k, i) { out[k] = vals[i]; });
        return out;
      });
  }

  /** แสดง error ที่เกิดจาก API ให้ผู้ใช้ทราบอย่างสุภาพ */
  function reportError(e) {
    UI.toast('err', (e && e.message) ? e.message : 'เกิดข้อผิดพลาด กรุณาลองใหม่');
  }

  return {
    boot: boot, go: go, api: api, can: can, user: user, reload: reload,
    all: all, reportError: reportError, refreshBell: refreshBell,
    showLogin: showLogin, params: currentParams
  };
})();
