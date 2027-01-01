import { http } from '@kit.NetworkKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { DataRecord, Gateway, LedgerError, LedgerPage } from '../core/LedgerCore';
import { LeadCommandPacket, LeadTouchDetails, LeadConversion, LeadDraft, LeadOverview, LeadResult, readLeadOverview, readLeadResult } from '../core/Leads';
import { isOpcSessionCookie, opcCookieExpiry, readOpcIdentity } from '../core/OpcSession';
import { normalizeWorkspaceOrigin, workspaceCookie, WorkspaceError } from '../model/Workspace';
import { Session } from './NativeStore';

export interface AccountStatus { authenticated: boolean; username: string; account_id: string; csrf: string; expires_at: number; }
interface LoginRequest { username: string; password: string; }
interface SaveOperation { action: string; record: DataRecord; }
interface SaveRequest { revision: number; ops: SaveOperation[]; reason?: string; }
interface SaveReply { ok: boolean; revision: number; records?: DataRecord[]; }
interface ContactTextRequest { text: string; }
interface ContractRequest { arg: Object; native: boolean; }
interface ErrorReply { error?: string; }
export interface Attachment { id: string; name: string; size: number; }
export interface WorkspaceFormField { name: string; value: string; }

function nativeModulePath(path: string): string {
  const pathname = path.split('?')[0];
  if (!/^\/ledger\/api\/(?:crm|calendar|drive|leads|opc|assistant|updates|project-planner|mobile|receipts)(?:\/[a-zA-Z0-9_-]+)*$/.test(pathname) ||
      /[#\\\r\n]/.test(path)) throw new LedgerError('工作台模块路径无效。', 400);
  return pathname;
}

function sessionCookieHeaders(response: http.HttpResponse): string[] {
  const headers = response.header as Record<string, string | string[]>;
  if (!headers) return [];

  const cookies: string[] = [];
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== 'set-cookie') continue;
    const value = headers[key];
    if (typeof value === 'string') cookies.push(value);
    else if (Array.isArray(value)) cookies.push(...value);
  }
  return cookies;
}

function networkFailure(code: number): LedgerError {
  if (code === 2300047) return new LedgerError('服务器要求跳转，请直接填写最终的 HTTPS 工作台地址。', 302);
  if ([2300035, 2300051, 2300058, 2300059, 2300060, 2300077, 2300082, 2300083, 2300090, 2300091, 2300098].includes(code)) {
    return new LedgerError('无法验证工作台 HTTPS 安全连接，请核对域名与证书。', 495);
  }
  if ([2300005, 2300006, 2300007, 2300028, 2300052, 2300055, 2300056].includes(code)) {
    return new LedgerError('网络暂不可达，已保存的本机草稿会保留。');
  }
  return new LedgerError('无法建立工作台连接，请核对地址、网络和系统权限。', 500);
}

function responseFailure(response: http.HttpResponse): LedgerError {
  const status = response.responseCode;
  if (status >= 300 && status < 400) {
    return new LedgerError('服务器要求跳转，请直接填写最终的 HTTPS 工作台地址。', status);
  }
  if (status >= 500) return new LedgerError('工作台服务暂不可用，请稍后重试。', status);

  let message = '请求未完成（' + status + '）';
  if (typeof response.result === 'string') {
    try {
      const reply = JSON.parse(response.result) as ErrorReply;
      if (typeof reply?.error === 'string' && reply.error.trim()) message = reply.error.trim().slice(0, 240);
    } catch (_) {}
  }
  return new LedgerError(message, status);
}

