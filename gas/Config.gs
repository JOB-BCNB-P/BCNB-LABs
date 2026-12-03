/**
 * Config.gs — ค่าตั้งต้นและการอ่าน Script Properties
 * BCNB-LABs | วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ
 *
 * ห้ามใส่ค่า Secret จริงลงในไฟล์นี้
 * ตั้งค่าทั้งหมดที่ Apps Script Editor > Project Settings > Script Properties
 *   SUPABASE_URL              เช่น https://xxxxxxxx.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY service_role key (ห้ามส่งออกไปฝั่ง Browser)
 *   ALLOWED_DOMAINS           (ไม่บังคับ) เช่น bcn.ac.th  คั่นหลายค่าด้วย ,
 *   APP_TIMEZONE              (ไม่บังคับ) ค่าเริ่มต้น Asia/Bangkok
 *   SESSION_HOURS             (ไม่บังคับ) ค่าเริ่มต้น 8
 *   DEBUG_MODE                (ไม่บังคับ) 'true' เพื่อเปิด log ละเอียดใน Execution log
 */

var CFG = (function () {
  var _props = null;
  var _cache = {};

  function props() {
    if (!_props) _props = PropertiesService.getScriptProperties();
    return _props;
  }

  function get(key, fallback) {
    if (Object.prototype.hasOwnProperty.call(_cache, key)) return _cache[key];
    var v = props().getProperty(key);
    if (v === null || v === '') v = (fallback === undefined ? null : fallback);
    _cache[key] = v;
    return v;
  }

  return {
    APP_NAME: 'BCNB-LABs',
    ORG_NAME: 'วิทยาลัยพยาบาลบรมราชชนนี กรุงเทพ',
    VERSION:  '1.0.0',

    supabaseUrl: function () {
      var u = get('SUPABASE_URL');
      if (!u) throw new Error('CONFIG_MISSING:SUPABASE_URL');
      return String(u).replace(/\/+$/, '');
    },

    /** คีย์นี้ต้องไม่ถูกส่งออกไปฝั่ง Browser ไม่ว่ากรณีใด */
    serviceKey: function () {
      var k = get('SUPABASE_SERVICE_ROLE_KEY');
      if (!k) throw new Error('CONFIG_MISSING:SUPABASE_SERVICE_ROLE_KEY');
      return k;
    },

    /** โดเมนที่อนุญาต อ่านจาก Script Properties ก่อน แล้วค่อย fallback เป็น bcn.ac.th */
    allowedDomains: function () {
      var raw = get('ALLOWED_DOMAINS', 'bcn.ac.th');
      return String(raw).split(',')
        .map(function (s) { return s.trim().toLowerCase(); })
        .filter(function (s) { return s.length > 0; });
    },

    timezone: function () { return get('APP_TIMEZONE', 'Asia/Bangkok'); },

    sessionHours: function () {
      var n = parseInt(get('SESSION_HOURS', '8'), 10);
      return (isNaN(n) || n <= 0 || n > 24) ? 8 : n;
    },

    debug: function () { return String(get('DEBUG_MODE', 'false')) === 'true'; },

    /** ตรวจว่าตั้งค่าครบหรือยัง ใช้ในหน้า Login และฟังก์ชันตรวจสุขภาพระบบ */
    isConfigured: function () {
      return !!(get('SUPABASE_URL') && get('SUPABASE_SERVICE_ROLE_KEY'));
    },

    /** ล้าง cache ภายใน (ใช้ตอนทดสอบ) */
    reset: function () { _props = null; _cache = {}; }
  };
})();
