/**
 * Auth.gs — การยืนยันตัวตนและ Session ของแอป
 * BCNB-LABs
 *
 * ---------------------------------------------------------------------------
 * วิธีที่ระบบนี้ใช้ และข้อจำกัดที่ต้องเข้าใจ
 * ---------------------------------------------------------------------------
 * ระบบใช้ Session.getActiveUser().getEmail() ของ Google Apps Script
 * ซึ่งจะได้อีเมลจริงของผู้ใช้ก็ต่อเมื่อ Deploy ด้วยการตั้งค่าดังนี้เท่านั้น
 *
 *     Execute as     : User accessing the web app
 *     Who has access : Anyone within <โดเมนของวิทยาลัย>
 *
 * ด้วยการตั้งค่านี้ Google เป็นผู้ยืนยันตัวตนให้ก่อนที่โค้ดจะเริ่มทำงาน
 * ผู้ใช้ไม่สามารถกรอกอีเมลเองแล้วเข้าระบบได้
 *
 * ถ้า Deploy เป็น "Execute as: Me" ร่วมกับ "Anyone"  getActiveUser() จะคืนค่าว่าง
 * ระบบจะปฏิเสธการเข้าถึงทั้งหมด ซึ่งเป็นพฤติกรรมที่ตั้งใจ (fail closed)
 * โปรดทดสอบด้วยบัญชีจริงก่อนเปิดใช้งาน (ดู GAS_SETUP_GUIDE.md ข้อ 5)
 *
 * ระบบไม่ได้ใช้ Google Identity Services / ID Token เพราะยังไม่มี OAuth Client ID
 * หากภายหลังได้ Client ID จาก Google Cloud สามารถเพิ่มการตรวจ ID Token
 * ในฟังก์ชัน resolveGoogleEmail_() ได้โดยไม่กระทบส่วนอื่น
 * ---------------------------------------------------------------------------
 */

var SESSION_CACHE_PREFIX = 'bcnb_sess_';

/**
 * ดึงอีเมลผู้ใช้จาก Google — จุดเดียวที่ระบบเชื่อถือเรื่องตัวตน
 * @return {string} อีเมลตัวพิมพ์เล็ก
 * @throws AUTH_NO_IDENTITY ถ้ายืนยันตัวตนไม่ได้
 */
function resolveGoogleEmail_() {
  var email = '';
  try {
    email = Session.getActiveUser().getEmail() || '';
  } catch (e) {
    email = '';
  }

  // ตั้งใจไม่ fallback ไป getEffectiveUser() เพราะเมื่อ Deploy แบบ "Execute as: Me"
  // ค่านั้นคืออีเมลของ "เจ้าของสคริปต์" ไม่ใช่ผู้ใช้ที่กำลังเปิดหน้าเว็บ
  // การนำมาใช้จะทำให้ทุกคนเข้าระบบในฐานะเจ้าของสคริปต์ได้ ซึ่งเป็นช่องโหว่ร้ายแรง
  // เมื่อยืนยันตัวตนไม่ได้ ระบบจะปฏิเสธการเข้าถึงเสมอ (fail closed)
  if (!email) throw new Error('AUTH_NO_IDENTITY');

  return String(email).trim().toLowerCase();
}

/** ตรวจว่าอีเมลอยู่ในโดเมนที่อนุญาต */
function isAllowedDomain_(email) {
  var domains = CFG.allowedDomains();
  var at = String(email).lastIndexOf('@');
  if (at < 0) return false;
  var dom = String(email).substring(at + 1).toLowerCase();
  return domains.indexOf(dom) >= 0;
}

/**
 * ค้นหา profile ของผู้ใช้ พร้อมบทบาทและสิทธิ์
 * @return {Object} profile object
 */
function loadProfileByEmail_(email) {
  var rows = SB.select('profiles', {
    select: 'id,email,full_name,title_prefix,position,department,phone,status,is_student,student_code,advisor_id',
    filters: [['email', 'eq', email]],
    single: true
  });
  return rows;
}

