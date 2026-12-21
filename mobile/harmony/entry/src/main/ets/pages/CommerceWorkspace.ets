import { EnterpriseEntry } from '../components/EnterpriseEntry';
import { router } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerStatus } from '../components/LedgerUI';
import { calendarEnd, calendarStart, pickedValue, pickerDate } from '../core/DateFields';
import { DataRecord, formatMoney, LedgerError, parseCents, text } from '../core/LedgerCore';
import { appController as app } from '../services/AppController';

const CRM = '/ledger/api/crm';
const OPERATIONS = '/ledger/api/crm/operations';
const STAGES: string[] = ['brief', 'proposal', 'quote', 'negotiation'];
const STAGE_NAMES: string[] = ['需求简报', '提案', '报价', '谈判'];
const LABELS: Record<string, string> = {
  'brief': '需求简报', 'proposal': '提案', 'quote': '报价', 'negotiation': '谈判', 'won': '已赢单', 'lost': '已输单',
  'draft': '草稿', 'submitted': '待批准', 'approved': '已批准', 'open': '待选用', 'selected': '已选用',
  'planned': '计划订单', 'signed': '已签订', 'received': '已确认履约',
  'toReview': '待审核', 'needsChanges': '需修改', 'accepted': '已验收'
};
const BRIEF_LABELS: Record<string, string> = {
  'objective': '项目目标', 'audience': '目标人群', 'deliverables': '预期交付', 'channels': '发布渠道',
  'timing': '关键时间', 'budgetNotes': '预算与限制', 'notes': '备注'
};

interface ProjectRoute {
  projectId: string;
}

interface WonBudgetRoute {
  projectId: string;
  quoteCents: number;
  promptAnalysis: boolean;
}

interface CommerceQuoteLine {
  rowId: string;
  service: string;
  unit: string;
  quantity: string;
  price: string;
}

function commerceRecords(reply: DataRecord, field: string): DataRecord[] {
  const rows = reply[field];
  return Array.isArray(rows) ? (rows as DataRecord[]).filter((row: DataRecord) => !!row && !!text(row, 'id')) : [];
}

@Component
export struct CommerceWorkspace {
  @Prop @Watch('onSectionChanged') section: string = 'opportunities';
  @Prop @Watch('onBackRequest') backRequest: number = 0;
  @Link mode: string;
  @Link recordId: string;
  @StorageLink('locked') locked: boolean = true;
  onRelated: (section: string, recordId: string) => void = (_section: string, _recordId: string): void => {};
  @State private data: DataRecord = {};
  @State private projects: DataRecord[] = [];
  @State private suppliers: DataRecord[] = [];
  @State private rows: DataRecord[] = [];
  @State private query: string = '';
  @State private loading: boolean = false;
  @State private writing: boolean = false;
  @State private loaded: boolean = false;
  @State private notice: string = '';
  @State private error: string = '';
  @State private form: string = '';
  @State private title: string = '';
  @State private notes: string = '';
  @State private date: string = '';
  @State private amount: string = '';
  @State private link: string = '';
  @State private projectId: string = '';
  @State private supplierId: string = '';
  @State private clientId: string = '';
  @State private stage: string = 'brief';
  @State private quoteLines: CommerceQuoteLine[] = [];
  @State private brief: DataRecord = {};
  @State private phone: string = '';
  @State private email: string = '';
  private scope: string = '';
  private epoch: number = 0;
  private live: boolean = false;
  private startValues: string = '';
  private baseRevision: number = 0;
  private formTarget: string = '';
  private quoteId: string = '';
  private masterId: string = '';
  private dateOpen: boolean = false;
  private refreshRequired: boolean = false;

  aboutToAppear(): void {
    this.live = true;
    this.scope = app.scope;
    this.load();
  }

  aboutToDisappear(): void {
    this.live = false;
    this.epoch += 1;
  }

  onSectionChanged(): void {
    this.epoch += 1;
    this.data = {};
    this.rows = [];
    this.projects = [];
    this.suppliers = [];
    this.query = '';
    this.loaded = false;
    this.loading = false;
    this.writing = false;
    this.notice = '';
    this.error = '';
    this.form = '';
    this.mode = 'list';
    if (this.live) this.load();
  }

  onBackRequest(): void {
    this.back();
  }

  private current(scope: string, epoch: number): boolean {
    return this.live && !this.locked && !!scope && app.scope === scope && this.scope === scope && this.epoch === epoch;
  }

  private isCrm(): boolean {
    return this.section === 'opportunities' || this.section === 'clients';
  }

  private projectName(id: string): string {
    const row = this.projects.find((item: DataRecord) => text(item, 'id') === id);
    return row ? [text(row, 'code'), text(row, 'name')].filter((part: string) => !!part).join(' · ') : '关联项目';
  }

  private contactName(id: string): string {
    const row = this.suppliers.find((item: DataRecord) => text(item, 'id') === id);
    return row ? text(row, 'name') : '关联供应商';
  }

  private clientName(id: string): string {
    const row = commerceRecords(this.data, 'clients').find((item: DataRecord) => text(item, 'id') === id);
    return row ? text(row, 'name') : '关联客户';
  }

  private currency(row: DataRecord): string {
    if (this.section === 'opportunities') {
      const cents = row['expectedCents'];
      return typeof cents === 'number' && Number.isSafeInteger(cents) ? '¥ ' + formatMoney(cents) : '待核对';
    }
    const value = row['amount'];
    return typeof value === 'number' && Number.isFinite(value) ? '¥ ' + formatMoney(Math.round(value * 100)) : '待核对';
  }

