import { LedgerHeading } from './LedgerUI';
import { appController as app } from '../services/AppController';
import { DataRecord, text } from '../core/LedgerCore';

@Component
export struct WorkspaceAiSettings {
  @StorageLink('locked') @Watch('clearIfInactive') locked: boolean = true;
  @StorageLink('appVisible') @Watch('clearIfInactive') visible: boolean = true;
  @State private status: DataRecord = {};
  @State private secret: string = '';
  @State private editing: boolean = false;
  @State private busy: boolean = false;
  @State private feedback: string = '';
  private generation: number = 0;

  aboutToAppear(): void { this.run('status'); }
  aboutToDisappear(): void { this.clear(); }
  clearIfInactive(): void { if (this.locked || !this.visible) this.clear(); else this.run('status'); }
  private clear(): void {
    this.generation++;
    this.secret = '';
    this.status = {};
    this.feedback = '';
    this.editing = false;
    this.busy = false;
  }

  private async run(action: string): Promise<void> {
    if (this.busy || this.locked || !this.visible || !app.scope) return;
    const scope = app.scope;
    const generation = ++this.generation;
    this.busy = true;
    this.feedback = '';
    try {
      const body: DataRecord = { action: action };
      if (action === 'save') body['key'] = this.secret.trim();
      if (action === 'clear') {
        const choice = await this.getUIContext().getPromptAction().showDialog({
          title: '停用豆包连接？', message: '工作台将停止进行中的豆包任务。',
          buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '停用', color: $r('app.color.contract_danger') }]
        });
        if (choice.index !== 1 || scope !== app.scope || generation !== this.generation) return;
        body['confirmed'] = true;
      }
      const result = action === 'status' ? await app.client.workspaceGet('/ledger/api/assistant/status') :
        await app.client.workspacePost('/ledger/api/assistant/config', body);
      if (generation !== this.generation || scope !== app.scope) return;
      this.status = result;
      this.secret = '';
      this.editing = false;
      if (action !== 'status') this.feedback = action === 'clear' ? '豆包连接已停用' :
        action === 'save' ? '连接已验证并保存到工作台' : '豆包连接正常';
    } catch (error) {
      if (generation === this.generation) this.feedback = (error as Error).message;
    } finally { if (generation === this.generation) this.busy = false; }
  }

  build() {
    Column({ space: 12 }) {
      LedgerHeading({ title: '豆包连接', subtitle: '此工作室的 Agent Plan' })
      Text(this.status['configured'] === true ? '已连接 · ' + text(this.status, 'model') :
        this.busy ? '正在读取连接…' : '尚未连接').fontSize(15).fontColor($r('app.color.text_primary')).width('100%')
      if (this.editing) {
        Text('Agent Plan API Key').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        TextInput({ text: this.secret, placeholder: '粘贴专属 API Key' }).type(InputType.Password).enableAutoFill(false)
          .maxLength(512).height(52).backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.secret = value; })
        Row({ space: 10 }) {
          Button('取消').height(44).layoutWeight(1).fontColor($r('app.color.text_secondary')).backgroundColor($r('app.color.input_surface'))
            .enabled(!this.busy).onClick(() => { this.secret = ''; this.editing = false; })
          Button('验证并保存').height(48).layoutWeight(1).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .enabled(!this.busy && this.secret.trim().length > 0).onClick(() => { this.run('save'); })
        }.width('100%')
      } else {
        Button(this.status['configured'] === true ? '更换连接' : '连接豆包')
          .width('100%').height(48).enabled(!this.busy).fontColor($r('app.color.contract_on_action'))
          .backgroundColor($r('app.color.contract_action')).onClick(() => { this.editing = true; })
        if (this.status['configured'] === true) {
          Row({ space: 12 }) {
            Button('测试连接').height(44).layoutWeight(1).enabled(!this.busy).fontColor($r('app.color.accent'))
              .backgroundColor($r('app.color.input_surface')).onClick(() => { this.run('test'); })
            Button('停用豆包').height(44).layoutWeight(1).enabled(!this.busy).fontColor($r('app.color.contract_danger'))
              .backgroundColor(Color.Transparent).onClick(() => { this.run('clear'); })
          }.width('100%')
        }
      }
      if (this.feedback) {
        Text(this.feedback).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding(20)
      .backgroundColor($r('app.color.surface')).borderRadius(20).margin({ bottom: 16 })
  }
}