/** สร้าง profile สถานะ pending เมื่อผู้ใช้โดเมนที่อนุญาตเข้าระบบครั้งแรก */
function autoCreateProfile_(email) {
  var enabled = true;
  try {
    var s = SB.select('system_settings', {
      select: 'value', filters: [['key', 'eq', 'auto_create_profile']], single: true
    });
    if (s && s.value === false) enabled = false;
  } catch (e) { /* ใช้ค่าเริ่มต้น */ }

  if (!enabled) return null;

  var created = SB.insert('profiles', [{
    email: email,
    full_name: email.split('@')[0],
    status: 'pending'
  }]);
  return (created && created.length) ? created[0] : null;
}

/**
 * เข้าสู่ระบบ: ยืนยันตัวตน -> ตรวจโดเมน -> ตรวจสถานะ -> ออก session token
 * @return {Object} { token, user }
 */
function doLogin_() {
  var email = resolveGoogleEmail_();

  if (!isAllowedDomain_(email)) {
    writeAudit_(null, email, 'auth.login_denied', 'auth', email, 'โดเมนไม่ได้รับอนุญาต');
    throw new Error('AUTH_BAD_DOMAIN');
  }

  var profile = loadProfileByEmail_(email);
  if (!profile) {
    profile = autoCreateProfile_(email);
    if (!profile) throw new Error('AUTH_NO_PROFILE');
    writeAudit_(profile.id, email, 'auth.profile_created', 'profiles', profile.id,
                'สร้างบัญชีอัตโนมัติ สถานะรออนุมัติ');
    throw new Error('AUTH_PENDING');
  }

  if (profile.status === 'pending')   throw new Error('AUTH_PENDING');
  if (profile.status === 'suspended') throw new Error('AUTH_SUSPENDED');
  if (profile.status !== 'active')    throw new Error('AUTH_NO_PROFILE');

  // นักศึกษาเข้าระบบได้เฉพาะเมื่อเปิดใช้งานนโยบายแล้ว
  if (profile.is_student && !isStudentLoginEnabled_()) {
    throw new Error('AUTH_SUSPENDED');
  }

  var token     = randomToken();
  var hours     = CFG.sessionHours();
  var expiresAt = new Date(Date.now() + hours * 3600 * 1000);

  SB.insert('app_sessions', [{
    user_id: profile.id,
    token_hash: sha256Hex(token),
    expires_at: expiresAt.toISOString(),
    user_agent: 'gas-webapp'
  }], false);

  SB.update('profiles', [['id', 'eq', profile.id]], { last_login_at: new Date().toISOString() });

  var ctx = buildUserContext_(profile);
  cacheSession_(token, ctx, expiresAt);

  writeAudit_(profile.id, email, 'auth.login', 'profiles', profile.id, 'เข้าสู่ระบบ');

  return { token: token, user: ctx, expiresAt: expiresAt.toISOString() };
}

function isStudentLoginEnabled_() {
  try {
    var s = SB.select('system_settings', {
      select: 'value', filters: [['key', 'eq', 'student_login_enabled']], single: true
    });
    return !!(s && s.value === true);
  } catch (e) { return false; }
}

/**
 * ประกอบข้อมูลผู้ใช้ + บทบาท + สิทธิ์ที่ใช้งานจริง
 * ส่งกลับ Browser ได้ เพราะไม่มีข้อมูลลับ
 */
function buildUserContext_(profile) {
  var roleRows = SB.select('user_roles', {
    select: 'role_id,roles(code,name_th)',
    filters: [['user_id', 'eq', profile.id]]
  });
  var roles = (roleRows || []).map(function (r) {
    return r.roles ? { code: r.roles.code, name: r.roles.name_th } : null;
  }).filter(Boolean);

  var roleIds = (roleRows || []).map(function (r) { return r.role_id; });

  var permSet = {};
  if (roleIds.length) {
    var rp = SB.select('role_permissions', {
      select: 'permissions(code)',
      filters: [['role_id', 'in', '(' + roleIds.join(',') + ')']]
    });
    (rp || []).forEach(function (x) { if (x.permissions) permSet[x.permissions.code] = true; });
  }

  // สิทธิ์รายบุคคล: allow เพิ่ม / deny ตัดออก (deny ชนะเสมอ)
  var up = SB.select('user_permissions', {
    select: 'effect,permissions(code)',
    filters: [['user_id', 'eq', profile.id]]
  });
  (up || []).forEach(function (x) {
    if (!x.permissions) return;
    if (x.effect === 'allow') permSet[x.permissions.code] = true;
    else delete permSet[x.permissions.code];
  });

  return {
    id: profile.id,
    email: profile.email,
    fullName: profile.full_name,
    titlePrefix: profile.title_prefix || '',
    position: profile.position || '',
    department: profile.department || '',
    isStudent: !!profile.is_student,
    studentCode: profile.student_code || '',
    advisorId: profile.advisor_id || null,
    roles: roles,
    roleCodes: roles.map(function (r) { return r.code; }),
    isAdmin: roles.some(function (r) { return r.code === 'admin'; }),
    permissions: Object.keys(permSet).sort()
  };
}

