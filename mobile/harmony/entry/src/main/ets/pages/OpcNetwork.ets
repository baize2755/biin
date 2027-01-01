import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { pitchAccess } from '../core/Studio';
import { PageGuide } from '../components/PageGuide';
import { FinanceSummary } from '../components/FinanceSummary';
import { EnterpriseEntry } from '../components/EnterpriseEntry';
import { router } from '@kit.ArkUI';
import { inviteSite, localInvite, readNetworkDesk, nextOrder, stepHint, stepLabel, orderDue, orderStage,
  deskActions } from '../core/NetworkGuide';
import { util } from '@kit.ArkTS';
import { common } from '@kit.AbilityKit';
import { identityLabel, ENROLL_API, enrollBody } from '../core/NetworkEnrollment';
import { pendingPurchase, finishMembership } from '../services/HuaweiEnrollment';
import { appController as app } from '../services/AppController';
import { Attachment } from '../services/CloudClient';
import { changeDrive, loadDrive, sharedDriveLink } from '../services/DriveService';
import { DataRecord, LedgerError, formatMoney, localDate, text } from '../core/LedgerCore';
import { pickerDate, pickedValue, calendarStart, calendarEnd } from '../core/DateFields';
import { DriveItem } from '../core/Drive';
import { OpcState, actionLabel, amountText, checkedAmount, checkSchedule, closedOrder, lineTotal, newOrderDraft,
  objectRecord, orderStatus, orderSubmission, pendingOrder, recordList, signedDelta, updateRecord } from '../core/Collaboration';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { DrivePicker } from '../components/DrivePicker';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';

interface ConnectionRoute { section: string; }

interface NetworkRoute {
  projectId?: string;
  orderId?: string;
}

const OPC_API = '/ledger/api/opc/';
const FILTERS: string[] = ['全部', '待处理', '履约中', '结算中', '已结束'];
const STAGES: string[] = ['接单', '交付', '验收', '结算'];
const NAVIGATION: string[] = ['协作单', '找伙伴', '我的主页'];
const DISCLOSURE_NAMES: Record<string, string> = {
  'category': '项目类别', 'customer': '客户名称', 'contract': '项目合同额（含税）', 'budget': '制作预算',
  'revenue': '已确认收入', 'cost': '制作投入', 'profit': '项目毛利', 'cash': '银行净收支', 'ar': '应收余额'
};

