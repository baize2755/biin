import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify, types } from 'node:util';
import { OWNER } from '../desktop/store.mjs';

const scryptAsync = promisify(scrypt);
const SCRYPT_OPTIONS = Object.freeze({ N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 });
const HASH_LENGTH = 64;
const MAX_KDF_CONCURRENCY = 3;
const DEFAULT_ACTIVATION_TTL = 48 * 60 * 60 * 1000;
const DEFAULT_SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_SETUP_LINK_TTL = 30 * 60 * 1000;
const DEFAULT_SETUP_SESSION_TTL = 15 * 60 * 1000;
const FIRST_RUN_ACTOR = 'system-first-run';
const ATTEMPT_WINDOW = 15 * 60 * 1000;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const CONTACT_ID_PATTERN = /^[\w-]{1,100}$/;
const STAFF_RIGHTS = [
  ['project.schedule', '查看制片排期', '项目进度'],
  ['project.progress', '更新节点完成状态', '项目进度'],
  ['project.createTask', '新增制片节点', '排期管理'],
  ['project.editTask', '编辑节点内容与日期', '排期管理'],
  ['project.archiveTask', '归档制片节点', '排期管理'],
  ['project.clientName', '查看客户名称', '商务信息'],
  ['project.budgetTotal', '查看预算总额', '商务信息'],
];
const staffPermissions = new Set(STAFF_RIGHTS.map(([k])=>k));
const staffRoles = new Set(['employee','contractor']);
const ALL_PERMISSION_KEYS = [
  ['accounts.manage', '管理账户与权限', '系统'],
  ['sales.read', '查看客户、商机和报价', '商务'],
  ['sales.write', '编辑客户、商机和报价', '商务'],
  ['sales.approve', '审批报价与确认赢单', '商务'],
  ['project.read', '查看项目和任务', '项目'],
  ...STAFF_RIGHTS,
  ['project.write', '编辑项目和任务', '项目'],
  ['procurement.read', '查看供应商和采购', '采购'],
  ['procurement.write', '编辑采购单', '采购'],
  ['procurement.approve', '审批采购单', '采购'],
  ['delivery.read', '查看交付和验收', '交付'],
  ['delivery.write', '登记交付', '交付'],
  ['delivery.approve', '确认验收', '交付'],
  ['finance.read', '查看财务账套', '财务'],
  ['finance.write', '修改财务账套', '财务'],
  ['settings.manage', '管理系统设置', '系统'],
  ['portal.supplier', '使用供应商门户', '外部门户'],
  ['portal.client', '使用客户门户', '外部门户'],
];
export const AGENCY_PERMISSION_CATALOG = Object.freeze(ALL_PERMISSION_KEYS.map(([id, label, group]) =>
  Object.freeze({ id, label, group, staff:staffPermissions.has(id) })));
const KNOWN_PERMISSIONS = new Set(AGENCY_PERMISSION_CATALOG.map(p => p.id));
const INTERNAL = [...KNOWN_PERMISSIONS].filter(id => !id.startsWith('portal.') && !staffPermissions.has(id));
const rolePreset = (id, label, permissions, scope = 'internal') =>
  Object.freeze({ id, label, scope, permissions: Object.freeze(permissions) });
