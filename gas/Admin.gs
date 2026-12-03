/**
 * Admin.gs — จัดการผู้ใช้ บทบาท การตั้งค่าระบบ และ Audit Log
 * BCNB-LABs
 *
 * กฎความปลอดภัยที่บังคับในไฟล์นี้
 *   - ผู้ใช้ยกระดับสิทธิ์ตนเองไม่ได้ (แก้บทบาทของตัวเองไม่ได้)
 *   - ต้องเหลือผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คนเสมอ
 *   - ค่า system_settings ที่ทำเครื่องหมาย is_secret จะไม่ถูกส่งออกไปฝั่ง Browser
 */

function Admin_listUsers(filters) {
  var f = [];
  if (filters.status) {
    f.push(['status', 'eq', vEnum(filters.status, 'สถานะ', ['pending', 'active', 'suspended'])]);
  }
  var q = vString(filters.q, 'คำค้นหา', 100);
  if (q) {
    var safe = q.replace(/[(),*]/g, ' ').trim();
    if (safe) f.push(['or', '', '(full_name.ilike.*' + safe + '*,email.ilike.*' + safe + '*)']);
  }

  var rows = SB.select('profiles', {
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

function Admin_saveUser(user, p) {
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
    updated_by: user.id
  };

  if (row.is_student && !row.advisor_id) {
    throw new Error('VALIDATION:บัญชีนักศึกษาต้องระบุอาจารย์ที่ปรึกษา');
  }

  var res;
  if (p.id) {
    var id = vUuid(p.id, 'รหัสผู้ใช้');
    var before = SB.select('profiles', {
      select: 'email,full_name,status', filters: [['id', 'eq', id]], single: true
    });
    res = SB.update('profiles', [['id', 'eq', id]], row);
    audit_(user, 'user.update', 'profiles', id, 'แก้ไขข้อมูลผู้ใช้ ' + (before ? before.email : id),
           before, row);
  } else {
    row.email = vEmail(p.email, 'อีเมล');
    if (!isAllowedDomain_(row.email)) {
      throw new Error('VALIDATION:อนุญาตเฉพาะอีเมลโดเมนของวิทยาลัยเท่านั้น');
    }
    row.status = 'pending';
    row.created_by = user.id;
    res = SB.insert('profiles', [row]);
    audit_(user, 'user.create', 'profiles', res && res[0] ? res[0].id : null,
           'เพิ่มผู้ใช้ ' + row.email, null, row);
  }
  return (res && res[0]) ? { id: res[0].id, email: res[0].email } : null;
}

function Admin_setUserRoles(actor, userId, roleCodes) {
  if (userId === actor.id) {
    throw new Error('VALIDATION:ไม่สามารถแก้ไขบทบาทของตนเองได้ กรุณาให้ผู้ดูแลระบบท่านอื่นดำเนินการ');
  }

  var allRoles = SB.select('roles', { select: 'id,code', limit: 100 }) || [];
  var byCode = {}; allRoles.forEach(function (r) { byCode[r.code] = r.id; });

  var wanted = (roleCodes || []).map(function (c) {
    var id = byCode[String(c)];
    if (!id) throw new Error('VALIDATION:ไม่พบบทบาท ' + c);
    return id;
  });

  var before = SB.select('user_roles', {
    select: 'role_id,roles(code)', filters: [['user_id', 'eq', userId]]
  }) || [];
  var beforeCodes = before.map(function (b) { return b.roles ? b.roles.code : ''; });

  // ถ้ากำลังถอดบทบาท admin ต้องเหลือผู้ดูแลระบบที่ active อย่างน้อย 1 คน
  if (beforeCodes.indexOf('admin') >= 0 && (roleCodes || []).indexOf('admin') < 0) {
    if (countActiveAdmins_() <= 1) {
      throw new Error('VALIDATION:ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คน');
    }
  }

  // ลบของเดิมแล้วใส่ชุดใหม่ (ตาราง user_roles เป็นข้อมูลสิทธิ์ ไม่ใช่ข้อมูลธุรกรรม
  // จึงลบได้ ต่างจากตารางธุรกรรมที่ใช้ soft delete)
  deleteUserRoles_(userId);

  if (wanted.length) {
    SB.insert('user_roles', wanted.map(function (rid) {
      return { user_id: userId, role_id: rid, granted_by: actor.id };
    }), false);
  }

  // สิทธิ์เปลี่ยนแล้ว ต้องล้าง session cache ของผู้ใช้คนนั้นให้โหลดใหม่
  revokeUserSessions_(userId, 'บทบาทถูกเปลี่ยนแปลง');

  audit_(actor, 'user.role_change', 'profiles', userId,
         'เปลี่ยนบทบาทผู้ใช้', { roles: beforeCodes }, { roles: roleCodes });

  return { id: userId, roles: roleCodes };
}

function deleteUserRoles_(userId) {
  // PostgREST DELETE ผ่าน UrlFetch
  var url = CFG.supabaseUrl() + '/rest/v1/user_roles?user_id=eq.' + encodeURIComponent(userId);
  var res = UrlFetchApp.fetch(url, {
    method: 'delete',
    headers: {
      'apikey': CFG.serviceKey(),
      'Authorization': 'Bearer ' + CFG.serviceKey(),
      'Content-Type': 'application/json'
    },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 400) {
    console.error('deleteUserRoles failed: ' + res.getResponseCode() + ' ' + res.getContentText());
    throw new Error('DB:ไม่สามารถปรับบทบาทผู้ใช้ได้ กรุณาลองใหม่');
  }
}

function countActiveAdmins_() {
  var adminRole = SB.select('roles', { select: 'id', filters: [['code', 'eq', 'admin']], single: true });
  if (!adminRole) return 0;
  var rows = SB.select('user_roles', {
    select: 'user_id,profiles!inner(status)',
    filters: [['role_id', 'eq', adminRole.id], ['profiles.status', 'eq', 'active']],
    limit: 100
  }) || [];
  return rows.length;
}

function Admin_setUserStatus(actor, userId, status) {
  if (userId === actor.id && status !== 'active') {
    throw new Error('VALIDATION:ไม่สามารถระงับบัญชีของตนเองได้');
  }

  if (status !== 'active') {
    var isAdminUser = SB.select('user_roles', {
      select: 'role_id,roles!inner(code)',
      filters: [['user_id', 'eq', userId], ['roles.code', 'eq', 'admin']], single: true
    });
    if (isAdminUser && countActiveAdmins_() <= 1) {
      throw new Error('VALIDATION:ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คน');
    }
  }

  var res = SB.update('profiles', [['id', 'eq', userId]], { status: status, updated_by: actor.id });

  if (status !== 'active') revokeUserSessions_(userId, 'บัญชีถูกระงับ');

  audit_(actor, 'user.status_change', 'profiles', userId,
         'เปลี่ยนสถานะผู้ใช้เป็น ' + (USER_STATUS_TEXT[status] || status));

  return (res && res[0]) ? { id: res[0].id, status: res[0].status } : null;
}

/** เพิกถอน session ทั้งหมดของผู้ใช้ (ใช้เมื่อสิทธิ์เปลี่ยนหรือถูกระงับ) */
function revokeUserSessions_(userId, reason) {
  try {
    SB.update('app_sessions',
      [['user_id', 'eq', userId], ['revoked_at', 'is', 'null']],
      { revoked_at: new Date().toISOString() });
  } catch (e) {
    console.error('revokeUserSessions failed: ' + e);
  }
}

function Admin_listRoles() {
  var roles = SB.select('roles', {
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

function Admin_getSettings() {
  var rows = SB.select('system_settings', {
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

function Admin_saveSetting(user, key, value) {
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

  var before = SB.select('system_settings', {
    select: 'value', filters: [['key', 'eq', key]], single: true
  });

  SB.update('system_settings', [['key', 'eq', key]],
            { value: value, updated_at: new Date().toISOString(), updated_by: user.id });

  audit_(user, 'setting.update', 'system_settings', key,
         'แก้ไขการตั้งค่า ' + key, before, { value: value });

  return { key: key, value: value };
}

function Admin_listWorkflows() {
  var wfs = SB.select('approval_workflows', {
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

function Admin_listAuditLogs(filters) {
  var f = [];
  if (filters.action)     f.push(['action', 'eq', vString(filters.action, 'การกระทำ', 100)]);
  if (filters.entityType) f.push(['entity_type', 'eq', vString(filters.entityType, 'ประเภทข้อมูล', 100)]);
  if (filters.actorId)    f.push(['actor_id', 'eq', vUuid(filters.actorId, 'ผู้กระทำ')]);
  if (filters.from)       f.push(['created_at', 'gte', thaiDayRange(filters.from).start]);
  if (filters.to)         f.push(['created_at', 'lt',  thaiDayRange(filters.to).end]);

  var rows = SB.select('audit_logs', {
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
function Admin_health() {
  var out = {
    appVersion: CFG.VERSION,
    timezone: CFG.timezone(),
    scriptTimezone: Session.getScriptTimeZone(),
    allowedDomains: CFG.allowedDomains(),
    sessionHours: CFG.sessionHours(),
    supabaseConfigured: CFG.isConfigured(),
    supabaseReachable: false,
    tables: {},
    warnings: []
  };

  if (Session.getScriptTimeZone() !== 'Asia/Bangkok') {
    out.warnings.push('Timezone ของโปรเจกต์ Apps Script ไม่ใช่ Asia/Bangkok — ' +
                      'กรุณาแก้ไขใน Project Settings');
  }

  try {
    out.supabaseReachable = SB.ping();
  } catch (e) { out.supabaseReachable = false; }

  if (out.supabaseReachable) {
    ['profiles', 'rooms', 'equipment', 'room_bookings', 'borrow_requests'].forEach(function (t) {
      try {
        out.tables[t] = (SB.select(t, { select: 'id', limit: 1 }) || []).length >= 0 ? 'ok' : 'ok';
      } catch (e) {
        out.tables[t] = 'error';
        out.warnings.push('เข้าถึงตาราง ' + t + ' ไม่ได้ — ตรวจสอบว่ารัน SQL ครบแล้ว');
      }
    });

    try {
      var admins = countActiveAdmins_();
      if (admins === 0) out.warnings.push('ยังไม่มีผู้ดูแลระบบที่ใช้งานได้ในระบบ');
      out.activeAdmins = admins;
    } catch (e) { /* ข้าม */ }
  } else {
    out.warnings.push('เชื่อมต่อ Supabase ไม่ได้ — ตรวจสอบ SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY');
  }

  return out;
}
