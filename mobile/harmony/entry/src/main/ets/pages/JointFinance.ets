import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { chooseFinanceFile, saveFinanceFile } from '../services/FinanceFiles';
import { DataRecord, LedgerError, localDate, text } from '../core/LedgerCore';
import { amountText, checkedAmount, cloudCents, objectRecord, recordList, stringList, updateRecord } from '../core/Collaboration';
import { FINANCE_INVOICES, FINANCE_STAGES, FINANCE_STATES, JOINT_FINANCE_API, canFinanceCall, canFinanceClaim,
  expenseRequest, explainRequest, financeBooks, financeHeadline, financeOwner, financeSettings, headlineAmount,
  invoiceFields, jointBook, payableRows, postingRequest, transferRequest } from '../core/JointFinance';
import { calendarEnd, calendarStart, pickedValue, pickerDate } from '../core/DateFields';
import { percent } from '../core/Partnership';
import { FinanceRoute } from '../components/FinanceSummary';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow } from '../components/LedgerUI';

const TITLES: Record<string, string> = {
  'list': '资金与收益', 'detail': '资金与收益', 'settings': '收款与授权', 'claim': '提交报销', 'call': '共同付款',
  'line': '费用详情', 'pay': '登记对公付款', 'vendorPaid': '登记供应商付款', 'invoice': '核对发票',
  'recognize': '预付款转成本', 'post': '本方记账', 'bind': '关联本地项目', 'entries': '选择流水', 'contacts': '选择往来方'
};
const TRANSFERS: Record<string, string> = { 'pending': '待收款方核实', 'verified': '已核实', 'returned': '已退回' };
const POSTINGS: Record<string, string> = { 'ready': '待核对', 'posted': '已关联', 'check': '需人工核对' };

function yuan(cents: Object): string {
  return Number.isSafeInteger(cents) ? (Number(cents) / 100).toFixed(2) : '';
}

