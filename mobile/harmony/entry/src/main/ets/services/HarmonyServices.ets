import { common } from '@kit.AbilityKit';
import { userAuth } from '@kit.UserAuthenticationKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { picker, fileIo, fileUri } from '@kit.CoreFileKit';
import { uniformTypeDescriptor } from '@kit.ArkData';
import { systemShare } from '@kit.ShareKit';
import { util } from '@kit.ArkTS';
import { DataRecord } from '../core/LedgerCore';
import { CloudClient, Attachment } from './CloudClient';

export async function authenticate(): Promise<boolean> {
  const types: userAuth.UserAuthType[] = [];
  for (const type of [userAuth.UserAuthType.FINGERPRINT, userAuth.UserAuthType.FACE]) {
    try { userAuth.getAvailableStatus(type, userAuth.AuthTrustLevel.ATL1); types.push(type); } catch (_) {}
  }
  if (!types.length) throw new Error('设备未配置可用的指纹或面容，请使用账号密码登录');
  const instance = userAuth.getUserAuthInstance({ challenge: cryptoFramework.createRandom().generateRandomSync(16).data, authType: types, authTrustLevel: userAuth.AuthTrustLevel.ATL1 }, { title: '解锁柏应工作台', navigationButtonText: '使用账号密码' });
  return await new Promise<boolean>((resolve: (value: boolean) => void) => {
    const callback: userAuth.IAuthCallback = {
      onResult: (result: userAuth.UserAuthResult): void => {
        instance.off('result', callback); resolve(result.result === userAuth.UserAuthResultCode.SUCCESS);
      }
    };
    instance.on('result', callback); instance.start();
  });
}
export async function chooseAttachment(context: common.UIAbilityContext, client: CloudClient, projectId: string = '', documentType: string = '', scheduleYear: string = ''): Promise<Attachment | undefined> {
  const view = new picker.DocumentViewPicker(context);
  const uris = await view.select({ maxSelectNumber: 1, fileSuffixFilters: ['附件|.pdf,.jpg,.jpeg,.png,.webp,.docx,.doc,.xlsx,.txt,.md,.csv'] });
  if (!uris.length) return undefined;
  return uploadSelectedAttachment(context,client,uris[0],projectId,documentType,scheduleYear);
}

export async function uploadSelectedAttachment(context: common.UIAbilityContext, client: CloudClient, uri: string,
  projectId: string = '', documentType: string = '', scheduleYear: string = ''): Promise<Attachment> {
  const source = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
  const path = context.cacheDir + '/voucher-' + util.generateRandomUUID();
  try {
    const size = fileIo.statSync(source.fd).size;
    if (!size || size > 24 * 1024 * 1024) throw new Error('附件单个不超过24MB；豆包票据识别限8MB');
    const original = new fileUri.FileUri(uri).name;
    const extension = original.slice(original.lastIndexOf('.') + 1).toLowerCase();
    let mime = '';
    if (extension === 'pdf') mime = 'application/pdf';
    else if (extension === 'jpg' || extension === 'jpeg') mime = 'image/jpeg';
    else if (extension === 'png') mime = 'image/png';
    else if (extension === 'webp') mime = 'image/webp';
    else if (extension === 'docx') mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    else if (extension === 'doc') mime = 'application/msword';
    else if (extension === 'xlsx') mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    else if (extension === 'csv') mime = 'text/csv';
    else if (extension === 'txt' || extension === 'md') mime = 'text/plain';
    if (!mime) throw new Error('请选择支持的凭证或文档附件');
    fileIo.copyFileSync(source.fd, path);
    if (projectId) return await client.uploadProjectAttachment(path, original, mime, projectId, documentType, scheduleYear);
    return await client.upload(path, original, mime);
  } finally {
    fileIo.closeSync(source);
    try { fileIo.unlinkSync(path); } catch (_) {}
  }
}

export async function chooseVoucherFiles(context: common.UIAbilityContext, client: CloudClient, maxFiles: number,
  active: () => boolean, onFile: (attachment: Attachment, index: number, total: number) => Promise<void>): Promise<string[]> {
  if (maxFiles < 1 || !active()) return [];
  const view = new picker.DocumentViewPicker(context);
  const uris = await view.select({maxSelectNumber:maxFiles,fileSuffixFilters:['报销凭证|.pdf,.jpg,.jpeg,.png,.webp']});
  const errors: string[] = [];
  for (let index: number = 0; index < uris.length; index++) {
    if (!active()) break;
    const uri = uris[index];
    try {
      const attachment = await uploadSelectedAttachment(context,client,uri);
      if (active()) await onFile(attachment,index+1,uris.length);
    } catch (error) {
      errors.push(new fileUri.FileUri(uri).name + ' · ' + (error as Error).message);
    }
  }
  return errors;
}

export async function saveCsv(context: common.UIAbilityContext, name: string, value: string, active: () => boolean): Promise<boolean> {
  if (!active()) return false;
  const view = new picker.DocumentViewPicker(context);
  const uris = await view.save({newFileNames:[name]});
  if (!uris.length || !active()) return false;
  const bytes = new util.TextEncoder().encodeInto(value);
  const data = bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength) as ArrayBuffer;
  const file = fileIo.openSync(uris[0],fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
  try {
    let position: number = 0;
    while (position<data.byteLength) {
      const written = fileIo.writeSync(file.fd,data.slice(position));
      if (written<1) throw new Error('明细文件写入未完成');
      position += written;
    }
  } finally { fileIo.closeSync(file); }
  return true;
}
// The share panel is opened only by an explicit tap. Never export account/session details.
export async function shareText(context: common.UIAbilityContext, content: string, title: string = '柏应工作台 · 项目摘要'): Promise<void> {
  const record: systemShare.SharedRecord = {
    utd: uniformTypeDescriptor.UniformDataType.TEXT,
    content: content,
    title: title
  };
  const data: systemShare.SharedData = new systemShare.SharedData(record);
  const controller: systemShare.ShareController = new systemShare.ShareController(data);
  const options: systemShare.ShareControllerOptions = {
    previewMode: systemShare.SharePreviewMode.DETAIL,
    selectionMode: systemShare.SelectionMode.SINGLE
  };
  await controller.show(context, options);
}

export async function chooseContractFile(context: common.UIAbilityContext, client: CloudClient, action: string, contractId: string = ''): Promise<DataRecord | undefined> {
  const view = new picker.DocumentViewPicker(context);
  const uris: string[] = await view.select({ maxSelectNumber: 1, fileSuffixFilters: [action === 'upload-template' ? 'Word模板|.docx' : '签署原件|.pdf,.docx,.jpg,.jpeg,.png'] });
  if (!uris.length) return undefined;
  const source = fileIo.openSync(uris[0], fileIo.OpenMode.READ_ONLY);
  const path: string = context.cacheDir + '/contract-upload-' + Date.now();
  try {
    const size: number = fileIo.statSync(source.fd).size;
    if (!size || size > 20 * 1024 * 1024) throw new Error('合同原件单个不超过20MB');
    const name: string = new fileUri.FileUri(uris[0]).name;
    fileIo.copyFileSync(source.fd, path);
    return await client.uploadContract(path, name, action, contractId);
  } finally { fileIo.closeSync(source); try { fileIo.unlinkSync(path); } catch (_) {} }
}
