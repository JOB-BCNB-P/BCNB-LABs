/* =============================================================
   domain/admin.js — ผู้ใช้ บทบาท ค่าตั้งระบบ ขั้นอนุมัติ Audit Log
   แปลงมาจาก gas/Admin.gs
   -------------------------------------------------------------
   เปลี่ยนจากฉบับเดิม
     * async ทั้งหมด และ user.id / actor.id -> myId()
     * deleteUserRoles_ เดิมยิง UrlFetch DELETE ดิบ -> SB.delete
     * ถอด revokeUserSessions_ ออก (ดูเหตุผลในตัวฟังก์ชัน)
     * Admin_health เขียนใหม่ ตรวจสิ่งที่ตรวจได้จริงในสถาปัตยกรรมใหม่
       รวมถึง "ตรวจชนิดคีย์" ซึ่งเป็นการตรวจที่สำคัญที่สุดของหน้านั้น
     * ตัด audit_() ออก trigger trg_lab_audit บันทึกให้ครบทั้ง 18 ตาราง

   ข้อจำกัดของการบังคับสิทธิ์ในไฟล์นี้
     เงื่อนไข "ห้ามแก้บทบาทของตนเอง" และ "ต้องมี admin ที่ใช้งานได้
     อย่างน้อย 1 คน" ตรวจในเครื่องผู้ใช้ จึงข้ามได้
     ส่วนที่ฐานข้อมูลกันไว้จริงคือ ผู้มีสิทธิ์ user.manage ให้บทบาท admin
     แก่ใครไม่ได้ เว้นแต่เป็น admin เอง (policy p_write ของ user_roles)
     ดังนั้นผู้ที่ข้ามเงื่อนไขในไฟล์นี้ได้ ก็ยังยกตัวเองเป็น admin ไม่ได้
     แต่ "อาจระงับ admin คนสุดท้ายได้" ซึ่งเป็นงานค้างที่ควรย้ายไปเป็น api_*
     บันทึกไว้ใน docs/SECURITY_CHECKLIST.md
   ============================================================= */

async function Admin_listUsers(filters) {
  var f = [];
  if (filters.status) {
    f.push(['status', 'eq', vEnum(filters.status, 'สถานะ', ['pending', 'active', 'suspended'])]);
  }
  var q = vString(filters.q, 'คำค้นหา', 100);
  if (q) {
    var safe = q.replace(/[(),*]/g, ' ').trim();
    if (safe) f.push(['or', '', '(full_name.ilike.*' + safe + '*,email.ilike.*' + safe + '*)']);
  }

  var rows = await SB.select('profiles', {
    select: 'id,email,full_name,title_prefix,position,department,phone,status,is_student,' +
            'student_code,advisor_id,last_login_at,created_at,user_roles(roles(code,name_th))',
    filters: f, order: 'full_name.asc',
    limit: Math.min(parseInt(filters.limit, 10) || 100, 300),
    offset: parseInt(filters.offset, 10) || 0
  }) || [];

  return rows.map(function (p) {
    return {
      id: p.id, email: p.email, fullName: p.full_name,
      titlePrefix: p.title_prefix || '', position: p.position || '',
      department: p.department || '', phone: p.phone || '',
      status: p.status, statusText: USER_STATUS_TEXT[p.status] || p.status,
      isStudent: !!p.is_student, studentCode: p.student_code || '',
      advisorId: p.advisor_id || null,
      roles: (p.user_roles || []).map(function (ur) {
        return ur.roles ? { code: ur.roles.code, name: ur.roles.name_th } : null;
      }).filter(Boolean),
      lastLoginTxt: p.last_login_at ? thaiDateTime(p.last_login_at, true) : 'ยังไม่เคยเข้าระบบ',
      createdAtTxt: thaiDate(p.created_at, true)
    };
  });
}

var USER_STATUS_TEXT = { pending: 'รออนุมัติ', active: 'ใช้งานได้', suspended: 'ระงับการใช้งาน' };

