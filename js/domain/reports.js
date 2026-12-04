/* =============================================================
   domain/reports.js — รายงาน 8 ชุด และการส่งออก CSV
   แปลงมาจาก gas/Reports.gs
   -------------------------------------------------------------
   เปลี่ยนจากฉบับเดิม
     * async ทั้งหมด
     * require_(user, perm) -> require_(perm) ซึ่งเป็น UX ไม่ใช่ด่านสิทธิ์
     * fn_dashboard_summary -> api_dashboard_summary
     * Utilities.formatDate -> thaiParts() ใน utils.js

   เรื่องที่ต้องเข้าใจเกี่ยวกับความถูกต้องของรายงาน
     เดิมรายงานดึงข้อมูลด้วย service_role ซึ่งเห็นทุกแถว แล้วโค้ดเซิร์ฟเวอร์
     กรองตามสิทธิ์เอง ตัวเลขรวมจึงเป็นตัวเลขของทั้งวิทยาลัยเสมอ
     ตอนนี้ดึงด้วยสิทธิ์ของผู้ล็อกอิน RLS จึงกรองก่อนถึงมือเรา
     ผลคือ **ผู้ที่ไม่มีสิทธิ์ booking.view_all หรือ borrow.view_all
     จะเห็นรายงานที่นับเฉพาะรายการของตนเอง** ไม่ใช่ของทั้งวิทยาลัย
     ข้อนี้ถูกต้องตามหลักสิทธิ์ แต่ต่างจากพฤติกรรมเดิม และต้องสื่อสารให้ผู้ใช้
     เข้าใจ ไม่เช่นนั้นจะเข้าใจผิดว่าตัวเลขผิด
     บทบาทที่ควรใช้รายงานเชิงบริหารคือ executive, lab_staff, equipment_staff
     และ admin ซึ่งมีสิทธิ์ view_all อยู่แล้ว
   ============================================================= */

var REPORT_DEFS = {
  booking_by_period: { name: 'รายงานการจองห้องตามช่วงเวลา', perm: 'booking.export' },
  booking_by_status: { name: 'รายงานคำขอจองแยกตามสถานะ',   perm: 'booking.export' },
  room_utilization:  { name: 'รายงานอัตราการใช้ห้อง',        perm: 'report.view' },
  equipment_registry:{ name: 'รายงานทะเบียนอุปกรณ์',         perm: 'equipment.view' },
  borrow_by_period:  { name: 'รายงานการยืม–คืนตามช่วงเวลา',  perm: 'borrow.export' },
  borrow_overdue:    { name: 'รายงานอุปกรณ์ค้างคืน/เกินกำหนด', perm: 'borrow.export' },
  equipment_issues:  { name: 'รายงานอุปกรณ์ชำรุด/สูญหาย/ส่งซ่อม', perm: 'equipment.view' },
  approval_history:  { name: 'รายงานประวัติการอนุมัติ',       perm: 'report.view' }
};

function Reports_list() {
  return Object.keys(REPORT_DEFS).map(function (k) {
    return { key: k, name: REPORT_DEFS[k].name };
  });
}

async function Reports_run(reportKey, params) {
  var def = REPORT_DEFS[reportKey];
  if (!def) throw new Error('VALIDATION:ไม่พบรายงานที่เลือก');
  // ตัดวงจรก่อนยิงคำขอ เพื่อให้ผู้ใช้เห็นข้อความทันที
  // ไม่ใช่การบังคับสิทธิ์ ด่านจริงคือ RLS ซึ่งจะไม่คืนแถวที่ไม่มีสิทธิ์เห็น
  // ผลคือผู้ที่ข้ามบรรทัดนี้ได้ ก็ยังได้รายงานว่างเปล่าหรือเฉพาะข้อมูลของตน
  require_(def.perm);

  var rows;
  switch (reportKey) {
    case 'booking_by_period':  rows = await rptBookingByPeriod_(params);   break;
    case 'booking_by_status':  rows = await rptBookingByStatus_(params);   break;
    case 'room_utilization':   rows = await rptRoomUtilization_();         break;
    case 'equipment_registry': rows = await rptEquipmentRegistry_(params); break;
    case 'borrow_by_period':   rows = await rptBorrowByPeriod_(params);    break;
    case 'borrow_overdue':     rows = await rptBorrowOverdue_();           break;
    case 'equipment_issues':   rows = await rptEquipmentIssues_();         break;
    case 'approval_history':   rows = await rptApprovalHistory_(params);   break;
    default: throw new Error('VALIDATION:ไม่พบรายงานที่เลือก');
  }

  return {
    key: reportKey,
    name: def.name,
    columns: rows.columns,
    rows: rows.rows,
    total: rows.rows.length,
    generatedAtTxt: thaiDateTime(new Date(), true),
    truncated: !!rows.truncated
  };
}