export const AGENCY_ROLE_PRESETS = Object.freeze([
  rolePreset('admin', '公司管理员', INTERNAL),
  rolePreset('employee', '公司员工', ['project.read','project.schedule','project.progress'], 'staff'),
  rolePreset('contractor', '外包员工', ['project.read','project.schedule'], 'staff'),
  rolePreset('sales', '商务 / 客户经理', ['sales.read', 'sales.write', 'project.read']),
  rolePreset('producer', '制片 / 项目经理', [
    'project.read', 'project.write', 'procurement.read', 'procurement.write', 'delivery.read', 'delivery.write',
  ]),
  rolePreset('finance', '财务', ['project.read', 'procurement.read', 'delivery.read', 'finance.read', 'finance.write']),
  rolePreset('supplier', '供应商', ['portal.supplier'], 'supplier'),
  rolePreset('client', '客户', ['portal.client'], 'client'),
]);
const ROLE_BY_ID = new Map(AGENCY_ROLE_PRESETS.map(role => [role.id, role]));
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agency_accounts (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL,
    roles TEXT NOT NULL,
    overrides TEXT NOT NULL,
    supplier_ids TEXT NOT NULL,
    client_ids TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','active','disabled')),
    password_hash TEXT,
    auth_generation INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agency_account_activations (
    token_hash TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES agency_accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS agency_account_activations_account ON agency_account_activations(account_id);
  CREATE INDEX IF NOT EXISTS agency_account_activations_expiry ON agency_account_activations(expires_at);
  CREATE TABLE IF NOT EXISTS agency_account_sessions (
    token_hash TEXT PRIMARY KEY NOT NULL,
    account_id TEXT NOT NULL REFERENCES agency_accounts(id) ON DELETE CASCADE,
    auth_generation INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS agency_account_sessions_account ON agency_account_sessions(account_id);
  CREATE INDEX IF NOT EXISTS agency_account_sessions_expiry ON agency_account_sessions(expires_at);
  CREATE TABLE IF NOT EXISTS agency_account_attempts (
    attempt_hash TEXT PRIMARY KEY NOT NULL,
    attempts INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS agency_account_attempts_expiry ON agency_account_attempts(expires_at);
  CREATE TABLE IF NOT EXISTS agency_account_audit (
    id TEXT PRIMARY KEY NOT NULL, actor_id TEXT NOT NULL, account_id TEXT NOT NULL, action TEXT NOT NULL, at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS agency_account_audit_time ON agency_account_audit(at);
  CREATE TABLE IF NOT EXISTS agency_first_owner_setup (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    link_hash TEXT,
    link_expires_at INTEGER,
    session_hash TEXT,
    session_expires_at INTEGER,
    completed_at INTEGER,
    CHECK ((link_hash IS NULL) = (link_expires_at IS NULL)),
    CHECK ((session_hash IS NULL) = (session_expires_at IS NULL)),
    CHECK (link_hash IS NULL OR session_hash IS NULL),
    CHECK (completed_at IS NULL OR (link_hash IS NULL AND session_hash IS NULL))
  );
`;

const fail = (message, status = 400, extra = {}) => { throw Object.assign(new Error(message), { status, ...extra }); };
const has = (obj, key) => Object.hasOwn(obj, key);
const stamp = epoch => new Date(epoch).toISOString();
const hashSecret = (domain, value) => createHash('sha256').update(domain + '\0' + value).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');
const validToken = token => typeof token === 'string' && TOKEN_PATTERN.test(token);
const byRole = id => ROLE_BY_ID.get(id);
const currentPassFormat = 'scrypt$v1$';

function desiredPermissions(roles, overrides) {
  const granted = new Set((roles || []).flatMap(id => byRole(id)?.permissions || []));
  for (const [key, value] of Object.entries(overrides || {})) {
    if (!KNOWN_PERMISSIONS.has(key)) continue;
    if (value === 'allow') granted.add(key);
    if (value === 'deny') granted.delete(key);
  }
  return granted;
}

/** A permission override is explicit. Role unions do not imply additional grants. */
export function effectiveAgencyPermissions({ roles = [], overrides = {}, supplierIds = [], clientIds = [] } = {}) {
  const granted = desiredPermissions(roles, overrides);
  // Dedicated project roles never inherit the full-ledger or account management endpoints.
  if(roles.some(r=>staffRoles.has(r))){
    return [...granted].filter(id=>id==='project.read'||(staffPermissions.has(id)&&
      (granted.has('project.schedule')||['project.clientName','project.budgetTotal'].includes(id))));
  }
  if (!supplierIds.length) granted.delete('portal.supplier');
  if (!clientIds.length) granted.delete('portal.client');
  return AGENCY_PERMISSION_CATALOG.map(p => p.id).filter(id => granted.has(id));
}

const CONTACT_ROLE = { supplier: '供应商', client: '客户' };
function decodeAccount(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    roles: JSON.parse(row.roles),
    overrides: JSON.parse(row.overrides),
    assignedProjects: JSON.parse(row.assigned_projects||'[]'),
    supplierIds: JSON.parse(row.supplier_ids),
    clientIds: JSON.parse(row.client_ids),
    status: row.status,
    passwordHash: row.password_hash,
    authGeneration: row.auth_generation,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizedUsername(value) {
  return typeof value === 'string' && value.length <= 128 ? value.trim().toLowerCase() : '';
}
function accountUsername(value) {
  const username = normalizedUsername(value);
  if (!USERNAME_PATTERN.test(username)) fail('账号名须为 3–64 位字母、数字、点、下划线或短横线，且以字母或数字开头。');
  return username;
}
function accountDisplayName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120 || /[\u0000-\u001F\u007F]/.test(value)) {
    fail('请输入有效的显示名称（最多 120 字）。');
  }
  return value.trim();
}
function accountRoles(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > AGENCY_ROLE_PRESETS.length ||
      value.some(id => typeof id !== 'string' || !byRole(id)) || new Set(value).size !== value.length) {
    fail('请至少选择一个有效角色，且不可重复。');
  }
  return AGENCY_ROLE_PRESETS.map(role => role.id).filter(id => value.includes(id));
}
function accountOverrides(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('权限覆盖须为允许 / 拒绝映射。');
  const overrides = {};
  for (const [key, mode] of Object.entries(value)) {
    if (!KNOWN_PERMISSIONS.has(key) || (mode !== 'allow' && mode !== 'deny')) fail('权限覆盖包含无效权限或状态。');
    overrides[key] = mode;
  }
  return overrides;
}
function contactIds(value, label) {
  if (!Array.isArray(value) || value.length > 100 || value.some(id => typeof id !== 'string' || !CONTACT_ID_PATTERN.test(id))) {
    fail('请核对' + label + '绑定（最多 100 个）。');
  }
  return [...new Set(value)].sort();
}
function passwordIsValid(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256 || Buffer.byteLength(password, 'utf8') > 512) return false;
  const length = Array.from(password).length;
  return length >= 12 && length <= 128 && !password.includes('\0');
}
function credentialError() { fail('账号名或密码不正确。', 401); }
function activationError() { fail('邀请链接无效、已使用或已过期，请联系管理员重新发放。', 400); }
function setupError() { fail('开通凭证无效、已使用或已过期，请联系部署方重新领取。', 410); }

export function createAgencyAccounts({ store, now = Date.now, activationTtlMs = DEFAULT_ACTIVATION_TTL,
  sessionTtlMs = DEFAULT_SESSION_TTL, setupLinkTtlMs = DEFAULT_SETUP_LINK_TTL,
  setupSessionTtlMs = DEFAULT_SETUP_SESSION_TTL } = {}) {
  if (!store?.sqlite) throw new TypeError('Agency accounts need the local ledger store.');
  const lifetimes = [activationTtlMs, sessionTtlMs, setupLinkTtlMs, setupSessionTtlMs];
  if (lifetimes.some(lifetime => !Number.isSafeInteger(lifetime) || lifetime < 1000)) {
    throw new TypeError('Invalid account lifetime.');
  }
  const db = store.sqlite;
  db.exec(SCHEMA);
  if(!db.prepare('PRAGMA table_info(agency_accounts)').all().some(c=>c.name==='assigned_projects')){
    db.exec("ALTER TABLE agency_accounts ADD COLUMN assigned_projects TEXT NOT NULL DEFAULT '[]'");
  }
  const dummySalt = randomBytes(16);
  const dummyHash = randomBytes(HASH_LENGTH);
  let activeKdfs = 0;
  let nextSweep = 0;

  function transaction(run) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const value = run();
      db.exec('COMMIT');
      return value;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function sweep(epoch) {
    if (epoch < nextSweep) return;
    nextSweep = epoch + 60_000;
    db.prepare('DELETE FROM agency_account_sessions WHERE expires_at<=?').run(epoch);
    db.prepare('DELETE FROM agency_account_activations WHERE expires_at<=?').run(epoch);
    db.prepare('DELETE FROM agency_account_attempts WHERE expires_at<=?').run(epoch);
  }
  function byId(id) {
    return decodeAccount(db.prepare('SELECT * FROM agency_accounts WHERE id=?').get(id));
  }
  function byUsername(username) {
    return decodeAccount(db.prepare('SELECT * FROM agency_accounts WHERE username=?').get(username));
  }

  function officialContact(id) {
    const row = db.prepare("SELECT data FROM ledger_records WHERE owner=? AND kind='contact' AND id=?").get(OWNER,id);
    return row ? JSON.parse(row.data) : null;
  }
  function contacts() {
    return db.prepare("SELECT id,data FROM ledger_records WHERE owner=? AND kind='contact' ORDER BY id").all(OWNER)
      .map(item => {const record = JSON.parse(item.data); return {id:item.id,name:record.name,role:record.role};})
      .filter(record => record.role === CONTACT_ROLE.supplier || record.role === CONTACT_ROLE.client);
  }
  const liveIds = (ids, scope) => ids.filter(id => officialContact(id)?.role === CONTACT_ROLE[scope]);

  function projects(){
    return db.prepare("SELECT id,data FROM ledger_records WHERE owner=? AND kind='project' ORDER BY id").all(OWNER).map(row=>{
      const record=JSON.parse(row.data);
      return {id:row.id,name:record.name,code:record.code,status:record.status};
    }).sort((a,b)=>String(b.code).localeCompare(String(a.code),'zh-CN',{numeric:true}));
  }
  function authorization(input, previous) {
    const roles = accountRoles(has(input, 'roles') ? input.roles : previous?.roles);
    const overrides = accountOverrides(has(input, 'overrides') ? input.overrides : previous?.overrides || {});
    const supplierIds = contactIds(has(input, 'supplierIds') ? input.supplierIds : previous?.supplierIds || [], '供应商');
    const clientIds = contactIds(has(input, 'clientIds') ? input.clientIds : previous?.clientIds || [], '客户');
    const requested = desiredPermissions(roles, overrides);
    if(roles.some(r=>staffRoles.has(r))){
      if(roles.length!==1 || supplierIds.length || clientIds.length || Object.keys(overrides).some(k=>!staffPermissions.has(k))){
        fail('员工账号单独分配项目权限，不能同时授予其他角色或公司级权限。');
      }
      if(!requested.has('project.schedule')&&['project.createTask','project.editTask','project.archiveTask','project.progress'].some(k=>requested.has(k))){
        fail('如需调整节点或更新进度，请先开放查看制片排期。');
      }
      const assigned=has(input,'assignedProjects')?input.assignedProjects:
        (previous?.roles?.[0]===roles[0]?previous.assignedProjects:[]);
      if(assigned==='all'&&roles[0]==='employee')return {roles,overrides,supplierIds,clientIds,assignedProjects:'all'};
      if(!Array.isArray(assigned)||assigned.length>500||!assigned.length)fail('请为员工指定 1 至 500 个项目。');
      const valid=new Set(projects().map(p=>p.id));
      if(assigned.some(id=>typeof id!=='string'||!valid.has(id)))fail('所选项目不存在，请刷新后重新选择。');
      return {roles,overrides,supplierIds,clientIds,assignedProjects:[...new Set(assigned)]};
    }
    if(Object.keys(overrides).some(k=>staffPermissions.has(k)) || (has(input,'assignedProjects')&&(!Array.isArray(input.assignedProjects)||input.assignedProjects.length))){
      fail('请先选择公司员工或外包员工，再指定项目及节点权限。');
    }
    if (!roles.some(id => byRole(id)?.scope === 'internal') && [...requested].some(id => !id.startsWith('portal.'))) {
      fail('外部门户账号不能单独获得公司业务权限，请明确添加内部角色。');
    }
    if ((requested.has('portal.supplier') && !supplierIds.length) || liveIds(supplierIds, 'supplier').length !== supplierIds.length) {
      fail('请从正式往来方中选择有效的供应商绑定。');
    }
    if ((requested.has('portal.client') && !clientIds.length) || liveIds(clientIds, 'client').length !== clientIds.length) {
      fail('请从正式往来方中选择有效的客户绑定。');
    }
    return { roles, overrides, supplierIds, clientIds, assignedProjects:[] };
  }

  function projection(account) {
    const effectivePermissions = effectiveAgencyPermissions({ ...account,
      supplierIds: liveIds(account.supplierIds, 'supplier'), clientIds: liveIds(account.clientIds, 'client') });
    return { id: account.id, username: account.username, displayName: account.displayName, roles: account.roles,
      overrides: account.overrides, supplierIds: account.supplierIds, clientIds: account.clientIds,
      assignedProjects: account.assignedProjects, status: account.status, permissions: effectivePermissions, effectivePermissions,
      createdAt: account.createdAt, updatedAt: account.updatedAt };
  }

  function firstOwnerId() {
    return db.prepare("SELECT account_id FROM agency_account_audit WHERE actor_id=? AND action='invite' ORDER BY at LIMIT 1")
      .get(FIRST_RUN_ACTOR)?.account_id;
  }

  function isWorkspaceOwner(id) {
    const ownerId = firstOwnerId();
    return ownerId ? ownerId === id : byId(id)?.username === 'admin';
  }

  function isUnactivatedFirstOwner(id) {
    return firstOwnerId() === id && !db.prepare("SELECT 1 FROM agency_account_audit WHERE account_id=? AND action='activate' LIMIT 1")
      .get(id);
  }

  // An empty ID means a new account may be created. A legacy first-run invitation
  // may reserve an account ID, but only before any account has been activated.
  function availableSetupOwnerId() {
    if (db.prepare('SELECT 1 FROM agency_first_owner_setup WHERE completed_at IS NOT NULL').get() ||
        db.prepare("SELECT 1 FROM agency_account_audit WHERE action='activate' LIMIT 1").get()) return null;
    const ownerId = firstOwnerId();
    const rows = db.prepare('SELECT * FROM agency_accounts LIMIT 2').all();
    if (!rows.length) return ownerId ? null : '';
    if (rows.length !== 1 || rows[0].id !== ownerId) return null;
    const owner = decodeAccount(rows[0]);
    return owner.username === 'admin' && owner.status === 'pending' && owner.passwordHash === null &&
      owner.roles.length === 1 && owner.roles[0] === 'admin' && !Object.keys(owner.overrides).length ? ownerId : null;
  }
  function actorFor(account) {
    const supplierIds = liveIds(account.supplierIds, 'supplier');
    const clientIds = liveIds(account.clientIds, 'client');
    const permissions = effectiveAgencyPermissions({ ...account, supplierIds, clientIds });
    return { id: account.id, username: account.username, displayName: account.displayName, name: account.displayName,
      isWorkspaceOwner:isWorkspaceOwner(account.id), assignedProjects: account.assignedProjects, role: account.roles[0] || '', roles: account.roles, permissions, supplierIds, clientIds, source: 'local' };
  }

  function requireManager(actor) {
    if (!actor || typeof actor.id !== 'string' || !actor.id.trim() || actor.id.length > 320) fail('请先登录管理后台。', 401);
    if (actor.source === 'bootstrap' && actor.role === 'admin') return;
    if (actor.source === 'local') {
      const account = byId(actor.id);
      if (account?.status === 'active' && actorFor(account).permissions.includes('accounts.manage')) return;
    }
    fail('当前账号不能管理账户和权限。', 403);
  }

  function audit(actor, accountId, action, epoch) {
    db.prepare('INSERT INTO agency_account_audit(id,actor_id,account_id,action,at) VALUES(?,?,?,?,?)')
      .run(randomUUID(), actor, accountId, action, stamp(epoch));
  }

  function list(actor) {
    requireManager(actor);
    const accounts = db.prepare('SELECT * FROM agency_accounts ORDER BY username').all().map(decodeAccount).map(projection);
    return { ok: true, actorId: actor.id, accounts, rolePresets: AGENCY_ROLE_PRESETS,
      permissionCatalog: AGENCY_PERMISSION_CATALOG, contacts: contacts(), projects:projects(),
      bootstrap: { id: 'bootstrap', displayName: '小柏原管理员', immutable: true },
      activationTtlSeconds: Math.floor(activationTtlMs / 1000) };
  }

  function revokeSessions(accountId) {
    db.prepare('DELETE FROM agency_account_sessions WHERE account_id=?').run(accountId);
  }
  function revokeInvitations(accountId) {
    db.prepare('DELETE FROM agency_account_activations WHERE account_id=?').run(accountId);
  }
  function createInvitation(accountId, epoch) {
    revokeInvitations(accountId);
    const activationToken = newToken();
    const expires = epoch + activationTtlMs;
    db.prepare('INSERT INTO agency_account_activations(token_hash,account_id,expires_at) VALUES(?,?,?)')
      .run(hashSecret('activate', activationToken), accountId, expires);
    return { activationToken, activationExpiresAt: stamp(expires) };
  }

  function createSession(account, epoch) {
    const sessionToken = newToken();
    const expires = epoch + sessionTtlMs;
    db.prepare('INSERT INTO agency_account_sessions(token_hash,account_id,auth_generation,created_at,expires_at) VALUES(?,?,?,?,?)')
      .run(hashSecret('session', sessionToken), account.id, account.authGeneration, epoch, expires);
    return { sessionToken, expiresAt: stamp(expires), actor: actorFor(account) };
  }

  function command(actor, input) {
    requireManager(actor);
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('缺少账户操作内容。');
    const action = input.action;
    if (!['invite', 'update', 'reset', 'disable', 'enable', 'revoke_sessions'].includes(action)) fail('不支持该账户操作。');
    const epoch = now();
    sweep(epoch);
    if (action === 'invite') {
      const username = accountUsername(input.username);
      const displayName = accountDisplayName(input.displayName);
      const binding = authorization(input);
      return transaction(() => {
        if (byUsername(username)) fail('该账号名已存在。', 409);
        const id = 'agency-user-' + randomUUID();
        const at = stamp(epoch);
        db.prepare("INSERT INTO agency_accounts(id,username,display_name,roles,overrides,supplier_ids,client_ids,status,created_at,updated_at) "
          + "VALUES(?,?,?,?,?,?,?,'pending',?,?)").run(id, username, displayName, JSON.stringify(binding.roles),
          JSON.stringify(binding.overrides), JSON.stringify(binding.supplierIds), JSON.stringify(binding.clientIds), at, at);
        db.prepare('UPDATE agency_accounts SET assigned_projects=? WHERE id=?').run(JSON.stringify(binding.assignedProjects),id);
        const activation = createInvitation(id, epoch);
        audit(actor.id, id, 'invite', epoch);
        return { ok: true, account: projection(byId(id)), ...activation };
      });
    }

    const id = input.id;
    if (id === 'bootstrap' || (actor.source === 'bootstrap' && id === actor.id)) fail('小柏原管理员由现有身份服务管理，不能在此更改。', 403);
    if (typeof id !== 'string' || !id || id.length > 128) fail('请选择有效账户。');
    return transaction(() => {
      const account = byId(id);
      if (!account) fail('未找到该账户。', 404);
      let activation = {};
      const at = stamp(epoch);
      if (action === 'update') {
        const username = has(input, 'username') ? accountUsername(input.username) : account.username;
        const displayName = has(input, 'displayName') ? accountDisplayName(input.displayName) : account.displayName;
        const existing = byUsername(username);
        if (existing && existing.id !== id) fail('该账号名已存在。', 409);
        const binding = authorization(input, account);
        if(actor.id===id&&binding.roles.some(r=>staffRoles.has(r)))fail('不能把当前管理账号改为员工，请先创建独立账号。');
        db.prepare('UPDATE agency_accounts SET assigned_projects=? WHERE id=?').run(JSON.stringify(binding.assignedProjects),id);
        db.prepare('UPDATE agency_accounts SET username=?,display_name=?,roles=?,overrides=?,supplier_ids=?,client_ids=?,'
          + 'auth_generation=auth_generation+1,updated_at=? WHERE id=?').run(username, displayName,
          JSON.stringify(binding.roles), JSON.stringify(binding.overrides), JSON.stringify(binding.supplierIds),
          JSON.stringify(binding.clientIds), at, id);
        revokeSessions(id);
        if (account.status === 'pending') activation = createInvitation(id, epoch);
      } else if (action === 'reset') {
        if (account.status === 'disabled') fail('请先启用该账户，再发放重置邀请。', 409);
        db.prepare("UPDATE agency_accounts SET status='pending',password_hash=NULL,auth_generation=auth_generation+1,updated_at=? WHERE id=?")
          .run(at,id);
        revokeSessions(id);
        activation = createInvitation(id, epoch);
      } else if (action === 'disable') {
        db.prepare("UPDATE agency_accounts SET status='disabled',auth_generation=auth_generation+1,updated_at=? WHERE id=?").run(at,id);
        revokeSessions(id);
        revokeInvitations(id);
      } else if (action === 'enable') {
        if (account.status !== 'disabled') fail('该账户未被停用。', 409);
        const status = account.passwordHash ? 'active' : 'pending';
        db.prepare('UPDATE agency_accounts SET status=?,auth_generation=auth_generation+1,updated_at=? WHERE id=?').run(status,at,id);
        revokeSessions(id);
        if (status === 'pending') activation = createInvitation(id, epoch);
      } else {
        db.prepare('UPDATE agency_accounts SET auth_generation=auth_generation+1,updated_at=? WHERE id=?').run(at,id);
        revokeSessions(id);
      }
      audit(actor.id, id, action, epoch);
      return { ok: true, account: projection(byId(id)), ...activation };
    });
  }

  function bumpAttempts(entries, epoch) {
    sweep(epoch);
    transaction(() => {
      const find = db.prepare('SELECT attempts,expires_at FROM agency_account_attempts WHERE attempt_hash=?');
      const records = entries.map(({ key, limit }) => {
        const row = find.get(key);
        const current = row && row.expires_at > epoch ? row : null;
        if (current?.attempts >= limit) fail('尝试次数过多，请稍后再试。', 429, {
          retryAfter: Math.max(1, Math.ceil((current.expires_at - epoch) / 1000)),
        });
        return { key, count: (current?.attempts || 0) + 1, expires: current?.expires_at || epoch + ATTEMPT_WINDOW };
      });
      const write = db.prepare('INSERT INTO agency_account_attempts(attempt_hash,attempts,expires_at) VALUES(?,?,?) '
        + 'ON CONFLICT(attempt_hash) DO UPDATE SET attempts=excluded.attempts,expires_at=excluded.expires_at');
      for (const record of records) write.run(record.key, record.count, record.expires);
    });
  }

  function networkKey(value) {
    return (typeof value === 'string' ? value.trim().slice(0, 120) : '') || 'unspecified';
  }
  async function derive(password, salt) {
    if (activeKdfs >= MAX_KDF_CONCURRENCY) fail('认证请求过多，请稍后重试。', 429, { retryAfter: 2 });
    activeKdfs++;
    try { return await scryptAsync(password, salt, HASH_LENGTH, SCRYPT_OPTIONS); }
    finally { activeKdfs--; }
  }

  async function encodePassword(password) {
    const salt = randomBytes(16);
    const hash = await derive(password, salt);
    return currentPassFormat + salt.toString('base64url') + '$' + hash.toString('base64url');
  }

  function parsedPasswordHash(encoded) {
    if (typeof encoded !== 'string' || !encoded.startsWith(currentPassFormat)) return null;
    const pieces = encoded.slice(currentPassFormat.length).split('$');
    if (pieces.length !== 2 || !/^[A-Za-z0-9_-]{22}$/.test(pieces[0]) ||
        !/^[A-Za-z0-9_-]{86}$/.test(pieces[1])) return null;
    const salt = Buffer.from(pieces[0], 'base64url');
    const hash = Buffer.from(pieces[1], 'base64url');
    return salt.length === 16 && hash.length === HASH_LENGTH ? { salt, hash } : null;
  }

  // Repeat the login check without minting another long-lived browser session.
  async function verifyMaintenance(actor,password,ip,action) {
    const row=byId(actor.id);
    if(!row||row.status!=='active'||!isWorkspaceOwner(row.id))credentialError();
    const key=hashSecret('maintenance-owner',row.id);
    bumpAttempts([{key,limit:8},{key:hashSecret('maintenance-network',networkKey(ip)),limit:40}],now());
    const stored=parsedPasswordHash(row.passwordHash);
    if(!stored||!passwordIsValid(password))credentialError();
    const check=await derive(password,stored.salt);
    const current=byId(actor.id);
    if(!timingSafeEqual(check,stored.hash)||current?.status!=='active'||
      current.authGeneration!==row.authGeneration||current.passwordHash!==row.passwordHash)credentialError();
    db.prepare('DELETE FROM agency_account_attempts WHERE attempt_hash=?').run(key);
    audit(actor.id,actor.id,action==='backup'?'backup_request':action==='filmledger'?'filmledger_import_request':action==='reset'?'reset_request':action==='restore'?'restore_request':action==='resume'?'resume_request':'migration_request',now());
  }

  async function login(input, { ip } = {}) {
    const username = normalizedUsername(input?.username);
    const usernameOk = USERNAME_PATTERN.test(username);
    const epoch = now();
    const userAttemptKey = hashSecret('login-user', usernameOk ? username : 'invalid-username');
    const ipKey = hashSecret('login-network', networkKey(ip));
    bumpAttempts([{ key: userAttemptKey, limit: 8 }, { key: ipKey, limit: 40 }], epoch);
    const row = usernameOk ? byUsername(username) : null;
    const stored = row?.status === 'active' ? parsedPasswordHash(row.passwordHash) : null;
    const passOk = passwordIsValid(input?.password);
    const check = await derive(passOk ? input.password : 'invalid-credential-placeholder', stored?.salt || dummySalt);
    const equal = timingSafeEqual(check, stored?.hash || dummyHash);
    if (!row || !stored || !passOk || !equal) credentialError();
    return transaction(() => {
      const account = byId(row.id);
      if (!account || account.status !== 'active' || account.username !== username ||
          account.authGeneration !== row.authGeneration || account.passwordHash !== row.passwordHash) credentialError();
      const at = now();
      db.prepare('DELETE FROM agency_account_attempts WHERE attempt_hash=?').run(userAttemptKey);
      audit(account.id, account.id, 'login', at);
      return createSession(account, at);
    });
  }

  async function activate(input, { ip } = {}) {
    const epoch = now();
    const key = hashSecret('activate-network', networkKey(ip));
    bumpAttempts([{ key, limit: 40 }], epoch);
    const raw = input?.token;
    if (!validToken(raw)) activationError();
    const digest = hashSecret('activate', raw);
    const lookup = instant => db.prepare("SELECT a.id FROM agency_account_activations t JOIN agency_accounts a ON a.id=t.account_id "
      + "WHERE t.token_hash=? AND t.expires_at>? AND a.status='pending'").get(digest, instant);
    const invitation = lookup(epoch);
    if (!invitation || isUnactivatedFirstOwner(invitation.id)) activationError();
    if (!passwordIsValid(input?.password)) fail('密码须包含 12–128 个字符，不能包含空字符。');
    const encoded = await encodePassword(input.password);
    return transaction(() => {
      const at = now();
      const invitation = lookup(at);
      if (!invitation || isUnactivatedFirstOwner(invitation.id)) activationError();
      const id = invitation.id;
      db.prepare("UPDATE agency_accounts SET status='active',password_hash=?,auth_generation=auth_generation+1,updated_at=? WHERE id=?")
        .run(encoded,stamp(at),id);
      revokeInvitations(id);
      revokeSessions(id);
      audit(id,id,'activate',at);
      return createSession(byId(id),at);
    });
  }

  function issueSetup() {
    return transaction(() => {
      const ownerId = availableSetupOwnerId();
      if (ownerId === null) fail('工作台已有账号或已开通，请使用现有账号登录。', 409);
      if (ownerId) revokeInvitations(ownerId);

      const token = newToken();
      const expiresAt = now() + setupLinkTtlMs;
      db.prepare('INSERT INTO agency_first_owner_setup(id,link_hash,link_expires_at) VALUES(1,?,?) '
        + 'ON CONFLICT(id) DO UPDATE SET link_hash=excluded.link_hash,link_expires_at=excluded.link_expires_at, '
        + 'session_hash=NULL,session_expires_at=NULL').run(hashSecret('setup-link', token), expiresAt);
      return { token, expiresAt: stamp(expiresAt) };
    });
  }

  function exchangeSetup(linkToken, { ip } = {}) {
    bumpAttempts([{ key: hashSecret('setup-exchange-network', networkKey(ip)), limit: 40 }], now());
    if (!validToken(linkToken)) setupError();
    const digest = hashSecret('setup-link', linkToken);
    return transaction(() => {
      const at = now();
      const link = db.prepare('SELECT 1 FROM agency_first_owner_setup WHERE link_hash=? AND link_expires_at>?')
        .get(digest, at);
      if (!link || availableSetupOwnerId() === null) setupError();

      const token = newToken();
      const expiresAt = at + setupSessionTtlMs;
      db.prepare('UPDATE agency_first_owner_setup SET link_hash=NULL,link_expires_at=NULL, '
        + 'session_hash=?,session_expires_at=? WHERE id=1').run(hashSecret('setup-session', token), expiresAt);
      return { token, expiresAt: stamp(expiresAt) };
    });
  }

  function setupSessionRow(token, at) {
    if (!validToken(token)) return null;
    return db.prepare('SELECT session_expires_at FROM agency_first_owner_setup WHERE session_hash=? AND session_expires_at>?')
      .get(hashSecret('setup-session', token), at) || null;
  }

  function setupSession(token) {
    const session = setupSessionRow(token, now());
    if (!session || availableSetupOwnerId() === null) return null;
    return { expiresAt: stamp(session.session_expires_at) };
  }

  async function completeSetup(input, { token, ip, initializeWorkspace } = {}) {
    bumpAttempts([{ key: hashSecret('setup-complete-network', networkKey(ip)), limit: 40 }], now());
    if (!setupSession(token)) setupError();
    if (initializeWorkspace !== undefined && (typeof initializeWorkspace !== 'function' || types.isAsyncFunction(initializeWorkspace))) {
      throw new TypeError('Workspace setup initializer must be synchronous.');
    }

    const username = accountUsername(input?.username ?? 'admin');
    const password = input?.password;
    if (!passwordIsValid(password) || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      fail('新管理员密码应为 12–128 位，包含英文字母和数字。');
    }
    const brand = typeof input?.brand === 'string' ? input.brand.trim() : '';
    const month = input?.month;
    if (!/^.{1,40}$/u.test(brand) || /[\x00-\x1f\x7f]/.test(input.brand) ||
        typeof month !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) {
      fail('请填写工作室名称并选择启用月份。');
    }
    const encoded = await encodePassword(password);
    return transaction(() => {
      const at = now();
      if (!setupSessionRow(token, at)) setupError();
      const reservedOwnerId = availableSetupOwnerId();
      if (reservedOwnerId === null) setupError();

      const initialized = initializeWorkspace?.({ brand, month });
      if (typeof initialized?.then === 'function') {
        if (types.isPromise(initialized)) initialized.catch(() => {});
        throw new TypeError('Workspace setup initializer must be synchronous.');
      }

      const id = reservedOwnerId || 'agency-user-' + randomUUID();
      const time = stamp(at);
      const displayName = '工作室管理员';
      if (reservedOwnerId) {
        db.prepare("UPDATE agency_accounts SET username=?,display_name=?,status='active',password_hash=?, "
          + 'auth_generation=auth_generation+1,updated_at=? WHERE id=?').run(username, displayName, encoded, time, id);
        revokeInvitations(id);
        revokeSessions(id);
      } else {
        db.prepare('INSERT INTO agency_accounts(id,username,display_name,roles,overrides,supplier_ids,client_ids, '
          + 'status,password_hash,created_at,updated_at) '
          + "VALUES(?,?,?,'[\"admin\"]','{}','[]','[]','active',?,?,?)").run(id, username, displayName, encoded, time, time);
        audit(FIRST_RUN_ACTOR, id, 'invite', at);
      }
      db.prepare('UPDATE agency_first_owner_setup SET session_hash=NULL,session_expires_at=NULL,completed_at=? WHERE id=1')
        .run(at);
      audit(id, id, 'activate', at);
      return createSession(byId(id), at);
    });
  }

  function authenticate(token) {
    if (!validToken(token)) return null;
    const epoch = now();
    const row = db.prepare("SELECT a.* FROM agency_account_sessions s JOIN agency_accounts a ON a.id=s.account_id "
      + "WHERE s.token_hash=? AND s.expires_at>? AND s.auth_generation=a.auth_generation AND a.status='active'")
      .get(hashSecret('session',token),epoch);
    return row ? actorFor(decodeAccount(row)) : null;
  }

  function logout(token) {
    if (!validToken(token)) return { ok: true };
    const digest = hashSecret('session',token);
    return transaction(() => {
      const row = db.prepare('SELECT account_id FROM agency_account_sessions WHERE token_hash=?').get(digest);
      if (row) {
        db.prepare('DELETE FROM agency_account_sessions WHERE token_hash=?').run(digest);
        audit(row.account_id,row.account_id,'logout',now());
      }
      return { ok: true };
    });
  }

  // Queue workers must observe suspension and permission changes after login.
  function currentActor(id) {
    const account = byId(id);
    return account?.status === 'active' ? actorFor(account) : null;
  }
  return { read: list, list, command, login, activate, authenticate, logout, isWorkspaceOwner, currentActor, verifyMaintenance,
    issueSetup, exchangeSetup, setupSession, completeSetup };
}
