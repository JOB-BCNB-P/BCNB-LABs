/* =============================================================
   domain/borrow.js — คำขอยืม การอนุมัติ การจ่าย และการรับคืนอุปกรณ์
   แปลงมาจาก gas/BorrowReturn.gs
   -------------------------------------------------------------
   การตัดสต็อกทุกครั้งทำผ่าน api_* ที่ล็อกแถวอุปกรณ์ (SELECT ... FOR UPDATE)
   จึงกันทั้งการจ่ายซ้ำและจำนวนคงเหลือติดลบได้แม้มีผู้ใช้หลายคนพร้อมกัน
   ข้อนี้สำคัญขึ้นกว่าเดิม เพราะโค้ดที่เรียกรันในเครื่องผู้ใช้ซึ่งแก้ได้

   เปลี่ยนจากฉบับเดิม
     fn_create_borrow_request -> api_create_borrow_request
     fn_decide_borrow         -> api_decide_borrow
     fn_issue_equipment       -> api_issue_equipment
     fn_return_equipment      -> api_return_equipment
     Borrow_endorse / Borrow_cancel เดิม UPDATE ตารางตรงสองคำสั่งแยกกัน
       ย้ายไปเป็น api_endorse_borrow / api_cancel_borrow
       เหตุผลไม่ใช่เพียงเรื่องสิทธิ์ แต่เพราะการเปลี่ยนสถานะคำขอกับการบันทึก
       ผลรับรองต้องเกิดพร้อมกันหรือไม่เกิดเลย ถ้าทำแยกจากหน้าเว็บแล้วคำสั่ง
       ที่สองล้มหรือผู้ใช้ปิดหน้าเว็บกลางทาง คำขอจะค้างในสถานะที่ขัดแย้งกัน
     ตัด canSeeRecord_() ออก RLS เป็นผู้ตัดสินว่าแถวใดถึงมือผู้ใช้
     ตัด audit_() ออก lab.audit() ใน api_* บันทึกให้แล้ว
   ============================================================= */

var BORROW_STATUS_TEXT = {
  draft: 'ฉบับร่าง',
  pending_endorsement: 'รออาจารย์รับรอง',
  pending_approval: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  ready_for_pickup: 'รอรับอุปกรณ์',
  borrowed: 'ยืมอยู่',
  partially_returned: 'คืนบางส่วน',
  returned: 'คืนครบแล้ว',
  overdue: 'เกินกำหนดคืน',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิก'
};

var BORROW_LIST_SELECT =
  'id,request_no,requester_id,endorser_id,is_student_req,on_behalf_name,on_behalf_code,' +
  'department,course_code,activity,purpose,use_location,pickup_at,due_at,returned_at,' +
  'status,current_step,created_at,profiles!borrow_requests_requester_id_fkey(full_name,email)';

function shapeBorrow_(r) {
  var overdueDays = 0;
  if (['borrowed', 'partially_returned', 'overdue'].indexOf(r.status) >= 0) {
    var diff = Date.now() - new Date(r.due_at).getTime();
    if (diff > 0) overdueDays = Math.floor(diff / 86400000);
  }
  return {
    id: r.id, requestNo: r.request_no,
    requesterId: r.requester_id,
    requesterName: r.profiles ? r.profiles.full_name : '',
    endorserId: r.endorser_id || null,
    isStudentReq: !!r.is_student_req,
    onBehalfName: r.on_behalf_name || '', onBehalfCode: r.on_behalf_code || '',
    department: r.department || '', courseCode: r.course_code || '',
    activity: r.activity || '', purpose: r.purpose, useLocation: r.use_location || '',
    pickupAt: r.pickup_at, dueAt: r.due_at, returnedAt: r.returned_at,
    pickupTxt: thaiDateTime(r.pickup_at, true),
    dueTxt: thaiDateTime(r.due_at, true),
    returnedTxt: r.returned_at ? thaiDateTime(r.returned_at, true) : '',
    status: r.status, statusText: BORROW_STATUS_TEXT[r.status] || r.status,
    currentStep: r.current_step,
    overdueDays: overdueDays,
    createdAtTxt: thaiDateTime(r.created_at, true)
  };
}

