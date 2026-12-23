import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { objectRecord, recordList, stringList } from '../core/Collaboration';
import { COMPANY_API, SERVICES_API, COMPANY_SCENES, SCENE_HINTS, localCompanies, companyRequest, sourceRequest,
  candidateCode, checkedCandidatePage, MAX_COMPANY_PAGE } from '../core/EnterpriseChecks';
import { LedgerBackButton, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';
import { EnterpriseRoute, EnterpriseEntry } from '../components/EnterpriseEntry';
import { FormField } from '../components/FormFields';
import { WorkspaceAiSettings } from '../components/WorkspaceAiSettings';

@Entry
@Component
struct EnterpriseChecks {
  @StorageLink('locked') @Watch('privacyChanged') private locked: boolean = true;
  @StorageLink('appVisible') @Watch('privacyChanged') private visible: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private settings: boolean = false;
  @State private serviceInfo: DataRecord = {};
  @State private report: DataRecord = {};
  @State private scene: string = 'search';
  @State private lookupText: string = '';
  @State private keyword: string = '';
  @State private creditCode: string = '';
  @State private appKey: string = '';
  @State private appSecret: string = '';
  @State private editingKey: boolean = false;
  @State private feedback: string = '';
  @State private failed: boolean = false;
  @State private busy: boolean = false;
  private scope: string = '';
  private generation: number = 0;
  private confirming: boolean = false;

  aboutToAppear(): void {
    this.scope = app.scope;
    const params = this.getUIContext().getRouter().getParams() as EnterpriseRoute;
    this.settings = params?.scene === 'settings';
    this.scene = params && Object.keys(COMPANY_SCENES).includes(params.scene) ? params.scene : 'search';
    this.lookupText = params?.lookupText || '';
    this.keyword = params?.keyword || '';
    this.creditCode = params?.creditCode || '';
    this.request({ action: 'status' });
  }

  private returning: boolean = false;

  onPageHide(): void {
    this.returning = true;
    this.clearSecrets();
  }

  onPageShow(): void {
    if (this.returning && !this.settings && !this.report['summary']) this.request({ 'action': 'status' });
    this.returning = false;
  }

  aboutToDisappear(): void {
    this.scope = '';
    this.clearSecrets();
    this.generation++;
  }

  privacyChanged(): void {
    if (this.locked || !this.visible) {
      this.generation++;
      this.busy = false;
      this.clearSecrets();
      this.report = {};
      this.serviceInfo = {};
      this.feedback = '';
      if (this.locked) {
        this.lookupText = '';
        this.keyword = '';
        this.creditCode = '';
        this.scope = '';
      }
    } else if (this.scope) {
      this.request({ action: 'status' });
    }
  }

  private active(run: number): boolean {
    return !!this.scope && this.scope === app.scope && app.client.session.isWorkspaceOwner &&
      this.visible && !this.locked && this.generation === run;
  }

  private clearSecrets(): void {
    this.appKey = '';
    this.appSecret = '';
    this.editingKey = false;
  }

  private source(provider: string): string {
    return text(objectRecord(this.serviceInfo[provider]), 'source');
  }

  private priceNote(): string {
    const prices = objectRecord(objectRecord(this.serviceInfo['qcc'])['prices']);
    const source = objectRecord(prices[this.source('qcc')]);
    const value = source[this.scene === 'report' ? 'risk' : this.scene];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return '按账号套餐计费';
    }
    return '参考价 ¥' + String(value) + (this.scene === 'fuzzy' ? ' / 页' : ' / 次') + '，以套餐账单为准';
  }

  private own(provider: string): boolean {
    return objectRecord(this.serviceInfo[provider])['configured'] === true;
  }

  private available(): boolean {
    return this.source('qcc') === 'hub' || (this.source('qcc') === 'local' && this.own('qcc'));
  }

  private sceneOptions(): SelectOption[] {
    return Object.keys(COMPANY_SCENES).map((name: string): SelectOption => {
      const option: SelectOption = { value: COMPANY_SCENES[name] };
      return option;
    });
  }

  private clearResult(): void {
    this.report = {};
    this.feedback = '';
  }

  private async confirm(title: string, detail: string, action: string): Promise<boolean> {
    const run = this.generation;
    if (!this.active(run) || this.busy || this.confirming) return false;
    this.confirming = true;
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({ title: title, message: detail,
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: action, color: $r('app.color.accent') }] });
      return this.active(run) && result.index === 1;
    } catch (_) {
      return false;
    } finally {
      this.confirming = false;
    }
  }

  private async request(body: DataRecord): Promise<void> {
    if (!this.active(this.generation) || this.busy) return;
    const run = ++this.generation;
    const action = text(body, 'action');
    const company = !!text(body, 'scene');
    this.busy = true;
    if (text(body, 'scene') === 'fuzzy') this.feedback = '';
    else this.clearResult();
    this.failed = false;
    try {
      const response = await app.client.workspacePost(company ? COMPANY_API : SERVICES_API, body);
      if (!this.active(run)) return;
      if (company) {
        if (text(response, 'scene') !== this.scene || !text(response, 'summary')) {
          throw new LedgerError('查询返回不完整，请在重新查询前核对用量。');
        }
        if (this.scene === 'fuzzy') checkedCandidatePage(response, Number(body['pageIndex']));
        this.report = response;
      } else {
        this.serviceInfo = response;
        if (action === 'save') this.feedback = '凭据已保存。实际查询时才验证开通范围。';
        if (action === 'clear') this.feedback = '已移除自有企查查凭据。';
        if (action === 'source') this.feedback = '已切换服务来源。';
      }
    } catch (error) {
      if (!this.active(run)) return;
      if (error instanceof LedgerError && (error.status === 401 || error.status === 403)) this.clearResult();
      this.failed = true;
      this.feedback = action === 'save' ? '凭据未能保存，请核对 Key、Secret 及工作台权限。' : (error as Error).message;
    } finally {
      if (this.active(run)) {
        this.busy = false;
        if (action === 'save') this.clearSecrets();
      }
    }
  }

  private editKeyword(value: string): void {
    this.keyword = value;
    this.creditCode = '';
    this.clearResult();
  }

  private chooseScene(scene: string): void {
    if (scene === this.scene) return;
    if (scene === 'fuzzy') {
      this.editKeyword(this.lookupText.trim() || this.keyword);
    } else if (this.scene === 'fuzzy') {
      this.editKeyword('');
    } else {
      this.clearResult();
    }
    this.scene = scene;
  }

  private canContinue(): boolean {
    return this.report['hasNext'] === true && Number(this.report['pageIndex']) < MAX_COMPANY_PAGE;
  }

  private async queryCompany(pageIndex: number = 1): Promise<void> {
    if (this.busy || !this.available()) return;
    try {
      const packet = companyRequest(this.scene, this.keyword, this.creditCode, pageIndex);
      packet['expectedSource'] = this.source('qcc');
      const route = this.source('qcc') === 'hub' ? '由协作中台代理调用。' : '使用工作室自有额度。';
      const data = this.scene === 'verify' ? '信用代码由所选服务端比对，仅向企查查发送全称。' : '';
      const fuzzy = this.scene === 'fuzzy';
      const description = fuzzy ? '将向企查查发送「' + text(packet, 'keyword') + '」，查询第 ' + pageIndex +
        ' 页，最多 5 家。每次翻页都可能收费。' : '请确认「' + text(packet, 'keyword') + '」是营业执照上的企业全称。';
      if (await this.confirm(COMPANY_SCENES[this.scene] + '？', description + route + data +
        this.priceNote() + '。仅查询选定用途，可复用 24 小时内的有效结果。', fuzzy ? '确认查询本页' : '确认全称并查询')) {
        if (text(packet, 'scene') !== this.scene || text(packet, 'keyword') !== this.keyword.trim() ||
          text(packet, 'expectedSource') !== this.source('qcc')) return;
        await this.request(packet);
      }
    } catch (error) {
      this.failed = true;
      this.feedback = (error as Error).message;
    }
  }

  private async changePage(forward: boolean): Promise<void> {
    if (this.scene !== 'fuzzy' || !this.report['summary']) return;
    const current = Number(this.report['pageIndex']);
    if (forward ? !this.canContinue() : current <= 1) return;
    await this.queryCompany(current + (forward ? 1 : -1));
  }

  private async switchProvider(provider: string): Promise<void> {
    const name = provider === 'qcc' ? '企查查' : '豆包';
    const hub = this.source(provider) !== 'hub';
    const message = hub ? (provider === 'qcc' ? '企业名称和核验请求' : '工作台助手的任务内容与相关材料') +
      '会经柏应中台处理。需要管理员授权，请确认可以共享这些数据。授权失效后不会自动改用自有额度。' :
      '仅改用工作室凭据，未配置时服务将不可用。';
    if (await this.confirm(name + (hub ? '使用网络额度？' : '使用自有额度？'), message, '切换')) {
      this.clearSecrets();
      this.request(sourceRequest(provider, hub ? 'hub' : 'local'));
    }
  }

  private async updateKey(remove: boolean): Promise<void> {
    if (!await this.confirm(remove ? '移除工作室凭据？' : '保存企查查凭据？',
      remove ? '使用自有额度时将无法查询。' : '仅发送到当前工作台服务器。保存不会自动切换服务来源或发起付费查询。',
      remove ? '确认移除' : '确认保存')) return;
    const packet: DataRecord = { 'action': remove ? 'clear' : 'save' };
    if (!remove) {
      packet['key'] = this.appKey.trim();
      packet['secret'] = this.appSecret.trim();
    }
    this.request(packet);
  }

  private selectCompany(company: DataRecord, destination: string = ''): void {
    this.keyword = text(company, 'name');
    this.creditCode = candidateCode(company);
    this.lookupText = '';
    this.clearResult();
    if (destination) {
      this.scene = destination === 'verify' && this.creditCode ? 'verify' : 'search';
      this.feedback = '已填入' + COMPANY_SCENES[this.scene] + '草稿，未追加查询或改动客户档案。';
    } else {
      if (this.scene === 'fuzzy') this.scene = 'search';
      this.feedback = '已从本地档案填入，请核对登记全称。尚未调用企查查。';
    }
  }

  @Builder
  note(value: string) {
    Text(value).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  service(provider: string, name: string) {
    Column({ space: 10 }) {
      LedgerHeading({ title: name + (this.source(provider) === 'hub' ? ' · 网络额度' : ' · 自有额度'),
        subtitle: provider === 'doubao' && this.source(provider) === 'local' ? '在下方管理 Agent Plan' :
          this.own(provider) ? '工作室已配置自有凭据' : '尚无工作室凭据' })
      if (this.serviceInfo['grants']) {
        this.note('今日网络用量 ' + text(objectRecord(this.serviceInfo['grants']), provider === 'qcc' ? 'usedQcc' : 'usedDoubao') +
          ' / ' + text(objectRecord(this.serviceInfo['grants']), provider) + ' 次')
        if (provider === 'qcc') {
          this.note('获准场景 · ' + (stringList(objectRecord(this.serviceInfo['grants'])['scenes'])
            .map((scene: string) => COMPANY_SCENES[scene]).join('、') || '未授权'))
        }
      }
      LedgerMenuRow({ title: this.source(provider) === 'hub' ? '切换至自有额度' : '使用协作网络授权',
        onChoose: () => { this.switchProvider(provider); } })
      if (provider === 'qcc') {
        if (this.editingKey) {
          this.note('企查查 App Key')
          TextInput({ text: this.appKey, placeholder: '输入 App Key' }).type(InputType.Password).height(52).maxLength(512)
            .enableAutoFill(false).backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.appKey = value; })
          this.note('Secret Key')
          TextInput({ text: this.appSecret, placeholder: '输入 Secret Key' }).type(InputType.Password).height(52).maxLength(512)
            .enableAutoFill(false).backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.appSecret = value; })
          Row({ space: 10 }) {
            Button('取消').height(48).layoutWeight(1).backgroundColor($r('app.color.input_surface'))
              .fontColor($r('app.color.text_secondary')).onClick(() => { this.clearSecrets(); })
            Button('保存凭据').height(48).layoutWeight(1).backgroundColor($r('app.color.contract_action'))
              .fontColor($r('app.color.contract_on_action')).enabled(!!this.appKey.trim() && !!this.appSecret.trim())
              .onClick(() => { this.updateKey(false); })
          }.width('100%')
        } else {
          LedgerMenuRow({ title: this.own(provider) ? '更换自有凭据' : '设置自有凭据', onChoose: () => { this.editingKey = true; } })
          if (this.own(provider)) {
            Button('移除自有凭据').height(44).backgroundColor(Color.Transparent).fontColor($r('app.color.contract_danger'))
              .onClick(() => { this.updateKey(true); })
          }
        }
      }
    }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
  }

  @Builder
  settingsPanel() {
    if (this.serviceInfo['qcc'] && this.serviceInfo['doubao']) {
      this.note('两项服务独立选择。网络额度由柏应中台分配，不向工作室下发中台密钥。')
      LedgerMenuRow({ title: '查看网络授权与今日用量', onChoose: () => { this.request({ action: 'grants' }); } })
      this.service('qcc', '企查查')
      this.service('doubao', '豆包')
      if (this.source('doubao') === 'local') {
        WorkspaceAiSettings()
      }
    } else if (!this.busy && this.failed) {
      this.note('当前服务不可用，仍可管理原有豆包连接。')
      WorkspaceAiSettings()
    }
  }

  @Builder
  results() {
    Column({ space: 12 }) {
      LedgerHeading({ title: COMPANY_SCENES[this.scene], subtitle: '企查查 · ' + text(this.report, 'asOf') })
      if (this.report['cached'] === true) {
        LedgerStatus({ label: '复用已查结果' })
      }
      Text(text(this.report, 'summary')).fontSize(16).lineHeight(25).width('100%').fontColor($r('app.color.text_primary'))
        .copyOption(CopyOptions.LocalDevice)
      if (this.scene === 'fuzzy') {
        this.note('第 ' + text(this.report, 'pageIndex') + ' 页 · ' +
          (this.report['totalRecords'] === null ? '总数未提供' : '共 ' + text(this.report, 'totalRecords') + ' 家'))
        if (this.report['totalRecords'] === null && this.canContinue()) {
          this.note('本页已满，下一页可能没有更多结果。')
        }
      } else if (this.scene !== 'search') {
        LedgerInfoRow({ label: '参保人数', value: text(this.report, 'insured') || '未提供' })
        if (this.scene === 'report' || this.scene === 'risk' || (text(this.report, 'taxRisk') && text(this.report, 'taxRisk') !== '未提供')) {
          LedgerInfoRow({ label: '税务记录', value: text(this.report, 'taxRisk') || '未提供' })
        }
        ForEach(stringList(this.report['risks']), (risk: string) => {
          LedgerStatus({ label: risk, tone: 'warning' })
        }, (risk: string) => risk)
        if (stringList(this.report['missing']).length) {
          this.note('待补充 · ' + stringList(this.report['missing']).join('、'))
        }
      }
    }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
    ForEach(recordList(this.report['companies']), (row: DataRecord) => {
      Column({ space: 8 }) {
        LedgerInfoRow({ label: text(row, 'status') || '企业名称', value: text(row, 'name') })
        if (this.scene === 'fuzzy' && text(row, 'businessRegistrationNo')) {
          LedgerInfoRow({ label: '商业登记号码（仅展示）', value: text(row, 'businessRegistrationNo') })
        } else {
          LedgerInfoRow({ label: '统一社会信用代码', value: candidateCode(row) || '未提供' })
        }
        if (text(row, 'registrationNo')) {
          LedgerInfoRow({ label: '注册号或企业编号', value: text(row, 'registrationNo') })
        }
        if (text(row, 'startDate')) {
          LedgerInfoRow({ label: '成立日期', value: text(row, 'startDate') })
        }
        if (text(row, 'legalPerson')) {
          LedgerInfoRow({ label: '法定代表人', value: text(row, 'legalPerson') })
        }
        if (text(row, 'address')) {
          LedgerInfoRow({ label: '登记地址', value: text(row, 'address') })
        }
        if (this.scene === 'fuzzy') {
          LedgerMenuRow({ title: '填入工商查询', subtitle: '只带入全称，不发起查询',
            onChoose: () => { this.selectCompany(row, 'search'); } })
          if (candidateCode(row)) {
            LedgerMenuRow({ title: '填入核验草稿', subtitle: '带入全称和统一社会信用代码',
              onChoose: () => { this.selectCompany(row, 'verify'); } })
          }
        }
      }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
    }, (row: DataRecord, index: number) => text(row, 'name') + ':' + index + ':' + text(this.report, 'pageIndex') + ':' + text(this.report, 'asOf'))
  }

  @Builder
  queryForm() {
    Column({ space: 14 }) {
      this.note('本地模糊搜索 · 免费')
      Search({ value: this.lookupText, placeholder: '输入简称或品牌，筛选本地往来方' }).height(48)
        .backgroundColor($r('app.color.input_surface')).onChange((value: string) => {
          this.lookupText = value;
          this.editKeyword('');
        })
      if (this.lookupText.trim() && !localCompanies(app.snapshot.records, this.lookupText).length) {
        this.note('本地未匹配到往来方，可按需选择在线模糊搜索。')
      }
      if (this.lookupText.trim().length >= 2 && this.scene !== 'fuzzy') {
        LedgerMenuRow({ title: '带入在线模糊搜索', subtitle: '先核对关键词和费用',
          onChoose: () => { this.chooseScene('fuzzy'); } })
      }
      ForEach(localCompanies(app.snapshot.records, this.lookupText), (row: DataRecord) => {
        LedgerMenuRow({ title: text(row, 'name'), subtitle: '填入登记全称 · 仍需核对',
          onChoose: () => { this.selectCompany(row); } })
      }, (row: DataRecord, index: number) => text(row, 'name') + ':' + index)
    }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
    Column({ space: 14 }) {
      Select(this.sceneOptions()).value(COMPANY_SCENES[this.scene]).width('100%').height(48)
        .onSelect((index: number) => { this.chooseScene(Object.keys(COMPANY_SCENES)[index]); })
      Text(this.priceNote()).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
      this.note(SCENE_HINTS[this.scene])
      FormField({ label: this.scene === 'fuzzy' ? '在线搜索关键词' : '企业登记全称', value: this.keyword,
        placeholder: this.scene === 'fuzzy' ? '输入企业简称或品牌' : '按营业执照填写全称',
        onValueChange: (value: string) => { this.editKeyword(value); } })
      if (this.scene === 'verify') {
        FormField({ label: '统一社会信用代码', value: this.creditCode, placeholder: '18 位',
          onValueChange: (value: string) => { this.creditCode = value; this.clearResult(); } })
      }
      if (!this.available() && !this.busy) {
        EnterpriseEntry({ scene: 'settings' })
      } else if (this.available()) {
        this.note(this.source('qcc') === 'hub' ? '正在使用协作网络额度' : '正在使用自有额度')
      }
    }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
    if (this.report['summary']) {
      this.results()
    }
  }

  private scroller: Scroller = new Scroller();

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.clearSecrets(); this.getUIContext().getRouter().back(); } })
      Text(this.settings ? '企业服务与授权' : '企业查询').layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: this.settings ? 'settings' : 'contacts' })
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21)
          .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
      }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
        .accessibilityText('刷新设置').enabled(!this.busy)
        .onClick(() => { this.clearSecrets(); this.request({ action: 'status' }); })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.locked && this.visible && this.scope) {
            Scroll(this.scroller) {
              Column({ space: 16 }) {
                if (this.settings) {
                  this.settingsPanel()
                } else {
                  this.queryForm()
                }
              }.padding({ top: TITLE_BAR_HEIGHT + 12, bottom: 20 }).width('100%').enabled(!this.busy)
            }.layoutWeight(1).width('100%')
            if (this.busy || this.feedback) {
              Text(this.busy ? '正在处理…' : this.feedback).fontSize(14).lineHeight(22).width('100%').margin({ bottom: 10 })
                .fontColor(this.failed ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
            }
            if (!this.settings && this.scene === 'fuzzy' && this.report['summary'] &&
              (Number(this.report['pageIndex']) > 1 || this.canContinue())) {
              this.note('第 ' + text(this.report, 'pageIndex') + ' 页 · 翻页前确认费用')
              Row({ space: 10 }) {
                Button('上一页').height(48).layoutWeight(1).enabled(!this.busy && Number(this.report['pageIndex']) > 1)
                  .backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
                  .onClick(() => { this.changePage(false); })
                Button('下一页').height(48).layoutWeight(1).enabled(!this.busy && this.canContinue())
                  .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
                  .onClick(() => { this.changePage(true); })
              }.width('100%').margin({ top: 8 })
            } else if (!this.settings) {
              Button(this.report['summary'] ? '重新核对范围与费用' : '核对查询范围与费用').constraintSize({ minHeight: 48 }).width('100%')
                .enabled(this.available() && this.keyword.trim().length >= 2 && !this.busy).backgroundColor($r('app.color.contract_action'))
                .fontColor($r('app.color.contract_on_action')).onClick(() => { this.queryCompany(); })
            }
          }
        }.width('100%').height('100%').padding({ left: 20, right: 20, bottom: 14 })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .titleMode(HdsNavigationTitleMode.MINI).hideBackButton(true)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scroller])
        .backgroundColor(Color.Transparent)
    }.width('100%').height('100%')
      .padding({ top: this.safeTop, bottom: this.safeBottom, left: this.safeLeft, right: this.safeRight })
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.30]] })
  }
}
