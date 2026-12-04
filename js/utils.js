/* =============================================================
   utils.js — ตัวตรวจค่า และวันที่แบบไทย (พ.ศ. / Asia/Bangkok)
   แปลงมาจาก gas/Utils.gs
   -------------------------------------------------------------
   สิ่งที่ตัดออกจากฉบับเดิม
     randomToken / sha256Hex  — Supabase Auth ออก JWT ให้แล้ว
     guard / ok / fail        — ย้ายไปอยู่ใน api.js
   สิ่งที่เปลี่ยน
     Utilities.formatDate -> Intl.DateTimeFormat โดยตรึง timeZone
   -------------------------------------------------------------
   หมายเหตุ: การตรวจค่าในไฟล์นี้เป็นเพียงการช่วยผู้ใช้กรอกให้ถูก
   ไม่ใช่มาตรการความปลอดภัย เพราะทำงานในเครื่องผู้ใช้และแก้ไขได้
   ด่านจริงคือ CHECK constraint, RLS และฟังก์ชัน api_* ในฐานข้อมูล
   ============================================================= */
var TZ = (window.LABS_CONFIG && window.LABS_CONFIG.TIMEZONE) || 'Asia/Bangkok';

function vRequired(value, label) {
  if (value === null || value === undefined || String(value).trim() === '') {
    throw new Error('VALIDATION:กรุณากรอก' + label);
  }
  return String(value).trim();
}
function vString(value, label, maxLen) {
  var s = (value === null || value === undefined) ? '' : String(value).trim();
  if (maxLen && s.length > maxLen) throw new Error('VALIDATION:' + label + 'ยาวเกิน ' + maxLen + ' ตัวอักษร');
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
function vUuidOrNull(value, label) { return value ? vUuid(value, label) : null; }
function vIsoDateTime(value, label) {
  var s = String(value || '').trim(); var d = new Date(s);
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

var TH_MONTHS = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน',
                 'กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
var TH_MONTHS_SHORT = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.',
                       'ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];

/** แยกส่วนของวันเวลาตามเขตเวลาไทย โดยไม่พึ่งเขตเวลาของเครื่องผู้ใช้ */
function thaiParts(value) {
  var d = (value instanceof Date) ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  var p = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(d).forEach(function (x) { if (x.type !== 'literal') p[x.type] = x.value; });
  // en-GB คืนค่า 24 สำหรับเที่ยงคืน
  if (p.hour === '24') p.hour = '00';
  return { y: +p.year, m: +p.month, d: +p.day, hh: p.hour, mm: p.minute };
}

/** 4 ธันวาคม 2569 */
function thaiDate(value, useShort) {
  if (!value) return '';
  var p = thaiParts(value); if (!p) return '';
  var names = useShort ? TH_MONTHS_SHORT : TH_MONTHS;
  return p.d + ' ' + names[p.m - 1] + ' ' + (p.y + 543);
}
/** 09:30 น. */
function thaiTime(value) {
  if (!value) return '';
  var p = thaiParts(value); if (!p) return '';
  return p.hh + ':' + p.mm + ' น.';
}
/** 09:30 (ไม่มีคำว่า น. ใช้ในปฏิทินและตาราง) */
function thaiClock(value) {
  if (!value) return '';
  var p = thaiParts(value); if (!p) return '';
  return p.hh + ':' + p.mm;
}
function thaiDateTime(value, useShort) {
  if (!value) return '';
  return thaiDate(value, useShort) + ' ' + thaiTime(value);
}
/** YYYY-MM-DD ตามเวลาไทย (ค.ศ. ใช้กับ input type=date) */
function thaiYmd(value) {
  var p = thaiParts(value || new Date()); if (!p) return '';
  return p.y + '-' + String(p.m).padStart(2, '0') + '-' + String(p.d).padStart(2, '0');
}
/** ปี พ.ศ. */
function thaiYear(value) {
  var p = thaiParts(value || new Date());
  return p ? p.y + 543 : null;
}

/* Asia/Bangkok = UTC+7 คงที่ ไม่มี DST จึงคำนวณตรงได้ */
function thaiDayRange(ymd) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  if (!m) throw new Error('VALIDATION:รูปแบบวันที่ไม่ถูกต้อง');
  var start = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 0, 0, 0) - 7 * 3600 * 1000);
  var end   = new Date(start.getTime() + 24 * 3600 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}
function thaiToIso(ymd, hm) {
  var d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || '').trim());
  var t = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '').trim());
  if (!d) throw new Error('VALIDATION:รูปแบบวันที่ไม่ถูกต้อง');
  if (!t) throw new Error('VALIDATION:รูปแบบเวลาไม่ถูกต้อง');
  return new Date(Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2], 0) - 7 * 3600 * 1000).toISOString();
}

function pick(obj, keys) {
  var out = {}; if (!obj) return out;
  keys.forEach(function (k) { if (obj[k] !== undefined) out[k] = obj[k]; });
  return out;
}
/** กัน CSV/Formula injection ใน Excel และ Google Sheets */
function csvCell(v) {
  if (v === null || v === undefined) return '';
  var s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