async function Admin_saveUser(p) {
  var row = {
    full_name: vRequired(p.fullName, 'ชื่อ-นามสกุล'),
    title_prefix: vString(p.titlePrefix, 'คำนำหน้า', 100) || null,
    position: vString(p.position, 'ตำแหน่ง', 150) || null,
    department: vString(p.department, 'หน่วยงาน', 150) || null,
    phone: vString(p.phone, 'เบอร์โทรศัพท์', 30) || null,
    is_student: !!p.isStudent,
    student_code: vString(p.studentCode, 'รหัสนักศึกษา', 50) || null,
    advisor_id: vUuidOrNull(p.advisorId, 'อาจารย์ที่ปรึกษา'),
    note: vString(p.note, 'หมายเหตุ', 500) || null,
    updated_by: myId()
  };

  if (row.is_student && !row.advisor_id) {
    throw new Error('VALIDATION:บัญชีนักศึกษาต้องระบุอาจารย์ที่ปรึกษา');
  }

  var res;
  if (p.id) {
    var id = vUuid(p.id, 'รหัสผู้ใช้');
    var before = await SB.select('profiles', {
      select: 'email,full_name,status', filters: [['id', 'eq', id]], single: true
    });
    res = await SB.update('profiles', [['id', 'eq', id]], row);
  } else {
    row.email = vEmail(p.email, 'อีเมล');
    var dom = (window.LABS_CONFIG || {}).ALLOWED_DOMAIN || 'bcn.ac.th';
    if (row.email.slice(-(dom.length + 1)) !== '@' + dom) {
      throw new Error('VALIDATION:อนุญาตเฉพาะอีเมลโดเมน @' + dom + ' เท่านั้น');
    }
    row.status = 'pending';
    row.created_by = myId();
    res = await SB.insert('profiles', [row]);
  }
  return (res && res[0]) ? { id: res[0].id, email: res[0].email } : null;
}

async function Admin_setUserRoles(userId, roleCodes) {
  if (userId === myId()) {
    throw new Error('VALIDATION:ไม่สามารถแก้ไขบทบาทของตนเองได้ กรุณาให้ผู้ดูแลระบบท่านอื่นดำเนินการ');
  }

  var allRoles = await SB.select('roles', { select: 'id,code', limit: 100 }) || [];
  var byCode = {}; allRoles.forEach(function (r) { byCode[r.code] = r.id; });

  var wanted = (roleCodes || []).map(function (c) {
    var id = byCode[String(c)];
    if (!id) throw new Error('VALIDATION:ไม่พบบทบาท ' + c);
    return id;
  });

  var before = await SB.select('user_roles', {
    select: 'role_id,roles(code)', filters: [['user_id', 'eq', userId]]
  }) || [];
  var beforeCodes = before.map(function (b) { return b.roles ? b.roles.code : ''; });

  // ถ้ากำลังถอดบทบาท admin ต้องเหลือผู้ดูแลระบบที่ active อย่างน้อย 1 คน
  if (beforeCodes.indexOf('admin') >= 0 && (roleCodes || []).indexOf('admin') < 0) {
    if (await countActiveAdmins_() <= 1) {
      throw new Error('VALIDATION:ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คน');
    }
  }

  // ลบของเดิมแล้วใส่ชุดใหม่ (ตาราง user_roles เป็นข้อมูลสิทธิ์ ไม่ใช่ข้อมูลธุรกรรม
  // จึงลบได้ ต่างจากตารางธุรกรรมที่ใช้ soft delete)
  await deleteUserRoles_(userId);

  if (wanted.length) {
    await SB.insert('user_roles', wanted.map(function (rid) {
      return { user_id: userId, role_id: rid, granted_by: myId() };
    }), false);
  }

  // สิทธิ์เปลี่ยนแล้ว ต้องล้าง session cache ของผู้ใช้คนนั้นให้โหลดใหม่


  return { id: userId, roles: roleCodes };
}

async function deleteUserRoles_(userId) {
  // เดิมฟังก์ชันนี้ยิง UrlFetch DELETE ดิบ เพราะ SB ของ Apps Script ไม่มี delete
  // ตอนนี้ย้ายมาใช้ SB.delete ซึ่งบังคับให้ระบุเงื่อนไขเสมอ
  // ถ้าเรียกโดยไม่มีเงื่อนไข PostgREST จะลบทั้งตาราง
  await SB.delete('user_roles', [['user_id', 'eq', vUuid(userId, 'รหัสผู้ใช้')]]);
}

async function countActiveAdmins_() {
  var adminRole = await SB.select('roles', { select: 'id', filters: [['code', 'eq', 'admin']], single: true });
  if (!adminRole) return 0;
  var rows = await SB.select('user_roles', {
    select: 'user_id,profiles!inner(status)',
    filters: [['role_id', 'eq', adminRole.id], ['profiles.status', 'eq', 'active']],
    limit: 100
  }) || [];
  return rows.length;
}

