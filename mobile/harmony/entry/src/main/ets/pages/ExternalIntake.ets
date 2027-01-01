import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { picker, fileIo } from '@kit.CoreFileKit';
import { appController as app } from '../services/AppController';
import { shareText } from '../services/HarmonyServices';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { recordArray } from '../core/ContractForms';
import { ReimbursementParams } from '../core/ReimbursementForms';
import { LedgerBackButton, LedgerHeading, LedgerMenuRow, LedgerEmpty, LedgerStatus } from '../components/LedgerUI';
import { FormField } from '../components/FormFields';
import { ReimbursementAccount } from '../components/ReimbursementAccount';

const INTAKE_STATES: Record<string,string> = {
  'active': '可填写', 'expired': '已过期', 'revoked': '已撤销',
  'adopted': '已转草稿', 'discarded': '未采纳', 'received': '待核对'
};

@Entry
@Component
struct ExternalIntake {
  @StorageLink('locked') @Watch('lockedChanged') locked: boolean = true;
  @StorageLink('appVisible') @Watch('visibilityChanged') visible: boolean = true;
  @StorageLink('dataEpoch') @Watch('snapshotChanged') private dataEpoch: number = 0;
  @StorageLink('safeTop') topInset: number = 0;
  @StorageLink('safeBottom') bottomInset: number = 0;
  @StorageLink('safeLeft') leftInset: number = 0;
  @StorageLink('safeRight') rightInset: number = 0;
  @State rows: DataRecord[] = [];
  @State records: DataRecord[] = [];
  @State detail: DataRecord = {};
  @State mode: string = 'list';
  @State private inboxReady: boolean = false;
  @State private inboxLoading: boolean = false;
  @State private inboxError: string = '';
  @State private actionProgress: string = '';
  @State message: string = '';
  @State projectId: string = '';
  @State label: string = '';
  @State hours: number = 24;
  @State url: string = '';
  @State createdId: string = '';
  @State contactChoice: string = '';
  @State contactName: string = '';
  @State contactId: string = '';
  private shown: boolean = false;
  private scope: string = '';
  private sessionVersion: number = 0;
  private inboxRequest: number = 0;

  aboutToAppear(): void {
    this.shown = true;
    this.resumeInbox();
  }
  onPageShow(): void {
    const returning = !this.shown;
    this.shown = true;
    this.resumeInbox(returning);
  }
  onPageHide(): void { this.shown = false; }
  aboutToDisappear(): void {
    this.shown = false;
    this.clearSession();
  }
  lockedChanged(): void {
    if (this.locked) this.clearSession();
    else this.resumeInbox(true);
  }
  visibilityChanged(): void {
    if (this.visible && this.shown) this.resumeInbox(true);
  }
  snapshotChanged(): void { this.resumeInbox(); }

