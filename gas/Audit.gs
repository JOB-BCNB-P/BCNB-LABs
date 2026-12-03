/**
 * Audit.gs — บันทึกประวัติการทำรายการ
 * BCNB-LABs
 *
 * audit_logs เป็นตารางแบบเพิ่มได้อย่างเดียว (append-only) บังคับด้วย trigger ในฐานข้อมูล
 * การเขียน log ต้องไม่ทำให้ธุรกรรมหลักล้มเหลว จึงจับ error ไว้เสมอ
 */

/**
 * @param {string|null} actorId   uuid ของผู้กระทำ
 * @param {string} actorEmail     อีเมลผู้กระทำ (สำเนาไว้เผื่อ profile ถูกลบ)
 * @param {string} action         เช่น booking.approve
 * @param {string} entityType     ชื่อตาราง/โมดูล
 * @param {string} entityId       id ของรายการ
 * @param {string} summary        สรุปสั้น ๆ ภาษาไทย
 * @param {Object} beforeData     ข้อมูลก่อนแก้ไข (ไม่บังคับ)
 * @param {Object} afterData      ข้อมูลหลังแก้ไข (ไม่บังคับ)
 */
function writeAudit_(actorId, actorEmail, action, entityType, entityId, summary, beforeData, afterData) {
  try {
    SB.insert('audit_logs', [{
      actor_id: actorId || null,
      actor_email: actorEmail || null,
      action: action,
      entity_type: entityType || null,
      entity_id: entityId ? String(entityId) : null,
      summary: summary || null,
      before_data: scrub_(beforeData),
      after_data: scrub_(afterData),
      user_agent: 'gas-webapp'
    }], false);
  } catch (e) {
    // ห้ามทำให้ธุรกรรมหลักล้มเพราะเขียน log ไม่ได้ แต่ต้องเห็นใน Execution log
    console.error('writeAudit failed: ' + e);
  }
}

/** ตัดฟิลด์อ่อนไหวออกก่อนบันทึกลง log */
var AUDIT_SENSITIVE_KEYS = ['token', 'token_hash', 'password', 'service_role',
                            'apikey', 'authorization', 'secret', 'key'];

function scrub_(obj) {
  if (!obj || typeof obj !== 'object') return obj || null;
  var out = {};
  Object.keys(obj).forEach(function (k) {
    var lower = k.toLowerCase();
    var sensitive = AUDIT_SENSITIVE_KEYS.some(function (s) { return lower.indexOf(s) >= 0; });
    out[k] = sensitive ? '[REDACTED]' : obj[k];
  });
  return out;
}

/** ตัวช่วยที่ใช้บ่อย — เรียกจากโมดูลต่าง ๆ โดยส่ง user context มาตรง ๆ */
function audit_(user, action, entityType, entityId, summary, beforeData, afterData) {
  writeAudit_(user ? user.id : null, user ? user.email : null,
              action, entityType, entityId, summary, beforeData, afterData);
}