async function Admin_setUserStatus(userId, status) {
  if (userId === myId() && status !== 'active') {
    throw new Error('VALIDATION:ไม่สามารถระงับบัญชีของตนเองได้');
  }

  if (status !== 'active') {
    var isAdminUser = await SB.select('user_roles', {
      select: 'role_id,roles!inner(code)',
      filters: [['user_id', 'eq', userId], ['roles.code', 'eq', 'admin']], single: true
    });
    if (isAdminUser && await countActiveAdmins_() <= 1) {
      throw new Error('VALIDATION:ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คน');
    }
  }

  var res = await SB.update('profiles', [['id', 'eq', userId]], { status: status, updated_by: myId() });



  return (res && res[0]) ? { id: res[0].id, status: res[0].status } : null;
}

/** เพิกถอน session ทั้งหมดของผู้ใช้ (ใช้เมื่อสิทธิ์เปลี่ยนหรือถูกระงับ) */
/* ฟังก์ชัน revokeUserSessions_ เดิมถูกถอดออก
   ตาราง app_sessions เป็นของสถาปัตยกรรม Apps Script ที่ออก session token เอง
   ตอนนี้ Supabase Auth ดูแลเซสชันทั้งหมด และตารางนั้นไม่มี RLS policy
   หน้าเว็บจึงเข้าไม่ถึงโดยเจตนา

   การระงับบัญชีมีผลทันทีโดยไม่ต้องเพิกถอนอะไร เพราะ lab.me() คืนค่า
   เฉพาะบัญชีสถานะ active ทุก policy จึงปฏิเสธผู้นั้นในคำขอถัดไป
   แม้ JWT ที่ถืออยู่ยังไม่หมดอายุ สิทธิ์คำนวณจากฐานข้อมูลทุกคำขอ ไม่ได้ฝังใน JWT

   ถ้าต้องการตัดไม่ให้ JWT ที่ค้างอยู่ใช้ได้เลย ต้องลบบัญชีใน
   Supabase > Authentication > Users ซึ่งเป็นงานของผู้ดูแลระบบ
   ไม่ใช่สิ่งที่หน้าเว็บทำได้ (ต้องใช้ secret key ซึ่งห้ามมีในหน้าเว็บ) */

async function Admin_listRoles() {
  var roles = await SB.select('roles', {
    select: 'id,code,name_th,name_en,description,sort_order,is_active,' +
            'role_permissions(permissions(code,name_th,module))',
    filters: [['is_active', 'eq', 'true']], order: 'sort_order.asc'
  }) || [];

  return roles.map(function (r) {
    return {
      id: r.id, code: r.code, name: r.name_th, nameEn: r.name_en || '',
      description: r.description || '',
      permissions: (r.role_permissions || []).map(function (rp) {
        return rp.permissions ? rp.permissions.code : null;
      }).filter(Boolean).sort()
    };
  });
}

async function Admin_getSettings() {
  var rows = await SB.select('system_settings', {
    select: 'key,value,description,is_secret,updated_at', order: 'key.asc', limit: 100
  }) || [];

  return rows.map(function (s) {
    return {
      key: s.key,
      // ไม่ส่งค่าที่เป็นความลับออกไปฝั่ง Browser
      value: s.is_secret ? null : s.value,
      isSecret: !!s.is_secret,
      description: s.description || '',
      updatedAtTxt: s.updated_at ? thaiDateTime(s.updated_at, true) : ''
    };
  });
}

var SETTING_EDITABLE = ['allowed_domains', 'session_hours', 'student_login_enabled',
                        'auto_create_profile', 'default_borrow_days', 'org_name',
                        'app_name', 'external_room_system', 'timezone'];

