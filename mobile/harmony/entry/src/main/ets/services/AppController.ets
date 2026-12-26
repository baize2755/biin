import { common } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { DataRecord, Draft, Snapshot, SyncEngine, draftFor, LedgerError, pullSnapshot } from '../core/LedgerCore';
import { SessionViews } from '../core/SessionViews';
import { CloudClient } from './CloudClient';
import { normalizeWorkspaceOrigin } from '../model/Workspace';
import { NativeStore, SecureVault, Session, LocalPolicy } from './NativeStore';
import { AttachmentFiles } from './AttachmentFiles';
import { authenticate } from './HarmonyServices';
import { deletionBlocker, requireUnchanged } from '../core/RecordActions';

const WORKSPACE_ASSET: string = 'biin-workspace-origin-v1';
const SESSION_ASSET: string = 'biin-workspace-session-v1';
const POLICY_ASSET: string = 'biin-workspace-policy-v1';

export class AppController {
  readonly sessionViews: SessionViews = new SessionViews();
  originals: AttachmentFiles = new AttachmentFiles();
  client: CloudClient = new CloudClient();
  store: NativeStore = new NativeStore();
  vault: SecureVault = new SecureVault();
  policy: LocalPolicy = new LocalPolicy();
  snapshot: Snapshot = { records: [], revision: 0, fetchedAt: 0 };
  scope: string = '';
  offline: boolean = false;
  context: common.UIAbilityContext | undefined = undefined;
  private ready: Promise<void> | undefined = undefined;
  private engine: SyncEngine = new SyncEngine(this.client, this.store);
  private epoch: number = 0;
  private activeWrites: number = 0;
  private authenticating: boolean = false;
  private snapshotWrites: Promise<void> = Promise.resolve();
  private touch(): void { AppStorage.setOrCreate('dataEpoch', (AppStorage.get<number>('dataEpoch') || 0) + 1); }
  private async installSnapshot(scope: string, epoch: number, snapshot: Snapshot): Promise<void> {
    const write = this.snapshotWrites.then(async (): Promise<void> => {
      if (!scope || epoch !== this.epoch || scope !== this.scope || snapshot.revision < this.snapshot.revision) return;
      if (this.client.session.offlineAllowed) await this.store.saveSnapshot(scope, snapshot);
      if (epoch === this.epoch && scope === this.scope && snapshot.revision >= this.snapshot.revision) this.snapshot = snapshot;
    });
    this.snapshotWrites = write.catch(() => {});
    await write;
  }
  async init(context: common.UIAbilityContext): Promise<void> {
    this.context = context;
    if (!this.ready) this.ready = this.initialize(context); await this.ready;
  }
  private async initialize(context: common.UIAbilityContext): Promise<void> {
    this.originals.initialize(context.cacheDir);
    await this.store.init(context);
    const origin = await this.vault.read(WORKSPACE_ASSET);
    if (origin) this.connectWorkspace(origin);
    const policy = await this.vault.read(POLICY_ASSET);
    if (policy) this.policy = JSON.parse(policy) as LocalPolicy;
    AppStorage.setOrCreate('reducedMotion', this.policy.reducedMotion);
  }
  get workspaceOrigin(): string { return this.client.origin; }
  connectWorkspace(address: string): void {
    const origin = normalizeWorkspaceOrigin(address);
    if (origin === this.client.origin) return;
    if (this.scope || this.authenticating || this.activeWrites || this.engine.running) {
      throw new LedgerError('请先完成当前操作并退出，再切换工作室。');
    }
    this.lock();
    this.setClient(new CloudClient(origin));
  }
  private setClient(client: CloudClient): void {
    this.client = client;
    this.engine = new SyncEngine(client, this.store);
  }
  async unlock(): Promise<void> {
    if (!this.client.origin || this.authenticating || this.scope) throw new LedgerError('请先登录当前工作室。');
    const client = this.client;
    const epoch = this.epoch;
    this.authenticating = true;
    try {
      if (this.policy.biometric && !(await authenticate())) throw new LedgerError('未完成解锁，可改用账号密码登录');
      const raw = await this.vault.read(SESSION_ASSET);
      if (!raw) throw new LedgerError('首次使用请登录工作室账号。');
      const session = JSON.parse(raw) as Session;
      if (session.origin !== client.origin || !session.accountId || !session.permissionKey ||
          !Number.isFinite(session.expiresAt) || session.expiresAt * 1000 <= Date.now()) {
        throw new LedgerError('当前工作室的登录已失效，请使用账号密码登录。');
      }
      if (client !== this.client || epoch !== this.epoch) throw new LedgerError('工作台状态已改变，请重新登录。');
      client.session = session;
      let offline = false;
      try { await client.status(); }
      catch (error) {
        const status = error instanceof LedgerError ? error.status : 500;
        if (session.offlineAllowed !== true || ![0, 502, 503, 504].includes(status)) throw error as Error;
        offline = true;
      }
      await this.enter(client, epoch, offline);
      if (!offline) await this.vault.write(SESSION_ASSET, JSON.stringify(client.session));
    } catch (error) {
      if (client === this.client && epoch === this.epoch) this.lock();
      throw error as Error;
    } finally { this.authenticating = false; }
  }
  async login(username: string, password: string): Promise<void> {
    if (!this.client.origin || this.authenticating || this.scope) throw new LedgerError('请先确认工作室地址。');
    const client = this.client;
    const epoch = this.epoch;
    this.authenticating = true;
    try {
      await client.login(username, password);
      if (client !== this.client || epoch !== this.epoch) throw new LedgerError('工作台状态已改变，请重新登录。');
      await this.vault.write(WORKSPACE_ASSET, client.origin);
      await this.vault.write(SESSION_ASSET, JSON.stringify(client.session));
      await this.enter(client, epoch, false);
    } catch (error) {
      if (client === this.client && epoch === this.epoch) {
        if (client.session.cookie) {
          try { await client.logout(); } catch (_) {}
          try { await this.vault.remove(SESSION_ASSET); } catch (_) {}
        }
        this.lock();
      }
      throw error as Error;
    } finally { this.authenticating = false; }
  }
  private async enter(client: CloudClient, epoch: number, offline: boolean): Promise<void> {
    const scope = this.accountScope(client);
    const snapshot = offline ? await this.store.snapshot(scope) : await pullSnapshot(client);
    if (!snapshot) throw new LedgerError('本机没有可用的加密缓存，请联网登录。');
    if (client !== this.client || epoch !== this.epoch) throw new LedgerError('工作台状态已改变，请重新登录。');
    this.originals.clear();
    this.sessionViews.reset(scope);
    this.scope = scope;
    this.offline = offline;
    await this.installSnapshot(scope, epoch, snapshot);
    if (client !== this.client || epoch !== this.epoch) throw new LedgerError('工作台状态已改变，请重新登录。');
    AppStorage.setOrCreate('locked', false); this.touch();
  }
  private accountScope(client: CloudClient): string {
    const session = client.session;
    return JSON.stringify([client.origin, session.accountId, session.permissionKey]);
  }
  async verifyWorkspaceSession(): Promise<void> {
    const client = this.client;
    const scope = this.scope;
    if (!scope) throw new LedgerError('请先登录工作室。', 401);
    try { await client.status(); }
    catch (error) {
      if (client === this.client && [401, 403].includes((error as LedgerError).status)) this.lock();
      throw error as Error;
    }
    if (client !== this.client || scope !== this.scope) throw new LedgerError('工作台状态已改变。');
    if (scope !== this.accountScope(client)) {
      this.lock();
      throw new LedgerError('当前账号权限已变化，请重新登录。', 401);
    }
  }
  async refresh(): Promise<void> {
    const epoch = this.epoch; const scope = this.scope; const client = this.client;
    await this.verifyWorkspaceSession();
    const snapshot = await pullSnapshot(client);
    if (!scope || epoch !== this.epoch) return;
    await this.installSnapshot(scope, epoch, snapshot);
    if (epoch === this.epoch && scope === this.scope) this.offline = false;
    this.touch();
  }
  async save(record: DataRecord, baseJSON: string): Promise<string> {
    if (!this.scope) throw new LedgerError('请先登录');
    const scope = this.scope;
    const epoch = this.epoch;
    const existing = await this.store.list(scope);
    if (epoch !== this.epoch || scope !== this.scope) throw new LedgerError('工作台状态已改变。');
    const old = existing.find((d: Draft) => d.id === String(record['id']));
    if (old && old.state === 'uncertain') throw new LedgerError('此草稿的上次保存结果未确认，请先同步再编辑');
    const draft = draftFor(scope, record, old ? old.baseJSON : baseJSON);
    if (old) draft.createdAt = old.createdAt;
    await this.store.put(draft); this.touch();
    if (epoch !== this.epoch || scope !== this.scope) return '已存入原工作室的加密草稿。';
    try { await this.sync(); return (await this.store.list(scope)).some((d: Draft) => d.id === draft.id) ? '已存本机草稿，请在“我的”查看待处理原因' : '已保存到云端账本'; }
    catch (error) {
      const remaining = (await this.store.list(draft.scope)).some((d: Draft) => d.id === draft.id);
      if (epoch === this.epoch && (error as LedgerError).status === 401) this.lock();
      return remaining ? '已存本机草稿：' + (error as Error).message : '云端已确认保存，刷新未完成，请稍后刷新';
    }
  }
  async sync(): Promise<void> {
    if (!this.scope) throw new LedgerError('请先登录');
    const epoch = this.epoch; const scope = this.scope; const engine = this.engine; this.activeWrites++;
    try {
      await this.verifyWorkspaceSession();
      const snapshot = await engine.sync(scope);
      if (epoch !== this.epoch) return;
      await this.installSnapshot(scope, epoch, snapshot);
    } finally { this.activeWrites--; this.touch(); }
  }
  async remove(record: DataRecord, reason: string): Promise<string> {
    if (!this.scope) throw new LedgerError('请先登录');
    if (this.activeWrites || this.engine.running) throw new LedgerError('请等待当前同步完成后再删除');
    if (!reason.trim() || reason.length > 500) throw new LedgerError('删除原因请填写 1—500 字');
    const scope = this.scope; const epoch = this.epoch; const client = this.client; this.activeWrites++;
    let attempted: boolean = false; let confirmed: boolean = false;
    try {
      await this.verifyWorkspaceSession();
      const before = await pullSnapshot(client);
      if (epoch !== this.epoch || scope !== this.scope) throw new LedgerError('账号状态已改变，请重新打开记录');
      const id = String(record['id']);
      requireUnchanged(record, before.records.find((r: DataRecord) => String(r['id']) === id));
      const drafts = await this.store.list(scope);
      const blocker = deletionBlocker(record, before.records, drafts);
      if (blocker) throw new LedgerError(blocker);
      if (epoch !== this.epoch || scope !== this.scope) throw new LedgerError('账号状态已改变，请重新打开记录');
      // Never enqueue or automatically retry a destructive operation. The cloud
      // revalidates references, month locks, revision and audit reason atomically.
      attempted = true; await client.remove(before.revision, record, reason); confirmed = true;
      const after = await pullSnapshot(client);
      if (epoch !== this.epoch || scope !== this.scope) throw new LedgerError('删除请求已提交，请重新登录后核对');
      if (after.records.some((r: DataRecord) => String(r['id']) === id)) throw new LedgerError('尚未确认记录已删除，请刷新核对');
      await this.installSnapshot(scope, epoch, after);
      if (epoch !== this.epoch || scope !== this.scope) throw new LedgerError('删除请求已提交，请重新登录后核对');
      return '已删除，操作原因已记入云端记录';
    } catch (error) {
      if ((error as LedgerError).status === 401) this.lock();
      if (attempted && !(error as LedgerError).status) throw new LedgerError(confirmed ? '云端已确认删除，刷新未完成，请返回列表刷新核对' : '删除结果未确认，请先刷新核对后再操作');
      throw (error as Error);
    } finally { this.activeWrites--; this.touch(); }
  }
  async setBiometric(enabled: boolean): Promise<void> {
    if (enabled && !(await authenticate())) throw new LedgerError('未完成验证，尚未开启应用锁');
    this.policy.biometric = enabled; await this.vault.write(POLICY_ASSET, JSON.stringify(this.policy)); this.touch();
  }
  async setReducedMotion(enabled: boolean): Promise<void> {
    this.policy.reducedMotion = enabled; AppStorage.setOrCreate('reducedMotion', enabled);
    await this.vault.write(POLICY_ASSET, JSON.stringify(this.policy));
  }
  lock(): void {
    this.sessionViews.reset('');
    this.originals.clear();
    this.epoch++; this.snapshot = { records: [], revision: 0, fetchedAt: 0 }; this.scope = ''; this.offline = false;
    const origin = this.client.origin;
    this.client.session = new Session();
    this.setClient(new CloudClient(origin));
    try { webview.WebCookieManager.clearAllCookiesSync(true); } catch (_) {}
    AppStorage.setOrCreate('locked', true); this.touch();
  }
  async logout(): Promise<string> {
    if (this.activeWrites || this.authenticating || this.engine.running) throw new LedgerError('正在确认云端操作，请稍后退出。');
    const client = this.client;
    const scope = this.scope;
    this.authenticating = true;
    let revoked = true;
    try {
      try { await client.logout(); } catch (_) { revoked = false; }
      await this.vault.remove(SESSION_ASSET);
      if (scope) await this.store.clearSnapshot(scope);
    } finally {
      // 待同步草稿继续保存在原工作台与账号的加密空间。
      this.lock();
      this.authenticating = false;
    }
    return revoked ? '已退出登录，本机待同步草稿保留' : '已清除本机登录；网络恢复后可在管理页面撤销该手机会话';
  }
}
export const appController: AppController = new AppController();
