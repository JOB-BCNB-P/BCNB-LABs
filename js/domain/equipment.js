/* =============================================================
   domain/equipment.js — ทะเบียนอุปกรณ์ และการนำเข้าข้อมูลจาก CSV
   แปลงมาจาก gas/Equipment.gs
   -------------------------------------------------------------
   ข้อมูลอุปกรณ์ตั้งต้นนำเข้าด้วย CSV เพราะ SMS Academic ยังไม่มี API

   เปลี่ยนจากฉบับเดิม
     * async ทั้งหมด และ user.id -> myId()
     * ตัด audit_() ออก เพราะ trigger trg_lab_audit บันทึกให้ที่ฐานข้อมูล
       ทั้งการเพิ่ม แก้ไข และลบ พร้อม before_data/after_data ข้ามไม่ได้

   ข้อจำกัดที่ต้องทราบ และยังไม่ได้แก้
     การปรับ qty_total ในฟังก์ชัน Equipment_save และการนำเข้า CSV
     ใช้วิธีอ่านค่าเดิมแล้วคำนวณค่าใหม่ในเครื่องผู้ใช้ (read-modify-write)
     ถ้าเจ้าหน้าที่สองคนแก้จำนวนอุปกรณ์ชิ้นเดียวกันพร้อมกัน ยอดคงเหลืออาจคลาด
     ฉบับ Apps Script มีปัญหานี้เหมือนกัน และยังไม่ร้ายแรงเท่าการจ่าย-รับคืน
     ซึ่งทำใน api_issue_equipment/api_return_equipment ที่ล็อกแถวด้วย
     SELECT ... FOR UPDATE อยู่แล้ว
     ทางแก้ที่ถูกต้องคือย้ายการปรับจำนวนไปเป็น api_* อีกตัว
     บันทึกไว้เป็นงานค้างใน docs/SECURITY_CHECKLIST.md
   ============================================================= */

var EQUIPMENT_CONDITION_TEXT = { good: 'ดี', fair: 'พอใช้', poor: 'ควรซ่อม', broken: 'ชำรุด' };

var EQUIPMENT_SELECT =
  'id,code,name,category_id,brand,model,unit,track_mode,qty_total,qty_available,qty_borrowed,' +
  'qty_reserved,qty_damaged,qty_repair,qty_lost,condition,image_url,acquired_date,warranty_until,' +
  'is_lendable,max_borrow_days,note,is_active,room_id,' +
  'equipment_categories(code,name),rooms(code,name)';

function shapeEquipment_(e) {
  return {
    id: e.id, code: e.code, name: e.name,
    categoryId: e.category_id,
    categoryName: e.equipment_categories ? e.equipment_categories.name : '',
    brand: e.brand || '', model: e.model || '', unit: e.unit,
    trackMode: e.track_mode,
    qtyTotal: e.qty_total, qtyAvailable: e.qty_available, qtyBorrowed: e.qty_borrowed,
    qtyDamaged: e.qty_damaged, qtyRepair: e.qty_repair, qtyLost: e.qty_lost,
    condition: e.condition, conditionText: EQUIPMENT_CONDITION_TEXT[e.condition] || e.condition,
    imageUrl: e.image_url || '',
    acquiredDate: e.acquired_date, acquiredDateTxt: e.acquired_date ? thaiDate(e.acquired_date + 'T00:00:00+07:00') : '',
    warrantyUntil: e.warranty_until, warrantyTxt: e.warranty_until ? thaiDate(e.warranty_until + 'T00:00:00+07:00') : '',
    isLendable: e.is_lendable, maxBorrowDays: e.max_borrow_days,
    note: e.note || '', isActive: e.is_active,
    roomId: e.room_id, roomCode: e.rooms ? e.rooms.code : ''
  };
}

async function Equipment_categories() {
  return await SB.select('equipment_categories', {
    select: 'id,code,name,sort_order',
    filters: [['is_active', 'eq', 'true']],
    order: 'sort_order.asc,name.asc'
  }) || [];
}

