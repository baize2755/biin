import { webview } from '@kit.ArkWeb';
import { common } from '@kit.AbilityKit';
import { picker, fileIo } from '@kit.CoreFileKit';
import { appController } from './AppController';
import { localDate } from '../core/LedgerCore';
import { allowedDownloadUrl } from '../core/WebPolicy';

export async function exportWorkbenchPdf(controller: webview.WebviewController, context: common.UIAbilityContext, scope: string): Promise<string> {
  const origin = appController.client.origin;
  if (!scope || appController.scope !== scope || !allowedDownloadUrl(origin, controller.getUrl())) throw new Error('请先打开当前工作台页面');
  // The ArkWeb PDF API uses inches, not pixels or PDF points.
  const configuration: webview.PdfConfiguration = { width: 8.27, height: 11.69,
    marginTop: 0.3, marginBottom: 0.3, marginRight: 0.3, marginLeft: 0.3, shouldPrintBackground: false };
  const data: webview.PdfData = await controller.createPdf(configuration);
  if (appController.scope !== scope || appController.client.origin !== origin) throw new Error('账号状态已变化，未导出资料');
  const bytes: Uint8Array = data.pdfArrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > 64 * 1024 * 1024) throw new Error('PDF 生成结果为空或过大，请在浏览器中导出');
  const name: string = '柏应工作台_当前页面_' + localDate() + '.pdf';
  const pickerView = new picker.DocumentViewPicker(context);
  const uris: string[] = await pickerView.save({ newFileNames: [name] });
  if (!uris.length) return '已取消导出';
  if (appController.scope !== scope || appController.client.origin !== origin) throw new Error('工作台已锁定，未写入 PDF');
  const target = fileIo.openSync(uris[0], fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
  try {
    const buffer: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const written: number = fileIo.writeSync(target.fd, buffer);
    if (written !== buffer.byteLength) throw new Error('PDF 未完整写入，请重试');
  } finally { fileIo.closeSync(target); }
  return '当前页面 PDF 已保存到所选位置';
}