function requestReadTimeout(path: string, upload: boolean): number {
  if (path.startsWith('/ledger/api/updates/harmony/download?')) return 75000;
  if (upload || path === '/ledger/api/projects/recognize') return 300000;
  // Allow for the workspace AI's 180-second deadline and document preparation.
  if (path.endsWith('/recognize') || path === '/ledger/api/contracts/analyze' ||
      path === '/ledger/api/project-planner' || path === '/ledger/api/assistant/config' ||
      path === '/ledger/api/mobile/tax-reminders' || path === '/ledger/api/opc/company' ||
      path === '/ledger/api/opc/billing' || path === '/ledger/api/opc/enroll' || path === '/ledger/api/opc/finance' || path === '/ledger/api/opc/budget' || path === '/ledger/api/opc/costPreview') return 210000;
  if (path === '/ledger/api/mobile/contract-review') {
    return 150000;
  }
  if (path === '/ledger/api/opc/pitches' || path === '/ledger/api/mobile/insights') {
    return 60000;
  }
  if (path === '/ledger/api/reimbursements/command') return 110000;
  if (path.includes('/pages/')) return 100000;
  if (path.includes('/contracts/')) return 60000;
  return 20000;
}

export class CloudClient implements Gateway {
  readonly origin: string;
  session: Session = new Session();

  constructor(origin: string = '') {
    try {
      this.origin = origin.trim() ? normalizeWorkspaceOrigin(origin) : '';
    } catch (error) {
      throw new LedgerError(error instanceof WorkspaceError ? error.message : '请输入有效的 HTTPS 工作台根地址。', 400);
    }
  }

  private async request(path: string, method: http.RequestMethod, body: string | ArrayBuffer = '', files?: http.MultiFormData[], binary: boolean = false, resuming: boolean = false): Promise<http.HttpResponse> {
    if (!this.origin) throw new LedgerError('请先填写 HTTPS 工作台地址。', 400);
    const login = path === '/ledger/auth/login';
    const logout = path === '/ledger/auth/logout';
    if (!login && !logout && path !== '/ledger/auth/me' && !path.startsWith('/ledger/api/')) {
      throw new LedgerError('请求路径不允许。', 400);
    }
    const session = this.session;
    if (!login && (session.origin !== this.origin || !isOpcSessionCookie(session.cookie) ||
        (!logout && (!Number.isSafeInteger(session.expiresAt) || session.expiresAt * 1000 <= Date.now())))) {
      this.session = new Session();
      throw new LedgerError('登录已过期，请重新登录。', 401);
    }

    const headers: Record<string, string> = { 'Accept': binary ? 'application/octet-stream' : 'application/json' };
    if (!login) headers['Cookie'] = session.cookie;
    if (method !== http.RequestMethod.GET) {
      headers['Origin'] = this.origin;
      headers['Content-Type'] = files ? 'multipart/form-data' : typeof body === 'string' ? 'application/json' : 'application/octet-stream';
    }
    const options: http.HttpRequestOptions = {
      method: method, header: headers, expectDataType: binary ? http.HttpDataType.ARRAY_BUFFER : http.HttpDataType.STRING,
      usingCache: false, connectTimeout: resuming ? 4000 : 12000, readTimeout: resuming ? 5000 : requestReadTimeout(path, files !== undefined || typeof body !== 'string' || binary),
      maxRedirects: 0
    };
    if (binary) options.maxLimit=24*1024*1024;
    if (path === '/ledger/api/opc/finance') {
      options.maxLimit = 12 * 1024 * 1024;
    }
    if (files) options.multiFormDataList = files;
    else if (body) options.extraData = body;

    const connection = http.createHttp();
    try {
      const response = await connection.request(this.origin + path, options);
      if (response.responseCode < 200 || response.responseCode >= 300) {
        if (!login && response.responseCode === 401 && this.session === session) this.session = new Session();
        throw responseFailure(response);
      }
      return response;
    } catch (error) {
      if (error instanceof LedgerError) throw error;
      throw networkFailure((error as BusinessError).code);
    } finally {
      connection.destroy();
    }
  }

