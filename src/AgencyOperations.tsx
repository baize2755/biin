import {CompanyField,CompanyLookup} from './CompanyServices';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, ChevronRight, ClipboardCheck, FolderOpen, Layers, LoaderCircle, PackageCheck, Plus, RefreshCw, ShoppingBag, X } from 'lucide-react';

export type AgencyOperationsView = 'procurement' | 'deliverables';
type LedgerRecord = { kind?: string; id?: string; name?: string; code?: string; role?: string; contactId?: string };
type IndexedRecord = LedgerRecord & { id: string };
type Props = {
  records: readonly LedgerRecord[];
  view: AgencyOperationsView;
  projectId?: string;
  onOpenProject?: (projectId: string) => void;
};

type Bid = { id: string; projectId: string; supplierId: string; title: string; amount: number; notes?: string; status: 'open' | 'selected'; updatedAt?: string };
type Order = { id: string; bidId: string; projectId: string; supplierId: string; title: string; amount: number; due?: string; notes?: string; status: 'planned' | 'signed' | 'received'; updatedAt?: string; supplierAcknowledgedAt?: string };
type Delivery = { id: string; packageId: string; projectId: string; version: number; title: string; link: string; notes?: string; status: 'toReview' | 'needsChanges' | 'accepted'; feedback?: string; createdAt?: string; updatedAt?: string };
type Permissions = { canRead: boolean; canEdit: boolean; canApprove: boolean };
type Audit = { id: string; entity: string; entityId: string; projectId: string; action: string; createdAt?: string; details?: { notes?: string; to?: string } };
type ShareResource = 'order' | 'delivery';
type Share = { id: string; resource: ShareResource; resourceId: string; projectId: string; expiresAt: string; createdAt: string; revokedAt?: string | null; respondedAt?: string | null };
type ShareReport = { url: string; expiresAt: string };
type PortalPublication = { resource: ShareResource; resourceId: string; projectId: string; organizationId: string; publishedAt: string; revokedAt?: string | null };
type OpsData = { bids: Bid[]; purchaseOrders: Order[]; deliveries: Delivery[]; permissions?: { procurement: Permissions; delivery: Permissions }; audit?: Audit[]; shares?: Share[]; portalDocuments?: PortalPublication[] };
type Action = { action: string } & Record<string, string | number>;
type Edit =
  | { kind: 'bid'; bid?: Bid }
  | { kind: 'order'; bid: Bid }
  | { kind: 'advance'; order: Order; status: 'signed' | 'received' }
  | { kind: 'version'; previous?: Delivery }
  | { kind: 'review'; delivery: Delivery; status: 'needsChanges' | 'accepted' }
  | { kind: 'share'; resource: ShareResource; id: string; title: string }
  | { kind: 'revoke'; share: Share; title: string }
  | ({ kind: 'portal-publish' } | { kind: 'portal-revoke' }) & { resource: ShareResource; id: string; title: string; organization?: string };

const API = '/api/crm/operations';
const CURRENCY = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 });
const CLOCK = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short' });
const ORDER_STATUS = { planned: '计划订单', signed: '已签订', received: '已确认履约' } as const;
const DELIVERY_STATUS = { toReview: '待审核', needsChanges: '需修改', accepted: '已验收' } as const;
const NO_PERMISSION = { canRead: false, canEdit: false, canApprove: false };
const statusIcon = <span className="aops-dot" aria-hidden="true"/>;

async function api<T>(body?: Action): Promise<T> {
  const cloud = (window as Window & { FLCloud?: { call: (path: string, body?: Action) => Promise<unknown> } }).FLCloud;
  if (!cloud?.call) throw new Error('此功能使用公司云账套。请在已登录的云账本中打开。');
  return (body ? await cloud.call(API, body) : await cloud.call(API)) as T;
}

const amount = (n: number) => Number.isFinite(n) ? CURRENCY.format(n) : '—';
const date = (s?: string) => s?.slice(0, 10) || '未设置';
const time = (s?: string) => s && Number.isFinite(Date.parse(s)) ? CLOCK.format(new Date(s)) : '未设置';
const projectLabel = (r: IndexedRecord) => [r.code, r.name || '未命名项目'].filter(Boolean).join(' · ');
const message = (e: unknown) => e instanceof Error ? e.message : '操作未完成，请重试。';
const indexed = (r: LedgerRecord): r is IndexedRecord => typeof r.id === 'string' && !!r.id;
const lexical = (a: string, b: string) => a.localeCompare(b, 'zh-CN');