async function Reports_exportCsv(reportKey, params) {
  var r = await Reports_run(reportKey, params);
  var lines = [];
  lines.push(r.columns.map(function (c) { return csvCell(c.label); }).join(','));
  r.rows.forEach(function (row) {
    lines.push(r.columns.map(function (c) { return csvCell(row[c.key]); }).join(','));
  });
  // BOM เพื่อให้ Excel ภาษาไทยอ่านได้ถูกต้อง
  var csv = '﻿' + lines.join('\r\n') + '\r\n';
  var p = thaiParts(new Date());
  var stamp = '' + p.y + String(p.m).padStart(2,'0') + String(p.d).padStart(2,'0')
              + '-' + p.hh + p.mm;
  return { filename: reportKey + '-' + stamp + '.csv', csv: csv, total: r.total };
}

/* ------------------------------ รายงานแต่ละตัว ------------------------------ */

function periodFilters_(params, column) {
  var f = [];
  if (params.from) f.push([column, 'gte', thaiDayRange(params.from).start]);
  if (params.to)   f.push([column, 'lt',  thaiDayRange(params.to).end]);
  return f;
}

var REPORT_LIMIT = 2000;

async function rptBookingByPeriod_(params) {
  var f = periodFilters_(params, 'start_at');
  if (params.roomId)      f.push(['room_id', 'eq', vUuid(params.roomId, 'ห้อง')]);
  if (params.status)      f.push(['status', 'eq', vEnum(params.status, 'สถานะ', Object.keys(BOOKING_STATUS_TEXT))]);
  if (params.requesterId) f.push(['requester_id', 'eq', vUuid(params.requesterId, 'ผู้จอง')]);

  var rows = await SB.select('room_bookings', {
    select: 'booking_no,start_at,end_at,status,purpose,booking_type,course_code,attendee_count,' +
            'rooms(code,name,buildings(name)),profiles!room_bookings_requester_id_fkey(full_name)',
    filters: f, order: 'start_at.asc', limit: REPORT_LIMIT
  }) || [];

  return {
    columns: [
      { key: 'no', label: 'เลขที่คำขอ' }, { key: 'date', label: 'วันที่ใช้งาน' },
      { key: 'time', label: 'เวลา' }, { key: 'building', label: 'อาคาร' },
      { key: 'room', label: 'ห้อง' }, { key: 'requester', label: 'ผู้จอง' },
      { key: 'type', label: 'ประเภท' }, { key: 'course', label: 'รหัสวิชา' },
      { key: 'people', label: 'จำนวนผู้ใช้' }, { key: 'purpose', label: 'วัตถุประสงค์' },
      { key: 'status', label: 'สถานะ' }
    ],
    rows: rows.map(function (b) {
      return {
        no: b.booking_no, date: thaiDate(b.start_at),
        time: thaiClock(b.start_at) + '-' + thaiClock(b.end_at),
        building: b.rooms && b.rooms.buildings ? b.rooms.buildings.name : '',
        room: b.rooms ? (b.rooms.code + ' ' + b.rooms.name) : '',
        requester: b.profiles ? b.profiles.full_name : '',
        type: BOOKING_TYPE_TEXT[b.booking_type] || b.booking_type,
        course: b.course_code || '', people: b.attendee_count || '',
        purpose: b.purpose, status: BOOKING_STATUS_TEXT[b.status] || b.status
      };
    }),
    truncated: rows.length >= REPORT_LIMIT
  };
}

async function rptBookingByStatus_(params) {
  var rows = await SB.select('room_bookings', {
    select: 'status', filters: periodFilters_(params, 'start_at'), limit: 10000
  }) || [];

  var counts = {};
  rows.forEach(function (r) { counts[r.status] = (counts[r.status] || 0) + 1; });

  return {
    columns: [{ key: 'status', label: 'สถานะ' }, { key: 'count', label: 'จำนวนคำขอ' },
              { key: 'pct', label: 'สัดส่วน (%)' }],
    rows: Object.keys(BOOKING_STATUS_TEXT)
      .filter(function (s) { return counts[s]; })
      .map(function (s) {
        return { status: BOOKING_STATUS_TEXT[s], count: counts[s],
                 pct: rows.length ? (counts[s] * 100 / rows.length).toFixed(1) : '0.0' };
      })
  };
}

