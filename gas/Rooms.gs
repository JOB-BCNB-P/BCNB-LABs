/**
 * Rooms.gs — อาคาร ห้องปฏิบัติการ ปฏิทิน และการตรวจห้องว่าง
 * BCNB-LABs
 */

var ROOM_PUBLIC_FIELDS = 'id,code,name,floor,capacity,description,facilities,image_url,status,' +
                         'is_bookable,open_time,close_time,is_active,external_ref,building_id,room_type_id';

function Rooms_listBuildings() {
  var rows = SB.select('buildings', {
    select: 'id,code,name,description,location,is_active,sort_order',
    filters: [['is_active', 'eq', 'true']],
    order: 'sort_order.asc,code.asc'
  });
  return rows || [];
}

function Rooms_list(filters) {
  var f = [];
  if (filters.buildingId) f.push(['building_id', 'eq', vUuid(filters.buildingId, 'รหัสอาคาร')]);
  if (filters.roomTypeId) f.push(['room_type_id', 'eq', vUuid(filters.roomTypeId, 'ประเภทห้อง')]);
  if (filters.status)     f.push(['status', 'eq', vEnum(filters.status, 'สถานะ', ['available','maintenance','closed'])]);
  if (filters.floor)      f.push(['floor', 'eq', vString(filters.floor, 'ชั้น', 20)]);
  if (filters.includeInactive !== true) f.push(['is_active', 'eq', 'true']);

  // ค้นหาด้วยรหัสหรือชื่อห้อง (PostgREST or= + ilike)
  var q = vString(filters.q, 'คำค้นหา', 100);
  if (q) {
    var safe = q.replace(/[(),*]/g, ' ').trim();
    if (safe) f.push(['or', '', '(code.ilike.*' + safe + '*,name.ilike.*' + safe + '*)']);
  }

  var rows = SB.select('rooms', {
    select: ROOM_PUBLIC_FIELDS + ',buildings(code,name),room_types(code,name)',
    filters: f,
    order: 'code.asc',
    limit: Math.min(parseInt(filters.limit, 10) || 200, 500),
    offset: parseInt(filters.offset, 10) || 0
  });

  return (rows || []).map(shapeRoom_);
}

function shapeRoom_(r) {
  return {
    id: r.id, code: r.code, name: r.name, floor: r.floor, capacity: r.capacity,
    description: r.description, facilities: r.facilities, imageUrl: r.image_url,
    status: r.status, statusText: ROOM_STATUS_TEXT[r.status] || r.status,
    isBookable: r.is_bookable, isActive: r.is_active,
    openTime: r.open_time, closeTime: r.close_time,
    buildingId: r.building_id, buildingCode: r.buildings ? r.buildings.code : '',
    buildingName: r.buildings ? r.buildings.name : '',
    roomTypeId: r.room_type_id, roomTypeName: r.room_types ? r.room_types.name : '',
    externalRef: r.external_ref || ''
  };
}

var ROOM_STATUS_TEXT = {
  available: 'พร้อมใช้งาน', maintenance: 'ปิดปรับปรุง', closed: 'ไม่เปิดให้จอง'
};

function Rooms_detail(roomId) {
  var r = SB.select('rooms', {
    select: ROOM_PUBLIC_FIELDS + ',buildings(code,name),room_types(code,name),owner_id',
    filters: [['id', 'eq', roomId]], single: true
  });
  if (!r) throw new Error('VALIDATION:ไม่พบห้องที่ระบุ');

  var resources = SB.select('room_resources', {
    select: 'id,name,quantity,note',
    filters: [['room_id', 'eq', roomId]], order: 'name.asc'
  });

  var maintenance = SB.select('room_maintenance', {
    select: 'id,start_at,end_at,reason',
    filters: [['room_id', 'eq', roomId], ['is_active', 'eq', 'true'],
              ['end_at', 'gte', new Date().toISOString()]],
    order: 'start_at.asc', limit: 20
  });

  var out = shapeRoom_(r);
  out.resources = resources || [];
  out.maintenance = (maintenance || []).map(function (m) {
    return { id: m.id, reason: m.reason, start_at: m.start_at, end_at: m.end_at,
             rangeTxt: thaiDateTime(m.start_at, true) + ' – ' + thaiDateTime(m.end_at, true) };
  });
  return out;
}