  private clearSession(): void {
    this.sessionVersion++;
    this.scope = ''; this.url = ''; this.createdId = '';
    this.rows = []; this.records = []; this.detail = {}; this.mode = 'list';
    this.projectId = ''; this.label = ''; this.hours = 24;
    this.contactChoice = ''; this.contactId = ''; this.contactName = '';
    this.inboxReady = false; this.inboxLoading = false; this.inboxError = '';
    this.actionProgress = ''; this.message = '';
  }
  private refreshSession(): string {
    if (!this.shown || this.locked || !this.visible || !app.scope) return '';
    if (this.scope !== app.scope) {
      this.clearSession();
      this.scope = app.scope;
    }
    this.records = app.snapshot.records.slice();
    return this.scope;
  }
  private sameSession(scope: string, version: number): boolean {
    return this.shown && this.visible && !this.locked && !!scope && this.scope === scope &&
      app.scope === scope && this.sessionVersion === version;
  }
  private resumeInbox(refresh: boolean = false): void {
    if (!this.shown || this.locked || !this.visible) return;
    if (!this.refreshSession()) {
      this.inboxError = '正在等待账本会话。你可以刷新，或返回账本重新登录。';
      return;
    }
    if (refresh || !this.inboxReady) this.reload();
  }
  private failureText(error: Error): string {
    return error.message || '操作未完成，请重试。';
  }
  private async reload(force: boolean = false): Promise<void> {
    const scope = this.refreshSession();
    if (!scope) {
      if (!this.locked) this.inboxError = '未取得账本会话，请返回账本重新登录后重试。';
      return;
    }
    if (this.inboxLoading && !force) return;
    const request = ++this.inboxRequest;
    const version = this.sessionVersion;
    this.inboxLoading = true; this.inboxError = '';
    try {
      const reply = await app.client.external();
      if (!this.sameSession(scope,version) || request !== this.inboxRequest) return;
      if (!reply || !Array.isArray(reply['items'])) {
        throw new LedgerError('云端外部报销列表返回异常，请刷新重试。');
      }
      const items = recordArray(reply,'items');
      if (items.some((row: DataRecord) => !row || !text(row,'id') || !text(row,'status'))) {
        throw new LedgerError('云端外部报销记录不完整，请刷新重试。');
      }
      this.installInbox(items);
      this.inboxReady = true;
    } catch (error) {
      if (!this.sameSession(scope,version) || request !== this.inboxRequest) return;
      if ((error as LedgerError).status === 401) app.lock();
      else if ((error as LedgerError).status === 404) {
        this.inboxError = '云端外部报销接口不可用，请核对账本云端版本后刷新。';
      } else this.inboxError = this.failureText(error as Error);
    } finally {
      if (this.sessionVersion === version && request === this.inboxRequest) this.inboxLoading = false;
    }
  }
  private installInbox(items: DataRecord[]): void {
    let current = items.slice();
    if (this.url) {
      const latest = current.find((row: DataRecord) => text(row,'id') === this.createdId);
      const local = this.rows.find((row: DataRecord) => text(row,'id') === this.createdId);
      if (latest && text(latest,'status') !== 'active') this.clearLink();
      else if (!latest && local) {
        if (Date.parse(text(local,'expiresAt')) <= Date.now()) this.clearLink();
        else current = [local,...current];
      }
    }
    this.rows = current;
  }
  private clearLink(): void {
    this.url = ''; this.createdId = '';
    if (this.mode === 'share') this.mode = 'list';
  }
  private async runAction(title: string, work: (scope: string, version: number) => Promise<void>): Promise<void> {
    if (this.actionProgress) return;
    const scope = this.refreshSession();
    if (!scope) {
      this.message = '未取得账本会话，请返回账本重新登录后重试。';
      return;
    }
    const version = this.sessionVersion;
    this.actionProgress = title; this.message = '';
    try { await work(scope,version); }
    catch (error) {
      if (!this.sameSession(scope,version)) return;
      if ((error as LedgerError).status === 401) app.lock();
      else this.message = this.failureText(error as Error);
    } finally {
      if (this.sessionVersion === version) this.actionProgress = '';
    }
  }