  private async load(): Promise<boolean> {
    const scope = this.scope;
    const epoch = this.epoch;
    if (!this.current(scope, epoch) || this.loading) return false;
    this.loading = true;
    this.error = '';
    try {
      const reply = await app.client.workspaceGet(this.isCrm() ? CRM : OPERATIONS);
      if (!this.current(scope, epoch)) return false;
      if (this.isCrm() && (reply['ok'] !== true || typeof reply['revision'] !== 'number' ||
          !Number.isSafeInteger(reply['revision']))) throw new LedgerError('无法读取商务数据，请核对工作台版本。', 422);
      this.data = reply;
      const cachedProjects = app.snapshot.records.filter((item: DataRecord) => text(item, 'kind') === 'project');
      this.projects = cachedProjects.concat(commerceRecords(reply, 'projects').filter((project: DataRecord) =>
        !cachedProjects.some((item: DataRecord) => text(item, 'id') === text(project, 'id'))));
      this.suppliers = app.snapshot.records.filter((item: DataRecord) => text(item, 'kind') === 'contact' &&
        text(item, 'role') === '供应商');
      if (this.section === 'opportunities') this.rows = commerceRecords(reply, 'opportunities');
      else if (this.section === 'clients') this.rows = commerceRecords(reply, 'clients');
      else if (this.section === 'procurement') this.rows = commerceRecords(reply, 'purchaseOrders').concat(commerceRecords(reply, 'bids'));
      else this.rows = commerceRecords(reply, 'deliveries');
      this.loaded = true;
      if (this.recordId && this.selected()) {
        if (this.mode === 'list') this.mode = 'detail';
      } else if (this.mode === 'detail') {
        this.recordId = '';
        this.mode = 'list';
      }
      return true;
    } catch (error) {
      if (!this.current(scope, epoch)) return false;
      const reason = error as LedgerError;
      if (reason.status === 401) app.lock();
      else {
        if (reason.status === 403) {
          this.data = {};
          this.rows = [];
          this.projects = [];
          this.suppliers = [];
          this.loaded = false;
          this.recordId = '';
          this.mode = 'list';
          this.form = '';
        }
        this.error = reason.message || '暂时无法读取此模块。';
      }
      return false;
    } finally {
      if (this.current(scope, epoch)) this.loading = false;
    }
  }

  private selected(): DataRecord | undefined {
    return this.rows.find((item: DataRecord) => text(item, 'id') === this.recordId);
  }

  private permits(permission: string): boolean {
    const rights = this.data['permissions'];
    if (this.isCrm()) return Array.isArray(rights) && (rights as string[]).includes(permission);
    if (!rights || Array.isArray(rights) || typeof rights !== 'object') return false;
    const area = (rights as DataRecord)[this.section];
    return !!area && typeof area === 'object' && (area as DataRecord)[permission] === true;
  }

  private formValues(): string {
    return JSON.stringify([this.title, this.notes, this.date, this.amount, this.link, this.projectId,
      this.supplierId, this.clientId, this.stage, this.quoteLines, this.brief, this.phone, this.email]);
  }

  private start(form: string, row?: DataRecord): void {
    if (this.writing || this.loading) return;
    this.form = form;
    this.formTarget = row ? text(row, 'id') : '';
    this.title = row && ['client', 'bid', 'order', 'version'].includes(form) ? text(row, 'title') || text(row, 'name') : '';
    this.notes = form === 'client' && row ? text(row, 'notes') : '';
    this.date = row && form === 'followup' ? text(row, 'followUpDate') : '';
    this.amount = row && form === 'bid' ? text(row, 'amount') : '';
    this.link = '';
    this.projectId = row ? text(row, 'projectId') : '';
    this.supplierId = row ? text(row, 'supplierId') : '';
    this.clientId = row && form === 'stage' ? text(row, 'clientId') : '';
    this.stage = row && form === 'stage' ? text(row, 'stage') : 'brief';
    this.quoteId = '';
    this.quoteLines = [];
    this.masterId = '';
    this.brief = {};
    this.phone = '';
    this.email = '';
    if (form === 'brief' && row && row['brief'] && typeof row['brief'] === 'object') {
      this.brief = JSON.parse(JSON.stringify(row['brief'])) as DataRecord;
    }
    this.baseRevision = Number(this.data['revision']);
    this.notice = '';
    this.error = '';
    this.refreshRequired = false;
    this.startValues = this.formValues();
    this.mode = 'form';
  }

  private blankQuoteLine(): CommerceQuoteLine {
    return { rowId: util.generateRandomUUID(), service: '', unit: '项', quantity: '1', price: '' };
  }

  private startQuote(row: DataRecord, quote?: DataRecord): void {
    this.start('quote', row);
    if (this.mode !== 'form' || this.form !== 'quote') return;
    this.quoteId = quote ? text(quote, 'id') : '';
    this.title = quote ? text(quote, 'title') : '';
    this.notes = quote ? text(quote, 'notes') : '';
    if (quote && Array.isArray(quote['items'])) {
      this.quoteLines = (quote['items'] as DataRecord[]).map((line: DataRecord): CommerceQuoteLine => ({
        rowId: util.generateRandomUUID(), service: text(line, 'service'), unit: text(line, 'unit'),
        quantity: text(line, 'quantity'), price: String(Number(line['unitPriceCents']) / 100)
      }));
    }
    if (!this.quoteLines.length) this.quoteLines = [this.blankQuoteLine()];
    this.startValues = this.formValues();
  }

  private editQuoteLine(id: string, key: string, value: string): void {
    this.quoteLines = this.quoteLines.map((line: CommerceQuoteLine): CommerceQuoteLine => {
      if (line.rowId !== id) return line;
      return { rowId: id, service: key === 'service' ? value : line.service,
        unit: key === 'unit' ? value : line.unit, quantity: key === 'quantity' ? value : line.quantity,
        price: key === 'price' ? value : line.price };
    });
  }

  private setBriefField(key: string, value: string): void {
    const draft = JSON.parse(JSON.stringify(this.brief)) as DataRecord;
    draft[key] = value;
    this.brief = draft;
  }