function Rooms_saveBuilding(user, p) {
  var row = {
    code: vRequired(p.code, 'รหัสอาคาร').toUpperCase(),
    name: vRequired(p.name, 'ชื่ออาคาร'),
    description: vString(p.description, 'รายละเอียด', 500) || null,
    location: vString(p.location, 'ที่ตั้ง', 200) || null,
    sort_order: vInt(p.sortOrder, 'ลำดับ', 0, 9999) || 100,
    is_active: p.isActive === false ? false : true,
    updated_by: user.id
  };

  var res;
  if (p.id) {
    var id = vUuid(p.id, 'รหัสอาคาร');
    res = SB.update('buildings', [['id', 'eq', id]], row);
    audit_(user, 'building.update', 'buildings', id, 'แก้ไขอาคาร ' + row.code, null, row);
  } else {
    row.created_by = user.id;
    res = SB.insert('buildings', [row]);
    audit_(user, 'building.create', 'buildings', res && res[0] ? res[0].id : null,
           'เพิ่มอาคาร ' + row.code, null, row);
  }
  return (res && res[0]) ? res[0] : null;
}

function Rooms_save(user, p) {
  var open  = vString(p.openTime, 'เวลาเปิด', 8) || '08:00';
  var close = vString(p.closeTime, 'เวลาปิด', 8) || '20:00';
  if (!/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close)) {
    throw new Error('VALIDATION:รูปแบบเวลาเปิด-ปิดไม่ถูกต้อง (HH:mm)');
  }
  if (close <= open) throw new Error('VALIDATION:เวลาปิดต้องหลังเวลาเปิด');

  var row = {
    code: vRequired(p.code, 'รหัสห้อง'),
    name: vRequired(p.name, 'ชื่อห้อง'),
    building_id: vUuid(p.buildingId, 'อาคาร'),
    room_type_id: vUuidOrNull(p.roomTypeId, 'ประเภทห้อง'),
    floor: vString(p.floor, 'ชั้น', 20) || null,
    capacity: vInt(p.capacity, 'ความจุ', 0, 100000),
    description: vString(p.description, 'รายละเอียด', 1000) || null,
    facilities: vString(p.facilities, 'สิ่งอำนวยความสะดวก', 1000) || null,
    image_url: vString(p.imageUrl, 'ลิงก์รูปภาพ', 500) || null,
    status: vEnum(p.status || 'available', 'สถานะ', ['available', 'maintenance', 'closed']),
    is_bookable: p.isBookable === false ? false : true,
    open_time: open,
    close_time: close,
    owner_id: vUuidOrNull(p.ownerId, 'ผู้รับผิดชอบห้อง'),
    external_ref: vString(p.externalRef, 'รหัสอ้างอิงระบบเดิม', 100) || null,
    is_active: p.isActive === false ? false : true,
    updated_by: user.id
  };

  var res;
  if (p.id) {
    var id = vUuid(p.id, 'รหัสห้อง');
    var before = SB.select('rooms', { select: ROOM_PUBLIC_FIELDS, filters: [['id', 'eq', id]], single: true });
    res = SB.update('rooms', [['id', 'eq', id]], row);
    audit_(user, 'room.update', 'rooms', id, 'แก้ไขห้อง ' + row.code, before, row);
  } else {
    row.created_by = user.id;
    res = SB.insert('rooms', [row]);
    audit_(user, 'room.create', 'rooms', res && res[0] ? res[0].id : null, 'เพิ่มห้อง ' + row.code, null, row);
  }
  return (res && res[0]) ? shapeRoom_(res[0]) : null;
}

function Rooms_setActive(user, roomId, isActive) {
  var res = SB.update('rooms', [['id', 'eq', roomId]], { is_active: isActive, updated_by: user.id });
  audit_(user, isActive ? 'room.enable' : 'room.disable', 'rooms', roomId,
         (isActive ? 'เปิดใช้งานห้อง ' : 'ปิดใช้งานห้อง ') + (res && res[0] ? res[0].code : roomId));
  return (res && res[0]) ? shapeRoom_(res[0]) : null;
}

/**
 * ปฏิทินการใช้ห้อง
 * @param {Object} params { from:'YYYY-MM-DD', to:'YYYY-MM-DD', roomId, buildingId }
 */
