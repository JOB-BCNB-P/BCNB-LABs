/* =============================================================
   domain/bookings.js — คำขอจองห้องและ Workflow การอนุมัติ
   แปลงมาจาก gas/Bookings.gs
   -------------------------------------------------------------
   การตัดสินใจทุกอย่างที่กระทบความถูกต้องของข้อมูล (กันจองซ้อน
   ลำดับขั้นอนุมัติ) ทำผ่าน api_* ในฐานข้อมูล เพื่อให้เป็น atomic
   และกัน race condition

   เปลี่ยนจากฉบับเดิม
     fn_create_room_booking(p_actor, ...) -> api_create_room_booking(p_payload)
     fn_endorse_booking(id, p_actor, ..)  -> api_endorse_booking(id, comment)
     fn_decide_booking(.., p_is_admin)    -> api_decide_booking(id, decision, comment)
     fn_cancel_booking(id, p_actor, ..)   -> api_cancel_booking(id, reason)

   เหตุผลที่ต้องเปลี่ยน ไม่ใช่เพียงเรื่องความสะอาดของโค้ด
   ฟังก์ชัน fn_* รับ p_actor เป็นพารามิเตอร์และเชื่อค่านั้น เมื่อหน้าเว็บ
   เรียกฐานข้อมูลตรง ค่าพารามิเตอร์มาจากเครื่องผู้ใช้ทั้งหมด ใครก็ส่ง
   p_actor เป็น uuid ของผู้อำนวยการแล้วอนุมัติคำขอของตัวเองได้
   ฟังก์ชัน api_* หา actor จาก auth.uid() เอง และ p_is_admin มาจาก
   lab.is_admin() ในฐานข้อมูล ปลอมไม่ได้ทั้งคู่
   ============================================================= */

var BOOKING_STATUS_TEXT = {
  draft: 'ฉบับร่าง',
  pending_endorsement: 'รออาจารย์รับรอง',
  pending_approval: 'รออนุมัติ',
  partially_approved: 'อนุมัติบางขั้นตอน',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
  returned: 'ส่งกลับแก้ไข',
  cancelled: 'ยกเลิก',
  in_use: 'กำลังใช้งาน',
  completed: 'เสร็จสิ้น'
};

var BOOKING_TYPE_TEXT = {
  class: 'การเรียนการสอน', activity: 'กิจกรรม', exam: 'การสอบ',
  meeting: 'ประชุม', maintenance: 'บำรุงรักษา', other: 'อื่น ๆ'
};

var APPROVAL_DECISION_TEXT = {
  pending: 'รอพิจารณา', approved: 'อนุมัติ', rejected: 'ไม่อนุมัติ',
  returned: 'ส่งกลับแก้ไข', skipped: 'ข้ามขั้นตอน'
};

var BOOKING_LIST_SELECT =
  'id,booking_no,room_id,requester_id,endorser_id,is_student_req,on_behalf_name,on_behalf_code,' +
  'booking_type,course_code,course_name,student_group,purpose,attendee_count,' +
  'start_at,end_at,status,current_step,created_at,' +
  'rooms(code,name),profiles!room_bookings_requester_id_fkey(full_name,email)';

function shapeBooking_(b) {
  return {
    id: b.id,
    bookingNo: b.booking_no,
    roomId: b.room_id,
    roomCode: b.rooms ? b.rooms.code : '',
    roomName: b.rooms ? b.rooms.name : '',
    requesterId: b.requester_id,
    requesterName: b.profiles ? b.profiles.full_name : '',
    endorserId: b.endorser_id || null,
    isStudentReq: !!b.is_student_req,
    onBehalfName: b.on_behalf_name || '',
    onBehalfCode: b.on_behalf_code || '',
    bookingType: b.booking_type,
    bookingTypeText: BOOKING_TYPE_TEXT[b.booking_type] || b.booking_type,
    courseCode: b.course_code || '',
    courseName: b.course_name || '',
    studentGroup: b.student_group || '',
    purpose: b.purpose,
    attendeeCount: b.attendee_count,
    startAt: b.start_at,
    endAt: b.end_at,
    dateTxt: thaiDate(b.start_at),
    dateShortTxt: thaiDate(b.start_at, true),
    timeTxt: thaiClock(b.start_at) + ' – ' + thaiClock(b.end_at) + ' น.',
    status: b.status,
    statusText: BOOKING_STATUS_TEXT[b.status] || b.status,
    currentStep: b.current_step,
    createdAt: b.created_at,
    createdAtTxt: thaiDateTime(b.created_at, true)
  };
}

