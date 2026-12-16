import { createHash, randomBytes, randomUUID } from 'node:crypto';

const BIDS = 'bwork_ops_bids';
const ORDERS = 'bwork_ops_orders';
const DELIVERIES = 'bwork_ops_deliveries';
const AUDIT = 'bwork_ops_audit';
const SHARES = 'bwork_ops_shares';
const PORTAL = 'bwork_ops_portal_documents';
const roles = new Set(['admin','companion']);
const DAY = 86_400_000;

function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}

function identity(actor) {
  const source = Array.isArray(actor?.permissions) ? (actor.userId ?? actor.id) : actor?.id;
  const id = typeof source==='string' ? source.trim() : Number.isSafeInteger(source) ? String(source) : '';
  if (!id || id.length>256) fail('当前账户没有项目协作权限。',403);
  return id;
}

function allows(actor, permission) {
  if (Array.isArray(actor?.permissions)) return actor.permissions.includes(permission);
  return !!actor && roles.has(actor.role) && /^(procurement|delivery)\.(read|write|approve)$/.test(permission) &&
    (!permission.endsWith('.approve') || actor.role==='admin');
}

function requirePermission(actor,permission) {
  if (!allows(actor,permission)) fail('当前账户没有执行此操作的权限。',403);
}

function area(resource) {
  if (resource==='order' || resource==='bid') return 'procurement';
  if (resource==='delivery') return 'delivery';
  fail('请核对协作单据类型。');
}

function resourceOf(input) {
  const resource=field(input,'resource','协作单据类型',{max:20});
  if (!['order','delivery'].includes(resource)) fail('请选择采购单或交付版本。');
  return resource;
}

function portalKind(kind) {
  if (!['supplier','client'].includes(kind)) fail('请选择供应商门户或客户门户。');
  return kind;
}

function field(input, key, label, {max = 160, optional = false} = {}) {
  const value = input[key];
  if (optional && value == null) return '';
  if (typeof value !== 'string') fail('请核对' + label + '。');
  const result = value.trim();
  if ((!result && !optional) || result.length > max || /[\u0000]/.test(result)) fail('请核对' + label + '。');
  return result;
}