  private labelOf(id: string): string {
    const row = this.records.find((item: DataRecord) => text(item,'id') === id);
    return row ? text(row,'name') : '';
  }
  private projectLabel(row: DataRecord): string {
    return this.labelOf(text(row,'projectId')) || text(row,'label') || '关联项目';
  }
  private catalog(kind: string): DataRecord[] { return this.records.filter((row: DataRecord) => text(row,'kind') === kind); }
  private optionIndex(kind: string, id: string): number {
    return this.catalog(kind).findIndex((row: DataRecord) => text(row,'id') === id);
  }
  private optionId(kind: string, index: number): string {
    const record = this.catalog(kind)[index];
    return record ? text(record,'id') : '';
  }
  private options(kind: string): SelectOption[] {
    return this.catalog(kind).map((row: DataRecord): SelectOption => ({
      value: [text(row,'code'),text(row,'name')].filter((s: string) => !!s).join(' · ')
    }));
  }
  private rowsFor(section: string): DataRecord[] {
    return this.rows.filter((row: DataRecord) => {
      const status = text(row,'status');
      return section === 'history' ? status !== 'received' && status !== 'active' : status === section;
    });
  }
  private summary(row: DataRecord): string {
    return [text(row,'label'),text(row,'receipt'),this.timeLabel(text(row,'expiresAt'))].filter((s: string) => !!s).join(' · ');
  }
  private timeLabel(timestamp: string): string {
    return timestamp && Number.isFinite(Date.parse(timestamp)) ? new Date(timestamp).toLocaleString() : '';
  }
  private item(): DataRecord { return this.detail['item'] as DataRecord || {}; }
  private person(): DataRecord { return this.detail['contact'] as DataRecord || {}; }
  private statusOf(row: DataRecord): string { return INTAKE_STATES[text(row,'status')] || '已处理'; }
  private chooseProject(index: number): void {
    this.projectId = this.optionId('project',index);
    this.message = '';
  }
  private restoreProjectSelection(): void {
    const projects = this.catalog('project');
    if (this.optionIndex('project',this.projectId) < 0) this.projectId = projects.length === 1 ? text(projects[0],'id') : '';
  }
  private beginCreate(): void {
    if (this.actionProgress) return;
    if (!this.refreshSession()) {
      this.message = '未取得账本会话，请返回账本重新登录后重试。';
      return;
    }
    this.mode = 'create'; this.label = ''; this.hours = 24; this.message = '';
    this.restoreProjectSelection();
    if (!this.catalog('project').length) {
      this.runAction('同步项目',async (scope: string, version: number): Promise<void> => {
        await app.refresh();
        if (!this.sameSession(scope,version)) return;
        this.refreshSession(); this.restoreProjectSelection();
        if (!this.catalog('project').length) this.message = '还没有可用项目，请先到项目管理新建项目。';
      });
    }
  }
  private createIntakeLink(): void {
    this.runAction('生成一次性链接',async (scope: string, version: number): Promise<void> => {
      if (this.optionIndex('project',this.projectId) < 0) {
        this.message = this.catalog('project').length ? '请先选择所属项目。' : '还没有可用项目，请先同步或新建项目。';
        return;
      }
      const result = await app.client.externalCommand({
        'action':'create','projectId':this.projectId,'label':this.label,'hours':this.hours
      });
      if (!this.sameSession(scope,version)) return;
      const invite = result['item'] as DataRecord || {};
      const id = text(invite,'id'), token = text(result,'fragment');
      if (!id || !/^[A-Za-z0-9_-]{35,100}$/.test(token)) throw new LedgerError('未取得有效填写链接。请刷新列表核对后重试。');
      this.createdId = id; this.url = app.workspaceOrigin + '/ledger/external-reimbursement/#' + token;
      this.rows = [invite,...this.rows.filter((row: DataRecord) => text(row,'id') !== id)];
      this.mode = 'share';
    });
  }
  private open(row: DataRecord): void {
    const id = text(row,'id');
    if (!this.refreshSession() || !this.rows.some((item: DataRecord) => text(item,'id') === id)) return;
    const bill = text(row,'billId');
    if (bill) { this.openBill(bill); return; }
    if (text(row,'status') !== 'received') return;
    this.runAction('读取报销明细',async (scope: string, version: number): Promise<void> => {
      const value = await app.client.external(id);
      if (!this.sameSession(scope,version)) return;
      if (!value || !value['item'] || text(value['item'] as DataRecord,'id') !== id) {
        throw new LedgerError('云端未返回完整的报销明细，请刷新重试。');
      }
      this.detail = value; this.contactChoice = ''; this.contactId = '';
      this.contactName = text(this.person(),'name'); this.mode = 'review';
    });
  }
  private openBill(id: string): void {
    const params: ReimbursementParams = {id:id};
    router.pushUrl({url:'pages/Reimbursements',params:params});
  }
  private async confirm(message: string): Promise<boolean> {
    const result = await this.getUIContext().getPromptAction().showDialog({
      title:message,buttons:[{text:'取消',color:$r('app.color.text_secondary')},{text:'确认',color:$r('app.color.accent')}]
    });
    return result.index === 1;
  }
  private resolve(id: string, action: string): void {
    this.runAction('更新外部报销',async (scope: string, version: number): Promise<void> => {
      if (!await this.confirm(action === 'revoke' ? '撤销这个填写链接？' : '不采纳这份外部报销？') ||
        !this.sameSession(scope,version)) return;
      await app.client.externalCommand({'id':id,'action':action});
      if (!this.sameSession(scope,version)) return;
      this.mode = 'list'; this.detail = {};
      await this.reload(true);
    });
  }
  private adopt(): void {
    this.runAction('转入项目报销草稿',async (scope: string, version: number): Promise<void> => {
      const reply = await app.client.externalCommand({'action':'adopt','id':text(this.item(),'id'),
        'contactChoice':this.contactChoice,'contactId':this.contactId,'contactName':this.contactName});
      if (!this.sameSession(scope,version)) return;
      this.mode = 'list'; this.detail = {};
      try {
        await app.refresh();
        if (this.sameSession(scope,version)) await this.reload(true);
      }
      finally {
        if (this.sameSession(scope,version)) this.openBill(text(reply,'id'));
      }
    });
  }
  private exportProof(file: DataRecord): void {
    this.runAction('下载凭证',async (scope: string, version: number): Promise<void> => {
      const context = getContext(this) as common.UIAbilityContext;
      const view = new picker.DocumentViewPicker(context);
      const uris = await view.save({newFileNames:[text(file,'name')]});
      if (!uris.length || !this.sameSession(scope,version)) return;
      const bytes = await app.client.externalFile(text(this.item(),'id'),text(file,'id'));
      if (!this.sameSession(scope,version)) return;
      const dest = fileIo.openSync(uris[0],fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      try {
        let offset = 0;
        while (offset < bytes.byteLength) {
          const written = fileIo.writeSync(dest.fd,bytes.slice(offset));
          if (!written) throw new Error('原件保存未完成');
          offset += written;
        }
      } finally { fileIo.closeSync(dest); }
      this.message = '已保存所选原件';
    });
  }
  private share(): void {
    if (!this.url) return;
    this.runAction('打开分享',async (): Promise<void> => {
      await shareText(getContext(this) as common.UIAbilityContext,this.url,'填写项目报销');
    });
  }
  private back(): void {
    if (this.actionProgress) return;
    if (this.mode === 'list' || this.locked) { router.back(); return; }
    this.mode = 'list'; this.detail = {}; this.message = '';
    if (!this.inboxReady) this.reload();
  }
  onBackPress(): boolean { this.back(); return true; }

  @Builder
  inbox() {
    if (this.inboxLoading) {
      Row({space:8}) {
        LoadingProgress().width(18).height(18)
        Text('正在读取云端外部报销…').fontSize(14).fontColor($r('app.color.text_secondary'))
      }.width('100%').padding(12)
    }
    if (this.inboxError) {
      Text(this.inboxError).width('100%').fontSize(14).lineHeight(22).fontColor($r('app.color.contract_danger'))
        .padding(12).borderRadius(12).backgroundColor($r('app.color.surface'))
    }
    if (!this.inboxReady && !this.inboxLoading) {
      Button('重新读取外部报销').height(44).fontColor($r('app.color.accent'))
        .backgroundColor(Color.Transparent).onClick(() => { this.reload(); })
    }
    if (this.inboxReady) {
      LedgerHeading({title:'待核对',subtitle:this.rowsFor('received').length + ' 份报销'})
      if (!this.rowsFor('received').length) {
        LedgerEmpty({title:'没有待核对报销',subtitle:'对方提交后会在这里显示。'})
      }
      ForEach(this.rowsFor('received'),(row: DataRecord) => {
        LedgerMenuRow({title:text(row,'contactName'),subtitle:this.projectLabel(row) + ' · ' + text(row,'lineCount') + ' 条费用',
          value:'¥ ' + text(row,'total'),onChoose:() => { this.open(row); }})
      },(row: DataRecord) => text(row,'id'))
      LedgerHeading({title:'填写链接',subtitle:this.rowsFor('active').length + ' 个可填写'})
      if (!this.rowsFor('active').length) {
        Text('暂无可填写的链接').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      }
      ForEach(this.rowsFor('active'),(row: DataRecord) => {
        Column({space:8}) {
          Row({space:8}) {
            Text(this.projectLabel(row)).fontSize(16).fontWeight(FontWeight.Medium).layoutWeight(1)
              .fontColor($r('app.color.text_primary'))
            LedgerStatus({label:this.statusOf(row)})
          }.width('100%')
          Text(this.summary(row)).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
          Row({space:8}) {
            if (this.url && this.createdId === text(row,'id')) {
              Button('分享链接').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
                .onClick(() => { this.mode = 'share'; })
            }
            Button('撤销链接').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
              .onClick(() => { this.resolve(text(row,'id'),'revoke'); })
          }.enabled(!this.actionProgress)
        }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16).backgroundColor($r('app.color.surface'))
      },(row: DataRecord) => text(row,'id'))
      LedgerHeading({title:'历史与处理记录',subtitle:this.rowsFor('history').length + ' 条'})
      if (!this.rowsFor('history').length) {
        Text('暂无历史记录').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      }
      ForEach(this.rowsFor('history'),(row: DataRecord) => {
        Column({space:10}) {
          Row({space:8}) {
            Text(this.projectLabel(row)).fontSize(16).fontWeight(FontWeight.Medium).layoutWeight(1)
              .fontColor($r('app.color.text_primary'))
            LedgerStatus({label:this.statusOf(row)})
          }.width('100%')
          Text(this.summary(row)).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
          if (text(row,'billId')) {
            Button('查看报销单').height(44).backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
              .onClick(() => { this.open(row); })
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16).backgroundColor($r('app.color.surface'))
      },(row: DataRecord) => text(row,'id') + ':' + text(row,'status'))
    }
  }

  @Builder
  review() {
    LedgerHeading({title:text(this.person(),'name'),subtitle:[this.projectLabel(this.item()),
      text(this.person(),'phone'),text(this.person(),'email')].filter((value: string) => !!value).join(' · ')})
    if (this.detail['bankAccount']) {
      ReimbursementAccount({targetId:text(this.item(),'id'),external:true,summary:this.detail['bankAccount'] as DataRecord})
    }
    ForEach(recordArray(this.detail,'lines'),(line: DataRecord) => {
      Column({space:6}) {
        Text(text(line,'category') + ' · ¥ ' + text(line,'amount')).fontSize(18).fontColor($r('app.color.text_primary'))
        Text(text(line,'purpose') + ' · ' + text(line,'merchant')).fontSize(15).fontColor($r('app.color.text_primary'))
        Text([text(line,'date'),text(line,'receiptStatus'),text(line,'invoiceNumber')].filter((s: string) => !!s).join(' · '))
          .fontSize(13).fontColor($r('app.color.text_secondary'))
        ForEach(recordArray(line,'attachments'),(file: DataRecord) => {
          Button(text(file,'name')).height(44).fontSize(13).backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
            .onClick(() => { this.exportProof(file); })
        },(file: DataRecord) => text(file,'id'))
      }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16).backgroundColor($r('app.color.surface'))
    },(row: DataRecord) => text(row,'id'))
    LedgerHeading({title:'确认往来方'})
    Select([{value:'关联已有往来方'},{value:'按提交信息新建'}])
      .value(this.contactChoice === 'new' ? '按提交信息新建' : this.contactChoice === 'existing' ? '关联已有往来方' : '选择处理方式')
      .width('100%').height(48).onSelect((i: number) => { this.contactChoice = i === 0 ? 'existing' : 'new'; })
    if (this.contactChoice === 'existing') {
      Select(this.options('contact')).selected(this.optionIndex('contact',this.contactId))
        .value(this.labelOf(this.contactId) || '选择已有往来方').width('100%').height(48)
        .onSelect((i: number) => { this.contactId = this.optionId('contact',i); })
    }
    if (this.contactChoice === 'new') {
      FormField({label:'建档名称',value:this.contactName,onValueChange:(name: string) => { this.contactName = name; }})
    }
    Button('不采纳这份报销').height(44).backgroundColor(Color.Transparent).fontColor($r('app.color.contract_danger'))
      .onClick(() => { this.resolve(text(this.item(),'id'),'discard'); })
  }