/* ---------- สร้างคำขอ ---------- */
async function Bookings_create(p) {
  var startIso, endIso;
  if (p.startAt && p.endAt) {
    startIso = vIsoDateTime(p.startAt, 'เวลาเริ่มต้น');
    endIso   = vIsoDateTime(p.endAt, 'เวลาสิ้นสุด');
  } else {
    var date = vRequired(p.date, 'วันที่ใช้งาน');
    startIso = thaiToIso(date, vRequired(p.startTime, 'เวลาเริ่มต้น'));
    endIso   = thaiToIso(date, vRequired(p.endTime, 'เวลาสิ้นสุด'));
  }
  if (new Date(endIso) <= new Date(startIso)) {
    throw new Error('VALIDATION:เวลาสิ้นสุดต้องมากกว่าเวลาเริ่มต้น');
  }

  var u = me() || {};
  var isStudentReq = !!p.isStudentReq;
  var endorserId   = vUuidOrNull(p.endorserId, 'อาจารย์ผู้รับรอง');

  if (u.is_student) {
    isStudentReq = true;
    if (!endorserId) endorserId = u.advisor_id;
    if (!endorserId) throw new Error('VALIDATION:ยังไม่ได้กำหนดอาจารย์ผู้รับรอง กรุณาติดต่อผู้ดูแลระบบ');
  }
  if (isStudentReq && !endorserId) {
    throw new Error('VALIDATION:คำขอของนักศึกษาต้องระบุอาจารย์ผู้รับรอง');
  }

  // ไม่มีการส่ง requester_id ขึ้นไป ฐานข้อมูลกำหนดจาก auth.uid() เอง
  var payload = {
    room_id: vUuid(p.roomId, 'ห้องปฏิบัติการ'),
    purpose: vRequired(p.purpose, 'วัตถุประสงค์การใช้ห้อง'),
    booking_type: vEnum(p.bookingType || 'class', 'ประเภทการใช้ห้อง',
                        ['class','activity','exam','meeting','maintenance','other']),
    course_code: vString(p.courseCode, 'รหัสวิชา', 50),
    course_name: vString(p.courseName, 'ชื่อวิชา/กิจกรรม', 200),
    student_group: vString(p.studentGroup, 'กลุ่มเรียน/ชั้นปี', 100),
    attendee_count: vInt(p.attendeeCount, 'จำนวนผู้ใช้งาน', 0, 10000),
    need_resources: vString(p.needResources, 'อุปกรณ์ที่ต้องการ', 1000),
    note: vString(p.note, 'รายละเอียดเพิ่มเติม', 1000),
    on_behalf_name: vString(p.onBehalfName, 'ชื่อนักศึกษา', 200),
    on_behalf_code: vString(p.onBehalfCode, 'รหัสนักศึกษา', 50),
    is_student_req: isStudentReq,
    endorser_id: endorserId,
    start_at: startIso,
    end_at: endIso
  };

  var res = await SB.rpc('api_create_room_booking', { p_payload: payload });
  return {
    id: res.id, bookingNo: res.booking_no, status: res.status,
    statusText: BOOKING_STATUS_TEXT[res.status] || res.status
  };
}

/* ---------- รายการ ---------- */
function applyBookingFilters_(f, filters) {
  filters = filters || {};
  if (filters.status) {
    f.push(['status', 'eq', vEnum(filters.status, 'สถานะ', Object.keys(BOOKING_STATUS_TEXT))]);
  }
  if (filters.roomId) f.push(['room_id', 'eq', vUuid(filters.roomId, 'รหัสห้อง')]);
  if (filters.from)   f.push(['start_at', 'gte', thaiDayRange(filters.from).start]);
  if (filters.to)     f.push(['start_at', 'lt',  thaiDayRange(filters.to).end]);
}

