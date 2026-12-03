/**
 * Bookings.gs — คำขอจองห้องและ Workflow การอนุมัติ
 * BCNB-LABs
 *
 * การตัดสินใจทุกอย่างที่กระทบความถูกต้องของข้อมูล (กันจองซ้อน, ลำดับขั้นอนุมัติ)
 * ทำผ่าน RPC ในฐานข้อมูล เพื่อให้เป็น atomic และกัน race condition
 */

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
    timeTxt: Utilities.formatDate(new Date(b.start_at), CFG.timezone(), 'HH:mm') + ' – ' +
             Utilities.formatDate(new Date(b.end_at), CFG.timezone(), 'HH:mm') + ' น.',
    status: b.status,
    statusText: BOOKING_STATUS_TEXT[b.status] || b.status,
    currentStep: b.current_step,
    createdAt: b.created_at,
    createdAtTxt: thaiDateTime(b.created_at, true)
  };
}

/* --------------------------------------------------------------------------
 * สร้างคำขอ
 * ----------------------------------------------------------------------- */
function Bookings_create(user, p) {
  // แปลงวันที่/เวลาจากฟอร์ม (เวลาไทย) เป็น ISO UTC ฝั่งเซิร์ฟเวอร์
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

  // ผู้ขอคือผู้ใช้ที่ login เสมอ — ไม่รับ requesterId จาก Browser
  var isStudentReq = !!p.isStudentReq;
  var endorserId   = vUuidOrNull(p.endorserId, 'อาจารย์ผู้รับรอง');

  // ถ้าผู้ใช้เป็นนักศึกษาเอง ให้บังคับเป็นคำขอนักศึกษาและใช้อาจารย์ที่ปรึกษา
  if (user.isStudent) {
    isStudentReq = true;
    if (!endorserId) endorserId = user.advisorId;
    if (!endorserId) throw new Error('VALIDATION:ยังไม่ได้กำหนดอาจารย์ผู้รับรอง กรุณาติดต่อผู้ดูแลระบบ');
  }
  if (isStudentReq && !endorserId) {
    throw new Error('VALIDATION:คำขอของนักศึกษาต้องระบุอาจารย์ผู้รับรอง');
  }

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

  var res = SB.rpc('fn_create_room_booking', { p_actor: user.id, p_payload: payload });

  audit_(user, 'booking.create', 'room_bookings', res.id,
         'สร้างคำขอจองห้อง ' + res.booking_no, null,
         { room_id: payload.room_id, start_at: startIso, end_at: endIso, status: res.status });

  return {
    id: res.id, bookingNo: res.booking_no, status: res.status,
    statusText: BOOKING_STATUS_TEXT[res.status] || res.status
  };
}

/* --------------------------------------------------------------------------
 * รายการ
 * ----------------------------------------------------------------------- */
