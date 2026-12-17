export interface WorkspaceIdentity {
  displayName: string;
}

export interface ProjectSummary {
  id: string;
  code: string;
  name: string;
  status: string;
}

export interface ScheduleItem {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  phase: string;
}

export interface ProjectSchedule {
  available: boolean;
  tasks: ScheduleItem[];
}

interface AccountActor {
  source?: string;
  displayName?: string;
  username?: string;
  permissions?: string[];
}

interface AuthReply {
  authenticated?: boolean;
  actor?: AccountActor;
}

interface LedgerRow {
  kind?: string;
  id?: string;
  code?: string;
  name?: string;
  status?: string;
}

interface LedgerPage {
  records?: LedgerRow[];
  next?: string | null;
  revision?: number;
}

interface TaskRow {
  id?: string;
  title?: string;
  startDate?: string;
  endDate?: string;
  phase?: string;
  archived?: boolean;
}

interface SchedulePlan {
  tasks?: TaskRow[];
}

interface ProjectReply {
  ok?: boolean;
  project?: LedgerRow;
  plan?: SchedulePlan;
}

export interface WorkspaceRequest {
  url: string;
  origin: string;
  cookie: string;
  body?: string;
}

export interface WorkspaceResponse {
  status: number;
  body: string;
  setCookies: string[];
}

export interface WorkspaceTransport {
  send(request: WorkspaceRequest): Promise<WorkspaceResponse>;
}

export class WorkspaceError extends Error {
  readonly status: number;

  constructor(message: string, status: number = 0) {
    super(message);
    this.status = status;
  }
}

