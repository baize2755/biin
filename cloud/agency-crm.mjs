import { createHash, randomUUID } from 'node:crypto';
import { categories, isCategoryId } from '../lib/categories.mjs';
import { OWNER } from '../desktop/store.mjs';

export const CRM_STAGES = Object.freeze(['brief', 'proposal', 'quote', 'negotiation', 'won', 'lost']);
const STAGE_LABELS = new Map([
  ['Brief', 'brief'], ['提案', 'proposal'], ['报价', 'quote'], ['谈判', 'negotiation'],
  ['赢单', 'won'], ['输单', 'lost'],
]);
const CLOSED = new Set(['won', 'lost']);
const ACTIVITY_KINDS = new Set(['call', 'meeting', 'message', 'email', 'other']);
const LEAD_SOURCES = new Set(['客户复购','朋友转介绍','代理公司','微信','小红书','抖音','活动现场','主动开发','官网','其他']);
const MAX_CENTS = 1_000_000_000_000;
const BRIEF_FIELDS = ['objective', 'audience', 'deliverables', 'channels', 'timing', 'budgetNotes', 'notes'];
const MASTER_TABLES = { brand: 'agency_crm_brands', department: 'agency_crm_departments', person: 'agency_crm_people' };
const MASTER_ACTIONS = new Set(['save_client', 'save_brand', 'save_department', 'save_person']);
const APPROVAL_ACTIONS = new Set(['approve_quote', 'mark_won', 'mark_lost']);
const ADMIN_ACTIONS = new Set([...MASTER_ACTIONS, ...APPROVAL_ACTIONS]);
const controlled = actor => Array.isArray(actor?.permissions);
const can = (actor, permission) => controlled(actor) ? actor.permissions.includes(permission) : actor?.role === 'admin';
const supervisesSales = actor => can(actor, 'sales.approve');
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS agency_crm_state (
    id INTEGER PRIMARY KEY CHECK (id=1), revision INTEGER NOT NULL
  );
  INSERT OR IGNORE INTO agency_crm_state (id,revision) VALUES (1,0);
  CREATE TABLE IF NOT EXISTS agency_crm_leads (
    id TEXT PRIMARY KEY NOT NULL, created_by TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS agency_crm_leads_actor ON agency_crm_leads(created_by,updated_at);
  CREATE TABLE IF NOT EXISTS agency_crm_clients (
    id TEXT PRIMARY KEY NOT NULL, contact_id TEXT UNIQUE NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agency_crm_brands (
    id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL REFERENCES agency_crm_clients(id),
    data TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agency_crm_departments (
    id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL REFERENCES agency_crm_clients(id),
    data TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agency_crm_people (
    id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL REFERENCES agency_crm_clients(id),
    data TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS agency_crm_opportunities (
    id TEXT PRIMARY KEY NOT NULL, client_id TEXT NOT NULL REFERENCES agency_crm_clients(id),
    created_by TEXT NOT NULL, stage TEXT NOT NULL CHECK (stage IN ('brief','proposal','quote','negotiation','won','lost')),
    project_id TEXT UNIQUE, data TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS agency_crm_opportunities_actor ON agency_crm_opportunities(created_by,updated_at);
  CREATE TABLE IF NOT EXISTS agency_crm_quotes (
    id TEXT PRIMARY KEY NOT NULL, opportunity_id TEXT NOT NULL REFERENCES agency_crm_opportunities(id),
    version INTEGER NOT NULL CHECK (version > 0), status TEXT NOT NULL CHECK (status IN ('draft','submitted','approved')),
    data TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE (opportunity_id,version)
  );
  CREATE TABLE IF NOT EXISTS agency_crm_activities (
    id TEXT PRIMARY KEY NOT NULL, opportunity_id TEXT NOT NULL REFERENCES agency_crm_opportunities(id),
    created_at TEXT NOT NULL, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS agency_crm_activities_opportunity ON agency_crm_activities(opportunity_id,created_at);
  CREATE TABLE IF NOT EXISTS agency_crm_audit (
    id TEXT PRIMARY KEY NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL, entity_id TEXT NOT NULL, at TEXT NOT NULL
  );
`;

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const parse = row => row ? JSON.parse(row.data) : null;
const has = (record, key) => Object.hasOwn(record, key);
const normalizedName = name => String(name || '').trim().normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
const newId = prefix => prefix + '-' + randomUUID();
const stableId = (prefix, key) => prefix + '-' + createHash('sha256').update(key).digest('hex').slice(0, 40);

function field(value, label, max = 160, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string') fail(label + '必须是文字。');
  const result = value.trim();
  if ((required && !result) || result.length > max || result.includes('\u0000')) fail('请核对' + label + '。');
  return result;
}
function category(value) {
  if(value===undefined||value===null||value==='')return '';
  if(typeof value!=='string'||!isCategoryId(value))fail('请选择有效的项目类别。');
  return value;
}
const driveOwner=actor=>actor?.source==='local'&&actor.roles?.includes('admin')&&['accounts.manage','settings.manage','finance.read','procurement.approve','sales.read'].every(p=>can(actor,p));
function identifier(value, label, required = false) {
  const result = field(value, label, 100, required);
  if (result && !/^[\w-]+$/.test(result)) fail('无效的' + label + '。');
  return result;
}
function date(value, label) {
  const result = field(value, label, 10);
  if (!result) return '';
  const parsed = new Date(result + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || !Number.isFinite(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== result) fail('请选择有效的' + label + '。');
  return result;
}
function integer(value, label, max, defaultValue = 0) {
  if (value == null || value === '') return defaultValue;
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d{1,15}$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) > max) {
    fail('请核对' + label + '，必须是 0 到 ' + max + ' 之间的整数。');
  }
  return Number(text);
}
function money(value, label) { return integer(value, label, MAX_CENTS); }
function email(value) {
  const result = field(value, '邮箱', 254);
  if (result && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail('请输入有效的邮箱。');
  return result;
}
function allowActor(actor) {
  if (!actor || typeof actor.id !== 'string' || !actor.id.trim() || actor.id.length > 320) fail('请先登录经营后台。', 401);
  if (controlled(actor) ? !can(actor,'sales.read') : actor.role !== 'admin' && actor.role !== 'companion') {
    fail('当前身份没有客户与商机查看权限。', 403);
  }
}
function displayName(actor) {
  return [actor.name, actor.displayName].find(value => typeof value === 'string' && value.trim())?.trim().slice(0, 120)
    || (actor.role === 'admin' ? '管理员' : '我（配套端）');
}
function opportunityStage(value) {
  const original = field(value, '商机阶段', 30);
  const stage = STAGE_LABELS.get(original) || original || 'brief';
  if (!CRM_STAGES.includes(stage) || CLOSED.has(stage)) fail('请通过赢单或输单操作关闭商机。');
  return stage;
}
function normalizeBrief(value, previous = {}) {
  if (value == null) return { ...previous };
  if (typeof value !== 'object' || Array.isArray(value)) fail('请按分项填写 Brief。');
  return Object.fromEntries(BRIEF_FIELDS.map(key =>
    [key, field(has(value, key) ? value[key] : previous[key], 'Brief 内容', 3000)]));
}
function quoteLines(items) {
  if (!Array.isArray(items) || !items.length || items.length > 80) fail('报价明细须有 1 至 80 项服务。');
  let amountCents = 0;
  const results = items.map(source => {
    if (!source || typeof source !== 'object' || Array.isArray(source)) fail('报价明细格式无效。');
    const service = field(source.service, '服务名称', 160, true);
    const unit = field(source.unit, '计量单位', 32) || '项';
    const raw = typeof source.quantity === 'number' ? String(source.quantity) : source.quantity;
    if (typeof raw !== 'string' || !/^\d{1,6}(?:\.\d{1,3})?$/.test(raw)) fail('数量应大于零，最多保留三位小数。');
    const [whole, decimal = ''] = raw.split('.');
    const thousandths = Number(whole) * 1000 + Number(decimal.padEnd(3, '0'));
    if (!thousandths) fail('数量应大于零。');
    if (!has(source, 'unitPriceCents') || source.unitPriceCents == null || source.unitPriceCents === '') fail('请填写服务单价。');
    const unitPriceCents = money(source.unitPriceCents, '服务单价（分）');
    const subtotal = (BigInt(thousandths) * BigInt(unitPriceCents) + 500n) / 1000n;
    if (subtotal > BigInt(MAX_CENTS)) fail('单项报价金额超出范围。');
    const subtotalCents = Number(subtotal);
    amountCents += subtotalCents;
    if (amountCents > MAX_CENTS) fail('报价合计金额超出范围。');
    return { service, quantity: thousandths / 1000, unit, unitPriceCents, amountCents: subtotalCents };
  });
  return { items: results, amountCents };
}

export function createAgencyCRM({ store, saveOps, drive, now = Date.now, onProjectWon }) {
  const db = store.sqlite;
  db.exec(SCHEMA);
  let queue = Promise.resolve();

  const revision = () => db.prepare('SELECT revision FROM agency_crm_state WHERE id=1').get().revision;
  const timestamp = () => new Date(now()).toISOString();
  const localDate = () => new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(now()));
  const official = (kind, id) => parse(db.prepare(
    'SELECT data FROM ledger_records WHERE owner=? AND kind=? AND id=?'
  ).get(OWNER, kind, id));
  const officialList = kind => db.prepare(
    'SELECT data FROM ledger_records WHERE owner=? AND kind=? ORDER BY id'
  ).all(OWNER, kind).map(parse);
  const getClient = id => parse(db.prepare('SELECT data FROM agency_crm_clients WHERE id=?').get(id));
  const getOpportunity = id => parse(db.prepare('SELECT data FROM agency_crm_opportunities WHERE id=?').get(id));
  const getQuote = id => parse(db.prepare('SELECT data FROM agency_crm_quotes WHERE id=?').get(id));
  const latestQuote = opportunityId => parse(db.prepare(
    'SELECT data FROM agency_crm_quotes WHERE opportunity_id=? ORDER BY version DESC LIMIT 1'
  ).get(opportunityId));
  const sameOpportunity = (actor, record) => supervisesSales(actor) || record.createdBy === actor.id;
  const projectSummary = project => ({ id: project.id, categoryId: project.categoryId || '', name: project.name, code: project.code || '',
    clientId: project.contactId || '', status: project.status || '' });
  const contactSummary = contact => ({ id: contact.id, name: contact.name, role: contact.role || '' });
  const projectLink = opportunity => opportunity.projectId ? official('project', opportunity.projectId) : null;

  function checkRevision(request) {
    if (!has(request, 'revision')) return;
    if (!Number.isInteger(request.revision) || request.revision < 0) fail('数据版本无效。');
    if (request.revision !== revision()) fail('经营资料已更新，请刷新后再保存。', 409);
  }

  function commit(actor, type, entityId, operations) {
    db.exec('BEGIN IMMEDIATE');
    try {
      operations();
      db.prepare('INSERT INTO agency_crm_audit(id,action,actor,entity_id,at) VALUES (?,?,?,?,?)')
        .run(randomUUID(), type, actor.id, entityId, timestamp());
      db.prepare('UPDATE agency_crm_state SET revision=revision+1 WHERE id=1').run();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function result(id, extra = {}) { return { ok: true, id, revision: revision(), ...extra }; }

  function read(actor) {
    allowActor(actor);
    const admin = supervisesSales(actor);
    const mayWrite = controlled(actor) ? can(actor,'sales.write') : true;
    const manageMaster = controlled(actor) ? mayWrite : admin;
    const mayReadProjects = controlled(actor) ? can(actor,'project.read') : true;
    const leads = (admin
      ? db.prepare('SELECT data FROM agency_crm_leads ORDER BY updated_at DESC,id').all()
      : db.prepare('SELECT data FROM agency_crm_leads WHERE created_by=? ORDER BY updated_at DESC,id').all(actor.id))
      .map(parse).map(({createdBy,materials,history=[], ...lead}) => ({...lead,
        history:driveOwner(actor)?history:history.map(({materials:privateFiles,...entry})=>entry),
        ...(materials?.length&&driveOwner(actor)?{materials}:{}), ...(admin ? {createdBy} : {})}));
    const actualContacts = officialList('contact');
    const contactById = new Map(actualContacts.map(contact => [contact.id, contact]));
    const actualProjects = officialList('project');
    const projectsById = new Map(actualProjects.map(project => [project.id, project]));
    const visibleRows = admin
      ? db.prepare('SELECT data FROM agency_crm_opportunities ORDER BY updated_at DESC,id').all()
      : db.prepare('SELECT data FROM agency_crm_opportunities WHERE created_by=? ORDER BY updated_at DESC,id').all(actor.id);
    const opportunities = visibleRows.map(parse).map(o => {
      const { createdBy, ...record } = o;
      const project = projectsById.get(o.projectId);
      return { ...record, ...(project&&mayReadProjects?{categoryId:project.categoryId || record.categoryId || ''}:{}), ...(admin ? { createdBy } : {}), canEdit: mayWrite && !CLOSED.has(o.stage), canApprove: admin && !CLOSED.has(o.stage),
        ledgerMissing: !contactById.has(o.clientId), projectMissing: Boolean(o.projectId && (!project || project.contactId !== o.clientId)) };
    });
    const visibleIds = new Set(opportunities.map(o => o.id));
    const clientIds = new Set(opportunities.map(o => o.clientId));
    const quoteRows = admin
      ? db.prepare('SELECT data FROM agency_crm_quotes ORDER BY updated_at DESC,version DESC,id').all()
      : db.prepare('SELECT q.data FROM agency_crm_quotes q JOIN agency_crm_opportunities o ON o.id=q.opportunity_id WHERE o.created_by=? ORDER BY q.updated_at DESC,q.version DESC,q.id').all(actor.id);
    const quotesByOpportunity = new Map();
    const versions = quoteRows.map(parse);
    for (const quote of versions) {
      quotesByOpportunity.set(quote.opportunityId, Math.max(quote.version, quotesByOpportunity.get(quote.opportunityId) || 0));
    }
    const clients = db.prepare('SELECT data FROM agency_crm_clients ORDER BY updated_at DESC,id').all().map(parse)
      .map(client => ({ ...client, name: contactById.get(client.contactId)?.name || client.name,
        notes: admin || clientIds.has(client.id) ? client.notes : '', ledgerMissing: !contactById.has(client.contactId) }));
    const master = kind => db.prepare('SELECT data FROM ' + MASTER_TABLES[kind] + ' ORDER BY updated_at DESC,id').all()
      .map(parse).filter(record => kind !== 'person' || admin || clientIds.has(record.clientId));
    const linkedIds = new Set(opportunities.map(o => o.projectId).filter(Boolean));
    const activities = admin
      ? db.prepare('SELECT data FROM agency_crm_activities ORDER BY created_at DESC,id').all()
      : db.prepare('SELECT a.data FROM agency_crm_activities a JOIN agency_crm_opportunities o ON o.id=a.opportunity_id WHERE o.created_by=? ORDER BY a.created_at DESC,a.id').all(actor.id);
    return { ok: true, role: actor.role, permissions: controlled(actor) ? actor.permissions : null, actorId: actor.id, actorName: displayName(actor), revision: revision(), ledgerRevision: store.revision(),
      categories: categories.map(({id,name})=>({id,name})),
      leads, clients, brands: master('brand'), departments: master('department'), people: master('person'),
      ledgerContacts: manageMaster ? actualContacts.filter(c=>!controlled(actor)||c.role==='客户').map(contactSummary) : [],
      projects: mayReadProjects ? actualProjects.filter(p => admin || linkedIds.has(p.id)).map(projectSummary) : [],
      opportunities, activities: activities.map(parse),
      quotes: versions.filter(q => visibleIds.has(q.opportunityId)).map(q => ({ ...q, current: q.version === quotesByOpportunity.get(q.opportunityId) })),
    };
  }

  function currentClient(id) {
    const client = getClient(id);
    if (!client) fail('请选择已建档客户。', 404);
    if (!official('contact', client.contactId)) fail('该客户的原账本往来方不存在，请先核对原账本。', 409);
    return client;
  }
  function oneMaster(kind, id) {
    return id ? parse(db.prepare('SELECT data FROM ' + MASTER_TABLES[kind] + ' WHERE id=?').get(id)) : null;
  }
  function ownMaster(kind, id, clientId) {
    const entity = oneMaster(kind, id);
    if (id && (!entity || entity.clientId !== clientId)) fail('选择的品牌、部门或联系人不属于当前客户。');
    return entity;
  }
  function closeCheck(value) {
    if (CLOSED.has(value.stage)) fail('该商机已关闭，不能再修改。', 409);
  }
  function requireOpportunity(id, actor) {
    const value = getOpportunity(id);
    if (!value || !sameOpportunity(actor, value)) fail('未找到可访问的商机。', 404);
    return value;
  }
  function requireQuote(id, actor) {
    const quote = getQuote(id);
    if (!quote) fail('未找到可访问的报价。', 404);
    const opportunity = requireOpportunity(quote.opportunityId, actor);
    return { quote, opportunity };
  }
  function saveOpportunityRow(row) {
    db.prepare('INSERT INTO agency_crm_opportunities(id,client_id,created_by,stage,project_id,data,updated_at) VALUES(?,?,?,?,?,?,?) '
      + 'ON CONFLICT(id) DO UPDATE SET client_id=excluded.client_id,stage=excluded.stage,project_id=excluded.project_id,data=excluded.data,updated_at=excluded.updated_at')
      .run(row.id, row.clientId, row.createdBy, row.stage, row.projectId || null, JSON.stringify(row), row.updatedAt);
  }
  // Unqualified leads stay outside the official contact ledger. A conversion is
  // the only lead operation that can insert a contact in that ledger.
  function putLead(row) {
    db.prepare('INSERT INTO agency_crm_leads(id,created_by,data,updated_at) VALUES(?,?,?,?) '
      + 'ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at')
      .run(row.id,row.createdBy,JSON.stringify(row),row.updatedAt);
  }
  function leadFor(actor,id) {
    const row=parse(db.prepare('SELECT data FROM agency_crm_leads WHERE id=?').get(id));
    if(!row || !sameOpportunity(actor,row)) fail('未找到可访问的线索。',404);
    return row;
  }
  function leadMaterials(actor,input,old){
    if(!has(input,'materialIds'))return old?.materials || [];
    if(!driveOwner(actor)||!drive)fail('仅限工作台管理员关联云盘原件。',403);
    if(!Array.isArray(input.materialIds)||input.materialIds.length>8)fail('单条线索最多关联 8 个文件。');
    let size=0;
    return [...new Set(input.materialIds)].map(id=>{
      if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))fail('客户材料编号无效。');
      const info=drive.readPrivate(id);
      size+=info.bytes.length;
      if(size>24*1024*1024||info.bytes.length>8*1024*1024)fail('线索材料单个不超过 8 MB，合计不超过 24 MB。',413);
      return {id,name:info.name,mime:info.mime,size:info.bytes.length};
    });
  }
  // Keep scheduling and administrative changes out of activity counts, including
  // after conversion. Only an actual communication belongs in lead.history.
  function timelineChange(actor,old,at,summary,note){
    return [{id:newId('leadchange'),note,date:localDate(),createdAt:at,actorName:displayName(actor),
      followUpDate:'',summary},...(old.changes||[])];
  }
  function setFollowup(actor,input){
    if(!has(input,'revision'))fail('请先刷新日历再调整联系日期。',409);
    const followUpDate=date(input.followUpDate,'下次联系日期');
    if(!followUpDate||!['lead','opportunity'].includes(input.kind))fail('请选择可调整的联系日期。');
    const id=identifier(input.id,'跟进编号',true);
    const lead=input.kind==='lead';
    const old=lead?leadFor(actor,id):requireOpportunity(id,actor);
    if(lead&&old.status!=='open')fail('只有跟进中的线索可调整日期。',409);
    if(!lead)closeCheck(old);
    if(old.followUpDate===followUpDate)return result(id,{followUpDate});
    const row={...old,followUpDate,updatedAt:timestamp()};
    row.changes=timelineChange(actor,old,row.updatedAt,'调整跟进日期',(old.followUpDate||'未排期')+' → '+followUpDate);
    commit(actor,'set_followup',id,()=>lead?putLead(row):saveOpportunityRow(row));
    return result(id,{followUpDate});
  }
  function editLead(actor,input,action) {
    const id=identifier(input.id,'线索编号',action!=='save_lead');
    const old=id?leadFor(actor,id):null;
    if(old?.status==='converted') fail('已转商机，请在商机里继续跟进。',409);
    if(old?.status==='archived' && action!=='archive_lead') fail('请先恢复这条线索。',409);
    const at=timestamp(), followUpDate=has(input,'followUpDate')?date(input.followUpDate,'下次联系日期'):old?.followUpDate||'';
    let next;
    if(action==='archive_lead') {
      if(typeof input.archived!=='boolean') fail('请选择归档或恢复。');
      next={...old,updatedAt:at,status:input.archived?'archived':'open'};
      if(next.status!==old.status)next.changes=timelineChange(actor,old,at,input.archived?'归档线索':'恢复线索',old.title);
    } else if(action==='touch_lead') {
      const note=field(input.note,'沟通记录',2200,true);
      const phase=input.phase??old.phase??'brief';
      if(!['brief','proposal','submitted','waiting','paused','won','lost'].includes(phase))fail('请选择线索阶段。');
      const step=field(input.next??old.next,'下一步',120)||'';
      const scheduled=phase==='lost'?'':followUpDate;
      const key=identifier(input.requestId,'保存请求编号');
      const entryId=key?stableId('leadnote',actor.id+'|'+id+'|'+key):newId('leadnote');
      if(key&&old.history.some(row=>row.id===entryId))fail('这次跟进已保存，请刷新查看。',409);
      const entry={id:entryId,note,date:localDate(),createdAt:at,actorName:displayName(actor),followUpDate:scheduled,phase,next:step};
      if(has(input,'materialIds'))entry.materials=leadMaterials(actor,input,null);
      for(const [name,label,limit] of [['company','客户名称',160],['person','联系人',140],['contact','联系方式',140]]){
        const value=field(input[name],label,limit);
        if(value)entry[name]=value;
      }
      next={...old,phase,next:step,history:[entry,...old.history],followUpDate:scheduled,updatedAt:at};
      // A different contact belongs to this conversation. Never pair a new
      // phone with the old person's name, or silently reassign a company.
      const compatible=(!entry.company||!old.company||entry.company===old.company)
        &&(!entry.person||!old.person||entry.person===old.person)
        &&(!entry.contact||!old.contact||entry.contact===old.contact);
      if(compatible){
        if(!old.company&&entry.company)next.company=entry.company;
        if(!old.person&&entry.person&&(!old.contact||entry.contact===old.contact))next.person=entry.person;
        if(!old.contact&&entry.contact&&(!old.person||entry.person===old.person))next.contact=entry.contact;
      }
    } else {
      const data={...old,...input};
      const source=field(data.source,'来源',50)||'其他';
      if(!LEAD_SOURCES.has(source)) fail('请从线索来源中选择。');
      const key=identifier(input.requestId,'保存请求编号');
      const leadId=id||(key?stableId('lead',actor.id+'|'+key):newId('lead'));
      if(!id&&key&&db.prepare('SELECT 1 FROM agency_crm_leads WHERE id=?').get(leadId)) fail('这次新增已完成，请刷新查看。',409);
      next={id:leadId,source,categoryId:category(data.categoryId),materials:leadMaterials(actor,input,old),status:'open',createdBy:old?.createdBy||actor.id,owner:old?.owner||displayName(actor),
        title:field(data.title,'线索内容',160,true),company:field(data.company,'客户名称',160),
        person:field(data.person,'联系人',140),contact:field(data.contact,'联系方式',140),
        notes:field(data.notes,'需求备注',2000),expectedCents:integer(data.expectedCents,'预计金额（分）',MAX_CENTS,null),
        phase:old?.phase||'brief',next:old?.next||'',history:old?.history||[],changes:old?.changes||[],createdAt:old?.createdAt||at,updatedAt:at,followUpDate};
      if(old&&old.followUpDate!==followUpDate)next.changes=timelineChange(actor,old,at,'调整跟进日期',
        (old.followUpDate||'未排期')+' → '+(followUpDate||'未排期'));
    }
    commit(actor,action,next.id,()=>putLead(next));
    return result(next.id);
  }
  async function convertLead(actor,input) {
    const lead=leadFor(actor,identifier(input.id,'线索编号',true));
    if(lead.status!=='open') fail('该线索已归档或转为商机，请刷新查看。',409);
    const canMaintain=controlled(actor)?can(actor,'sales.write'):supervisesSales(actor);
    const clientId=identifier(input.clientId,'客户编号'), name=field(input.company,'客户公司全称',160,!clientId);
    const at=timestamp(),id=stableId('opp',lead.id);
    const title=field(input.title??lead.title,'商机名称',160,true);
    const followUpDate=date(input.followUpDate??lead.followUpDate,'下次跟进日期');
    const stage=opportunityStage(input.stage);
    const selected=identifier(input.personId,'联系人编号');
    if(!clientId && selected)fail('请先选择现有客户。');
    if(!clientId && !canMaintain) fail('请选择已建档的客户。',403);
    let client=clientId?currentClient(clientId):null, insertContact=false;
    if(!client) {
      const matches=officialList('contact').filter(r=>normalizedName(r.name)===normalizedName(name));
      if(matches.length>1||matches[0]&&matches[0].role!=='客户')fail('往来方有重名或角色冲突，请先在客户档案里关联正确的公司。',409);
      const contactId=matches[0]?.id||stableId('crm-client',normalizedName(name));
      if(getClient(contactId))fail('客户已经建档，请在现有客户中选择。',409);
      insertContact=!matches.length;
      if(insertContact&&official('contact',contactId))fail('往来方信息已经变动，请先核对客户。',409);
      client={id:contactId,contactId,name:matches[0]?.name||name,notes:'',createdAt:at,updatedAt:at};
    }
    let person=selected?ownMaster('person',selected,client.id):null;
    let newPerson=false;
    if(!person&&lead.person&&input.createPerson===true) {
      if(!canMaintain)fail('当前身份不能新建联系人。',403);
      const names=db.prepare('SELECT data FROM agency_crm_people WHERE client_id=?').all(client.id).map(parse);
      if(names.some(p=>normalizedName(p.name)===normalizedName(lead.person)))fail('已有同名联系人，请选择原联系人或取消新建。',409);
      const phone=/^[+()\d\s-]{5,40}$/.test(lead.contact)?lead.contact:'';
      const mail=/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(lead.contact)?lead.contact:'';
      person={id:newId('person'),clientId:client.id,name:lead.person,brandId:'',departmentId:'',jobTitle:'',
        phone,email:mail,notes:mail||phone?'':lead.contact,createdAt:at,updatedAt:at};
      newPerson=true;
    }
    const opp={id,clientId:client.id,title,stage,categoryId:category(input.categoryId??lead.categoryId),leadId:lead.id,source:lead.source,owner:lead.owner,personId:person?.id||'',
      brandId:person?.brandId||'',departmentId:person?.departmentId||'',expectedCents:lead.expectedCents,followUpDate,
      closeDate:'',probability:null,note:'',currency:'CNY',brief:normalizeBrief({notes:lead.notes}),lossReason:'',
      approvedQuoteId:'',projectId:'',createdBy:lead.createdBy,createdAt:at,updatedAt:at};
    if(insertContact) {
      const record={id:client.id,kind:'contact',name:client.name,role:'客户'};
      await saveOps([{action:'save',record}],store.revision(),'线索转商机：新建客户往来方');
      if(!official('contact',client.id))fail('客户往来方未保存，请重试。',409);
    }
    // Ledger saves have their own revision and transaction. Identity is
    // deterministic, so a retry after interruption can re-use that contact.
    commit(actor,'convert_lead',lead.id,()=>{
      if(!clientId)db.prepare('INSERT INTO agency_crm_clients(id,contact_id,data,updated_at) VALUES (?,?,?,?)')
        .run(client.id,client.id,JSON.stringify(client),at);
      if(newPerson)db.prepare('INSERT INTO agency_crm_people(id,client_id,data,updated_at) VALUES (?,?,?,?)')
        .run(person.id,client.id,JSON.stringify(person),at);
      saveOpportunityRow(opp);
      for(const {materials:privateFiles,...row} of lead.history) {
        const activity={...row,kind:'other',opportunityId:id};
        db.prepare('INSERT INTO agency_crm_activities(id,opportunity_id,created_at,data) VALUES(?,?,?,?)')
          .run(activity.id,id,activity.createdAt,JSON.stringify(activity));
      }
      putLead({...lead,status:'converted',opportunityId:id,updatedAt:at,changes:timelineChange(actor,lead,at,'转为商机',title)});
    });
    return result(id,{clientId:client.id,leadId:lead.id,ledgerRevision:store.revision()});
  }
  function saveQuoteRow(row) {
    db.prepare('INSERT INTO agency_crm_quotes(id,opportunity_id,version,status,data,updated_at) VALUES(?,?,?,?,?,?) '
      + 'ON CONFLICT(id) DO UPDATE SET status=excluded.status,data=excluded.data,updated_at=excluded.updated_at')
      .run(row.id, row.opportunityId, row.version, row.status, JSON.stringify(row), row.updatedAt);
  }

  async function saveClient(actor, input) {
    const id = identifier(input.id, '客户编号');
    const requestedContactId = identifier(input.contactId, '往来方编号');
    const name = field(input.name, '客户公司全称', 160);
    const old = id ? getClient(id) : null;
    if (id && !old && id !== requestedContactId) fail('客户档案不存在。', 404);
    if (old && requestedContactId && old.contactId !== requestedContactId) fail('不能更换客户档案所用的原账本往来方。', 409);
    const contactId = old?.contactId || requestedContactId;
    let contact = contactId ? official('contact', contactId) : null;
    if (contactId && !contact) fail('该原账本往来方不存在。', 404);
    const notes = has(input, 'notes') ? field(input.notes, '客户备注', 3000) : old?.notes || '';
    if (contact && name && normalizedName(name) !== normalizedName(contact.name)) {
      fail('客户主名称来自原账本，如需更名请先修改原账本往来方。', 409);
    }
    if (!contact) {
      if (!name) fail('请填写客户公司全称或选择原账本往来方。');
      const matches = officialList('contact').filter(row => normalizedName(row.name) === normalizedName(name));
      if (matches.length > 1) fail('原账本有多个同名往来方，请明确选择其中一个。', 409);
      if (matches.length === 1) {
        if (matches[0].role && matches[0].role !== '客户') fail('原账本已有同名往来方，请明确选择现有记录。', 409);
        contact = matches[0];
      }
      if (!contact) {
        const record = { id: stableId('crm-client', normalizedName(name)), kind: 'contact', name, role: '客户' };
        await saveOps([{ action: 'save', record }], store.revision(), '经营后台：新建客户往来方');
        contact = official('contact', record.id);
        if (!contact) fail('未保存原账本往来方，请刷新核对后重试。', 409);
      }
    }
    const existing = getClient(contact.id);
    const at = timestamp();
    const next = { id: contact.id, contactId: contact.id, name: contact.name,
      notes: has(input, 'notes') ? notes : existing?.notes || notes,
      createdAt: existing?.createdAt || at, updatedAt: at };
    commit(actor, 'save_client', next.id, () => {
      db.prepare('INSERT INTO agency_crm_clients(id,contact_id,data,updated_at) VALUES(?,?,?,?) '
        + 'ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at')
        .run(next.id, next.contactId, JSON.stringify(next), at);
    });
    return result(next.id);
  }

  function saveMaster(actor, input, kind) {
    const requestedId = identifier(input.id, '档案编号');
    const old = oneMaster(kind, requestedId);
    if (requestedId && !old) fail('该档案已不存在。', 404);
    const data = { ...old, ...input };
    const clientId = identifier(data.clientId, '客户编号', true);
    currentClient(clientId);
    if (old && old.clientId !== clientId) fail('不能将既有档案移给另一客户。', 409);
    const id = old?.id || newId(kind);
    const name = field(data.name, '名称', 140, true);
    const notes = field(data.notes, '备注', 2400);
    const at = timestamp();
    const next = { id, clientId, name, notes, createdAt: old?.createdAt || at, updatedAt: at };
    if (kind !== 'brand') {
      next.brandId = identifier(data.brandId, '品牌编号');
      ownMaster('brand', next.brandId, clientId);
    }
    if (kind === 'person') {
      next.departmentId = identifier(data.departmentId, '部门编号');
      const department = ownMaster('department', next.departmentId, clientId);
      if (department?.brandId && next.brandId && department.brandId !== next.brandId) fail('联系人部门不属于所选品牌。');
      next.jobTitle = field(data.jobTitle, '职位', 120);
      next.email = email(data.email);
      next.phone = field(data.phone, '电话', 80);
    }
    const duplicate = db.prepare('SELECT data FROM ' + MASTER_TABLES[kind] + ' WHERE client_id=? AND id<>?').all(clientId, id)
      .map(parse).some(item => normalizedName(item.name) === normalizedName(name) &&
        (item.brandId || '') === (next.brandId || '') && (item.departmentId || '') === (next.departmentId || ''));
    if (duplicate) fail('该客户下已有同名档案。', 409);
    commit(actor, 'save_' + kind, id, () => {
      db.prepare('INSERT INTO ' + MASTER_TABLES[kind] + ' (id,client_id,data,updated_at) VALUES(?,?,?,?) '
        + 'ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at')
        .run(id, clientId, JSON.stringify(next), at);
    });
    return result(id);
  }

  function saveOpportunity(actor, input) {
    const requestedId = identifier(input.id, '商机编号');
    const old = requestedId ? requireOpportunity(requestedId, actor) : null;
    if (old) closeCheck(old);
    const data = { ...old, ...input };
    const id = old?.id || newId('opp');
    const clientId = identifier(data.clientId, '客户编号', true);
    currentClient(clientId);
    if (old && old.clientId !== clientId && latestQuote(id)) fail('已有报价的商机不能更换客户。', 409);
    const brandId = identifier(data.brandId, '品牌编号');
    const departmentId = identifier(data.departmentId, '部门编号');
    const personId = identifier(data.personId, '联系人编号');
    ownMaster('brand', brandId, clientId);
    const department = ownMaster('department', departmentId, clientId);
    const person = ownMaster('person', personId, clientId);
    if ((brandId && department?.brandId && department.brandId !== brandId)
      || (brandId && person?.brandId && person.brandId !== brandId)
      || (departmentId && person?.departmentId && person.departmentId !== departmentId)) fail('所选品牌、部门与联系人不匹配。');
    const at = timestamp();
    const owner = supervisesSales(actor) ? field(data.owner, '负责人', 120) || displayName(actor)
      : old?.owner || displayName(actor);
    const row = { id, categoryId:category(data.categoryId), title: field(data.title, '商机名称', 160, true), clientId, brandId, departmentId, personId,
      ...(old?.leadId?{leadId:old.leadId,source:old.source}:{}),
      stage: opportunityStage(data.stage), owner, expectedCents: integer(data.expectedCents, '预计金额（分）',MAX_CENTS,null),
      followUpDate: date(data.followUpDate, '下次跟进日期'), closeDate: date(data.closeDate, '预计成交日期'),
      probability: integer(data.probability, '成交概率', 100, null),
      note: field(data.note, '跟进说明', 2400), currency: 'CNY',
      brief: normalizeBrief(input.brief, old?.brief), lossReason: '',
      approvedQuoteId: old?.approvedQuoteId || '', projectId: '', createdBy: old?.createdBy || actor.id,
      createdAt: old?.createdAt || at, updatedAt: at };
    commit(actor, 'save_opportunity', id, () => saveOpportunityRow(row));
    return result(id);
  }
  function saveBrief(actor, input) {
    const opportunity = requireOpportunity(identifier(input.id, '商机编号', true), actor);
    closeCheck(opportunity);
    currentClient(opportunity.clientId);
    if (!input.brief) fail('请填写 Brief。');
    const next = { ...opportunity, brief: normalizeBrief(input.brief, opportunity.brief), updatedAt: timestamp() };
    commit(actor, 'save_brief', opportunity.id, () => saveOpportunityRow(next));
    return result(opportunity.id);
  }
  function saveFollowup(actor, input) {
    const opportunity = requireOpportunity(identifier(input.id, '商机编号', true), actor);
    closeCheck(opportunity);
    currentClient(opportunity.clientId);
    const kind = field(input.kind, '跟进方式', 24) || 'other';
    if (!ACTIVITY_KINDS.has(kind)) fail('请选择有效的跟进方式。');
    const today = localDate();
    const touchedOn = date(input.date, '联系日期') || today;
    if (touchedOn > today) fail('实际联系日期不能在未来。');
    const nextDay = has(input, 'followUpDate') ? date(input.followUpDate, '下次跟进日期') : opportunity.followUpDate;
    const at = timestamp();
    const activity = { id: newId('activity'), opportunityId: opportunity.id, kind,
      note: field(input.note, '跟进记录', 2400, true), date: touchedOn, followUpDate: nextDay,
      actorName: displayName(actor), createdAt: at };
    commit(actor, 'save_followup', activity.id, () => {
      db.prepare('INSERT INTO agency_crm_activities(id,opportunity_id,created_at,data) VALUES(?,?,?,?)')
        .run(activity.id, opportunity.id, at, JSON.stringify(activity));
      saveOpportunityRow({ ...opportunity, followUpDate: nextDay, updatedAt: at });
    });
    return result(activity.id, { opportunityId: opportunity.id });
  }

  function saveQuote(actor, input) {
    const id = identifier(input.id, '报价编号');
    const prior = id ? requireQuote(id, actor) : null;
    const opportunityId = identifier(input.opportunityId ?? prior?.quote.opportunityId, '商机编号', true);
    const opportunity = prior?.opportunity || requireOpportunity(opportunityId, actor);
    closeCheck(opportunity);
    currentClient(opportunity.clientId);
    if (opportunity.id !== opportunityId) fail('不能更换报价的所属商机。', 409);
    const latest = latestQuote(opportunity.id);
    if (id ? latest?.id !== id || prior.quote.status !== 'draft' : Boolean(latest)) {
      fail('只能编辑当前草稿；已提交或已批准的报价请创建新版本。', 409);
    }
    if (input.currency != null && input.currency !== 'CNY') fail('当前报价仅支持人民币。');
    const old = prior?.quote;
    const totals = quoteLines(input.items ?? old?.items);
    const at = timestamp();
    const next = {
      id: id || newId('quote'), opportunityId, title: field(input.title ?? old?.title, '报价名称', 160, true),
      version: old?.version || 1, status: 'draft', previousId: old?.previousId || '',
      ...totals, currency: 'CNY', notes: field(input.notes ?? old?.notes, '报价备注', 3000),
      createdAt: old?.createdAt || at, updatedAt: at, submittedAt: '', approvedAt: '',
    };
    commit(actor, 'save_quote', next.id, () => saveQuoteRow(next));
    return result(next.id);
  }

  function changeQuote(actor, input, action) {
    const { quote, opportunity } = requireQuote(identifier(input.id, '报价编号', true), actor);
    closeCheck(opportunity);
    currentClient(opportunity.clientId);
    if (latestQuote(opportunity.id)?.id !== quote.id) fail('历史报价版本不可变更。', 409);
    const at = timestamp();
    const nextOpp = { ...opportunity, updatedAt: at };
    let next;
    if (action === 'revise_quote') {
      if (quote.status === 'draft') fail('当前版本已是可编辑草稿。', 409);
      next = { ...quote, id: newId('quote'), version: quote.version + 1, status: 'draft',
        previousId: quote.id, submittedAt: '', approvedAt: '', createdAt: at, updatedAt: at };
      nextOpp.approvedQuoteId = '';
    } else if (action === 'submit_quote') {
      if (quote.status === 'submitted') return result(quote.id);
      if (quote.status !== 'draft') fail('已批准的报价不可重新提交。', 409);
      if (!quote.amountCents) fail('请先填写有效的报价金额。');
      next = { ...quote, status: 'submitted', submittedAt: at, updatedAt: at };
      if (['brief', 'proposal'].includes(opportunity.stage)) nextOpp.stage = 'quote';
    } else {
      if (quote.status === 'approved') return result(quote.id);
      if (quote.status !== 'submitted') fail('请先提交当前报价，再由管理员批准。', 409);
      next = { ...quote, status: 'approved', approvedAt: at, updatedAt: at };
      nextOpp.approvedQuoteId = quote.id;
    }
    commit(actor, action, next.id, () => {
      saveQuoteRow(next);
      saveOpportunityRow(nextOpp);
    });
    return result(next.id);
  }

  async function markWon(actor, input, opportunity) {
    const client = currentClient(opportunity.clientId);
    const quote = latestQuote(opportunity.id);
    if (quote?.status !== 'approved' || quote.id !== opportunity.approvedQuoteId) fail('请先批准当前报价版本，再确认赢单。', 409);
    const explicit = identifier(input.projectId, '原账本项目编号');
    if (controlled(actor) && !can(actor,'project.read')) fail('确认关联需要项目查看权限。',403);
    const projectId = explicit || stableId('crm-project', opportunity.id);
    if (db.prepare('SELECT id FROM agency_crm_opportunities WHERE project_id=? AND id<>?').get(projectId, opportunity.id)) {
      fail('该原账本项目已关联其他商机。', 409);
    }
    let project = official('project', projectId);
    if (explicit && !project) fail('未找到所选原账本项目。', 404);
    if (project && (project.contactId !== client.contactId || (!explicit && project.crmOpportunityId !== opportunity.id))) {
      fail('所选项目与当前客户或商机不匹配。', 409);
    }
    if (!project) {
      if (controlled(actor) && (!can(actor,'project.read') || !can(actor,'project.write'))) {
        fail('创建新项目还需要查看和编辑项目权限。',403);
      }
      const settings = official('settings', 'settings');
      const rate = Number(settings?.rate ?? 6);
      const record = { id: projectId, kind: 'project', categoryId:category(opportunity.categoryId), code: '待云端分配', name: opportunity.title,
        contactId: client.contactId, status: '制作中', rate: Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : 6,
        contract: 0, budget: 0, completionDate: '', crmOpportunityId: opportunity.id };
      // Only create the project master through the normal revision/month-lock-checked ledger API.
      // A CRM approval is not a signed contract or an accounting entry.
      await saveOps([{ action: 'save', record }], store.revision(), '经营后台：赢单建立项目主档（不入账）');
      project = official('project', projectId);
      if (!project || project.crmOpportunityId !== opportunity.id || project.contactId !== client.contactId) {
        fail('项目主档保存结果待核对，请刷新重试。', 409);
      }
    }
    const at = timestamp();
    const next = { ...opportunity, categoryId:project.categoryId||opportunity.categoryId||'', stage: 'won', probability: 100, projectId, lossReason: '', closedAt: at, updatedAt: at };
    commit(actor, 'mark_won', opportunity.id, () => saveOpportunityRow(next));
    // Only a fresh transition reaches here. A retried win returns the original
    // link above without spending another model request.
    onProjectWon?.(actor, projectId);
    return result(opportunity.id, { projectId, project: projectSummary(project), ledgerRevision: store.revision() });
  }

  async function execute(actor, input) {
    allowActor(actor);
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('操作内容格式无效。');
    const action = field(input.action, '操作类型', 40, true);
    if (controlled(actor)) {
      const required = APPROVAL_ACTIONS.has(action) ? 'sales.approve' : 'sales.write';
      if (!can(actor,required)) fail('当前账号没有此经营操作权限。',403);
    } else if (ADMIN_ACTIONS.has(action) && actor.role !== 'admin') fail('此操作需要管理员权限。', 403);
    let closing;
    if (action === 'mark_won' || action === 'mark_lost') {
      closing = requireOpportunity(identifier(input.id, '商机编号', true), actor);
      if (action === 'mark_won' && closing.stage === 'won') {
        const requested = identifier(input.projectId, '原账本项目编号');
        if (requested && requested !== closing.projectId) fail('该商机已关联其他项目。', 409);
        const project = projectLink(closing);
        if (!project || project.contactId !== closing.clientId) fail('关联的原账本项目已缺失或改变，请核对原账本。', 409);
        return result(closing.id, { projectId: project.id, project: projectSummary(project), ledgerRevision: store.revision() });
      }
      closeCheck(closing);
    }
    checkRevision(input);
    switch (action) {
      case 'set_followup': return setFollowup(actor,input);
      case 'save_lead':
      case 'touch_lead':
      case 'archive_lead': return editLead(actor,input,action);
      case 'convert_lead': return convertLead(actor,input);
      case 'save_client': return saveClient(actor, input);
      case 'save_brand': return saveMaster(actor, input, 'brand');
      case 'save_department': return saveMaster(actor, input, 'department');
      case 'save_person': return saveMaster(actor, input, 'person');
      case 'save_opportunity': return saveOpportunity(actor, input);
      case 'save_brief': return saveBrief(actor, input);
      case 'save_followup': return saveFollowup(actor, input);
      case 'save_quote': return saveQuote(actor, input);
      case 'revise_quote':
      case 'submit_quote':
      case 'approve_quote': return changeQuote(actor, input, action);
      case 'mark_won': return markWon(actor, input, closing);
      case 'mark_lost': {
        const lossReason = field(input.lossReason, '输单原因', 1200, true);
        const at = timestamp();
        const next = { ...closing, stage: 'lost', probability: 0, lossReason, closedAt: at, updatedAt: at };
        commit(actor, 'mark_lost', next.id, () => saveOpportunityRow(next));
        return result(next.id);
      }
      default: fail('不支持该经营操作。');
    }
  }

  function command(actor, input) {
    const operation = queue.then(() => execute(actor, input));
    queue = operation.catch(() => {});
    return operation;
  }

  return { read, command, getOpportunity };
}
