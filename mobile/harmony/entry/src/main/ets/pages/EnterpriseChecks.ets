import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, text, localDate } from '../core/LedgerCore';
import { objectRecord, recordList, stringList } from '../core/Collaboration';
import { COMPANY_API, SERVICES_API, COMPANY_SCENES, SCENE_HINTS, localCompanies, companyRequest, sourceRequest,
  sectionCategories, activeCategory, categoryRows, RiskGroup, riskGroups, initialRisk, riskEvidence, profileRows,
  candidateCode, checkedCandidatePage, MAX_COMPANY_PAGE, EnterpriseSection, enterpriseSections, enterpriseAge,
  reportRecipient, savedReportRows, checkedEnterpriseReport, sectionSummary, ServiceView, serviceView } from '../core/EnterpriseChecks';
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
  @State private contactId: string = '';
  @State private archived: DataRecord = {};
  @State private saved: DataRecord[] = [];
  @State private historyNote: string = '';
  @State private working: string = '';
  @State private selectedCategory: string = '';
  @State private expanded: string = '';
  @State private showAll: boolean = false;
  @State private generationPending: boolean = false;
  @State private selectedContact: string = '';
  @State private scene: string = 'search';
  @State private lookupText: string = '';
  @State private keyword: string = '';
  @State private creditCode: string = '';
  @State private appKey: string = '';
  @State private appSecret: string = '';
  @State private editingKey: boolean = false;
  @State private managing: string = '';
  @State private grantNote: string = '';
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
    this.contactId = this.scene === 'report' ? params?.contactId || '' : '';
    this.creditCode = params?.creditCode || '';
    this.openDossier();
  }

  private async openDossier(): Promise<void> {
    if (this.contactId) {
      const run = this.generation + 1;
      await this.readReports();
      if (!this.active(run)) return;
      if (this.saved.length) {
        const key = text(this.saved[0], 'id');
        await this.readReports(key);
        if (!this.active(run + 1) || this.archived['id']) return;
      }
    }
    await this.request({ action: 'status' });
  }

  private async restore(): Promise<void> {
    if (this.busy || !this.active(this.generation)) return;
    const run = this.generation + 1;
    await this.request({ action: 'status' });
    if (this.active(run) && this.contactId) await this.readReports();
  }

  private returning: boolean = false;

  onPageHide(): void {
    this.returning = true;
    this.clearSecrets();
  }

  onPageShow(): void {
    if (this.returning && !this.settings && !this.archived['id']) {
      if (this.report['summary']) this.request({ 'action': 'status' });
      else this.restore();
    }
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
      this.selectedCategory = '';
      this.expanded = '';
      this.selectedContact = '';
      this.archived = {};
      this.saved = [];
      this.historyNote = '';
      this.working = '';
      this.managing = '';
      this.grantNote = '';
      this.serviceInfo = {};
      this.feedback = '';
      if (this.locked) {
        this.lookupText = '';
        this.keyword = '';
        this.creditCode = '';
        this.contactId = '';
        this.scope = '';
      }
    } else if (this.scope) {
      this.openDossier();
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

  private hubCharge(scene: string): string {
    const wallet = objectRecord(this.serviceInfo['billing']);
    if (!wallet['rates']) return '';
    const cost = objectRecord(wallet['rates'])[scene === 'report' ? 'risk' : scene];
    if (typeof cost !== 'number' || !Number.isSafeInteger(cost) || cost < 0) return '该服务暂不可用';
    if (cost === 0 || wallet['free'] === true) return '免费，不扣服务点';
    if (wallet['paidAccess'] === false) return '尚未开放付费服务';
    return String(cost) + (scene === 'fuzzy' ? ' 点 / 页' : ' 点 / 次');
  }

  private priceNote(): string {
    const charge = this.source('qcc') === 'hub' ? this.hubCharge(this.scene) : '';
    if (charge) return charge;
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

  private overview(provider: string): ServiceView {
    return serviceView(this.serviceInfo, provider);
  }

  private toggleManage(provider: string): void {
    if (this.busy || this.confirming) return;
    const wasAI = this.managing === 'doubao' && this.source('doubao') === 'local';
    this.clearSecrets();
    this.managing = this.managing === provider ? '' : provider;
    if (wasAI) this.request({ 'action': 'status' });
  }

  private async showServiceStatus(response: DataRecord, run: number): Promise<void> {
    this.serviceInfo = response;
    this.grantNote = '';
    if (!this.settings || response['grants']) return;
    try {
      const details = await app.client.workspacePost(SERVICES_API, { 'action': 'grants' });
      if (!this.active(run)) return;
      if (details['grants'] && details['qcc'] && details['doubao']) this.serviceInfo = details;
      else this.grantNote = '暂未读取到中台授权';
    } catch (_) {
      if (this.active(run)) this.grantNote = '暂未读取到中台授权';
    }
  }

  private available(): boolean {
    return this.source('qcc') === 'hub' || (this.source('qcc') === 'local' && this.own('qcc'));
  }

  private aiAvailable(): boolean {
    const current = this.source('doubao');
    if (current === 'local') return this.own('doubao');
    if (current !== 'hub') return false;
    const grant = objectRecord(this.serviceInfo['grants']);
    const limit = grant['doubao'];
    const used = grant['usedDoubao'];
    return typeof limit !== 'number' || limit > 0 && (typeof used !== 'number' || used < limit);
  }

  private analysisNotice(): string {
    const provider = this.source('doubao') === 'hub' ? '经柏应中台调用豆包' : '调用工作室自有豆包';
    const charge = this.source('doubao') === 'hub' ? this.hubCharge('doubao') : '';
    return provider + '分析脱敏资料，' + (charge || '可能收费') + '。报告保存至「' + text(this.recipient(), 'name') + '」。';
  }

  private sceneOptions(): SelectOption[] {
    return Object.keys(COMPANY_SCENES).map((name: string): SelectOption => {
      const option: SelectOption = { value: COMPANY_SCENES[name] };
      return option;
    });
  }

  private selectRisk(group: RiskGroup): void {
    this.selectedCategory = group.name;
    this.expanded = group.first;
  }

  private focusEvidence(data: DataRecord): void {
    this.selectedCategory = '';
    this.expanded = '';
    if (riskEvidence(data)) this.selectRisk(initialRisk(riskGroups(enterpriseSections(data))));
  }

  private clearResult(): void {
    this.report = {};
    this.selectedCategory = '';
    this.expanded = '';
    this.generationPending = false;
    this.selectedContact = '';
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
    if (text(body, 'scene') === 'fuzzy' || action === 'status' && this.report['summary']) this.feedback = '';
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
        this.focusEvidence(response);
        this.report = response;
        if (this.scene !== 'fuzzy') this.scroller?.scrollEdge(Edge.Top);
      } else {
        await this.showServiceStatus(response, run);
        if (!this.active(run)) return;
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
        ' 页，最多 5 家。' + (this.source('qcc') === 'hub' && this.hubCharge(this.scene) ? '' :
          '每次翻页都可能收费。') : '请确认「' + text(packet, 'keyword') + '」是营业执照上的企业全称。';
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
    if (this.busy || this.editingKey || this.managing !== provider || !this.overview(provider).canSwitch) return;
    const name = provider === 'qcc' ? '企查查' : '豆包';
    const hub = this.source(provider) !== 'hub';
    const message = hub ? (provider === 'qcc' ? '企业名称和核验请求' : '工作台助手的任务内容与相关材料') +
      '会经柏应中台处理。需要管理员授权，请确认可以共享这些数据。授权失效后不会自动改用自有额度。' :
      '切换后使用工作室自己的服务额度。';
    if (await this.confirm(name + (hub ? '使用网络额度？' : '使用自有额度？'), message, '切换')) {
      this.clearSecrets();
      await this.request(sourceRequest(provider, hub ? 'hub' : 'local'));
    }
  }

  private async savePersonalAI(): Promise<void> {
    if (this.managing !== 'doubao' || this.source('doubao') !== 'hub' || !this.editingKey ||
      !this.appKey.trim() || !await this.confirm('验证并保存自有豆包连接？',
      '会使用自有密钥发送测试请求，可能计费。保存后仍使用中台授权，需另行确认切换。', '验证并保存')) return;
    if (!this.active(this.generation) || this.busy) return;
    const run = ++this.generation;
    this.busy = true;
    this.feedback = '';
    this.failed = false;
    try {
      await app.client.workspacePost('/ledger/api/assistant/config', { 'action': 'save', 'key': this.appKey.trim() });
      if (!this.active(run)) return;
      this.feedback = '自有连接已保存，仍使用中台授权。';
      try {
        const status = await app.client.workspacePost(SERVICES_API, { 'action': 'status' });
        if (this.active(run)) await this.showServiceStatus(status, run);
      } catch (_) {
        if (this.active(run)) this.feedback = '已保存，请刷新核对连接状态。';
      }
    } catch (_) {
      if (!this.active(run)) return;
      this.feedback = '未确认自有连接是否保存，请刷新核对。';
      this.failed = true;
    } finally {
      if (this.active(run)) {
        this.clearSecrets();
        this.busy = false;
      }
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

  private resetArchive(): void {
    this.archived = {};
    this.saved = [];
    this.clearResult();
  }

  private async readReports(reportId: string = ''): Promise<void> {
    if (!this.active(this.generation) || this.busy || this.confirming || !this.contactId) return;
    const contact = this.contactId;
    const run = ++this.generation;
    this.busy = true;
    this.working = reportId ? '正在打开已存报告…' : '正在读取已存报告…';
    this.historyNote = '';
    try {
      const packet: DataRecord = { 'action': reportId ? 'read' : 'history', 'contactId': contact };
      if (reportId) packet['id'] = reportId;
      const response = await app.client.workspacePost(COMPANY_API, packet);
      if (!this.active(run) || this.contactId !== contact) return;
      if (reportId) {
        this.archived = checkedEnterpriseReport(response, contact, reportId);
        this.focusEvidence(objectRecord(this.archived['evidence']));
        this.feedback = '';
        this.scroller?.scrollEdge(Edge.Top);
      } else {
        this.saved = savedReportRows(response);
      }
    } catch (error) {
      if (!this.active(run)) return;
      if (error instanceof LedgerError && (error.status === 401 || error.status === 403)) this.resetArchive();
      this.historyNote = '暂时无法读取已存报告，请核对工作台版本与权限。';
    } finally {
      if (this.active(run)) {
        this.busy = false;
        this.working = '';
      }
    }
  }

  private recipient(): DataRecord {
    return reportRecipient(this.report, this.contactId || this.selectedContact);
  }

  private matchLabel(row: DataRecord): string {
    const key = text(row, 'id');
    const record = app.snapshot.records.find((entry: DataRecord) => text(entry, 'kind') === 'contact' && text(entry, 'id') === key);
    const role = record ? text(record, 'role') : '';
    const person = record ? text(record, 'person') : '';
    return [role, person, '档案尾号 ' + key.slice(-4)].filter((part: string) => !!part).join(' · ');
  }

  // Only the labelled button beneath the on-screen disclosure initiates a paid analysis.
  private async generateAnalysis(): Promise<void> {
    const contact = text(this.recipient(), 'id');
    const ticket = text(this.report, 'reportId');
    if (!this.active(this.generation) || !this.aiAvailable() || !contact || !ticket || this.archived['id'] ||
      this.busy || this.confirming || this.generationPending) return;
    const run = ++this.generation;
    this.busy = true;
    this.generationPending = true;
    this.working = '豆包正在分析，完成后将保存到往来方…';
    this.feedback = '';
    this.failed = false;
    try {
      const packet: DataRecord = { 'action': 'generate', 'contactId': contact, 'reportId': ticket,
        'expectedAiSource': this.source('doubao'), 'confirmed': true };
      const response = await app.client.workspacePost(COMPANY_API, packet);
      if (!this.active(run) || ticket !== text(this.report, 'reportId')) return;
      const report = checkedEnterpriseReport(response, contact);
      if (this.contactId === contact) {
        const first: DataRecord = { 'id': report['id'], 'name': report['name'], 'asOf': report['asOf'],
          'generatedAt': report['generatedAt'] };
        this.saved = [first].concat(this.saved.filter((row: DataRecord) => text(row, 'id') !== text(report, 'id')));
      }
      this.clearResult();
      this.focusEvidence(objectRecord(report['evidence']));
      this.archived = report;
      this.scroller?.scrollEdge(Edge.Top);
    } catch (error) {
      if (!this.active(run)) return;
      if (error instanceof LedgerError && (error.status === 401 || error.status === 403)) this.resetArchive();
      this.failed = true;
      this.feedback = '尚未确认报告是否保存。请先到往来方查看已存报告，并核对豆包连接和用量。';
    } finally {
      if (this.active(run)) {
        this.busy = false;
        this.working = '';
      }
    }
  }

  private closeReport(): boolean {
    if (this.archived['id']) {
      this.archived = {};
      if (!this.serviceInfo['qcc']) this.request({ 'action': 'status' });
    } else if (this.report['summary'] && this.scene !== 'fuzzy') {
      const review = this.generationPending && !!this.contactId;
      this.clearResult();
      if (review) this.readReports();
    } else return false;
    this.selectedCategory = '';
    this.expanded = '';
    this.scroller?.scrollEdge(Edge.Top);
    return true;
  }

  onBackPress(): boolean {
    if (this.working && this.busy) return true;
    return this.closeReport();
  }

  private leave(): void {
    if (this.onBackPress()) return;
    this.clearSecrets();
    this.getUIContext().getRouter().back();
  }

  private reportDate(value: string): string {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? localDate(new Date(parsed)) : '时间待核对';
  }

  @Builder
  note(value: string) {
    Text(value).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  personalService(provider: string) {
    if (this.editingKey) {
      this.note(provider === 'qcc' ? '企查查 App Key' : '豆包 Agent Plan API Key')
      TextInput({ text: this.appKey, placeholder: provider === 'qcc' ? '输入 App Key' : '粘贴自有 API Key' })
        .type(InputType.Password).height(52).maxLength(512)
        .enableAutoFill(false).backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.appKey = value; })
      if (provider === 'qcc') {
        this.note('Secret Key')
        TextInput({ text: this.appSecret, placeholder: '输入 Secret Key' }).type(InputType.Password).height(52).maxLength(512)
          .enableAutoFill(false).backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.appSecret = value; })
      }
      Row({ space: 10 }) {
        Button('取消').constraintSize({ minHeight: 48 }).layoutWeight(1).backgroundColor($r('app.color.input_surface'))
          .fontColor($r('app.color.text_secondary')).onClick(() => { this.clearSecrets(); })
        Button(provider === 'qcc' ? '保存凭据' : '验证并保存').constraintSize({ minHeight: 48 }).layoutWeight(1)
          .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
          .enabled(!!this.appKey.trim() && (provider !== 'qcc' || !!this.appSecret.trim()))
          .onClick(() => {
            if (provider === 'qcc') this.updateKey(false);
            else this.savePersonalAI();
          })
      }.width('100%')
    } else {
      if (this.overview(provider).canSwitch) {
        Button(this.source(provider) === 'hub' ? '切换到自有服务' : '切换到中台授权')
          .constraintSize({ minHeight: 44 }).fontSize(14).width('100%')
          .backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
          .onClick(() => { this.switchProvider(provider); })
      }
      if (provider === 'doubao' && this.source(provider) === 'local') {
        WorkspaceAiSettings()
      } else {
        Button(this.own(provider) ? '更换自有凭据' : '设置自有凭据').constraintSize({ minHeight: 44 })
          .fontSize(14).width('100%').fontColor($r('app.color.accent'))
          .backgroundColor($r('app.color.input_surface')).onClick(() => { this.editingKey = true; })
        if (provider === 'qcc' && this.own(provider)) {
          Button('移除自有凭据').constraintSize({ minHeight: 44 }).fontSize(14).backgroundColor(Color.Transparent)
            .fontColor($r('app.color.contract_danger')).onClick(() => { this.updateKey(true); })
        }
      }
    }
  }

  @Builder
  service(provider: string, name: string) {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        Text(name).fontSize(19).lineHeight(28).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button(this.managing === provider ? '收起' : '管理').constraintSize({ minHeight: 44, minWidth: 56 })
          .padding({ left: 8, right: 8 }).fontSize(14).backgroundColor(Color.Transparent)
          .fontColor($r('app.color.accent')).accessibilityText((this.managing === provider ? '收起' : '管理') + name)
          .onClick(() => { this.toggleManage(provider); })
      }.width('100%')
      LedgerStatus({ label: this.overview(provider).current,
        tone: this.overview(provider).current === '未连接' ? '' : 'success' })
      if (this.overview(provider).usage) {
        Text(this.overview(provider).usage).fontSize(15).lineHeight(24).fontColor($r('app.color.text_primary')).width('100%')
      }
      if (this.overview(provider).purposes) {
        Text('中台授权用途  ·  ' + this.overview(provider).purposes).fontSize(13).lineHeight(21)
          .fontColor($r('app.color.text_secondary')).width('100%')
      }
      if (this.managing === provider) {
        this.personalService(provider)
      }
    }.alignItems(HorizontalAlign.Start).padding({ left: 20, right: 20, top: 12, bottom: 20 })
      .width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
  }

  @Builder
  settingsPanel() {
    if (this.serviceInfo['qcc'] && this.serviceInfo['doubao']) {
      this.service('qcc', '企业查询')
      this.service('doubao', '豆包助手')
      if (this.grantNote) {
        Row({ space: 8 }) {
          Text(this.grantNote).fontSize(13).fontColor($r('app.color.text_secondary')).layoutWeight(1)
          Button('刷新').constraintSize({ minHeight: 44 }).fontSize(14).fontColor($r('app.color.accent'))
            .backgroundColor(Color.Transparent).onClick(() => { this.clearSecrets(); this.restore(); })
        }.width('100%')
      }
    } else if (!this.busy && this.failed) {
      this.note('服务状态暂不可用，请点右上角刷新。')
      Button(this.managing === 'doubao' ? '收起' : '管理已有豆包连接').constraintSize({ minHeight: 44 })
        .backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).fontSize(14)
        .onClick(() => { this.toggleManage('doubao'); })
      if (this.managing === 'doubao') {
        WorkspaceAiSettings()
      }
    }
  }

  @Builder
  freshness(asOf: string) {
    Text('查询于 ' + this.reportDate(asOf) + '  ·  ' + enterpriseAge(asOf))
      .fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  reportHeading(value: string) {
    Text(value).fontSize(19).lineHeight(28).fontWeight(FontWeight.Medium)
      .fontColor($r('app.color.text_primary')).width('100%')
  }

  @Builder
  historyPanel() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text('已存报告').layoutWeight(1).fontSize(19).fontColor($r('app.color.text_primary')).fontWeight(FontWeight.Medium)
        Button('刷新列表').constraintSize({ minHeight: 44 }).padding({ left: 12, right: 12 })
          .fontSize(14).backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
          .onClick(() => { this.readReports(); })
      }.width('100%')
      if (this.historyNote) {
        this.note(this.historyNote)
      } else if (!this.saved.length && !this.busy) {
        this.note('还没有保存过调查报告。查询后可选择用豆包分析。')
      }
      ForEach(this.saved.slice(0, this.showAll ? this.saved.length : 2), (record: DataRecord) => {
        LedgerMenuRow({ title: this.reportDate(text(record, 'generatedAt')) + '  ·  综合调查报告',
          subtitle: enterpriseAge(text(record, 'asOf')), onChoose: () => { this.readReports(text(record, 'id')); } })
      }, (record: DataRecord) => text(record, 'id'))
      if (this.saved.length > 2) {
        Button(this.showAll ? '收起' : '查看全部 ' + this.saved.length + ' 份').constraintSize({ minHeight: 44 })
          .fontSize(14).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
          .onClick(() => { this.showAll = !this.showAll; })
      }
    }.width('100%')
  }

  @Builder
  fieldList(fields: DataRecord[]) {
    ForEach(fields, (pair: DataRecord) => {
      Column({ space: 4 }) {
        Text(text(pair, 'label')).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
        Text(text(pair, 'value')).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary'))
          .copyOption(CopyOptions.LocalDevice).width('100%')
      }.width('100%')
    }, (pair: DataRecord, index: number) => String(index) + ':' + text(pair, 'label') + ':' + text(pair, 'value'))
  }

  @Builder
  riskPanel(groups: RiskGroup[], asOf: string) {
    Column({ space: 12 }) {
      this.reportHeading('合作风险明细')
      Row({ space: 6 }) {
        ForEach(groups, (group: RiskGroup) => {
          Button() {
            Column({ space: 4 }) {
              Text(group.name).fontSize(16).fontWeight(FontWeight.Medium)
                .fontColor(this.selectedCategory === group.name ? $r('app.color.accent') : $r('app.color.text_primary'))
              Text(group.status).fontSize(12).textAlign(TextAlign.Center)
                .fontColor(this.selectedCategory === group.name ? $r('app.color.accent') : $r('app.color.text_secondary'))
            }.width('100%')
          }.type(ButtonType.Normal).borderRadius(14).layoutWeight(1)
            .constraintSize({ minHeight: 64 }).padding({ left: 4, right: 4, top: 10, bottom: 10 })
            .backgroundColor(this.selectedCategory === group.name ? $r('app.color.accent_container') : $r('app.color.surface'))
            .accessibilityText(group.name + '风险，' + group.status)
            .accessibilitySelected(this.selectedCategory === group.name)
            .onClick(() => { this.selectRisk(group); })
        }, (group: RiskGroup) => asOf + ':' + group.name)
      }.width('100%')
      ForEach(groups, (group: RiskGroup) => {
        if (this.selectedCategory === group.name) {
          if (group.hint) {
            this.note(group.hint)
          }
          if (group.sections.length) {
            this.sectionList(group.sections, asOf)
          }
        }
      }, (group: RiskGroup) => asOf + ':items:' + group.name)
    }.width('100%')
  }

  @Builder
  riskEvidencePanel(data: DataRecord, rows: EnterpriseSection[]) {
    this.riskPanel(riskGroups(rows), text(data, 'asOf'))
    this.reportHeading('企业资料与查询摘要')
    this.evidenceSummary(data)
    if (profileRows(rows).length) {
      this.sectionList(profileRows(rows), text(data, 'asOf'))
    }
  }

  @Builder
  sourceSections(data: DataRecord) {
    if (riskEvidence(data)) {
      this.riskEvidencePanel(data, enterpriseSections(data))
    } else {
      if (!text(data, 'scene')) {
        this.note('这份报告未保留查询范围和风险分项，不能据此判断没有风险。')
      }
      this.evidenceSummary(data)
      this.groupedEvidence(enterpriseSections(data), text(data, 'asOf'))
    }
  }

  @Builder
  groupedEvidence(rows: EnterpriseSection[], asOf: string) {
    if (rows.length) {
      if (sectionCategories(rows).length > 1) {
        Row({ space: 4 }) {
          ForEach(sectionCategories(rows), (name: string) => {
            Button(name).constraintSize({ minHeight: 44 }).layoutWeight(name === '企业资料' ? 1.45 : 1)
              .padding({ left: 4, right: 4 }).fontSize(14)
              .fontColor(activeCategory(rows, this.selectedCategory) === name ?
                $r('app.color.accent') : $r('app.color.text_secondary'))
              .backgroundColor(activeCategory(rows, this.selectedCategory) === name ?
                $r('app.color.accent_container') : Color.Transparent)
              .accessibilitySelected(activeCategory(rows, this.selectedCategory) === name)
              .onClick(() => { this.selectedCategory = name; this.expanded = ''; })
          }, (name: string) => asOf + ':' + name)
        }.width('100%')
      }
      ForEach(sectionCategories(rows), (name: string) => {
        if (activeCategory(rows, this.selectedCategory) === name) {
          this.sectionList(categoryRows(rows, name), asOf)
        }
      }, (name: string) => asOf + ':items:' + name)
    }
  }

  @Builder
  sectionList(rows: EnterpriseSection[], asOf: string) {
    Column() {
      ForEach(rows, (section: EnterpriseSection, index: number) => {
        if (index > 0) {
          Divider().margin({ left: 16, right: 16 }).color($r('app.color.input_surface'))
        }
        Column() {
          LedgerMenuRow({ title: section.title, subtitle: sectionSummary(section),
            value: this.expanded === section.title ? '收起' : '',
            onChoose: () => { this.expanded = this.expanded === section.title ? '' : section.title; } })
          if (this.expanded === section.title) {
            Column({ space: 15 }) {
              this.fieldList(section.fields)
              if (!section.fields.length && !section.records.length) {
                this.note('本次查询未提供明细')
              }
              ForEach(section.records, (row: DataRecord[], position: number) => {
                Column({ space: 12 }) {
                  Text('第 ' + (position + 1) + ' 条').fontSize(13).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.accent')).width('100%')
                  this.fieldList(row)
                }.padding(16).borderRadius(14).backgroundColor($r('app.color.input_surface')).width('100%')
              }, (row: DataRecord[], position: number) => String(position))
            }.width('100%').padding({ left: 16, right: 16, bottom: 18, top: 8 })
          }
        }.width('100%')
      }, (section: EnterpriseSection, index: number) => asOf + ':' + index + ':' + section.title)
    }.borderRadius(20).clip(true).backgroundColor($r('app.color.surface')).width('100%')
  }

  @Builder
  analysisGroup(title: string, values: string[]) {
    if (values.length) {
      Column({ space: 15 }) {
        this.reportHeading(title)
        ForEach(values, (line: string, index: number) => {
          Row({ space: 10 }) {
            Text(String(index + 1)).fontSize(14).lineHeight(24).fontColor($r('app.color.accent'))
              .fontWeight(FontWeight.Medium).width(22)
            Text(line).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary'))
              .copyOption(CopyOptions.LocalDevice).layoutWeight(1)
          }.alignItems(VerticalAlign.Top).width('100%')
        }, (line: string, index: number) => String(index) + ':' + line)
      }.padding(20).borderRadius(20).width('100%').backgroundColor($r('app.color.surface'))
    }
  }

  @Builder
  archivePanel() {
    Column({ space: 12 }) {
      Text('已保存  ·  ' + this.reportDate(text(this.archived, 'generatedAt')) + ' 生成')
        .fontSize(13).fontColor($r('app.color.accent')).width('100%')
      Text(text(this.archived, 'name')).fontSize(24).lineHeight(34).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).width('100%')
      this.freshness(text(this.archived, 'asOf'))
    }.width('100%').padding({ top: 8, bottom: 4 })
    Column({ space: 12 }) {
      Text('豆包分析').fontSize(15).fontColor($r('app.color.accent')).fontWeight(FontWeight.Medium).width('100%')
      Text(text(objectRecord(this.archived['analysis']), 'overview')).fontSize(17).lineHeight(28)
        .fontColor($r('app.color.text_primary')).width('100%').copyOption(CopyOptions.LocalDevice)
      this.note('分析由 AI 生成。重要事项请与下方资料逐项核对。')
    }.padding(20).width('100%').borderRadius(20)
      .linearGradient({ angle: 145, colors: [[$r('app.color.accent_container'), 0], [$r('app.color.surface'), 0.92]] })
    this.analysisGroup('重点关注', stringList(objectRecord(this.archived['analysis'])['focus']))
    this.analysisGroup('合作前核对', stringList(objectRecord(this.archived['analysis'])['steps']))
    LedgerHeading({ title: '查询依据', subtitle: '企查查 · 原查询结果' })
    this.sourceSections(objectRecord(this.archived['evidence']))
    this.companies(objectRecord(this.archived['evidence']), false)
  }

  @Builder
  evidenceSummary(data: DataRecord) {
    Column({ space: 12 }) {
      Text(text(data, 'summary')).fontSize(16).lineHeight(25).width('100%').fontColor($r('app.color.text_primary'))
        .copyOption(CopyOptions.LocalDevice)
      if (text(data, 'insured')) {
        LedgerInfoRow({ label: '参保人数', value: text(data, 'insured') })
      }
      if (text(data, 'taxRisk')) {
        LedgerInfoRow({ label: '税务记录', value: text(data, 'taxRisk') })
      }
      if (text(data, 'taxRating')) {
        LedgerInfoRow({ label: '纳税信用', value: text(data, 'taxRating') })
      }
      ForEach(stringList(data['risks']), (risk: string) => {
        Text(risk).fontSize(15).lineHeight(24).fontColor($r('app.color.text_primary'))
          .copyOption(CopyOptions.LocalDevice).width('100%')
      }, (risk: string, index: number) => String(index) + ':' + risk)
      if (stringList(data['missing']).length) {
        this.note('未取得的资料 · ' + stringList(data['missing']).join('、'))
      }
    }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
  }

  @Builder
  results() {
    Column({ space: 12 }) {
      this.reportHeading(this.keyword)
      this.freshness(text(this.report, 'asOf'))
      if (this.report['cached'] === true) {
        LedgerStatus({ label: '复用已查结果' })
      }
      if (this.scene === 'fuzzy') {
        this.note('第 ' + text(this.report, 'pageIndex') + ' 页 · ' +
          (this.report['totalRecords'] === null ? '总数未提供' : '共 ' + text(this.report, 'totalRecords') + ' 家'))
        if (this.report['totalRecords'] === null && this.canContinue()) {
          this.note('本页已满，下一页可能没有更多结果。')
        }
      } else if (!this.contactId && this.report['reportId'] && recordList(this.report['matches']).length > 1) {
        this.note('匹配到多个同名档案，请选择报告要保存的往来方。')
        ForEach(recordList(this.report['matches']), (match: DataRecord) => {
          LedgerMenuRow({ title: text(match, 'name'), subtitle: this.matchLabel(match),
            value: this.selectedContact === text(match, 'id') ? '已选择' : '选择',
            onChoose: () => { this.selectedContact = text(match, 'id'); } })
        }, (match: DataRecord) => text(match, 'id'))
      } else if (!this.recipient()['id'] && (this.report['reportId'] || this.report['matches'])) {
        this.note('请核对往来方登记全称，从对应往来方打开，避免保存到错误的企业。')
      }
      if (this.recipient()['id'] && !this.aiAvailable()) {
        this.note('生成前请核对豆包连接与剩余额度。已查到的资料仍可查看。')
        EnterpriseEntry({ scene: 'settings' })
      }
    }.width('100%')
    this.sourceSections(this.report)
    this.companies(this.report, this.scene === 'fuzzy')
  }

  @Builder
  companies(data: DataRecord, fuzzy: boolean) {
    ForEach(recordList(data['companies']), (row: DataRecord) => {
      Column({ space: 8 }) {
        LedgerInfoRow({ label: text(row, 'status') || '企业名称', value: text(row, 'name') })
        if (fuzzy && text(row, 'businessRegistrationNo')) {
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
        if (fuzzy) {
          LedgerMenuRow({ title: '填入工商查询', subtitle: '只带入全称，不发起查询',
            onChoose: () => { this.selectCompany(row, 'search'); } })
          if (candidateCode(row)) {
            LedgerMenuRow({ title: '填入核验草稿', subtitle: '带入全称和统一社会信用代码',
              onChoose: () => { this.selectCompany(row, 'verify'); } })
          }
        }
      }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
    }, (row: DataRecord, index: number) => text(row, 'name') + ':' + index + ':' + text(data, 'pageIndex') + ':' + text(data, 'asOf'))
  }

  @Builder
  contactPanel() {
    Text(this.keyword).fontSize(24).lineHeight(34).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
    this.historyPanel()
    Column({ space: 12 }) {
      this.reportHeading(this.saved.length ? '更新核查资料' : '企业核查')
      this.note(SCENE_HINTS['report'])
      if (this.available()) {
        Text(this.priceNote()).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
      } else if (!this.busy) {
        EnterpriseEntry({ scene: 'settings' })
      }
    }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface'))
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
      LedgerBackButton({ onBack: () => { this.leave(); } })
      Text(this.settings ? '企业服务与授权' : this.archived['id'] || this.contactId ? '综合调查报告' :
        this.report['summary'] ? '查询结果' : '企业查询').layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: this.settings ? 'settings' : 'contacts' })
      if (!this.archived['id'] && !this.report['summary']) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21)
            .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .accessibilityText('刷新设置').enabled(!this.busy)
          .onClick(() => { this.clearSecrets(); this.restore(); })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.locked && this.visible && this.scope && this.scope === app.scope && app.client.session.isWorkspaceOwner) {
            Scroll(this.scroller) {
              Column({ space: 16 }) {
                if (this.settings) {
                  this.settingsPanel()
                } else if (this.archived['id']) {
                  this.archivePanel()
                } else if (this.report['summary'] && this.scene !== 'fuzzy') {
                  this.results()
                } else if (this.contactId) {
                  this.contactPanel()
                } else {
                  this.queryForm()
                }
              }.padding({ top: this.safeTop + TITLE_BAR_HEIGHT + 12, bottom: 20 }).width('100%')
                .constraintSize({ maxWidth: 760 }).enabled(!this.busy)
            }.layoutWeight(1).width('100%').align(Alignment.Top)
            if (this.busy || this.feedback) {
              Text(this.busy ? this.working || '正在处理…' : this.feedback).fontSize(14).lineHeight(22).width('100%').margin({ bottom: 10 })
                .fontColor(this.failed ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
            }
            if (this.archived['id']) {
              Button(this.contactId ? '历史报告与更新' : '返回企业查询').constraintSize({ minHeight: 48 }).width('100%')
                .backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
                .onClick(() => { this.closeReport(); })
            } else if (this.report['summary'] && this.scene !== 'fuzzy') {
              if (this.recipient()['id'] && !this.generationPending && this.aiAvailable()) {
                Text(this.analysisNotice())
                  .fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
                  .margin({ top: 8, bottom: 10 })
                Button('生成并保存报告').constraintSize({ minHeight: 48 }).width('100%').enabled(!this.busy)
                  .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
                  .onClick(() => { this.generateAnalysis(); })
              } else {
                Button(this.contactId ? '返回已存报告' : '返回查询条件').constraintSize({ minHeight: 48 }).width('100%')
                  .backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent')).enabled(!this.busy)
                  .onClick(() => { this.closeReport(); })
              }
            } else if (!this.settings && this.scene === 'fuzzy' && this.report['summary'] &&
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
        }.width('100%').height('100%').padding({ left: 20, right: 20, bottom: this.safeBottom + 14 })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .titleMode(HdsNavigationTitleMode.MINI).hideBackButton(true)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scroller])
        .backgroundColor(Color.Transparent)
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.30]] })
  }
}