@Entry
@Component
struct JointFinance {
  @StorageLink('locked') @Watch('lockChanged') private locked: boolean = true;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @StorageLink('jointFinanceRevision') private revision: number = 0;
  @State private screen: string = 'list';
  @State private tab: string = '费用';
  @State private busy: string = '';
  @State private message: string = '';
  @State private failed: boolean = false;
  @State private books: DataRecord[] = [];
  @State private book: DataRecord = {};
  @State private line: DataRecord = {};
  @State private posting: DataRecord = {};
  @State private draft: DataRecord = {};
  @State private delegates: string[] = [];
  @State private file: DataRecord = {};
  @State private query: string = '';
  @State private local: DataRecord[] = [];
  private scope: string = '';
  private routeBook: string = '';
  private project: string = '';
  private generation: number = 0;
  private awaiting: boolean = false;
  private dirty: boolean = false;
  private retry: DataRecord = {};
  private retryBody: string = '';
  private scroll: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    const params = this.getUIContext().getRouter().getParams() as FinanceRoute;
    this.routeBook = params?.bookId || '';
    this.project = params?.projectId || '';
    this.local = app.snapshot.records;
    this.load();
  }

  aboutToDisappear(): void {
    this.generation++;
    this.scope = '';
    this.books = [];
    this.local = [];
    this.book = {};
    this.line = {};
    this.posting = {};
    this.reset();
    this.message = '';
    this.busy = '';
  }

  lockChanged(): void {
    if (this.locked) {
      this.aboutToDisappear();
    }
  }

  private valid(token: number): boolean {
    return !!this.scope && this.scope === app.scope && this.generation === token && !this.locked;
  }

  private reset(): void {
    this.draft = {};
    this.delegates = [];
    this.file = {};
    this.dirty = false;
    this.retry = {};
    this.retryBody = '';
  }

  private info(message: string, failed: boolean = false): void {
    this.message = message;
    this.failed = failed;
  }

  private go(screen: string): void {
    this.screen = screen;
    this.info('');
    this.query = '';
    try {
      this.scroll.scrollEdge(Edge.Top);
    } catch (_) {
      // Initial request may resolve before Scroll mounts.
    }
  }

  private async confirm(title: string, message: string, label: string): Promise<boolean> {
    const token = this.generation;
    if (this.busy || this.awaiting || !this.visible || !this.valid(token)) {
      return false;
    }
    this.awaiting = true;
    try {
      const choice = await this.getUIContext().getPromptAction().showDialog({
        title: title, message: message, buttons: [
          { text: '取消', color: $r('app.color.text_secondary') },
          { text: label, color: $r('app.color.accent') }
        ]
      });
      return choice.index === 1 && this.visible && this.valid(token);
    } catch (_) {
      return false;
    } finally {
      this.awaiting = false;
    }
  }

  onBackPress(): boolean {
    if (!this.scope || (!this.busy && !this.awaiting && this.screen === 'list')) {
      return false;
    }
    this.back();
    return true;
  }

  private async back(): Promise<void> {
    if (this.busy || this.awaiting) {
      return;
    }
    if (this.screen === 'list' || (this.screen === 'detail' && (!!this.routeBook || this.books.length === 1))) {
      this.getUIContext().getRouter().back();
      return;
    }
    if (['entries', 'contacts'].includes(this.screen)) {
      this.go('post');
      return;
    }
    if (this.dirty && !await this.confirm('放弃本次修改？', '未提交内容不会保存。', '放弃')) {
      return;
    }
    this.reset();
    if (this.screen === 'detail') {
      this.book = {};
      this.go('list');
    } else if (['vendorPaid', 'invoice', 'recognize'].includes(this.screen)) {
      this.go('line');
    } else {
      this.go('detail');
    }
  }

  private open(book: DataRecord): void {
    this.book = book;
    this.line = {};
    this.posting = {};
    this.reset();
    this.tab = '费用';
    this.go('detail');
  }

  private adopt(response: DataRecord, id: string): void {
    const all = financeBooks(response);
    this.books = all.filter((row: DataRecord): boolean => !this.project || text(row, 'projectId') === this.project);
    const selected = this.books.find((row: DataRecord): boolean => text(row, 'id') === id);
    if (id && !selected) {
      this.book = {};
      this.go('list');
      throw new LedgerError('此协作已不可见，请回到原项目核对。');
    }
    if (selected || this.books.length === 1) {
      this.open(selected || this.books[0]);
    } else {
      this.go('list');
    }
  }

  private async load(): Promise<void> {
    if (this.busy || !this.scope || this.locked || app.offline) {
      this.info('请连接工作台后查看资金。', true);
      return;
    }
    const token = ++this.generation;
    const id = text(this.book, 'id') || this.routeBook;
    this.busy = '正在核对资金…';
    try {
      const result = await app.client.workspacePost(JOINT_FINANCE_API, { action: 'list' });
      if (this.valid(token)) {
        this.adopt(result, id);
      }
    } catch (error) {
      if (this.valid(token)) {
        this.book = {};
        this.books = [];
        this.go('list');
        this.info((error as Error).message || '未读取资金，请稍后重试。', true);
      }
    } finally {
      if (this.valid(token)) {
        this.busy = '';
      }
    }
  }

  private update(key: string, value: string): void {
    this.dirty = true;
    this.draft = updateRecord(this.draft, key, value);
  }

  private edit(screen: string): void {
    this.reset();
    if (screen === 'settings') {
      const bank = objectRecord(this.book['bank']);
      this.draft = { name: text(bank, 'name'), bank: text(bank, 'bank'), account: text(bank, 'account'),
        limit: yuan(this.book['limitCents']), categories: text(this.book, 'categories') };
      this.delegates = stringList(this.book['delegates']);
    } else if (['call', 'claim'].includes(screen)) {
      this.draft = { kind: screen, stage: screen === 'claim' ? 'expense' : 'prepay', invoice: 'pending' };
    } else if (screen === 'invoice') {
      this.draft = { invoice: text(this.line, 'invoice'), invoiceTitle: text(this.line, 'invoiceTitle'), tax: yuan(this.line['taxCents']) };
    } else if (screen === 'post') {
      this.draft = { date: localDate() };
    }
    this.go(screen);
  }

  private changeDelegate(code: string): void {
    this.delegates = this.delegates.includes(code) ?
      this.delegates.filter((value: string): boolean => value !== code) : this.delegates.concat([code]);
    this.dirty = true;
  }

  private async attachment(download: boolean): Promise<void> {
    if (this.busy || !this.scope || this.locked || !this.visible) {
      return;
    }
    const token = ++this.generation;
    this.busy = download ? '正在读取凭证…' : '正在选择凭证…';
    try {
      const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
      if (!context) {
        throw new LedgerError('请重新打开工作台。');
      }
      if (download) {
        const file = await app.client.workspacePost(JOINT_FINANCE_API, { action: 'file', id: text(this.book, 'id'), lineId: text(this.line, 'id') });
        if (!this.valid(token) || !this.visible) {
          return;
        }
        const saved = await saveFinanceFile(context, file, (): boolean => this.valid(token));
        if (saved && this.valid(token)) {
          this.info('已保存，按项目授权范围使用。');
        }
      } else {
        const next = await chooseFinanceFile(context, (): boolean => this.valid(token));
        if (this.valid(token) && text(next, 'name')) {
          this.file = next;
          this.dirty = true;
          this.info('');
        }
      }
    } catch (error) {
      if (this.valid(token)) {
        this.info(error instanceof LedgerError ? error.message : '凭证未处理，请核对文件后重试。', true);
      }
    } finally {
      if (this.valid(token)) {
        this.busy = '';
      }
    }
  }

  private async send(packet: DataRecord, label: string, reason: string): Promise<void> {
    if (!await this.confirm(label + '？', reason, label)) {
      return;
    }
    const token = ++this.generation;
    const id = text(this.book, 'id');
    const action = text(packet, 'action');
    const tab = this.tab;
    let completed = false;
    this.busy = '正在提交…';
    try {
      packet['id'] = id;
      packet['version'] = this.book['version'];
      if (action === 'post') {
        packet['projectId'] = text(this.book, 'projectId');
      }
      const body = JSON.stringify(packet);
      if (this.retryBody !== body) {
        if (action === 'submit') {
          this.busy = '正在整理用途说明…';
          const report = await app.client.workspacePost(JOINT_FINANCE_API, explainRequest(id, packet));
          if (!this.valid(token) || !this.visible) {
            return;
          }
          packet['explanation'] = text(report, 'explanation');
          packet['source'] = text(report, 'source');
        }
        packet['requestId'] = util.generateRandomUUID();
        this.retryBody = body;
        this.retry = packet;
      }
      this.busy = '正在核对版本和权限…';
      const response = await app.client.workspacePost(JOINT_FINANCE_API, this.retry);
      if (!this.valid(token)) {
        return;
      }
      completed = true;
      this.revision++;
      this.adopt(response, id);
      this.tab = tab;
      if (action === 'post') {
        await app.refresh();
        if (!this.valid(token)) {
          return;
        }
        this.local = app.snapshot.records;
      }
      this.info(action === 'post' ? '本方账套已更新。' : '已更新资金记录。实际汇款请使用开户银行。');
    } catch (error) {
      if (this.valid(token)) {
        this.info(completed ? '操作已提交，刷新失败。请先刷新核对，勿重复操作。' :
          (error as Error).message || '结果尚未确认，请刷新核对。', true);
      }
    } finally {
      if (this.valid(token)) {
        this.busy = '';
      }
    }
  }

  private commit(): void {
    try {
      const id = text(this.line, 'id');
      if (this.screen === 'settings') {
        const rules = financeSettings(this.book, this.draft, this.delegates);
        this.send(rules, '保存规则', jointBook(this.book) ?
          '请独立核实发起方对公账户。授权伙伴可申请共同付款，须经发起方审批。' :
          '额度与报销范围将告知承接方。委托服务费单独结算。');
      } else if (['claim', 'call'].includes(this.screen)) {
        const packet = expenseRequest(this.book, this.draft, this.file);
        this.send(packet, this.screen === 'call' ? '提交共同付款' : '提交报销',
          text(packet, 'title') + ' · ' + amountText(packet['amountCents']) +
          '。标题与用途将用于生成说明，请勿填写账号或敏感资料。' +
          (jointBook(this.book) ? '申请生效后全体合伙方可见明细与附件，请确认共享授权。' : '委托方将收到明细与附件。') +
          (financeOwner(this.book) ? '发起方提交后直接生效。' : '待发起方审批。'));
      } else if (this.screen === 'pay') {
        const payment = transferRequest(this.book, text(this.draft, 'code'), text(this.draft, 'ref'),
          text(this.draft, 'amount') || '0');
        this.send(payment, '登记已汇款', '已向 ' + this.person(text(payment, 'code')) + ' 对公汇款 ' +
          amountText(payment['amountCents']) + '？请核对银行凭证，登记不会自动转账。');
      } else if (this.screen === 'vendorPaid') {
        const ref = text(this.draft, 'ref').trim();
        if (!ref || ref.length > 80) {
          throw new LedgerError('请先填写实际付款的银行回单号。');
        }
        this.send({ action: 'vendorPaid', lineId: id, ref: ref }, '登记供应商付款',
          '已向 ' + text(this.line, 'supplier') + ' 付款 ' + amountText(this.line['amountCents']) + '？请核对银行回单。' +
          (text(this.line, 'stage') === 'prepay' ? '预付待验收后再结转。' : '请确认对应交付已验收，登记后计入项目成本。'));
      } else if (this.screen === 'invoice') {
        const packet = invoiceFields(this.draft, cloudCents(this.line['amountCents']));
        packet['action'] = 'invoice';
        packet['lineId'] = id;
        this.send(packet, '更新票据', '按实际业务与抬头核对。不会自动拆票或抵扣进项税。');
      } else if (this.screen === 'recognize') {
        const evidence = text(this.draft, 'evidence').trim();
        if (!evidence || evidence.length > 1000) {
          throw new LedgerError('请填写验收及结算依据。');
        }
        this.send({ action: 'recognize', lineId: id, evidence: evidence }, '确认成本',
          '已验收并结算 ' + amountText(this.line['amountCents']) + '？原预付转成本，不再付款。');
      } else if (this.screen === 'post') {
        const posting = postingRequest(this.posting, this.draft);
        this.send(posting, text(posting, 'entryId') ? '关联已有流水' : '确认入账',
          text(this.posting, 'title') + ' · ' + amountText(this.posting['amountCents']) + ' · ' + this.contactName() +
          '。仅影响本工作室。请核对业务、票据及账套，避免重复登记。');
      }
    } catch (error) {
      this.info((error as Error).message, true);
    }
  }

  private review(decision: string): void {
    const note = text(this.draft, 'note').trim();
    if ((!note && decision !== 'approve') || note.length > 300) {
      this.info('退回或拒绝时请填写原因，最多 300 字。', true);
      return;
    }
    this.send({ action: 'review', lineId: text(this.line, 'id'), decision: decision, note: note },
      decision === 'approve' ? '审批通过' : decision === 'return' ? '退回补充' : '拒绝申请',
      text(this.line, 'title') + ' · ' + amountText(this.line['amountCents']) +
      (decision === 'approve' ? '。通过后纳入本项目收付核对，请确认未在其他单据中报销。' : '。原因将反馈给申请方。'));
  }

  private person(code: string): string {
    const row = recordList(this.book['balances']).find((item: DataRecord): boolean => text(item, 'code') === code);
    return row && text(row, 'name') ? text(row, 'name') + ' · ' + code : code;
  }

  private recipient(row: DataRecord): string {
    return financeOwner(this.book) ? text(row, 'code') : text(this.book, 'owner');
  }

  private myCode(): string {
    return text(objectRecord(this.book['my']), 'code');
  }

  private contactName(): string {
    const contact = this.local.find((row: DataRecord): boolean => text(row, 'kind') === 'contact' &&
      text(row, 'id') === text(this.draft, 'contactId'));
    return contact ? text(contact, 'name') : '请选择实际交易对方';
  }

  private choices(): DataRecord[] {
    const kind = this.screen === 'bind' ? 'project' : this.screen === 'entries' ? 'entry' : 'contact';
    return this.local.filter((row: DataRecord): boolean => {
      if (kind === 'entry') {
        const adjustment = text(this.posting, 'type') === 'adjustment';
        if (text(row, 'kind') !== (adjustment ? 'adjustment' : 'entry') || text(row, 'opcOrderId') ||
          text(row, 'projectId') !== text(this.book, 'projectId') || !text(row, 'contactId')) {
          return false;
        }
        try {
          const debit = recordList(row['lines']).find((line: DataRecord): boolean => Number(line['debit']) > 0);
          const amount = adjustment && debit ? text(debit, 'debit') : text(row, 'amount');
          if (checkedAmount(amount) !== this.posting['amountCents']) {
            return false;
          }
        } catch (_) {
          return false;
        }
      } else if (text(row, 'kind') !== kind || text(row, 'status') === '已归档') {
        return false;
      }
      return [text(row, 'name'), text(row, 'code'), text(row, 'doc'), text(row, 'memo')].join(' ').includes(this.query.trim());
    });
  }

  private selectRow(row: DataRecord): void {
    const id = text(row, 'id');
    if (this.screen === 'bind') {
      this.send({ action: 'bind', projectId: id }, '关联项目', text(row, 'name') + '。仅在本工作室关联，项目资料保留在本机账套。');
      return;
    }
    if (this.screen === 'entries') {
      this.update('entryId', id);
      this.update('date', text(row, 'date'));
      this.update('contactId', text(row, 'contactId'));
      this.update('doc', text(row, 'doc'));
    } else {
      this.update('contactId', id);
    }
    this.go('post');
  }

  private pickDate(): void {
    const token = this.generation;
    try {
      this.getUIContext().showDatePickerDialog({
        start: calendarStart(), end: calendarEnd(), selected: pickerDate(text(this.draft, 'date')), lunar: false,
        mode: DatePickerMode.DATE, onDateAccept: (date: Date) => {
          if (this.valid(token) && this.screen === 'post') {
            this.update('date', pickedValue(date));
          }
        }
      });
    } catch (_) {
      this.info('请稍后重新选择日期。', true);
    }
  }

  private rows(key: string): DataRecord[] {
    return recordList(this.book[key]).slice().reverse();
  }

  private proof(line: DataRecord): string {
    if (text(line, 'state') !== 'approved') {
      return FINANCE_STATES[text(line, 'state')] || '待核对';
    }
    if (line['recognized'] === true) {
      return '已确认成本';
    }
    return line['paid'] === true ? '已预付 · 待验收' : '待付供应商';
  }

  private awaitingReview(): boolean {
    return financeOwner(this.book) && text(this.line, 'state') === 'pending';
  }

  private showLine(row: DataRecord): void {
    this.line = row;
    this.edit('line');
  }

  private amountHint(): string {
    try {
      const remaining = cloudCents(this.book['budgetCents']) - cloudCents(this.book['reservedCents']);
      const amount = checkedAmount(text(this.draft, 'amount'));
      return '本笔 ' + amountText(amount) + ' · ' + (amount > remaining ? '超出可用预算' : '提交后可用 ' + amountText(remaining - amount));
    } catch (_) {
      return '填写含税总额，最多两位小数。';
    }
  }

  @Builder
  note(label: string) {
    Text(label).fontSize(14).lineHeight(22).width('100%').fontColor($r('app.color.text_secondary'))
  }

  @Builder
  button(label: string, action: () => void, primary: boolean = false) {
    Button(label).width('100%').constraintSize({ minHeight: primary ? 50 : 44 }).fontSize(16)
      .fontColor(primary ? $r('app.color.contract_on_action') : $r('app.color.accent'))
      .backgroundColor(primary ? $r('app.color.contract_action') : $r('app.color.accent_container'))
      .enabled(!this.busy).onClick(action)
  }

  @Builder
  field(label: string, key: string, placeholder: string, money: boolean = false) {
    FormField({ label: label, value: text(this.draft, key), placeholder: placeholder,
      inputType: money ? InputType.NUMBER_DECIMAL : InputType.Normal,
      onValueChange: (value: string) => { this.update(key, value); } })
  }

  @Builder
  metric(label: string, value: Object) {
    Column({ space: 5 }) {
      Text(label).fontSize(13).width('100%').fontColor($r('app.color.text_secondary'))
      Text(amountText(value)).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        .width('100%').wordBreak(WordBreak.BREAK_ALL)
    }.layoutWeight(1)
  }

  @Builder
  headline(item: DataRecord) {
    Column({ space: 13 }) {
      Text((jointBook(item) ? '合伙  ·  ' + percent(Number(objectRecord(item['my'])['bps'])) : '委托') + '    ' + text(item, 'title'))
        .width('100%').fontColor($r('app.color.text_primary')).fontSize(17).fontWeight(FontWeight.Medium)
      this.note(financeHeadline(item))
      Text(headlineAmount(item)).fontSize(29).fontWeight(FontWeight.Medium)
        .width('100%').fontColor($r('app.color.accent')).wordBreak(WordBreak.BREAK_ALL)
      Divider().color($r('app.color.contract_line'))
      Row({ space: 14 }) {
        this.metric('待补款', objectRecord(item['my'])['dueCents'])
        this.metric('待收回', objectRecord(item['my'])['receiveCents'])
      }.width('100%')
      Row({ space: 14 }) {
        this.metric('我方已垫付', objectRecord(item['my'])['advancedCents'])
        this.metric('我方应承担', objectRecord(item['my'])['shareCents'])
      }.width('100%')
      if (jointBook(item) && text(item, 'status') === 'settled') {
        this.note('应分回款 ' + amountText(objectRecord(item['my'])['payoutCents']) + '，请按实际到账另行核对。')
      } else if (jointBook(item)) {
        this.note('预计利润按约定预算测算。已确认成本 ' + amountText(item['costCents']) +
          '，待付供应商 ' + amountText(item['requestedCents']) + '，预付待结转 ' + amountText(item['prepaidCents']) + '。')
      } else {
        this.note(cloudCents(item['limitCents']) > 0 ? '可报范围 ' + text(item, 'categories') + ' · 总额度 ' +
          amountText(item['limitCents']) + '，服务费另结。' : '包干委托，内部开支在本方报销。')
      }
    }.padding(20).width('100%').backgroundColor($r('app.color.accent_container')).borderRadius(20)
  }

  @Builder
  listView() {
    if (!this.books.length && !this.busy && !this.failed) {
      LedgerEmpty({ title: '还没有关联的资金单', subtitle: '合伙份额锁定或委托接单后，可从协作网络核对资金并关联本方项目。' })
    }
    ForEach(this.books, (item: DataRecord) => {
      Column({ space: 8 }) {
        this.headline(item)
        LedgerMenuRow({ title: '查看明细与待办', onChoose: () => { this.open(item); } })
      }.width('100%')
    }, (item: DataRecord) => text(item, 'id') + ':' + text(item, 'version'))
  }

  @Builder
  detailView() {
    this.headline(this.book)
    Row({ space: 6 }) {
      ForEach(['费用', '收付', '入账'], (title: string) => {
        Button(title).height(44).fontSize(15).layoutWeight(1)
          .backgroundColor(this.tab === title ? $r('app.color.surface') : Color.Transparent)
          .fontColor(this.tab === title ? $r('app.color.accent') : $r('app.color.text_secondary'))
          .onClick(() => { this.tab = title; this.info(''); })
      }, (title: string) => title)
    }.width('100%').padding(4).backgroundColor($r('app.color.input_surface')).borderRadius(26)
    if (this.tab === '费用') {
      if (financeOwner(this.book) && text(this.book, 'status') === 'active') {
        LedgerMenuRow({ title: jointBook(this.book) ? '收款账户与发起权限' : '委托报销规则',
          subtitle: jointBook(this.book) ? (this.book['bank'] ? text(objectRecord(this.book['bank']), 'name') : '先设置发起方对公账户') :
            '包干或按约定范围实报实销', onChoose: () => { this.edit('settings'); } })
      }
      if (canFinanceCall(this.book)) {
        LedgerMenuRow({ title: '发起共同付款', subtitle: '供应商预付、中期款或全款，按项目份额分摊', onChoose: () => { this.edit('call'); } })
      }
      if (!this.rows('lines').length) {
        LedgerEmpty({ title: '还没有资金申请', subtitle: jointBook(this.book) ?
          '原有的共同开支仍在合伙详情核对，不要重复提交。' : '已包含在服务费的费用请留在本方账套。' })
      }
      ForEach(this.rows('lines'), (row: DataRecord) => {
        LedgerMenuRow({ title: text(row, 'title') + '  ·  ' + amountText(row['amountCents']),
          subtitle: FINANCE_STAGES[text(row, 'stage')] + '  ·  ' + this.proof(row) + '  ·  ' + FINANCE_INVOICES[text(row, 'invoice')],
          onChoose: () => { this.showLine(row); } })
      }, (row: DataRecord) => text(row, 'id') + ':' + text(this.book, 'version'))
    } else if (this.tab === '收付') {
      this.transfersView()
    } else {
      this.postingsView()
    }
  }

  @Builder
  lineView() {
    Column({ space: 8 }) {
      LedgerHeading({ title: text(this.line, 'title'), subtitle: FINANCE_STAGES[text(this.line, 'stage')] + ' · ' + this.proof(this.line) })
      Text(amountText(this.line['amountCents'])).fontSize(25).fontWeight(FontWeight.Medium)
        .width('100%').fontColor($r('app.color.accent')).wordBreak(WordBreak.BREAK_ALL)
      this.note('提交方 ' + this.person(text(this.line, 'by')))
      if (text(this.line, 'explanation')) {
        Column({ space: 8 }) {
          Text(text(this.line, 'source') === '豆包' ? '豆包 · 用款说明' : '用款说明').width('100%')
            .fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
          this.note(text(this.line, 'explanation'))
        }.padding(14).width('100%').backgroundColor($r('app.color.accent_container')).borderRadius(14)
      }
      LedgerInfoRow({ label: '实际用途', value: text(this.line, 'reason') })
      LedgerInfoRow({ label: '供应商', value: text(this.line, 'supplier') })
      LedgerInfoRow({ label: '业务编号', value: text(this.line, 'ref') })
      LedgerInfoRow({ label: '原始依据', value: text(this.line, 'evidence') })
      if (text(this.line, 'fileName')) {
        LedgerMenuRow({ title: '保存材料到本机', subtitle: text(this.line, 'fileName'), onChoose: () => { this.attachment(true); } })
      }
      if (text(this.line, 'acceptance')) {
        LedgerInfoRow({ label: '验收与结算依据', value: text(this.line, 'acceptance') })
      }
      if (text(this.line, 'vendorRef')) {
        LedgerInfoRow({ label: '供应商付款回单', value: text(this.line, 'vendorRef') })
      }
      LedgerInfoRow({ label: '发票状态', value: FINANCE_INVOICES[text(this.line, 'invoice')] + ' · 已含税额 ' +
        amountText(this.line['taxCents']) })
      if (text(this.line, 'invoiceTitle')) {
        LedgerInfoRow({ label: '发票抬头', value: text(this.line, 'invoiceTitle') })
      }
      if (text(this.line, 'note')) {
        LedgerInfoRow({ label: '审核意见', value: text(this.line, 'note') })
      }
      ForEach(recordList(this.line['parts']), (row: DataRecord) => {
        this.note(this.person(text(row, 'code')) + ' · 本笔承担 ' + amountText(row['amountCents']))
      }, (row: DataRecord) => text(row, 'code'))
      if (text(this.line, 'state') === 'approved') {
        LedgerMenuRow({ title: '查看抵扣后净额与收款账户', subtitle: '按项目收付差额，避免按本笔重复汇款',
          onChoose: () => { this.reset(); this.go('detail'); this.tab = '收付'; } })
      }
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    if (this.awaitingReview()) {
      FormNote({ label: '审批说明', value: text(this.draft, 'note'), maxLength: 300, placeholder: '退回或拒绝时请说明原因',
        onValueChange: (value: string) => { this.update('note', value); } })
      Row({ space: 12 }) {
        Button('退回补充').height(44).layoutWeight(1).backgroundColor($r('app.color.accent_container'))
          .fontColor($r('app.color.accent')).onClick(() => { this.review('return'); })
        Button('拒绝申请').height(44).layoutWeight(1).backgroundColor(Color.Transparent)
          .fontColor($r('app.color.contract_danger')).onClick(() => { this.review('reject'); })
      }.width('100%')
    } else if (financeOwner(this.book) && text(this.line, 'state') === 'approved' &&
      (!jointBook(this.book) || text(this.book, 'status') === 'active')) {
      LedgerMenuRow({ title: '更新票据与税额', onChoose: () => { this.edit('invoice'); } })
      if (text(this.line, 'kind') === 'call' && !this.line['paid']) {
        LedgerMenuRow({ title: '登记已付供应商', subtitle: '仅在实际汇款后登记', onChoose: () => { this.edit('vendorPaid'); } })
      } else if (this.line['paid'] && !this.line['recognized']) {
        LedgerMenuRow({ title: '预付款验收转成本', subtitle: '已验收并取得相应结算依据', onChoose: () => { this.edit('recognize'); } })
      }
    }
  }

  @Builder
  transfersView() {
    Column({ space: 10 }) {
      this.note('已按本单垫付自动抵扣。以下净额含待核实的付款，实际到账后才冲减。旧版分摊在合伙详情单独办理。')
      ForEach(recordList(this.book['balances']), (row: DataRecord) => {
        Column({ space: 7 }) {
          Text(text(row, 'code') === this.myCode() ? '我方' : this.person(text(row, 'code'))).width('100%')
            .fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          this.note('待补 ' + amountText(row['dueCents']) + ' · 待收 ' + amountText(row['receiveCents']))
          if (cloudCents(row['pendingCents']) > 0) {
            this.note('待核实 ' + amountText(row['pendingCents']))
          }
        }.width('100%').padding({ top: 8, bottom: 8 })
      }, (row: DataRecord) => text(row, 'code') + ':' + text(this.book, 'version'))
      if (text(objectRecord(this.book['bank']), 'account')) {
        Divider().color($r('app.color.contract_line'))
        LedgerInfoRow({ label: '发起方 · 对公户名', value: text(objectRecord(this.book['bank']), 'name') })
        LedgerInfoRow({ label: '开户行', value: text(objectRecord(this.book['bank']), 'bank') })
        LedgerInfoRow({ label: '银行账号', value: text(objectRecord(this.book['bank']), 'account') })
      } else if (jointBook(this.book)) {
        this.note('尚未设置收款账户，请联系发起方。')
      }
      this.note('请独立核对收款主体和账号。系统只登记状态，不会发起银行转账。')
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    ForEach(payableRows(this.book), (row: DataRecord) => {
      LedgerMenuRow({ title: '登记已付 ' + amountText(row[financeOwner(this.book) ? 'receiveCents' : 'dueCents']),
        subtitle: '收款方 ' + this.person(this.recipient(row)), onChoose: () => {
          this.edit('pay');
          this.draft = { code: text(row, 'code'), recipient: this.person(this.recipient(row)),
            amount: yuan(row[financeOwner(this.book) ? 'receiveCents' : 'dueCents']),
            amountCents: row[financeOwner(this.book) ? 'receiveCents' : 'dueCents'] };
        } })
    }, (row: DataRecord) => text(row, 'code') + ':' + text(this.book, 'version'))
    ForEach(this.rows('transfers'), (row: DataRecord) => {
      Column({ space: 10 }) {
        LedgerHeading({ title: amountText(row['amountCents']) + '  ·  ' + TRANSFERS[text(row, 'state')],
          subtitle: this.person(text(row, 'from')) + ' → ' + this.person(text(row, 'to')) })
        this.note('回单 ' + text(row, 'ref') + ' · ' + text(row, 'createdAt').slice(0, 10))
        if (text(row, 'state') === 'pending' && text(row, 'to') === this.myCode()) {
          this.button('确认到账', () => {
            this.send({ action: 'verify', transferId: text(row, 'id'), accept: true }, '确认到账',
              '已从银行核实收到 ' + amountText(row['amountCents']) + '？确认后将冲减往来。');
          })
          Button('未到账，退回核对').height(44).fontColor($r('app.color.contract_danger')).backgroundColor(Color.Transparent)
            .onClick(() => {
              this.send({ action: 'verify', transferId: text(row, 'id'), accept: false }, '退回记录', '请先核对回单，退回后需付款方重新登记。');
            })
        }
      }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    }, (row: DataRecord) => text(row, 'id') + ':' + text(row, 'state'))
  }

  @Builder
  postingsView() {
    this.note('按实际合同、发票抬头与银行回单核对。各方独立记账，资金往来不据此开票或自动确认收入。')
    if (!text(this.book, 'projectId')) {
      if (jointBook(this.book) && !financeOwner(this.book)) {
        LedgerMenuRow({ title: '关联本方项目', subtitle: '关联后在项目顶部查看资金与收益', onChoose: () => { this.edit('bind'); } })
      } else {
        this.note('请先在协作单关联本工作室项目。')
      }
    } else if (!this.rows('postings').length) {
      LedgerEmpty({ title: '暂无可登记单据', subtitle: '对公汇款需收款方核实，供应商预付在付款登记后核对。' })
    }
    ForEach(this.rows('postings'), (row: DataRecord) => {
      Column({ space: 10 }) {
        LedgerHeading({ title: text(row, 'title'), subtitle: POSTINGS[text(row, 'state')] + ' · ' + amountText(row['amountCents']) })
        this.note(text(row, 'hint'))
        if (text(row, 'state') === 'ready') {
          this.button('核对并记账', () => { this.posting = row; this.edit('post'); })
        }
      }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    }, (row: DataRecord) => text(row, 'id') + ':' + text(row, 'state') + ':' + text(row, 'hint'))
  }

  @Builder
  settingsView() {
    Column() {
      if (jointBook(this.book)) {
        LedgerHeading({ title: '发起方对公账户', subtitle: '合伙方将看到以下汇款信息。请按银行资料完整填写。' })
        this.field('开户名称', 'name', '发起方企业全称')
        this.field('开户银行', 'bank', '银行及开户支行')
        this.field('银行账号', 'account', '8 至 32 位数字')
        LedgerHeading({ title: '共同付款申请权限', subtitle: '指定伙伴可提交申请，审批及收款仍由发起方负责。' })
        ForEach(recordList(this.book['balances']), (row: DataRecord) => {
          if (text(row, 'code') !== this.myCode()) {
            LedgerMenuRow({ title: this.person(text(row, 'code')),
              subtitle: this.delegates.includes(text(row, 'code')) ? '已授权 · 点击撤回' : '未授权 · 点击允许',
              onChoose: () => { this.changeDelegate(text(row, 'code')); } })
          }
        }, (row: DataRecord) => text(row, 'code'))
      } else {
        LedgerHeading({ title: '委托报销范围', subtitle: '总额度为零表示包干。另行报销需提前约定，不重复计算委托内费用。' })
        this.field('实报实销总额度（元）', 'limit', '0.00', true)
        FormNote({ label: '允许报销的费用', value: text(this.draft, 'categories'), placeholder: '如异地交通、住宿及设备租赁，附票报销',
          maxLength: 300, onValueChange: (value: string) => { this.update('categories', value); } })
      }
    }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  options(key: string, names: string[], labels: Record<string, string>) {
    Row({ space: 6 }) {
      ForEach(names, (name: string) => {
        Button(labels[name]).layoutWeight(1).fontSize(14).constraintSize({ minHeight: 44 })
          .backgroundColor(text(this.draft, key) === name ? $r('app.color.accent_container') : $r('app.color.input_surface'))
          .fontColor(text(this.draft, key) === name ? $r('app.color.accent') : $r('app.color.text_secondary'))
          .onClick(() => { this.update(key, name); })
      }, (name: string) => name)
    }.width('100%').margin({ bottom: 16 })
  }

  @Builder
  invoiceView() {
    Column() {
      LedgerHeading({ title: '发票与税额', subtitle: '以实际采购主体及票面为准。按份投入不自动开票或拆分抵扣。' })
      this.options('invoice', ['pending', 'received', 'none'], FINANCE_INVOICES)
      if (text(this.draft, 'invoice') === 'received') {
        this.field('发票抬头', 'invoiceTitle', '按票面填写全称')
      }
      if (text(this.draft, 'invoice') !== 'none') {
        this.field('金额中已含税额（元）', 'tax', '0.00', true)
      }
    }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  expenseView() {
    Column() {
      LedgerHeading({ title: text(this.book, 'title'), subtitle: this.screen === 'call' ?
        '按锁定份额核对出资，各方对公转给发起方。' : '用于本公司已垫付款。个人垫付按本方报销办理，已含在委托费的开支不能重复报。' })
      if (this.screen === 'call') {
        this.options('stage', ['prepay', 'progress', 'full'], FINANCE_STAGES)
        this.note('尚未履约的部分请选择预付款。中期款和全款在核实交付并登记付款时计入成本。')
      }
      this.field('费用名称', 'title', '如棚拍场地租赁')
      this.field('含税金额（元）', 'amount', '0.00', true)
      this.note(this.amountHint())
    }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
    Column() {
      LedgerHeading({ title: '用款依据', subtitle: '费用名称和用途用于自动整理说明，请勿填入账号或敏感内容。' })
      this.field('实际供应商', 'supplier', '采购合同中的交易对方')
      this.field('业务编号', 'ref', '唯一单号，例如合同号与期次')
      FormNote({ label: '付款用途', value: text(this.draft, 'reason'), placeholder: '这笔款项用于完成哪个环节？',
        maxLength: 500, onValueChange: (value: string) => { this.update('reason', value); } })
      FormNote({ label: '材料说明', value: text(this.draft, 'evidence'), placeholder: '写明合同条款、付款节点或实际垫付依据',
        maxLength: 1000, onValueChange: (value: string) => { this.update('evidence', value); } })
      LedgerMenuRow({ title: text(this.file, 'name') || '附证明材料', subtitle: '选填 · 4 MB 内的 PDF、JPG 或 PNG，审批通过后共享',
        onChoose: () => { this.attachment(false); } })
      if (text(this.file, 'name')) {
        Button('移除材料').fontColor($r('app.color.contract_danger')).height(44).backgroundColor(Color.Transparent)
          .onClick(() => { this.file = {}; })
      }
    }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
    this.invoiceView()
  }

  @Builder
  choicesView() {
    Search({ value: this.query, placeholder: this.screen === 'entries' ? '查找同项目同金额流水' : '搜索名称或编号' })
      .height(48).backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.query = value; })
    if (!this.choices().length) {
      LedgerEmpty({ title: '没有符合条件的记录', subtitle: '请核对关键词与本方账套。缺少档案时先返回新建并刷新。' })
    }
    ForEach(this.choices(), (row: DataRecord) => {
      LedgerMenuRow({ title: this.screen === 'entries' ? text(row, 'doc') + ' · ' + text(row, 'date') : text(row, 'name'),
        subtitle: this.screen === 'entries' ? text(row, 'memo') : text(row, 'code') || text(row, 'role'),
        onChoose: () => { this.selectRow(row); } })
    }, (row: DataRecord) => text(row, 'id'))
  }

  @Builder
  postingView() {
    Column({ space: 10 }) {
      LedgerHeading({ title: text(this.posting, 'title'), subtitle: amountText(this.posting['amountCents']) })
      this.note(text(this.posting, 'hint'))
      if (text(this.draft, 'entryId')) {
        LedgerInfoRow({ label: '关联已有流水', value: text(this.draft, 'doc') + ' · ' + text(this.draft, 'date') })
        LedgerInfoRow({ label: '往来方', value: this.contactName() })
        this.button('取消关联选择', () => { this.edit('post'); })
      } else {
        LedgerMenuRow({ title: '关联已有流水', subtitle: '已记账请优先核对，避免重复记账', onChoose: () => { this.go('entries'); } })
        LedgerHeading({ title: '新建本方流水' })
        LedgerMenuRow({ title: '实际往来方', subtitle: this.contactName(), onChoose: () => { this.go('contacts'); } })
        FormDate({ label: '记账日期', value: text(this.draft, 'date'), onPick: () => { this.pickDate(); } })
      }
    }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  paymentView() {
    Column() {
      if (this.screen === 'pay') {
        LedgerHeading({ title: text(this.draft, 'recipient'), subtitle: '应付净额 ' + amountText(this.draft['amountCents']) })
        this.field('本次实付（元）', 'amount', '可按单张银行回单分次登记', true)
        if (!financeOwner(this.book)) {
          LedgerInfoRow({ label: '收款户名', value: text(objectRecord(this.book['bank']), 'name') })
          LedgerInfoRow({ label: '收款行', value: text(objectRecord(this.book['bank']), 'bank') })
          LedgerInfoRow({ label: '银行账号', value: text(objectRecord(this.book['bank']), 'account') })
        }
      } else {
        LedgerHeading({ title: text(this.line, 'supplier'), subtitle: text(this.line, 'title') + ' · ' + amountText(this.line['amountCents']) })
      }
      this.field('银行回单号', 'ref', '核对开户信息，按实际汇款回单填写')
      this.note('先在银行独立核实账户并汇款，核对银行回单后登记。')
    }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  footer() {
    if (this.screen === 'detail' && this.tab === '费用' && canFinanceClaim(this.book)) {
      this.button('提交报销', () => { this.edit('claim'); }, true)
    } else if (this.screen === 'line' && this.awaitingReview()) {
      this.button('审批通过', () => { this.review('approve'); }, true)
    } else if (['settings', 'claim', 'call', 'invoice', 'pay', 'vendorPaid', 'post', 'recognize'].includes(this.screen)) {
      this.button('核对并确认', () => { this.commit(); }, true)
    }
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ tapEnabled: !this.busy, onBack: () => { this.back(); } })
      Text(TITLES[this.screen]).layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: 'expenses' })
      if (this.screen === 'list' || this.screen === 'detail') {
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
          if (this.visible && !this.locked && this.scope) {
            Scroll(this.scroll) {
              Column({ space: 16 }) {
                if (this.screen === 'list') {
                  this.listView()
                } else if (this.screen === 'detail') {
                  this.detailView()
                } else if (this.screen === 'line') {
                  this.lineView()
                } else if (this.screen === 'settings') {
                  this.settingsView()
                } else if (['claim', 'call'].includes(this.screen)) {
                  this.expenseView()
                } else if (this.screen === 'invoice') {
                  this.invoiceView()
                } else if (this.screen === 'recognize') {
                  LedgerHeading({ title: text(this.line, 'title'), subtitle: '验收确认 ' + amountText(this.line['amountCents']) })
                  FormNote({ label: '验收与结算依据', maxLength: 1000, value: text(this.draft, 'evidence'), placeholder: '验收日期与相应结算凭证',
                    onValueChange: (value: string) => { this.update('evidence', value); } })
                } else if (['pay', 'vendorPaid'].includes(this.screen)) {
                  this.paymentView()
                } else if (this.screen === 'post') {
                  this.postingView()
                } else {
                  this.choicesView()
                }
              }.width('100%').padding({ top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: 24 }).enabled(!this.busy)
            }.width('100%').layoutWeight(1).align(Alignment.Top)
            if (this.busy || this.message) {
              Text(this.busy || this.message).fontSize(14).lineHeight(21).width('100%').margin({ bottom: 12 })
                .fontColor(this.failed ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
            }
            this.footer()
          }
        }.width('100%').height('100%').padding({ left: 20, right: 20, bottom: this.safeBottom + 16 })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .titleMode(HdsNavigationTitleMode.MINI).hideBackButton(true)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scroll])
        .backgroundColor(Color.Transparent)
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.30]] })
  }
}