@Entry
@Component
struct OpcNetwork {
  @StorageLink('locked') @Watch('lockChanged') locked: boolean = true;
  @StorageLink('appVisible') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State network: OpcState | undefined = undefined;
  @State records: DataRecord[] = [];
  @State screen: string = 'dashboard';
  @State tab: string = '协作单';
  @State private recipient: boolean = true;
  @State private composeStep: number = 1;
  @State private expandedActions: boolean = false;
  @State private expandedHistory: boolean = false;
  @State query: string = '';
  @State filter: string = '全部';
  @State projectId: string = '';
  @State partnerCode: string = '';
  @State orderId: string = '';
  @State busy: string = '';
  @State error: string = '';
  @State message: string = '';
  @State invitation: string = '';
  @State private hasInvitation: boolean = false;
  private attemptedDelivery: boolean = false;
  @State issued: string = '';
  @State joinName: string = '';
  @State joinCity: string = '';
  @State draft: DataRecord = {};
  @State lines: DataRecord[] = [];
  @State selectedFiles: DataRecord[] = [];
  @State projectDrafts: DataRecord[] = [];
  @State selection: string = '';
  @State command: string = '';
  @State rowDraft: DataRecord = {};
  @State rowKey: string = '';
  @State reviewed: boolean = false;
  @State private disclosureOpen: boolean = false;
  @State private disclosureFields: DataRecord[] = [];
  @State private disclosureSelected: string[] = [];
  @State private disclosureLoading: boolean = false;
  private disclosureMonth: string = '';
  private disclosureLoad: number = 0;
  private scope: string = '';
  private generation: number = 0;
  private requestId: string = '';
  private reviewedPacket: DataRecord = {};
  private preparedLinks: Map<string, DataRecord> = new Map<string, DataRecord>();
  private dateOpen: boolean = false;
  private managingConnection: boolean = false;
  private body: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    const params = router.getParams() as NetworkRoute;
    this.projectId = typeof params?.projectId === 'string' ? params.projectId : '';
    this.orderId = typeof params?.orderId === 'string' ? params.orderId : '';
    this.records = app.snapshot.records;
    const workspace = this.records.find((row: DataRecord) => text(row, 'kind') === 'settings');
    this.joinName = workspace ? text(workspace, 'workspaceName') || text(workspace, 'name') : '';
    this.load();
  }

  onPageShow(): void {
    if (!this.managingConnection) return;
    this.managingConnection = false;
    if (this.active()) this.load();
  }

  aboutToDisappear(): void {
    this.generation++;
    this.invitation = '';
    this.issued = '';
    this.reviewedPacket = {};
    this.preparedLinks.clear();
    this.resetDisclosure();
  }

  lockChanged(): void {
    if (!this.locked) return;
    this.generation++;
    this.network = undefined;
    this.managingConnection = false;
    this.orderId = '';
    this.partnerCode = '';
    this.query = '';
    this.joinName = '';
    this.joinCity = '';
    this.message = '';
    this.projectDrafts = [];
    this.records = [];
    this.draft = {};
    this.rowDraft = {};
    this.lines = [];
    this.selectedFiles = [];
    this.invitation = '';
    this.issued = '';
    this.reviewedPacket = {};
    this.preparedLinks.clear();
    this.resetDisclosure();
    this.busy = '';
    this.error = '';
    this.scope = '';
  }

  private active(): boolean {
    return !this.locked && !!this.scope && this.scope === app.scope;
  }

  private valid(run: number): boolean { return this.active() && run === this.generation; }

  private heading(): string {
    if (this.screen === 'partner') return '伙伴主页';
    if (this.screen === 'join') return '确认公开资料';
    if (this.screen === 'order') return '协作单详情';
    if (this.screen === 'create') return '发出委托';
    if (this.screen === 'review') return '核对委托';
    if (this.screen === 'profile') return '编辑能力主页';
    if (this.screen === 'service') return '服务与报价';
    if (this.screen === 'portfolio') return '作品信息';
    if (this.screen === 'files') return '选择云盘资料';
    if (this.screen === 'action') return actionLabel(this.command);
    return '协作网络';
  }

  private show(screen: string): void {
    this.screen = screen;
    this.error = '';
    this.message = '';
    this.expandedActions = false;
    this.expandedHistory = false;
    this.reviewed = false;
    try { this.body.scrollEdge(Edge.Top); } catch (_) {}
  }

  onBackPress(): boolean {
    if (this.screen === 'dashboard' && !this.busy) return false;
    this.back();
    return true;
  }

  private async back(): Promise<void> {
    if (this.busy) return;
    if (this.screen === 'dashboard') { router.back(); return; }
    if (this.screen === 'files') { this.show(this.selection); return; }
    if (this.screen === 'review') { this.show('create'); return; }
    if (this.screen === 'service' || this.screen === 'portfolio') { this.show('profile'); return; }
    if (this.screen === 'create' && this.composeStep > 1) {
      this.moveToStep(this.composeStep - 1);
      return;
    }
    if (['create', 'profile', 'action'].includes(this.screen)) {
      if (!await this.confirm('离开当前表单？', '当前填写尚未提交，将返回详情。', '放弃填写')) return;
    }
    if (this.screen === 'create') { this.show('partner'); return; }
    if (this.screen === 'action') { this.show('order'); return; }
    if (this.screen === 'order') {
      this.orderId = '';
    }
    this.show('dashboard');
  }

  private async confirm(title: string, info: string, button: string): Promise<boolean> {
    if (!this.active() || !this.visible) return false;
    const run = this.generation;
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({ title: title, message: info,
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: button, color: $r('app.color.accent') }] });
      return this.valid(run) && this.visible && result.index === 1;
    } catch (_) { return false; }
  }

  private async load(): Promise<void> {
    if (!this.active() || this.busy) return;
    if (app.offline) {
      this.network = undefined;
      this.error = '联网后才能读取当前工作室的协作资料。';
      return;
    }
    const run = ++this.generation;
    this.busy = '正在读取协作网络…';
    this.error = '';
    try {
      const response = await app.client.workspaceGet(OPC_API + 'state');
      if (!this.valid(run)) return;
      const returning = this.network?.connected === false && !this.needsRecovery();
      this.network = readNetworkDesk(response);
      if (this.network.connected && returning) {
        this.tab = '我的主页';
        this.message = '加入成功。先填写服务与报价，再打开「可接单」。';
      }
      if (this.network.connected && text(this.network.me, 'expiresAt')) this.reconcileDelivery();
      this.records = app.snapshot.records;
      this.chooseInbox();
      if (this.screen === 'dashboard' && this.orderId && this.network.connected) {
        if (text(this.order(), 'id')) this.show('order');
        else this.error = '该委托不在当前工作台或已不可访问。';
      }
    } catch (error) {
      if (this.valid(run)) {
        this.network = undefined;
        this.error = (error as Error).message;
      }
    } finally {
      if (this.valid(run)) this.busy = '';
    }
  }

  private async mutate(route: string, payload: DataRecord, success: string, target: string): Promise<void> {
    if (!this.active() || this.busy || app.offline) return;
    const run = ++this.generation;
    this.busy = '正在提交，请稍候…';
    this.error = '';
    this.message = '';
    try {
      const response = await app.client.workspacePost(OPC_API + route, payload);
      if (!this.valid(run)) return;
      this.network = readNetworkDesk(response);
      this.issued = route === 'invite' ? text(response, 'invitation') : '';
      this.show(target);
      if (route === 'join' || route === 'disconnect') {
        this.invitation = '';
        this.orderId = '';
        this.tab = '协作单';
        this.resetList();
      }
      if (route === 'invite') this.tab = '我的主页';
      if (route === 'order') {
        this.orderId = this.myCode() + '-' + this.requestId;
        this.recipient = false;
        this.filter = '全部';
        this.query = '';
        this.tab = '协作单';
        this.reviewedPacket = {};
        if (text(this.order(), 'id')) this.show('order');
      }
      this.message = success;
      try {
        await app.refresh();
        if (this.valid(run)) this.records = app.snapshot.records;
      } catch (_) {
        if (this.valid(run)) this.message = success + '。本机项目列表稍后可刷新。';
      }
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message;
    } finally {
      if (this.valid(run)) this.busy = '';
    }
  }

  private myCode(): string { return this.network ? text(this.network.me, 'code') : ''; }
  private partner(): DataRecord {
    return this.network?.members.find((member: DataRecord) => text(member, 'code') === this.partnerCode) || {};
  }
  private order(): DataRecord {
    return this.network?.orders.find((order: DataRecord) => text(order, 'id') === this.orderId) || {};
  }
  private projects(): DataRecord[] {
    return this.records.filter((row: DataRecord) => text(row, 'kind') === 'project' && text(row, 'status') !== '已归档');
  }
  private projectName(id: string): string {
    const row = this.projects().find((item: DataRecord) => text(item, 'id') === id);
    return row ? text(row, 'code') + ' · ' + text(row, 'name') : '';
  }
  private projectOptions(placeholder: string): SelectOption[] {
    const options: SelectOption[] = [{ value: placeholder }];
    for (const row of this.projects()) options.push({ value: text(row, 'code') + ' · ' + text(row, 'name') });
    return options;
  }
  private counterpart(row: DataRecord): string {
    const received = text(row, 'to') === this.myCode();
    return text(row, received ? 'fromName' : 'toName') || text(row, received ? 'from' : 'to');
  }
  private match(values: string[]): boolean {
    return !this.query.trim() || values.join(' ').toLowerCase().includes(this.query.trim().toLowerCase());
  }
  private shownOrders(received: boolean): DataRecord[] {
    const code = this.myCode();
    return (this.network?.orders || []).filter((row: DataRecord) => {
      const status = text(row, 'status');
      if (text(row, received ? 'to' : 'from') !== code || (this.projectId && text(row, 'projectId') !== this.projectId)) return false;
      if (this.filter === '待处理' && !pendingOrder(row, code)) return false;
      if (this.filter === '履约中' && !['accepted', 'revision', 'delivered'].includes(status)) return false;
      if (this.filter === '结算中' && !['approved', 'paid'].includes(status)) return false;
      if (this.filter === '已结束' && !closedOrder(row)) return false;
      return this.match([text(row, 'title'), text(row, 'id'), this.counterpart(row), this.projectName(text(row, 'projectId'))]);
    });
  }

  private shownPartners(): DataRecord[] {
    return (this.network?.members || []).filter((row: DataRecord) => text(row, 'code') !== this.myCode() &&
      this.match([text(row, 'name'), text(row, 'city'), text(row, 'headline'), text(row, 'code'),
        recordList(row['services']).map((service: DataRecord) => text(service, 'name')).join(' ')]));
  }

  private mayReceive(): boolean {
    return this.network?.capabilities['receive'] !== false;
  }

  private maySend(): boolean {
    return this.network?.connected === true && this.network.capabilities['order'] !== false;
  }

  private pending(): DataRecord[] {
    return (this.network?.orders || []).filter((row: DataRecord) =>
      (!this.projectId || text(row, 'projectId') === this.projectId) && pendingOrder(row, this.myCode()));
  }

  private next(): DataRecord {
    return nextOrder(this.network?.orders || [], this.myCode(), this.projectId) || {};
  }

  private chooseInbox(): void {
    const first = this.next();
    this.recipient = text(first, 'id') ? text(first, 'to') === this.myCode() :
      this.shownOrders(true).length > 0 || !this.shownOrders(false).length;
  }

  private setFilter(filter: string): void {
    this.filter = filter;
    if (!this.shownOrders(this.recipient).length && this.shownOrders(!this.recipient).length) {
      this.recipient = !this.recipient;
    }
  }

  private resetList(): void {
    this.filter = '全部';
    this.query = '';
    this.chooseInbox();
  }

  private nextDetails(): void {
    const row = this.next();
    if (text(row, 'id')) {
      this.resetList();
      this.chooseOrder(text(row, 'id'));
    }
  }

  private allowedActions(): string[] {
    return deskActions(this.order(), this.myCode(), this.mayReceive());
  }

  private primaryAction(): string {
    const row = this.order();
    return pendingOrder(row, this.myCode()) ? this.allowedActions().find((key: string) => key !== 'decline') || '' : '';
  }

  private otherActions(): string[] {
    const primary = this.primaryAction();
    return this.allowedActions().filter((key: string) => key !== primary).concat(this.extraActionIds());
  }

  private selectTab(tab: string): void {
    this.tab = tab;
    this.query = '';
    if (tab === '协作单') this.resetList();
    if (tab === '我的主页' && this.network && text(this.network.me, 'expiresAt')) this.reconcileDelivery();
    this.issued = '';
    this.orderId = '';
    this.show('dashboard');
  }
  private choosePartner(code: string): void { this.partnerCode = code; this.show('partner'); }
  private chooseOrder(id: string): void { this.orderId = id; this.show('order'); }
  private canOrder(): boolean {
    return this.maySend() && this.partner()['available'] === true && recordList(this.partner()['services']).length > 0;
  }
  private startOrder(): void {
    if (!this.canOrder()) return;
    const project = this.projectName(this.projectId) ? this.projectId : '';
    this.composeStep = 1;
    this.draft = newOrderDraft(localDate(), project);
    this.lines = [];
    this.selectedFiles = [];
    this.command = '';
    this.requestId = util.generateRandomUUID();
    this.reviewedPacket = {};
    this.resetDisclosure();
    this.show('create');
  }
  private resetDisclosure(): void {
    this.disclosureLoad++;
    this.disclosureOpen = false;
    this.disclosureFields = [];
    this.disclosureSelected = [];
    this.disclosureLoading = false;
    this.disclosureMonth = '';
  }
  private async loadDisclosure(): Promise<void> {
    const project = text(this.draft, 'projectId');
    if (!project || this.disclosureLoading || !this.active()) return;
    const run = this.generation;
    const load = ++this.disclosureLoad;
    this.disclosureOpen = true;
    this.disclosureLoading = true;
    this.error = '';
    try {
      const reply = await app.client.workspaceGet('/ledger/api/opc/disclosure?projectId=' + encodeURIComponent(project));
      if (this.valid(run) && load === this.disclosureLoad) {
        this.disclosureFields = recordList(reply['fields']);
        this.disclosureMonth = text(reply, 'month');
      }
    } catch (error) {
      if (this.valid(run) && load === this.disclosureLoad) this.error = (error as Error).message;
    } finally {
      if (this.valid(run) && load === this.disclosureLoad) this.disclosureLoading = false;
    }
  }
  private toggleDisclosure(key: string): void {
    this.disclosureSelected = this.disclosureSelected.includes(key) ?
      this.disclosureSelected.filter((item: string) => item !== key) : this.disclosureSelected.concat([key]);
    this.reviewed = false;
  }
  private applyDisclosure(view: DataRecord): void {
    if (!this.disclosureSelected.length) return;
    const details: DataRecord = {};
    let hasAmounts = false;
    for (const key of this.disclosureSelected) {
      const item = this.disclosureFields.find((row: DataRecord) => text(row, 'key') === key);
      if (!item) throw new LedgerError('请读取并核对原授权字段，或取消选择后再提交。');
      details[key] = item['value'];
      if (item['amount'] === true) hasAmounts = true;
    }
    if (hasAmounts) details['month'] = this.disclosureMonth;
    view['fields'] = this.disclosureSelected;
    view['details'] = details;
    view['confirmed'] = true;
  }
  private receivedDetails(): DataRecord {
    return objectRecord(objectRecord(this.order()['projectView'])['details']);
  }
  private setField(key: string, value: Object): void { this.draft = updateRecord(this.draft, key, value); }
  private setRow(key: string, value: Object): void { this.rowDraft = updateRecord(this.rowDraft, key, value); }

  private pickDate(key: string): void {
    if (this.dateOpen || this.busy) return;
    const run = this.generation;
    this.dateOpen = true;
    try {
      this.getUIContext().showDatePickerDialog({
        start: calendarStart(), end: calendarEnd(), selected: pickerDate(text(this.draft, key)), lunar: false, mode: DatePickerMode.DATE,
        onDateAccept: (date: Date) => { if (this.valid(run)) { this.setField(key, pickedValue(date)); this.reviewed = false; } },
        onDidDisappear: () => { this.dateOpen = false; }
      });
    } catch (_) { this.dateOpen = false; this.error = '日期选择器未打开，请重试。'; }
  }
  private quantity(id: string): number {
    const row = this.lines.find((line: DataRecord) => text(line, 'id') === id);
    return row ? Number(row['qty']) : 0;
  }
  private setQuantity(id: string, raw: string): void {
    const quantity = /^\d{1,4}$/.test(raw) ? Number(raw) : 0;
    const next = this.lines.filter((line: DataRecord) => text(line, 'id') !== id);
    if (quantity) {
      const selected: DataRecord = { 'id': id, 'qty': quantity };
      next.push(selected);
    }
    this.lines = next;
  }
  private estimate(): string {
    if (!this.lines.length) return '请选择服务';
    try { return '参考价 ¥ ' + formatMoney(lineTotal(this.partner(), this.lines)); }
    catch (error) { return (error as Error).message; }
  }
  private chooseFiles(returnTo: string): void {
    if (this.busy || !this.active()) return;
    this.selection = returnTo;
    this.show('files');
  }
  private keepFiles(files: Attachment[]): void {
    this.selectedFiles = files.map((file: Attachment): DataRecord => ({ 'id': file.id, 'name': file.name, 'size': file.size }));
    this.show(this.selection);
  }
  private removeSharedFile(url: string): void {
    this.setField('sharedFiles', recordList(this.draft['sharedFiles']).filter((file: DataRecord): boolean => text(file, 'url') !== url));
    this.reviewed = false;
  }
  private async openDrive(): Promise<void> {
    if (!this.active() || this.busy) return;
    const params: NetworkRoute = { projectId: text(this.draft, 'projectId') || this.projectId };
    try { await router.pushUrl({ url: 'pages/Drive', params: params }); }
    catch (_) { this.error = '工作云盘暂未打开，请重试。'; }
  }
  private moveToStep(step: number): void {
    if (this.busy || !this.active() || step < 1 || step > 3) return;
    try {
      if (step > this.composeStep) {
        if (this.composeStep === 1) {
          if (!this.projectName(text(this.draft, 'projectId'))) {
            throw new LedgerError('请先选择本工作室的项目。');
          }
          lineTotal(this.partner(), this.lines);
          const amount = text(this.draft, 'amount').trim();
          if (amount) checkedAmount(amount);
          const negotiated = recordList(this.partner()['services']).some((row: DataRecord) =>
            row['priceCents'] === 0 && this.quantity(text(row, 'id')) > 0);
          if (negotiated && !amount) {
            throw new LedgerError('所选服务包含面议，请填写双方商定的总价。');
          }
        } else {
          orderSubmission(this.draft, this.partner(), this.lines, this.requestId, this.selectedFiles);
        }
      }
      this.composeStep = step;
      this.show('create');
    } catch (error) {
      this.error = (error as Error).message;
      this.body.scrollEdge(Edge.Top);
    }
  }

  private reviewOrder(): void {
    try {
      this.reviewedPacket = orderSubmission(this.draft, this.partner(), this.lines, this.requestId, this.selectedFiles);
      this.applyDisclosure(objectRecord(this.reviewedPacket['projectView']));
      this.show('review');
    } catch (error) { this.error = (error as Error).message; }
  }
  private async sendReviewedOrder(): Promise<void> {
    if (this.screen !== 'review' || !this.reviewed || !this.visible || !this.canOrder() ||
        !this.requestId || text(this.reviewedPacket, 'requestId') !== this.requestId ||
        text(this.reviewedPacket, 'to') !== this.partnerCode) return;
    await this.mutate('order', this.reviewedPacket, '委托已发出', 'dashboard');
  }

  private needsRecovery(): boolean {
    return !!this.network && (this.network.revoked || !!this.network.previousCode);
  }

  private async manageConnection(): Promise<void> {
    if (!this.active() || !this.visible || this.busy || this.managingConnection || this.screen !== 'dashboard') return;
    this.invitation = '';
    this.issued = '';
    this.orderId = '';
    this.message = '';
    this.managingConnection = true;
    const params: ConnectionRoute = { section: 'opc-network' };
    try {
      await router.pushUrl({ url: 'pages/Workbench', params: params });
    } catch (_) {
      this.managingConnection = false;
      if (this.active()) this.error = '未能打开管理连接。请登录当前工作台网页版，进入「协作网络」核对原柏应号。';
    }
  }

  private async startEnrollment(): Promise<void> {
    if (!this.active() || this.busy || this.managingConnection || !this.visible ||
        !this.network || this.network.connected || this.needsRecovery()) return;
    this.invitation = '';
    this.managingConnection = true;
    try { await router.pushUrl({ url: 'pages/NetworkEnrollment' }); }
    catch (_) { this.managingConnection = false; this.error = '未能打开入网页面。'; }
  }

  // If activation reached the server but its response was lost, only the
  // matching, already-joined order may be acknowledged. Never start a purchase.
  private async reconcileDelivery(): Promise<void> {
    if (this.attemptedDelivery || !this.network?.connected || !this.visible || !this.active() || app.offline) return;
    this.attemptedDelivery = true;
    const code = this.myCode();
    const active = (): boolean => this.active() && this.visible && this.network?.connected === true && this.myCode() === code;
    try {
      const result = await app.client.workspacePost(ENROLL_API, enrollBody('catalog', {}));
      const row = objectRecord(result['application']);
      const order = objectRecord(row['order']);
      if (!active() || row['status'] !== 'joined' || order['channel'] !== 'huawei') return;
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const proof = await pendingPurchase(context, order, active);
      if (proof && active()) await finishMembership(context, proof);
    } catch (_) { this.attemptedDelivery = false; }
  }

  private previewInvitation(): void {
    if (!this.active() || !this.visible || this.busy || !this.network || this.network.connected || this.needsRecovery()) return;
    if (!inviteSite(this.invitation)) {
      this.error = '请粘贴含 /#join= 的完整邀请链接，不要只填工作台地址或柏应号。';
      return;
    }
    this.show('join');
  }

  private join(): void {
    if (!this.active() || !this.visible || this.busy || !this.network ||
        this.network.connected || this.needsRecovery()) return;
    if (this.screen !== 'join' || !inviteSite(this.invitation) || !this.joinName.trim()) {
      this.error = '请填写完整邀请和公开名称。';
      return;
    }
    const data: DataRecord = { 'invitation': this.invitation.trim(), 'name': this.joinName.trim(), 'city': this.joinCity.trim() };
    this.mutate('join', data, '已接入协作网络', 'dashboard');
  }
  private async invitePartner(): Promise<void> {
    if (!this.network?.canInvite || this.busy) return;
    if (await this.confirm('生成伙伴邀请？', '邀请可领取一次。仅通过可信方式发给确定的合作方。', '生成邀请')) {
      const body: DataRecord = {};
      await this.mutate('invite', body, '已生成一次性邀请', 'dashboard');
    }
  }
  private async disconnect(): Promise<void> {
    if (this.busy) return;
    if (await this.confirm('解除柏应连接？', '当前设备将失去此柏应号的网络权限。本工作室的项目和账务会保留。', '解除连接')) {
      const body: DataRecord = { 'confirm': true };
      await this.mutate('disconnect', body, '已解除协作连接', 'dashboard');
    }
  }
  private async openPlanner(): Promise<void> {
    if (this.network?.capabilities['order'] === false || this.busy) return;
    const route: NetworkRoute = { projectId: this.projectId };
    try { await router.pushUrl({ url: 'pages/TeamPlanner', params: route }); }
    catch (_) { this.error = '智能组队暂未打开，请重试。'; }
  }
  private canBook(): boolean {
    const order = this.order();
    return ['approved', 'paid', 'settled'].includes(text(order, 'status')) &&
      app.client.session.permissionKey.includes('finance.write') && Number.isSafeInteger(Number(order['amountCents'])) && Number(order['amountCents']) > 0;
  }
  private book(): void {
    if (!this.active() || this.busy || !this.canBook()) return;
    const order = this.order();
    const incoming = text(order, 'to') === this.myCode();
    const seed: DataRecord = { 'scope': this.scope, 'id': this.orderId, 'amountCents': Number(order['amountCents']),
      'incoming': incoming, 'projectId': text(order, 'projectId'), 'title': text(order, 'title'),
      'partnerName': this.counterpart(order), 'partnerCode': text(order, incoming ? 'from' : 'to') };
    AppStorage.setOrCreate('opcEntrySeed', JSON.stringify(seed));
    router.back({ url: 'pages/Index' });
  }

  private openProfile(): void {
    if (!this.network || this.network.capabilities['publish'] === false) return;
    this.draft = updateRecord(this.network.me, 'name', text(this.network.me, 'name'));
    this.show('profile');
  }
  private beginProfileRow(kind: string, id: string): void {
    this.rowKey = id;
    const rows = recordList(this.draft[kind === 'service' ? 'services' : 'portfolio']);
    const item = rows.find((row: DataRecord) => text(row, kind === 'service' ? 'id' : 'url') === id);
    this.rowDraft = item ? updateRecord(item, 'name', text(item, 'name')) : {};
    if (kind === 'service') this.setRow('amount', item ? (Number(item['priceCents']) / 100).toFixed(2) : '');
    this.show(kind);
  }
  private saveProfileRow(): void {
    try {
      const kind = this.screen === 'service' ? 'services' : 'portfolio';
      const key = kind === 'services' ? 'id' : 'url';
      const rows = recordList(this.draft[kind]);
      let row: DataRecord;
      if (kind === 'services') {
        const name = text(this.rowDraft, 'name').trim();
        const group = text(this.rowDraft, 'group').trim();
        const unit = text(this.rowDraft, 'unit').trim();
        if (!name || !group || !unit || name.length > 60 || group.length > 30 || unit.length > 10) {
          throw new LedgerError('请填写服务名称、分类与计价单位。');
        }
        const amount = text(this.rowDraft, 'amount').trim();
        row = { 'id': this.rowKey || util.generateRandomUUID(), 'name': name, 'group': group, 'unit': unit,
          'scope': text(this.rowDraft, 'scope').trim(), 'priceCents': amount ? checkedAmount(amount, true) : 0 };
        const parent = text(this.rowDraft, 'parentId');
        if (parent) {
          if (!text(this.rowDraft, 'tier').trim()) throw new LedgerError('请填写报价档位名称。');
          row['parentId'] = parent;
          row['tier'] = text(this.rowDraft, 'tier').trim();
        }
      } else {
        const title = text(this.rowDraft, 'title').trim();
        const url = text(this.rowDraft, 'url').trim();
        if (!title || title.length > 100 || !this.isPublicLink(url)) throw new LedgerError('请填写作品名称与完整 HTTPS 网址。');
        if (rows.some((item: DataRecord) => text(item, 'url') === url && text(item, 'url') !== this.rowKey)) {
          throw new LedgerError('作品链接已添加。');
        }
        row = { 'title': title, 'url': url, 'cover': text(this.rowDraft, 'cover') };
      }
      const next = rows.filter((item: DataRecord) => text(item, key) !== this.rowKey);
      if ((kind === 'portfolio' && next.length >= 10) || (kind === 'services' && next.length >= 300)) {
        throw new LedgerError('已达到该列表的数量上限。');
      }
      next.push(row);
      this.setField(kind, next);
      this.show('profile');
    } catch (error) { this.error = (error as Error).message; }
  }
  private async removeProfileRow(): Promise<void> {
    const service = this.screen === 'service';
    const kind = service ? 'services' : 'portfolio';
    const key = service ? 'id' : 'url';
    if (!this.rowKey || !await this.confirm('移除此项？', '确认发布修改后，伙伴将不再看到该项目。', '移除')) return;
    const rows = recordList(this.draft[kind]).filter((row: DataRecord) =>
      text(row, key) !== this.rowKey && (!service || text(row, 'parentId') !== this.rowKey));
    this.setField(kind, rows);
    this.show('profile');
  }
  private parentOptions(): SelectOption[] {
    const options: SelectOption[] = [{ value: '独立服务' }];
    for (const row of this.parentServices()) options.push({ value: text(row, 'name') });
    return options;
  }
  private parentServices(): DataRecord[] {
    return recordList(this.draft['services']).filter((row: DataRecord) => !text(row, 'parentId') && text(row, 'id') !== this.rowKey);
  }
  private serviceParentName(): string {
    const row = this.parentServices().find((item: DataRecord) => text(item, 'id') === text(this.rowDraft, 'parentId'));
    return row ? text(row, 'name') : '独立服务';
  }
  private async publishProfile(): Promise<void> {
    if (!text(this.draft, 'name').trim()) { this.error = '请填写工作室公开名称。'; return; }
    if (await this.confirm('发布能力主页？', '伙伴将看到公开名称、联系方式、介绍、报价与作品。只在选择共享档期时提供忙闲信息。', '确认发布')) {
      await this.mutate('profile', this.draft, '能力主页已更新', 'dashboard');
    }
  }
  private isPublicLink(value: string): boolean {
    return value.length <= 1700 && /^https:\/\/[^/?#@\s]+(?:[/?#][^\s]*)?$/i.test(value) && !value.includes('\\');
  }

  private beginAction(action: string): void {
    const order = this.order();
    if (!text(order, 'id') || !this.active() || this.busy ||
        !this.allowedActions().concat(this.extraActionIds()).includes(action)) return;
    const view = objectRecord(order['projectView']);
    this.resetDisclosure();
    this.command = action;
    this.requestId = util.generateRandomUUID();
    this.selectedFiles = [];
    this.preparedLinks.clear();
    this.projectDrafts = [];
    this.draft = { 'title': text(view, 'name') || text(order, 'title'), 'brief': text(view, 'brief'),
      'timeline': !!view['timeline'], 'allowCost': view['allowCost'] === true, 'projectId': text(order, 'projectId'),
      'workStart': text(order, 'workStart') || text(order, 'due'), 'workEnd': text(order, 'workEnd') || text(order, 'due'),
      'due': text(order, 'due'), 'payDue': text(order, 'payDue'), 'kind': 'included', 'note': '', 'amount': '', 'url': '',
      'ref': '', 'shareOriginal': false, 'sharedFiles': recordList(view['files']) };
    if (action === 'pay') {
      const due = Number(order['amountCents']) - Number(order['paidCents'] || 0);
      if (Number.isSafeInteger(due) && due > 0) this.setField('amount', (due / 100).toFixed(2));
    }
    this.show('action');
    if (action === 'share') {
      this.disclosureSelected = Object.keys(objectRecord(view['details'])).filter((key: string) => key !== 'month');
      if (this.disclosureSelected.length) this.loadDisclosure();
    }
  }
  private costTotal(): number {
    return this.projectDrafts.reduce((sum: number, row: DataRecord) => sum + Number(row['amountCents']), 0);
  }
  private addCostLine(): void {
    try {
      const name = text(this.draft, 'costName').trim();
      const vendor = text(this.draft, 'costVendor').trim();
      if (!name || name.length > 90 || vendor.length > 80 || this.projectDrafts.length >= 80) {
        throw new LedgerError('请填写费用事项，可录入最多 80 条明细。');
      }
      const item: DataRecord = { 'name': name, 'vendor': vendor, 'amountCents': checkedAmount(text(this.draft, 'costAmount')) };
      this.projectDrafts = this.projectDrafts.concat([item]);
      this.setField('costName', '');
      this.setField('costVendor', '');
      this.setField('costAmount', '');
      this.error = '';
      this.reviewed = false;
    } catch (error) { this.error = (error as Error).message; }
  }
  private async readCost(ai: boolean): Promise<void> {
    const file = this.selectedFiles[0];
    if (!file || this.busy) return;
    if (ai && !await this.confirm('用豆包读取报价？', '只发送当前选择的报价原件用于理解费用行，结果需核对后提交。', '确认识别')) return;
    if (!this.active() || this.busy) return;
    const order = this.order();
    const run = this.generation;
    this.busy = ai ? '正在识别报价…' : '正在读取报价…';
    this.error = '';
    try {
      const data: DataRecord = { 'id': this.orderId, 'version': Number(order['version']), 'projectId': text(order, 'projectId'),
        'fileId': text(file, 'id'), 'ai': ai, 'consent': ai };
      const preview = await app.client.workspacePost(OPC_API + 'costPreview', data);
      if (!this.valid(run)) return;
      const rows = recordList(preview['rows']);
      if (rows.length === 0) throw new LedgerError('未取得报价明细，请改用手工录入。');
      this.projectDrafts = this.projectDrafts.concat(rows).slice(0, 80);
      this.message = '已加入识别结果，请逐条核对费用名称、金额与供应商。';
      this.reviewed = false;
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message;
    } finally {
      if (this.valid(run)) this.busy = '';
    }
  }
  private actionBody(): DataRecord {
    const order = this.order();
    const action = this.command;
    const body: DataRecord = { 'id': this.orderId, 'version': Number(order['version']), 'requestId': this.requestId, 'action': action };
    const note = text(this.draft, 'note').trim();
    if (['quote', 'propose', 'revise', 'costReject'].includes(action) && !note) throw new LedgerError('请填写说明。');
    if (['quote', 'propose', 'deliver', 'revise', 'costReject'].includes(action)) body['note'] = note;
    if (action === 'quote' || action === 'pay') body['amountCents'] = checkedAmount(text(this.draft, 'amount'));
    if (action === 'pay') {
      if (!text(this.draft, 'ref').trim()) throw new LedgerError('请填写实际付款凭证号。');
      body['ref'] = text(this.draft, 'ref').trim();
      if (Number(body['amountCents']) > Number(order['amountCents']) - Number(order['paidCents'] || 0)) {
        throw new LedgerError('本次付款超过剩余未付金额。');
      }
    }
    if (action === 'propose') {
      checkSchedule(this.draft);
      body['deltaCents'] = signedDelta(text(this.draft, 'amount') || '0');
      body['workStart'] = text(this.draft, 'workStart');
      body['workEnd'] = text(this.draft, 'workEnd');
      body['due'] = text(this.draft, 'due');
      body['payDue'] = text(this.draft, 'payDue');
    }
    if (action === 'deliver' && this.selectedFiles.length === 0) {
      if (!this.isPublicLink(text(this.draft, 'url').trim())) throw new LedgerError('请填写实际交付文件的 HTTPS 地址。');
      body['url'] = text(this.draft, 'url').trim();
    }
    if (action === 'costPermission') body['allowCost'] = this.draft['allowCost'] === true;
    if (action === 'costApprove') body['totalCents'] = Number(objectRecord(order['pendingCost'])['totalCents']);
    if (action === 'bind') body['projectId'] = text(this.draft, 'projectId');
    if (action === 'share') {
      const name = text(this.draft, 'title').trim();
      if (!name) throw new LedgerError('请填写项目对外名称。');
      const kept = recordList(this.draft['sharedFiles']);
      if (kept.length + this.selectedFiles.length > 12) throw new LedgerError('一份项目资料最多包含 12 个附件。');
      const view: DataRecord = { 'name': name, 'brief': text(this.draft, 'brief').trim(),
        'files': kept, 'allowCost': this.draft['allowCost'] === true };
      if (this.draft['timeline'] !== true) view['timeline'] = JSON.parse('null') as Object;
      this.applyDisclosure(view);
      body['projectView'] = view;
    }
    if (action === 'costSubmit') {
      if (!this.projectDrafts.length) throw new LedgerError('请添加实际费用明细。');
      body['rows'] = this.projectDrafts;
      body['totalCents'] = this.costTotal();
      body['mode'] = text(this.draft, 'kind');
      body['confirmed'] = true;
      body['note'] = note;
      body['shareOriginal'] = this.draft['shareOriginal'] === true;
      if (body['shareOriginal'] === true) {
        if (!this.selectedFiles.length) throw new LedgerError('请重新选择需要外发的报价原件。');
        body['fileId'] = text(this.selectedFiles[0], 'id');
      }
      body['projectId'] = text(order, 'projectId');
    }
    return body;
  }
  private async actionLinks(run: number): Promise<DataRecord[]> {
    const client = app.client;
    const drive = await loadDrive(client);
    if (!this.valid(run) || client !== app.client) throw new LedgerError('工作室已切换。');
    for (const selected of this.selectedFiles) {
      const id = text(selected, 'id');
      const file = drive.files.find((item: DriveItem): boolean => item.id === id);
      if (!file || file.internal || file.trash || file.name !== text(selected, 'name') || file.size !== Number(selected['size'])) {
        throw new LedgerError('所选资料已变更或仅限内部，请重新选择。');
      }
    }
    const links: DataRecord[] = [];
    for (const file of this.selectedFiles) {
      if (!this.valid(run) || client !== app.client) throw new LedgerError('工作室已切换。');
      const id = text(file, 'id');
      let link = this.preparedLinks.get(id);
      if (!link || Date.parse(text(link, 'expiresAt')) <= Date.now()) {
        const reply = await changeDrive(client, 'share', { 'id': id, 'days': 30 });
        if (!this.valid(run) || client !== app.client) throw new LedgerError('工作室已切换。');
        const expiresAt = text(reply, 'expiresAt');
        if (!Number.isFinite(Date.parse(expiresAt))) throw new LedgerError('云盘未返回有效期。');
        link = { 'name': text(file, 'name'), 'url': sharedDriveLink(reply, client.origin), 'expiresAt': expiresAt };
        this.preparedLinks.set(id, link);
      }
      links.push(link);
    }
    return links;
  }
  private async submitAction(): Promise<void> {
    if (this.busy || !this.reviewed || !this.active() || app.offline) return;
    const run = this.generation;
    try {
      const body = this.actionBody();
      const label = actionLabel(this.command);
      const route = this.command === 'bind' ? 'bind' : this.command === 'costSubmit' ? 'cost' : 'action';
      if (this.selectedFiles.length && ['share', 'deliver'].includes(this.command)) {
        this.busy = '正在生成已确认的云盘链接…';
        let links: DataRecord[] = [];
        try { links = await this.actionLinks(run); }
        finally { if (this.valid(run)) this.busy = ''; }
        if (!this.valid(run)) return;
        if (this.command === 'deliver') {
          body['url'] = text(links[0], 'url');
          if (!text(body, 'note')) body['note'] = text(links[0], 'name') + ' · 云盘链接有效至 ' + text(links[0], 'expiresAt').slice(0, 10);
        } else {
          const view = objectRecord(body['projectView']);
          view['files'] = recordList(view['files']).concat(links);
        }
      }
      await this.mutate(route, body, '已记录 · ' + label, 'order');
    } catch (error) { if (this.valid(run)) this.error = (error as Error).message; }
  }
  private extraActionIds(): string[] {
    const order = this.order();
    if (!text(order, 'id')) return [];
    const receiver = text(order, 'to') === this.myCode();
    const buyer = text(order, 'from') === this.myCode();
    const ids: string[] = [];
    const view = objectRecord(order['projectView']);
    if (receiver && !closedOrder(order)) ids.push('bind');
    if (receiver && ['accepted', 'revision', 'delivered'].includes(text(order, 'status')) && !order['change'] &&
        !order['pendingCost'] && view['allowCost'] === true && text(order, 'projectId')) ids.push('costSubmit');
    if (buyer && !closedOrder(order) && text(order, 'projectId')) {
      ids.push('share');
      if (order['projectView']) {
        ids.push('unshare');
        if (!order['change'] && ['invited', 'accepted', 'revision', 'delivered'].includes(text(order, 'status'))) ids.push('costPermission');
      }
    }
    return ids;
  }

  @Builder
  primary(label: string, allowed: () => boolean, choose: () => void) {
    Button(this.busy || label).width('100%').constraintSize({ minHeight: 50 }).fontSize(16)
      .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
      .enabled(allowed() && !this.busy).onClick(() => {
        if (this.active() && this.visible && !this.busy && allowed()) choose();
      })
  }

  @Builder
  secondary(label: string, choose: () => void) {
    Button(label).width('100%').constraintSize({ minHeight: 44 }).backgroundColor($r('app.color.accent_container'))
      .fontColor($r('app.color.accent')).enabled(!this.busy).onClick(choose)
  }

  @Builder
  option(label: string, checked: () => boolean, choose: () => void) {
    Button() {
      Row({ space: 12 }) {
        Text(checked() ? '已选' : '选择').fontSize(12).fontColor(checked() ? $r('app.color.accent') : $r('app.color.text_secondary'))
        Text(label).fontSize(15).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start)
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').padding(12).constraintSize({ minHeight: 46 })
      .backgroundColor(checked() ? $r('app.color.accent_container') : $r('app.color.input_surface'))
      .enabled(!this.busy).onClick(choose).accessibilityText(label).accessibilitySelected(checked())
  }

  @Builder
  note(value: string) {
    Text(value).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  projectPicker(label: string, field: string) {
    Column({ space: 8 }) {
      this.note(label)
      Select(this.projectOptions('选择项目')).value(this.projectName(text(this.draft, field)) || '选择项目')
        .width('100%').height(52).onSelect((index: number) => {
          const project = this.projects()[index - 1];
          const projectId = project ? text(project, 'id') : '';
          if (projectId === text(this.draft, field)) return;
          this.setField(field, projectId);
          this.reviewed = false;
          if (this.screen === 'create') {
            this.resetDisclosure();
            this.selectedFiles = [];
            this.reviewedPacket = {};
          }
        })
    }.width('100%')
  }

  @Builder
  scheduleFields() {
    FormDate({ label: '开工日期', value: text(this.draft, 'workStart'), onPick: () => { this.pickDate('workStart'); } })
    FormDate({ label: '完工日期', value: text(this.draft, 'workEnd'), onPick: () => { this.pickDate('workEnd'); } })
    FormDate({ label: '最晚交付', value: text(this.draft, 'due'), onPick: () => { this.pickDate('due'); } })
    FormDate({ label: '约定付款日', value: text(this.draft, 'payDue'), onPick: () => { this.pickDate('payDue'); } })
  }

  @Builder
  shareFields() {
    FormField({ label: '对外项目名称（选填）', value: text(this.draft, this.screen === 'action' ? 'title' : 'publicName'),
      placeholder: '默认使用委托名称', onValueChange: (value: string) => {
        this.setField(this.screen === 'action' ? 'title' : 'publicName', value); this.reviewed = false;
      } })
    FormNote({ label: '给伙伴看的项目简介（选填）', value: text(this.draft, 'brief'), maxLength: 800,
      placeholder: '只填写对方需要知道的背景', onValueChange: (value: string) => { this.setField('brief', value); this.reviewed = false; } })
    this.option('共享项目制作阶段与日期', (): boolean => this.draft['timeline'] === true, () => {
      this.setField('timeline', this.draft['timeline'] !== true); this.reviewed = false;
    })
    this.option('允许对方提交制作成本报价', (): boolean => this.draft['allowCost'] === true, () => {
      this.setField('allowCost', this.draft['allowCost'] !== true); this.reviewed = false;
    })
    this.note('勾选阶段与日期后，对方可接收更新。日历标题、客户联系人和财务信息不随本次默认共享。')
    if (text(this.draft, 'projectId')) {
      this.secondary(this.disclosureOpen ? '刷新可选的客户与财务字段' : '选择额外共享字段', () => { this.loadDisclosure(); })
      if (this.disclosureOpen) {
        if (this.disclosureLoading) { this.note('正在读取项目披露预览…') }
        ForEach(this.disclosureFields, (field: DataRecord) => {
          this.option(text(field, 'label') + ' · ' + (field['amount'] === true ? amountText(field['value']) : text(field, 'value')),
            (): boolean => this.disclosureSelected.includes(text(field, 'key')), () => { this.toggleDisclosure(text(field, 'key')); })
        }, (field: DataRecord) => text(field, 'key'))
        if (this.disclosureSelected.length) {
          this.secondary('清除额外共享授权', () => { this.disclosureSelected = []; this.reviewed = false; })
        }
      }
    }
  }

  @Builder
  stageBar(labels: string[], current: () => number) {
    Row({ space: 6 }) {
      ForEach(labels, (label: string, index: number) => {
        Column({ space: 8 }) {
          Row().width('100%').height(3).borderRadius(2)
            .backgroundColor(index < current() ? $r('app.color.accent') : $r('app.color.contract_line'))
          Text(label).width('100%').textAlign(TextAlign.Center).maxLines(1).minFontSize('12vp').maxFontSize(14)
            .fontWeight(index + 1 === current() ? FontWeight.Bold : FontWeight.Normal)
            .fontColor(index + 1 === current() ? $r('app.color.accent') : $r('app.color.text_secondary'))
            .accessibilityText('第' + (index + 1) + '步，' + label + (index + 1 === current() ? '，当前步骤' : ''))
        }.layoutWeight(1)
      }, (label: string) => label)
    }.width('100%').margin({ bottom: 8 })
  }

  @Builder
  sectionTitle(value: string) {
    Text(value).fontSize(18).fontWeight(FontWeight.Medium)
      .fontColor($r('app.color.text_primary')).width('100%').margin({ top: 12 })
  }

  @Builder
  benefit(symbol: Resource, title: string, detail: string) {
    Row({ space: 14 }) {
      SymbolGlyph(symbol).fontSize(22).fontColor([$r('app.color.accent')]).accessibilityLevel('no').margin({ top: 2 })
      Column({ space: 4 }) {
        Text(title).width('100%').fontWeight(FontWeight.Medium).fontSize(17).fontColor($r('app.color.text_primary'))
        Text(detail).width('100%').fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary'))
      }.layoutWeight(1)
    }.width('100%').alignItems(VerticalAlign.Top)
  }

  @Builder
  disconnected() {
    if (this.screen !== 'join' && !this.hasInvitation) {
      Row({ space: 8 }) {
        Column({ space: 8 }) {
          Text('把好手艺，带进下一个片场').width('100%').fontSize(24).lineHeight(33)
            .fontColor($r('app.color.text_primary')).fontWeight(FontWeight.Bold)
          Text('影视广告人的协作网络').width('100%').fontSize(14).fontColor($r('app.color.text_secondary'))
        }.layoutWeight(1)
        Image($r('app.media.biin_links')).width('33%').aspectRatio(1).objectFit(ImageFit.Contain).accessibilityLevel('no')
      }.width('100%').padding({ top: 8, bottom: 12 })
      Column({ space: 18 }) {
        this.benefit($r('sys.symbol.person_square_fill'), '展示你的专长', '把摄影、剪辑或调色作品放上名片，标明报价和档期。')
        this.benefit($r('sys.symbol.person_2'), '找人搭组，也能接单', '看作品选伙伴，约定交付时间和费用，双方确认再开工。')
        this.benefit($r('sys.symbol.checkmark_shield'), '只分享这次合作', '客户和账本留在自己的服务器。选定的资料才会发给伙伴。')
      }.width('100%').padding(20).borderRadius(22).backgroundColor($r('app.color.surface')).margin({ bottom: 8 })
      this.primary('查看方案与入网进度', (): boolean => true, () => { this.startEnrollment(); })
      this.secondary('我有邀请链接', () => { this.hasInvitation = true; })
    } else if (this.screen !== 'join') {
      this.stageBar(['核对邀请', '确认资料'], (): number => 1)
      Column({ space: 10 }) {
        Text('加入协作网络')
          .fontSize(23).fontWeight(FontWeight.Bold).fontColor($r('app.color.text_primary')).width('100%')
        this.note('请向运营方索取本工作室的一次性邀请链接。加入后可以查看伙伴报价、发出委托和接单。')
      }.width('100%').margin({ bottom: 8 })
      FormField({ label: '邀请链接', value: this.invitation, placeholder: '粘贴完整邀请', inputType: InputType.Password,
        onValueChange: (value: string) => { this.invitation = value; this.error = ''; } })
      this.primary('下一步，核对接入地址', (): boolean => !!this.invitation.trim(), () => { this.previewInvitation(); })
      this.note('此步只在本机检查格式。不要把邀请转发给其他工作室。')
      this.secondary('返回入网介绍', () => { this.invitation = ''; this.error = ''; this.hasInvitation = false; })
    } else {
      this.stageBar(['核对邀请', '确认资料'], (): number => 2)
      Column({ space: 6 }) {
        Text('将连接到').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
        Text(inviteSite(this.invitation)).fontSize(17).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%')
        if (localInvite(inviteSite(this.invitation))) {
          Text('这是本机地址。跨服务器接入请返回，向运营方索取公网 HTTPS 邀请。')
            .width('100%').fontSize(14).fontColor($r('app.color.warning_text'))
        } else {
          this.note('请先向邀请人核实这个地址。填错了可返回修改。')
        }
      }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.surface')).margin({ bottom: 10 })
      FormField({ label: '工作室公开名称', value: this.joinName, placeholder: '填写伙伴能认出的工作室名称',
        onValueChange: (value: string) => { this.joinName = value; } })
      FormField({ label: '城市（选填）', value: this.joinCity,
        onValueChange: (value: string) => { this.joinCity = value; } })
      this.note('加入后，伙伴可见公开名称、城市和柏应号。客户与账本保留在你的工作台。')
      this.primary('确认加入', (): boolean => !!this.joinName.trim() && !!inviteSite(this.invitation), () => { this.join(); })
    }
  }

  private showDashboardBar(): boolean {
    return this.screen === 'dashboard' && this.network?.connected === true && !this.needsRecovery();
  }

  @Builder
  dashboardBar() {
    Column({ space: 6 }) {
      if (this.network) {
        Row({ space: 10 }) {
          SymbolGlyph($r('sys.symbol.link')).fontSize(17).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          Text(text(this.network.me, 'name') || '已连接').fontSize(14).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).layoutWeight(1).maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text('柏应号 ' + this.myCode()).fontSize(13).fontColor($r('app.color.text_secondary'))
        }.width('100%').margin({ bottom: 4 })
      }
      Row() {
        ForEach(NAVIGATION, (item: string) => {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Column({ space: 9 }) {
              Text(item).width('100%').textAlign(TextAlign.Center).maxLines(1).minFontSize('13vp').maxFontSize(16)
                .fontWeight(this.tab === item ? FontWeight.Bold : FontWeight.Normal)
                .fontColor(this.tab === item ? $r('app.color.accent') : $r('app.color.text_secondary'))
              Row().width(24).height(3).borderRadius(2)
                .backgroundColor(this.tab === item ? $r('app.color.accent') : Color.Transparent)
            }.width('100%')
          }.layoutWeight(1).constraintSize({ minHeight: 48 }).padding({ top: 10, bottom: 5, left: 0, right: 0 })
            .backgroundColor(Color.Transparent).accessibilityText(item).accessibilitySelected(this.tab === item)
            .enabled(!this.busy).onClick(() => { this.selectTab(item); })
        }, (item: string) => item)
      }.width('100%')
    }.width('100%').constraintSize({ maxWidth: 760 })
      .padding({ top: this.safeTop + TITLE_BAR_HEIGHT + 8, left: 20, right: 20, bottom: 6 })
  }

  @Builder
  dashboard() {
    if (!this.network && this.busy) {
      Column({ space: 14 }) {
        LoadingProgress().width(38).height(38)
        this.note(this.busy)
      }.padding(28)
    } else if (!this.network) {
      LedgerEmpty({ title: '暂时无法打开协作', subtitle: '请确认网络和当前工作室管理权限。' })
      this.primary('重新连接', (): boolean => true, () => { this.load(); })
      this.secondary('管理连接', () => { this.manageConnection(); })
      this.note('中台已解除接入？进入管理连接，核对原柏应号后选择「恢复原号」。')
    } else if (this.needsRecovery()) {
      Column({ space: 10 }) {
        Text('接回原来的柏应号').width('100%').fontSize(21).fontWeight(FontWeight.Bold)
          .fontColor($r('app.color.text_primary'))
        if (this.network.previousCode) {
          LedgerInfoRow({ label: '原柏应号', value: this.network.previousCode })
        }
        this.note('请让运营方为原号码签发恢复邀请，再进入「管理连接」选择「恢复原号」。普通邀请不能接回原有协作单。')
      }.width('100%').padding(18).backgroundColor($r('app.color.input_surface')).borderRadius(20)
      this.primary('管理连接', (): boolean => true, () => { this.manageConnection(); })
      this.note('确需换号时，在管理页选择「更换连接」。')
    } else if (!this.network.connected) {
      this.disconnected()
    } else {
      if (this.tab === '协作单') { this.orders() }
      if (this.tab === '找伙伴') { this.partners() }
      if (this.tab === '我的主页') { this.myProfile() }
    }
  }

  @Builder
  focusOrder() {
    Column({ space: 12 }) {
      if (text(this.next(), 'id')) {
        Row({ space: 8 }) {
          Text('待我处理 · ' + this.pending().length + ' 单').fontSize(14).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.accent')).layoutWeight(1)
          if (orderDue(this.next())) {
            Text((['approved', 'paid'].includes(text(this.next(), 'status')) ? '付款 ' : '交付 ') + orderDue(this.next()))
              .fontSize(13).fontColor($r('app.color.text_secondary'))
          }
        }.width('100%')
        Column({ space: 6 }) {
          Text(text(this.next(), 'title') || '未命名委托').fontSize(20).fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.text_primary')).width('100%').maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text((text(this.next(), 'to') === this.myCode() ? '收到 · ' : '发出 · ') + this.counterpart(this.next()))
            .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        }.width('100%')
        Button() {
          Row({ space: 8 }) {
            Text(stepLabel(this.next(), this.myCode(), this.mayReceive())).fontSize(15).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.contract_on_action')).layoutWeight(1).textAlign(TextAlign.Start)
            Text('查看').fontSize(14).fontColor($r('app.color.contract_on_action'))
            SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14)
              .fontColor([$r('app.color.contract_on_action')]).accessibilityLevel('no')
          }.width('100%')
        }.width('100%').constraintSize({ minHeight: 48 }).padding({ left: 18, right: 16 })
          .backgroundColor($r('app.color.contract_action')).enabled(!this.busy)
          .accessibilityText('查看委托，' + stepLabel(this.next(), this.myCode(), this.mayReceive()))
          .onClick(() => { this.nextDetails(); })
      } else {
        Text(this.network?.orders.length ? '暂无需要你处理的委托' : '从第一份协作开始')
          .fontSize(19).fontWeight(FontWeight.Bold).fontColor($r('app.color.text_primary')).width('100%')
        if (this.maySend()) {
          this.note('选一位合作伙伴，查看档期与报价，再填写委托。提交前还有一次核对。')
          this.primary('找伙伴发委托', (): boolean => this.maySend(), () => { this.selectTab('找伙伴'); })
        } else {
          this.note(this.network?.capabilities['publish'] === false ? '当前工作室不能发出委托。可查看伙伴和已有协作记录。' :
            '在我的主页维护服务、报价和接单状态，让伙伴知道你能提供什么。')
          this.secondary('查看我的主页', () => { this.selectTab('我的主页'); })
        }
      }
    }.width('100%').padding(18).borderRadius(22).backgroundColor($r('app.color.surface'))
  }

  @Builder
  shortcut(icon: Resource, label: string, choose: () => void) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Column({ space: 8 }) {
        SymbolGlyph(icon).fontSize(22).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
        Text(label).minFontSize(11).maxFontSize(14).maxLines(1).fontWeight(FontWeight.Medium).textAlign(TextAlign.Center)
          .fontColor($r('app.color.text_primary')).width('100%')
      }.width('100%')
    }.layoutWeight(1).constraintSize({ minHeight: 64 }).padding({ top: 10, bottom: 10, left: 2, right: 2 })
      .backgroundColor(Color.Transparent).accessibilityText(label).enabled(!this.busy).onClick(choose)
  }

  @Builder
  tools() {
    Row({ space: 8 }) {
      if (this.maySend()) {
        this.shortcut($r('sys.symbol.calendar'), '智能组队', () => { this.openPlanner(); })
      }
      if (pitchAccess(app.client.session.permissionKey)) {
        this.shortcut($r('sys.symbol.folder'), '线索协作', () => {
          this.getUIContext().getRouter().pushUrl({ url: 'pages/Pitches' }).catch(() => { this.error = '线索协作暂未打开。'; });
        })
      }
      this.shortcut($r('sys.symbol.person_2'), '项目合伙', () => {
        this.getUIContext().getRouter().pushUrl({ url: 'pages/Partnerships' }).catch(() => {
          this.error = '项目合伙暂未打开，请稍后重试。';
        });
      })
      this.shortcut($r('sys.symbol.calculator_1'), '资金与收益', () => {
        this.getUIContext().getRouter().pushUrl({ url: 'pages/JointFinance' }).catch(() => {
          this.error = '资金与收益暂未打开，请稍后重试。';
        });
      })
    }.width('100%')
  }

  @Builder
  filters() {
    Menu() {
      ForEach(FILTERS, (item: string) => {
        MenuItem({ content: item }).selected(this.filter === item).onClick(() => { this.setFilter(item); })
      }, (item: string) => item)
    }
  }

  @Builder
  directionTab(received: boolean) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Text((received ? '收到 ' : '发出 ') + this.shownOrders(received).length)
        .width('100%').textAlign(TextAlign.Center).maxLines(1).minFontSize('12vp').maxFontSize(15)
        .fontWeight(this.recipient === received ? FontWeight.Bold : FontWeight.Normal)
        .fontColor(this.recipient === received ? $r('app.color.accent') : $r('app.color.text_secondary'))
    }.layoutWeight(1).constraintSize({ minHeight: 44 }).padding(4).borderRadius(14)
      .backgroundColor(this.recipient === received ? $r('app.color.surface') : Color.Transparent)
      .accessibilityText((received ? '收到的委托 ' : '发出的委托 ') + this.shownOrders(received).length + ' 单')
      .accessibilitySelected(this.recipient === received).onClick(() => { this.recipient = received; })
  }

  @Builder
  searchBox(placeholder: string) {
    Search({ value: this.query, placeholder: placeholder }).width('100%').height(48)
      .textFont({ size: 15 }).fontColor($r('app.color.text_primary')).placeholderColor($r('app.color.text_secondary'))
      .backgroundColor($r('app.color.surface')).border({ width: 1, color: $r('app.color.contract_line'), radius: 24 })
      .onChange((value: string) => { this.query = value; })
  }

  @Builder
  orders() {
    if (this.projectId) {
      Row({ space: 8 }) {
        Text(this.projectName(this.projectId) || '仅显示已选项目').fontSize(14)
          .fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button('显示全部').constraintSize({ minHeight: 44 }).fontSize(14).backgroundColor(Color.Transparent)
          .fontColor($r('app.color.accent')).onClick(() => { this.projectId = ''; this.resetList(); })
      }.width('100%')
    }
    this.focusOrder()
    if (this.network?.orders.length) {
      Divider().color($r('app.color.contract_line'))
      Row({ space: 8 }) {
        Text('委托记录').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            Text(this.filter).fontSize(14).fontColor($r('app.color.accent'))
            SymbolGlyph($r('sys.symbol.funnel')).fontSize(16).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          }
        }.constraintSize({ minHeight: 44 }).padding({ left: 8, right: 4 }).backgroundColor(Color.Transparent)
          .accessibilityText('筛选委托状态，当前' + this.filter).bindMenu(this.filters)
      }.width('100%')
      this.searchBox('搜索委托、项目或合作方')
      Row() {
        this.directionTab(true)
        this.directionTab(false)
      }.margin({ top: 4 }).padding(3).borderRadius(17).width('100%').backgroundColor($r('app.color.input_surface'))
      if (!this.shownOrders(this.recipient).length) {
        this.note(this.query.trim() || this.filter !== '全部' ? '没有符合条件的委托。可切换收发方向或清除筛选。' :
          this.recipient ? '暂无收到的委托。' : '暂无发出的委托。')
        if (this.query.trim() || this.filter !== '全部') {
          this.secondary('清除筛选', () => { this.resetList(); })
        }
      } else {
        Column() {
          ForEach(this.shownOrders(this.recipient), (row: DataRecord, index: number) => {
            if (index > 0) { Divider().color($r('app.color.contract_line')) }
            this.orderRow(row)
          }, (row: DataRecord, index: number) => text(row, 'id') + ':' + text(row, 'version') + ':' + index)
        }.width('100%').padding({ left: 16, right: 16 }).borderRadius(20).backgroundColor($r('app.color.surface'))
      }
    }
  }

  @Builder
  orderRow(row: DataRecord) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Row({ space: 10 }) {
        Column({ space: 7 }) {
          Text(text(row, 'title') || '未命名委托').width('100%').fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).textAlign(TextAlign.Start)
          Text(this.counterpart(row) + ' · ' + stepLabel(row, this.myCode(), this.mayReceive())).fontSize(13)
            .fontColor(pendingOrder(row, this.myCode()) ? $r('app.color.accent') : $r('app.color.text_secondary'))
            .width('100%').textAlign(TextAlign.Start)
          Text(amountText(row['amountCents'])).width('100%').maxLines(1).minFontSize('13vp').maxFontSize(16)
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).textAlign(TextAlign.Start)
        }.layoutWeight(1)
        SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(15).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
      }.width('100%')
    }.width('100%').padding({ top: 16, bottom: 16, left: 0, right: 0 })
      .backgroundColor(Color.Transparent).enabled(!this.busy).onClick(() => { this.chooseOrder(text(row, 'id')); })
  }

  @Builder
  partners() {
    this.searchBox('搜索柏应号、城市、名称或服务')
    this.note(this.maySend() ? '点开工作室查看服务、报价和档期，再选择要委托的内容。' : '点开工作室查看公开服务、报价与档期。')
    if (!this.shownPartners().length) {
      LedgerEmpty({ title: this.query ? '没有匹配的伙伴' : '还没有其他伙伴', subtitle: this.query ?
        '换一个名称或城市试试。' : '对方加入同一协作网络后会出现在这里。' })
    } else {
      Column() {
        ForEach(this.shownPartners(), (row: DataRecord, index: number) => {
          if (index > 0) { Divider().color($r('app.color.contract_line')) }
          LedgerMenuRow({ title: text(row, 'name'),
            subtitle: [identityLabel(text(row, 'identityType')), text(row, 'code'), text(row, 'city'), text(row, 'headline')].filter((value: string) => !!value).join(' · '),
            value: row['available'] === true ? '可接单' : '暂停接单', onChoose: () => { this.choosePartner(text(row, 'code')); } })
        }, (row: DataRecord, index: number) => text(row, 'code') + ':' + text(row, 'version') + ':' + index)
      }.width('100%').borderRadius(20).clip(true)
    }
    if (this.network?.canInvite) { this.secondary('邀请新伙伴', () => { this.invitePartner(); }) }
  }

  @Builder
  profileFields(card: DataRecord, own: boolean) {
    LedgerHeading({ title: text(card, 'name'), subtitle: [identityLabel(text(card, 'identityType')), text(card, 'code'), text(card, 'city')].filter((x: string) => !!x).join(' · ') })
    if (own && text(card, 'expiresAt')) {
      LedgerInfoRow({ label: '协作服务有效期至', value: localDate(new Date(text(card, 'expiresAt'))) })
    }
    if (own && !this.mayReceive()) {
      LedgerStatus({ label: '接单权限已暂停', tone: 'warning' })
    } else {
      LedgerStatus({ label: card['available'] === true ? '可接单' : '暂停接单', tone: card['available'] === true ? 'success' : '' })
    }
    if (text(card, 'headline')) { this.note(text(card, 'headline')) }
    if (text(card, 'bio')) { this.note(text(card, 'bio')) }
    if (text(card, 'contact')) { LedgerInfoRow({ label: '公开联系方式', value: text(card, 'contact') }) }
    if (own) {
      if (this.network?.capabilities['publish'] !== false) {
        this.primary('编辑能力主页', (): boolean => this.network?.capabilities['publish'] !== false, () => { this.openProfile(); })
      }
      if (this.network?.canInvite) { this.secondary('邀请伙伴', () => { this.invitePartner(); }) }
    } else if (this.canOrder()) {
      this.primary('选择服务并发委托', (): boolean => this.canOrder(), () => { this.startOrder(); })
    } else if (!this.maySend()) {
      this.note('当前工作室未开通发出委托权限。')
    } else if (card['available'] !== true) {
      this.note('伙伴已暂停接单。可先核对报价和档期。')
    } else {
      this.note('请联系伙伴发布服务报价，再发出委托。')
    }
    if (card['shareBusy'] === true) {
      LedgerHeading({ title: '共享档期' })
      if (!recordList(card['busy']).length) { this.note('暂未标记忙碌时段，实际档期请双方确认。') }
      ForEach(recordList(card['busy']), (slot: DataRecord) => {
        this.note(text(slot, 'start') + ' 至 ' + text(slot, 'end') + ' · 忙碌')
      }, (slot: DataRecord) => text(slot, 'start') + text(slot, 'end'))
    } else { this.note('未共享忙闲，实际档期请双方确认。') }
    this.sectionTitle('服务与报价')
    if (!recordList(card['services']).length) { this.note('尚未发布服务报价。') }
    ForEach(recordList(card['services']), (item: DataRecord) => {
      Column({ space: 8 }) {
        Text(text(item, 'name')).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
        this.note(text(item, 'group') + ' · ' + (item['priceCents'] === 0 ? '面议' : amountText(item['priceCents']) + ' / ' + text(item, 'unit')))
        if (text(item, 'scope')) { this.note(text(item, 'scope')) }
      }.width('100%').padding(14).backgroundColor($r('app.color.surface')).borderRadius(13)
    }, (item: DataRecord) => text(item, 'id'))
    if (recordList(card['portfolio']).length) {
      LedgerHeading({ title: '公开作品' })
      ForEach(recordList(card['portfolio']), (item: DataRecord) => {
        LedgerInfoRow({ label: text(item, 'title'), value: text(item, 'url') })
      }, (item: DataRecord) => text(item, 'url'))
    }
  }

  @Builder
  myProfile() {
    if (this.issued) {
      LedgerInfoRow({ label: '长按复制一次性邀请，仅发给对应伙伴', value: this.issued })
      this.secondary('清除本页邀请链接', () => { this.issued = ''; })
    }
    this.profileFields(this.network?.me || {}, true)
    Divider().color($r('app.color.contract_line')).margin({ top: 16 })
    Button('解除协作连接', { buttonStyle: ButtonStyleMode.TEXTUAL }).constraintSize({ minHeight: 44 })
      .width('100%').fontSize(14).fontColor($r('app.color.contract_danger')).backgroundColor(Color.Transparent)
      .enabled(!this.busy).onClick(() => { this.disconnect(); })
  }

  @Builder
  makeOrder() {
    this.stageBar(['选服务', '定交付', '选资料', '核对'], (): number => this.composeStep)
    this.note('委托给 ' + text(this.partner(), 'name') + ' · ' + this.partnerCode)
    if (this.composeStep === 1) {
      this.sectionTitle('选择项目与服务')
      if (!this.projects().length) {
        this.note('当前没有可选项目，请先在「项目」创建并保存项目。')
      }
      this.projectPicker('关联本工作室项目', 'projectId')
      this.note('为需要的服务填写数量，同一服务只选一个报价档。')
      ForEach(recordList(this.partner()['services']), (service: DataRecord) => {
        FormField({ label: text(service, 'name') + ' · ' +
          (service['priceCents'] === 0 ? '面议' : amountText(service['priceCents']) + '/' + text(service, 'unit')),
          value: this.quantity(text(service, 'id')) ? String(this.quantity(text(service, 'id'))) : '',
          placeholder: '留空则不选择', inputType: InputType.Number,
          onValueChange: (value: string) => { this.setQuantity(text(service, 'id'), value); } })
      }, (service: DataRecord) => text(service, 'id'))
      this.note(this.estimate())
      FormField({ label: '商定总价（元，选填）', value: text(this.draft, 'amount'), inputType: InputType.NUMBER_DECIMAL,
        placeholder: '以公开报价合计或双方商定金额为准', onValueChange: (value: string) => { this.setField('amount', value); } })
      this.primary('下一步，约定交付', (): boolean => true, () => { this.moveToStep(2); })
    } else if (this.composeStep === 2) {
      this.sectionTitle('约定交付内容与日期')
      FormField({ label: '委托名称', value: text(this.draft, 'title'), onValueChange: (value: string) => { this.setField('title', value); } })
      FormNote({ label: '工作范围、交付与验收约定', value: text(this.draft, 'scope'), maxLength: 1500,
        onValueChange: (value: string) => { this.setField('scope', value); } })
      this.scheduleFields()
      this.primary('下一步，选择共享资料', (): boolean => true, () => { this.moveToStep(3); })
    } else {
      this.sectionTitle('选择要共享的资料')
      this.note('只选择伙伴履约需要的内容。下一步会列出本次共享范围。')
      this.shareFields()
      this.secondary('选择随单附件 · ' + this.selectedFiles.length + ' 份', () => { this.chooseFiles('create'); })
      this.primary('核对委托', (): boolean => true, () => { this.reviewOrder(); })
    }
    if (this.composeStep > 1) { this.secondary('上一步', () => { this.moveToStep(this.composeStep - 1); }) }
  }

  @Builder
  reviewOrderView() {
    this.stageBar(['选服务', '定交付', '选资料', '核对'], (): number => 4)
    LedgerHeading({ title: text(this.reviewedPacket, 'title'), subtitle: '接收方 ' + text(this.partner(), 'name') + ' · ' + this.partnerCode })
    LedgerInfoRow({ label: '本工作室项目', value: this.projectName(text(this.reviewedPacket, 'projectId')) })
    ForEach(recordList(this.partner()['services']).filter((item: DataRecord) => this.quantity(text(item, 'id')) > 0), (item: DataRecord) => {
      this.note(text(item, 'name') + ' × ' + this.quantity(text(item, 'id')) + text(item, 'unit'))
    }, (item: DataRecord) => text(item, 'id'))
    LedgerInfoRow({ label: '委托总价', value: amountText(this.reviewedPacket['amountCents']) })
    LedgerInfoRow({ label: '工作范围及验收', value: text(this.reviewedPacket, 'scope') })
    LedgerInfoRow({ label: '工作日期', value: text(this.reviewedPacket, 'workStart') + ' 至 ' + text(this.reviewedPacket, 'workEnd') })
    LedgerInfoRow({ label: '交付与付款约定', value: '交付 ' + text(this.reviewedPacket, 'due') + ' · 付款 ' + text(this.reviewedPacket, 'payDue') })
    LedgerInfoRow({ label: '对外项目名称', value: text(objectRecord(this.reviewedPacket['projectView']), 'name') })
    LedgerInfoRow({ label: '项目共享范围', value: this.draft['timeline'] === true ? '对外名称、简介及项目阶段与日期' : '对外名称与简介' })
    if (text(this.draft, 'brief')) { LedgerInfoRow({ label: '项目简介', value: text(this.draft, 'brief') }) }
    if (this.draft['allowCost'] === true) { this.note('本单允许对方提交制作成本报价。') }
    ForEach(this.disclosureFields.filter((field: DataRecord) => this.disclosureSelected.includes(text(field, 'key'))), (field: DataRecord) => {
      LedgerInfoRow({ label: '额外共享 · ' + text(field, 'label'),
        value: field['amount'] === true ? amountText(field['value']) : text(field, 'value') })
    }, (field: DataRecord) => text(field, 'key'))
    ForEach(this.selectedFiles, (file: DataRecord) => {
      LedgerInfoRow({ label: '随单附件 · 有效期 30 天', value: text(file, 'name') })
    }, (file: DataRecord) => text(file, 'id'))
    this.option('已核对接收方、金额、日期、共享范围及附件', (): boolean => this.reviewed, () => { this.reviewed = !this.reviewed; })
    this.primary('确认发送委托', (): boolean => this.reviewed, () => { this.sendReviewedOrder(); })
  }

  @Builder
  chooseFilesView() {
    Column({ space: 10 }) {
      this.note(this.command === 'costSubmit' ? '仅在另行确认共享时，报价原件才会发送给对方。' :
        '确认发送后，系统为选中的原件生成限时链接。')
      this.secondary('打开工作云盘管理资料', () => { this.openDrive(); })
      Column() {
        DrivePicker({ maxSelection: ['costSubmit', 'deliver'].includes(this.command) ? 1 : 12, adoptFiles: false,
          publicOnly: this.command !== 'costSubmit', onChoose: (files: Attachment[]) => { this.keepFiles(files); },
          onClose: () => { this.show(this.selection); } })
      }.layoutWeight(1).width('100%')
    }.width('100%').layoutWeight(1).padding({ top: this.safeTop + TITLE_BAR_HEIGHT + 12, left: 20, right: 20, bottom: this.safeBottom })
  }

  @Builder
  orderDetail() {
    if (!text(this.order(), 'id')) {
      LedgerEmpty({ title: '协作单暂不可查看', subtitle: '请刷新后重新核对工作室及记录范围。' })
    } else {
      LedgerHeading({ title: text(this.order(), 'title'), subtitle: this.counterpart(this.order()) })
      this.note('单号 ' + text(this.order(), 'id'))
      if (orderStage(this.order())) {
        this.stageBar(STAGES, (): number => orderStage(this.order()))
      }
      Column({ space: 12 }) {
        Row({ space: 8 }) {
          Text(text(this.order(), 'to') === this.myCode() ? '收到的委托' : '发出的委托').fontSize(14)
            .fontColor($r('app.color.text_secondary')).layoutWeight(1)
          LedgerStatus({ label: orderStatus(this.order()) })
        }.width('100%')
        if (!closedOrder(this.order())) {
          Text(stepLabel(this.order(), this.myCode(), this.mayReceive())).fontSize(19).fontWeight(FontWeight.Bold)
            .fontColor($r('app.color.text_primary')).width('100%')
        }
        this.note(stepHint(this.order(), this.myCode(), this.mayReceive()))
        if (this.primaryAction()) {
          Button(actionLabel(this.primaryAction())).width('100%').constraintSize({ minHeight: 48 }).fontSize(16)
            .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
            .enabled(!this.busy).onClick(() => { this.beginAction(this.primaryAction()); })
        }
        if (this.otherActions().length) {
          Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
            Row({ space: 6 }) {
              Text(this.expandedActions ? '收起其他操作' : '其他操作').fontSize(14).fontColor($r('app.color.accent'))
              SymbolGlyph(this.expandedActions ? $r('sys.symbol.chevron_up') : $r('sys.symbol.chevron_down'))
                .fontSize(14).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
            }
          }.width('100%').constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent)
            .onClick(() => { this.expandedActions = !this.expandedActions; })
          if (this.expandedActions) {
            ForEach(this.otherActions(), (key: string) => {
              this.secondary(actionLabel(key), () => { this.beginAction(key); })
            }, (key: string) => key)
          }
        }
      }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.surface')).margin({ bottom: 8 })
      if (['accepted', 'revision', 'delivered', 'approved', 'paid', 'settled'].includes(text(this.order(), 'status'))) {
        FinanceSummary({ bookId: text(this.order(), 'id') })
      }
      LedgerInfoRow({ label: '合作双方', value: text(this.order(), 'fromName') + ' → ' + text(this.order(), 'toName') })
      LedgerInfoRow({ label: '委托总价', value: amountText(this.order()['amountCents']) })
      LedgerInfoRow({ label: '已登记付款', value: amountText(this.order()['paidCents']) })
      if (this.canBook()) {
        this.secondary('前往记账', () => { this.book(); })
        this.note('登记使用委托总额。实际到账请另按银行流水核对。')
      }
      LedgerInfoRow({ label: '工作日期', value: text(this.order(), 'workStart') + ' 至 ' + text(this.order(), 'workEnd') })
      LedgerInfoRow({ label: '交付与付款', value: '交付 ' + text(this.order(), 'due') + ' · 付款 ' + text(this.order(), 'payDue') })
      LedgerInfoRow({ label: '交付及验收约定', value: text(this.order(), 'scope') })
      if (this.projectName(text(this.order(), 'projectId'))) {
        LedgerInfoRow({ label: '本工作室项目', value: this.projectName(text(this.order(), 'projectId')) })
      }
      if (this.order()['quote']) {
        LedgerInfoRow({ label: '待确认报价 ' + amountText(objectRecord(this.order()['quote'])['amountCents']),
          value: text(objectRecord(this.order()['quote']), 'note') })
      }
      if (this.order()['change']) {
        LedgerInfoRow({ label: '待确认变更 · ' + amountText(objectRecord(this.order()['change'])['deltaCents']),
          value: text(objectRecord(this.order()['change']), 'note') + ' · 交付 ' + text(objectRecord(this.order()['change']), 'due') })
      }
      LedgerHeading({ title: '已选服务' })
      ForEach(recordList(this.order()['lines']), (line: DataRecord) => {
        this.note(text(line, 'name') + ' × ' + text(line, 'qty') + text(line, 'unit') + ' · ' + amountText(line['priceCents']))
      }, (line: DataRecord) => text(line, 'id'))
      this.orderSupportingRecords()
    }
  }

  @Builder
  orderSupportingRecords() {
    if (this.order()['projectView']) {
      LedgerHeading({ title: '授权共享的项目资料', subtitle: text(objectRecord(this.order()['projectView']), 'name') })
      this.note(text(objectRecord(this.order()['projectView']), 'brief'))
      if (text(this.receivedDetails(), 'month')) {
        this.note('授权财务数据 · ' + text(this.receivedDetails(), 'month'))
      }
      ForEach(Object.keys(this.receivedDetails()).filter((key: string) => !!DISCLOSURE_NAMES[key]), (key: string) => {
        LedgerInfoRow({ label: DISCLOSURE_NAMES[key],
          value: ['category', 'customer'].includes(key) ? text(this.receivedDetails(), key) : amountText(this.receivedDetails()[key]) })
      }, (key: string) => key)
      if (objectRecord(this.order()['projectView'])['timeline']) {
        this.note('制作阶段 · ' + text(objectRecord(objectRecord(this.order()['projectView'])['timeline']), 'stage'))
        ForEach(recordList(objectRecord(objectRecord(this.order()['projectView'])['timeline'])['tasks']), (row: DataRecord) => {
          this.note(text(row, 'phase') + ' · ' + text(row, 'start') + ' 至 ' + text(row, 'end'))
        }, (row: DataRecord, index: number) => text(row, 'phase') + String(index))
      }
      ForEach(recordList(objectRecord(this.order()['projectView'])['files']), (file: DataRecord) => {
        LedgerInfoRow({ label: text(file, 'name') + ' · ' + text(file, 'expiresAt').slice(0, 10), value: text(file, 'url') })
      }, (file: DataRecord) => text(file, 'url'))
    }
    if (recordList(this.order()['deliveries']).length) {
      LedgerHeading({ title: '交付记录' })
      ForEach(recordList(this.order()['deliveries']), (row: DataRecord, index: number) => {
        LedgerInfoRow({ label: '交付 ' + (index + 1) + ' · ' + text(row, 'note'), value: text(row, 'url') })
      }, (row: DataRecord, index: number) => text(row, 'at') + String(index))
    }
    if (recordList(this.order()['payments']).length) {
      LedgerHeading({ title: '付款凭证记录' })
      ForEach(recordList(this.order()['payments']), (row: DataRecord, index: number) => {
        LedgerInfoRow({ label: amountText(row['amountCents']) + ' · ' + text(row, 'at').slice(0, 10), value: text(row, 'ref') })
      }, (row: DataRecord, index: number) => text(row, 'at') + String(index))
    }
    if (this.order()['pendingCost'] || this.order()['approvedCost']) {
      LedgerHeading({ title: '制作报价' })
      if (this.order()['pendingCost']) { this.costDetails(objectRecord(this.order()['pendingCost']), '待核对') }
      if (this.order()['approvedCost']) { this.costDetails(objectRecord(this.order()['approvedCost']), '已确认') }
    }
    if (recordList(this.order()['events']).length) {
      this.secondary((this.expandedHistory ? '收起' : '查看') + '协作记录 · ' + recordList(this.order()['events']).length,
        () => { this.expandedHistory = !this.expandedHistory; })
      if (this.expandedHistory) {
        ForEach(recordList(this.order()['events']), (row: DataRecord, index: number) => {
          this.note(text(row, 'at').slice(0, 16) + ' · ' + (text(row, 'message') || text(row, 'note')))
        }, (row: DataRecord, index: number) => text(row, 'at') + String(index))
      }
    }
  }

  @Builder
  costDetails(sheet: DataRecord, status: string) {
    LedgerInfoRow({ label: status + ' · ' + (text(sheet, 'mode') === 'extra' ? '额外费用' : '已含在原委托'),
      value: amountText(sheet['totalCents']) })
    ForEach(recordList(sheet['rows']), (row: DataRecord, index: number) => {
      this.note(text(row, 'name') + ' · ' + text(row, 'vendor') + ' · ' + amountText(row['amountCents']))
    }, (row: DataRecord, index: number) => text(row, 'name') + String(index))
    if (text(sheet, 'note')) { this.note(text(sheet, 'note')) }
  }

  @Builder
  orderAction() {
    LedgerHeading({ title: text(this.order(), 'title'), subtitle: '合作方 ' + this.counterpart(this.order()) })
    LedgerInfoRow({ label: '当前委托总额', value: amountText(this.order()['amountCents']) })
    if (this.command === 'acceptQuote') {
      LedgerInfoRow({ label: '新报价', value: amountText(objectRecord(this.order()['quote'])['amountCents']) })
    }
    if (this.command === 'acceptChange') {
      LedgerInfoRow({ label: '变更后金额',
        value: amountText(Number(this.order()['amountCents']) + Number(objectRecord(this.order()['change'])['deltaCents'])) })
      LedgerInfoRow({ label: '变更后交付日', value: text(objectRecord(this.order()['change']), 'due') })
    }
    if (['quote', 'pay', 'propose'].includes(this.command)) {
      FormField({ label: this.command === 'propose' ? '增减金额（元，可输入负数）' :
        this.command === 'pay' ? '实际付款（元）' : '整单报价（元）', value: text(this.draft, 'amount'),
        inputType: this.command === 'propose' ? InputType.Normal : InputType.NUMBER_DECIMAL,
        onValueChange: (value: string) => { this.setField('amount', value); this.reviewed = false; } })
    }
    if (this.command === 'propose') { this.scheduleFields() }
    if (this.command === 'pay') {
      FormField({ label: '付款凭证号', value: text(this.draft, 'ref'), onValueChange: (value: string) => {
        this.setField('ref', value); this.reviewed = false;
      } })
      this.note('登记已完成的付款，只更新协作单上的付款状态。')
    }
    if (this.command === 'deliver') {
      this.secondary(this.selectedFiles.length ? '云盘文件 · ' + text(this.selectedFiles[0], 'name') : '从云盘选择交付文件',
        () => { this.chooseFiles('action'); })
      if (this.selectedFiles.length) {
        this.secondary('取消选择云盘文件', () => { this.selectedFiles = []; this.reviewed = false; })
        this.note('确认交付后，原件链接有效 30 天。')
      } else {
        FormField({ label: '交付链接（HTTPS）', value: text(this.draft, 'url'),
          onValueChange: (value: string) => { this.setField('url', value); this.reviewed = false; } })
      }
    }
    if (['deliver', 'revise', 'quote', 'propose', 'costReject', 'costSubmit'].includes(this.command)) {
      FormNote({ label: '说明', value: text(this.draft, 'note'), maxLength: 480,
        onValueChange: (value: string) => { this.setField('note', value); this.reviewed = false; } })
    }
    if (this.command === 'bind') {
      this.projectPicker('关联本工作室项目，可留空解除关联', 'projectId')
    }
    if (this.command === 'share') {
      this.shareFields()
      ForEach(recordList(this.draft['sharedFiles']), (file: DataRecord) => {
        this.secondary('移出资料 · ' + text(file, 'name'), () => { this.removeSharedFile(text(file, 'url')); })
      }, (file: DataRecord) => text(file, 'url'))
      this.secondary('选择新增云盘资料 · ' + this.selectedFiles.length + ' 份', () => { this.chooseFiles('action'); })
      ForEach(this.selectedFiles, (file: DataRecord) => { this.note('新增 · ' + text(file, 'name')) },
        (file: DataRecord) => text(file, 'id'))
      if (this.selectedFiles.length) {
        this.secondary('清空新增资料', () => { this.selectedFiles = []; this.reviewed = false; })
      }
      this.note('新增资料的链接有效 30 天。移出资料后，已发出的链接可在云盘撤销。')
    }
    if (this.command === 'unshare') {
      this.note('对方将不能再看本单中的共享项目资料。已经发出的附件链接需在云盘另行撤销。')
    }
    if (this.command === 'costPermission') {
      this.option('允许对方提交制作成本报价', (): boolean => this.draft['allowCost'] === true, () => {
        this.setField('allowCost', this.draft['allowCost'] !== true); this.reviewed = false;
      })
    }
    if (this.command === 'costApprove') { this.costDetails(objectRecord(this.order()['pendingCost']), '本次需确认') }
    if (this.command === 'costSubmit') { this.costEditor() }
    this.option('我已核对对象、金额及本次操作影响', (): boolean => this.reviewed, () => { this.reviewed = !this.reviewed; })
    this.primary('确认' + (actionLabel(this.command).startsWith('确认') ? actionLabel(this.command).slice(2) : actionLabel(this.command)),
      (): boolean => this.reviewed, () => { this.submitAction(); })
  }

  @Builder
  costEditor() {
    this.option('费用已包含在原委托中', (): boolean => this.draft['kind'] === 'included', () => { this.setField('kind', 'included'); this.reviewed = false; })
    this.option('费用为额外成本', (): boolean => this.draft['kind'] === 'extra', () => { this.setField('kind', 'extra'); this.reviewed = false; })
    this.secondary(this.selectedFiles.length ? '原件 · ' + text(this.selectedFiles[0], 'name') : '从云盘选择报价文件',
      () => { this.chooseFiles('action'); })
    if (this.selectedFiles.length) {
      this.secondary('提取本地报价明细', () => { this.readCost(false); })
      this.secondary('用豆包读取报价', () => { this.readCost(true); })
      this.option('将所选报价原件发送给对方', (): boolean => this.draft['shareOriginal'] === true,
        () => { this.setField('shareOriginal', this.draft['shareOriginal'] !== true); this.reviewed = false; })
    }
    ForEach(this.projectDrafts, (row: DataRecord, index: number) => {
      LedgerMenuRow({ title: text(row, 'name') + ' · ' + amountText(row['amountCents']), subtitle: '移除该明细',
        onChoose: () => { this.projectDrafts = this.projectDrafts.filter((_item: DataRecord, at: number) => at !== index); this.reviewed = false; } })
    }, (row: DataRecord, index: number) => text(row, 'name') + String(index))
    LedgerInfoRow({ label: '当前费用合计', value: amountText(this.costTotal()) })
    FormField({ label: '费用事项', value: text(this.draft, 'costName'),
      onValueChange: (value: string) => { this.setField('costName', value); } })
    FormField({ label: '供应商（选填）', value: text(this.draft, 'costVendor'),
      onValueChange: (value: string) => { this.setField('costVendor', value); } })
    FormField({ label: '费用金额（元）', value: text(this.draft, 'costAmount'), inputType: InputType.NUMBER_DECIMAL,
      onValueChange: (value: string) => { this.setField('costAmount', value); } })
    this.secondary('添加费用明细', () => { this.addCostLine(); })
  }

  @Builder
  editProfile() {
    FormField({ label: '公开名称', value: text(this.draft, 'name'), onValueChange: (value: string) => { this.setField('name', value); } })
    FormField({ label: '城市', value: text(this.draft, 'city'), onValueChange: (value: string) => { this.setField('city', value); } })
    FormField({ label: '简短介绍', value: text(this.draft, 'headline'), onValueChange: (value: string) => { this.setField('headline', value); } })
    FormField({ label: '公开联系方式（选填）', value: text(this.draft, 'contact'), placeholder: '只填愿向协作伙伴展示的邮箱或电话',
      onValueChange: (value: string) => { this.setField('contact', value); } })
    FormNote({ label: '业务介绍', value: text(this.draft, 'bio'), maxLength: 800,
      onValueChange: (value: string) => { this.setField('bio', value); } })
    this.option('可接单', (): boolean => this.draft['available'] === true, () => { this.setField('available', this.draft['available'] !== true); })
    this.option('共享档期忙闲', (): boolean => this.draft['shareBusy'] === true, () => { this.setField('shareBusy', this.draft['shareBusy'] !== true); })
    LedgerHeading({ title: '服务与报价' })
    ForEach(recordList(this.draft['services']), (row: DataRecord) => {
      LedgerMenuRow({ title: text(row, 'name'), subtitle: Number(row['priceCents']) ? amountText(row['priceCents']) : '面议',
        onChoose: () => { this.beginProfileRow('service', text(row, 'id')); } })
    }, (row: DataRecord) => text(row, 'id'))
    this.secondary('新增服务或档位', () => { this.beginProfileRow('service', ''); })
    LedgerHeading({ title: '作品' })
    ForEach(recordList(this.draft['portfolio']), (row: DataRecord) => {
      LedgerMenuRow({ title: text(row, 'title'), subtitle: text(row, 'url'),
        onChoose: () => { this.beginProfileRow('portfolio', text(row, 'url')); } })
    }, (row: DataRecord) => text(row, 'url'))
    this.secondary('添加作品', () => { this.beginProfileRow('portfolio', ''); })
    this.primary('核对并发布', (): boolean => true, () => { this.publishProfile(); })
  }

  @Builder
  editProfileRow() {
    if (this.screen === 'service') {
      FormField({ label: '服务名称', value: text(this.rowDraft, 'name'), onValueChange: (value: string) => { this.setRow('name', value); } })
      FormField({ label: '分类', value: text(this.rowDraft, 'group'), onValueChange: (value: string) => { this.setRow('group', value); } })
      FormField({ label: '单位', value: text(this.rowDraft, 'unit'), onValueChange: (value: string) => { this.setRow('unit', value); } })
      FormField({ label: '单价（元，留空为面议）', value: text(this.rowDraft, 'amount'), inputType: InputType.NUMBER_DECIMAL,
        onValueChange: (value: string) => { this.setRow('amount', value); } })
      FormNote({ label: '服务范围', value: text(this.rowDraft, 'scope'), maxLength: 300,
        onValueChange: (value: string) => { this.setRow('scope', value); } })
      this.note('报价档位归属')
      Select(this.parentOptions()).value(this.serviceParentName()).width('100%').height(52).onSelect((index: number) => {
        const row = this.parentServices()[index - 1];
        this.setRow('parentId', row ? text(row, 'id') : '');
      })
      if (text(this.rowDraft, 'parentId')) {
        FormField({ label: '档位名称', value: text(this.rowDraft, 'tier'),
          onValueChange: (value: string) => { this.setRow('tier', value); } })
      }
    } else {
      FormField({ label: '作品名称', value: text(this.rowDraft, 'title'), onValueChange: (value: string) => { this.setRow('title', value); } })
      FormField({ label: '作品链接（HTTPS）', value: text(this.rowDraft, 'url'), onValueChange: (value: string) => { this.setRow('url', value); } })
    }
    this.primary('保存到主页草稿', (): boolean => true, () => { this.saveProfileRow(); })
    if (this.rowKey) { this.secondary('移除该项', () => { this.removeProfileRow(); }) }
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.back(); } })
      Text(this.heading()).layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: 'network' })
      if (this.screen === 'dashboard' && this.active()) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21)
            .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .accessibilityText('刷新').enabled(!this.busy)
          .onClick(() => { this.load(); })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.active() || !this.visible) {
            Column() {
              LedgerEmpty({ title: '协作工作台已锁定', subtitle: '请返回主页面解锁。' })
            }.width('100%').padding({ top: this.safeTop + TITLE_BAR_HEIGHT })
          } else if (this.screen === 'files') {
            this.chooseFilesView()
          } else {
            if (this.showDashboardBar()) {
              this.dashboardBar()
            }
            Scroll(this.body) {
              Column({ space: 12 }) {
                if (this.error) {
                  Text(this.error).width('100%').padding(12).borderRadius(12).fontSize(14).lineHeight(22)
                    .fontColor($r('app.color.contract_danger')).backgroundColor($r('app.color.input_surface'))
                }
                if (this.message) { this.note(this.message) }
                if (this.busy && this.network) { this.note(this.busy) }
                if (this.network?.cardError) { this.note(this.network.cardError) }
                if (this.network?.availabilityPending) { this.note('档期暂未更新到柏应，可稍后刷新。') }
                if (this.screen === 'dashboard') { this.dashboard() }
                if (this.screen === 'join') { this.disconnected() }
                if (this.screen === 'partner') {
                  this.profileFields(this.partner(), false)
                  EnterpriseEntry({ scene: 'risk', lookupText: text(this.partner(), 'name') })
                }
                if (this.screen === 'order') { this.orderDetail() }
                if (this.screen === 'create') { this.makeOrder() }
                if (this.screen === 'review') { this.reviewOrderView() }
                if (this.screen === 'action') { this.orderAction() }
                if (this.screen === 'profile') { this.editProfile() }
                if (this.screen === 'service' || this.screen === 'portfolio') { this.editProfileRow() }
              }.width('100%').constraintSize({ maxWidth: 760 }).alignItems(HorizontalAlign.Start)
                .padding({ top: this.showDashboardBar() ? 10 : this.safeTop + TITLE_BAR_HEIGHT + 12,
                  left: 20, right: 20,
                  bottom: this.showDashboardBar() && this.tab === '协作单' ? 16 : this.safeBottom + 28 })
            }.width('100%').layoutWeight(1).scrollBar(BarState.Auto).align(Alignment.Top)
            if (this.showDashboardBar() && this.tab === '协作单') {
              Column() {
                Column() {
                  this.tools()
                }.width('100%').padding({ left: 6, right: 6, top: 4, bottom: 4 }).borderRadius(24)
                  .backgroundColor($r('app.color.surface'))
              }.width('100%').constraintSize({ maxWidth: 760 })
                .padding({ top: 6, left: 16, right: 16, bottom: this.safeBottom + 10 })
            }
          }
        }.width('100%').height('100%')
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .titleMode(HdsNavigationTitleMode.MINI).hideBackButton(true)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.body])
        .backgroundColor(Color.Transparent)
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.30]] })
  }
}
