import { http } from '@kit.NetworkKit';
import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { LedgerError } from '../core/LedgerCore';
import { normalizeWorkspaceOrigin } from '../model/Workspace';

const FILE_LIMIT: number = 24 * 1024 * 1024;
type Observer = (received: number, total: number) => void;

export class OriginalFile {
  path: string;
  size: number = 0;
  total: number = 0;
  complete: boolean = false;
  used: number = Date.now();
  listeners: Set<Observer> = new Set<Observer>();
  ready: Promise<string> = Promise.resolve('');
  cancel: () => void = (): void => {};
  transient: boolean;
  constructor(path: string, transient: boolean = false) { this.path = path; this.transient = transient; }
}

export class AttachmentFiles {
  private items: Map<string, OriginalFile> = new Map<string, OriginalFile>();
  private scope: string = '';
  private dir: string = '';
  initialize(cacheDir: string): void {
    this.dir = cacheDir;
    // Only this service owns these temporary files. Sweep leftovers after a process exit.
    let names: string[] = [];
    try { names = fileIo.listFileSync(cacheDir); } catch (_) { return; }
    for (const name of names) {
      if (/^ledger-(original|preview)-[a-f0-9-]{36}(\.[a-z0-9]+)?$/.test(name)) this.remove(cacheDir + '/' + name);
    }
  }
  open(scope: string, origin: string, cookie: string, id: string, name: string, listener: Observer, drive: boolean = false): OriginalFile {
    if (!scope || !/^baice_[a-f0-9]{14}=[A-Za-z0-9_-]{16,256}$/.test(cookie) || !this.dir ||
        !/^[a-f0-9-]{36}$/.test(id) || !origin || normalizeWorkspaceOrigin(origin) !== origin) {
      throw new LedgerError('请重新登录后读取原件');
    }
    if (this.scope !== scope) { this.clear(); this.scope = scope; }
    const key = drive ? 'drive:' + id : id;
    let item = this.items.get(key);
    if (item && item.complete) {
      let intact = false;
      try { intact = fileIo.statSync(item.path).size === item.size; } catch (_) {}
      if (!intact) { this.items.delete(key); this.remove(item.path); item = undefined; }
    }
    if (!item) {
      const ext = (name.match(/\.([a-z0-9]{1,6})$/i) || [])[1] || 'bin';
      const fresh = new OriginalFile(this.dir + '/ledger-original-' + util.generateRandomUUID() + '.' + ext.toLowerCase(),drive);
      this.items.set(key,fresh); item = fresh;
      fresh.ready = this.download(fresh,origin,id,cookie,drive).then((): string => {
        if (this.items.get(key) !== fresh) throw new LedgerError('附件读取已取消');
        fresh.complete = true; this.trim(); return fresh.path;
      }).catch((e: Error): string => {
        if (this.items.get(key) === fresh) this.items.delete(key);
        this.remove(fresh.path); throw e;
      });
    }
    item.used = Date.now(); item.listeners.add(listener); listener(item.size,item.total);
    return item;
  }
  release(item: OriginalFile, listener: Observer): void {
    item.listeners.delete(listener);
    if ((!item.complete || item.transient) && item.listeners.size === 0) {
      for (const id of this.items.keys()) { if (this.items.get(id) === item) this.items.delete(id); }
      item.cancel();
      if (item.complete) this.remove(item.path);
    }
    this.trim();
  }
  clear(): void {
    for (const item of this.items.values()) { item.cancel(); this.remove(item.path); }
    this.items.clear(); this.scope = '';
  }
  private trim(): void {
    const files = Array.from(this.items.values());
    let bytes = files.reduce((sum: number, f: OriginalFile) => sum + f.size, 0);
    const oldest = Array.from(this.items.keys()).sort((a: string,b: string) => (this.items.get(a)?.used || 0) - (this.items.get(b)?.used || 0));
    for (const id of oldest) {
      if (this.items.size <= 4 && bytes <= 48 * 1024 * 1024) return;
      const item = this.items.get(id);
      if (item && item.complete && !item.listeners.size) { this.items.delete(id); bytes -= item.size; this.remove(item.path); }
    }
  }
  private remove(path: string): void { try { fileIo.unlinkSync(path); } catch (_) {} }
  private async download(item: OriginalFile, origin: string, id: string, cookie: string, drive: boolean): Promise<void> {
    const file = fileIo.openSync(item.path,fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
    const conn = http.createHttp();
    try {
      await new Promise<void>((resolve,reject) => {
        let finished = false; let ended = false; let status = 0; let lastUpdate = 0;
        const stop = (error: Object): void => { if (!finished) { finished = true; reject(error); } };
        const finish = (): void => {
          if (finished || !ended || !status) return;
          if (!item.size || (item.total > 0 && item.size !== item.total) || fileIo.statSync(file.fd).size !== item.size) {
            stop(new LedgerError('原件下载不完整，请重试')); return;
          }
          finished = true; resolve();
        };
        item.cancel = (): void => { stop(new LedgerError('附件读取已取消')); };
        conn.on('headersReceive',(raw: Object) => {
          if (finished) return;
          const headers = raw as Record<string,string>;
          for (const k of Object.keys(headers)) {
            if (k.toLowerCase() === 'content-length') {
              const length = Number(headers[k]);
              if (length > FILE_LIMIT) stop(new LedgerError('原件超过 24 MB'));
              else if (Number.isInteger(length) && length > 0) item.total = length;
            }
          }
        });
        conn.on('dataReceive',(chunk: ArrayBuffer) => {
          if (finished) return;
          try {
            if (item.size + chunk.byteLength > FILE_LIMIT) throw new LedgerError('原件超过 24 MB');
            let pos = 0;
            while (pos < chunk.byteLength) {
              const n = fileIo.writeSync(file.fd,pos === 0 ? chunk : chunk.slice(pos));
              if (n <= 0) throw new LedgerError('手机缓存空间不足，原件未完整写入');
              pos += n;
            }
            item.size += pos;
            if (Date.now() - lastUpdate >= 100 || item.size === item.total) {
              lastUpdate = Date.now(); item.listeners.forEach((f: Observer) => f(item.size,item.total));
            }
          } catch (e) { stop(e as Object); }
        });
        conn.on('dataEnd',() => { ended = true; try { finish(); } catch (e) { stop(e as Object); } });
        const options: http.HttpRequestOptions = { method:http.RequestMethod.GET, header:{ 'Cookie':cookie,'Accept':'application/octet-stream','Accept-Encoding':'identity' },
          maxRedirects:0, usingCache:false, maxLimit:FILE_LIMIT, connectTimeout:15000, readTimeout:300000 };
        const endpoint = drive ? '/ledger/api/drive/file/' : '/ledger/api/files/';
        conn.requestInStream(origin + endpoint + id,options).then((code: number) => {
          if (code !== 200) { stop(new LedgerError(code === 401 || code === 403 ? '登录已过期，请重新登录' : '无法下载原件（' + code + '）',code)); return; }
          status = code; finish();
        }).catch(() => { stop(new LedgerError('原件传输中断，请检查网络后重试')); });
      });
    } finally { item.cancel = (): void => {}; conn.destroy(); fileIo.closeSync(file); }
  }
}
