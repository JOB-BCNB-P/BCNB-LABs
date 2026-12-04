/* =============================================================
   sb.js — ชั้นเชื่อมต่อ Supabase REST / RPC ฝั่งหน้าเว็บ
   แปลงมาจาก gas/Supabase.gs โดยคงชื่อและรูปแบบพารามิเตอร์เดิมไว้
   เพื่อให้ตรรกะในไฟล์โดเมนย้ายมาได้โดยแก้น้อยที่สุด
   -------------------------------------------------------------
   สิ่งที่ต่างจากฉบับเดิม และเหตุผล

   1. ทุกฟังก์ชันคืนค่าเป็น Promise  (ฉบับ Apps Script ทำงานแบบ synchronous)
      ตรรกะโดเมนจึงต้องใช้ async/await

   2. header เปลี่ยนจาก service_role เป็น
         apikey:        publishable key  (เปิดเผยได้ ไม่มีสิทธิ์ในตัวเอง)
         Authorization: Bearer <JWT ของผู้ล็อกอิน>
      หมายความว่าทุกคำขอจากไฟล์นี้ถูก RLS บังคับ และผู้ใช้เห็นเฉพาะ
      แถวที่ policy อนุญาต  ต่างจากเดิมที่เซิร์ฟเวอร์เห็นทุกแถว
      แล้วค่อยกรองเองในโค้ด

   3. ไม่มี SB.insert/SB.update สำหรับตารางธุรกรรม
      เพราะสิทธิ์ระดับตารางถูกถอนไปแล้ว การเขียนต้องผ่าน SB.rpc('api_*')
      ถ้าเรียกผิดทาง จะได้ 42501 ซึ่งแปลเป็น "ท่านไม่มีสิทธิ์ดำเนินการนี้"
   ============================================================= */