async function Admin_saveSetting(key, value) {
  if (SETTING_EDITABLE.indexOf(key) < 0) {
    throw new Error('VALIDATION:ไม่อนุญาตให้แก้ไขค่านี้จากหน้าเว็บ');
  }

  // ตรวจค่าตามชนิดของแต่ละคีย์
  if (key === 'allowed_domains') {
    if (!Array.isArray(value) || !value.length) {
      throw new Error('VALIDATION:ต้องระบุโดเมนอย่างน้อย 1 รายการ');
    }
    value = value.map(function (d) {
      var s = String(d).trim().toLowerCase();
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) throw new Error('VALIDATION:รูปแบบโดเมนไม่ถูกต้อง: ' + d);
      return s;
    });
  }
  if (key === 'session_hours') {
    var h = parseInt(value, 10);
    if (isNaN(h) || h < 1 || h > 24) throw new Error('VALIDATION:อายุ Session ต้องอยู่ระหว่าง 1–24 ชั่วโมง');
    value = h;
  }
  if (key === 'default_borrow_days') {
    var d2 = parseInt(value, 10);
    if (isNaN(d2) || d2 < 1 || d2 > 365) throw new Error('VALIDATION:จำนวนวันยืมต้องอยู่ระหว่าง 1–365');
    value = d2;
  }
  if (['student_login_enabled', 'auto_create_profile'].indexOf(key) >= 0) {
    value = (value === true || value === 'true');
  }

  var before = await SB.select('system_settings', {
    select: 'value', filters: [['key', 'eq', key]], single: true
  });

  await SB.update('system_settings', [['key', 'eq', key]],
            { value: value, updated_at: new Date().toISOString(), updated_by: myId() });


  return { key: key, value: value };
}

async function Admin_listWorkflows() {
  var wfs = await SB.select('approval_workflows', {
    select: 'id,code,name,target_type,applies_to,is_default,is_active,description,' +
            'approval_workflow_steps(step_no,name,approver_mode,role_id,approver_id,' +
            'roles(code,name_th),profiles(full_name))',
    order: 'target_type.asc,applies_to.asc', limit: 50
  }) || [];

  return wfs.map(function (w) {
    var steps = (w.approval_workflow_steps || []).slice().sort(function (a, b) {
      return a.step_no - b.step_no;
    });
    return {
      id: w.id, code: w.code, name: w.name,
      targetType: w.target_type,
      targetTypeText: w.target_type === 'room_booking' ? 'การจองห้อง' : 'การยืมอุปกรณ์',
      appliesTo: w.applies_to,
      appliesToText: w.applies_to === 'student' ? 'นักศึกษา' : 'อาจารย์/เจ้าหน้าที่',
      isDefault: w.is_default, isActive: w.is_active,
      description: w.description || '',
      steps: steps.map(function (s) {
        var who = '';
        if (s.approver_mode === 'role')       who = s.roles ? s.roles.name_th : '(ไม่พบบทบาท)';
        else if (s.approver_mode === 'user')  who = s.profiles ? s.profiles.full_name : '(ไม่พบผู้ใช้)';
        else if (s.approver_mode === 'room_owner') who = 'ผู้รับผิดชอบห้อง';
        else if (s.approver_mode === 'advisor')    who = 'อาจารย์ผู้รับรอง';
        return { stepNo: s.step_no, name: s.name, mode: s.approver_mode, who: who };
      })
    };
  });
}

async function Admin_listAuditLogs(filters) {
  var f = [];
  if (filters.action)     f.push(['action', 'eq', vString(filters.action, 'การกระทำ', 100)]);
  if (filters.entityType) f.push(['entity_type', 'eq', vString(filters.entityType, 'ประเภทข้อมูล', 100)]);
  if (filters.actorId)    f.push(['actor_id', 'eq', vUuid(filters.actorId, 'ผู้กระทำ')]);
  if (filters.from)       f.push(['created_at', 'gte', thaiDayRange(filters.from).start]);
  if (filters.to)         f.push(['created_at', 'lt',  thaiDayRange(filters.to).end]);

  var rows = await SB.select('audit_logs', {
    select: 'id,action,entity_type,entity_id,summary,actor_email,created_at,profiles(full_name)',
    filters: f, order: 'created_at.desc',
    limit: Math.min(parseInt(filters.limit, 10) || 100, 500),
    offset: parseInt(filters.offset, 10) || 0
  }) || [];

  return rows.map(function (a) {
    return {
      id: a.id, action: a.action, entityType: a.entity_type || '',
      entityId: a.entity_id || '', summary: a.summary || '',
      actor: a.profiles ? a.profiles.full_name : (a.actor_email || 'ระบบ'),
      actorEmail: a.actor_email || '',
      atTxt: thaiDateTime(a.created_at, true)
    };
  });
}