async function Equipment_list(filters) {
  var f = [];
  if (filters.categoryId) f.push(['category_id', 'eq', vUuid(filters.categoryId, 'หมวดหมู่')]);
  if (filters.roomId)     f.push(['room_id', 'eq', vUuid(filters.roomId, 'สถานที่จัดเก็บ')]);
  if (filters.lendableOnly === true) {
    f.push(['is_lendable', 'eq', 'true']);
    f.push(['qty_available', 'gt', '0']);
  }
  if (filters.includeInactive !== true) f.push(['is_active', 'eq', 'true']);

  var q = vString(filters.q, 'คำค้นหา', 100);
  if (q) {
    var safe = q.replace(/[(),*]/g, ' ').trim();
    if (safe) f.push(['or', '', '(code.ilike.*' + safe + '*,name.ilike.*' + safe + '*,brand.ilike.*' + safe + '*)']);
  }

  var rows = await SB.select('equipment', {
    select: EQUIPMENT_SELECT, filters: f,
    order: 'code.asc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeEquipment_);
}

async function Equipment_detail(equipmentId) {
  var e = await SB.select('equipment', {
    select: EQUIPMENT_SELECT + ',storage_note,owner_id',
    filters: [['id', 'eq', equipmentId]], single: true
  });
  if (!e) throw new Error('VALIDATION:ไม่พบอุปกรณ์ที่ระบุ');

  var out = shapeEquipment_(e);
  out.storageNote = e.storage_note || '';

  if (e.track_mode === 'serial') {
    out.units = (await SB.select('equipment_units', {
      select: 'id,asset_code,serial_no,status,condition,note',
      filters: [['equipment_id', 'eq', equipmentId]], order: 'asset_code.asc', limit: 300
    }) || []);
  } else {
    out.units = [];
  }

  out.conditionLogs = (await SB.select('equipment_condition_logs', {
    select: 'phase,condition,qty,detail,created_at,profiles(full_name)',
    filters: [['equipment_id', 'eq', equipmentId]],
    order: 'created_at.desc', limit: 20
  }) || []).map(function (l) {
    return {
      phase: l.phase, condition: l.condition,
      conditionText: EQUIPMENT_CONDITION_TEXT[l.condition] || l.condition,
      qty: l.qty, detail: l.detail || '',
      actor: l.profiles ? l.profiles.full_name : '',
      atTxt: thaiDateTime(l.created_at, true)
    };
  });

  return out;
}

async function Equipment_save(p) {
  var trackMode = vEnum(p.trackMode || 'bulk', 'รูปแบบการจัดการ', ['bulk', 'serial']);
  var qtyTotal  = vInt(p.qtyTotal, 'จำนวนทั้งหมด', 0, 1000000);
  if (qtyTotal === null) qtyTotal = 0;

  var row = {
    code: vRequired(p.code, 'รหัสอุปกรณ์'),
    name: vRequired(p.name, 'ชื่ออุปกรณ์'),
    category_id: vUuidOrNull(p.categoryId, 'หมวดหมู่'),
    brand: vString(p.brand, 'ยี่ห้อ', 100) || null,
    model: vString(p.model, 'รุ่น', 100) || null,
    unit: vString(p.unit, 'หน่วยนับ', 30) || 'ชิ้น',
    track_mode: trackMode,
    room_id: vUuidOrNull(p.roomId, 'สถานที่จัดเก็บ'),
    storage_note: vString(p.storageNote, 'รายละเอียดที่จัดเก็บ', 300) || null,
    condition: vEnum(p.condition || 'good', 'สภาพ', ['good', 'fair', 'poor', 'broken']),
    image_url: vString(p.imageUrl, 'ลิงก์รูปภาพ', 500) || null,
    acquired_date: p.acquiredDate || null,
    warranty_until: p.warrantyUntil || null,
    owner_id: vUuidOrNull(p.ownerId, 'ผู้รับผิดชอบ'),
    is_lendable: p.isLendable === false ? false : true,
    max_borrow_days: vInt(p.maxBorrowDays, 'จำนวนวันยืมสูงสุด', 1, 365),
    note: vString(p.note, 'หมายเหตุ', 1000) || null,
    is_active: p.isActive === false ? false : true,
    updated_by: myId()
  };

  var res;
  if (p.id) {
    var id = vUuid(p.id, 'รหัสอุปกรณ์');
    var before = await SB.select('equipment', {
      select: 'code,name,qty_total,qty_available,qty_borrowed',
      filters: [['id', 'eq', id]], single: true
    });
    if (!before) throw new Error('VALIDATION:ไม่พบอุปกรณ์ที่ระบุ');

    // ปรับจำนวนทั้งหมดได้ แต่ต้องไม่ทำให้ยอดที่ถูกยืมอยู่เกินจำนวนทั้งหมด
    var delta = qtyTotal - before.qty_total;
    if (delta !== 0) {
      var newAvail = before.qty_available + delta;
      if (newAvail < 0) {
        throw new Error('VALIDATION:ลดจำนวนไม่ได้ เพราะมีอุปกรณ์ถูกยืมอยู่ ' +
                        before.qty_borrowed + ' รายการ');
      }
      row.qty_total = qtyTotal;
      row.qty_available = newAvail;
    }

    res = await SB.update('equipment', [['id', 'eq', id]], row);
  } else {
    row.qty_total = qtyTotal;
    row.qty_available = qtyTotal;
    row.created_by = myId();
    res = await SB.insert('equipment', [row]);
  }
  return (res && res[0]) ? shapeEquipment_(res[0]) : null;
}

async function Equipment_setActive(equipmentId, isActive) {
  if (!isActive) {
    var e = await SB.select('equipment', {
      select: 'code,qty_borrowed', filters: [['id', 'eq', equipmentId]], single: true
    });
    if (e && e.qty_borrowed > 0) {
      throw new Error('VALIDATION:ปิดใช้งานไม่ได้ เพราะยังมีอุปกรณ์ถูกยืมอยู่ ' + e.qty_borrowed + ' รายการ');
    }
  }
  var res = await SB.update('equipment', [['id', 'eq', equipmentId]],
                      { is_active: isActive, updated_by: myId() });
  return (res && res[0]) ? shapeEquipment_(res[0]) : null;
}

/* ===========================================================================
 * นำเข้าข้อมูลอุปกรณ์จาก CSV
 * ======================================================================== */

var IMPORT_COLUMNS = ['code','name','category_code','brand','model','unit','track_mode',
                      'qty_total','room_code','condition','acquired_date','warranty_until',
                      'max_borrow_days','is_lendable','note'];

function Equipment_importTemplate() {
  var header = IMPORT_COLUMNS.join(',');
  var sample = [
    'EQ-0001,เครื่องวัดความดันโลหิตแบบดิจิทัล,MONITOR,Omron,HEM-7121,เครื่อง,bulk,10,LC 403,good,2567-05-01,2570-05-01,7,yes,ตัวอย่าง ลบได้',
    'EQ-0002,หุ่นฝึก CPR ผู้ใหญ่,MANIKIN,Laerdal,Resusci Anne,ตัว,serial,2,LC 401,good,,,14,yes,'
  ];
  // BOM เพื่อให้ Excel ภาษาไทยเปิดได้ถูกต้อง
  return '﻿' + header + '\n' + sample.join('\n') + '\n';
}

/** แยกบรรทัด CSV รองรับเครื่องหมายคำพูดและการขึ้นบรรทัดใหม่ในเซลล์ */
function parseCsv_(text) {
  var s = String(text || '').replace(/^﻿/, '');
  var rows = [], row = [], cur = '', inQ = false;

  for (var i = 0; i < s.length; i++) {
    var c = s[i];
    if (inQ) {
      if (c === '"') {
        if (s[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
      else if (c === '\r') { /* ข้าม */ }
      else cur += c;
    }
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
}

/** แปลงปี พ.ศ. เป็น ค.ศ. ถ้าผู้ใช้กรอกมาเป็น พ.ศ. (เช่น 2567-05-01) */
function normalizeImportDate_(v) {
  var s = String(v || '').trim();
  if (!s) return null;
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (!m) return { error: 'รูปแบบวันที่ต้องเป็น YYYY-MM-DD' };
  var y = parseInt(m[1], 10);
  if (y > 2400) y -= 543;              // รับทั้ง พ.ศ. และ ค.ศ.
  if (y < 1900 || y > 2200) return { error: 'ปีไม่ถูกต้อง' };
  var mm = ('0' + m[2]).slice(-2), dd = ('0' + m[3]).slice(-2);
  return { value: y + '-' + mm + '-' + dd };
}

async function Equipment_importParse_(csvText) {
  var rows = parseCsv_(csvText);
  if (!rows.length) throw new Error('VALIDATION:ไม่พบข้อมูลในไฟล์');

  var header = rows[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var missing = ['code', 'name', 'qty_total'].filter(function (c) { return header.indexOf(c) < 0; });
  if (missing.length) {
    throw new Error('VALIDATION:ไฟล์ขาดคอลัมน์ที่จำเป็น: ' + missing.join(', ') +
                    ' (ดาวน์โหลดเทมเพลตเพื่อดูรูปแบบที่ถูกต้อง)');
  }

  var cats  = {}; (await Equipment_categories()).forEach(function (c) { cats[c.code.toUpperCase()] = c.id; });
  var rms   = {};
  (await SB.select('rooms', { select: 'id,code', limit: 500 }) || [])
    .forEach(function (r) { rms[String(r.code).toUpperCase()] = r.id; });

  var existing = {};
  (await SB.select('equipment', { select: 'id,code', limit: 2000 }) || [])
    .forEach(function (e) { existing[String(e.code).toUpperCase()] = e.id; });

  var out = [], seen = {};

  for (var i = 1; i < rows.length; i++) {
    var raw = rows[i];
    var get = function (col) {
      var idx = header.indexOf(col);
      return idx >= 0 ? String(raw[idx] === undefined ? '' : raw[idx]).trim() : '';
    };

    var rec = { line: i + 1, errors: [], action: 'insert' };

    rec.code = get('code');
    rec.name = get('name');
    if (!rec.code) rec.errors.push('ไม่ได้ระบุรหัสอุปกรณ์');
    if (!rec.name) rec.errors.push('ไม่ได้ระบุชื่ออุปกรณ์');

    var key = rec.code.toUpperCase();
    if (key && seen[key]) rec.errors.push('รหัสซ้ำกับบรรทัดที่ ' + seen[key]);
    if (key) seen[key] = rec.line;
    if (key && existing[key]) { rec.action = 'update'; rec.existingId = existing[key]; }

    var qty = get('qty_total');
    rec.qtyTotal = parseInt(qty, 10);
    if (isNaN(rec.qtyTotal) || rec.qtyTotal < 0) rec.errors.push('จำนวนทั้งหมดต้องเป็นตัวเลขไม่ติดลบ');

    var catCode = get('category_code').toUpperCase();
    rec.categoryId = catCode ? (cats[catCode] || null) : null;
    if (catCode && !rec.categoryId) rec.errors.push('ไม่พบรหัสหมวดหมู่ ' + catCode);

    var roomCode = get('room_code').toUpperCase();
    rec.roomId = roomCode ? (rms[roomCode] || null) : null;
    if (roomCode && !rec.roomId) rec.errors.push('ไม่พบรหัสห้อง ' + roomCode);

    rec.trackMode = (get('track_mode') || 'bulk').toLowerCase();
    if (['bulk', 'serial'].indexOf(rec.trackMode) < 0) {
      rec.errors.push('track_mode ต้องเป็น bulk หรือ serial');
    }

    rec.condition = (get('condition') || 'good').toLowerCase();
    if (['good', 'fair', 'poor', 'broken'].indexOf(rec.condition) < 0) {
      rec.errors.push('condition ต้องเป็น good/fair/poor/broken');
    }

    ['acquired_date', 'warranty_until'].forEach(function (c) {
      var r = normalizeImportDate_(get(c));
      if (r && r.error) rec.errors.push(c + ': ' + r.error);
      rec[c === 'acquired_date' ? 'acquiredDate' : 'warrantyUntil'] = r ? (r.value || null) : null;
    });

    var mbd = get('max_borrow_days');
    rec.maxBorrowDays = mbd ? parseInt(mbd, 10) : null;
    if (mbd && (isNaN(rec.maxBorrowDays) || rec.maxBorrowDays <= 0)) {
      rec.errors.push('max_borrow_days ต้องเป็นจำนวนเต็มบวก');
    }

    var lend = get('is_lendable').toLowerCase();
    rec.isLendable = (lend === '' || ['yes', 'y', 'true', '1', 'ใช่'].indexOf(lend) >= 0);

    rec.brand = get('brand');
    rec.model = get('model');
    rec.unit  = get('unit') || 'ชิ้น';
    rec.note  = get('note');

    out.push(rec);
  }

  return out;
}

async function Equipment_importPreview(csvText) {
  var recs = await Equipment_importParse_(csvText);
  var errorCount = recs.filter(function (r) { return r.errors.length > 0; }).length;
  return {
    total: recs.length,
    insertCount: recs.filter(function (r) { return r.action === 'insert' && !r.errors.length; }).length,
    updateCount: recs.filter(function (r) { return r.action === 'update' && !r.errors.length; }).length,
    errorCount: errorCount,
    canCommit: errorCount === 0 && recs.length > 0,
    rows: recs.slice(0, 200).map(function (r) {
      return { line: r.line, code: r.code, name: r.name, qtyTotal: r.qtyTotal,
               action: r.action, errors: r.errors };
    })
  };
}

async function Equipment_importCommit(csvText) {
  var recs = await Equipment_importParse_(csvText);
  var bad = recs.filter(function (r) { return r.errors.length > 0; });
  if (bad.length) {
    throw new Error('VALIDATION:ยังมีข้อผิดพลาด ' + bad.length +
                    ' บรรทัด กรุณาแก้ไขไฟล์แล้วนำเข้าใหม่');
  }
  if (!recs.length) throw new Error('VALIDATION:ไม่มีข้อมูลให้นำเข้า');
  if (recs.length > 1000) throw new Error('VALIDATION:นำเข้าได้ครั้งละไม่เกิน 1,000 รายการ');

  var inserted = 0, updated = 0, skipped = [];

  // แบ่งเป็นชุดละ 100 เพื่อไม่ให้ payload ใหญ่เกินไป
  // ใช้ for...of แทน forEach เพราะต้อง await ภายในลูป
  var toInsert = [];
  for (var ri = 0; ri < recs.length; ri++) {
    var r = recs[ri];
    var base = {
      code: r.code, name: r.name, category_id: r.categoryId,
      brand: r.brand || null, model: r.model || null, unit: r.unit,
      track_mode: r.trackMode, room_id: r.roomId, condition: r.condition,
      acquired_date: r.acquiredDate, warranty_until: r.warrantyUntil,
      max_borrow_days: r.maxBorrowDays, is_lendable: r.isLendable,
      note: r.note || null, updated_by: myId()
    };

    if (r.action === 'update') {
      var cur = await SB.select('equipment', {
        select: 'qty_total,qty_available,qty_borrowed',
        filters: [['id', 'eq', r.existingId]], single: true
      });
      var delta = r.qtyTotal - cur.qty_total;
      var newAvail = cur.qty_available + delta;
      if (newAvail < 0) {
        skipped.push({ code: r.code, reason: 'ลดจำนวนไม่ได้ มีอุปกรณ์ถูกยืมอยู่' });
        continue;
      }
      base.qty_total = r.qtyTotal;
      base.qty_available = newAvail;
      await SB.update('equipment', [['id', 'eq', r.existingId]], base);
      updated++;
    } else {
      base.qty_total = r.qtyTotal;
      base.qty_available = r.qtyTotal;
      base.created_by = myId();
      toInsert.push(base);
    }
  }

  for (var i = 0; i < toInsert.length; i += 100) {
    var chunk = toInsert.slice(i, i + 100);
    await SB.insert('equipment', chunk, false);
    inserted += chunk.length;
  }


  return { inserted: inserted, updated: updated, skipped: skipped };
}