async function rptRoomUtilization_() {
  var data = await SB.rpc('api_dashboard_summary') || {};
  var list = data.utilization || [];
  return {
    columns: [{ key: 'room', label: 'ห้อง' }, { key: 'hours', label: 'ชั่วโมงที่ใช้ (30 วัน)' },
              { key: 'capacity', label: 'ชั่วโมงที่เปิดให้บริการ' }, { key: 'pct', label: 'อัตราการใช้ (%)' }],
    rows: list.map(function (u) {
      return { room: u.room_code + ' ' + u.room_name, hours: u.hours,
               capacity: u.capacity_hours, pct: u.pct };
    })
  };
}

async function rptEquipmentRegistry_(params) {
  var f = [];
  if (params.categoryId) f.push(['category_id', 'eq', vUuid(params.categoryId, 'หมวดหมู่')]);
  if (params.includeInactive !== true) f.push(['is_active', 'eq', 'true']);

  var rows = await SB.select('equipment', {
    select: 'code,name,brand,model,unit,track_mode,qty_total,qty_available,qty_borrowed,' +
            'qty_damaged,qty_repair,qty_lost,condition,acquired_date,warranty_until,' +
            'equipment_categories(name),rooms(code)',
    filters: f, order: 'code.asc', limit: REPORT_LIMIT
  }) || [];

  return {
    columns: [
      { key: 'code', label: 'รหัสอุปกรณ์' }, { key: 'name', label: 'ชื่ออุปกรณ์' },
      { key: 'category', label: 'หมวดหมู่' }, { key: 'brand', label: 'ยี่ห้อ/รุ่น' },
      { key: 'room', label: 'สถานที่จัดเก็บ' }, { key: 'unit', label: 'หน่วย' },
      { key: 'total', label: 'ทั้งหมด' }, { key: 'available', label: 'พร้อมให้ยืม' },
      { key: 'borrowed', label: 'ถูกยืม' }, { key: 'damaged', label: 'ชำรุด' },
      { key: 'repair', label: 'ส่งซ่อม' }, { key: 'lost', label: 'สูญหาย' },
      { key: 'condition', label: 'สภาพ' }, { key: 'acquired', label: 'วันที่รับเข้า' },
      { key: 'warranty', label: 'หมดประกัน' }
    ],
    rows: rows.map(function (e) {
      return {
        code: e.code, name: e.name,
        category: e.equipment_categories ? e.equipment_categories.name : '',
        brand: [e.brand, e.model].filter(Boolean).join(' '),
        room: e.rooms ? e.rooms.code : '', unit: e.unit,
        total: e.qty_total, available: e.qty_available, borrowed: e.qty_borrowed,
        damaged: e.qty_damaged, repair: e.qty_repair, lost: e.qty_lost,
        condition: EQUIPMENT_CONDITION_TEXT[e.condition] || e.condition,
        acquired: e.acquired_date ? thaiDate(e.acquired_date + 'T00:00:00+07:00') : '',
        warranty: e.warranty_until ? thaiDate(e.warranty_until + 'T00:00:00+07:00') : ''
      };
    }),
    truncated: rows.length >= REPORT_LIMIT
  };
}

async function rptBorrowByPeriod_(params) {
  var f = periodFilters_(params, 'pickup_at');
  if (params.status) f.push(['status', 'eq', vEnum(params.status, 'สถานะ', Object.keys(BORROW_STATUS_TEXT))]);

  var reqs = await SB.select('borrow_requests', {
    select: 'id,request_no,purpose,activity,pickup_at,due_at,returned_at,status,' +
            'profiles!borrow_requests_requester_id_fkey(full_name)',
    filters: f, order: 'pickup_at.asc', limit: 500
  }) || [];

  if (!reqs.length) return { columns: borrowReportColumns_(), rows: [] };

  var ids = reqs.map(function (r) { return r.id; });
  var items = await SB.select('borrow_request_items', {
    select: 'request_id,qty_requested,qty_issued,qty_returned,qty_damaged,qty_lost,equipment(code,name)',
    filters: [['request_id', 'in', '(' + ids.join(',') + ')']], limit: 5000
  }) || [];

  var byReq = {};
  items.forEach(function (i) { (byReq[i.request_id] = byReq[i.request_id] || []).push(i); });

  var out = [];
  reqs.forEach(function (r) {
    (byReq[r.id] || [{}]).forEach(function (i) {
      out.push({
        no: r.request_no,
        requester: r.profiles ? r.profiles.full_name : '',
        activity: r.activity || r.purpose,
        equipment: i.equipment ? (i.equipment.code + ' ' + i.equipment.name) : '',
        requested: i.qty_requested || 0, issued: i.qty_issued || 0,
        returned: i.qty_returned || 0, damaged: i.qty_damaged || 0, lost: i.qty_lost || 0,
        pickup: thaiDate(r.pickup_at, true), due: thaiDate(r.due_at, true),
        returnedAt: r.returned_at ? thaiDate(r.returned_at, true) : '',
        status: BORROW_STATUS_TEXT[r.status] || r.status
      });
    });
  });

  return { columns: borrowReportColumns_(), rows: out, truncated: reqs.length >= 500 };
}

