/**
 * Utils.gs — ฟังก์ชันอรรถประโยชน์: รูปแบบ Response, Validation, วันที่/เวลา
 * BCNB-LABs
 */

/* ===========================================================================
 * 1) รูปแบบ Response มาตรฐาน  { success, data, message, errorCode }
 * ======================================================================== */

function ok(data, message) {
  return { success: true, data: (data === undefined ? null : data), message: message || '', errorCode: null };
}

function fail(message, errorCode, data) {
  return { success: false, data: (data === undefined ? null : data),
           message: message || 'เกิดข้อผิดพลาด', errorCode: errorCode || 'ERROR' };
}

/**
 * ครอบการทำงานของทุก API เพื่อไม่ให้ Stack trace หรือ Secret หลุดไปฝั่ง Browser
 * @param {string} apiName ชื่อ API สำหรับบันทึก log ฝั่งเซิร์ฟเวอร์
 * @param {function} fn ฟังก์ชันที่คืนค่า response object
 */
function guard(apiName, fn) {
  try {
    return fn();
  } catch (e) {
    var msg = (e && e.message) ? String(e.message) : String(e);

    // บันทึก log ฝั่งเซิร์ฟเวอร์เท่านั้น (ไม่ส่งรายละเอียดกลับผู้ใช้)
    console.error('[' + apiName + '] ' + msg + (e && e.stack ? '\n' + e.stack : ''));

    if (msg.indexOf('CONFIG_MISSING:') === 0) {
      return fail('ระบบยังตั้งค่าไม่ครบ กรุณาติดต่อผู้ดูแลระบบ', 'CONFIG_MISSING');
    }
    if (msg.indexOf('AUTH_') === 0)   return fail(authMessage(msg), msg);
    if (msg.indexOf('FORBIDDEN') === 0) return fail('ท่านไม่มีสิทธิ์ดำเนินการนี้', 'FORBIDDEN');
    if (msg.indexOf('VALIDATION:') === 0) return fail(msg.substring(11), 'VALIDATION');
    if (msg.indexOf('DB:') === 0)     return fail(msg.substring(3), 'DB_ERROR');

    return fail('ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง หากยังพบปัญหาโปรดแจ้งผู้ดูแลระบบ', 'INTERNAL');
  }
}

function authMessage(code) {
  var m = {
    AUTH_NO_IDENTITY: 'ไม่สามารถยืนยันตัวตนได้ กรุณาเปิดระบบด้วยบัญชีของวิทยาลัย',
    AUTH_BAD_DOMAIN:  'อนุญาตเฉพาะบัญชีอีเมลของวิทยาลัยเท่านั้น',
    AUTH_NO_PROFILE:  'ยังไม่มีบัญชีผู้ใช้ในระบบ กรุณาติดต่อผู้ดูแลระบบเพื่อเปิดสิทธิ์',
    AUTH_PENDING:     'บัญชีของท่านรอการอนุมัติจากผู้ดูแลระบบ',
    AUTH_SUSPENDED:   'บัญชีของท่านถูกระงับการใช้งาน',
    AUTH_NO_SESSION:  'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่',
    AUTH_SESSION_EXPIRED: 'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่'
  };
  return m[code] || 'ไม่สามารถยืนยันตัวตนได้';
}

/* ===========================================================================
 * 2) Validation
 * ======================================================================== */

function vRequired(value, label) {
  if (value === null || value === undefined || String(value).trim() === '') {
    throw new Error('VALIDATION:กรุณากรอก' + label);
  }
  return String(value).trim();
}

function vString(value, label, maxLen) {
  var s = (value === null || value === undefined) ? '' : String(value).trim();
  if (maxLen && s.length > maxLen) {
    throw new Error('VALIDATION:' + label + 'ยาวเกิน ' + maxLen + ' ตัวอักษร');
  }
  return s;
}

function vInt(value, label, min, max) {
  if (value === null || value === undefined || value === '') return null;
  var n = parseInt(value, 10);
  if (isNaN(n)) throw new Error('VALIDATION:' + label + 'ต้องเป็นตัวเลข');
  if (min !== undefined && n < min) throw new Error('VALIDATION:' + label + 'ต้องไม่น้อยกว่า ' + min);
  if (max !== undefined && n > max) throw new Error('VALIDATION:' + label + 'ต้องไม่เกิน ' + max);
  return n;
}

function vUuid(value, label) {
  var s = String(value || '').trim();
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(s)) {
    throw new Error('VALIDATION:' + label + 'ไม่ถูกต้อง');
  }
  return s;
}

