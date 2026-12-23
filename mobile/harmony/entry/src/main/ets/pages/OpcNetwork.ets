import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { FinanceSummary } from '../components/FinanceSummary';
import { EnterpriseEntry } from '../components/EnterpriseEntry';
import { router } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { Attachment } from '../services/CloudClient';
import { changeDrive, loadDrive, sharedDriveLink } from '../services/DriveService';
import { DataRecord, LedgerError, formatMoney, localDate, text } from '../core/LedgerCore';
import { pickerDate, pickedValue, calendarStart, calendarEnd } from '../core/DateFields';
import { DriveItem } from '../core/Drive';
import { OpcState, actionLabel, amountText, checkedAmount, checkSchedule, closedOrder, lineTotal, newOrderDraft,
  objectRecord, orderActions, orderStatus, orderSubmission, pendingOrder, readOpcState, recordList, signedDelta, updateRecord } from '../core/Collaboration';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { DrivePicker } from '../components/DrivePicker';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';

interface NetworkRoute {
  projectId?: string;
  orderId?: string;
}

const OPC_API = '/ledger/api/opc/';
const FILTERS: string[] = ['全部', '待处理', '履约中', '结算中', '已结束'];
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
  @State query: string = '';
  @State filter: string = '全部';
  @State projectId: string = '';
  @State partnerCode: string = '';
  @State orderId: string = '';
  @State busy: string = '';
  @State error: string = '';
  @State message: string = '';
  @State invitation: string = '';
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
    if (this.screen === 'partner') return text(this.partner(), 'name') || '伙伴工作室';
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
    if (['create', 'profile', 'action'].includes(this.screen)) {
      if (!await this.confirm('离开当前表单？', '当前填写尚未提交，将返回详情。', '放弃填写')) return;
    }
    if (this.screen === 'create') { this.show('partner'); return; }
    if (this.screen === 'action') { this.show('order'); return; }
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
    if (app.offline) { this.error = '联网后才能读取当前工作室的协作资料。'; return; }
    const run = ++this.generation;
    this.busy = '正在读取协作网络…';
    this.error = '';
    try {
      const response = await app.client.workspaceGet(OPC_API + 'state');
      if (!this.valid(run)) return;
      this.network = readOpcState(response);
      this.records = app.snapshot.records;
      if (this.screen === 'dashboard' && this.orderId && this.network.connected) {
        if (text(this.order(), 'id')) this.show('order');
        else this.error = '该委托不在当前工作台或已不可访问。';
      }
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message;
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
      this.network = readOpcState(response);
      this.issued = route === 'invite' ? text(response, 'invitation') : '';
      this.show(target);
      this.message = success;
      if (route === 'join') this.invitation = '';
      if (route === 'order') {
        this.orderId = this.myCode() + '-' + this.requestId;
        this.tab = '协作单';
        this.reviewedPacket = {};
        if (text(this.order(), 'id')) this.show('order');
      }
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
    return text(row, text(row, 'to') === this.myCode() ? 'fromName' : 'toName');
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
      if (this.filter === '履约中' && (closedOrder(row) || status === 'invited')) return false;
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

  private selectTab(tab: string): void {
    this.tab = tab;
    this.query = '';
    this.issued = '';
    this.orderId = '';
    this.show('dashboard');
  }
  private choosePartner(code: string): void { this.partnerCode = code; this.show('partner'); }
  private chooseOrder(id: string): void { this.orderId = id; this.show('order'); }
  private canOrder(): boolean {
    return this.network?.connected === true && this.network.capabilities['order'] !== false && this.partner()['available'] === true;
  }
  private startOrder(): void {
    if (!this.canOrder()) return;
    const project = this.projectName(this.projectId) ? this.projectId : '';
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
  private reviewOrder(): void {
    try {
      this.reviewedPacket = orderSubmission(this.draft, this.partner(), this.lines, this.requestId, this.selectedFiles);
      this.applyDisclosure(objectRecord(this.reviewedPacket['projectView']));
      this.show('review');
    } catch (error) { this.error = (error as Error).message; }
  }
  private join(): void {
    if (!this.invitation.trim() || !this.joinName.trim()) { this.error = '请填写完整邀请和公开名称。'; return; }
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
    if (await this.confirm('发布能力主页？', '伙伴将看到公开名称、介绍、报价与作品。只在选择共享档期时提供忙闲信息。', '确认发布')) {
      await this.mutate('profile', this.draft, '能力主页已更新', 'dashboard');
    }
  }
  private isPublicLink(value: string): boolean {
    return value.length <= 1700 && /^https:\/\/[^/?#@\s]+(?:[/?#][^\s]*)?$/i.test(value) && !value.includes('\\');
  }

  private beginAction(action: string): void {
    const order = this.order();
    if (!text(order, 'id')) return;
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
  primary(label: string, enabled: boolean, choose: () => void) {
    Button(this.busy || label).width('100%').constraintSize({ minHeight: 50 }).fontSize(16)
      .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
      .enabled(enabled && !this.busy).onClick(choose)
  }

  @Builder
  secondary(label: string, choose: () => void) {
    Button(label).width('100%').constraintSize({ minHeight: 44 }).backgroundColor($r('app.color.accent_container'))
      .fontColor($r('app.color.accent')).enabled(!this.busy).onClick(choose)
  }

  @Builder
  option(label: string, checked: boolean, choose: () => void) {
    Button() {
      Row({ space: 12 }) {
        Text(checked ? '已选' : '选择').fontSize(12).fontColor(checked ? $r('app.color.accent') : $r('app.color.text_secondary'))
        Text(label).fontSize(15).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start)
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').padding(12).constraintSize({ minHeight: 46 })
      .backgroundColor(checked ? $r('app.color.accent_container') : $r('app.color.input_surface'))
      .enabled(!this.busy).onClick(choose).accessibilityText(label + (checked ? '，已选中' : '，未选中'))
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
          this.setField(field, project ? text(project, 'id') : '');
          if (this.screen === 'create') this.resetDisclosure();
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
    this.option('共享项目制作阶段与日期', this.draft['timeline'] === true, () => {
      this.setField('timeline', this.draft['timeline'] !== true); this.reviewed = false;
    })
    this.option('允许对方提交制作成本报价', this.draft['allowCost'] === true, () => {
      this.setField('allowCost', this.draft['allowCost'] !== true); this.reviewed = false;
    })
    this.note('勾选阶段与日期后，对方可接收更新。日历标题、客户联系人和财务信息不随本次默认共享。')
    if (text(this.draft, 'projectId')) {
      this.secondary(this.disclosureOpen ? '刷新可选的客户与财务字段' : '选择额外共享字段', () => { this.loadDisclosure(); })
      if (this.disclosureOpen) {
        if (this.disclosureLoading) { this.note('正在读取项目披露预览…') }
        ForEach(this.disclosureFields, (field: DataRecord) => {
          this.option(text(field, 'label') + ' · ' + (field['amount'] === true ? amountText(field['value']) : text(field, 'value')),
            this.disclosureSelected.includes(text(field, 'key')), () => { this.toggleDisclosure(text(field, 'key')); })
        }, (field: DataRecord) => text(field, 'key'))
        if (this.disclosureSelected.length) {
          this.secondary('清除额外共享授权', () => { this.disclosureSelected = []; this.reviewed = false; })
        }
      }
    }
  }

  @Builder
  disconnected() {
    LedgerHeading({ title: this.network?.revoked ? '授权已失效' : '加入协作网络',
      subtitle: this.network?.revoked ? '请向运营方领取恢复邀请。已有项目和账务保留在本工作室。' :
        '使用运营方发给本工作室的一次性邀请，加入同一个协作网络。' })
    FormField({ label: '邀请链接', value: this.invitation, placeholder: '粘贴完整邀请', inputType: InputType.Password,
      onValueChange: (value: string) => { this.invitation = value; } })
    FormField({ label: '工作室公开名称', value: this.joinName,
      onValueChange: (value: string) => { this.joinName = value; } })
    FormField({ label: '城市（选填）', value: this.joinCity,
      onValueChange: (value: string) => { this.joinCity = value; } })
    this.note('加入后，伙伴可见公开名称、城市和柏应号。')
    this.primary('确认加入', !!this.invitation.trim() && !!this.joinName.trim(), () => { this.join(); })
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
      this.secondary('重新读取', () => { this.load(); })
    } else if (!this.network.connected) {
      this.disconnected()
    } else {
      LedgerHeading({ title: text(this.network.me, 'name'), subtitle: '柏应号 ' + this.myCode() })
      Row({ space: 6 }) {
        ForEach(NAVIGATION, (item: string) => {
          Button(item).layoutWeight(1).constraintSize({ minHeight: 44 }).fontSize(14)
            .backgroundColor(this.tab === item ? $r('app.color.accent_container') : $r('app.color.surface'))
            .fontColor(this.tab === item ? $r('app.color.accent') : $r('app.color.text_primary'))
            .enabled(!this.busy).onClick(() => { this.selectTab(item); })
        }, (item: string) => item)
      }.width('100%')
      if (this.tab === '协作单') { this.orders() }
      if (this.tab === '找伙伴') { this.partners() }
      if (this.tab === '我的主页') { this.myProfile() }
    }
  }

  @Builder
  orders() {
    LedgerMenuRow({ title: '资金与收益', subtitle: '合伙出资、报销审批、对公收付及本方记账',
      onChoose: () => {
        this.getUIContext().getRouter().pushUrl({ url: 'pages/JointFinance' }).catch(() => {
          this.error = '资金与收益暂未打开，请稍后重试。';
        });
      } })
    LedgerMenuRow({ title: '项目合伙', subtitle: '按序认领、共担开支和利润清分',
      onChoose: () => {
        this.getUIContext().getRouter().pushUrl({ url: 'pages/Partnerships' }).catch(() => {
          this.error = '项目合伙暂未打开，请稍后重试。';
        });
      } })
    Search({ value: this.query, placeholder: '搜委托、项目或合作方' }).height(48)
      .backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.query = value; })
    if (this.projectId) {
      LedgerInfoRow({ label: '仅显示项目', value: this.projectName(this.projectId) || '已选项目' })
      this.secondary('显示所有项目', () => { this.projectId = ''; })
    }
    Scroll() {
      Row({ space: 8 }) {
        ForEach(FILTERS, (item: string) => {
          Button(item).height(42).backgroundColor(this.filter === item ? $r('app.color.accent_container') : $r('app.color.surface'))
            .fontColor(this.filter === item ? $r('app.color.accent') : $r('app.color.text_primary'))
            .onClick(() => { this.filter = item; })
        }, (item: string) => item)
      }
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%')
    if (this.network?.capabilities['order'] !== false) {
      LedgerMenuRow({ title: '项目总览与智能组队', subtitle: '看伙伴档期和报价，生成待核对方案',
        onChoose: () => { this.openPlanner(); } })
    }
    LedgerHeading({ title: '收到的委托', subtitle: this.shownOrders(true).length + ' 单' })
    if (!this.shownOrders(true).length) { this.note('没有符合当前条件的委托。') }
    ForEach(this.shownOrders(true), (row: DataRecord) => { this.orderRow(row) }, (row: DataRecord) => text(row, 'id'))
    LedgerHeading({ title: '发出的委托', subtitle: this.shownOrders(false).length + ' 单' })
    if (!this.shownOrders(false).length) { this.note('没有符合当前条件的委托。') }
    ForEach(this.shownOrders(false), (row: DataRecord) => { this.orderRow(row) }, (row: DataRecord) => text(row, 'id'))
  }

  @Builder
  orderRow(row: DataRecord) {
    LedgerMenuRow({ title: text(row, 'title'), subtitle: orderStatus(row) + ' · ' + this.counterpart(row),
      value: amountText(row['amountCents']), onChoose: () => { this.chooseOrder(text(row, 'id')); } })
  }

  @Builder
  partners() {
    Search({ value: this.query, placeholder: '搜六位号、城市、名称或服务' }).height(48)
      .backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.query = value; })
    if (!this.shownPartners().length) {
      LedgerEmpty({ title: this.query ? '没有匹配的伙伴' : '还没有其他伙伴', subtitle: '选择同一网络的工作室后即可查看其公开报价。' })
    }
    ForEach(this.shownPartners(), (row: DataRecord) => {
      LedgerMenuRow({ title: text(row, 'name'), subtitle: text(row, 'code') + ' · ' + (text(row, 'city') || '城市未填写'),
        value: row['available'] === true ? '可接单' : '暂停接单', onChoose: () => { this.choosePartner(text(row, 'code')); } })
    }, (row: DataRecord) => text(row, 'code'))
  }

  @Builder
  profileFields(card: DataRecord) {
    LedgerHeading({ title: text(card, 'name'), subtitle: [text(card, 'code'), text(card, 'city')].filter((x: string) => !!x).join(' · ') })
    LedgerStatus({ label: card['available'] === true ? '可接单' : '暂停接单', tone: card['available'] === true ? 'success' : '' })
    if (text(card, 'headline')) { this.note(text(card, 'headline')) }
    if (text(card, 'bio')) { this.note(text(card, 'bio')) }
    if (card['shareBusy'] === true) {
      LedgerHeading({ title: '共享档期' })
      if (!recordList(card['busy']).length) { this.note('对方未标记忙碌时段，实际档期请确认。') }
      ForEach(recordList(card['busy']), (slot: DataRecord) => {
        this.note(text(slot, 'start') + ' 至 ' + text(slot, 'end') + ' · 忙碌')
      }, (slot: DataRecord) => text(slot, 'start') + text(slot, 'end'))
    } else this.note('对方未共享忙闲，实际档期请确认。')
    LedgerHeading({ title: '服务与报价' })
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
    this.profileFields(this.network?.me || {})
    if (this.network?.capabilities['publish'] !== false) {
      this.primary('编辑能力主页', true, () => { this.openProfile(); })
    }
    if (this.network?.canInvite) { this.secondary('邀请伙伴', () => { this.invitePartner(); }) }
    if (this.issued) { LedgerInfoRow({ label: '一次性邀请 · 仅发给对应伙伴', value: this.issued }) }
    this.secondary('解除协作连接', () => { this.disconnect(); })
  }

  @Builder
  makeOrder() {
    LedgerHeading({ title: '委托给 ' + text(this.partner(), 'name'), subtitle: '先选择服务和项目，再核对给伙伴的内容。' })
    this.projectPicker('关联本工作室项目', 'projectId')
    LedgerHeading({ title: '选择服务' })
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
    this.scheduleFields()
    FormField({ label: '委托名称', value: text(this.draft, 'title'), onValueChange: (value: string) => { this.setField('title', value); } })
    FormNote({ label: '工作范围、交付与验收约定', value: text(this.draft, 'scope'), maxLength: 1500,
      onValueChange: (value: string) => { this.setField('scope', value); } })
    LedgerHeading({ title: '给伙伴的共享内容' })
    this.shareFields()
    this.secondary('选择随单附件 · ' + this.selectedFiles.length + ' 份', () => { this.chooseFiles('create'); })
    this.primary('核对委托', !!text(this.draft, 'projectId') && this.lines.length > 0, () => { this.reviewOrder(); })
  }

  @Builder
  reviewOrderView() {
    LedgerHeading({ title: text(this.reviewedPacket, 'title'), subtitle: '接收方 ' + text(this.partner(), 'name') + ' · ' + this.partnerCode })
    LedgerInfoRow({ label: '委托总价', value: amountText(this.reviewedPacket['amountCents']) })
    LedgerInfoRow({ label: '工作范围及验收', value: text(this.reviewedPacket, 'scope') })
    LedgerInfoRow({ label: '工作日期', value: text(this.reviewedPacket, 'workStart') + ' 至 ' + text(this.reviewedPacket, 'workEnd') })
    LedgerInfoRow({ label: '交付与付款约定', value: '交付 ' + text(this.reviewedPacket, 'due') + ' · 付款 ' + text(this.reviewedPacket, 'payDue') })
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
    this.option('已核对接收方、金额、日期、共享范围及附件', this.reviewed, () => { this.reviewed = !this.reviewed; })
    this.primary('确认发送委托', this.reviewed, () => { this.mutate('order', this.reviewedPacket, '委托已发出', 'dashboard'); })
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
    }.width('100%').layoutWeight(1).padding({ top: TITLE_BAR_HEIGHT + 12, left: 20, right: 20 })
  }

  @Builder
  orderDetail() {
    if (!text(this.order(), 'id')) {
      LedgerEmpty({ title: '协作单暂不可查看', subtitle: '请刷新后重新核对工作室及记录范围。' })
    } else {
      LedgerHeading({ title: text(this.order(), 'title'), subtitle: text(this.order(), 'id') })
      LedgerStatus({ label: orderStatus(this.order()) })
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
      LedgerHeading({ title: '委托操作' })
      if (!orderActions(this.order(), this.myCode()).length && !this.extraActionIds().length) {
        this.note('当前状态无待办操作。')
      }
      ForEach(orderActions(this.order(), this.myCode()), (action: string, index: number) => {
        if (index === 0) { this.primary(actionLabel(action), true, () => { this.beginAction(action); }) }
        else { this.secondary(actionLabel(action), () => { this.beginAction(action); }) }
      }, (action: string) => action)
      ForEach(this.extraActionIds(), (action: string) => {
        this.secondary(actionLabel(action), () => { this.beginAction(action); })
      }, (action: string) => action)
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
      LedgerHeading({ title: '协作记录' })
      ForEach(recordList(this.order()['events']), (row: DataRecord, index: number) => {
        this.note(text(row, 'at').slice(0, 16) + ' · ' + (text(row, 'message') || text(row, 'note')))
      }, (row: DataRecord, index: number) => text(row, 'at') + String(index))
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
      this.option('允许对方提交制作成本报价', this.draft['allowCost'] === true, () => {
        this.setField('allowCost', this.draft['allowCost'] !== true); this.reviewed = false;
      })
    }
    if (this.command === 'costApprove') { this.costDetails(objectRecord(this.order()['pendingCost']), '本次需确认') }
    if (this.command === 'costSubmit') { this.costEditor() }
    this.option('我已核对对象、金额及本次操作影响', this.reviewed, () => { this.reviewed = !this.reviewed; })
    this.primary('确认' + (actionLabel(this.command).startsWith('确认') ? actionLabel(this.command).slice(2) : actionLabel(this.command)),
      this.reviewed, () => { this.submitAction(); })
  }

  @Builder
  costEditor() {
    this.option('费用已包含在原委托中', this.draft['kind'] === 'included', () => { this.setField('kind', 'included'); this.reviewed = false; })
    this.option('费用为额外成本', this.draft['kind'] === 'extra', () => { this.setField('kind', 'extra'); this.reviewed = false; })
    this.secondary(this.selectedFiles.length ? '原件 · ' + text(this.selectedFiles[0], 'name') : '从云盘选择报价文件',
      () => { this.chooseFiles('action'); })
    if (this.selectedFiles.length) {
      this.secondary('提取本地报价明细', () => { this.readCost(false); })
      this.secondary('用豆包读取报价', () => { this.readCost(true); })
      this.option('将所选报价原件发送给对方', this.draft['shareOriginal'] === true,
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
    FormNote({ label: '工作室简介', value: text(this.draft, 'bio'), maxLength: 800,
      onValueChange: (value: string) => { this.setField('bio', value); } })
    this.option('可接单', this.draft['available'] === true, () => { this.setField('available', this.draft['available'] !== true); })
    this.option('共享档期忙闲', this.draft['shareBusy'] === true, () => { this.setField('shareBusy', this.draft['shareBusy'] !== true); })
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
    this.primary('核对并发布', true, () => { this.publishProfile(); })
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
    this.primary('保存到主页草稿', true, () => { this.saveProfileRow(); })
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
            }.width('100%').padding({ top: TITLE_BAR_HEIGHT })
          } else if (this.screen === 'files') {
            this.chooseFilesView()
          } else {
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
                if (this.screen === 'partner') {
                  this.profileFields(this.partner())
                  EnterpriseEntry({ scene: 'risk', lookupText: text(this.partner(), 'name') })
                  if (this.canOrder()) { this.primary('选择服务并发委托', true, () => { this.startOrder(); }) }
                }
                if (this.screen === 'order') { this.orderDetail() }
                if (this.screen === 'create') { this.makeOrder() }
                if (this.screen === 'review') { this.reviewOrderView() }
                if (this.screen === 'action') { this.orderAction() }
                if (this.screen === 'profile') { this.editProfile() }
                if (this.screen === 'service' || this.screen === 'portfolio') { this.editProfileRow() }
              }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: TITLE_BAR_HEIGHT + 12, left: 20, right: 20, bottom: 28 })
            }.width('100%').layoutWeight(1).scrollBar(BarState.Auto)
          }
        }.width('100%').height('100%')
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .titleMode(HdsNavigationTitleMode.MINI).hideBackButton(true)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.body])
        .backgroundColor(Color.Transparent)
    }.width('100%').height('100%')
      .padding({ top: this.safeTop, bottom: this.safeBottom, left: this.safeLeft, right: this.safeRight })
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.30]] })
  }
}