function Bookings_listMine(user, filters) {
  var f = [['or', '', '(requester_id.eq.' + user.id + ',endorser_id.eq.' + user.id + ')']];
  applyBookingFilters_(f, filters);

  var rows = SB.select('room_bookings', {
    select: BOOKING_LIST_SELECT, filters: f,
    order: 'start_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeBooking_);
}

function Bookings_listAll(filters) {
  var f = [];
  applyBookingFilters_(f, filters);

  var rows = SB.select('room_bookings', {
    select: BOOKING_LIST_SELECT, filters: f,
    order: 'start_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 50, 200),
    offset: parseInt(filters.offset, 10) || 0
  });
  return (rows || []).map(shapeBooking_);
}

function applyBookingFilters_(f, filters) {
  if (filters.status) {
    f.push(['status', 'eq', vEnum(filters.status, 'สถานะ', Object.keys(BOOKING_STATUS_TEXT))]);
  }
  if (filters.roomId) f.push(['room_id', 'eq', vUuid(filters.roomId, 'รหัสห้อง')]);
  if (filters.from)   f.push(['start_at', 'gte', thaiDayRange(filters.from).start]);
  if (filters.to)     f.push(['start_at', 'lt',  thaiDayRange(filters.to).end]);
}

/* --------------------------------------------------------------------------
 * รายละเอียด + ประวัติการอนุมัติ
 * ----------------------------------------------------------------------- */
function Bookings_detail(user, bookingId) {
  var b = SB.select('room_bookings', {
    select: BOOKING_LIST_SELECT + ',need_resources,note,workflow_id,cancel_reason,decided_at,' +
            'endorsed_at,external_ref',
    filters: [['id', 'eq', bookingId]], single: true
  });
  if (!b) throw new Error('VALIDATION:ไม่พบคำขอที่ระบุ');

  // ตรวจสิทธิ์การมองเห็น: เจ้าของ / ผู้รับรอง / ผู้มีสิทธิ์ดูทั้งหมด / ผู้อนุมัติในสายงาน
  var canSee = canSeeRecord_(user, b, 'booking.view_all') || can_(user, 'booking.approve');
  if (!canSee) throw new Error('FORBIDDEN');

  var approvals = SB.select('booking_approvals', {
    select: 'step_no,step_name,decision,comment,decided_at,approver_mode,' +
            'profiles!booking_approvals_decided_by_fkey(full_name)',
    filters: [['booking_id', 'eq', bookingId]], order: 'step_no.asc'
  });

  var history = SB.select('booking_status_history', {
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

  out.canEndorse = (b.status === 'pending_endorsement' && b.endorser_id === user.id
                    && can_(user, 'booking.endorse'));
  out.canDecide  = Bookings_canDecideNow_(user, b);
  out.canCancel  = (['draft','pending_endorsement','pending_approval','partially_approved','approved']
                      .indexOf(b.status) >= 0)
                   && (b.requester_id === user.id || can_(user, 'booking.view_all'))
                   && can_(user, 'booking.cancel');
  return out;
}

var APPROVAL_DECISION_TEXT = {
  pending: 'รอพิจารณา', approved: 'อนุมัติ', rejected: 'ไม่อนุมัติ',
  returned: 'ส่งกลับแก้ไข', skipped: 'ข้ามขั้นตอน'
};

/** ผู้ใช้คนนี้เป็นผู้อนุมัติของขั้นตอนปัจจุบันหรือไม่ */
function Bookings_canDecideNow_(user, b) {
  if (['pending_approval', 'partially_approved'].indexOf(b.status) < 0) return false;
  if (!can_(user, 'booking.approve')) return false;
  if (user.isAdmin) return true;

  var a = SB.select('booking_approvals', {
    select: 'expected_user_id,expected_role_id,decision',
    filters: [['booking_id', 'eq', b.id], ['step_no', 'eq', b.current_step]], single: true
  });
  if (!a || a.decision !== 'pending') return false;
  if (a.expected_user_id) return a.expected_user_id === user.id;
  if (a.expected_role_id) {
    return SB.select('user_roles', {
      select: 'role_id',
      filters: [['user_id', 'eq', user.id], ['role_id', 'eq', a.expected_role_id]], single: true
    }) !== null;
  }
  return false;
}

/* --------------------------------------------------------------------------
 * กล่องงานรออนุมัติ (รวมทั้งจองห้องและยืมอุปกรณ์)
 * ----------------------------------------------------------------------- */
function Bookings_pendingForUser(user) {
  var roleIds = (SB.select('user_roles', {
    select: 'role_id', filters: [['user_id', 'eq', user.id]]
  }) || []).map(function (r) { return r.role_id; });

  var out = { bookings: [], borrows: [] };

  function mine_(a) {
    if (user.isAdmin) return true;
    if (a.expected_user_id) return a.expected_user_id === user.id;
    if (a.expected_role_id) return roleIds.indexOf(a.expected_role_id) >= 0;
    return false;
  }

  /* --- คำขอจองห้อง ---
   * ทำเป็นสองคำสั่ง ไม่ใช้ nested embed ซ้อนชั้น เพราะ PostgREST ไม่รองรับ
   * การระบุชื่อ foreign key (!fkey) ภายใน resource ที่ซ้อนอยู่อีกชั้น
   */
  var bkApprovals = (SB.select('booking_approvals', {
    select: 'booking_id,step_no,step_name,expected_user_id,expected_role_id',
    filters: [['decision', 'eq', 'pending']],
    order: 'created_at.asc', limit: 500
  }) || []).filter(mine_);

  if (bkApprovals.length) {
    var bkIds = bkApprovals.map(function (a) { return a.booking_id; });
    var bookings = SB.select('room_bookings', {
      select: BOOKING_LIST_SELECT,
      filters: [['id', 'in', '(' + bkIds.join(',') + ')'],
                ['status', 'in', '(pending_approval,partially_approved,pending_endorsement)']],
      limit: 500
    }) || [];

    var byId = {};
    bookings.forEach(function (b) { byId[b.id] = b; });

    bkApprovals.forEach(function (a) {
      var b = byId[a.booking_id];
      if (!b) return;
      if (b.current_step !== a.step_no) return;   // ไม่ใช่ขั้นตอนปัจจุบัน

      var item = shapeBooking_(b);
      item.stepNo   = a.step_no;
      item.stepName = a.step_name;
      item.kind     = (b.status === 'pending_endorsement') ? 'endorse' : 'approve';
      out.bookings.push(item);
    });
  }

  /* --- คำขอยืมอุปกรณ์ --- */
  if (can_(user, 'borrow.approve') || can_(user, 'borrow.endorse')) {
    var brApprovals = (SB.select('borrow_approvals', {
      select: 'request_id,step_no,step_name,expected_user_id,expected_role_id',
      filters: [['decision', 'eq', 'pending']],
      order: 'created_at.asc', limit: 500
    }) || []).filter(mine_);

    if (brApprovals.length) {
      var brIds = brApprovals.map(function (a) { return a.request_id; });
      var reqs = SB.select('borrow_requests', {
        select: BORROW_LIST_SELECT,
        filters: [['id', 'in', '(' + brIds.join(',') + ')'],
                  ['status', 'in', '(pending_approval,pending_endorsement)']],
        limit: 500
      }) || [];

      var rById = {};
      reqs.forEach(function (r) { rById[r.id] = r; });

      brApprovals.forEach(function (a) {
        var r = rById[a.request_id];
        if (!r) return;
        if (r.current_step !== a.step_no) return;

        var item = shapeBorrow_(r);
        item.stepNo   = a.step_no;
        item.stepName = a.step_name;
        item.kind     = (r.status === 'pending_endorsement') ? 'endorse' : 'approve';
        out.borrows.push(item);
      });
    }
  }

  out.bookings.sort(function (x, y) { return new Date(x.startAt) - new Date(y.startAt); });
  out.borrows.sort(function (x, y) { return new Date(x.dueAt) - new Date(y.dueAt); });
  return out;
}

/* --------------------------------------------------------------------------
 * การตัดสินผล
 * ----------------------------------------------------------------------- */
function Bookings_endorse(user, bookingId, comment) {
  var res = SB.rpc('fn_endorse_booking', {
    p_booking_id: bookingId, p_actor: user.id, p_comment: comment || null
  });
  audit_(user, 'booking.endorse', 'room_bookings', bookingId, 'อาจารย์รับรองคำขอจองห้อง');
  return { id: res.id, status: res.status, statusText: BOOKING_STATUS_TEXT[res.status] || res.status };
}

function Bookings_decide(user, bookingId, decision, comment) {
  var res = SB.rpc('fn_decide_booking', {
    p_booking_id: bookingId,
    p_actor: user.id,
    p_decision: decision,
    p_comment: comment || null,
    p_is_admin: !!user.isAdmin
  });

  audit_(user, 'booking.' + decision, 'room_bookings', bookingId,
         'ผลการพิจารณาคำขอจองห้อง: ' + (APPROVAL_DECISION_TEXT[decision] || decision) +
         (comment ? ' — ' + comment : ''), null, { status: res.status });

  return { id: res.id, status: res.status,
           statusText: BOOKING_STATUS_TEXT[res.status] || res.status };
}

function Bookings_cancel(user, bookingId, reason) {
  // เจ้าของคำขอ หรือผู้มีสิทธิ์ดูทั้งหมดเท่านั้น
  var b = SB.select('room_bookings', {
    select: 'id,booking_no,requester_id,status',
    filters: [['id', 'eq', bookingId]], single: true
  });
  if (!b) throw new Error('VALIDATION:ไม่พบคำขอที่ระบุ');
  if (b.requester_id !== user.id && !can_(user, 'booking.view_all')) throw new Error('FORBIDDEN');

  var res = SB.rpc('fn_cancel_booking', {
    p_booking_id: bookingId, p_actor: user.id, p_reason: reason
  });
  audit_(user, 'booking.cancel', 'room_bookings', bookingId,
         'ยกเลิกคำขอ ' + b.booking_no + ' — ' + reason);
  return { id: res.id, status: res.status, statusText: BOOKING_STATUS_TEXT[res.status] };
}
