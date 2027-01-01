import { Want } from '@kit.AbilityKit';
import { systemShare } from '@kit.ShareKit';
import { LEAD_BATCH_LIMIT, leadIncomingText } from '../core/Leads';
import { LeadSelection, inspectLeadUris, readPrivateMaterial } from './LeadMaterials';

export interface SharedLeadPacket {
  id: number;
  text: string;
  files: LeadSelection[];
  expires: number;
}

// The sender only supplies material. A signed-in user chooses the workspace,
// the destination and whether to use a model. No URI, credentials or routing
// arguments from a Want are passed to CloudClient.
class LeadInbox {
  private serial: number = 0;
  private queue: SharedLeadPacket[] = [];
  private loading: boolean = false;
  private error: string = '';

  private publish(): void {
    this.serial++;
    const summary = this.error || (this.queue.length > 0 ? '收到 ' + this.queue.length + ' 组分享材料' : '');
    AppStorage.setOrCreate('leadShareHint', summary);
    AppStorage.setOrCreate('leadShareVersion', this.serial);
  }

  private prune(): void {
    const valid = this.queue.filter((packet: SharedLeadPacket) => packet.expires > Date.now());
    if (valid.length !== this.queue.length) {
      this.queue = valid;
      this.publish();
    }
  }

  first(): SharedLeadPacket | undefined {
    this.prune();
    return this.queue[0];
  }

  forget(id: number): void {
    if (id !== 0) this.queue = this.queue.filter((item: SharedLeadPacket) => item.id !== id);
    this.error = '';
    this.publish();
  }

  async receive(want: Want): Promise<void> {
    if (want.action !== 'ohos.want.action.sendData') return;
    this.prune();
    if (this.loading || this.queue.length >= 3) {
      this.error = '请先处理已收到的材料，再重新分享';
      this.publish();
      return;
    }
    this.loading = true;
    try {
      const incoming = await systemShare.getSharedData(want);
      const entries = incoming.getRecords();
      if (!entries.length || entries.length > 24) throw new Error();
      let text = '';
      const uris: string[] = [];
      for (const record of entries) {
        if (record.uri) {
          const uri = record.uri;
          if (!/^file:\/\/[a-zA-Z0-9_.-]+\//.test(uri) || /^file:\/\/com\.biin\.workspace\//i.test(uri) ||
              /[\u0000-\u001f\\]/.test(uri)) throw new Error();
          if (!uris.includes(uri)) uris.push(uri);
          if (uris.length > 8) throw new Error();
        }
        if (record.content && typeof record.content === 'string') text = leadIncomingText(text, record.content);
        if (!record.uri && !record.content) throw new Error();
      }
      if (!uris.length && !text) throw new Error();
      const items = await inspectLeadUris(uris);
      let total = 0;
      for (const group of this.queue) {
        for (const file of group.files) total += file.size;
      }
      const files: LeadSelection[] = [];
      for (const entry of items) {
        total += entry.size;
        if (total > LEAD_BATCH_LIMIT) throw new Error();
        const bytes = await readPrivateMaterial(entry, (): boolean => true);
        if (!bytes) throw new Error();
        files.push({ uri: '', name: entry.name, size: entry.size, bytes });
      }
      const packet: SharedLeadPacket = { id: this.serial + 1, text, files, expires: Date.now() + 3600000 };
      this.queue.push(packet);
      this.error = '';
      setTimeout(() => { this.forget(packet.id); }, 3600000);
    } catch (_) {
      this.error = '这次分享未接收，请尝试粘贴或从相册、文件重新选择';
    } finally {
      this.loading = false;
      this.publish();
    }
  }
}

export const leadInbox: LeadInbox = new LeadInbox();