  async login(username: string, password: string): Promise<Session> {
    if (this.session.cookie) throw new LedgerError('请先退出当前工作台。', 409);
    if (!username.trim() || !password) throw new LedgerError('请输入工作台账号和密码。', 400);

    const payload: LoginRequest = { username: username.trim(), password };
    const response = await this.request('/ledger/auth/login', http.RequestMethod.POST, JSON.stringify(payload));
    const cookies = sessionCookieHeaders(response);
    let cookie: string;
    try {
      cookie = workspaceCookie(cookies);
    } catch (_) {
      throw new LedgerError('服务器没有返回有效的工作台会话，请核对 HTTPS 配置。', 422);
    }
    const expiresAt = opcCookieExpiry(cookies, cookie);
    if (!expiresAt) throw new LedgerError('服务器没有返回有效的会话期限。', 422);

    const session = new Session();
    session.origin = this.origin;
    session.cookie = cookie;
    session.expiresAt = expiresAt;
    this.session = session;
    try {
      const identity = readOpcIdentity(typeof response.result === 'string' ? response.result : '');
      if (!identity) throw new LedgerError('工作台返回了无法识别的账号信息。', 422);
      session.accountId = identity.accountId;
      await this.status();
      return session;
    } catch (error) {
      if (this.session === session) {
        try { await this.logout(); } catch (_) {}
      }
      throw error as Error;
    }
  }

  async status(resuming: boolean = false): Promise<AccountStatus> {
    const session = this.session;
    const response = await this.request('/ledger/auth/me', http.RequestMethod.GET, '', undefined, false, resuming);
    if (this.session !== session) throw new LedgerError('登录状态已改变，请重新登录。', 401);

    const identity = readOpcIdentity(typeof response.result === 'string' ? response.result : '');
    if (!identity) throw new LedgerError('工作台返回了无法识别的账号信息。', 422);
    if (session.accountId && session.accountId !== identity.accountId) {
      this.session = new Session();
      throw new LedgerError('登录账号已改变，请重新登录。', 401);
    }

    session.accountId = identity.accountId;
    session.username = identity.username;
    session.isWorkspaceOwner = identity.isWorkspaceOwner;
    session.permissionKey = identity.permissionKey;
    session.offlineAllowed = identity.offlineAllowed;
    return { authenticated: true, username: session.username, account_id: session.accountId, csrf: '', expires_at: session.expiresAt };
  }

