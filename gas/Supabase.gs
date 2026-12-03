/**
 * Supabase.gs — ชั้นเชื่อมต่อ Supabase REST / RPC
 * BCNB-LABs
 *
 * ข้อกำหนดด้านความปลอดภัย
 *  - service_role key อ่านจาก Script Properties เท่านั้น และไม่ถูกส่งออกไปฝั่ง Browser
 *  - ห้าม log ค่า key หรือ header Authorization ลง Execution log
 *  - ทุกค่าที่มาจากผู้ใช้ต้องส่งผ่าน parameter ของ RPC หรือ encodeURIComponent
 *    ไม่มีการต่อ SQL string ที่ใดเลยในไฟล์นี้
 */

var SB = (function () {

  function headers(extra) {
    var h = {
      'apikey': CFG.serviceKey(),
      'Authorization': 'Bearer ' + CFG.serviceKey(),
      'Content-Type': 'application/json'
    };
    if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    return h;
  }

  /** แปลง error ของ PostgREST/Postgres เป็นข้อความภาษาไทยที่ปลอดภัย */
  function translateError(status, bodyText) {
    var body = {};
    try { body = JSON.parse(bodyText) || {}; } catch (e) { /* ไม่ใช่ JSON */ }

    var code = body.code || '';
    var msg  = body.message || '';

    // ข้อความที่ RPC ของเราตั้งใจส่งกลับ (ERRCODE 22000 / 42501) ใช้ได้โดยตรง
    if (code === '22000' || code === 'P0001') return 'DB:' + (msg || 'ข้อมูลไม่ถูกต้อง');
    if (code === '42501') return 'FORBIDDEN';

    if (code === '23505') return 'DB:ข้อมูลซ้ำกับที่มีอยู่แล้วในระบบ';
    if (code === '23503') return 'DB:ข้อมูลอ้างอิงไม่ถูกต้อง หรือมีรายการที่เกี่ยวข้องอยู่';
    if (code === '23514') return 'DB:ข้อมูลไม่ผ่านเงื่อนไขความถูกต้องของระบบ';
    if (code === '23P01') return 'DB:ช่วงเวลาที่เลือกทับซ้อนกับรายการที่อนุมัติแล้ว';

    if (status === 401 || status === 403) return 'DB:ระบบไม่ได้รับอนุญาตให้เข้าถึงฐานข้อมูล กรุณาตรวจสอบการตั้งค่า';
    if (status === 404) return 'DB:ไม่พบปลายทางที่เรียก กรุณาตรวจสอบว่ารัน SQL ครบแล้ว';

    // ไม่เปิดเผยรายละเอียดภายในแก่ผู้ใช้ แต่บันทึกไว้ฝั่งเซิร์ฟเวอร์
    console.error('Supabase error ' + status + ' code=' + code + ' msg=' + msg);
    return 'DB:ไม่สามารถติดต่อฐานข้อมูลได้ในขณะนี้';
  }

  function request(method, path, payload, extraHeaders) {
    var url = CFG.supabaseUrl() + path;
    var opt = {
      method: method,
      headers: headers(extraHeaders),
      muteHttpExceptions: true,
      followRedirects: false,
      validateHttpsCertificates: true
    };
    if (payload !== undefined && payload !== null) opt.payload = JSON.stringify(payload);

    var res, lastErr = null;
    // ลองใหม่ได้เฉพาะคำสั่งที่ไม่เปลี่ยนแปลงข้อมูล เพื่อไม่ให้เกิดรายการซ้ำ
    var retries = (method === 'get') ? 2 : 0;

    for (var attempt = 0; attempt <= retries; attempt++) {
      try {
        res = UrlFetchApp.fetch(url, opt);
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        if (attempt < retries) Utilities.sleep(400 * (attempt + 1));
      }
    }
    if (lastErr) {
      console.error('UrlFetch failed: ' + lastErr);
      throw new Error('DB:ไม่สามารถติดต่อฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง');
    }

    var status = res.getResponseCode();
    var text   = res.getContentText();

    if (status >= 400) throw new Error(translateError(status, text));
    if (!text) return null;

    try { return JSON.parse(text); }
    catch (e) { return text; }
  }

  return {
    /**
     * SELECT ผ่าน PostgREST
     * @param {string} table ชื่อตาราง
     * @param {Object} q { select, filters:[[col,op,val]], order, limit, offset, single }
     */
    select: function (table, q) {
      q = q || {};
      var parts = [];
      parts.push('select=' + encodeURIComponent(q.select || '*'));

      (q.filters || []).forEach(function (f) {
        var col = f[0], op = f[1], val = f[2];
        parts.push(encodeURIComponent(col) + '=' + encodeURIComponent(op + '.' + val));
      });

      if (q.order)  parts.push('order='  + encodeURIComponent(q.order));
      if (q.limit)  parts.push('limit='  + encodeURIComponent(q.limit));
      if (q.offset) parts.push('offset=' + encodeURIComponent(q.offset));

      var extra = {};
      if (q.count) extra['Prefer'] = 'count=' + q.count;

      var out = request('get', '/rest/v1/' + table + '?' + parts.join('&'), null, extra);
      if (q.single) return (out && out.length) ? out[0] : null;
      return out || [];
    },

    insert: function (table, rows, returnRepresentation) {
      var extra = { 'Prefer': returnRepresentation === false ? 'return=minimal' : 'return=representation' };
      return request('post', '/rest/v1/' + table, rows, extra);
    },

    update: function (table, filters, patch) {
      var parts = [];
      (filters || []).forEach(function (f) {
        parts.push(encodeURIComponent(f[0]) + '=' + encodeURIComponent(f[1] + '.' + f[2]));
      });
      if (!parts.length) throw new Error('DB:การแก้ไขข้อมูลต้องระบุเงื่อนไข');
      return request('patch', '/rest/v1/' + table + '?' + parts.join('&'), patch,
                     { 'Prefer': 'return=representation' });
    },

    /** เรียก Database Function (RPC) — ใช้กับทุกธุรกรรมสำคัญ */
    rpc: function (fn, args) {
      return request('post', '/rest/v1/rpc/' + encodeURIComponent(fn), args || {});
    },

    /** ตรวจสุขภาพการเชื่อมต่อ ใช้ในหน้าตั้งค่าระบบ */
    ping: function () {
      try {
        SB.select('system_settings', { select: 'key', limit: 1 });
        return true;
      } catch (e) {
        return false;
      }
    }
  };
})();