/* --------------------------------------------------------------------------
 * สร้างคำขอ
 * ----------------------------------------------------------------------- */
async function Borrow_create(p) {
  var items = p.items;
  if (!items || !items.length) throw new Error('VALIDATION:กรุณาเลือกอุปกรณ์อย่างน้อย 1 รายการ');
  if (items.length > 50) throw new Error('VALIDATION:เลือกอุปกรณ์ได้ไม่เกิน 50 รายการต่อคำขอ');

  var pickupIso = p.pickupAt ? vIsoDateTime(p.pickupAt, 'วันเวลารับอุปกรณ์')
                             : thaiToIso(vRequired(p.pickupDate, 'วันที่รับอุปกรณ์'),
                                         vString(p.pickupTime, 'เวลารับ', 8) || '09:00');
  var dueIso    = p.dueAt ? vIsoDateTime(p.dueAt, 'วันเวลากำหนดคืน')
                          : thaiToIso(vRequired(p.dueDate, 'วันกำหนดคืน'),
                                      vString(p.dueTime, 'เวลาคืน', 8) || '16:00');
  if (new Date(dueIso) <= new Date(pickupIso)) {
    throw new Error('VALIDATION:วันกำหนดคืนต้องหลังวันรับอุปกรณ์');
  }

  var isStudentReq = !!p.isStudentReq;
  var endorserId   = vUuidOrNull(p.endorserId, 'อาจารย์ผู้รับรอง');
  if ((me() || {}).is_student) {
    isStudentReq = true;
    if (!endorserId) endorserId = (me() || {}).advisor_id;
    if (!endorserId) throw new Error('VALIDATION:ยังไม่ได้กำหนดอาจารย์ผู้รับรอง กรุณาติดต่อผู้ดูแลระบบ');
  }
  if (isStudentReq && !endorserId) {
    throw new Error('VALIDATION:คำขอของนักศึกษาต้องระบุอาจารย์ผู้รับรอง');
  }

  var cleanItems = items.map(function (it, idx) {
    return {
      equipment_id: vUuid(it.equipmentId, 'อุปกรณ์รายการที่ ' + (idx + 1)),
      qty: vInt(it.qty, 'จำนวนรายการที่ ' + (idx + 1), 1, 10000),
      note: vString(it.note, 'หมายเหตุ', 300)
    };
  });

  var payload = {
    purpose: vRequired(p.purpose, 'วัตถุประสงค์'),
    department: vString(p.department, 'หน่วยงาน', 200),
    course_code: vString(p.courseCode, 'รหัสวิชา', 50),
    activity: vString(p.activity, 'กิจกรรม', 200),
    use_location: vString(p.useLocation, 'สถานที่นำไปใช้', 300),
    note: vString(p.note, 'หมายเหตุ', 1000),
    on_behalf_name: vString(p.onBehalfName, 'ชื่อนักศึกษา', 200),
    on_behalf_code: vString(p.onBehalfCode, 'รหัสนักศึกษา', 50),
    is_student_req: isStudentReq,
    endorser_id: endorserId,
    pickup_at: pickupIso,
    due_at: dueIso,
    items: cleanItems
  };

  var res = await SB.rpc('api_create_borrow_request', { p_payload: payload });


  return { id: res.id, requestNo: res.request_no, status: res.status,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

/* --------------------------------------------------------------------------
 * รายการ
 * ----------------------------------------------------------------------- */
async function Borrow_listMine(filters) {
  var f = [['or', '', '(requester_id.eq.' + myId() + ',endorser_id.eq.' + myId() + ')']];
  applyBorrowFilters_(f, filters);
  var rows = await SB.select('borrow_requests', {
    select: BORROW_LIST_SELECT, filters: f, order: 'created_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeBorrow_);
}

async function Borrow_listAll(filters) {
  var f = [];
  applyBorrowFilters_(f, filters);
  var rows = await SB.select('borrow_requests', {
    select: BORROW_LIST_SELECT, filters: f, order: 'created_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeBorrow_);
}

function applyBorrowFilters_(f, filters) {
  if (filters.status) f.push(['status', 'eq', vEnum(filters.status, 'สถานะ', Object.keys(BORROW_STATUS_TEXT))]);
  if (filters.from)   f.push(['pickup_at', 'gte', thaiDayRange(filters.from).start]);
  if (filters.to)     f.push(['pickup_at', 'lt',  thaiDayRange(filters.to).end]);
}

async function Borrow_detail(requestId) {
  var r = await SB.select('borrow_requests', {
    select: BORROW_LIST_SELECT + ',note,workflow_id,cancel_reason,endorsed_at,signed_doc_url',
    filters: [['id', 'eq', requestId]], single: true
  });
  if (!r) throw new Error('VALIDATION:ไม่พบคำขอที่ระบุ หรือท่านไม่มีสิทธิ์เข้าถึง');

  // ไม่ต้องตรวจสิทธิ์การมองเห็นในโค้ดอีกแล้ว RLS เป็นผู้ตัดสิน
  // ถ้าไม่มีสิทธิ์ แถวจะไม่ถูกส่งมา และ r เป็น null ตั้งแต่ข้างบน

  var items = await SB.select('borrow_request_items', {
    select: 'id,equipment_id,qty_requested,qty_approved,qty_issued,qty_returned,qty_damaged,qty_lost,note,' +
            'equipment(code,name,unit,track_mode,qty_available)',
    filters: [['request_id', 'eq', requestId]], order: 'created_at.asc'
  });

  var approvals = await SB.select('borrow_approvals', {
    select: 'step_no,step_name,decision,comment,decided_at,profiles!borrow_approvals_decided_by_fkey(full_name)',
    filters: [['request_id', 'eq', requestId]], order: 'step_no.asc'
  });

  var txns = await SB.select('borrow_transactions', {
    select: 'txn_type,qty,condition,note,occurred_at,equipment(code,name),profiles!borrow_transactions_actor_id_fkey(full_name)',
    filters: [['request_id', 'eq', requestId]], order: 'occurred_at.asc', limit: 200
  });

  var out = shapeBorrow_(r);
  out.note = r.note || '';
  out.cancelReason = r.cancel_reason || '';
  out.signedDocUrl = r.signed_doc_url || '';
  out.endorsedAtTxt = r.endorsed_at ? thaiDateTime(r.endorsed_at, true) : '';

  out.items = (items || []).map(function (i) {
    var outstanding = i.qty_issued - i.qty_returned - i.qty_damaged - i.qty_lost;
    return {
      id: i.id, equipmentId: i.equipment_id,
      code: i.equipment ? i.equipment.code : '',
      name: i.equipment ? i.equipment.name : '',
      unit: i.equipment ? i.equipment.unit : '',
      trackMode: i.equipment ? i.equipment.track_mode : 'bulk',
      stockAvailable: i.equipment ? i.equipment.qty_available : 0,
      qtyRequested: i.qty_requested, qtyApproved: i.qty_approved,
      qtyIssued: i.qty_issued, qtyReturned: i.qty_returned,
      qtyDamaged: i.qty_damaged, qtyLost: i.qty_lost,
      outstanding: outstanding < 0 ? 0 : outstanding,
      note: i.note || ''
    };
  });

  out.approvals = (approvals || []).map(function (a) {
    return { stepNo: a.step_no, stepName: a.step_name, decision: a.decision,
             decisionText: APPROVAL_DECISION_TEXT[a.decision] || a.decision,
             comment: a.comment || '',
             decidedBy: a.profiles ? a.profiles.full_name : '',
             decidedAtTxt: a.decided_at ? thaiDateTime(a.decided_at, true) : '' };
  });

  out.transactions = (txns || []).map(function (t) {
    return { type: t.txn_type, typeText: BORROW_TXN_TEXT[t.txn_type] || t.txn_type,
             qty: t.qty, condition: t.condition || '',
             equipment: t.equipment ? (t.equipment.code + ' ' + t.equipment.name) : '',
             actor: t.profiles ? t.profiles.full_name : '',
             note: t.note || '', atTxt: thaiDateTime(t.occurred_at, true) };
  });

  out.canEndorse = (r.status === 'pending_endorsement' && r.endorser_id === myId()
                    && can_('borrow.endorse'));
  out.canDecide  = (r.status === 'pending_approval' && can_('borrow.approve'));
  out.canIssue   = (['approved','ready_for_pickup','borrowed','partially_returned'].indexOf(r.status) >= 0
                    && can_('borrow.issue'));
  out.canReceive = (['borrowed','partially_returned','overdue'].indexOf(r.status) >= 0
                    && can_('borrow.return'));
  out.canCancel  = (['draft','pending_endorsement','pending_approval','approved','ready_for_pickup']
                      .indexOf(r.status) >= 0)
                   && (r.requester_id === myId() || can_('borrow.view_all'))
                   && can_('borrow.cancel');
  return out;
}

var BORROW_TXN_TEXT = { issue: 'จ่ายอุปกรณ์', return: 'รับคืน', damage: 'ชำรุด',
                        lost: 'สูญหาย', adjust: 'ปรับปรุงรายการ' };

/* --------------------------------------------------------------------------
 * การอนุมัติ
 * ----------------------------------------------------------------------- */
async function Borrow_endorse(requestId, comment) {
  // เดิมฟังก์ชันนี้ UPDATE borrow_approvals และ borrow_requests สองคำสั่งแยกกัน
  // ตอนนี้สิทธิ์ระดับตารางถูกถอนแล้ว และสองคำสั่งนั้นต้องเกิดพร้อมกันหรือไม่เกิดเลย
  // จึงย้ายไปเป็น api_endorse_borrow ในฐานข้อมูล
  var res = await SB.rpc('api_endorse_borrow', {
    p_request_id: vUuid(requestId, 'รหัสคำขอ'),
    p_comment: vString(comment, 'ความเห็น', 1000) || null
  });
  return { id: res.id, status: res.status,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

async function Borrow_decide(requestId, decision, comment) {
  var res = await SB.rpc('api_decide_borrow', {
    p_request_id: vUuid(requestId, 'รหัสคำขอ'),
    p_decision: vEnum(decision, 'ผลการพิจารณา', ['approved', 'rejected', 'returned']),
    p_comment: vString(comment, 'ความเห็น', 1000) || null
  });
  return { id: res.id, status: res.status, statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

async function Borrow_cancel(requestId, reason) {
  // เงื่อนไขทั้งหมด (เจ้าของคำขอ สิทธิ์ และห้ามยกเลิกหลังจ่ายอุปกรณ์)
  // ย้ายไปอยู่ใน api_cancel_borrow แล้ว เพราะเงื่อนไขที่ตรวจในเครื่องผู้ใช้
  // ผู้ใช้ข้ามได้ และการตรวจแล้วค่อยเขียนเป็นสองจังหวะเปิดช่องให้สถานะเปลี่ยน
  // ระหว่างนั้นได้ (TOCTOU) ฟังก์ชันในฐานข้อมูลใช้ FOR UPDATE ล็อกแถวไว้
  var res = await SB.rpc('api_cancel_borrow', {
    p_request_id: vUuid(requestId, 'รหัสคำขอ'),
    p_reason: vRequired(reason, 'เหตุผลการยกเลิก')
  });
  return { id: res.id, status: res.status,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

/* --------------------------------------------------------------------------
 * จ่าย / รับคืน
 * ----------------------------------------------------------------------- */
async function Borrow_issue(requestId, items) {
  if (!items || !items.length) throw new Error('VALIDATION:กรุณาระบุรายการที่จะจ่าย');

  var clean = items.map(function (it, idx) {
    var o = {
      item_id: vUuid(it.itemId, 'รายการที่ ' + (idx + 1)),
      qty: vInt(it.qty, 'จำนวนรายการที่ ' + (idx + 1), 0, 10000) || 0,
      condition: vEnum(it.condition || 'good', 'สภาพก่อนจ่าย', ['good', 'fair', 'poor', 'broken']),
      note: vString(it.note, 'หมายเหตุ', 300)
    };
    if (it.unitIds && it.unitIds.length) {
      o.unit_ids = it.unitIds.map(function (u, j) { return vUuid(u, 'อุปกรณ์รายชิ้นที่ ' + (j + 1)); });
    }
    return o;
  }).filter(function (o) { return o.qty > 0; });

  if (!clean.length) throw new Error('VALIDATION:จำนวนที่จ่ายต้องมากกว่า 0 อย่างน้อยหนึ่งรายการ');

  var res = await SB.rpc('api_issue_equipment', {
    p_request_id: vUuid(requestId, 'รหัสคำขอ'), p_items: clean
  });


  return { id: res.id, issued: res.issued, status: res.status,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

async function Borrow_return(requestId, items) {
  if (!items || !items.length) throw new Error('VALIDATION:กรุณาระบุรายการที่รับคืน');

  var clean = items.map(function (it, idx) {
    var o = {
      item_id: vUuid(it.itemId, 'รายการที่ ' + (idx + 1)),
      qty_good: vInt(it.qtyGood, 'จำนวนที่คืนสภาพดี', 0, 10000) || 0,
      qty_damaged: vInt(it.qtyDamaged, 'จำนวนที่ชำรุด', 0, 10000) || 0,
      qty_lost: vInt(it.qtyLost, 'จำนวนที่สูญหาย', 0, 10000) || 0,
      condition: vEnum(it.condition || 'good', 'สภาพหลังคืน', ['good', 'fair', 'poor', 'broken']),
      note: vString(it.note, 'หมายเหตุ', 500)
    };
    if (it.unitIds && it.unitIds.length) {
      o.unit_ids = it.unitIds.map(function (u, j) { return vUuid(u, 'อุปกรณ์รายชิ้นที่ ' + (j + 1)); });
    }
    return o;
  }).filter(function (o) { return (o.qty_good + o.qty_damaged + o.qty_lost) > 0; });

  if (!clean.length) throw new Error('VALIDATION:กรุณาระบุจำนวนที่รับคืนอย่างน้อยหนึ่งรายการ');

  // การบันทึกชำรุด/สูญหายต้องมีหมายเหตุเพื่อใช้เป็นหลักฐาน
  var needNote = clean.filter(function (o) {
    return (o.qty_damaged > 0 || o.qty_lost > 0) && !o.note;
  });
  if (needNote.length) {
    throw new Error('VALIDATION:กรุณาระบุรายละเอียดกรณีอุปกรณ์ชำรุดหรือสูญหาย');
  }

  var res = await SB.rpc('api_return_equipment', {
    p_request_id: vUuid(requestId, 'รหัสคำขอ'), p_items: clean
  });


  return { id: res.id, status: res.status, outstanding: res.outstanding,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

async function Borrow_overdue() {
  var rows = await SB.select('borrow_requests', {
    select: BORROW_LIST_SELECT,
    filters: [['status', 'in', '(borrowed,partially_returned,overdue)'],
              ['due_at', 'lt', new Date(Date.now() + 3 * 86400000).toISOString()]],
    order: 'due_at.asc', limit: 300
  });

  return (rows || []).map(function (r) {
    var o = shapeBorrow_(r);
    o.isOverdue = o.overdueDays > 0;
    return o;
  });
}