function collaborationUrl(token: string) {
  const base = window.location.pathname.match(/^(.*?)\/ledger(?:\/|$)/)?.[1] || '';
  const target = new URL((window as any).BAICE_PUBLIC_ORIGIN || window.location.origin);
  target.pathname = `${base}/ledger/collaboration/`;
  target.hash = 'token=' + encodeURIComponent(token);
  return target.href;
}

function externalHref(value: string) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function Button({ children, onClick, primary, disabled, type = 'button' }: { children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean; type?: 'button' | 'submit' }) {
  return <button type={type} className={`aops-button${primary ? ' is-primary' : ''}`} onClick={onClick} disabled={disabled}>{children}</button>;
}

function Badge({ tone, children }: { tone?: 'gold' | 'green'; children: ReactNode }) {
  return <span className={`aops-badge${tone ? ` is-${tone}` : ''}`}>{statusIcon}{children}</span>;
}

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return <div className="aops-empty"><FolderOpen size={22} aria-hidden="true"/><strong>{title}</strong><p>{children}</p></div>;
}

function Modal({ title, sub, busy, error, close, submit, children, confirm }: { title: string; sub: string; busy: boolean; error: string; close: () => void; submit: (e: FormEvent<HTMLFormElement>) => void; children: ReactNode; confirm?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);
  return <dialog ref={dialog} className="aops-dialog" aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); if (!busy) close(); }}>
    <header><div><h3 id={titleId}>{title}</h3><p>{sub}</p></div><button className="aops-icon-button" type="button" aria-label="关闭" disabled={busy} onClick={close}><X size={17}/></button></header>
    <form onSubmit={submit}>
      {children}
      {error && <p className="aops-error" role="alert">{error}</p>}
      <footer><Button disabled={busy} onClick={close}>{confirm ? '取消' : '关闭'}</Button>{confirm && <Button primary type="submit" disabled={busy}>{busy ? <><LoaderCircle className="aops-spin" size={15}/>正在保存</> : confirm}</Button>}</footer>
    </form>
  </dialog>;
}

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return <label className="aops-field"><span>{label}{required && <b aria-hidden="true"> *</b>}</span>{children}</label>;
}

function ShareResult({ report }: { report: ShareReport }) {
  const [notice, setNotice] = useState('');
  const input = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error();
      await navigator.clipboard.writeText(report.url);
      setNotice('链接已复制，尚未发送。');
    } catch { input.current?.focus(); input.current?.select(); setNotice('请手动复制已选中的链接。'); }
  }
  return <>
    <p>链接只在这里完整显示一次。任何持有该链接的人都能查看这一条协作记录。请自行选择要发给谁。</p>
    <Field label={`协作链接 · 有效至 ${time(report.expiresAt)}`}><input ref={input} aria-label="协作链接" readOnly value={report.url} onFocus={e => e.currentTarget.select()}/></Field>
    <div className="aops-inline-actions"><Button primary onClick={() => void copy()}>复制链接</Button>{notice && <span className="aops-muted" role="status">{notice}</span>}</div>
  </>;
}

