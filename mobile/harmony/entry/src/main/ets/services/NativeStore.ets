import { asset } from '@kit.AssetStoreKit';
import { util } from '@kit.ArkTS';
import { relationalStore } from '@kit.ArkData';
import { common } from '@kit.AbilityKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { Draft, DraftRepository, Snapshot } from '../core/LedgerCore';

export class Session {
  cookie: string = '';
  origin: string = '';
  username: string = '';
  accountId: string = '';
  isWorkspaceOwner: boolean = false;
  permissionKey: string = '';
  offlineAllowed: boolean = false;
  expiresAt: number = 0;
}
export class LocalPolicy {
  biometric: boolean = false;
  reducedMotion: boolean = false;
}
export class SecureVault {
  private bytes(value: string): Uint8Array { return new util.TextEncoder().encodeInto(value); }
  private query(alias: string): asset.AssetMap {
    const query: asset.AssetMap = new Map();
    query.set(asset.Tag.ALIAS, this.bytes(alias));
    query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL);
    return query;
  }
  async read(alias: string): Promise<string> {
    try {
      const rows = await asset.query(this.query(alias));
      if (!rows.length) return '';
      const secret = rows[0].get(asset.Tag.SECRET) as Uint8Array;
      return util.TextDecoder.create('utf-8').decodeToString(secret);
    } catch (error) {
      if ((error as BusinessError).code === 24000002) return '';
      throw new Error('系统安全存储暂不可用，请检查设备锁屏设置');
    }
  }
  async write(alias: string, value: string): Promise<void> {
    const query: asset.AssetMap = new Map(); query.set(asset.Tag.ALIAS, this.bytes(alias));
    const attributes: asset.AssetMap = new Map(); attributes.set(asset.Tag.SECRET, this.bytes(value));
    try { await asset.update(query, attributes); }
    catch (error) {
      if ((error as BusinessError).code !== 24000002) throw new Error('无法保存到系统安全存储');
      attributes.set(asset.Tag.ALIAS, this.bytes(alias));
      attributes.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_FIRST_UNLOCKED);
      attributes.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER);
      await asset.add(attributes);
    }
  }
  async remove(alias: string): Promise<void> {
    const query: asset.AssetMap = new Map(); query.set(asset.Tag.ALIAS, this.bytes(alias));
    try { await asset.remove(query); }
    catch (error) { if ((error as BusinessError).code !== 24000002) throw new Error('无法清除安全会话'); }
  }
}
export class NativeStore implements DraftRepository {
  private db: relationalStore.RdbStore | undefined = undefined;
  async init(context: common.UIAbilityContext): Promise<void> {
    this.db = await relationalStore.getRdbStore(context, {
      name: 'biin_workspace_secure_v1.db', securityLevel: relationalStore.SecurityLevel.S3, encrypt: true
    });
    await this.db.executeSql('CREATE TABLE IF NOT EXISTS drafts (scope TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(scope,id))');
    await this.db.executeSql('CREATE TABLE IF NOT EXISTS snapshots (scope TEXT PRIMARY KEY, payload TEXT NOT NULL)');
    await this.db.executeSql('CREATE TABLE IF NOT EXISTS recent_views (slot INTEGER PRIMARY KEY, scope TEXT NOT NULL, payload TEXT NOT NULL)');
  }
  private database(): relationalStore.RdbStore {
    if (!this.db) throw new Error('本地加密账本尚未准备完成'); return this.db;
  }
  async put(draft: Draft): Promise<void> {
    await this.database().executeSql('INSERT OR REPLACE INTO drafts (scope,id,payload,created) VALUES (?,?,?,?)', [draft.scope, draft.id, JSON.stringify(draft), draft.createdAt]);
  }
  async list(scope: string): Promise<Draft[]> {
    const result = await this.database().querySql('SELECT payload FROM drafts WHERE scope=? ORDER BY created', [scope]);
    const rows: Draft[] = [];
    try { while (result.goToNextRow()) rows.push(JSON.parse(result.getString(0)) as Draft); }
    finally { result.close(); }
    return rows;
  }
  async remove(id: string, scope: string): Promise<void> {
    await this.database().executeSql('DELETE FROM drafts WHERE scope=? AND id=?', [scope, id]);
  }
  async saveSnapshot(scope: string, snapshot: Snapshot): Promise<void> {
    await this.database().executeSql('INSERT OR REPLACE INTO snapshots (scope,payload) VALUES (?,?)', [scope, JSON.stringify(snapshot)]);
  }
  async snapshot(scope: string): Promise<Snapshot | undefined> {
    const result = await this.database().querySql('SELECT payload FROM snapshots WHERE scope=?', [scope]);
    try { return result.goToFirstRow() ? JSON.parse(result.getString(0)) as Snapshot : undefined; }
    finally { result.close(); }
  }
  // Single current account. These projections live in the same S3 encrypted
  // database as the offline ledger. They never contain a cookie or a draft.
  async recentViews(scope: string): Promise<string> {
    const rows = await this.database().querySql('SELECT payload FROM recent_views WHERE slot=1 AND scope=?', [scope]);
    try { return rows.goToFirstRow() ? rows.getString(0) : ''; }
    finally { rows.close(); }
  }
  async saveViews(scope: string, json: string): Promise<void> {
    if (!scope || json.length > 384 * 1024) return;
    await this.database().executeSql('INSERT OR REPLACE INTO recent_views (slot,scope,payload) VALUES (1,?,?)', [scope, json]);
  }
  async clearViews(): Promise<void> {
    await this.database().executeSql('DELETE FROM recent_views');
  }
  async clearSnapshot(scope: string): Promise<void> {
    await this.database().executeSql('DELETE FROM snapshots WHERE scope=?', [scope]);
  }
}
