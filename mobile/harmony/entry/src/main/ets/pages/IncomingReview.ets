import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { LedgerBackButton, LedgerHeading, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';
import { appController as app } from '../services/AppController';
import { LeadSelection } from '../services/LeadMaterials';
import { incomingBody, pickIncoming } from '../services/ReviewFiles';
import { DataRecord, text, LedgerError } from '../core/LedgerCore';
import { objectAt, numeric } from '../core/ProjectWorkspace';
import { recordArray } from '../core/ContractForms';
import { INCOMING, reviewAccess } from '../core/Studio';

interface ReviewRoute {
  projectId?: string;
  templateId?: string;
}

@Entry
@Component
struct IncomingReview {
  @StorageLink('locked') @Watch('checkLock') private locked: boolean = true;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private projectId: string = '';
  @State private role: string = '乙方';
  @State private sender: string = '客户';
  @State private selection: LeadSelection | undefined = undefined;
  @State private accepted: boolean = false;
  @State private verified: boolean = false;
  @State private busy: boolean = false;
  @State private error: string = '';
  @State private step: string = '';
  @State private jobId: string = '';
  @State private current: DataRecord = {};
  @State private statusInfo: DataRecord = {};
  @State private riskIndex: number = 0;
  @State private revealFields: boolean = false;
  @State private pageStart: number = 0;
  private initialId: string = '';
  private requestId: string = '';
  private scope: string = '';
  private generation: number = 0;
  private scrollView: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    const route = this.getUIContext().getRouter().getParams() as ReviewRoute;
    this.projectId = route?.projectId || '';
    this.initialId = route?.templateId || '';
    if (this.initialId) this.loadDetail(this.initialId);
    else this.loadStatus(0);
  }

  private allowed(): boolean {
    return !this.locked && !!this.scope && this.scope === app.scope &&
      reviewAccess(app.client.session.permissionKey, app.client.session.isWorkspaceOwner);
  }

  private valid(seq: number): boolean {
    return this.allowed() && seq === this.generation;
  }

  private erase(): void {
    this.generation++;
    this.current = {};
    this.statusInfo = {};
    this.selection = undefined;
    this.accepted = false;
    this.verified = false;
    this.requestId = '';
    this.jobId = '';
    this.busy = false;
    this.step = '';
    this.scope = '';
    this.error = '';
  }

  private checkLock(): void {
    if (this.locked) {
      this.erase();
      this.getUIContext().getRouter().back();
    }
  }

  aboutToDisappear(): void { this.erase(); }

  private begin(message: string): number {
    this.busy = true;
    this.step = message;
    this.error = '';
    return ++this.generation;
  }

  private finish(seq: number): void {
    if (this.generation !== seq) return;
    this.busy = false;
    this.step = '';
    this.jobId = '';
    if (!this.allowed()) this.erase();
  }

  private resetConsent(): void {
    this.requestId = '';
    this.accepted = false;
  }

  private top(): void {
    try { this.scrollView.scrollEdge(Edge.Top); } catch (_) {}
  }

  private async loadStatus(start: number): Promise<void> {
    if (this.busy || !this.allowed()) return;
    const seq = this.begin('正在核对审查服务');
    this.resetConsent();
    try {
      const payload: DataRecord = { 'action': 'status', 'start': start, 'projectId': this.projectId };
      const result = await app.client.workspacePost(INCOMING, payload);
      if (!this.valid(seq)) return;
      this.statusInfo = result;
      this.pageStart = start;
    } catch (error) {
      if (this.valid(seq)) {
        this.statusInfo = {};
        this.error = (error as Error).message || '服务暂不可用，请检查网络及工作台版本。';
      }
    } finally { this.finish(seq); }
  }

  private present(item: DataRecord): void {
    if (!text(item, 'id') || !text(item, 'digest')) throw new LedgerError('未能确认归档状态，请回模板库核对。');
    this.current = item;
    this.selection = undefined;
    this.verified = false;
    this.riskIndex = 0;
    this.revealFields = false;
    this.resetConsent();
    this.top();
  }

  private async loadDetail(id: string): Promise<void> {
    if (this.busy || !this.allowed()) return;
    const seq = this.begin('正在读取审查记录');
    try {
      const result = await app.client.workspacePost(INCOMING, { 'action': 'detail', 'id': id });
      if (this.valid(seq)) this.present(result);
    } catch (error) {
      if (this.valid(seq)) this.error = (error as Error).message || '请刷新模板库。';
    } finally { this.finish(seq); }
  }

  private async pickFile(): Promise<void> {
    if (this.busy || !this.allowed()) return;
    const seq = this.begin('正在选择来稿');
    this.resetConsent();
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const file = await pickIncoming(context);
      if (this.valid(seq) && file) this.selection = file;
    } catch (error) {
      if (this.valid(seq)) this.error = (error as Error).message || '请重新选择文件。';
    } finally { this.finish(seq); }
  }

  private async screenFile(): Promise<void> {
    if (this.busy || !this.allowed() || !this.accepted || !this.selection || this.statusInfo['ready'] !== true) return;
    const seq = this.begin('正在读取来稿');
    try {
      const selected = this.selection;
      if (!this.requestId) this.requestId = util.generateRandomUUID();
      const bytes = await incomingBody(selected, (): boolean => this.valid(seq));
      if (!this.valid(seq) || !bytes) return;
      this.step = '正在提交来稿';
      const payload: DataRecord = { 'action': 'start', 'id': this.requestId, 'projectId': this.projectId,
        'role': this.role, 'from': this.sender, 'name': selected.name, 'content': bytes, 'confirmed': true,
        'proof': text(this.statusInfo, 'proof') };
      let result = await app.client.workspacePost(INCOMING, payload);
      payload['content'] = '';
      while (this.valid(seq) && result['done'] !== true) {
        const key = text(result, 'id');
        if (!key) throw new LedgerError('审查进度暂不可用，请稍后刷新。');
        this.jobId = key;
        this.step = text(result, 'step') || '正在审查来稿';
        await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 850); });
        if (!this.valid(seq)) return;
        result = await app.client.workspacePost(INCOMING, { 'action': 'read', 'id': key });
      }
      if (this.valid(seq)) {
        this.present(objectAt(result, 'item'));
        app.refresh().catch(() => {});
      }
    } catch (error) {
      if (this.valid(seq)) {
        this.accepted = false;
        this.error = (error as Error).message || '未能确认结果。请先刷新模板库核对。';
      }
    } finally { this.finish(seq); }
  }

  private async stopReview(): Promise<void> {
    if (!this.jobId || !this.allowed()) return;
    const id = this.jobId;
    const seq = this.begin('正在停止');
    this.jobId = '';
    this.accepted = false;
    try {
      const result = await app.client.workspacePost(INCOMING, { 'action': 'stop', 'id': id });
      if (!this.valid(seq)) return;
      if (result['done'] === true) this.present(objectAt(result, 'item'));
      else {
        this.requestId = '';
        this.error = '已请求停止。已发送的请求可能产生费用。';
      }
    } catch (_) {
      if (this.valid(seq)) this.error = '未确认是否已停止，请稍后刷新模板库。';
    } finally { this.finish(seq); }
  }

  private async enableTemplate(): Promise<void> {
    if (this.busy || !this.allowed() || !this.verified || this.current['pending'] !== true) return;
    const seq = this.begin('正在核对模板版本');
    try {
      const payload: DataRecord = { 'action': 'confirm', 'id': text(this.current, 'id'), 'confirmed': true,
        'digest': text(this.current, 'digest') };
      const result = await app.client.workspacePost(INCOMING, payload);
      if (this.valid(seq)) {
        this.present(result);
        app.refresh().catch(() => {});
      }
    } catch (error) {
      if (this.valid(seq)) {
        this.verified = false;
        this.error = (error as Error).message || '请刷新后重新核对。';
      }
    } finally { this.finish(seq); }
  }

  private back(): void {
    if (this.busy && this.jobId) { this.stopReview(); return; }
    if (this.busy) return;
    if (text(this.current, 'id') && !this.initialId) {
      this.current = {};
      this.loadStatus(this.pageStart);
      this.top();
    } else this.getUIContext().getRouter().back();
  }

  onBackPress(): boolean { this.back(); return true; }

  private review(): DataRecord { return objectAt(this.current, 'review'); }
  private projects(): DataRecord[] { return recordArray(this.statusInfo, 'projects'); }
  private projectTitle(): string {
    const row = this.projects().find((r: DataRecord): boolean => text(r, 'id') === this.projectId);
    return row ? text(row, 'name') : this.projectId ? '关联项目待核对' : '暂不关联';
  }

  private options(list: string[]): SelectOption[] {
    return list.map((s: string): SelectOption => {
      const value: SelectOption = { value: s };
      return value;
    });
  }

  private previewOriginal(): void {
    if (!this.allowed() || this.busy) return;
    this.getUIContext().getRouter().pushUrl({ url: 'pages/AttachmentPreview',
      params: { id: text(this.current, 'originalFileId'), name: text(this.review(), 'filename') }
    }).catch(() => { this.error = '原件暂未打开，请在工作台核对。'; });
  }

  private hasFields(): boolean {
    return recordArray(this.current, 'slots').some((row: DataRecord): boolean => row['enabled'] === true);
  }

  private riskTitle(level: string): string {
    if (level === 'high') return '优先协商';
    if (level === 'medium') return '建议修改';
    return level === 'low' ? '注意' : '待核对';
  }


  @Builder
  note(message: string) {
    Text(message).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  confirmation(label: string, checked: boolean, change: (value: boolean) => void) {
    Row({ space: 10 }) {
      Toggle({ type: ToggleType.Switch, isOn: checked }).selectedColor($r('app.color.contract_action'))
        .accessibilityText(label).onChange(change)
      Text(label).fontSize(14).lineHeight(22).fontColor($r('app.color.text_primary')).layoutWeight(1)
    }.width('100%').padding(12).borderRadius(14).backgroundColor($r('app.color.input_surface'))
  }

  @Builder
  primary(label: string, active: boolean, choose: () => void) {
    Button(label).width('100%').constraintSize({ minHeight: 50 }).fontSize(16)
      .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
      .enabled(active && !this.busy).onClick(choose)
  }

  @Builder
  upload() {
    Column({ space: 16 }) {
      LedgerHeading({ title: '审查新来稿', subtitle: '保留原件，提取风险提示与待填字段，生成待核对模板。' })
      Column({ space: 6 }) {
        this.note('关联项目')
        Select(this.options(['暂不关联'].concat(this.projects().map((row: DataRecord): string =>
          text(row, 'code') + ' · ' + text(row, 'name'))))).value(this.projectTitle())
          .width('100%').constraintSize({ minHeight: 48 }).font({ size: 16 })
          .onSelect((i: number) => {
            this.projectId = i > 0 ? text(this.projects()[i - 1], 'id') : '';
            this.loadStatus(0);
          })
      }.width('100%')
      Row({ space: 12 }) {
        Column({ space: 6 }) {
          this.note('来稿方')
          Select(this.options(['客户', '供应商'])).value(this.sender).constraintSize({ minHeight: 48 }).width('100%')
            .font({ size: 16 }).onSelect((i: number) => {
              this.sender = i === 0 ? '客户' : '供应商'; this.role = i === 0 ? '乙方' : '甲方'; this.resetConsent();
            })
        }.layoutWeight(1)
        Column({ space: 6 }) {
          this.note('我方角色')
          Select(this.options(['甲方', '乙方'])).value(this.role).constraintSize({ minHeight: 48 }).width('100%')
            .font({ size: 16 }).onSelect((i: number) => { this.role = i === 0 ? '甲方' : '乙方'; this.resetConsent(); })
        }.layoutWeight(1)
      }.width('100%')
      Button(this.selection ? '更换来稿' : '选择来稿').width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(() => { this.pickFile(); })
      if (this.selection) {
        Text(this.selection.name).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      }
      this.note('支持 12 MB 以内的 DOCX 或文字版 PDF。PDF 会另排为 Word，请核对原版式。')
      Divider().color($r('app.color.contract_line'))
      if (this.statusInfo['ready'] === true) {
        LedgerHeading({ title: text(this.statusInfo, 'source'),
          subtitle: text(this.statusInfo, 'model') + ' · ' + text(this.statusInfo, 'charge') })
        this.confirmation('已获授权，同意将可提取的合同文字及双方角色发送至上述服务初筛。请先去除无关的敏感信息。',
          this.accepted, (value: boolean): void => { this.accepted = value; })
        this.primary('审查并存入模板库', this.accepted && !!this.selection, () => { this.screenFile(); })
      } else if (!this.busy) {
        this.note('请先在工作台「公司与设置」核对豆包助手连接。')
      }
    }.width('100%').padding(18).borderRadius(20).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.surface')).enabled(!this.busy)
    if (numeric(this.statusInfo, 'total') || this.pageStart) {
      LedgerHeading({ title: '审查记录 · ' + String(numeric(this.statusInfo, 'total')) })
      ForEach(recordArray(this.statusInfo, 'recent'), (row: DataRecord) => {
        LedgerMenuRow({ title: text(row, 'name'), subtitle: text(row, 'createdAt').slice(0, 10) + ' · ' +
          (row['pending'] === true ? '待核对' : '已核对') + ' · ' + String(numeric(row, 'high')) + ' 项优先协商',
          onChoose: () => { this.loadDetail(text(row, 'id')); } })
      }, (row: DataRecord): string => JSON.stringify(row))
      Row({ space: 12 }) {
        if (this.pageStart > 0) {
          Button('上一页').fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
            .constraintSize({ minHeight: 44 }).enabled(!this.busy).onClick(() => { this.loadStatus(this.pageStart - 10); })
        }
        if (this.statusInfo['more'] === true) {
          Button('下一页').fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
            .constraintSize({ minHeight: 44 }).enabled(!this.busy).onClick(() => { this.loadStatus(this.pageStart + 10); })
        }
      }.width('100%').justifyContent(FlexAlign.Center)
    }
  }

  @Builder
  risk(row: DataRecord, i: number) {
    Column({ space: 12 }) {
      Button({ type: ButtonType.Normal }) {
        Column({ space: 8 }) {
          Row({ space: 6 }) {
            LedgerStatus({ label: this.riskTitle(text(row, 'level')), tone: text(row, 'level') === 'high' ? 'warning' : 'neutral' })
            Text(text(row, 'location')).fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1)
            Text(this.riskIndex === i ? '收起' : '展开').fontSize(14).fontColor($r('app.color.accent'))
          }.width('100%')
          Text(text(row, 'title')).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
        }.width('100%')
      }.width('100%').constraintSize({ minHeight: 44 }).padding(0).backgroundColor(Color.Transparent)
        .onClick(() => { this.riskIndex = this.riskIndex === i ? -1 : i; })
      if (this.riskIndex === i) {
        Text('「' + text(row, 'quote') + '」').fontSize(15).lineHeight(23).fontColor($r('app.color.text_primary'))
          .padding(12).width('100%').borderRadius(12).backgroundColor($r('app.color.input_surface'))
        this.note(text(row, 'why'))
        Text('建议 · ' + text(row, 'suggest')).fontSize(16).lineHeight(24).fontColor($r('app.color.accent')).width('100%')
      }
    }.width('100%').padding(18).borderRadius(18).backgroundColor($r('app.color.surface'))
  }

  @Builder
  resultPanel() {
    Column({ space: 12 }) {
      LedgerStatus({ label: this.current['pending'] === true ? '模板待核对' : '模板已核对',
        tone: this.current['pending'] === true ? 'warning' : 'neutral' })
      LedgerHeading({ title: text(this.current, 'name'), subtitle: text(this.review(), 'note') })
      Text('优先协商 ' + String(numeric(this.current, 'high')) + '  /  共 ' + String(numeric(this.current, 'total')) + ' 项提示')
        .fontColor($r('app.color.accent')).fontSize(19).fontWeight(FontWeight.Medium)
      this.note((text(this.current, 'project') || '未关联项目') + ' · ' + text(this.current, 'from') +
        '来稿 · 我方' + text(this.current, 'role'))
      this.note(text(this.review(), 'filename') + ' · 审查 ' + String(numeric(this.review(), 'checkedParagraphs')) + ' 段')
      if (this.current['reused'] === true) { this.note('相同来稿已归档，沿用原结果。') }
      if (this.current['revised'] === true) { this.note('模板文件已更新，下方风险提示对应原件。') }
      if (this.review()['pdf'] === true) { this.note('已另排 Word，请对照原 PDF 核对表格、排版及签章位置。') }
      if (numeric(this.review(), 'discarded') + numeric(this.review(), 'unmatched') > 0) {
        this.note(String(numeric(this.review(), 'discarded')) + ' 条建议、' + String(numeric(this.review(), 'unmatched')) +
          ' 个字段无法匹配，未采用。请通读原件。')
      }
      Button('核对原件').fontColor($r('app.color.accent')).backgroundColor($r('app.color.surface')).width('100%')
        .constraintSize({ minHeight: 46 }).onClick(() => { this.previewOriginal(); })
    }.width('100%').padding(18).borderRadius(20).alignItems(HorizontalAlign.Start)
      .linearGradient({ angle: 140, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.home_lilac'), 1]] })
    ForEach(recordArray(this.review(), 'risks'), (row: DataRecord, index: number) => {
      this.risk(row, index)
    }, (row: DataRecord, i: number): string => String(i) + JSON.stringify(row))
    LedgerMenuRow({ title: '待填字段 · ' + String(recordArray(this.current, 'slots').length),
      subtitle: this.revealFields ? '收起字段' : '查看替换位置与绑定',
      onChoose: () => { this.revealFields = !this.revealFields; } })
    if (this.revealFields) {
      ForEach(recordArray(this.current, 'slots'), (row: DataRecord) => {
        Column({ space: 8 }) {
          Text(text(row, 'label')).fontSize(16).fontColor($r('app.color.text_primary')).fontWeight(FontWeight.Medium)
          this.note('第 ' + String(numeric(row, 'paragraph') + 1) + ' 段 · ' +
            (row['enabled'] === false ? '已停用' : text(row, 'binding') ? '自动关联' : '手填'))
          this.note(text(row, 'original'))
        }.width('100%').padding(16).alignItems(HorizontalAlign.Start).borderRadius(14).backgroundColor($r('app.color.surface'))
      }, (row: DataRecord, i: number): string => String(i) + JSON.stringify(row))
    }
    this.note(text(this.review(), 'source') + ' · ' + text(this.review(), 'model') +
      '。初筛仅供内部核对，重要条款请专业人士复核。')
    if (this.current['pending'] === true) {
      if (this.hasFields()) {
        this.confirmation('我已核对原件、风险提示、我方角色、替换位置与填充内容。', this.verified,
          (v: boolean): void => { this.verified = v; })
        this.primary('核对并启用模板', this.verified, () => { this.enableTemplate(); })
      } else {
        this.note('暂无启用的待填项。请在合同中心的模板库打开此模板，配置字段后重新核对。')
      }
    } else {
      this.note(this.current['archived'] === true ? '该模板已归档，使用前请先恢复。' : '可在合同中心使用该模板。')
    }
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.back(); } })
      Text('来稿审查').minFontSize(14).maxFontSize(20).maxLines(1).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'contracts', projectId: this.projectId })
      Button('刷新').backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).fontSize(15)
        .constraintSize({ minHeight: 44 }).enabled(!this.busy).onClick(() => {
          const id = text(this.current, 'id') || this.initialId;
          if (id) this.loadDetail(id);
          else this.loadStatus(0);
        })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          Scroll(this.scrollView) {
            Column({ space: 14 }) {
              if (this.allowed() && this.visible) {
                if (text(this.current, 'id')) {
                  this.resultPanel()
                } else if (!this.initialId) {
                  this.upload()
                }
                if (this.step) {
                  LedgerHeading({ title: this.step })
                  if (this.jobId) {
                    Button('停止审查').constraintSize({ minHeight: 46 }).fontColor($r('app.color.contract_danger'))
                      .backgroundColor($r('app.color.contract_danger_surface')).onClick(() => { this.stopReview(); })
                  }
                }
              } else {
                this.note('请由工作台主账号解锁后核对。')
              }
              if (this.error) {
                Text(this.error).fontSize(15).lineHeight(23).fontColor($r('app.color.warning_text'))
                  .width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.warning_surface'))
              }
            }.width('100%').padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: this.safeBottom + 24 })
          }.layoutWeight(1).width('100%').align(Alignment.Top)
        }.width('100%').height('100%')
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scrollView])
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
  }
}