function Editor({ edit, project, suppliers, vendor, busy, error, close, submit, shareReport }: { edit: Edit; project: IndexedRecord; suppliers: IndexedRecord[]; vendor: (id: string) => string; busy: boolean; error: string; close: () => void; submit: (action: Action, success: string) => void; shareReport: ShareReport | null }) {
  const [supplierId,setSupplierId]=useState(edit.kind==='bid'?edit.bid?.supplierId||'':'');
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const value = (key: string) => String(form.get(key) || '').trim();
    if (edit.kind === 'bid') {
      submit({ action: 'save_bid', ...(edit.bid ? { id: edit.bid.id } : {}), projectId: project.id, supplierId: value('supplierId'), title: value('title'), amount: value('amount'), notes: value('notes') }, '供应商报价已登记');
    } else if (edit.kind === 'order') {
      submit({ action: 'create_order', bidId: edit.bid.id, title: value('title'), due: value('due'), notes: value('notes') }, '已选用报价并建立计划订单，未生成账务凭证');
    } else if (edit.kind === 'advance') {
      submit({ action: 'advance_order', id: edit.order.id, status: edit.status, notes: value('notes') }, edit.status === 'signed' ? '已登记订单签订状态' : '已登记供应商履约');
    } else if (edit.kind === 'version') {
      submit({ action: 'publish_delivery', projectId: project.id, ...(edit.previous ? { packageId: edit.previous.packageId } : {}), title: value('title'), link: value('link'), notes: value('notes') }, '交付版本已登记，待审核');
    } else if (edit.kind === 'review') {
      submit({ action: 'review_delivery', id: edit.delivery.id, status: edit.status, feedback: value('feedback') }, edit.status === 'accepted' ? '已记录本版本验收' : '已记录修改意见');
    } else if (edit.kind === 'share') {
      submit({ action: 'share_document', resource: edit.resource, id: edit.id, days: Number(value('days')) }, '');
    } else if (edit.kind === 'revoke') {
      submit({ action: 'revoke_share', id: edit.share.id }, '协作链接已撤销');
    } else {
      const publish = edit.kind === 'portal-publish';
      submit({ action: publish ? 'publish_to_portal' : 'revoke_portal_document', resource: edit.resource, id: edit.id }, publish ? '已发布到登录门户' : '已从登录门户收回');
    }
  }

  const projectText = projectLabel(project);
  if (edit.kind === 'share') {
    if (shareReport) return <Modal title="协作链接已生成" sub={edit.title} busy={false} error="" close={close} submit={(e) => e.preventDefault()}>
      <ShareResult report={shareReport}/>
    </Modal>;
    return <Modal title={edit.resource === 'order' ? '创建供应商确认链接' : '创建客户审核链接'} sub={edit.title} busy={busy} error={error} close={close} submit={save} confirm="生成协作链接">
      <Field label="链接有效期（天）" required><input name="days" type="number" min="1" max="30" step="1" defaultValue="7" required/></Field>
      <p className="aops-form-hint">{edit.resource === 'order' ? '对方只能查看这一张采购单并确认收到。确认不等于签约、履约或付款。' : '对方只能查看此交付版本并反馈或确认验收。'}系统不会发送链接。</p>
    </Modal>;
  }
  if (edit.kind === 'revoke') return <Modal title="撤销协作链接" sub={edit.title} busy={busy} error={error} close={close} submit={save} confirm="撤销链接">
    <p className="aops-form-hint">撤销后该链接不能再打开，不会清除已经登记的协作结果。</p>
  </Modal>;
  if (edit.kind === 'portal-publish' || edit.kind === 'portal-revoke') {
    const publish = edit.kind === 'portal-publish';
    const name = edit.resource === 'order' ? '供应商门户' : '客户门户';
    return <Modal title={publish ? `发布到${name}` : `从${name}收回`} sub={[edit.title, edit.organization].filter(Boolean).join(' · ')} busy={busy} error={error} close={close} submit={save} confirm={publish ? '确认发布到门户' : '确认收回'}>
      <p className="aops-form-hint">{publish ? '只有已绑定该组织且拥有对应门户权限的账号，登录后才能看到这一条。不会自动发送通知或开放内部记录。' : '登录门户会隐藏这条单据，已经登记的反馈和回执会保留。如已创建免登录协作链接，请单独撤销。'}</p>
    </Modal>;
  }
  if (edit.kind === 'bid') return <Modal title={edit.bid ? '编辑供应商报价' : '登记供应商报价'} sub={projectText} busy={busy} error={error} close={close} submit={save} confirm="保存报价">
    <Field label="采购事项" required><input name="title" maxLength={160} required defaultValue={edit.bid?.title} placeholder="例：主片调色。同一事项用相同名称，便于比选。"/></Field>
    <CompanyField className="aops-field" caption={<>供应商<b aria-hidden="true"> *</b></>} lookup={supplierId?{scene:"risk",keyword:vendor(supplierId),label:"供应商风险排查"}:undefined}>
      <select name="supplierId" required value={supplierId} onChange={e=>setSupplierId(e.target.value)}>
      <option value="">选择已登记的供应商</option>
      {edit.bid?.supplierId && !suppliers.some(r => r.id === edit.bid?.supplierId) && <option value={edit.bid.supplierId}>{vendor(edit.bid.supplierId)}</option>}
      {suppliers.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    </CompanyField>
    <Field label="报价金额（元）" required><input name="amount" type="number" min="0.01" max="9999999999.99" step="0.01" inputMode="decimal" required defaultValue={edit.bid?.amount} placeholder="0.00"/></Field>
    <Field label="范围与报价说明"><textarea name="notes" rows={3} maxLength={2000} defaultValue={edit.bid?.notes} placeholder="记录服务范围、交期、税费或不含项目"/></Field>
  </Modal>;
  if (edit.kind === 'order') return <Modal title="选用报价并建立计划订单" sub={`${vendor(edit.bid.supplierId)} · ${amount(edit.bid.amount)}`} busy={busy} error={error} close={close} submit={save} confirm="选用并建立订单">
    <CompanyLookup scene="risk" keyword={vendor(edit.bid.supplierId)} label="供应商风险排查"/>
    <Field label="采购单名称" required><input name="title" defaultValue={edit.bid.title} maxLength={160} required/></Field>
    <Field label="约定交付日"><input name="due" type="date"/></Field>
    <Field label="采购说明"><textarea name="notes" rows={3} maxLength={2000} defaultValue={edit.bid.notes} placeholder="填写选用理由、范围或履约要求"/></Field>
    <p className="aops-form-hint">选用后保留供应商原始报价。计划订单不会自动生成应付或付款分录。</p>
  </Modal>;
  if (edit.kind === 'advance') return <Modal title={edit.status === 'signed' ? '确认已签订采购单' : '确认采购已履约'} sub={`${edit.order.title} · ${vendor(edit.order.supplierId)} · ${amount(edit.order.amount)}`} busy={busy} error={error} close={close} submit={save} confirm={edit.status === 'signed' ? '登记已签订' : '登记已履约'}>
    <Field label="本次状态说明"><textarea name="notes" rows={3} maxLength={2000} placeholder="可补充签订依据或验收说明"/></Field>
    <p className="aops-form-hint">这是采购状态记录，不会代签文件，也不会登记付款。</p>
  </Modal>;
  if (edit.kind === 'version') return <Modal title={edit.previous ? `登记修订版本 V${edit.previous.version + 1}` : '登记首个交付版本'} sub={projectText} busy={busy} error={error} close={close} submit={save} confirm="登记并送审">
    <Field label="交付物名称" required><input name="title" defaultValue={edit.previous?.title} maxLength={160} required placeholder="例：品牌形象片 60 秒版"/></Field>
    <Field label="预览或文件链接" required><input name="link" type="url" pattern="https?://.+" maxLength={2048} required placeholder="https://…"/></Field>
    <Field label="版本说明"><textarea name="notes" rows={4} maxLength={2000} placeholder="说明本次提交内容，或回应了哪些修改意见"/></Field>
    <p className="aops-form-hint">系统只记录链接和版本，不上传原文件，不向客户发送通知。请核对原链接的访问权限。</p>
  </Modal>;
  return <Modal title={edit.status === 'accepted' ? '记录验收结果' : '记录修改意见'} sub={`${edit.delivery.title} · V${edit.delivery.version}`} busy={busy} error={error} close={close} submit={save} confirm={edit.status === 'accepted' ? '确认验收' : '提交修改意见'}>
    <Field label={edit.status === 'accepted' ? '验收依据或说明' : '需要修改的内容'} required={edit.status === 'needsChanges'}>
      <textarea name="feedback" required={edit.status === 'needsChanges'} rows={4} maxLength={2000} placeholder={edit.status === 'accepted' ? '例：已收到客户邮件确认，可记录确认人和日期' : '按时间点或场景记录具体修改，例如 00:12 更换字幕'}/>
    </Field>
    <p className="aops-form-hint">只在公司内部记录结果，不调用客户的账号或通知渠道。</p>
  </Modal>;
}