  async logout(): Promise<void> {
    const session = this.session;
    try {
      if (session.cookie) await this.request('/ledger/auth/logout', http.RequestMethod.POST, '{}');
    } finally {
      if (this.session === session) this.session = new Session();
    }
  }
  async page(cursor: string): Promise<LedgerPage> {
    return JSON.parse((await this.request('/ledger/api/data' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), http.RequestMethod.GET)).result as string) as LedgerPage;
  }
  async leads(): Promise<LeadOverview> {
    const response = await this.request('/ledger/api/crm', http.RequestMethod.GET);
    return readLeadOverview(response.result as string);
  }
  private async leadCommand(command: LeadCommandPacket): Promise<LeadResult> {
    const response = await this.request('/ledger/api/crm', http.RequestMethod.POST, JSON.stringify(command));
    return readLeadResult(response.result as string);
  }
  async saveLead(revision: number, draft: LeadDraft, requestId: string, id: string = ''): Promise<LeadResult> {
    return this.leadCommand({
      action: 'save_lead', revision, id, requestId, title: draft.title, categoryId: draft.categoryId,
      company: draft.company, person: draft.person, contact: draft.contact, source: draft.source,
      notes: draft.notes, followUpDate: draft.followUpDate, expectedCents: draft.expectedCents, materialIds: draft.materialIds
    });
  }
  async touchLead(revision: number, id: string, note: string, followUpDate: string,
    phase?: string, next?: string, details?: LeadTouchDetails): Promise<LeadResult> {
    return this.leadCommand({ action: 'touch_lead', revision, id, note, followUpDate, phase, next,
      requestId: details?.requestId, company: details?.company, person: details?.person, contact: details?.contact,
      materialIds: details?.materialIds });
  }
  async archiveLead(revision: number, id: string, archived: boolean): Promise<LeadResult> {
    return this.leadCommand({ action: 'archive_lead', revision, id, archived });
  }
  async convertLead(revision: number, draft: LeadConversion): Promise<LeadResult> {
    return this.leadCommand({
      action: 'convert_lead', revision, id: draft.id, title: draft.title, categoryId: draft.categoryId,
      clientId: draft.clientId, company: draft.company, personId: draft.personId,
      createPerson: draft.createPerson, stage: draft.stage, followUpDate: draft.followUpDate
    });
  }
  async save(revision: number, record: DataRecord): Promise<number> {
    const operation: SaveOperation = { action: 'save', record: record };
    const operations: SaveOperation[] = [operation];
    const payload: SaveRequest = { revision: revision, ops: operations };
    const body: string = JSON.stringify(payload);
    const reply = JSON.parse((await this.request('/ledger/api/data', http.RequestMethod.POST, body)).result as string) as SaveReply;
    if (!reply.ok || !Number.isInteger(reply.revision)) throw new LedgerError('未取得云端保存确认');
    const saved = reply.records?.find((item: DataRecord) => item['id'] === record['id'] && item['kind'] === record['kind']);
    if (saved && typeof saved['code'] === 'string' && ['project', 'contract'].includes(String(record['kind']))) record['code'] = saved['code'];
    return reply.revision;
  }
  async upload(path: string, name: string, mime: string): Promise<Attachment> {
    const file: http.MultiFormData = { name: 'file', contentType: mime, remoteFileName: name, filePath: path };
    const files: http.MultiFormData[] = [file];
    return JSON.parse((await this.request('/ledger/api/files', http.RequestMethod.POST, '', files)).result as string) as Attachment;
  }
  async remove(revision: number, record: DataRecord, reason: string): Promise<number> {
    if (!reason.trim()) throw new LedgerError('请填写删除原因');
    const operation: SaveOperation = { action: 'delete', record: record };
    const payload: SaveRequest = { revision: revision, ops: [operation], reason: reason.trim() };
    const reply = JSON.parse((await this.request('/ledger/api/data', http.RequestMethod.POST, JSON.stringify(payload))).result as string) as SaveReply;
    if (!reply.ok || !Number.isInteger(reply.revision)) throw new LedgerError('删除结果尚未确认，请刷新核对');
    return reply.revision;
  }
  async recognizeContactText(source: string): Promise<DataRecord> {
    const body: ContactTextRequest = { text: source };
    return JSON.parse((await this.request('/ledger/api/contacts/recognize', http.RequestMethod.POST, JSON.stringify(body))).result as string) as DataRecord;
  }
  async contractAction(action: string, arg: Object): Promise<DataRecord> {
    if (!['edit-text','save-text','template-info','check-fields','analyze','generate','ai-status','ai-test'].includes(action)) throw new LedgerError('合同操作不允许');
    const payload: ContractRequest = { arg: arg, native: true };
    return JSON.parse((await this.request('/ledger/api/contracts/' + action, http.RequestMethod.POST, JSON.stringify(payload))).result as string) as DataRecord;
  }
  async signatureJobs(contractId: string): Promise<DataRecord> {
    const route = '/ledger/api/contracts/signature-jobs?contractId=' + encodeURIComponent(contractId);
    const response = await this.request(route, http.RequestMethod.GET);
    return JSON.parse(response.result as string) as DataRecord;
  }
  async checkSignature(contractId: string, eventId: string): Promise<DataRecord> {
    const body: DataRecord = { 'contractId':contractId, 'eventId':eventId };
    const response = await this.request('/ledger/api/contracts/signature-check', http.RequestMethod.POST, JSON.stringify(body));
    return JSON.parse(response.result as string) as DataRecord;
  }
  async uploadContract(path: string, name: string, action: string, contractId: string = ''): Promise<DataRecord> {
    if (!['upload-template', 'signed'].includes(action)) throw new LedgerError('上传操作不允许');
    if (action === 'signed' && !/^[a-f0-9-]{36}$/.test(contractId)) throw new LedgerError('合同编号无效');
    const suffix: string = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const mime: string = suffix === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : suffix === 'pdf' ? 'application/pdf' : suffix === 'png' ? 'image/png' : 'image/jpeg';
    const file: http.MultiFormData = { name: 'file', contentType: mime, remoteFileName: name, filePath: path };
    return JSON.parse((await this.request('/ledger/api/contracts/' + action + (contractId ? '?id=' + encodeURIComponent(contractId) : ''), http.RequestMethod.POST, '', [file])).result as string) as DataRecord;
  }
  async projectAction(action: string, payload: DataRecord): Promise<DataRecord> {
    const reads: string[] = ['overview', 'status', 'preview', 'document', 'jobs'];
    if (!reads.includes(action) && !['recognize','confirm','command','startJob','retry'].includes(action)) {
      throw new LedgerError('项目操作不允许');
    }
    const read: boolean = reads.includes(action);
    let query: string = '';
    if (['overview','document','jobs'].includes(action)) {
      query = '?projectId=' + encodeURIComponent(String(payload['projectId'] || ''));
    }
    if (action === 'overview') query += '&compact=1';
    if (action === 'document') query += '&documentId=' + encodeURIComponent(String(payload['documentId'] || ''));
    if (action === 'preview') query = '?importId=' + encodeURIComponent(String(payload['importId'] || '')) + '&compact=1';
    const route: string = action === 'startJob' ? 'jobs' : action;
    const response = await this.request('/ledger/api/projects/' + route + query,
      read ? http.RequestMethod.GET : http.RequestMethod.POST, read ? '' : JSON.stringify(payload));
    return JSON.parse(response.result as string) as DataRecord;
  }

  async uploadProjectAttachment(path: string, name: string, mime: string, projectId: string, documentType: string, scheduleYear: string = ''): Promise<Attachment> {
    const file: http.MultiFormData = { name:'file', contentType:mime, remoteFileName:name, filePath:path };
    const query = '?projectId=' + encodeURIComponent(projectId) + '&documentType=' + encodeURIComponent(documentType) + '&scheduleYear=' + encodeURIComponent(scheduleYear);
    const response = await this.request('/ledger/api/projects/jobs' + query, http.RequestMethod.POST, '', [file]);
    const result = JSON.parse(response.result as string) as DataRecord;
    return result['file'] as Attachment;
  }
  async mobileInfo(): Promise<DataRecord> { return JSON.parse((await this.request('/ledger/api/mobile', http.RequestMethod.GET)).result as string) as DataRecord; }
  async workspaceGet(path: string): Promise<DataRecord> {
    nativeModulePath(path);
    return JSON.parse((await this.request(path, http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async workspacePost(path: string, data: DataRecord): Promise<DataRecord> {
    nativeModulePath(path);
    return JSON.parse((await this.request(path, http.RequestMethod.POST, JSON.stringify(data))).result as string) as DataRecord;
  }
  async workspaceForm(path: string, fields: WorkspaceFormField[]): Promise<DataRecord> {
    nativeModulePath(path);
    const form: http.MultiFormData[] = fields.map((field: WorkspaceFormField): http.MultiFormData => {
      const part: http.MultiFormData = { name: field.name, contentType: 'text/plain', data: field.value };
      return part;
    });
    return JSON.parse((await this.request(path, http.RequestMethod.POST, '', form)).result as string) as DataRecord;
  }
  async workspaceUploadBytes(path: string, bytes: ArrayBuffer): Promise<DataRecord> {
    if (nativeModulePath(path) !== '/ledger/api/drive/upload') throw new LedgerError('此模块不接受文件上传。', 400);
    return JSON.parse((await this.request(path, http.RequestMethod.POST, bytes)).result as string) as DataRecord;
  }
  async workspaceDownload(path: string): Promise<ArrayBuffer> {
    nativeModulePath(path);
    return (await this.request(path, http.RequestMethod.GET, '', undefined, true)).result as ArrayBuffer;
  }
  async reimbursement(id: string = ''): Promise<DataRecord> {
    const query = id ? '?id=' + encodeURIComponent(id) : '';
    return JSON.parse((await this.request('/ledger/api/reimbursements'+query,http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async reimbursementCommand(input: DataRecord): Promise<DataRecord> {
    return JSON.parse((await this.request('/ledger/api/reimbursements/command',http.RequestMethod.POST,JSON.stringify(input))).result as string) as DataRecord;
  }
  async reimbursementReceipt(fileId: string, recordId: string = ''): Promise<DataRecord> {
    const body: DataRecord = {'kind':'reimbursement','fileId':fileId,'recordId':recordId};
    return JSON.parse((await this.request('/ledger/api/receipts/recognize',http.RequestMethod.POST,JSON.stringify(body))).result as string) as DataRecord;
  }
  async business(query: string): Promise<DataRecord> {
    return JSON.parse((await this.request('/ledger/api/business?'+query,http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async projectPosition(id: string): Promise<DataRecord> {
    return JSON.parse((await this.request('/ledger/api/projects/position?id='+encodeURIComponent(id),http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async businessLink(revision: number, link: DataRecord, entry?: DataRecord): Promise<void> {
    const ops: SaveOperation[] = [];
    if (entry) ops.push({action:'save',record:entry});
    ops.push({action:'save',record:link});
    const payload: SaveRequest = {revision:revision,ops:ops,reason:'确认同一笔业务'};
    const reply = JSON.parse((await this.request('/ledger/api/data',http.RequestMethod.POST,JSON.stringify(payload))).result as string) as SaveReply;
    if (!reply.ok) throw new LedgerError('未取得业务关联保存确认');
  }
  async external(id: string = ''): Promise<DataRecord> {
    const url='/ledger/api/reimbursements/external'+(id?'?id='+encodeURIComponent(id):'');
    return JSON.parse((await this.request(url,http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async externalCommand(input: DataRecord): Promise<DataRecord> {
    return JSON.parse((await this.request('/ledger/api/reimbursements/external',http.RequestMethod.POST,JSON.stringify(input))).result as string) as DataRecord;
  }
  async reimbursementAccount(input: DataRecord): Promise<DataRecord> {
    return JSON.parse((await this.request('/ledger/api/reimbursements/bank-account',http.RequestMethod.POST,JSON.stringify(input))).result as string) as DataRecord;
  }
  async externalFile(intakeId: string, fileId: string): Promise<ArrayBuffer> {
    const path='/ledger/api/reimbursements/external/file?id='+encodeURIComponent(intakeId)+'&fileId='+encodeURIComponent(fileId);
    return (await this.request(path,http.RequestMethod.GET,'',undefined,true)).result as ArrayBuffer;
  }
  async exportReimbursement(id: string): Promise<DataRecord> {
    const query = '?id=' + encodeURIComponent(id);
    return JSON.parse((await this.request('/ledger/api/reimbursements/export'+query,http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async pdfPage(id: string, page: number): Promise<DataRecord> {
    if (!/^[a-f0-9-]{36}$/.test(id) || !Number.isInteger(page) || page < 1) throw new LedgerError('附件或页码无效');
    const response = await this.request('/ledger/api/files/' + id + '/pages/' + page,http.RequestMethod.GET);
    return JSON.parse(response.result as string) as DataRecord;
  }
  async attachmentThumbnail(id: string): Promise<DataRecord> {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new LedgerError('附件编号无效');
    return JSON.parse((await this.request('/ledger/api/files/' + id + '/thumbnail', http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async attachmentInfo(id: string): Promise<DataRecord> {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new LedgerError('附件编号无效');
    return JSON.parse((await this.request('/ledger/api/files/' + id + '/info', http.RequestMethod.GET)).result as string) as DataRecord;
  }
  async recognize(id: string): Promise<DataRecord> {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new LedgerError('附件编号无效');
    return JSON.parse((await this.request('/ledger/api/files/' + id + '/recognize', http.RequestMethod.POST, '{}')).result as string) as DataRecord;
  }
}