  private startMaster(kind: string, client: DataRecord, item?: DataRecord): void {
    this.start(kind, client);
    if (this.mode !== 'form' || this.form !== kind) return;
    this.masterId = item ? text(item, 'id') : '';
    this.title = item ? text(item, 'name') : '';
    this.notes = item ? text(item, 'notes') : '';
    this.phone = item ? text(item, 'phone') : '';
    this.email = item ? text(item, 'email') : '';
    this.startValues = this.formValues();
  }

  private async back(): Promise<void> {
    if (this.writing || this.dateOpen) return;
    if (this.mode === 'form' && this.formValues() !== this.startValues) {
      const scope = this.scope;
      const epoch = this.epoch;
      try {
        const result = await this.getUIContext().getPromptAction().showDialog({
          title: '放弃未保存的修改？',
          buttons: [{ text: '继续填写', color: $r('app.color.accent') }, { text: '放弃', color: $r('app.color.text_secondary') }]
        });
        if (!this.current(scope, epoch) || result.index !== 1) return;
      } catch (_) {
        return;
      }
    }
    if (this.mode === 'detail') {
      this.recordId = '';
      this.mode = 'list';
    } else {
      this.mode = this.recordId ? 'detail' : 'list';
    }
    this.form = '';
    this.error = '';
    this.notice = '';
  }

  private pickDate(): void {
    if (this.dateOpen || this.writing) return;
    const scope = this.scope;
    const epoch = this.epoch;
    const form = this.form;
    this.dateOpen = true;
    try {
      this.getUIContext().showDatePickerDialog({
        start: calendarStart(), end: calendarEnd(), selected: pickerDate(this.date),
        lunar: false, showTime: false, mode: DatePickerMode.DATE,
        onDateAccept: (value: Date) => {
          if (this.current(scope, epoch) && this.form === form && this.mode === 'form') this.date = pickedValue(value);
        },
        onDidDisappear: () => { if (epoch === this.epoch) this.dateOpen = false; }
      });
    } catch (_) {
      this.dateOpen = false;
      this.error = '日期选择器暂未打开。';
    }
  }

  private async write(action: DataRecord, confirmation: string, focus: string = ''): Promise<void> {
    const scope = this.scope;
    const epoch = this.epoch;
    if (this.writing || this.loading || !this.current(scope, epoch)) return;
    this.writing = true;
    this.error = '';
    try {
      const reply = await app.client.workspacePost(this.isCrm() ? CRM : OPERATIONS, action);
      if (!this.current(scope, epoch)) return;
      if (reply['ok'] !== true || !text(reply, 'id')) throw new LedgerError('尚未确认操作结果，请刷新后核对。');
      const target = focus || text(reply, 'id');
      this.form = '';
      this.recordId = target;
      this.mode = 'detail';
      const updated = await this.load();
      if (!this.current(scope, epoch)) return;
      if (!updated) {
        this.recordId = '';
        this.mode = 'list';
      }
      this.notice = confirmation + (updated ? '' : '刷新未完成，请稍后核对。');
      if (updated && text(action, 'action') === 'mark_won' && app.client.session.isWorkspaceOwner) {
        const won = this.selected();
        if (won && text(won, 'projectId') && text(won, 'projectId') === text(reply, 'projectId')) {
          await this.openWonBudget(won);
        }
      }
    } catch (error) {
      if (!this.current(scope, epoch)) return;
      const reason = error as LedgerError;
      if (reason.status === 401) app.lock();
      else {
        this.refreshRequired = reason.status === 409 || !reason.status;
        if (this.refreshRequired) await this.load();
        if (this.current(scope, epoch)) {
          this.error = this.refreshRequired ?
            (reason.status === 409 ? '记录已变化，请核对最新数据后重新操作。' : '操作未确认，请刷新核对后再决定是否重试。') :
            (reason.message || '未能保存，请核对信息。');
        }
      }
    } finally {
      if (this.current(scope, epoch)) this.writing = false;
    }
  }