function borrowReportColumns_() {
  return [
    { key: 'no', label: 'เลขที่คำขอ' }, { key: 'requester', label: 'ผู้ยืม' },
    { key: 'activity', label: 'กิจกรรม/วัตถุประสงค์' }, { key: 'equipment', label: 'อุปกรณ์' },
    { key: 'requested', label: 'ขอยืม' }, { key: 'issued', label: 'จ่ายจริง' },
    { key: 'returned', label: 'คืนดี' }, { key: 'damaged', label: 'ชำรุด' },
    { key: 'lost', label: 'สูญหาย' }, { key: 'pickup', label: 'วันรับ' },
    { key: 'due', label: 'กำหนดคืน' }, { key: 'returnedAt', label: 'วันคืนจริง' },
    { key: 'status', label: 'สถานะ' }
  ];
}

async function rptBorrowOverdue_() {
  var list = Borrow_overdue();
  return {
    columns: [
      { key: 'no', label: 'เลขที่คำขอ' }, { key: 'requester', label: 'ผู้ยืม' },
      { key: 'due', label: 'กำหนดคืน' }, { key: 'late', label: 'เกินกำหนด (วัน)' },
      { key: 'status', label: 'สถานะ' }
    ],
    rows: list.map(function (r) {
      return { no: r.requestNo, requester: r.requesterName, due: r.dueTxt,
               late: r.overdueDays > 0 ? r.overdueDays : '', status: r.statusText };
    })
  };
}

async function rptEquipmentIssues_() {
  var rows = await SB.select('equipment', {
    select: 'code,name,qty_damaged,qty_repair,qty_lost,condition,equipment_categories(name)',
    filters: [['or', '', '(qty_damaged.gt.0,qty_repair.gt.0,qty_lost.gt.0,condition.eq.broken)']],
    order: 'code.asc', limit: REPORT_LIMIT
  }) || [];

  return {
    columns: [
      { key: 'code', label: 'รหัสอุปกรณ์' }, { key: 'name', label: 'ชื่ออุปกรณ์' },
      { key: 'category', label: 'หมวดหมู่' }, { key: 'damaged', label: 'ชำรุด' },
      { key: 'repair', label: 'ส่งซ่อม' }, { key: 'lost', label: 'สูญหาย' },
      { key: 'condition', label: 'สภาพปัจจุบัน' }
    ],
    rows: rows.map(function (e) {
      return { code: e.code, name: e.name,
               category: e.equipment_categories ? e.equipment_categories.name : '',
               damaged: e.qty_damaged, repair: e.qty_repair, lost: e.qty_lost,
               condition: EQUIPMENT_CONDITION_TEXT[e.condition] || e.condition };
    })
  };
}

async function rptApprovalHistory_(params) {
  var f = [['decision', 'neq', 'pending']];
  if (params.from) f.push(['decided_at', 'gte', thaiDayRange(params.from).start]);
  if (params.to)   f.push(['decided_at', 'lt',  thaiDayRange(params.to).end]);

  var rows = await SB.select('booking_approvals', {
    select: 'step_no,step_name,decision,comment,decided_at,' +
            'room_bookings(booking_no,purpose,rooms(code)),' +
            'profiles!booking_approvals_decided_by_fkey(full_name)',
    filters: f, order: 'decided_at.desc', limit: REPORT_LIMIT
  }) || [];

  return {
    columns: [
      { key: 'no', label: 'เลขที่คำขอ' }, { key: 'room', label: 'ห้อง' },
      { key: 'step', label: 'ขั้นตอน' }, { key: 'approver', label: 'ผู้พิจารณา' },
      { key: 'decision', label: 'ผลการพิจารณา' }, { key: 'at', label: 'วันเวลา' },
      { key: 'comment', label: 'ความเห็น' }
    ],
    rows: rows.map(function (a) {
      return {
        no: a.room_bookings ? a.room_bookings.booking_no : '',
        room: a.room_bookings && a.room_bookings.rooms ? a.room_bookings.rooms.code : '',
        step: 'ขั้นที่ ' + a.step_no + ' ' + a.step_name,
        approver: a.profiles ? a.profiles.full_name : '',
        decision: APPROVAL_DECISION_TEXT[a.decision] || a.decision,
        at: thaiDateTime(a.decided_at, true), comment: a.comment || ''
      };
    }),
    truncated: rows.length >= REPORT_LIMIT
  };
}
