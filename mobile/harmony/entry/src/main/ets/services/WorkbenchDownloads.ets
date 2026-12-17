import { webview } from '@kit.ArkWeb';
import { common } from '@kit.AbilityKit';
import { picker, fileIo } from '@kit.CoreFileKit';
import { allowedDownloadUrl, safeDownloadName } from '../core/WebPolicy';
import { appController } from './AppController';

const DOWNLOAD_LIMIT_BYTES: number = 64 * 1024 * 1024;

// Downloads stay in the ArkWeb cookie context, including same-origin blob exports.
// A completed temporary file is copied only to the destination selected by the user.
export class WorkbenchDownloads {
  delegate: webview.WebDownloadDelegate = new webview.WebDownloadDelegate();
  private context: common.UIAbilityContext;
  private scope: string;
  private origin: string;
  private notify: (message: string) => void;
  private item: webview.WebDownloadItem | undefined = undefined;
  private path: string = '';
  private name: string = '';
  private disposed: boolean = false;
  private exporting: boolean = false;
  constructor(context: common.UIAbilityContext, scope: string, origin: string, notify: (message: string) => void,
    limitMessage: string = '文件超过 64 MB，请在浏览器中下载') {
    this.context = context; this.scope = scope; this.origin = origin; this.notify = notify;
    this.delegate.onBeforeDownload((item: webview.WebDownloadItem) => {
      if (!this.active() || this.item || this.exporting || !allowedDownloadUrl(this.origin, item.getUrl())) {
        item.cancel(); this.notify('当前下载未开始，请完成已有下载或重新登录后再试'); return;
      }
      if (item.getTotalBytes() > DOWNLOAD_LIMIT_BYTES) {
        item.cancel();
        this.notify(limitMessage);
        return;
      }
      this.item = item; this.name = safeDownloadName(item.getSuggestedFileName());
      this.path = this.context.cacheDir + '/ledger-download-' + Date.now() + '-' + this.name;
      try { item.start(this.path); this.notify('正在下载 ' + this.name); }
      catch (_) { this.item = undefined; this.cleanup(); this.notify('无法开始下载，请重试'); }
    });
    this.delegate.onDownloadUpdated((item: webview.WebDownloadItem) => {
      if (!this.item || this.item.getGuid() !== item.getGuid()) return;
      const permitted = this.active() && allowedDownloadUrl(this.origin, item.getUrl());
      if (!permitted || item.getReceivedBytes() > DOWNLOAD_LIMIT_BYTES) {
        item.cancel();
        this.item = undefined;
        this.cleanup();
        this.notify(permitted ? limitMessage : '下载已停止，请重新确认后操作');
      }
    });
    this.delegate.onDownloadFinish((item: webview.WebDownloadItem) => {
      if (!this.item || this.item.getGuid() !== item.getGuid()) return;
      this.item = undefined;
      if (!this.active() || !allowedDownloadUrl(this.origin, item.getUrl())) { this.cleanup(); return; }
      if (item.getReceivedBytes() > DOWNLOAD_LIMIT_BYTES || item.getTotalBytes() > DOWNLOAD_LIMIT_BYTES) {
        this.cleanup();
        this.notify(limitMessage);
        return;
      }
      this.exportCompleted();
    });
    this.delegate.onDownloadFailed((item: webview.WebDownloadItem) => {
      if (!this.item || this.item.getGuid() !== item.getGuid()) return;
      this.item = undefined; this.cleanup(); this.notify('下载未完成（' + item.getLastErrorCode() + '），可重试');
    });
  }
  private active(): boolean {
    return !this.disposed && !!this.scope && appController.scope === this.scope && appController.client.origin === this.origin;
  }
  private cleanup(): void {
    if (!this.path) return;
    try { fileIo.unlinkSync(this.path); } catch (_) {}
    this.path = '';
  }
  private async exportCompleted(): Promise<void> {
    if (!this.active()) { this.cleanup(); return; }
    this.exporting = true;
    try {
      const view = new picker.DocumentViewPicker(this.context);
      const uris: string[] = await view.save({ newFileNames: [this.name] });
      if (!this.active() || !uris.length) { this.notify('已取消保存'); return; }
      const target = fileIo.openSync(uris[0], fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      try { fileIo.copyFileSync(this.path, target.fd); }
      finally { fileIo.closeSync(target); }
      this.notify('已保存 ' + this.name + '，可在所选位置查看');
    } catch (_) { if (!this.disposed) this.notify('文件未保存，请重试并选择可写位置'); }
    finally { this.exporting = false; this.cleanup(); }
  }
  dispose(): void {
    this.disposed = true;
    if (this.item) { try { this.item.cancel(); } catch (_) {} }
    this.item = undefined;
    // Do not remove a file while the system save dialog is returning it.
    if (!this.exporting) this.cleanup();
  }
}
