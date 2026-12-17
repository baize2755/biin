import { webview } from '@kit.ArkWeb';
import { CloudClient } from './CloudClient';
import { workbenchUrl, workbenchCookie } from '../core/WebPolicy';

// Prepare the private cookie jar before constructing Web with the real target URL.
// No credential-bearing URLs, JavaScript bridges, or non-TLS fallback are used.
let cookieWrites: Promise<void> = Promise.resolve();

export function prepareWorkbenchSession(client: CloudClient, active: () => boolean, verify?: () => Promise<void>): Promise<void> {
  const write = cookieWrites.then(async (): Promise<void> => {
    if (!active()) throw new Error('工作台会话已变更');
    if (verify) await verify();
    else await client.status();
    if (!active()) throw new Error('工作台会话已变更');
    const value: string = workbenchCookie(client.session.cookie);
    webview.WebviewController.initializeWebEngine();
    await webview.WebCookieManager.configCookie(workbenchUrl(client.origin), value, true, true);
    if (!active()) {
      // A lock or workspace switch can happen while configCookie is pending.
      // Clear before releasing the queue so a newer session is never wiped.
      webview.WebCookieManager.clearAllCookiesSync(true);
      throw new Error('工作台会话已变更');
    }
  });
  cookieWrites = write.catch(() => {});
  return write;
}