/** ตรวจสุขภาพระบบสำหรับหน้าตั้งค่า */
async function Admin_health() {
  var CFG = window.LABS_CONFIG || {};
  var out = {
    appVersion: CFG.VERSION || '-',
    timezone: CFG.TIMEZONE || 'Asia/Bangkok',
    browserTimezone: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || '-',
    allowedDomain: CFG.ALLOWED_DOMAIN || 'bcn.ac.th',
    supabaseConfigured: !!(CFG.SUPABASE_URL && CFG.SUPABASE_URL.indexOf('PROJECT_REF') < 0),
    supabaseReachable: false,
    keyKind: '-',
    tables: {},
    warnings: []
  };

  // ตรวจชนิดคีย์ เป็นการตรวจที่สำคัญที่สุดของหน้านี้
  // ถ้ามี secret key อยู่ในหน้าเว็บ เท่ากับเปิดฐานข้อมูลทั้งวิทยาลัยให้ทุกคน
  var k = String(CFG.SUPABASE_KEY || '');
  if (k.indexOf('sb_publishable_') === 0) {
    out.keyKind = 'publishable';
  } else if (k.indexOf('sb_secret_') === 0 || /^eyJ[A-Za-z0-9_-]{10,}\./.test(k)) {
    out.keyKind = 'secret';
    out.warnings.push('อันตรายร้ายแรง: js/config.js ใช้คีย์ชนิด secret ซึ่งข้าม RLS ได้ทั้งฐานข้อมูล ' +
                      'ทุกคนที่เปิดหน้าเว็บอ่านคีย์นี้ได้ กรุณา revoke คีย์ที่ Supabase ทันที ' +
                      'แล้วเปลี่ยนไปใช้ publishable key');
  } else if (!k || k.indexOf('REPLACE_ME') >= 0) {
    out.keyKind = 'ยังไม่ตั้งค่า';
    out.warnings.push('ยังไม่ได้ตั้งค่า SUPABASE_KEY ใน js/config.js');
  } else {
    out.keyKind = 'ไม่รู้จักรูปแบบ';
    out.warnings.push('รูปแบบ SUPABASE_KEY ไม่ตรงกับคีย์ชนิดใดที่รู้จัก กรุณาตรวจสอบ');
  }

  if (!out.supabaseConfigured) {
    out.warnings.push('ยังไม่ได้ตั้งค่า SUPABASE_URL ใน js/config.js');
    return out;
  }

  out.supabaseReachable = await SB.ping();
  if (!out.supabaseReachable) {
    out.warnings.push('เชื่อมต่อ Supabase ไม่ได้ — ตรวจสอบ SUPABASE_URL และการเชื่อมต่ออินเทอร์เน็ต');
    return out;
  }

  var tables = ['profiles', 'rooms', 'equipment', 'room_bookings', 'borrow_requests'];
  for (var i = 0; i < tables.length; i++) {
    try {
      await SB.select(tables[i], { select: 'id', limit: 1 });
      out.tables[tables[i]] = 'ok';
    } catch (e) {
      out.tables[tables[i]] = 'error';
      out.warnings.push('เข้าถึงตาราง ' + tables[i] + ' ไม่ได้ — ตรวจว่ารัน SQL ครบทั้งสองไฟล์แล้ว');
    }
  }

  // ตรวจว่ารัน BCNB_LABs_security.sql แล้วหรือยัง
  // อาการของการรันไม่ครบคือ ล็อกอินได้แต่มองไม่เห็นอะไรเลย
  try {
    await SB.rpc('api_whoami');
  } catch (e) {
    out.warnings.push('เรียก api_whoami ไม่ได้ — ยังไม่ได้รัน database/BCNB_LABs_security.sql ' +
                      'หรือรันไม่สำเร็จ ห้ามแก้ปัญหานี้ด้วยการเขียน RLS policy เอง');
  }

  try {
    var admins = await await countActiveAdmins_();
    out.activeAdmins = admins;
    if (admins === 0) out.warnings.push('ยังไม่มีผู้ดูแลระบบที่ใช้งานได้ในระบบ');
    if (admins === 1) out.warnings.push('มีผู้ดูแลระบบที่ใช้งานได้เพียง 1 คน ' +
                                        'ควรเพิ่มคนที่สองเพื่อกันกรณีเข้าระบบไม่ได้');
  } catch (e) { /* ไม่มีสิทธิ์ user.view ก็ข้ามไป */ }

  if (out.browserTimezone !== 'Asia/Bangkok') {
    out.warnings.push('เขตเวลาของเครื่องนี้คือ ' + out.browserTimezone +
                      ' แต่ระบบแสดงเวลาเป็น Asia/Bangkok เสมอ (ตรึงไว้ในโค้ด) ' +
                      'จึงไม่กระทบความถูกต้อง');
  }

  return out;
}