function amount(input) {
  const raw = input.amount;
  const value = typeof raw === 'number' || typeof raw === 'string' ? String(raw).trim() : '';
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(value)) fail('报价金额必须是正数，最多两位小数。');
  const [whole,decimal=''] = value.split('.');
  const cents = Number(whole)*100 + Number(decimal.padEnd(2,'0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) fail('报价金额必须是正数。');
  return cents;
}

function dueDate(input) {
  const value = field(input,'due','约定交付日期',{max:10,optional:true});
  if (!value) return '';
  const date = new Date(value+'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0,10) !== value) fail('请核对约定交付日期。');
  return value;
}

function deliveryLink(input) {
  const value = field(input,'link','交付链接',{max:2048});
  try {
    const url = new URL(value);
    if (['https:','http:'].includes(url.protocol) && !url.username && !url.password &&
        /^https?:\/\//i.test(value) && !/[\u0000-\u0020\u007f]/.test(value)) return value;
  } catch {}
  fail('请输入完整的 HTTPS 或 HTTP 交付链接。');
}

function bidView(row) {
  return {id:row.id,projectId:row.project_id,supplierId:row.supplier_id,title:row.title,
    amount:row.amount_cents/100,notes:row.notes,status:row.status,createdAt:row.created_at,updatedAt:row.updated_at};
}

function orderView(row) {
  return {...bidView(row),bidId:row.bid_id,due:row.due,supplierAcknowledgedAt:row.supplier_acknowledged_at || null};
}

function deliveryView(row) {
  return {id:row.id,packageId:row.package_id,projectId:row.project_id,version:row.version,
    title:row.title,link:row.link,notes:row.notes,status:row.status,feedback:row.feedback,
    createdAt:row.created_at,updatedAt:row.updated_at};
}

function auditView(row) {
  return {id:row.id,entity:row.entity,entityId:row.entity_id,projectId:row.project_id,actorId:row.actor_id,
    action:row.action,details:JSON.parse(row.details),createdAt:row.created_at};
}

function shareView(row) {
  return {id:row.id,resource:row.resource_type,resourceId:row.resource_id,projectId:row.project_id,
    createdAt:row.created_at,expiresAt:row.expires_at,revokedAt:row.revoked_at,
    respondedAt:row.responded_at,response:row.response};
}

function portalDocumentView(row) {
  return {resource:row.resource_type,resourceId:row.resource_id,projectId:row.project_id,
    organizationId:row.organization_id,publishedAt:row.published_at,revokedAt:row.revoked_at};
}

function shareHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Operational evidence shares the real project and supplier IDs in the current
 * formal ledger. It does not write vouchers, reconcile payments or change
 * project/contract/financial records.
 */
export function createAgencyOperations({store, now = Date.now}) {
  const db = store.sqlite;
  db.exec(`
    CREATE TABLE IF NOT EXISTS ${BIDS} (
      id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, supplier_id TEXT NOT NULL,
      title TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
      notes TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','selected')),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bwork_ops_bids_by_project ON ${BIDS}(project_id,updated_at DESC);
    CREATE TABLE IF NOT EXISTS ${ORDERS} (
      id TEXT PRIMARY KEY NOT NULL, bid_id TEXT NOT NULL UNIQUE REFERENCES ${BIDS}(id),
      project_id TEXT NOT NULL, supplier_id TEXT NOT NULL, title TEXT NOT NULL,
      amount_cents INTEGER NOT NULL CHECK(amount_cents > 0), due TEXT NOT NULL, notes TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('planned','signed','received')),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bwork_ops_orders_by_project ON ${ORDERS}(project_id,updated_at DESC);
    CREATE TABLE IF NOT EXISTS ${DELIVERIES} (
      id TEXT PRIMARY KEY NOT NULL, package_id TEXT NOT NULL, project_id TEXT NOT NULL,
      version INTEGER NOT NULL CHECK(version > 0), title TEXT NOT NULL, link TEXT NOT NULL,
      notes TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('toReview','needsChanges','accepted')),
      feedback TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(package_id,version)
    );
    CREATE INDEX IF NOT EXISTS bwork_ops_deliveries_by_project ON ${DELIVERIES}(project_id,package_id,version DESC);
    CREATE TABLE IF NOT EXISTS ${AUDIT} (
      id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, entity TEXT NOT NULL,
      entity_id TEXT NOT NULL, action TEXT NOT NULL, actor_id TEXT NOT NULL,
      details TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS bwork_ops_audit_by_project ON ${AUDIT}(project_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS bwork_ops_audit_by_entity_action ON ${AUDIT}(entity,entity_id,action,created_at);
    CREATE TABLE IF NOT EXISTS ${SHARES} (
      id TEXT PRIMARY KEY NOT NULL, token_hash TEXT NOT NULL UNIQUE,
      resource_type TEXT NOT NULL CHECK(resource_type IN ('order','delivery')),
      resource_id TEXT NOT NULL, project_id TEXT NOT NULL,
      created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT,
      responded_at TEXT, response TEXT CHECK(response IN ('accepted','needsChanges')),
      response_feedback TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS bwork_ops_shares_by_resource ON ${SHARES}(resource_type,resource_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS ${PORTAL} (
      resource_type TEXT NOT NULL CHECK(resource_type IN ('order','delivery')),
      resource_id TEXT NOT NULL, project_id TEXT NOT NULL, organization_id TEXT NOT NULL,
      published_at TEXT NOT NULL, revoked_at TEXT, PRIMARY KEY(resource_type,resource_id)
    );
    CREATE INDEX IF NOT EXISTS bwork_ops_portal_by_org ON ${PORTAL}(resource_type,organization_id,published_at DESC);
  `);

  const statements = {
    allBids:db.prepare(`SELECT * FROM ${BIDS} ORDER BY updated_at DESC,id`),
    getBid:db.prepare(`SELECT * FROM ${BIDS} WHERE id=?`),
    saveBid:db.prepare(`INSERT INTO ${BIDS}(id,project_id,supplier_id,title,amount_cents,notes,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,'open',?,?)`),
    editBid:db.prepare(`UPDATE ${BIDS} SET supplier_id=?,title=?,amount_cents=?,notes=?,updated_at=? WHERE id=? AND status='open'`),
    selectBid:db.prepare(`UPDATE ${BIDS} SET status='selected',updated_at=? WHERE id=? AND status='open'`),
    allOrders:db.prepare(`SELECT o.*,(SELECT a.created_at FROM ${AUDIT} a
      WHERE a.entity='order' AND a.entity_id=o.id AND a.action IN ('external_acknowledge','portal_acknowledge')
      ORDER BY a.created_at ASC LIMIT 1) AS supplier_acknowledged_at
      FROM ${ORDERS} o ORDER BY o.updated_at DESC,o.id`),
    getOrder:db.prepare(`SELECT * FROM ${ORDERS} WHERE id=?`),
    getBidOrder:db.prepare(`SELECT * FROM ${ORDERS} WHERE bid_id=?`),
    saveOrder:db.prepare(`INSERT INTO ${ORDERS}(id,bid_id,project_id,supplier_id,title,amount_cents,due,notes,status,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,'planned',?,?)`),
    advanceOrder:db.prepare(`UPDATE ${ORDERS} SET status=?,updated_at=? WHERE id=? AND status=?`),
    allDeliveries:db.prepare(`SELECT * FROM ${DELIVERIES} ORDER BY created_at DESC,package_id,version DESC`),
    getDelivery:db.prepare(`SELECT * FROM ${DELIVERIES} WHERE id=?`),
    latestDelivery:db.prepare(`SELECT * FROM ${DELIVERIES} WHERE package_id=? ORDER BY version DESC LIMIT 1`),
    saveDelivery:db.prepare(`INSERT INTO ${DELIVERIES}(id,package_id,project_id,version,title,link,notes,status,feedback,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,'toReview','',?,?)`),
    reviewDelivery:db.prepare(`UPDATE ${DELIVERIES} SET status=?,feedback=?,updated_at=? WHERE id=? AND status='toReview'`),
    latestAudit:db.prepare(`SELECT * FROM ${AUDIT} ORDER BY created_at DESC,rowid DESC LIMIT 200`),
    audit:db.prepare(`INSERT INTO ${AUDIT}(id,project_id,entity,entity_id,action,actor_id,details,created_at)
      VALUES(?,?,?,?,?,?,?,?)`),
    allShares:db.prepare(`SELECT id,resource_type,resource_id,project_id,created_at,expires_at,revoked_at,responded_at,response
      FROM ${SHARES} ORDER BY created_at DESC,id`),
    getShare:db.prepare(`SELECT id,resource_type,resource_id,project_id,revoked_at FROM ${SHARES} WHERE id=?`),
    byHash:db.prepare(`SELECT id,resource_type,resource_id,project_id,expires_at,revoked_at,responded_at,response,response_feedback
      FROM ${SHARES} WHERE token_hash=?`),
    createShare:db.prepare(`INSERT INTO ${SHARES}(id,token_hash,resource_type,resource_id,project_id,created_at,expires_at)
      VALUES(?,?,?,?,?,?,?)`),
    revokeShare:db.prepare(`UPDATE ${SHARES} SET revoked_at=? WHERE id=? AND revoked_at IS NULL`),
    respondShare:db.prepare(`UPDATE ${SHARES} SET responded_at=?,response=?,response_feedback=?
      WHERE id=? AND responded_at IS NULL AND revoked_at IS NULL AND expires_at>?`),
    allPublications:db.prepare(`SELECT * FROM ${PORTAL} ORDER BY published_at DESC,resource_id`),
    activePublications:db.prepare(`SELECT * FROM ${PORTAL} WHERE resource_type=? AND revoked_at IS NULL ORDER BY published_at DESC,resource_id`),
    getPublication:db.prepare(`SELECT * FROM ${PORTAL} WHERE resource_type=? AND resource_id=?`),
    savePublication:db.prepare(`INSERT INTO ${PORTAL}(resource_type,resource_id,project_id,organization_id,published_at,revoked_at)
      VALUES(?,?,?,?,?,NULL) ON CONFLICT(resource_type,resource_id) DO UPDATE SET
      project_id=excluded.project_id,organization_id=excluded.organization_id,published_at=excluded.published_at,revoked_at=NULL`),
    revokePublication:db.prepare(`UPDATE ${PORTAL} SET revoked_at=? WHERE resource_type=? AND resource_id=? AND revoked_at IS NULL`),
    orderAcknowledged:db.prepare(`SELECT created_at FROM ${AUDIT} WHERE entity='order' AND entity_id=?
      AND action IN ('external_acknowledge','portal_acknowledge') ORDER BY created_at ASC LIMIT 1`),
    portalAcknowledgedBy:db.prepare(`SELECT created_at FROM ${AUDIT} WHERE entity='order' AND entity_id=?
      AND action='portal_acknowledge' AND actor_id=? LIMIT 1`),
    portalReview:db.prepare(`SELECT actor_id,details FROM ${AUDIT} WHERE entity='delivery' AND entity_id=?
      AND action='portal_review' ORDER BY created_at DESC,rowid DESC LIMIT 1`)
  };

  function recordTime() { return new Date(now()).toISOString(); }
  function scope() {
    const records = store.snapshot().records;
    const projectRows = records.filter(r=>r.kind==='project');
    const contacts = records.filter(r=>r.kind==='contact');
    return {projects:new Set(projectRows.map(r=>r.id)),projectById:new Map(projectRows.map(r=>[r.id,r])),
      contactById:new Map(contacts.map(r=>[r.id,r])),suppliers:new Set(contacts.filter(r=>r.role==='供应商').map(r=>r.id))};
  }
  function projectExists(context,id) {
    if (!context.projects.has(id)) fail('正式账套中没有这个项目。',404);
  }
  function supplierExists(context,id) {
    if (!context.suppliers.has(id)) fail('请选择正式账套里登记的供应商。');
  }
  function log(projectId,entity,id,action,actorId,details,at) {
    statements.audit.run(randomUUID(),projectId,entity,id,action,actorId,JSON.stringify(details),at);
  }

  function saveBid(actorId,input,context,at) {
    const priorId = field(input,'id','报价编号',{optional:true});
    const projectId = field(input,'projectId','项目');
    const supplierId = field(input,'supplierId','供应商');
    const title = field(input,'title','供应商报价名称',{max:160});
    const cents = amount(input);
    const notes = field(input,'notes','报价说明',{max:2200,optional:true});
    projectExists(context,projectId);
    supplierExists(context,supplierId);
    const id = priorId || randomUUID();
    if (priorId) {
      const prior = statements.getBid.get(id);
      if (!prior || prior.project_id !== projectId) fail('找不到该项目的供应商报价。',404);
      if (prior.status !== 'open') fail('已为该报价建立采购单，不能覆盖原报价。',409);
      if (!statements.editBid.run(supplierId,title,cents,notes,at,id).changes) fail('报价状态已变化，请刷新后再操作。',409);
      log(projectId,'bid',id,'edit',actorId,{fromAmount:prior.amount_cents/100,amount:cents/100,supplierId,fromSupplierId:prior.supplier_id},at);
    } else {
      statements.saveBid.run(id,projectId,supplierId,title,cents,notes,at,at);
      log(projectId,'bid',id,'create',actorId,{amount:cents/100,supplierId},at);
    }
    return {ok:true,id};
  }

  function createOrder(actorId,input,context,at) {
    const bidId = field(input,'bidId','来源报价编号');
    const bid = statements.getBid.get(bidId);
    if (!bid) fail('找不到来源报价。',404);
    projectExists(context,bid.project_id);
    const existing = statements.getBidOrder.get(bidId);
    if (existing) return {ok:true,id:existing.id};
    if (bid.status !== 'open') fail('该报价已被选择。',409);
    supplierExists(context,bid.supplier_id);
    const title = field(input,'title','采购单名称',{optional:true}) || bid.title;
    const due = dueDate(input);
    const notes = field(input,'notes','采购说明',{max:2200,optional:true});
    const id = randomUUID();
    if (!statements.selectBid.run(at,bidId).changes) fail('报价状态已变化，请刷新后再操作。',409);
    statements.saveOrder.run(id,bidId,bid.project_id,bid.supplier_id,title,bid.amount_cents,due,notes,at,at);
    log(bid.project_id,'order',id,'create',actorId,{bidId,supplierId:bid.supplier_id,amount:bid.amount_cents/100,to:'planned'},at);
    return {ok:true,id};
  }

  function advanceOrder(actorId,input,context,at) {
    const id = field(input,'id','采购单编号');
    const status = field(input,'status','采购状态');
    if (!['signed','received'].includes(status)) fail('请核对采购确认步骤。');
    const notes = field(input,'notes','确认说明',{max:2200,optional:true});
    const order = statements.getOrder.get(id);
    if (!order) fail('找不到该采购单。',404);
    projectExists(context,order.project_id);
    if (order.status === status) return {ok:true,id};
    const previous = status === 'signed' ? 'planned' : 'signed';
    if (order.status !== previous) fail('采购必须按计划、签订、收货的顺序确认。',409);
    if (!statements.advanceOrder.run(status,at,id,previous).changes) fail('采购状态已变化，请刷新后再操作。',409);
    log(order.project_id,'order',id,'advance',actorId,{from:order.status,to:status,amount:order.amount_cents/100,notes},at);
    return {ok:true,id};
  }

  function publishDelivery(actorId,input,context,at) {
    const projectId = field(input,'projectId','项目');
    projectExists(context,projectId);
    const requested = field(input,'packageId','交付包编号',{optional:true});
    const packageId = requested || randomUUID();
    const previous = requested ? statements.latestDelivery.get(packageId) : null;
    if (requested && (!previous || previous.project_id !== projectId)) fail('找不到该项目的交付包。',404);
    if (previous && previous.status !== 'needsChanges') fail('该交付包最近一版须标记为需修改后，才能提交下一版本。',409);
    const title = field(input,'title','交付名称');
    const link = deliveryLink(input);
    const notes = field(input,'notes','交付说明',{max:2200,optional:true});
    const version = (previous?.version || 0)+1;
    const id = randomUUID();
    statements.saveDelivery.run(id,packageId,projectId,version,title,link,notes,at,at);
    log(projectId,'delivery',id,'publish',actorId,{packageId,version,supersedes:previous?.id ?? null,to:'toReview'},at);
    return {ok:true,id,packageId,version};
  }

  function reviewDelivery(actorId,input,context,at) {
    const id = field(input,'id','交付版本编号');
    const status = field(input,'status','验收状态');
    if (!['needsChanges','accepted'].includes(status)) fail('请核对交付验收结果。');
    const feedback = field(input,'feedback','客户反馈',{max:2200,optional:status==='accepted'});
    const delivery = statements.getDelivery.get(id);
    if (!delivery) fail('找不到该交付版本。',404);
    projectExists(context,delivery.project_id);
    if (statements.latestDelivery.get(delivery.package_id)?.id !== id) fail('请在最新提交的版本上记录验收。',409);
    if (delivery.status === status && delivery.feedback === feedback) return {ok:true,id};
    if (delivery.status !== 'toReview') fail('该版本已有验收结果，不能覆盖原记录。',409);
    if (!statements.reviewDelivery.run(status,feedback,at,id).changes) fail('交付状态已变化，请刷新后再操作。',409);
    log(delivery.project_id,'delivery',id,'review',actorId,{packageId:delivery.package_id,version:delivery.version,from:delivery.status,to:status,feedback},at);
    return {ok:true,id};
  }

  function shareDocument(actorId,input,context,at) {
    const id = field(input,'id','协作单据编号');
    const resource = field(input,'resource','协作单据类型',{max:20});
    if (!['order','delivery'].includes(resource)) fail('只能分享采购单或交付版本。');
    const row = resource==='order' ? statements.getOrder.get(id) : statements.getDelivery.get(id);
    if (!row) fail('找不到可分享的单据。',404);
    projectExists(context,row.project_id);
    if (resource==='delivery' && (row.status!=='toReview' || statements.latestDelivery.get(row.package_id)?.id!==id)) {
      fail('只能创建当前待审交付版本的协作链接。',409);
    }
    const rawDays = input.days ?? 7;
    const days = typeof rawDays==='number' || typeof rawDays==='string' && /^\d{1,2}$/.test(rawDays.trim()) ? Number(rawDays) : 0;
    if (!Number.isInteger(days) || days<1 || days>30) fail('协作链接有效期须为 1 至 30 天。');
    const shareId = randomUUID();
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.parse(at)+days*DAY).toISOString();
    statements.createShare.run(shareId,shareHash(token),resource,id,row.project_id,at,expiresAt);
    log(row.project_id,resource,id,'share_create',actorId,{shareId,expiresAt},at);
    return {ok:true,id:shareId,token,expiresAt};
  }

  function revokeShare(actorId,input,context,at,actor) {
    const id = field(input,'id','协作链接编号');
    const share = statements.getShare.get(id);
    if (!share) fail('找不到该协作链接。',404);
    requirePermission(actor,area(share.resource_type)+'.approve');
    // An administrator can revoke links even if the project's ledger record was removed.
    if (statements.revokeShare.run(at,id).changes) {
      log(share.project_id,share.resource_type,share.resource_id,'share_revoke',actorId,{shareId:id},at);
    }
    return {ok:true,id};
  }

  function currentResource(resource,id,context) {
    const row = resource==='order' ? statements.getOrder.get(id) : statements.getDelivery.get(id);
    if (!row || !context.projects.has(row.project_id)) return null;
    if (resource==='order') return context.suppliers.has(row.supplier_id) ? {row,organizationId:row.supplier_id} : null;
    if (statements.latestDelivery.get(row.package_id)?.id!==row.id) return null;
    const organizationId=context.projectById.get(row.project_id)?.contactId;
    return context.contactById.get(organizationId)?.role==='客户' ? {row,organizationId} : null;
  }

  function publishToPortal(actorId,input,context,at) {
    const resource=resourceOf(input);
    const id=field(input,'id','协作单据编号');
    const selected=currentResource(resource,id,context);
    if (!selected) fail('请先确认单据是当前版本，并在正式账套中关联有效的客户或供应商。',409);
    const {row,organizationId}=selected;
    const prior=statements.getPublication.get(resource,id);
    if (prior && !prior.revoked_at && prior.organization_id===organizationId) {
      return {ok:true,id,resource,organizationId,publishedAt:prior.published_at};
    }
    statements.savePublication.run(resource,id,row.project_id,organizationId,at);
    log(row.project_id,resource,id,'portal_publish',actorId,{organizationId},at);
    return {ok:true,id,resource,organizationId,publishedAt:at};
  }

  function revokePortalDocument(actorId,input,context,at) {
    const resource=resourceOf(input),id=field(input,'id','协作单据编号');
    const prior=statements.getPublication.get(resource,id);
    if (!prior) fail('找不到已发布到门户的单据。',404);
    if (statements.revokePublication.run(at,resource,id).changes) {
      log(prior.project_id,resource,id,'portal_revoke',actorId,{organizationId:prior.organization_id},at);
    }
    return {ok:true,id};
  }

  function portalOrganizations(actor,kind,context) {
    const ids = kind==='supplier' ? actor.supplierIds : actor.clientIds;
    const role = kind==='supplier' ? '供应商' : '客户';
    const results = new Map();
    for (const id of new Set(Array.isArray(ids) ? ids : [])) {
      const contact=context.contactById.get(id);
      if (contact?.role===role) results.set(id,{id,name:contact.name});
    }
    return results;
  }

  function scopedPortalResource(publication,organizations,context) {
    if (!publication || publication.revoked_at || !organizations.has(publication.organization_id)) return null;
    const document = currentResource(publication.resource_type,publication.resource_id,context);
    return document && document.organizationId===publication.organization_id && document.row.project_id===publication.project_id
      ? document : null;
  }

  function portalRead(actor,kind) {
    const actorId=identity(actor);
    portalKind(kind);
    requirePermission(actor,'portal.'+kind);
    const context=scope(), organizations=portalOrganizations(actor,kind,context);
    const supplier=kind==='supplier', resource=supplier ? 'order' : 'delivery';
    const items=[];
    for (const publish of statements.activePublications.all(resource)) {
      const doc=scopedPortalResource(publish,organizations,context);
      if (!doc) continue;
      const {row,organizationId}=doc;
      const safe={id:row.id,organizationId,title:row.title,createdAt:row.created_at};
      if (supplier) {
        items.push({...safe,amount:row.amount_cents/100,due:row.due,
          supplierAcknowledgedAt:statements.orderAcknowledged.get(row.id)?.created_at || null,
          acknowledgedByMe:!!statements.portalAcknowledgedBy.get(row.id,'portal-supplier:'+actorId)});
      } else {
        const review=statements.portalReview.get(row.id);
        const details=review ? JSON.parse(review.details) : null;
        // Never present notes from organizational/internal reviewers as customer feedback.
        const feedback=details?.organizationId===organizationId ? details.feedback : undefined;
        items.push({...safe,version:row.version,link:row.link,status:row.status,...(feedback ? {feedback} : {})});
      }
    }
    return {kind,organizations:[...organizations.values()],items,
      permissions:{canAcknowledge:supplier && organizations.size>0,canReview:!supplier && organizations.size>0}};
  }

  function portalCommand(actor,input) {
    const actorId=identity(actor);
    if (!input || typeof input!=='object' || Array.isArray(input)) fail('无效的门户请求。');
    const kind=portalKind(input.kind);
    requirePermission(actor,'portal.'+kind);
    const id=field(input,'id','协作单据编号'),action=field(input,'action','门户操作',{max:32});
    const supplier=kind==='supplier',resource=supplier ? 'order' : 'delivery';
    if (!(supplier ? ['acknowledge'] : ['accept','request_changes']).includes(action)) fail('不支持该门户操作。');
    return transaction(()=>{
      const context=scope(),at=recordTime();
      const publish=statements.getPublication.get(resource,id);
      const document=scopedPortalResource(publish,portalOrganizations(actor,kind,context),context);
      if (!document) fail('该单据不存在、已收回，或未发布给当前账户绑定的公司。',404);
      const {row,organizationId}=document;
      if (supplier) {
        const subject='portal-supplier:'+actorId;
        if (!statements.portalAcknowledgedBy.get(id,subject)) {
          log(row.project_id,'order',id,'portal_acknowledge',subject,{organizationId},at);
        }
      } else {
        const subject='portal-client:'+actorId;
        const status=action==='accept' ? 'accepted' : 'needsChanges';
        const feedback=field(input,'feedback','修改意见',{max:2200,optional:status==='accepted'});
        if (row.status!=='toReview') {
          const prior=statements.portalReview.get(id);
          const details=prior ? JSON.parse(prior.details) : null;
          if (prior?.actor_id===subject && details?.organizationId===organizationId && row.status===status && details.feedback===feedback) return {ok:true,id};
          fail('此交付版本已记录审阅结果。',409);
        }
        if (!statements.reviewDelivery.run(status,feedback,at,id).changes) fail('交付状态已变化，请刷新后重试。',409);
        log(row.project_id,'delivery',id,'portal_review',subject,{organizationId,packageId:row.package_id,version:row.version,
          from:row.status,to:status,feedback},at);
      }
      return {ok:true,id};
    });
  }

  function externalDocument(share,row) {
    const resource = share.resource_type;
    const document = resource==='order'
      ? {title:row.title,amount:row.amount_cents/100,due:row.due,acknowledgedAt:share.responded_at}
      : {title:row.title,version:row.version,link:row.link,status:row.status,
        ...(share.response ? {feedback:share.response_feedback} : {})};
    return {ok:true,resource,expiresAt:share.expires_at,document};
  }

  function handleExternal(input,at) {
    if (!input || typeof input!=='object' || Array.isArray(input)) fail('无效的协作请求。');
    const token = input.token;
    const action = field(input,'action','协作操作',{max:32});
    if (!['read','accept','request_changes'].includes(action)) fail('不支持该协作操作。');
    if (typeof token!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) fail('此协作链接无效、已撤回或已过期。',404);
    const hash = shareHash(token);
    let share = statements.byHash.get(hash);
    if (!share || share.revoked_at || share.expires_at<=at) fail('此协作链接无效、已撤回或已过期。',404);
    const isOrder = share.resource_type==='order';
    let row = isOrder ? statements.getOrder.get(share.resource_id) : statements.getDelivery.get(share.resource_id);
    if (!row || row.project_id!==share.project_id || !scope().projects.has(row.project_id)) fail('这个协作单据已不可访问。',404);
    if (!isOrder && statements.latestDelivery.get(row.package_id)?.id!==row.id) fail('交付版本已有更新，请联系项目负责人获取新链接。',409);
    if (action==='read') return externalDocument(share,row);
    if (isOrder && action!=='accept') fail('采购协作链接只能登记收到采购单。');
    const status = action==='accept' ? 'accepted' : 'needsChanges';
    const feedback = isOrder ? '' : field(input,'feedback','修改意见',{max:2200,optional:status==='accepted'});
    if (share.responded_at) {
      if (share.response===status && share.response_feedback===feedback) return externalDocument(share,row);
      fail('已登记协作结果，不能覆盖原记录。',409);
    }
    if (!isOrder && row.status!=='toReview') fail('此交付版本已记录审阅结果。',409);
    if (!statements.respondShare.run(at,status,feedback,share.id,at).changes) fail('协作链接状态已变化，请刷新后重试。',409);
    const externalActor = 'external-share:'+share.id;
    if (isOrder) {
      log(row.project_id,'order',row.id,'external_acknowledge',externalActor,{shareId:share.id},at);
    } else {
      if (!statements.reviewDelivery.run(status,feedback,at,row.id).changes) fail('交付状态已变化，请刷新后重试。',409);
      log(row.project_id,'delivery',row.id,'external_review',externalActor,{shareId:share.id,packageId:row.package_id,
        version:row.version,from:row.status,to:status,feedback},at);
      row = statements.getDelivery.get(row.id);
    }
    share = statements.byHash.get(hash);
    return externalDocument(share,row);
  }

  function read(actor) {
    identity(actor);
    const rights=permission=>({canRead:allows(actor,permission+'.read'),canEdit:allows(actor,permission+'.write'),canApprove:allows(actor,permission+'.approve')});
    const procurement=rights('procurement'),delivery=rights('delivery');
    if (!procurement.canRead && !delivery.canRead) fail('当前账户没有查看采购或交付的权限。',403);
    const canRead = type => (area(type)==='procurement' ? procurement : delivery).canRead;
    const canAudit = type => (area(type)==='procurement' ? procurement : delivery).canApprove && canRead(type);
    const {projects} = scope();
    const active = row => projects.has(row.project_id);
    const auditVisible=procurement.canRead && procurement.canApprove || delivery.canRead && delivery.canApprove;
    return {bids:procurement.canRead ? statements.allBids.all().filter(active).map(bidView) : [],
      purchaseOrders:procurement.canRead ? statements.allOrders.all().filter(active).map(orderView) : [],
      deliveries:delivery.canRead ? statements.allDeliveries.all().filter(active).map(deliveryView) : [],
      audit:auditVisible ? statements.latestAudit.all().filter(row=>active(row)&&canAudit(row.entity)).map(auditView) : [],
      shares:auditVisible ? statements.allShares.all().filter(row=>canAudit(row.resource_type)).map(shareView) : [],
      portalDocuments:statements.allPublications.all().filter(row=>canRead(row.resource_type)).map(portalDocumentView),
      permissions:{canEdit:procurement.canEdit||delivery.canEdit,canApprove:procurement.canApprove||delivery.canApprove,procurement,delivery}};
  }

  function command(actor,input) {
    const actorId = identity(actor);
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail('请提交有效的项目协作操作。');
    const action = field(input,'action','操作类型',{max:40});
    const handlers = {
      save_bid:saveBid, create_order:createOrder, advance_order:advanceOrder,
      publish_delivery:publishDelivery, review_delivery:reviewDelivery,
      share_document:shareDocument, revoke_share:revokeShare,
      publish_to_portal:publishToPortal, revoke_portal_document:revokePortalDocument,
    };
    if (!Object.hasOwn(handlers,action)) fail('不支持该项目协作操作。');
    const fixedPermissions={save_bid:'procurement.write',create_order:'procurement.write',advance_order:'procurement.approve',
      publish_delivery:'delivery.write',review_delivery:'delivery.approve'};
    if (Object.hasOwn(fixedPermissions,action)) requirePermission(actor,fixedPermissions[action]);
    if (['share_document','publish_to_portal','revoke_portal_document'].includes(action)) {
      requirePermission(actor,area(resourceOf(input))+'.approve');
    }
    if (action==='revoke_share' && !allows(actor,'procurement.approve') && !allows(actor,'delivery.approve')) {
      fail('当前账户没有执行此操作的权限。',403);
    }
    return transaction(() => handlers[action](actorId,input,scope(),recordTime(),actor));
  }

  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function external(input) {
    return input?.action==='read' ? handleExternal(input,recordTime()) : transaction(()=>handleExternal(input,recordTime()));
  }

  return {read,command,external,portalRead,portalCommand};
}
