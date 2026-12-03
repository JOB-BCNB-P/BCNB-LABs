/**
 * BorrowReturn.gs — คำขอยืม การอนุมัติ การจ่าย และการรับคืนอุปกรณ์
 * BCNB-LABs
 *
 * การตัดสต็อกทุกครั้งทำผ่าน RPC ที่ล็อกแถวอุปกรณ์ (SELECT ... FOR UPDATE)
 * จึงกันทั้งการจ่ายซ้ำและจำนวนคงเหลือติดลบได้แม้มีผู้ใช้หลายคนพร้อมกัน
 */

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
function Borrow_create(user, p) {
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
  if (user.isStudent) {
    isStudentReq = true;
    if (!endorserId) endorserId = user.advisorId;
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

  var res = SB.rpc('fn_create_borrow_request', { p_actor: user.id, p_payload: payload });

  audit_(user, 'borrow.create', 'borrow_requests', res.id,
         'สร้างคำขอยืมอุปกรณ์ ' + res.request_no + ' จำนวน ' + res.items + ' รายการ');

  return { id: res.id, requestNo: res.request_no, status: res.status,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

/* --------------------------------------------------------------------------
 * รายการ
 * ----------------------------------------------------------------------- */
function Borrow_listMine(user, filters) {
  var f = [['or', '', '(requester_id.eq.' + user.id + ',endorser_id.eq.' + user.id + ')']];
  applyBorrowFilters_(f, filters);
  var rows = SB.select('borrow_requests', {
    select: BORROW_LIST_SELECT, filters: f, order: 'created_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeBorrow_);
}

function Borrow_listAll(filters) {
  var f = [];
  applyBorrowFilters_(f, filters);
  var rows = SB.select('borrow_requests', {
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

function Borrow_detail(user, requestId) {
  var r = SB.select('borrow_requests', {
    select: BORROW_LIST_SELECT + ',note,workflow_id,cancel_reason,endorsed_at,signed_doc_url',
    filters: [['id', 'eq', requestId]], single: true
  });
  if (!r) throw new Error('VALIDATION:ไม่พบคำขอที่ระบุ');

  var canSee = canSeeRecord_(user, r, 'borrow.view_all')
            || can_(user, 'borrow.approve') || can_(user, 'borrow.issue') || can_(user, 'borrow.return');
  if (!canSee) throw new Error('FORBIDDEN');

  var items = SB.select('borrow_request_items', {
    select: 'id,equipment_id,qty_requested,qty_approved,qty_issued,qty_returned,qty_damaged,qty_lost,note,' +
            'equipment(code,name,unit,track_mode,qty_available)',
    filters: [['request_id', 'eq', requestId]], order: 'created_at.asc'
  });

  var approvals = SB.select('borrow_approvals', {
    select: 'step_no,step_name,decision,comment,decided_at,profiles!borrow_approvals_decided_by_fkey(full_name)',
    filters: [['request_id', 'eq', requestId]], order: 'step_no.asc'
  });

  var txns = SB.select('borrow_transactions', {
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

  out.canEndorse = (r.status === 'pending_endorsement' && r.endorser_id === user.id
                    && can_(user, 'borrow.endorse'));
  out.canDecide  = (r.status === 'pending_approval' && can_(user, 'borrow.approve'));
  out.canIssue   = (['approved','ready_for_pickup','borrowed','partially_returned'].indexOf(r.status) >= 0
                    && can_(user, 'borrow.issue'));
  out.canReceive = (['borrowed','partially_returned','overdue'].indexOf(r.status) >= 0
                    && can_(user, 'borrow.return'));
  out.canCancel  = (['draft','pending_endorsement','pending_approval','approved','ready_for_pickup']
                      .indexOf(r.status) >= 0)
                   && (r.requester_id === user.id || can_(user, 'borrow.view_all'))
                   && can_(user, 'borrow.cancel');
  return out;
}

var BORROW_TXN_TEXT = { issue: 'จ่ายอุปกรณ์', return: 'รับคืน', damage: 'ชำรุด',
                        lost: 'สูญหาย', adjust: 'ปรับปรุงรายการ' };

/* --------------------------------------------------------------------------
 * การอนุมัติ
 * ----------------------------------------------------------------------- */
function Borrow_endorse(user, requestId, comment) {
  var r = SB.select('borrow_requests', {
    select: 'id,request_no,status,endorser_id,current_step',
    filters: [['id', 'eq', requestId]], single: true
  });
  if (!r) throw new Error('VALIDATION:ไม่พบคำขอที่ระบุ');
  if (r.status !== 'pending_endorsement') {
    throw new Error('VALIDATION:คำขอนี้ไม่ได้อยู่ในสถานะรออาจารย์รับรอง');
  }
  if (r.endorser_id !== user.id && !user.isAdmin) throw new Error('FORBIDDEN');

  SB.update('borrow_approvals',
    [['request_id', 'eq', requestId], ['step_no', 'eq', String(r.current_step)]],
    { decision: 'approved', decided_by: user.id,
      decided_at: new Date().toISOString(), comment: comment || null });

  SB.update('borrow_requests', [['id', 'eq', requestId]], {
    endorsed_at: new Date().toISOString(),
    status: 'pending_approval',
    current_step: r.current_step + 1,
    updated_by: user.id
  });

  audit_(user, 'borrow.endorse', 'borrow_requests', requestId,
         'อาจารย์รับรองคำขอยืม ' + r.request_no);

  return { id: requestId, status: 'pending_approval',
           statusText: BORROW_STATUS_TEXT['pending_approval'] };
}

function Borrow_decide(user, requestId, decision, comment) {
  var res = SB.rpc('fn_decide_borrow', {
    p_request_id: requestId, p_actor: user.id, p_decision: decision,
    p_comment: comment || null, p_is_admin: !!user.isAdmin
  });
  audit_(user, 'borrow.' + decision, 'borrow_requests', requestId,
         'ผลการพิจารณาคำขอยืม: ' + (APPROVAL_DECISION_TEXT[decision] || decision) +
         (comment ? ' — ' + comment : ''));
  return { id: res.id, status: res.status, statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

function Borrow_cancel(user, requestId, reason) {
  var r = SB.select('borrow_requests', {
    select: 'id,request_no,requester_id,status',
    filters: [['id', 'eq', requestId]], single: true
  });
  if (!r) throw new Error('VALIDATION:ไม่พบคำขอที่ระบุ');
  if (r.requester_id !== user.id && !can_(user, 'borrow.view_all')) throw new Error('FORBIDDEN');
  if (['borrowed', 'partially_returned', 'returned', 'overdue'].indexOf(r.status) >= 0) {
    throw new Error('VALIDATION:ยกเลิกไม่ได้ เพราะมีการจ่ายอุปกรณ์ไปแล้ว');
  }

  SB.update('borrow_requests', [['id', 'eq', requestId]],
            { status: 'cancelled', cancel_reason: reason, updated_by: user.id });
  audit_(user, 'borrow.cancel', 'borrow_requests', requestId,
         'ยกเลิกคำขอยืม ' + r.request_no + ' — ' + reason);
  return { id: requestId, status: 'cancelled', statusText: BORROW_STATUS_TEXT['cancelled'] };
}

/* --------------------------------------------------------------------------
 * จ่าย / รับคืน
 * ----------------------------------------------------------------------- */
function Borrow_issue(user, requestId, items) {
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

  var res = SB.rpc('fn_issue_equipment', {
    p_request_id: requestId, p_actor: user.id, p_items: clean
  });

  audit_(user, 'borrow.issue', 'borrow_requests', requestId,
         'จ่ายอุปกรณ์รวม ' + res.issued + ' หน่วย', null, { items: clean.length });

  return { id: res.id, issued: res.issued, status: res.status,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

function Borrow_return(user, requestId, items) {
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

  var res = SB.rpc('fn_return_equipment', {
    p_request_id: requestId, p_actor: user.id, p_items: clean
  });

  audit_(user, 'borrow.return', 'borrow_requests', requestId,
         'รับคืนอุปกรณ์ คงค้าง ' + res.outstanding + ' หน่วย', null, { status: res.status });

  return { id: res.id, status: res.status, outstanding: res.outstanding,
           statusText: BORROW_STATUS_TEXT[res.status] || res.status };
}

function Borrow_overdue() {
  var rows = SB.select('borrow_requests', {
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