  private async confirm(action: DataRecord, title: string, response: string, focus: string = '',
    message: string = '请核对记录及上述操作。'): Promise<void> {
    const scope = this.scope;
    const epoch = this.epoch;
    if (this.writing || this.loading || !this.current(scope, epoch)) return;
    this.writing = true;
    let accepted = false;
    try {
      const reply = await this.getUIContext().getPromptAction().showDialog({
        title: title, message: message,
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '确认', color: $r('app.color.accent') }]
      });
      accepted = reply.index === 1;
    } catch (_) {
    } finally {
      if (this.current(scope, epoch)) this.writing = false;
    }
    if (accepted && this.current(scope, epoch)) await this.write(action, response, focus);
  }

  private submit(): void {
    if (this.refreshRequired || this.mode !== 'form') return;
    const row = this.selected();
    const id = this.formTarget;
    const title = this.title.trim();
    const notes = this.notes.trim();
    const revision = this.baseRevision;
    const key = this.form;
    let action: DataRecord = {};
    let success = '已保存。';
    let focus = '';
    try {
      if (key === 'client') {
        if (!title && !this.clientId) throw new LedgerError('请输入客户名称或选择账本往来方。', 400);
        action = { 'action': 'save_client', 'id': id, 'contactId': this.clientId, 'name': title, 'notes': notes, 'revision': revision };
      } else if (['person', 'brand', 'department'].includes(key)) {
        if (!title || !id) throw new LedgerError('请填写档案名称。', 400);
        action = { 'action': 'save_' + key, 'id': this.masterId, 'clientId': id, 'name': title,
          'notes': notes, 'revision': revision };
        if (key === 'person') {
          action['phone'] = this.phone.trim();
          action['email'] = this.email.trim();
        }
        focus = id;
      } else if (key === 'opportunity') {
        if (!title || !this.clientId) throw new LedgerError('请填写商机名称并选择客户。', 400);
        action = { 'action': 'save_opportunity', 'title': title, 'clientId': this.clientId,
          'stage': this.stage, 'note': notes, 'followUpDate': this.date, 'revision': revision };
        if (this.amount.trim()) action['expectedCents'] = parseCents(this.amount, true);
      } else if (key === 'stage') {
        action = { 'action': 'save_opportunity', 'id': id, 'stage': this.stage, 'revision': revision };
        focus = id;
      } else if (key === 'brief') {
        action = { 'action': 'save_brief', 'id': id, 'brief': this.brief, 'revision': revision };
        focus = id;
      } else if (key === 'followup') {
        if (!notes) throw new LedgerError('请填写跟进记录。', 400);
        action = { 'action': 'save_followup', 'id': id, 'kind': 'other', 'note': notes, 'followUpDate': this.date, 'revision': revision };
        focus = id;
      } else if (key === 'lost') {
        if (!notes) throw new LedgerError('请填写输单原因。', 400);
        action = { 'action': 'mark_lost', 'id': id, 'lossReason': notes, 'revision': revision };
        focus = id;
      } else if (key === 'quote') {
        if (!title || this.quoteLines.length === 0) throw new LedgerError('请填写报价名称和服务明细。', 400);
        const items = this.quoteLines.map((line: CommerceQuoteLine): DataRecord => {
          const quantity = line.quantity.trim();
          if (!line.service.trim() || !/^\d{1,6}(\.\d{1,3})?$/.test(quantity) || Number(quantity) <= 0) {
            throw new LedgerError('请填写服务名称与有效数量，数量最多保留三位小数。', 400);
          }
          return { 'service': line.service.trim(), 'unit': line.unit.trim() || '项', 'quantity': quantity,
            'unitPriceCents': parseCents(line.price, true) };
        });
        action = { 'action': 'save_quote', 'id': this.quoteId, 'opportunityId': id, 'title': title, 'notes': notes,
          'items': items, 'revision': revision };
        focus = id;
      } else if (key === 'bid') {
        if (!title || !this.projectId || !this.supplierId) throw new LedgerError('请填写报价名称并选择项目、供应商。', 400);
        parseCents(this.amount);
        action = { 'action': 'save_bid', 'id': id, 'projectId': this.projectId, 'supplierId': this.supplierId,
          'title': title, 'amount': this.amount.trim(), 'notes': notes };
      } else if (key === 'order') {
        action = { 'action': 'create_order', 'bidId': id, 'title': title, 'due': this.date, 'notes': notes };
        success = '已建立计划采购单。';
      } else if (key === 'delivery' || key === 'version') {
        if (!title || !this.projectId || !this.link.trim()) throw new LedgerError('请填写交付名称、项目和成果链接。', 400);
        action = { 'action': 'publish_delivery', 'packageId': row && key === 'version' ? text(row, 'packageId') : '',
          'projectId': this.projectId, 'title': title, 'link': this.link.trim(), 'notes': notes };
        success = '已提交交付版本，待验收。';
      } else if (key === 'accept' || key === 'changes') {
        if (key === 'changes' && !notes) throw new LedgerError('请填写修改意见。', 400);
        action = { 'action': 'review_delivery', 'id': id, 'status': key === 'accept' ? 'accepted' : 'needsChanges', 'feedback': notes };
        focus = id;
      } else {
        return;
      }
      this.confirm(action, '确认提交？', success, focus);
    } catch (error) {
      this.error = (error as Error).message;
    }
  }

  private rowsShown(): DataRecord[] {
    const query = this.query.trim().toLowerCase();
    return this.rows.filter((row: DataRecord) => [text(row, 'title'), text(row, 'name'), text(row, 'owner'),
      text(row, 'projectId') ? this.projectName(text(row, 'projectId')) : '',
      text(row, 'clientId') ? this.clientName(text(row, 'clientId')) : '',
      text(row, 'supplierId') ? this.contactName(text(row, 'supplierId')) : ''].join(' ').toLowerCase().includes(query));
  }

  private versionIsLatest(row: DataRecord): boolean {
    return !this.rows.some((candidate: DataRecord) => text(candidate, 'packageId') === text(row, 'packageId') &&
      Number(candidate['version']) > Number(row['version']));
  }

  private quoteVersion(id: string): DataRecord[] {
    return commerceRecords(this.data, 'quotes').filter((quote: DataRecord) => text(quote, 'opportunityId') === id)
      .sort((a: DataRecord, b: DataRecord) => Number(b['version']) - Number(a['version']));
  }

  private projectReadable(id: string): boolean {
    return !!id && this.projects.some((row: DataRecord) => text(row, 'id') === id);
  }

  private async openWonBudget(row: DataRecord): Promise<void> {
    const scope = this.scope;
    const epoch = this.epoch;
    const projectId = text(row, 'projectId');
    if (!this.current(scope, epoch) || !projectId || !app.client.session.isWorkspaceOwner) return;
    try {
      if (!app.snapshot.records.some((record: DataRecord) => text(record, 'kind') === 'project' && text(record, 'id') === projectId)) {
        await app.refresh();
      }
      if (!this.current(scope, epoch) || this.recordId !== text(row, 'id')) return;
      if (!app.snapshot.records.some((record: DataRecord) => text(record, 'kind') === 'project' && text(record, 'id') === projectId)) {
        this.error = '项目已创建，工作台仍在同步。请稍后再打开预算。';
        return;
      }
      const quote = this.quoteVersion(text(row, 'id')).find((item: DataRecord) =>
        text(item, 'status') === 'approved' && item['current'] === true);
      const params: WonBudgetRoute = { projectId: projectId, quoteCents: quote ? Number(quote['amountCents']) : 0,
        promptAnalysis: true };
      await this.getUIContext().getRouter().pushUrl({ url: 'pages/Partnerships', params: params });
    } catch (_) {
      if (this.current(scope, epoch)) this.error = '项目已创建，预算暂未打开，请稍后重试。';
    }
  }

  private openProject(id: string): void {
    if (!this.projectReadable(id)) return;
    const params: ProjectRoute = { projectId: id };
    router.pushUrl({ url: 'pages/ProjectLifecycle', params: params }).catch(() => {
      if (!this.locked) this.error = '项目页暂未打开。';
    });
  }

  @Builder
  Action(label: string, action: () => void) {
    Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL }).constraintSize({ minHeight: 44 })
      .fontColor($r('app.color.accent')).enabled(!this.writing && !this.loading)
      .onClick(action)
  }

  @Builder
  Card(row: DataRecord) {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 6 }) {
        Text(text(row, 'title') || text(row, 'name')).fontSize(17).lineHeight(25).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%').textAlign(TextAlign.Start)
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        if (this.section === 'opportunities') {
          Text(this.clientName(text(row, 'clientId')) + ' · ' + (LABELS[text(row, 'stage')] || '待核对'))
            .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
          Text(this.currency(row)).fontSize(16).fontColor($r('app.color.text_primary')).width('100%').textAlign(TextAlign.Start)
        } else if (!this.isCrm()) {
          Text(this.projectName(text(row, 'projectId')) + ' · ' + (LABELS[text(row, 'status')] || '待核对'))
            .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
          if (this.section === 'procurement') {
            Text(this.currency(row)).fontSize(16).fontColor($r('app.color.text_primary')).width('100%').textAlign(TextAlign.Start)
          }
        } else if (row['ledgerMissing'] === true) {
          Text('原账本往来方待核对').fontSize(13).fontColor($r('app.color.warning_text')).width('100%')
        }
      }.alignItems(HorizontalAlign.Start).width('100%')
    }.width('100%').padding(16).borderRadius(18).backgroundColor($r('app.color.surface')).onClick(() => {
      this.recordId = text(row, 'id'); this.mode = 'detail'; this.notice = ''; this.error = '';
    })
  }

  @Builder
  ListContent() {
    Row({ space: 8 }) {
      TextInput({ text: this.query, placeholder: '搜索名称、项目或关联方' }).layoutWeight(1).height(46)
        .fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface'))
        .onChange((value: string) => { this.query = value; })
      this.Action(this.loading ? '读取中' : '刷新', () => { this.load(); })
    }.width('100%')
    if (this.loaded && this.rowsShown().length === 0) {
      LedgerEmpty({ title: this.query ? '没有匹配记录' : '本模块暂无记录',
        subtitle: this.query ? '可清除搜索后查看全部。' : '已获授权的工作台记录会显示在这里。' })
      if (this.query) { this.Action('清除搜索', () => { this.query = ''; }) }
    }
    ForEach(this.rowsShown(), (row: DataRecord) => { this.Card(row) }, (row: DataRecord) => text(row, 'id'))
  }

  @Builder
  Opportunity(row: DataRecord) {
    LedgerInfoRow({ label: '客户', value: this.clientName(text(row, 'clientId')) })
    if (row['ledgerMissing'] !== true && text(row, 'clientId')) {
      this.Action('查看客户档案', () => { this.onRelated('clients', text(row, 'clientId')); })
    }
    LedgerInfoRow({ label: '预计金额', value: this.currency(row) })
    if (text(row, 'owner')) { LedgerInfoRow({ label: '负责人', value: text(row, 'owner') }) }
    if (text(row, 'followUpDate')) { LedgerInfoRow({ label: '下次跟进', value: text(row, 'followUpDate') }) }
    if (text(row, 'note')) { LedgerInfoRow({ label: '跟进说明', value: text(row, 'note') }) }
    if (row['brief'] && typeof row['brief'] === 'object') {
      LedgerHeading({ title: '客户 Brief' })
      ForEach(Object.keys(BRIEF_LABELS).filter((key: string) => !!text(row['brief'] as DataRecord, key)),
        (key: string) => {
          LedgerInfoRow({ label: BRIEF_LABELS[key], value: text(row['brief'] as DataRecord, key) })
        }, (key: string) => key)
    }
    if (this.projectReadable(text(row, 'projectId'))) {
      this.Action('打开关联项目', () => { this.openProject(text(row, 'projectId')); })
      if (app.client.session.isWorkspaceOwner) {
        this.Action('分析项目预算', () => { this.openWonBudget(row); })
      }
    }
    if (row['canEdit'] === true) {
      Row({ space: 10 }) {
        this.Action('调整商机阶段', () => { this.start('stage', row); })
        this.Action('编辑客户 Brief', () => { this.start('brief', row); })
      }
    }
    if (row['canApprove'] === true && this.permits('sales.approve')) {
      this.Action('记录输单原因', () => { this.start('lost', row); })
    }
    LedgerHeading({ title: '跟进记录' })
    ForEach(commerceRecords(this.data, 'activities').filter((item: DataRecord) => text(item, 'opportunityId') === text(row, 'id')),
      (item: DataRecord) => {
        LedgerInfoRow({ label: text(item, 'date') + ' · ' + text(item, 'actorName'), value: text(item, 'note') })
      }, (item: DataRecord) => text(item, 'id'))
    LedgerHeading({ title: '报价版本' })
    if (this.quoteVersion(text(row, 'id')).length === 0 && row['canEdit'] === true) {
      this.Action('新建报价草稿', () => { this.startQuote(row); })
    }
    ForEach(this.quoteVersion(text(row, 'id')), (quote: DataRecord) => {
      Column({ space: 8 }) {
        Text('V' + text(quote, 'version') + ' · ' + text(quote, 'title')).fontSize(16)
          .fontColor($r('app.color.text_primary')).width('100%')
        Text((LABELS[text(quote, 'status')] || '待核对') + ' · ' + this.quoteAmount(quote))
          .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').wordBreak(WordBreak.BREAK_ALL)
        if (Array.isArray(quote['items'])) {
          ForEach(quote['items'] as DataRecord[], (line: DataRecord) => {
            Text(text(line, 'service') + ' · ' + text(line, 'quantity') + ' ' + text(line, 'unit'))
              .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
          })
        }
        if (quote['current'] === true) {
          if (row['canEdit'] === true && text(quote, 'status') === 'draft') {
            this.Action('编辑此版草稿', () => { this.startQuote(row, quote); })
            this.Action('提交报价审批', () => { this.quoteCommand('submit_quote', quote, row, '提交报价审批？'); })
          }
          if (row['canApprove'] === true && this.permits('sales.approve') && text(quote, 'status') === 'submitted') {
            this.Action('批准此版报价', () => { this.quoteCommand('approve_quote', quote, row, '批准此版报价？'); })
          }
          if (row['canEdit'] === true && ['submitted', 'approved'].includes(text(quote, 'status'))) {
            this.Action('创建报价修订版', () => { this.quoteCommand('revise_quote', quote, row, '创建报价修订版？'); })
          }
          if (row['canApprove'] === true && this.permits('sales.approve') && this.permits('project.write') &&
            this.permits('project.read') && text(quote, 'status') === 'approved') {
            this.Action('赢单并创建项目', () => {
              this.confirm({ 'action': 'mark_won', 'id': text(row, 'id'), 'revision': Number(this.data['revision']) },
                '确认赢单并建立项目？', '已确认赢单并建立项目。', text(row, 'id'), '将建立项目主档。合同和流水金额由后续业务操作确认。');
            })
          }
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(14).borderRadius(14)
        .backgroundColor($r('app.color.input_surface'))
    }, (quote: DataRecord) => text(quote, 'id'))
  }

  private quoteCommand(action: string, quote: DataRecord, row: DataRecord, title: string): void {
    this.confirm({ 'action': action, 'id': text(quote, 'id'), 'revision': Number(this.data['revision']) },
      title, '报价状态已更新。', text(row, 'id'));
  }

  private quoteAmount(quote: DataRecord): string {
    const cents = quote['amountCents'];
    return typeof cents === 'number' && Number.isSafeInteger(cents) ? '¥ ' + formatMoney(cents) : '金额待核对';
  }

  @Builder
  Customer(row: DataRecord) {
    if (text(row, 'notes')) { LedgerInfoRow({ label: '客户备注', value: text(row, 'notes') }) }
    LedgerHeading({ title: '联系人' })
    ForEach(commerceRecords(this.data, 'people').filter((person: DataRecord) => text(person, 'clientId') === text(row, 'id')),
      (person: DataRecord) => {
        Row({ space: 6 }) {
          Column() {
            LedgerInfoRow({ label: text(person, 'name'), value: [text(person, 'phone'), text(person, 'email')]
              .filter((part: string) => !!part).join(' · ') || '联系方式待补充' })
          }.layoutWeight(1)
          if (this.permits('sales.write') && row['ledgerMissing'] !== true) {
            this.Action('编辑', () => { this.startMaster('person', row, person); })
          }
        }.width('100%')
      }, (person: DataRecord) => text(person, 'id'))
    if (this.permits('sales.write') && row['ledgerMissing'] !== true) {
      this.Action('新建联系人', () => { this.startMaster('person', row); })
    }
    LedgerHeading({ title: '品牌及部门' })
    ForEach(commerceRecords(this.data, 'brands').filter((item: DataRecord) => text(item, 'clientId') === text(row, 'id')),
      (item: DataRecord) => {
        this.MasterRow('品牌', 'brand', row, item)
      }, (item: DataRecord) => text(item, 'id'))
    ForEach(commerceRecords(this.data, 'departments').filter((item: DataRecord) => text(item, 'clientId') === text(row, 'id')),
      (item: DataRecord) => {
        this.MasterRow('部门', 'department', row, item)
      }, (item: DataRecord) => text(item, 'id'))
    if (this.permits('sales.write') && row['ledgerMissing'] !== true) {
      Row({ space: 10 }) {
        this.Action('新建品牌', () => { this.startMaster('brand', row); })
        this.Action('新建部门', () => { this.startMaster('department', row); })
      }.width('100%')
    }
    LedgerHeading({ title: '关联商机' })
    ForEach(commerceRecords(this.data, 'opportunities').filter((item: DataRecord) => text(item, 'clientId') === text(row, 'id')),
      (item: DataRecord) => {
        this.Action(text(item, 'title'), () => { this.onRelated('opportunities', text(item, 'id')); })
      }, (item: DataRecord) => text(item, 'id'))
  }

  @Builder
  MasterRow(label: string, kind: string, client: DataRecord, item: DataRecord) {
    Row({ space: 8 }) {
      Text(label + ' · ' + text(item, 'name')).fontSize(15).fontColor($r('app.color.text_primary')).layoutWeight(1)
      if (this.permits('sales.write') && client['ledgerMissing'] !== true) {
        this.Action('编辑', () => { this.startMaster(kind, client, item); })
      }
    }.width('100%')
  }

  @Builder
  Operations(row: DataRecord) {
    LedgerInfoRow({ label: '项目', value: this.projectName(text(row, 'projectId')) })
    if (this.projectReadable(text(row, 'projectId'))) {
      this.Action('打开关联项目', () => { this.openProject(text(row, 'projectId')); })
    }
    if (this.section === 'procurement') {
      LedgerInfoRow({ label: '供应商', value: this.contactName(text(row, 'supplierId')) })
      EnterpriseEntry({ scene: 'risk', keyword: this.contactName(text(row, 'supplierId')) })
      LedgerInfoRow({ label: '金额', value: this.currency(row) })
      if (text(row, 'due')) { LedgerInfoRow({ label: '约定日期', value: text(row, 'due') }) }
      if (text(row, 'notes')) { LedgerInfoRow({ label: '采购说明', value: text(row, 'notes') }) }
      if (text(row, 'supplierAcknowledgedAt')) {
        LedgerInfoRow({ label: '供应商确认收到', value: text(row, 'supplierAcknowledgedAt').slice(0, 10) })
      }
      if (text(row, 'status') === 'open' && this.permits('canEdit')) {
        this.Action('编辑供应商报价', () => { this.start('bid', row); })
      }
    } else {
      LedgerInfoRow({ label: '版本', value: 'V' + text(row, 'version') })
      LedgerInfoRow({ label: '成果链接', value: text(row, 'link') })
      if (text(row, 'notes')) { LedgerInfoRow({ label: '交付说明', value: text(row, 'notes') }) }
      if (text(row, 'feedback')) { LedgerInfoRow({ label: '验收反馈', value: text(row, 'feedback') }) }
      if (text(row, 'status') === 'toReview' && this.versionIsLatest(row) && this.permits('canApprove')) {
        this.Action('提交修改意见', () => { this.start('changes', row); })
      }
    }
  }

  @Builder
  Detail(row: DataRecord) {
    Column({ space: 12 }) {
      Text(text(row, 'title') || text(row, 'name')).fontSize(24).lineHeight(34).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).width('100%')
      if (text(row, 'status') || text(row, 'stage')) {
        LedgerStatus({ label: LABELS[text(row, 'status') || text(row, 'stage')] || '待核对' })
      }
      if (this.section === 'opportunities') {
        this.Opportunity(row)
      } else if (this.section === 'clients') {
        this.Customer(row)
        EnterpriseEntry({ scene: 'identity', keyword: text(row, 'name') })
      } else {
        this.Operations(row)
      }
    }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface')).alignItems(HorizontalAlign.Start)
  }

  @Builder
  SelectField(label: string, value: string, options: DataRecord[], select: (row: DataRecord) => void) {
    Column({ space: 8 }) {
      Text(label).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      if (options.length > 0) {
        Select(options.map((item: DataRecord): SelectOption => ({ value: text(item, 'name') })))
          .value(value || '请选择').width('100%').constraintSize({ minHeight: 48 })
          .onSelect((index: number) => { if (options[index]) select(options[index]); })
      } else {
        Text('暂无可选记录').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      }
    }.width('100%').margin({ bottom: 16 })
  }

  @Builder
  QuoteLines() {
    LedgerHeading({ title: '服务明细' })
    ForEach(this.quoteLines, (line: CommerceQuoteLine) => {
      Column() {
        FormField({ label: '服务名称', value: line.service, placeholder: '例如现场摄影',
          onValueChange: (value: string) => { this.editQuoteLine(line.rowId, 'service', value); } })
        FormField({ label: '数量', value: line.quantity, placeholder: '最多三位小数', inputType: InputType.NUMBER_DECIMAL,
          onValueChange: (value: string) => { this.editQuoteLine(line.rowId, 'quantity', value); } })
        FormField({ label: '计量单位', value: line.unit, placeholder: '例如天、条或项',
          onValueChange: (value: string) => { this.editQuoteLine(line.rowId, 'unit', value); } })
        FormField({ label: '单价（元）', value: line.price, placeholder: '请输入单价', inputType: InputType.NUMBER_DECIMAL,
          onValueChange: (value: string) => { this.editQuoteLine(line.rowId, 'price', value); } })
        if (this.quoteLines.length > 1) {
          this.Action('移除此服务项', () => {
            this.quoteLines = this.quoteLines.filter((item: CommerceQuoteLine) => item.rowId !== line.rowId);
          })
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(14).margin({ bottom: 12 }).borderRadius(14)
        .backgroundColor($r('app.color.canvas'))
    }, (line: CommerceQuoteLine) => line.rowId)
    if (this.quoteLines.length < 80) {
      this.Action('添加服务项', () => { this.quoteLines = this.quoteLines.concat([this.blankQuoteLine()]); })
    }
  }

  @Builder
  Editor() {
    Column() {
      if (['client', 'opportunity', 'quote', 'bid', 'order', 'delivery', 'version', 'person', 'brand', 'department'].includes(this.form)) {
        FormField({ label: this.form === 'client' ? '客户名称' : this.form === 'quote' ? '报价名称' : '名称',
          value: this.title, placeholder: '请输入', readOnly: this.form === 'client' && !!this.formTarget,
          onValueChange: (value: string) => { this.title = value; if (this.form === 'client') this.clientId = ''; } })
      }
      if (this.form === 'client' && !this.formTarget) {
        this.SelectField('关联原账本往来方（可选）', this.title, commerceRecords(this.data, 'ledgerContacts'),
          (row: DataRecord) => { this.title = text(row, 'name'); this.clientId = text(row, 'id'); })
      }
      if (this.form === 'opportunity') {
        this.SelectField('客户', this.clientId ? this.clientName(this.clientId) : '',
          commerceRecords(this.data, 'clients').filter((item: DataRecord) => item['ledgerMissing'] !== true),
          (row: DataRecord) => { this.clientId = text(row, 'id'); })
      }
      if (['opportunity', 'stage'].includes(this.form)) {
        Column({ space: 8 }) {
          Text('商机阶段').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
          Select(STAGE_NAMES.map((label: string): SelectOption => ({ value: label })))
            .value(STAGE_NAMES[STAGES.indexOf(this.stage)] || STAGE_NAMES[0]).width('100%')
            .onSelect((index: number) => { this.stage = STAGES[index]; })
        }.width('100%').margin({ bottom: 16 })
      }
      if (['bid', 'delivery'].includes(this.form)) {
        this.SelectField('关联项目', this.projectId ? this.projectName(this.projectId) : '', this.projects,
          (row: DataRecord) => { this.projectId = text(row, 'id'); })
      }
      if (this.form === 'bid') {
        this.SelectField('供应商', this.supplierId ? this.contactName(this.supplierId) : '', this.suppliers,
          (row: DataRecord) => { this.supplierId = text(row, 'id'); })
      }
      if (['opportunity', 'bid'].includes(this.form)) {
        FormField({ label: '金额（元）', value: this.amount, placeholder: '请输入金额', inputType: InputType.NUMBER_DECIMAL,
          onValueChange: (value: string) => { this.amount = value; } })
      }
      if (['opportunity', 'followup', 'order'].includes(this.form)) {
        FormDate({ label: this.form === 'order' ? '约定日期' : '下次跟进日期', value: this.date, optional: true,
          onPick: () => { this.pickDate(); }, onClear: () => { this.date = ''; } })
      }
      if (['delivery', 'version'].includes(this.form)) {
        FormField({ label: '成果链接', value: this.link, placeholder: '粘贴经授权的成果链接',
          onValueChange: (value: string) => { this.link = value; } })
      }
      if (this.form === 'quote') { this.QuoteLines() }
      if (this.form === 'person') {
        FormField({ label: '电话', value: this.phone, placeholder: '选填',
          onValueChange: (value: string) => { this.phone = value; } })
        FormField({ label: '邮箱', value: this.email, placeholder: '选填',
          onValueChange: (value: string) => { this.email = value; } })
      }
      if (this.form === 'brief') {
        ForEach(Object.keys(BRIEF_LABELS), (key: string) => {
          FormNote({ label: BRIEF_LABELS[key], value: text(this.brief, key), maxLength: 2000,
            onValueChange: (value: string) => { this.setBriefField(key, value); } })
        }, (key: string) => key)
      } else if (this.form !== 'stage') {
        FormNote({ label: this.form === 'lost' ? '输单原因' : this.form === 'changes' ? '修改意见' :
          this.form === 'followup' ? '跟进记录' : '说明', value: this.notes, maxLength: 2200,
          onValueChange: (value: string) => { this.notes = value; } })
      }
    }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface')).enabled(!this.writing)
  }

  private listAction(): string {
    if (!this.loaded) return '';
    if (this.section === 'opportunities' && this.permits('sales.write')) return '新建商机';
    if (this.section === 'clients' && this.permits('sales.write')) return '新建客户档案';
    if (this.section === 'procurement' && this.permits('canEdit')) return '登记供应商报价';
    if (this.section === 'delivery' && this.permits('canEdit')) return '登记交付版本';
    return '';
  }

  private detailAction(row: DataRecord): string {
    const status = text(row, 'status');
    if (this.section === 'clients' && this.permits('sales.write') && row['ledgerMissing'] !== true) return '编辑客户档案';
    if (this.section === 'opportunities' && row['canEdit'] === true) return '记录跟进';
    if (this.section === 'procurement') {
      if (status === 'open' && this.permits('canEdit')) return '选用并建立采购单';
      if (this.permits('canApprove') && status === 'planned') return '确认已签订';
      if (this.permits('canApprove') && status === 'signed') return '确认履约';
    }
    if (this.section === 'delivery' && this.versionIsLatest(row)) {
      if (status === 'toReview' && this.permits('canApprove')) return '确认验收';
      if (status === 'needsChanges' && this.permits('canEdit')) return '登记新版本';
    }
    return '';
  }

  private detailActionTap(row: DataRecord): void {
    const status = text(row, 'status');
    if (this.section === 'clients') this.start('client', row);
    else if (this.section === 'opportunities') this.start('followup', row);
    else if (this.section === 'delivery') this.start(status === 'toReview' ? 'accept' : 'version', row);
    else if (status === 'open') this.start('order', row);
    else {
      this.confirm({ 'action': 'advance_order', 'id': text(row, 'id'), 'status': status === 'planned' ? 'signed' : 'received' },
        this.detailAction(row) + '？', '采购单状态已更新。', text(row, 'id'));
    }
  }

  @Builder
  Primary(label: string, action: () => void) {
    Button(this.writing ? '正在提交…' : label).width('100%').constraintSize({ minHeight: 50 })
      .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
      .enabled(!this.writing && !this.loading && (this.mode !== 'form' || !this.refreshRequired)).onClick(action)
  }

  build() {
    Column() {
      Scroll() {
        Column({ space: 12 }) {
          if (this.loading && !this.loaded) {
            LoadingProgress().width(24).height(24).color($r('app.color.accent'))
          }
          if (this.notice || this.error) {
            Text(this.error || this.notice).fontSize(14).lineHeight(22).fontColor(this.error ?
              $r('app.color.warning_text') : $r('app.color.text_secondary')).width('100%')
          }
          if (this.mode === 'form') {
            this.Editor()
          } else if (this.mode === 'detail' && this.selected()) {
            this.Detail(this.selected() as DataRecord)
          } else {
            this.ListContent()
          }
        }.width('100%').constraintSize({ maxWidth: 760 }).alignItems(HorizontalAlign.Start)
          .padding({ left: 20, right: 20, top: 10, bottom: 20 })
      }.width('100%').layoutWeight(1).align(Alignment.Top)
      Column() {
        if (this.mode === 'form') {
          this.Primary('确认提交', () => { this.submit(); })
        } else if (this.mode === 'detail' && this.selected() && this.detailAction(this.selected() as DataRecord)) {
          this.Primary(this.detailAction(this.selected() as DataRecord), () => {
            const row = this.selected();
            if (row) this.detailActionTap(row);
          })
        } else if (this.mode === 'list' && this.listAction()) {
          this.Primary(this.listAction(), () => {
            if (this.section === 'opportunities') this.start('opportunity');
            else if (this.section === 'clients') this.start('client');
            else if (this.section === 'procurement') this.start('bid');
            else this.start('delivery');
          })
        }
      }.width('100%').constraintSize({ maxWidth: 760 }).padding({ left: 20, right: 20, bottom: 12 })
    }.width('100%').height('100%')
  }
}