  @Builder
  createForm() {
    Text('每个链接接收一份项目报销。').fontSize(14).fontColor($r('app.color.text_secondary'))
    LedgerHeading({title:'所属项目',subtitle:this.catalog('project').length ? '' : '同步后可选择已有项目'})
    Select(this.options('project')).selected(this.optionIndex('project',this.projectId))
      .value(this.labelOf(this.projectId) || '选择项目').width('100%').height(48)
      .onSelect((index: number) => { this.chooseProject(index); })
    FormField({label:'对外项目简称（选填）',value:this.label,onValueChange:(name: string) => { this.label = name.slice(0,50); }})
    Select([{value:'24 小时'},{value:'3 天'},{value:'7 天'}]).selected([24,72,168].indexOf(this.hours))
      .value(this.hours === 24 ? '24 小时' : this.hours === 72 ? '3 天' : '7 天').height(48).width('100%')
      .onSelect((index: number) => { this.hours = [24,72,168][index] || 24; })
  }

  private primaryTitle(): string {
    if (this.mode === 'create') return '生成一次性链接';
    if (this.mode === 'review') return '转为报销草稿';
    if (this.mode === 'share') return '分享填写链接';
    return '生成填写链接';
  }
  private performPrimaryAction(): void {
    if (this.mode === 'create') this.createIntakeLink();
    else if (this.mode === 'review') this.adopt();
    else if (this.mode === 'share') this.share();
    else this.beginCreate();
  }
  private pageTitle(): string {
    if (this.mode === 'review') return '核对外部报销';
    if (this.mode === 'create') return '生成填写链接';
    return '外部报销';
  }
  private chromeScroll: Scroller = new Scroller();

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ tapEnabled: !this.actionProgress, onBack: () => { this.back(); } })
      Text(this.pageTitle()).maxLines(1).minFontSize(14).maxFontSize(20).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1)
        .fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: 'intake' })
      if (this.mode === 'list' && !this.locked) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(20).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial()).accessibilityText('刷新')
          .enabled(!this.inboxLoading).onClick(() => { this.reload(); })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.locked && this.visible) {
            Scroll(this.chromeScroll) {
              Column({space:10}) {
                if (this.mode === 'list') { this.inbox() }
                else if (this.mode === 'review') { this.review() }
                else if (this.mode === 'create') { this.createForm() }
                else {
                  LedgerHeading({title:'链接已生成',subtitle:this.labelOf(this.projectId) + ' · ' + this.hours + ' 小时有效'})
                  Text(this.url).copyOption(CopyOptions.LocalDevice).fontSize(15)
                    .fontColor($r('app.color.text_primary')).width('100%').padding(16)
                    .backgroundColor($r('app.color.surface')).borderRadius(14)
                }
              }.width('100%').alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, top: this.topInset + TITLE_BAR_HEIGHT + 16, bottom: 20 })
            }.width('100%').layoutWeight(1).align(Alignment.Top)
            Column({space:8}) {
              if (this.message) {
                Text(this.message).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
              }
              Button(this.actionProgress ? this.actionProgress + '…' : this.primaryTitle())
                .height(50).width('100%').fontSize(16).fontColor($r('app.color.contract_on_action'))
                .backgroundColor($r('app.color.contract_action'))
                .enabled(!this.actionProgress && (this.mode !== 'review' || (this.contactChoice === 'existing' ?
                  !!this.contactId : this.contactChoice === 'new' && !!this.contactName.trim())))
                .onClick(() => { this.performPrimaryAction(); })
            }.padding({left:20,right:20,top:6,bottom:14}).width('100%')
          } else if (this.locked) {
            LedgerEmpty({title:'请先解锁账本',subtitle:'返回账本首页登录或解锁后，再打开外部报销。'}).margin({ top: this.topInset + TITLE_BAR_HEIGHT + 16 })
          }
        }.width('100%').height('100%').padding({ bottom: this.bottomInset })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.chromeScroll])
    }.width('100%').height('100%')
      .padding({ left: this.leftInset, right: this.rightInset })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
  }
}