var SB = (function () {
  var CFG = window.LABS_CONFIG || {};

  function baseUrl() {
    if (!CFG.SUPABASE_URL || CFG.SUPABASE_URL.indexOf('PROJECT_REF') >= 0) {
      throw new Error('DB:ยังไม่ได้ตั้งค่า SUPABASE_URL ใน js/config.js');
    }
    return CFG.SUPABASE_URL.replace(/\/+$/, '');
  }

  async function authHeaders(extra) {
    var session = await AUTH.getSession();
    var h = {
      'apikey': CFG.SUPABASE_KEY,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    };
    // ยังไม่ล็อกอินก็ส่งได้ แต่ RLS จะไม่คืนแถวใด ๆ (anon ไม่มี policy)
    if (session && session.access_token) h['Authorization'] = 'Bearer ' + session.access_token;
    if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    return h;
  }

  /** แปลง error ของ PostgREST/Postgres เป็นข้อความไทยที่ไม่เปิดเผยรายละเอียดภายใน */
  function translateError(status, body) {
    var code = (body && body.code) || '';
    var msg  = (body && (body.message || body.msg)) || '';

    // ข้อความที่ api_*/fn_* ของเราตั้งใจส่งกลับ ใช้แสดงต่อผู้ใช้ได้โดยตรง
    if (code === '22000' || code === 'P0001') return 'DB:' + (msg || 'ข้อมูลไม่ถูกต้อง');
    if (code === '42501') return 'FORBIDDEN';

    if (code === '23505') return 'DB:ข้อมูลซ้ำกับที่มีอยู่แล้วในระบบ';
    if (code === '23503') return 'DB:ข้อมูลอ้างอิงไม่ถูกต้อง หรือมีรายการที่เกี่ยวข้องอยู่';
    if (code === '23514') return 'DB:ข้อมูลไม่ผ่านเงื่อนไขความถูกต้องของระบบ';
    if (code === '23P01') return 'DB:ช่วงเวลาที่เลือกทับซ้อนกับรายการที่อนุมัติแล้ว';
    if (code === '42883') return 'DB:ไม่พบฟังก์ชันที่เรียก กรุณาตรวจว่ารัน BCNB_LABs_security.sql แล้ว';

    if (status === 401) return 'DB:หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่';
    if (status === 403) return 'FORBIDDEN';
    if (status === 404) return 'DB:ไม่พบปลายทางที่เรียก กรุณาตรวจสอบว่ารัน SQL ครบแล้ว';

    console.error('Supabase error ' + status + ' code=' + code + ' msg=' + msg);
    return 'DB:ไม่สามารถติดต่อฐานข้อมูลได้ในขณะนี้';
  }

  async function request(method, path, payload, extraHeaders) {
    var opt = { method: method.toUpperCase(), headers: await authHeaders(extraHeaders) };
    if (payload !== undefined && payload !== null) opt.body = JSON.stringify(payload);

    // ลองใหม่ได้เฉพาะ GET เพื่อไม่ให้เกิดรายการซ้ำ
    var retries = (opt.method === 'GET') ? 2 : 0;
    var res = null, lastErr = null;

    for (var attempt = 0; attempt <= retries; attempt++) {
      try { res = await fetch(baseUrl() + path, opt); lastErr = null; break; }
      catch (e) {
        lastErr = e;
        if (attempt < retries) await new Promise(function (r) { setTimeout(r, 400 * (attempt + 1)); });
      }
    }
    if (lastErr) {
      console.error('fetch failed: ' + lastErr);
      throw new Error('DB:ไม่สามารถติดต่อฐานข้อมูลได้ กรุณาลองใหม่อีกครั้ง');
    }

    var text = await res.text();
    var body = null;
    if (text) { try { body = JSON.parse(text); } catch (e) { body = text; } }

    if (!res.ok) throw new Error(translateError(res.status, (body && typeof body === 'object') ? body : {}));
    return body;
  }

  return {
    /**
     * SELECT ผ่าน PostgREST
     * @param {string} table
     * @param {Object} q { select, filters:[[col,op,val]], order, limit, offset, single, count }
     */
    select: async function (table, q) {
      q = q || {};
      var parts = ['select=' + encodeURIComponent(q.select || '*')];
      (q.filters || []).forEach(function (f) {
        parts.push(encodeURIComponent(f[0]) + '=' + encodeURIComponent(f[1] + '.' + f[2]));
      });
      if (q.order)  parts.push('order='  + encodeURIComponent(q.order));
      if (q.limit)  parts.push('limit='  + encodeURIComponent(q.limit));
      if (q.offset) parts.push('offset=' + encodeURIComponent(q.offset));

      var extra = {};
      if (q.count) extra['Prefer'] = 'count=' + q.count;

      var out = await request('get', '/rest/v1/' + table + '?' + parts.join('&'), null, extra);
      if (q.single) return (out && out.length) ? out[0] : null;
      return out || [];
    },

    insert: function (table, rows, returnRepresentation) {
      return request('post', '/rest/v1/' + table, rows,
        { 'Prefer': returnRepresentation === false ? 'return=minimal' : 'return=representation' });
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

    /** DELETE ผ่าน PostgREST — ต้องระบุเงื่อนไขเสมอ */
    delete: function (table, filters) {
      var parts = [];
      (filters || []).forEach(function (f) {
        parts.push(encodeURIComponent(f[0]) + '=' + encodeURIComponent(f[1] + '.' + f[2]));
      });
      // กันพลาดร้ายแรง: DELETE ไม่มีเงื่อนไขใน PostgREST ลบทั้งตาราง
      if (!parts.length) throw new Error('DB:การลบข้อมูลต้องระบุเงื่อนไข');
      return request('delete', '/rest/v1/' + table + '?' + parts.join('&'), null,
                     { 'Prefer': 'return=representation' });
    },

    /** เรียกฟังก์ชันในฐานข้อมูล — ใช้กับทุกธุรกรรมสำคัญ (ชื่อต้องขึ้นต้น api_) */
    rpc: function (fn, args) {
      return request('post', '/rest/v1/rpc/' + encodeURIComponent(fn), args || {});
    },

    /** ตรวจการเชื่อมต่อ ใช้ในหน้าตั้งค่าระบบ */
    ping: async function () {
      try { await SB.select('system_settings', { select: 'key', limit: 1 }); return true; }
      catch (e) { return false; }
    }
  };
})();