function Rooms_calendar(user, params) {
  var from = thaiDayRange(vRequired(params.from, 'วันที่เริ่มต้น')).start;
  var to   = thaiDayRange(vRequired(params.to, 'วันที่สิ้นสุด')).end;

  var f = [
    ['start_at', 'gte', from],
    ['start_at', 'lt', to],
    ['status', 'in', '(approved,in_use,completed,pending_approval,partially_approved)']
  ];
  if (params.roomId) f.push(['room_id', 'eq', vUuid(params.roomId, 'รหัสห้อง')]);

  var rows = SB.select('room_bookings', {
    select: 'id,booking_no,room_id,start_at,end_at,status,purpose,requester_id,' +
            'rooms(code,name,building_id),profiles!room_bookings_requester_id_fkey(full_name)',
    filters: f, order: 'start_at.asc', limit: 500
  });

  var seeAll = can_(user, 'booking.view_all');

  var events = (rows || [])
    .filter(function (b) {
      if (!params.buildingId) return true;
      return b.rooms && b.rooms.building_id === params.buildingId;
    })
    .map(function (b) {
      var mine = (b.requester_id === user.id);
      var e = {
        id: b.id, bookingNo: b.booking_no, roomId: b.room_id,
        roomCode: b.rooms ? b.rooms.code : '', roomName: b.rooms ? b.rooms.name : '',
        start: b.start_at, end: b.end_at, status: b.status,
        statusText: BOOKING_STATUS_TEXT[b.status] || b.status,
        dateTxt: thaiDate(b.start_at, true),
        timeTxt: Utilities.formatDate(new Date(b.start_at), CFG.timezone(), 'HH:mm') + '–' +
                 Utilities.formatDate(new Date(b.end_at), CFG.timezone(), 'HH:mm'),
        isMine: mine
      };
      // เปิดเผยรายละเอียดส่วนบุคคลเท่าที่จำเป็น (แนวทาง PDPA)
      if (seeAll || mine) {
        e.purpose = b.purpose;
        e.requester = b.profiles ? b.profiles.full_name : '';
      } else {
        e.purpose = 'มีการจองใช้งาน';
        e.requester = '';
      }
      return e;
    });

  // ช่วงปิดปรับปรุงแสดงในปฏิทินด้วย
  var maint = SB.select('room_maintenance', {
    select: 'id,room_id,start_at,end_at,reason,rooms(code,name)',
    filters: [['start_at', 'lt', to], ['end_at', 'gt', from], ['is_active', 'eq', 'true']],
    order: 'start_at.asc', limit: 200
  });

  (maint || []).forEach(function (m) {
    events.push({
      id: 'maint-' + m.id, bookingNo: '', roomId: m.room_id,
      roomCode: m.rooms ? m.rooms.code : '', roomName: m.rooms ? m.rooms.name : '',
      start: m.start_at, end: m.end_at, status: 'maintenance',
      statusText: 'ปิดปรับปรุง', purpose: m.reason, requester: '',
      dateTxt: thaiDate(m.start_at, true),
      timeTxt: Utilities.formatDate(new Date(m.start_at), CFG.timezone(), 'HH:mm') + '–' +
               Utilities.formatDate(new Date(m.end_at), CFG.timezone(), 'HH:mm'),
      isMine: false, isMaintenance: true
    });
  });

  return { from: params.from, to: params.to, events: events };
}

function Rooms_checkAvailability(roomId, startIso, endIso, excludeId) {
  var available = SB.rpc('fn_room_is_available', {
    p_room_id: roomId, p_start: startIso, p_end: endIso, p_exclude_id: excludeId
  });

  var conflicts = [];
  if (available !== true) {
    var rows = SB.select('room_bookings', {
      select: 'id,booking_no,start_at,end_at,status',
      filters: [['room_id', 'eq', roomId],
                ['status', 'in', '(approved,in_use,completed)'],
                ['start_at', 'lt', endIso],
                ['end_at', 'gt', startIso]],
      order: 'start_at.asc', limit: 10
    });
    conflicts = (rows || []).map(function (b) {
      return { bookingNo: b.booking_no,
               timeTxt: thaiDateTime(b.start_at, true) + ' – ' + thaiTime(b.end_at) };
    });
  }

  return { available: available === true, conflicts: conflicts };
}