async function Bookings_listMine(filters) {
  filters = filters || {};
  var uid = myId();
  var f = [['or', '', '(requester_id.eq.' + uid + ',endorser_id.eq.' + uid + ')']];
  applyBookingFilters_(f, filters);

  var rows = await SB.select('room_bookings', {
    select: BOOKING_LIST_SELECT, filters: f, order: 'start_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeBooking_);
}

/** RLS เป็นผู้ตัดสินว่าเห็นได้จริงกี่แถว ผู้ไม่มี booking.view_all จะได้เฉพาะของตน */
async function Bookings_listAll(filters) {
  filters = filters || {};
  var f = [];
  applyBookingFilters_(f, filters);

  var rows = await SB.select('room_bookings', {
    select: BOOKING_LIST_SELECT, filters: f, order: 'start_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeBooking_);
}

/* ---------- รายละเอียด ---------- */
async function Bookings_canDecideNow_(b) {
  if (['pending_approval', 'partially_approved'].indexOf(b.status) < 0) return false;
  if (!can_('booking.approve')) return false;
  if (me() && me().is_admin) return true;

  var a = await SB.select('booking_approvals', {
    select: 'expected_user_id,expected_role_id,decision',
    filters: [['booking_id', 'eq', b.id], ['step_no', 'eq', b.current_step]], single: true
  });
  if (!a || a.decision !== 'pending') return false;
  if (a.expected_user_id) return a.expected_user_id === myId();
  if (a.expected_role_id) {
    var r = await SB.select('user_roles', {
      select: 'role_id',
      filters: [['user_id', 'eq', myId()], ['role_id', 'eq', a.expected_role_id]], single: true
    });
    return r !== null;
  }
  return false;
}

async function Bookings_detail(bookingId) {
  vUuid(bookingId, 'รหัสคำขอ');
  var b = await SB.select('room_bookings', {
    select: BOOKING_LIST_SELECT + ',need_resources,note,workflow_id,cancel_reason,decided_at,' +
            'endorsed_at,external_ref',
    filters: [['id', 'eq', bookingId]], single: true
  });
  // RLS ซ่อนแถวที่ไม่มีสิทธิ์เห็น จึงได้ null ไม่ใช่ error สิทธิ์
  if (!b) throw new Error('VALIDATION:ไม่พบคำขอที่ระบุ หรือท่านไม่มีสิทธิ์เข้าถึง');

  var approvals = await SB.select('booking_approvals', {
    select: 'step_no,step_name,decision,comment,decided_at,approver_mode,' +
            'profiles!booking_approvals_decided_by_fkey(full_name)',
    filters: [['booking_id', 'eq', bookingId]], order: 'step_no.asc'
  });
  var history = await SB.select('booking_status_history', {
    select: 'from_status,to_status,note,created_at,profiles(full_name)',
    filters: [['booking_id', 'eq', bookingId]], order: 'created_at.asc', limit: 100
  });

  var out = shapeBooking_(b);
  out.needResources = b.need_resources || '';
  out.note = b.note || '';
  out.cancelReason = b.cancel_reason || '';
  out.externalRef = b.external_ref || '';
  out.endorsedAtTxt = b.endorsed_at ? thaiDateTime(b.endorsed_at, true) : '';

  out.approvals = (approvals || []).map(function (a) {
    return {
      stepNo: a.step_no, stepName: a.step_name, decision: a.decision,
      decisionText: APPROVAL_DECISION_TEXT[a.decision] || a.decision,
      comment: a.comment || '',
      decidedBy: a.profiles ? a.profiles.full_name : '',
      decidedAtTxt: a.decided_at ? thaiDateTime(a.decided_at, true) : ''
    };
  });
  out.history = (history || []).map(function (h) {
    return {
      fromText: BOOKING_STATUS_TEXT[h.from_status] || h.from_status || '-',
      toText: BOOKING_STATUS_TEXT[h.to_status] || h.to_status,
      note: h.note || '', actor: h.profiles ? h.profiles.full_name : '',
      atTxt: thaiDateTime(h.created_at, true)
    };
  });

  // ค่าสามตัวนี้ใช้ซ่อน/แสดงปุ่มเท่านั้น ฐานข้อมูลตรวจซ้ำทุกครั้งที่กด
  out.canEndorse = (b.status === 'pending_endorsement' && b.endorser_id === myId()
                    && can_('booking.endorse'));
  out.canDecide  = await Bookings_canDecideNow_(b);
  out.canCancel  = (['draft','pending_endorsement','pending_approval','partially_approved','approved']
                      .indexOf(b.status) >= 0)
                   && (b.requester_id === myId() || can_('booking.view_all'))
                   && can_('booking.cancel');
  return out;
}

/* ---------- กล่องงานรออนุมัติ (รวมจองห้องและยืมอุปกรณ์) ---------- */
async function Bookings_pendingForUser() {
  var roleIds = (await SB.select('user_roles', {
    select: 'role_id', filters: [['user_id', 'eq', myId()]]
  }) || []).map(function (r) { return r.role_id; });

  var out = { bookings: [], borrows: [] };
  var isAdmin = !!(me() && me().is_admin);

  function mine_(a) {
    if (isAdmin) return true;
    if (a.expected_user_id) return a.expected_user_id === myId();
    if (a.expected_role_id) return roleIds.indexOf(a.expected_role_id) >= 0;
    return false;
  }

  // สองคำสั่งแยกกัน เพราะ PostgREST ไม่รองรับการระบุชื่อ foreign key (!fkey)
  // ภายใน resource ที่ซ้อนอยู่อีกชั้น
  var bkApprovals = (await SB.select('booking_approvals', {
    select: 'booking_id,step_no,step_name,expected_user_id,expected_role_id',
    filters: [['decision', 'eq', 'pending']], order: 'created_at.asc', limit: 500
  }) || []).filter(mine_);

  if (bkApprovals.length) {
    var bkIds = bkApprovals.map(function (a) { return a.booking_id; });
    var bookings = await SB.select('room_bookings', {
      select: BOOKING_LIST_SELECT,
      filters: [['id', 'in', '(' + bkIds.join(',') + ')'],
                ['status', 'in', '(pending_approval,partially_approved,pending_endorsement)']],
      limit: 500
    }) || [];

    var byId = {};
    bookings.forEach(function (b) { byId[b.id] = b; });
    bkApprovals.forEach(function (a) {
      var b = byId[a.booking_id];
      if (!b || b.current_step !== a.step_no) return;
      var item = shapeBooking_(b);
      item.stepNo = a.step_no;
      item.stepName = a.step_name;
      item.kind = (b.status === 'pending_endorsement') ? 'endorse' : 'approve';
      out.bookings.push(item);
    });
  }

  if (can_('borrow.approve') || can_('borrow.endorse')) {
    var brApprovals = (await SB.select('borrow_approvals', {
      select: 'request_id,step_no,step_name,expected_user_id,expected_role_id',
      filters: [['decision', 'eq', 'pending']], order: 'created_at.asc', limit: 500
    }) || []).filter(mine_);

    if (brApprovals.length) {
      var brIds = brApprovals.map(function (a) { return a.request_id; });
      var reqs = await SB.select('borrow_requests', {
        select: BORROW_LIST_SELECT,
        filters: [['id', 'in', '(' + brIds.join(',') + ')'],
                  ['status', 'in', '(pending_approval,pending_endorsement)']],
        limit: 500
      }) || [];

      var rById = {};
      reqs.forEach(function (r) { rById[r.id] = r; });
      brApprovals.forEach(function (a) {
        var r = rById[a.request_id];
        if (!r || r.current_step !== a.step_no) return;
        var item = shapeBorrow_(r);
        item.stepNo = a.step_no;
        item.stepName = a.step_name;
        item.kind = (r.status === 'pending_endorsement') ? 'endorse' : 'approve';
        out.borrows.push(item);
      });
    }
  }

  out.bookings.sort(function (x, y) { return new Date(x.startAt) - new Date(y.startAt); });
  out.borrows.sort(function (x, y) { return new Date(x.dueAt) - new Date(y.dueAt); });
  return out;
}

/* ---------- การตัดสินผล ---------- */
async function Bookings_endorse(bookingId, comment) {
  var res = await SB.rpc('api_endorse_booking', {
    p_booking_id: vUuid(bookingId, 'รหัสคำขอ'),
    p_comment: vString(comment, 'ความเห็น', 1000) || null
  });
  return { id: res.id, status: res.status, statusText: BOOKING_STATUS_TEXT[res.status] || res.status };
}

async function Bookings_decide(bookingId, decision, comment) {
  var res = await SB.rpc('api_decide_booking', {
    p_booking_id: vUuid(bookingId, 'รหัสคำขอ'),
    p_decision: vEnum(decision, 'ผลการพิจารณา', ['approved', 'rejected', 'returned']),
    p_comment: vString(comment, 'ความเห็น', 1000) || null
  });
  return { id: res.id, status: res.status, statusText: BOOKING_STATUS_TEXT[res.status] || res.status };
}

async function Bookings_cancel(bookingId, reason) {
  var res = await SB.rpc('api_cancel_booking', {
    p_booking_id: vUuid(bookingId, 'รหัสคำขอ'),
    p_reason: vRequired(reason, 'เหตุผลการยกเลิก')
  });
  return { id: res.id, status: res.status, statusText: BOOKING_STATUS_TEXT[res.status] };
}
