/* =============================================================
   auth.js — การยืนยันตัวตนด้วย Supabase Auth + Google OAuth
   -------------------------------------------------------------
   เปลี่ยนจากสถาปัตยกรรมเดิมที่ Apps Script ออก session token ให้
   มาเป็น Supabase Auth ซึ่งออก JWT และต่ออายุเองอัตโนมัติ

   พารามิเตอร์ hd=bcn.ac.th เป็นเพียงตัวช่วยให้หน้าเลือกบัญชีของ
   Google กรองบัญชีให้ ไม่ใช่มาตรการความปลอดภัย ผู้ใช้แก้ URL ข้ามได้
   ด่านจริงคือ trigger lab.handle_new_auth_user() ในฐานข้อมูล
   ซึ่งปฏิเสธการสร้างบัญชีของอีเมลนอกโดเมนทั้งหมด
   ============================================================= */
var AUTH = (function () {
  var CFG = window.LABS_CONFIG || {};
  var client = null;

  function sb() {
    if (!client) {
      if (!window.supabase || !window.supabase.createClient) {
        throw new Error('โหลดไลบรารี Supabase ไม่สำเร็จ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต');
      }
      if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.indexOf('PROJECT_REF') >= 0) {
        throw new Error('ยังไม่ได้ตั้งค่า SUPABASE_URL ใน js/config.js');
      }
      client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
        auth: {
          persistSession: true,       // รีเฟรชหน้าแล้วยังอยู่ในระบบ
          autoRefreshToken: true,
          detectSessionInUrl: true    // รับ token กลับจาก Google
        }
      });
    }
    return client;
  }

  /** เริ่มขั้นตอนล็อกอินด้วย Google — หน้าเว็บจะถูกพาออกไปแล้วกลับมา */
  function signIn() {
    var redirectTo = window.location.origin + window.location.pathname;
    return sb().auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectTo,
        queryParams: { hd: CFG.ALLOWED_DOMAIN || 'bcn.ac.th', prompt: 'select_account' }
      }
    });
  }

  function signOut() {
    return sb().auth.signOut().then(function () {
      // ล้าง token ที่ค้างใน URL หลังกลับมาจาก Google
      history.replaceState(null, '', window.location.pathname);
    });
  }

  function getSession() {
    return sb().auth.getSession().then(function (r) {
      return (r && r.data) ? r.data.session : null;
    });
  }

  /** ข้อมูลตัวตนจากฐานข้อมูล (บทบาท/สิทธิ์จริง ไม่ใช่จาก JWT) */
  function whoami() {
    return sb().rpc('api_whoami').then(function (r) {
      if (r.error) throw toError(r.error);
      return r.data;
    });
  }

  function touchLogin() {
    return sb().rpc('api_touch_login').then(function () { return true; })
               .catch(function () { return false; });
  }

  function onAuthChange(cb) {
    sb().auth.onAuthStateChange(function (event, session) { cb(event, session); });
  }

  /** แปลง error ของ PostgREST/Supabase ให้เป็นข้อความที่ผู้ใช้เข้าใจ */
  function toError(e) {
    var msg = (e && (e.message || e.msg)) || 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
    var code = e && (e.code || e.status);

    if (code === '42501' || /permission denied|insufficient/i.test(msg)) {
      msg = 'ท่านไม่มีสิทธิ์ดำเนินการนี้';
    } else if (/Database error saving new user/i.test(msg)) {
      msg = 'อนุญาตเฉพาะบัญชีอีเมลของวิทยาลัย (@' + (CFG.ALLOWED_DOMAIN || 'bcn.ac.th') + ') เท่านั้น';
    } else if (/JWT|token is expired|invalid claim/i.test(msg)) {
      msg = 'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่';
    } else if (/Failed to fetch|NetworkError/i.test(msg)) {
      msg = 'ติดต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจการเชื่อมต่ออินเทอร์เน็ต';
    }
    var err = new Error(msg);
    err.code = code;
    return err;
  }

  return { sb: sb, signIn: signIn, signOut: signOut, getSession: getSession,
           whoami: whoami, touchLogin: touchLogin,
           onAuthChange: onAuthChange, toError: toError };
})();