function Metric({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return <div><small>{label}</small><strong>{value}</strong><p>{note}</p></div>;
}

function ShareControls({ resource, id, title, canShare, shares, open }: { resource: ShareResource; id: string; title: string; canShare: boolean; shares: Share[]; open: (edit: Edit) => void }) {
  const items = shares.filter(s => s.resource === resource && s.resourceId === id);
  if (!items.length && !canShare) return null;
  return <div className="aops-sharing">
    {canShare && <button className="aops-share-text" type="button" onClick={() => open({ kind: 'share', resource, id, title })}>{resource === 'order' ? '供应商确认链接' : '客户审核链接'} <ArrowUpRight size={13}/></button>}
    {!!items.length && <details className="aops-share-list"><summary>管理协作链接 · {items.length}</summary><ul>{items.map(share => {
      const expired = Date.parse(share.expiresAt) <= Date.now();
      return <li key={share.id}><span><strong>{share.revokedAt ? '已撤销' : expired ? '已过期' : share.respondedAt ? '对方已回复' : '待确认'}</strong><small>有效至 {time(share.expiresAt)}</small></span>
        {!share.revokedAt && !expired && <button className="aops-share-text" type="button" onClick={() => open({ kind: 'revoke', share, title })}>撤销</button>}
      </li>;
    })}</ul></details>}
  </div>;
}

function PortalControls({ resource, id, title, target, current = true, publications, canApprove, open }: { resource: ShareResource; id: string; title: string; target?: IndexedRecord; current?: boolean; publications: PortalPublication[]; canApprove: boolean; open: (edit: Edit) => void }) {
  const publication = publications.find(item => item.resource === resource && item.resourceId === id);
  const active = publication && !publication.revokedAt;
  const name = resource === 'order' ? '供应商门户' : '客户门户';
  if (!current && !publication) return null;
  return <div className="aops-portal-actions">
    {active ? <Badge tone={current ? 'green' : undefined}>{current ? '已发布到登录门户' : '历史版本发布记录'}</Badge> : publication?.revokedAt ? <Badge>已从门户收回</Badge> : <Badge>仅内部可见</Badge>}
    {canApprove && active && <button className="aops-share-text" type="button" onClick={() => open({ kind: 'portal-revoke', resource, id, title, organization: publication.organizationId === target?.id ? target.name : undefined })}>从门户收回</button>}
    {canApprove && !active && current && target && <button className="aops-share-text" type="button" onClick={() => open({ kind: 'portal-publish', resource, id, title, organization: target.name })}>发布到{name}</button>}
    {canApprove && !active && current && !target && <span className="aops-muted">{resource === 'order' ? '缺少有效供应商档案' : '请先为项目关联客户档案'}</span>}
  </div>;
}

function Procurement({ bids, orders, audit, shares, publications, suppliers, vendor, permissions, open }: { bids: Bid[]; orders: Order[]; audit: Audit[]; shares: Share[]; publications: PortalPublication[]; suppliers: IndexedRecord[]; vendor: (id: string) => string; permissions: Permissions; open: (edit: Edit) => void }) {
  const [group, setGroup] = useState('');
  const groups = [...new Set(bids.map(b => b.title))].sort(lexical);
  const visible = bids.filter(b => !group || group === b.title).sort((a, b) => lexical(a.title, b.title) || a.amount - b.amount);
  const signed = orders.filter(o => o.status !== 'planned');
  return <>
    <div className="aops-metrics" aria-label="采购概况">
      <Metric label="供应商报价" value={bids.length} note={`${groups.length} 个采购事项`}/>
      <Metric label="待签订采购单" value={orders.length - signed.length} note="仅为计划，尚未签订"/>
      <Metric label="已签采购金额" value={amount(signed.reduce((sum, row) => sum + row.amount, 0))} note="采购承诺，不是已付款金额"/>
      <Metric label="已确认履约" value={orders.filter(o => o.status === 'received').length} note="已确认供应商交付"/>
    </div>
    <section className="aops-panel" aria-label="供应商报价对比">
      <header className="aops-panel-head"><div><h3>供应商报价对比</h3><p>同一个采购事项用相同名称登记。对照范围、交期和金额后选用。</p></div>
        <div className="aops-actions">
          {!!groups.length && <select aria-label="筛选采购事项" value={group} onChange={e => setGroup(e.target.value)}><option value="">全部采购事项</option>{groups.map(g => <option key={g} value={g}>{g}</option>)}</select>}
          {permissions.canEdit && !!suppliers.length && <Button primary onClick={() => open({ kind: 'bid' })}><Plus size={15}/>登记报价</Button>}
        </div>
      </header>
      {!visible.length ? <Empty title="还没有可比较的报价">{suppliers.length ? '登记已收到的供应商报价，就能并排比较和选用。' : '先在往来单位档案登记供应商，再在这里录入报价。'}</Empty> : <div className="aops-table-scroll"><table>
        <thead><tr><th>采购事项 / 范围</th><th>供应商</th><th className="aops-num">报价金额</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>{visible.map(bid => <tr key={bid.id}>
          <td><strong>{bid.title}</strong>{bid.notes && <small className="aops-memo">{bid.notes}</small>}</td><td>{vendor(bid.supplierId)}</td>
          <td className="aops-num">{amount(bid.amount)}</td><td><Badge tone={bid.status === 'selected' ? 'green' : undefined}>{bid.status === 'selected' ? '已选用' : '待比选'}</Badge></td>
          <td>{bid.status === 'open' && permissions.canEdit ? <div className="aops-inline-actions"><button type="button" onClick={() => open({ kind: 'bid', bid })}>编辑</button><button type="button" onClick={() => open({ kind: 'order', bid })}>选用 <ChevronRight size={13}/></button></div> : bid.status === 'selected' ? <span className="aops-muted">已生成订单</span> : '—'}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
    <section className="aops-panel" aria-label="采购单进度">
      <header className="aops-panel-head"><div><h3>采购单进度</h3><p>计划订单、签订和履约分开记录。项目实际成本仍以财务账本为准。</p></div><PackageCheck size={21} className="aops-decoration" aria-hidden="true"/></header>
      {!orders.length ? <Empty title="还没有采购单">在报价对比中选用一条报价，即可建立计划订单。</Empty> : <div className="aops-table-scroll"><table>
        <thead><tr><th>采购单 / 供应商</th><th>约定交付</th><th className="aops-num">订单金额</th><th>状态</th><th>操作</th></tr></thead>
        <tbody>{orders.map(order => <tr key={order.id}>
          <td><strong>{order.title}</strong><small>{vendor(order.supplierId)}</small>{order.notes && <small className="aops-memo">{order.notes}</small>}
            {audit.filter(event => event.entity === 'order' && event.action === 'advance' && event.entityId === order.id && event.details?.notes).map(event => <small className="aops-memo" key={event.id}>{event.details?.to === 'signed' ? '签订' : '履约'}记录 · {event.details?.notes}</small>)}
            {order.supplierAcknowledgedAt && <small>供应商已确认收到 · {time(order.supplierAcknowledgedAt)}</small>}
          </td>
          <td>{date(order.due)}</td><td className="aops-num">{amount(order.amount)}</td>
          <td><Badge tone={order.status === 'received' ? 'green' : order.status === 'planned' ? 'gold' : undefined}>{ORDER_STATUS[order.status]}</Badge></td>
          <td>
            {permissions.canApprove && order.status !== 'received' && <div className="aops-inline-actions"><button type="button" onClick={() => open({ kind: 'advance', order, status: order.status === 'planned' ? 'signed' : 'received' })}>{order.status === 'planned' ? '登记签订' : '确认履约'} <ChevronRight size={13}/></button></div>}
            <PortalControls resource="order" id={order.id} title={order.title} target={suppliers.find(supplier => supplier.id === order.supplierId)} publications={publications} canApprove={permissions.canApprove} open={open}/>
            {permissions.canApprove && <ShareControls resource="order" id={order.id} title={order.title} canShare shares={shares} open={open}/>}
          </td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </>;
}

function DeliverableLink({ link }: { link: string }) {
  const href = externalHref(link);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">打开预览链接 <ArrowUpRight size={14}/></a> : <span className="aops-muted">无可用预览链接</span>;
}

function DeliveryDesk({ deliveries, shares, publications, client, permissions, open }: { deliveries: Delivery[]; shares: Share[]; publications: PortalPublication[]; client?: IndexedRecord; permissions: Permissions; open: (edit: Edit) => void }) {
  const packages = new Map<string, Delivery[]>();
  for (const delivery of deliveries) {
    const list = packages.get(delivery.packageId);
    if (list) list.push(delivery);
    else packages.set(delivery.packageId, [delivery]);
  }
  const grouped = [...packages.values()].map(rows => rows.sort((a, b) => b.version - a.version)).sort((a, b) => (b[0].updatedAt || '').localeCompare(a[0].updatedAt || ''));
  const latest = grouped.map(rows => rows[0]);
  const tone = (delivery: Delivery) => delivery.status === 'accepted' ? 'green' : delivery.status === 'needsChanges' ? 'gold' : undefined;
  return <>
    <div className="aops-metrics aops-delivery-metrics" aria-label="交付概况">
      <Metric label="交付物" value={latest.length} note={`${deliveries.length} 个已登记版本`}/>
      <Metric label="待审核" value={latest.filter(d => d.status === 'toReview').length} note="最新版本等待确认"/>
      <Metric label="需修改" value={latest.filter(d => d.status === 'needsChanges').length} note="等待提交修订版本"/>
      <Metric label="已验收" value={latest.filter(d => d.status === 'accepted').length} note="已记录验收结果"/>
    </div>
    <section className="aops-panel" aria-label="交付版本记录">
      <header className="aops-panel-head"><div><h3>交付版本记录</h3><p>每份交付物单独追踪版本、修改意见和验收结果。</p></div>{permissions.canEdit && <Button primary onClick={() => open({ kind: 'version' })}><Plus size={15}/>登记交付物</Button>}</header>
      {!grouped.length ? <Empty title="尚未登记交付物">把首个预览链接和版本说明登记在这里，再跟进审核结果。</Empty> : <div className="aops-delivery-list">
        {grouped.map(([delivery, ...history]) => <article className="aops-delivery" key={delivery.packageId}>
          <div className="aops-delivery-head"><span className="aops-delivery-icon"><Layers size={19}/></span><div><h4>{delivery.title}</h4><small>V{delivery.version} · {date(delivery.createdAt)}</small></div><Badge tone={tone(delivery)}>{DELIVERY_STATUS[delivery.status]}</Badge></div>
          {delivery.notes && <p className="aops-delivery-note">{delivery.notes}</p>}
          {delivery.feedback && <p className="aops-delivery-feedback"><strong>审核反馈</strong>{delivery.feedback}</p>}
          <div className="aops-delivery-actions"><DeliverableLink link={delivery.link}/><div className="aops-actions">
            {permissions.canApprove && delivery.status === 'toReview' && <><Button onClick={() => open({ kind: 'review', delivery, status: 'needsChanges' })}>记录修改意见</Button><Button primary onClick={() => open({ kind: 'review', delivery, status: 'accepted' })}><Check size={15}/>记录验收</Button></>}
            {permissions.canEdit && delivery.status === 'needsChanges' && <Button primary onClick={() => open({ kind: 'version', previous: delivery })}><Plus size={15}/>登记修订版本</Button>}
          </div></div>
          <PortalControls resource="delivery" id={delivery.id} title={`${delivery.title} · V${delivery.version}`} target={client} publications={publications} canApprove={permissions.canApprove} open={open}/>
          {permissions.canApprove && <ShareControls resource="delivery" id={delivery.id} title={`${delivery.title} · V${delivery.version}`} canShare={delivery.status === 'toReview'} shares={shares} open={open}/>}
          {!!history.length && <details className="aops-history"><summary>历史版本 · {history.length}</summary><ol>{history.map(old => <li key={old.id}><div><strong>V{old.version} · {old.title}</strong><small>{date(old.createdAt)}</small><Badge tone={tone(old)}>{DELIVERY_STATUS[old.status]}</Badge></div>{old.notes && <p>{old.notes}</p>}{old.feedback && <p>审核反馈 · {old.feedback}</p>}<DeliverableLink link={old.link}/><PortalControls resource="delivery" id={old.id} title={`${old.title} · V${old.version}`} target={client} current={false} publications={publications} canApprove={permissions.canApprove} open={open}/>{permissions.canApprove && <ShareControls resource="delivery" id={old.id} title={`${old.title} · V${old.version}`} canShare={false} shares={shares} open={open}/>}</li>)}</ol></details>}
        </article>)}
      </div>}
    </section>
  </>;
}

function ProjectDesk({ data, view, project, suppliers, client, reload }: { data: OpsData; view: AgencyOperationsView; project: IndexedRecord; suppliers: IndexedRecord[]; client?: IndexedRecord; reload: () => Promise<void> }) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [shareReport, setShareReport] = useState<ShareReport | null>(null);
  const lock = useRef(false);
  const body = data.permissions?.[view === 'procurement' ? 'procurement' : 'delivery'] || NO_PERMISSION;
  const vendor = (id: string) => suppliers.find(s => s.id === id)?.name || '未知供应商';
  const open = (next: Edit) => { setError(''); setNotice(''); setShareReport(null); setEdit(next); };
  async function save(action: Action, success: string) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const reply = await api<{ ok?: boolean; token?: string; expiresAt?: string }>(action);
      if (!reply?.ok) throw new Error('保存未确认，请刷新当前列表后核对。');
      if (action.action === 'share_document') {
        if (!reply.token || !reply.expiresAt) throw new Error('未收到可复制的链接，请刷新列表核对后再继续。');
        setShareReport({ url: collaborationUrl(reply.token), expiresAt: reply.expiresAt });
      } else {
        setEdit(null); setNotice(success);
      }
      await reload();
    } catch (e) { setError(message(e)); }
    finally { lock.current = false; setBusy(false); }
  }
  if (!body.canRead) return <section className="aops-panel"><Empty title="当前账号没有查看权限">请联系管理员，核对采购或交付权限。</Empty></section>;
  return <div className="aops-project-desk">
    {notice && <div className="aops-notice" role="status"><Check size={16}/>{notice}</div>}
    {view === 'procurement' ? <Procurement bids={data.bids.filter(b => b.projectId === project.id)} orders={data.purchaseOrders.filter(o => o.projectId === project.id)} audit={data.audit || []} shares={data.shares || []} publications={data.portalDocuments || []} suppliers={suppliers} vendor={vendor} permissions={body} open={open}/> : <DeliveryDesk deliveries={data.deliveries.filter(d => d.projectId === project.id)} shares={data.shares || []} publications={data.portalDocuments || []} client={client} permissions={body} open={open}/>}
    {edit && <Editor edit={edit} project={project} suppliers={suppliers} vendor={vendor} busy={busy} error={error} shareReport={shareReport} close={() => { if (!busy || shareReport) { setShareReport(null); setEdit(null); } }} submit={(action, success) => void save(action, success)}/>}
  </div>;
}

export default function AgencyOperations({ records, view, projectId, onOpenProject }: Props) {
  const [choice, setChoice] = useState('');
  const [data, setData] = useState<OpsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef(0);
  const projects = useMemo(() => records.filter(r => r.kind === 'project').filter(indexed), [records]);
  const suppliers = useMemo(() => records.filter(r => r.kind === 'contact' && r.role === '供应商').filter(indexed).sort((a, b) => lexical(a.name || '', b.name || '')), [records]);
  const selected = projectId ? projects.find(p => p.id === projectId) : projects.find(p => p.id === choice) || projects[0];
  const client = selected?.contactId ? records.filter(indexed).find(r => r.kind === 'contact' && r.role === '客户' && r.id === selected.contactId) : undefined;
  const reload = useCallback(async () => {
    const current = ++request.current;
    setLoading(true); setError('');
    try {
      const result = await api<OpsData>();
      if (!Array.isArray(result?.bids) || !Array.isArray(result?.purchaseOrders) || !Array.isArray(result?.deliveries)) throw new Error('工作台没有返回可读的采购和交付数据。');
      if (current === request.current) setData(result);
    } catch (e) { if (current === request.current) setError(message(e)); }
    finally { if (current === request.current) setLoading(false); }
  }, []);
  useEffect(() => {
    void reload();
    return () => { request.current++; };
  }, [reload]);

  const procurement = view === 'procurement';
  return <section className="aops-shell" aria-label={procurement ? '项目采购' : '项目交付'}>
    <header className="aops-header">
      <div className="aops-header-copy"><span className="aops-header-icon">{procurement ? <ShoppingBag size={21}/> : <ClipboardCheck size={21}/>}</span><div><p>{procurement ? '项目执行 · 供应商协作' : '项目执行 · 版本管理'}</p><h2>{procurement ? '项目采购' : '交付与审核'}</h2><small>{procurement ? '比较报价、选用供应商，再跟进采购签订与履约。' : '按项目留存预览链接、版本和验收意见。'}</small></div></div>
      <div className="aops-project-picker">
        {projects.length > 0 && (projectId ? <span className="aops-project-bound">{selected ? projectLabel(selected) : '项目不可用'}</span> : <label><span>当前项目</span><select value={selected?.id || ''} onChange={e => setChoice(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{projectLabel(p)}</option>)}</select></label>)}
        {selected && onOpenProject && <Button onClick={() => onOpenProject(selected.id)}>项目档案 <ArrowDownRight size={15}/></Button>}
        {data && <button className="aops-icon-button aops-refresh" type="button" aria-label="刷新采购和交付" disabled={loading} onClick={() => void reload()}><RefreshCw size={16} className={loading ? 'aops-spin' : ''}/></button>}
      </div>
    </header>
    {!data && loading && <div className="aops-panel aops-loading" role="status"><LoaderCircle className="aops-spin" size={20}/>正在读取项目采购和交付</div>}
    {error && <div className="aops-panel aops-fetch-error" role="alert"><div><strong>{data ? '无法刷新最新记录' : '暂时无法打开工作台'}</strong><p>{error}</p></div><Button onClick={() => void reload()} disabled={loading}><RefreshCw size={15}/>重试</Button></div>}
    {data && !selected && <section className="aops-panel"><Empty title={projectId ? '找不到这个项目' : '先在现有账本创建项目'}>采购、交付和条目都使用账本原有的项目档案，不需要另建一份。</Empty></section>}
    {data && selected && <ProjectDesk key={`${view}:${selected.id}`} data={data} view={view} project={selected} suppliers={suppliers} client={client} reload={reload}/>}
    <p className="aops-scope-note">{procurement ? '登记报价和采购状态不会自动记账。' : '审核状态不会自动发送通知或生成收款。'} 登录门户默认不显示未发布记录，免登录协作链接另行管理。</p>
  </section>;
}