/* --------------------------- Session cache --------------------------- */

function cacheSession_(token, ctx, expiresAt) {
  try {
    var secs = Math.min(21600, Math.max(60,
      Math.floor((expiresAt.getTime() - Date.now()) / 1000)));
    CacheService.getUserCache().put(SESSION_CACHE_PREFIX + sha256Hex(token),
                                    JSON.stringify(ctx), secs);
  } catch (e) { /* cache ใช้ไม่ได้ก็ยังทำงานต่อได้ */ }
}

function readSessionCache_(token) {
  try {
    var raw = CacheService.getUserCache().get(SESSION_CACHE_PREFIX + sha256Hex(token));
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

function clearSessionCache_(token) {
  try { CacheService.getUserCache().remove(SESSION_CACHE_PREFIX + sha256Hex(token)); } catch (e) {}
}

/**
 * ตรวจสอบ session ของทุก API
 * ตรวจสองชั้นเสมอ: (1) Google ยังยืนยันตัวตนเป็นคนเดิม (2) token ของแอปยังไม่หมดอายุ/ถูกเพิกถอน
 * @param {string} token
 * @return {Object} user context
 */
function requireSession_(token) {
  if (!token) throw new Error('AUTH_NO_SESSION');

  // ชั้นที่ 1 — ตัวตนจาก Google (กันการนำ token ไปใช้ข้ามบัญชี)
  var email = resolveGoogleEmail_();
  if (!isAllowedDomain_(email)) throw new Error('AUTH_BAD_DOMAIN');

  // ชั้นที่ 2 — token ของแอป
  var ctx = readSessionCache_(token);
  if (ctx) {
    if (ctx.email !== email) { clearSessionCache_(token); throw new Error('AUTH_NO_SESSION'); }
    return ctx;
  }

  var row = SB.select('app_sessions', {
    select: 'id,user_id,expires_at,revoked_at',
    filters: [['token_hash', 'eq', sha256Hex(token)]],
    single: true
  });
  if (!row) throw new Error('AUTH_NO_SESSION');
  if (row.revoked_at) throw new Error('AUTH_NO_SESSION');
  if (new Date(row.expires_at).getTime() < Date.now()) throw new Error('AUTH_SESSION_EXPIRED');

  var profile = SB.select('profiles', {
    select: 'id,email,full_name,title_prefix,position,department,status,is_student,student_code,advisor_id',
    filters: [['id', 'eq', row.user_id]],
    single: true
  });
  if (!profile) throw new Error('AUTH_NO_PROFILE');
  if (profile.status !== 'active') throw new Error('AUTH_SUSPENDED');
  if (profile.email !== email) throw new Error('AUTH_NO_SESSION');

  var built = buildUserContext_(profile);
  cacheSession_(token, built, new Date(row.expires_at));
  SB.update('app_sessions', [['id', 'eq', row.id]], { last_seen_at: new Date().toISOString() });
  return built;
}

/** ออกจากระบบ: เพิกถอน session ของแอป (ไม่ได้ออกจากบัญชี Google) */
function doLogout_(token) {
  if (!token) return true;
  try {
    SB.update('app_sessions', [['token_hash', 'eq', sha256Hex(token)]],
              { revoked_at: new Date().toISOString() });
  } catch (e) { console.error('logout update failed: ' + e); }
  clearSessionCache_(token);
  return true;
}