function vUuidOrNull(value, label) {
  if (!value) return null;
  return vUuid(value, label);
}

function vIsoDateTime(value, label) {
  var s = String(value || '').trim();
  var d = new Date(s);
  if (!s || isNaN(d.getTime())) throw new Error('VALIDATION:' + label + 'ไม่ถูกต้อง');
  return d.toISOString();
}

function vEnum(value, label, allowed) {
  var s = String(value || '').trim();
  if (allowed.indexOf(s) < 0) throw new Error('VALIDATION:' + label + 'ไม่ถูกต้อง');
  return s;
}

function vEmail(value, label) {
  var s = String(value || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new Error('VALIDATION:' + label + 'ไม่ถูกต้อง');
  return s;
}

/* ===========================================================================
 * 3) วันที่และเวลา  (เก็บ UTC / แสดง Asia/Bangkok + พ.ศ.)
 * ======================================================================== */

var TH_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
                 'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
var TH_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.',
                       'ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

/** แปลง ISO/Date -> ข้อความวันที่ไทย พ.ศ. (เช่น 3 ธันวาคม 2569) */
function thaiDate(value, useShort) {
  if (!value) return '';
  var tz = CFG.timezone();
  var d  = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return '';
  var day   = parseInt(Utilities.formatDate(d, tz, 'd'), 10);
  var mon   = parseInt(Utilities.formatDate(d, tz, 'M'), 10) - 1;
  var yearB = parseInt(Utilities.formatDate(d, tz, 'yyyy'), 10) + 543;
  return day + ' ' + (useShort ? TH_MONTHS_SHORT[mon] : TH_MONTHS[mon]) + ' ' + yearB;
}

/** เวลาแบบ 24 ชั่วโมง เช่น 09:30 น. */
function thaiTime(value) {
  if (!value) return '';
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return '';
  return Utilities.formatDate(d, CFG.timezone(), 'HH:mm') + ' น.';
}

function thaiDateTime(value, useShort) {
  if (!value) return '';
  return thaiDate(value, useShort) + ' ' + thaiTime(value);
}

/**
 * ขอบเขตของวันตามเวลาไทย -> ISO UTC
 * @param {string} ymd รูปแบบ 'YYYY-MM-DD' (ค.ศ.)
 * @return {{start:string,end:string}}
 */
function thaiDayRange(ymd) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) throw new Error('VALIDATION:รูปแบบวันที่ไม่ถูกต้อง');
  // Asia/Bangkok = UTC+7 คงที่ ไม่มี DST
  var start = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 0, 0, 0) - 7 * 3600 * 1000);
  var end   = new Date(start.getTime() + 24 * 3600 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

/** รวมวันที่ (YYYY-MM-DD) + เวลา (HH:mm) ตามเวลาไทย -> ISO UTC */
function thaiToIso(ymd, hm) {
  var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  var t = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
  if (!d) throw new Error('VALIDATION:รูปแบบวันที่ไม่ถูกต้อง');
  if (!t) throw new Error('VALIDATION:รูปแบบเวลาไม่ถูกต้อง');
  var ms = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], 0) - 7 * 3600 * 1000;
  return new Date(ms).toISOString();
}

/* ===========================================================================
 * 4) อื่น ๆ
 * ======================================================================== */

/** สุ่ม token ที่คาดเดาไม่ได้ สำหรับ session ของแอป */
function randomToken() {
  var bytes = [];
  for (var i = 0; i < 32; i++) bytes.push(Math.floor(Math.random() * 256));
  // ผสมกับ UUID ของ Apps Script เพื่อเพิ่ม entropy
  var raw = Utilities.getUuid() + ':' + bytes.join('') + ':' + new Date().getTime();
  return Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw)
  ).replace(/=+$/, '');
}

function sha256Hex(str) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str), Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

/** คัดเฉพาะคีย์ที่อนุญาต ป้องกันการส่งข้อมูลเกินจำเป็นกลับ Browser */
function pick(obj, keys) {
  var out = {};
  if (!obj) return out;
  keys.forEach(function (k) { if (obj[k] !== undefined) out[k] = obj[k]; });
  return out;
}

/** แปลงข้อความให้ปลอดภัยสำหรับใส่ใน CSV */
function csvCell(v) {
  if (v === null || v === undefined) return '';
  var s = String(v);
  // ป้องกัน CSV/Formula injection ใน Excel และ Google Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function logDebug() {
  if (!CFG.debug()) return;
  console.log(Array.prototype.slice.call(arguments).join(' '));
}