export function normalizeWorkspaceOrigin(input: string): string {
  const value = input.trim();
  const address = /^https:\/\/([a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(value);
  if (!address) throw new WorkspaceError('请输入 HTTPS 工作台根地址，例如 https://studio.example.com。');

  const host = address[1].toLowerCase();
  const labels = host.split('.');
  const validLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  if (host.length > 253 || labels.length < 2 || !labels.every(label => validLabel.test(label)) ||
      !/^[a-z]/.test(labels[labels.length - 1])) {
    throw new WorkspaceError('请使用受系统信任的 HTTPS 域名连接。');
  }

  const port = address[2] === undefined ? 443 : Number(address[2]);
  if (port < 1 || port > 65535) throw new WorkspaceError('请输入有效的 HTTPS 端口。');
  return 'https://' + host + (port === 443 ? '' : ':' + port.toString());
}

function malformed(): WorkspaceError {
  return new WorkspaceError('服务器返回了无法读取的数据，请核对工作台地址和版本。');
}

export function workspaceCookie(headers: string[]): string {
  const matches: string[] = [];
  for (const header of headers) {
    const parts = header.split(';').map(part => part.trim());
    if (!/^baice_[a-f0-9]{14}=[A-Za-z0-9_-]{16,256}$/.test(parts[0])) continue;
    const attributes = parts.slice(1).map(part => part.toLowerCase());
    if (attributes.includes('secure') && attributes.includes('httponly') &&
        parts.includes('Path=/ledger') && !attributes.some(part => part.startsWith('domain='))) {
      matches.push(parts[0]);
    }
  }
  if (matches.length !== 1) throw new WorkspaceError('服务器没有返回有效的工作台会话，请核对 HTTPS 配置。');
  return matches[0];
}

function field(value: string | undefined): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function responseError(status: number, login: boolean): WorkspaceError {
  if (status >= 300 && status < 400) return new WorkspaceError('服务器要求跳转，请直接填写最终的 HTTPS 工作台地址。', status);
  if (status === 401) return new WorkspaceError(login ? '账号或密码不正确，请核对后再试。' : '登录已过期，请重新登录。', status);
  if (status === 403) return new WorkspaceError('当前账号没有执行此操作的权限。', status);
  if (status === 404) return new WorkspaceError('工作台入口或所选项目已不可用。', status);
  if (status === 429) return new WorkspaceError('操作过于频繁，请稍后重试。', status);
  return new WorkspaceError('工作台暂时无法完成请求，请稍后重试。', status);
}

export class WorkspaceApi {
  private readonly origin: string;
  private readonly transport: WorkspaceTransport;
  private cookie: string = '';

  constructor(address: string, transport: WorkspaceTransport) {
    this.origin = normalizeWorkspaceOrigin(address);
    this.transport = transport;
  }

  private async request(path: string, body?: string, cookie: string = this.cookie): Promise<WorkspaceResponse> {
    let response: WorkspaceResponse;
    try {
      const options: WorkspaceRequest = { url: this.origin + path, origin: this.origin, cookie, body };
      response = await this.transport.send(options);
    } catch (_) {
      throw new WorkspaceError('无法通过 HTTPS 连接工作台，请检查网络、地址和证书。');
    }
    if (response.status < 200 || response.status >= 300) {
      if (response.status === 401 && cookie === this.cookie) this.cookie = '';
      throw responseError(response.status, path === '/ledger/auth/login');
    }
    return response;
  }

  private async read(path: string): Promise<string> {
    if (!this.cookie) throw responseError(401, false);
    return (await this.request(path)).body;
  }

  async login(username: string, password: string): Promise<WorkspaceIdentity> {
    if (this.cookie) throw new WorkspaceError('请先退出当前工作台。');
    if (!username.trim() || !password) throw new WorkspaceError('请输入工作台账号和密码。');
    const response = await this.request('/ledger/auth/login', JSON.stringify({ username: username.trim(), password }));
    this.cookie = workspaceCookie(response.setCookies);
    try {
      let session: AuthReply;
      try { session = JSON.parse(await this.read('/ledger/auth/me')) as AuthReply; } catch (error) {
        if (error instanceof WorkspaceError) throw error;
        throw malformed();
      }
      const actor = session?.actor;
      if (session?.authenticated !== true || !actor || actor.source !== 'local' || !Array.isArray(actor.permissions)) {
        throw malformed();
      }
      if (!actor.permissions.includes('project.read') && !actor.permissions.includes('finance.read')) {
        throw new WorkspaceError('当前账号没有查看项目的权限。', 403);
      }
      return { displayName: field(actor.displayName) || field(actor.username) || '工作台成员' };
    } catch (error) {
      try { await this.logout(); } catch (_) { /* 本机已清除会话。 */ }
      throw error as Error;
    }
  }

  async logout(): Promise<void> {
    const session = this.cookie;
    this.cookie = '';
    if (session) await this.request('/ledger/auth/logout', '{}', session);
  }

  async projects(): Promise<ProjectSummary[]> {
    const projects: ProjectSummary[] = [];
    let cursor = '';
    let revision: number | undefined = undefined;
    while (true) {
      const raw = await this.read('/ledger/api/data' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''));
      let page: LedgerPage;
      try { page = JSON.parse(raw) as LedgerPage; } catch (_) { throw malformed(); }
      if (!page || !Array.isArray(page.records) || typeof page.revision !== 'number' ||
          (page.next !== null && (typeof page.next !== 'string' || page.next <= cursor))) throw malformed();
      if (revision !== undefined && revision !== page.revision) {
        throw new WorkspaceError('读取期间项目数据已更新，请刷新重试。', 409);
      }
      revision = page.revision;
      for (const row of page.records) {
        if (!row || row.kind !== 'project') continue;
        const id = field(row.id);
        if (!id) throw malformed();
        projects.push({ id, code: field(row.code), name: field(row.name) || '未命名项目', status: field(row.status) });
      }
      if (page.next === null) return projects;
      cursor = page.next;
    }
  }

  async schedule(projectId: string): Promise<ProjectSchedule> {
    const raw = await this.read('/ledger/api/projects/overview?projectId=' + encodeURIComponent(projectId) + '&compact=1');
    let result: ProjectReply;
    try { result = JSON.parse(raw) as ProjectReply; } catch (_) { throw malformed(); }
    if (!result || result.ok !== true || result.project?.id !== projectId) throw malformed();
    if (result.plan === undefined) return { available: false, tasks: [] };
    if (!result.plan || !Array.isArray(result.plan.tasks)) throw malformed();

    const tasks: ScheduleItem[] = [];
    for (const row of result.plan.tasks) {
      if (!row || row.archived === true) continue;
      const id = field(row.id);
      const title = field(row.title);
      if (!id || !title) throw malformed();
      const start = field(row.startDate);
      const end = field(row.endDate);
      tasks.push({ id, title, phase: field(row.phase), startDate: isDate(start) ? start : '', endDate: isDate(end) ? end : '' });
    }
    tasks.sort((left, right) => {
      const a = left.startDate || left.endDate || '9999';
      const b = right.startDate || right.endDate || '9999';
      return a.localeCompare(b);
    });
    return { available: true, tasks };
  }
}
