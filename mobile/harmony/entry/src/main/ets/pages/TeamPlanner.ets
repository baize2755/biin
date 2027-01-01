import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { router } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, formatMoney, text, validDate } from '../core/LedgerCore';
import { pickerDate, pickedValue, calendarStart, calendarEnd } from '../core/DateFields';
import { OpcState, amountText, checkedAmount, lineTotal, objectRecord, orderSubmission, readOpcState, recordList,
  stringList, updateRecord } from '../core/Collaboration';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';

interface PlannerRoute {
  projectId?: string;
  taskId?: string;
}

const NETWORK = '/ledger/api/opc/';
const PLANNER = '/ledger/api/project-planner';
const TASKS = '/ledger/api/assistant/tasks';

function chinaDay(offset: number = 0): string {
  return new Date(Date.now() + 28800000 + offset * 86400000).toISOString().slice(0, 10);
}

function plus(day: string, offset: number): string {
  return validDate(day) ? new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10) : '';
}

@Entry
@Component
struct TeamPlanner {
  @StorageLink('locked') @Watch('lockChanged') locked: boolean = true;
  @StorageLink('appVisible') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State state: OpcState | undefined = undefined;
  @State records: DataRecord[] = [];
  @State config: DataRecord = {};
  @State plan: DataRecord = {};
  @State drafts: DataRecord[] = [];
  @State selected: string[] = [];
  @State inputFiles: DataRecord[] = [];
  @State sharedFiles: DataRecord[] = [];
  @State fileChoices: DataRecord[] = [];
  @State mode: string = 'setup';
  @State form: DataRecord = {};
  @State current: string = '';
  @State query: string = '';
  @State busy: string = '';
  @State error: string = '';
  @State message: string = '';
  @State taskId: string = '';
  @State taskState: string = '';
  @State aiReady: boolean = false;
  @State reviewed: boolean = false;
  @State dispatchLocked: boolean = false;
  @State createdId: string = '';
  @State showName: boolean = false;
  @State publicBrief: string = '';
  @State personalPrompt: string = '';
  @State personalReply: string = '';
  @State fileMode: string = '';
  private storedNotes: DataRecord = {};
  private personalKey: string = '';
  private newId: string = '';
  private scope: string = '';
  private runId: number = 0;
  private dateOpen: boolean = false;
  private pollId: number = -1;
  private scroller: Scroller = new Scroller();

  aboutToAppear(): void {
    const params = router.getParams() as PlannerRoute;
    this.scope = app.scope;
    this.records = app.snapshot.records;
    const project = typeof params?.projectId === 'string' ? params.projectId : '';
    this.taskId = typeof params?.taskId === 'string' ? params.taskId : '';
    this.newId = util.generateRandomUUID();
    this.config = { 'projectId': '', 'name': '', 'categoryId': '', 'brief': '', 'limit': '', 'start': chinaDay(1), 'end': chinaDay(7) };
    if (project) this.setProject(project);
    this.load();
  }

  onPageShow(): void { if (this.taskId && this.isPending()) this.poll(); }
  onPageHide(): void { this.stopPoll(); }

  aboutToDisappear(): void { this.runId++; this.stopPoll(); }

  lockChanged(): void {
    if (!this.locked) return;
    this.runId++;
    this.scope = '';
    this.stopPoll();
    this.config = {};
    this.form = {};
    this.plan = {};
    this.storedNotes = {};
    this.drafts = [];
    this.selected = [];
    this.inputFiles = [];
    this.sharedFiles = [];
    this.fileChoices = [];
    this.records = [];
    this.state = undefined;
    this.personalPrompt = '';
    this.personalReply = '';
    this.personalKey = '';
    this.taskId = '';
  }

  private active(): boolean { return !this.locked && !!this.scope && app.scope === this.scope; }
  private valid(run: number): boolean { return this.active() && this.runId === run; }
  private isPending(): boolean { return ['queued', 'running'].includes(this.taskState); }

  private show(mode: string): void {
    this.mode = mode;
    this.reviewed = false;
    this.error = '';
    try { this.scroller.scrollEdge(Edge.Top); } catch (_) {}
  }

  onBackPress(): boolean {
    this.back();
    return true;
  }

  private async back(): Promise<void> {
    if (this.busy) return;
    if (this.mode === 'files') { this.show(this.fileMode === 'input' ? 'setup' : this.fileMode === 'shared' ? 'draft' : 'edit'); return; }
    if (this.mode === 'edit' || this.mode === 'review') { this.show('draft'); return; }
    if (this.mode === 'personal') { this.show('setup'); return; }
    if (this.mode === 'draft' && this.taskId) {
      try { await this.persist(); }
      catch (_) {
        if (!await this.confirm('草稿尚未同步', '关闭后可从 AI 任务打开最后一次保存的内容。', '仍然关闭')) return;
      }
    } else if (this.mode === 'draft' && !await this.confirm('离开当前方案？', '手工调整还未保存。已确认发送过的委托仍在协作单中。', '离开方案')) return;
    if (this.active()) router.back();
  }

  private async confirm(title: string, message: string, action: string): Promise<boolean> {
    if (!this.active() || !this.visible) return false;
    const run = this.runId;
    try {
      const answer = await this.getUIContext().getPromptAction().showDialog({ title: title, message: message,
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: action, color: $r('app.color.accent') }] });
      return this.valid(run) && this.visible && answer.index === 1;
    } catch (_) { return false; }
  }

  private async load(): Promise<void> {
    if (!this.active() || app.offline || this.busy) return;
    const run = ++this.runId;
    this.busy = '正在读取协作能力…';
    this.error = '';
    try {
      const network = await app.client.workspaceGet(NETWORK + 'state');
      if (!this.valid(run)) return;
      this.state = readOpcState(network);
      this.records = app.snapshot.records;
      const account = app.client.session;
      if (account.isWorkspaceOwner && account.permissionKey.includes('finance.write')) {
        try {
          const ai = await app.client.workspaceGet('/ledger/api/assistant/status');
          if (this.valid(run)) this.aiReady = ai['configured'] === true;
        } catch (_) { if (this.valid(run)) this.aiReady = false; }
      }
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message;
    } finally { if (this.valid(run)) this.busy = ''; }
    if (this.valid(run) && this.taskId) this.poll();
  }

  private setConfig(key: string, value: Object): void { this.config = updateRecord(this.config, key, value); }
  private setForm(key: string, value: Object): void { this.form = updateRecord(this.form, key, value); }

  private projects(): DataRecord[] {
    return this.records.filter((row: DataRecord) => text(row, 'kind') === 'project' && text(row, 'status') !== '已归档');
  }
  private projectOptions(): SelectOption[] {
    const rows: SelectOption[] = [{ value: '新项目 · 确认发送后创建' }];
    for (const row of this.projects()) rows.push({ value: text(row, 'name') });
    return rows;
  }
  private setProject(id: string): void {
    this.setConfig('projectId', id);
    const project = this.projects().find((row: DataRecord) => text(row, 'id') === id);
    if (project) {
      this.setConfig('name', text(project, 'name'));
      this.setConfig('categoryId', text(project, 'categoryId'));
    } else {
      this.setConfig('categoryId', '');
    }
    this.inputFiles = [];
  }

  private candidates(): DataRecord[] {
    const query = this.query.trim().toLowerCase();
    return (this.state?.members || []).filter((row: DataRecord) => row['available'] === true && recordList(row['services']).length > 0 &&
      text(row, 'code') !== text(this.state?.me || {}, 'code') && (!query ||
      [text(row, 'name'), text(row, 'code'), text(row, 'city'), text(row, 'headline'),
        ...recordList(row['services']).map((service: DataRecord) => text(service, 'name'))].join(' ').toLowerCase().includes(query)));
  }

  private toggleCandidate(code: string): void {
    if (this.selected.includes(code)) this.selected = this.selected.filter((value: string) => value !== code);
    else if (this.selected.length < 24) this.selected = this.selected.concat([code]);
    else this.error = '每次最多比较 24 家伙伴。';
  }

  private payload(allowAI: boolean): DataRecord {
    const name = text(this.config, 'name').trim();
    const start = text(this.config, 'start');
    const end = text(this.config, 'end');
    const limit = text(this.config, 'limit').trim();
    const projectId = text(this.config, 'projectId');
    if (!this.state?.connected || this.state.capabilities['order'] === false) throw new LedgerError('请先接入柏应并确认发单权限。');
    if (projectId && !this.projects().some((row: DataRecord) => text(row, 'id') === projectId)) throw new LedgerError('所选项目已变更。');
    if (!name || name.length > 100 || !this.selected.length) throw new LedgerError('请填写项目名称并选择候选伙伴。');
    if (!validDate(start) || !validDate(end) || start < chinaDay() || start > end) throw new LedgerError('请核对工作起止日，开始日不能早于今天。');
    return { 'projectId': projectId, 'name': name, 'categoryId': text(this.config, 'categoryId'),
      'brief': text(this.config, 'brief').trim(), 'capCents': limit ? checkedAmount(limit) : 0,
      'start': start, 'end': end, 'codes': this.selected,
      'files': this.inputFiles.map((file: DataRecord) => text(file, 'id')), 'origin': this.state.origin,
      'code': text(this.state.me, 'code'), 'mode': 'draft', 'allowAI': allowAI };
  }

  private selectDay(key: string, setup: boolean): void {
    if (this.dateOpen || this.busy) return;
    const run = this.runId;
    this.dateOpen = true;
    try {
      this.getUIContext().showDatePickerDialog({ start: calendarStart(), end: calendarEnd(),
        selected: pickerDate(text(setup ? this.config : this.form, key)), lunar: false, mode: DatePickerMode.DATE,
        onDateAccept: (date: Date) => {
          if (!this.valid(run)) return;
          if (setup) this.setConfig(key, pickedValue(date));
          else this.setForm(key, pickedValue(date));
        }, onDidDisappear: () => { this.dateOpen = false; } });
    } catch (_) { this.dateOpen = false; this.error = '日期选择器未打开，请稍后重试。'; }
  }

  private async chooseFiles(mode: string): Promise<void> {
    if (this.busy || !this.active()) return;
    const id = text(this.config, 'projectId');
    if (mode === 'input' && !id) { this.error = '先选择已有项目，才能读取其资料包。'; return; }
    const run = this.runId;
    this.busy = '正在读取云盘资料…';
    try {
      const response = await app.client.workspaceGet(mode === 'input' ?
        '/ledger/api/drive/project?projectId=' + encodeURIComponent(id) : '/ledger/api/drive/state');
      if (!this.valid(run)) return;
      this.fileChoices = recordList(response['files']).filter((row: DataRecord) => row['trash'] !== true &&
        (mode === 'input' ? row['aiEligible'] === true : row['private'] !== true && row['legacy'] !== true));
      this.fileMode = mode;
      this.show('files');
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message;
    } finally { if (this.valid(run)) this.busy = ''; }
  }

  private pickedFiles(): DataRecord[] {
    return this.fileMode === 'input' ? this.inputFiles : this.fileMode === 'shared' ? this.sharedFiles : recordList(this.form['files']);
  }

  private toggleFile(row: DataRecord): void {
    const id = text(row, 'id');
    const selected = this.pickedFiles();
    const retained = selected.filter((item: DataRecord) => text(item, 'id') !== id);
    let next = retained;
    if (retained.length === selected.length) {
      const max = this.fileMode === 'input' ? 8 : 12;
      if (selected.length >= max) { this.error = '已达到可选文件数量上限。'; return; }
      const file: DataRecord = { 'id': id, 'name': text(row, 'name'), 'size': Number(row['size']) };
      next = selected.concat([file]);
    }
    if (this.fileMode === 'input') this.inputFiles = next;
    else if (this.fileMode === 'shared') this.sharedFiles = next;
    else this.setForm('files', next);
  }

  private async generate(online: boolean): Promise<void> {
    if (this.busy || this.isPending() || !this.active()) return;
    const run = this.runId;
    try {
      const input = this.payload(online);
      if (online && !await this.confirm('使用豆包生成方案？',
        '仅把你填写的规划需求与选中的项目资料用于生成方案。结果先核对，再由你决定是否发送委托。', '加入 AI 队列')) return;
      if (!this.valid(run) || this.busy) return;
      this.error = '';
      this.busy = online ? '正在加入后台队列…' : '正在整理参考方案…';
      if (online) {
        const id = this.taskId && !this.taskState ? this.taskId : util.generateRandomUUID();
        this.taskId = id;
        this.taskState = '';
        const packet: DataRecord = { 'action': 'start', 'id': id, 'kind': 'planner', 'title': text(input, 'name'),
          'input': input, 'draft': this.taskDraft() };
        await app.client.workspacePost(TASKS, packet);
        if (!this.valid(run)) return;
        this.taskState = 'queued';
        this.message = '已加入 AI 任务队列，可以退出并从任务列表继续。';
        this.armPoll();
      } else {
        const result = await app.client.workspacePost(PLANNER, input);
        if (this.valid(run)) { this.taskId = ''; this.taskState = ''; this.adopt(result); }
      }
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message;
    } finally { if (this.valid(run)) this.busy = ''; }
  }

  private stopPoll(): void { if (this.pollId >= 0) clearTimeout(this.pollId); this.pollId = -1; }
  private armPoll(): void {
    this.stopPoll();
    if (this.active() && this.visible) this.pollId = setTimeout(() => { this.poll(); }, 2500);
  }

  private async poll(): Promise<void> {
    if (!this.active() || !this.visible || this.busy || !this.taskId || app.offline) return;
    const run = this.runId;
    try {
      const task = await app.client.workspaceGet(TASKS + '?id=' + encodeURIComponent(this.taskId));
      if (!this.valid(run)) return;
      const kind = text(task, 'kind');
      if ((kind !== 'planner' && kind !== 'assessment') || text(task, 'id') !== this.taskId) {
        throw new LedgerError('未找到指定的组队任务。');
      }
      const proposal = kind === 'assessment' ? objectRecord(objectRecord(task['result'])['planner']) : task;
      const input = objectRecord(proposal['input']);
      if (kind === 'assessment' && (!proposal['result'] || !text(input, 'projectId') ||
        text(input, 'projectId') !== text(objectRecord(task['input']), 'projectId') ||
        text(input, 'projectId') !== text(this.config, 'projectId'))) {
        throw new LedgerError('组队建议已变更，请从项目重新打开。');
      }
      if (!this.state?.connected || text(input, 'origin') !== this.state.origin || text(input, 'code') !== text(this.state.me, 'code')) {
        throw new LedgerError('原工作室身份已变化，请重新选择项目与伙伴。');
      }
      this.taskState = text(task, 'status');
      if (this.isPending()) { this.armPoll(); return; }
      if (proposal['result']) {
        this.setConfig('projectId', text(input, 'projectId'));
        this.setConfig('name', text(input, 'name'));
        this.setConfig('categoryId', text(input, 'categoryId'));
        this.setConfig('brief', text(input, 'brief'));
        this.setConfig('start', text(input, 'start'));
        this.setConfig('end', text(input, 'end'));
        this.setConfig('limit', Number(input['capCents']) ? (Number(input['capCents']) / 100).toFixed(2) : '');
        this.selected = stringList(input['codes']);
        this.adopt(objectRecord(proposal['result']), objectRecord(task['draft']));
      } else {
        this.error = text(task, 'error') || '本次任务未生成可核对的方案。';
      }
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message + ' 可稍后从 AI 任务重新打开。';
    }
  }

  private adopt(plan: DataRecord, saved: DataRecord = {}): void {
    this.plan = plan;
    this.newId = text(saved, 'newId') || this.newId;
    this.createdId = text(saved, 'createdId');
    this.dispatchLocked = saved['frozen'] === true;
    this.sharedFiles = recordList(saved['shared']);
    this.publicBrief = text(saved, 'publicBrief');
    this.showName = saved['showName'] === true;
    const restored = recordList(saved['orders']);
    const usable = Array.isArray(saved['orders']) && restored.length === (saved['orders'] as Object[]).length &&
      restored.every((row: DataRecord): boolean =>
        !!text(row, 'requestId') && Array.isArray(row['lines']) && Array.isArray(row['files']));
    if (!usable && (this.dispatchLocked || saved['orders'] !== undefined)) {
      throw new LedgerError('组队草稿不完整，请先核对已发委托。');
    }
    this.storedNotes = {};
    for (const field of ['memo', 'gaps']) {
      if (typeof saved[field] === 'string') {
        this.storedNotes[field] = saved[field];
      }
    }
    this.drafts = usable ? restored.map((row: DataRecord): DataRecord => {
      const start = text(row, 'workStart') || text(row, 'start');
      const end = text(row, 'workEnd') || text(row, 'end');
      const payment = text(row, 'payDue') || text(row, 'pay');
      return updateRecord(updateRecord(updateRecord(row, 'workStart', start), 'workEnd', end), 'payDue', payment);
    }) : recordList(plan['orders']).map((row: DataRecord): DataRecord => {
      const end = text(row, 'end') || text(this.config, 'end');
      const draft: DataRecord = { 'code': text(row, 'code'), 'title': text(row, 'title'), 'scope': text(row, 'scope'),
        'reason': text(row, 'reason'), 'workStart': text(row, 'start') || text(this.config, 'start'),
        'workEnd': end, 'due': end, 'payDue': plus(end, 7), 'lines': recordList(row['lines']),
        'files': [], 'requestId': util.generateRandomUUID(), 'allowCost': false };
      return draft;
    });
    this.show('draft');
    this.message = '';
  }

  private taskDraft(): DataRecord {
    const orders = this.drafts.map((row: DataRecord): DataRecord => updateRecord(updateRecord(updateRecord(row,
      'start', text(row, 'workStart')), 'end', text(row, 'workEnd')), 'pay', text(row, 'payDue')));
    const draft: DataRecord = { 'newId': this.newId, 'orders': orders, 'shared': this.sharedFiles, 'showName': this.showName,
      'publicBrief': this.publicBrief, 'frozen': this.dispatchLocked, 'createdId': this.createdId };
    for (const field of Object.keys(this.storedNotes)) {
      draft[field] = this.storedNotes[field];
    }
    return draft;
  }

  private async persist(): Promise<void> {
    if (!this.taskId) return;
    const body: DataRecord = { 'action': 'draft', 'id': this.taskId, 'draft': this.taskDraft() };
    await app.client.workspacePost(TASKS, body);
  }

  private async personal(action: string): Promise<void> {
    if (!this.active() || this.busy) return;
    const run = this.runId;
    try {
      const input = this.payload(false);
      if (action === 'export' && !await this.confirm('生成个人 AI 提示词？',
        '提示词含本次需求及选择资料中提取的正文。确认内容可向你使用的工具披露之后再复制。', '生成提示词')) return;
      if (!this.valid(run) || this.busy) return;
      input['mode'] = action;
      input['allowCopy'] = true;
      if (action === 'import') { input['key'] = this.personalKey; input['reply'] = this.personalReply; }
      this.busy = '正在核对方案…';
      const result = await app.client.workspacePost(PLANNER, input);
      if (!this.valid(run)) return;
      if (action === 'export') {
        this.personalKey = text(result, 'key');
        this.personalPrompt = text(result, 'prompt');
        this.personalReply = '';
        this.show('personal');
      } else {
        this.adopt(result);
        this.personalPrompt = '';
        this.personalReply = '';
        this.personalKey = '';
      }
    } catch (error) { if (this.valid(run)) this.error = (error as Error).message; }
    finally { if (this.valid(run)) this.busy = ''; }
  }

  private partner(code: string): DataRecord {
    return recordList(this.plan['partners']).find((row: DataRecord) => text(row, 'code') === code) || {};
  }
  private outFiles(row: DataRecord): DataRecord[] {
    const files = this.sharedFiles.slice();
    for (const file of recordList(row['files'])) {
      if (!files.some((existing: DataRecord) => text(existing, 'id') === text(file, 'id'))) files.push(file);
    }
    return files;
  }
  private estimate(row: DataRecord): string {
    try { return amountText(lineTotal(this.partner(text(row, 'code')), recordList(row['lines']))); }
    catch (_) { return '报价待核对'; }
  }
  private total(): number {
    let total = 0;
    for (const row of this.drafts) total += lineTotal(this.partner(text(row, 'code')), recordList(row['lines']));
    if (!Number.isSafeInteger(total)) throw new LedgerError('方案总金额超出允许范围。');
    return total;
  }
  private sumText(): string {
    try { return amountText(this.total()); }
    catch (_) { return '待核对'; }
  }
  private draftLimit(): number {
    try {
      const limit = text(this.config, 'limit').trim();
      return limit ? checkedAmount(limit) : 0;
    } catch (_) { return 0; }
  }
  private setEdit(code: string): void {
    if (this.dispatchLocked) return;
    const row = this.drafts.find((item: DataRecord) => text(item, 'code') === code);
    if (!row) return;
    this.current = code;
    this.form = updateRecord(row, 'title', text(row, 'title'));
    this.show('edit');
  }
  private lineQuantity(id: string): string {
    const row = recordList(this.form['lines']).find((item: DataRecord) => text(item, 'id') === id);
    return row ? text(row, 'qty') : '';
  }
  private setLine(id: string, value: string): void {
    const rows = recordList(this.form['lines']).filter((item: DataRecord) => text(item, 'id') !== id);
    if (/^\d{1,4}$/.test(value) && Number(value) > 0) {
      const item: DataRecord = { 'id': id, 'qty': Number(value) };
      rows.push(item);
    }
    this.setForm('lines', rows);
  }
  private editablePacket(row: DataRecord, actualProject: string): DataRecord {
    const personalized = updateRecord(updateRecord(updateRecord(row, 'projectId', actualProject), 'publicName',
      this.showName ? text(this.config, 'name') : text(row, 'title')), 'brief', this.publicBrief);
    return orderSubmission(personalized, this.partner(text(row, 'code')), recordList(row['lines']), text(row, 'requestId'), this.outFiles(row));
  }
  private async saveEdit(): Promise<void> {
    if (!this.active() || this.busy) return;
    try {
      const row = this.form;
      this.editablePacket(row, text(this.config, 'projectId') || this.newId);
      this.drafts = this.drafts.map((item: DataRecord) => text(item, 'code') === this.current ? row : item);
      this.show('draft');
      if (this.taskId) {
        try { await this.persist(); }
        catch (_) { this.message = '本机调整已保留，暂未同步到 AI 任务。'; }
      }
    } catch (error) { this.error = (error as Error).message; }
  }
  private async removeDraft(): Promise<void> {
    if (this.dispatchLocked) return;
    if (await this.confirm('移除本次分工？', '该伙伴将不在本次发送范围。', '移除')) {
      this.drafts = this.drafts.filter((item: DataRecord) => text(item, 'code') !== this.current);
      this.show('draft');
    }
  }
  private reviewBatch(): void {
    try {
      if (!this.drafts.length) throw new LedgerError('没有可发送的委托。请重新检查伙伴服务或预算。');
      if (this.draftLimit() > 0 && this.total() > this.draftLimit()) throw new LedgerError('本次预计总价超出预算，请调整清单。');
      for (const row of this.drafts) {
        if (row['sent'] !== true) this.editablePacket(row, text(this.config, 'projectId') || this.newId);
      }
      this.show('review');
    } catch (error) { this.error = (error as Error).message; }
  }

  private async resolveProject(run: number): Promise<string> {
    const selected = text(this.config, 'projectId') || this.createdId;
    if (selected) {
      if (app.snapshot.records.some((row: DataRecord) => text(row, 'kind') === 'project' &&
          text(row, 'id') === selected && text(row, 'status') !== '已归档')) return selected;
      throw new LedgerError('项目状态已变更，请刷新后核对。');
    }
    if (app.snapshot.records.some((row: DataRecord) => text(row, 'kind') === 'project' && text(row, 'id') === this.newId)) return this.newId;
    const rights = app.client.session.permissionKey;
    if (!rights.includes('project.write') || !rights.includes('finance.write')) throw new LedgerError('当前账号不能新建项目。请选择已有项目。');
    const settings = app.snapshot.records.find((row: DataRecord) => text(row, 'kind') === 'settings');
    const rate = settings ? Number(settings['rate']) : 6;
    const record: DataRecord = { 'id': this.newId, 'kind': 'project', 'code': '保存后自动分配', 'name': text(this.config, 'name').trim(),
      'categoryId': text(this.config, 'categoryId'), 'budget': 0, 'contactId': '', 'contract': 0,
      'rate': Number.isFinite(rate) ? rate : 6, 'status': '制作中' };
    await app.save(record, '');
    if (!this.valid(run)) throw new LedgerError('工作室身份已变化。');
    await app.refresh();
    if (!this.valid(run) || !app.snapshot.records.some((row: DataRecord) => text(row, 'kind') === 'project' && text(row, 'id') === this.newId)) {
      throw new LedgerError('未确认项目已保存到服务器，本批委托未发送。');
    }
    return this.newId;
  }

  private async sendBatch(): Promise<void> {
    if (!this.reviewed || this.busy || !this.active() || app.offline) return;
    const run = ++this.runId;
    this.error = '';
    this.message = '';
    this.busy = '正在核对项目与伙伴…';
    try {
      if (this.draftLimit() > 0 && this.total() > this.draftLimit()) throw new LedgerError('预计总价超出预算。');
      const state = readOpcState(await app.client.workspaceGet(NETWORK + 'state'));
      if (!this.valid(run)) return;
      const code = text(state.me, 'code');
      if (!this.state?.connected || !state.connected || state.capabilities['order'] === false ||
          code !== text(this.state.me, 'code') || state.origin !== this.state.origin) throw new LedgerError('柏应网络身份或发单权限已变化。');
      this.createdId = await this.resolveProject(run);
      if (!this.valid(run)) return;
      this.dispatchLocked = true;
      if (this.taskId) await this.persist();
      const next = this.drafts.slice();
      for (let i = 0; i < next.length; i++) {
        const row = next[i];
        if (!this.valid(run)) return;
        if (row['sent'] === true) continue;
        const peer = text(row, 'code');
        const id = code + '-' + text(row, 'requestId');
        const exists = state.orders.find((item: DataRecord) => text(item, 'id') === id && text(item, 'to') === peer &&
          text(item, 'from') === code && text(item, 'projectId') === this.createdId);
        try {
          if (!exists) {
            const current = state.members.find((item: DataRecord) => text(item, 'code') === peer);
            if (!current || current['available'] !== true || current['version'] !== this.partner(peer)['version']) {
              throw new LedgerError('伙伴报价或接单状态已变化，请在协作单核对。');
            }
            this.busy = '正发送给 ' + text(current, 'name') + '…';
            const packet = this.editablePacket(row, this.createdId);
            const result = readOpcState(await app.client.workspacePost(NETWORK + 'order', packet));
            if (!this.valid(run)) return;
            if (!result.orders.some((item: DataRecord) => text(item, 'id') === id && text(item, 'from') === code &&
              text(item, 'to') === peer && text(item, 'projectId') === this.createdId)) {
              throw new LedgerError('发送结果暂未确认，请刷新协作单。');
            }
          }
          next[i] = updateRecord(updateRecord(row, 'sent', true), 'error', '');
        } catch (error) {
          if (!this.valid(run)) return;
          next[i] = updateRecord(row, 'error', (error as Error).message);
        }
        this.drafts = next.slice();
      }
      if (this.taskId) {
        try { await this.persist(); }
        catch (_) { if (this.valid(run)) this.message = '任务草稿未能同步，请先核对协作记录。'; }
      }
      if (!this.valid(run)) return;
      this.show('result');
      const sent = this.drafts.filter((row: DataRecord) => row['sent'] === true).length;
      this.message = '已确认发送 ' + sent + ' / ' + this.drafts.length + ' 单。' + (this.message ? ' ' + this.message : '');
    } catch (error) {
      if (this.valid(run)) this.error = (error as Error).message;
    } finally { if (this.valid(run)) this.busy = ''; }
  }

  private async openNetwork(): Promise<void> {
    if (this.busy || !this.active()) return;
    const params: PlannerRoute = { projectId: this.createdId || text(this.config, 'projectId') };
    try { await router.pushUrl({ url: 'pages/OpcNetwork', params: params }); }
    catch (_) { this.error = '暂时无法打开协作单，请稍后重试。'; }
  }

  @Builder
  note(line: string) {
    Text(line).width('100%').fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary'))
  }

  @Builder
  primary(label: string, allowed: boolean, action: () => void) {
    Button(this.busy || label).width('100%').constraintSize({ minHeight: 50 }).fontSize(16)
      .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
      .enabled(allowed && !this.busy).onClick(action)
  }

  @Builder
  secondary(label: string, action: () => void) {
    Button(label).width('100%').constraintSize({ minHeight: 44 }).backgroundColor($r('app.color.accent_container'))
      .fontColor($r('app.color.accent')).enabled(!this.busy).onClick(action)
  }

  @Builder
  option(label: string, chosen: boolean, action: () => void) {
    Button() {
      Row({ space: 10 }) {
        Text(chosen ? '已选' : '选择').fontSize(12).fontColor(chosen ? $r('app.color.accent') : $r('app.color.text_secondary'))
        Text(label).fontSize(15).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start)
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').padding(12).constraintSize({ minHeight: 46 })
      .backgroundColor(chosen ? $r('app.color.accent_container') : $r('app.color.input_surface'))
      .enabled(!this.busy).onClick(action).accessibilityText(label + (chosen ? '，已选' : '，未选'))
  }

  @Builder
  setupView() {
    if (!this.state?.connected || this.state.capabilities['order'] === false) {
      LedgerEmpty({ title: '尚不能开始组队', subtitle: '请先接入柏应网络并确认当前工作室的发单权限。' })
      this.secondary('前往协作网络', () => { this.openNetwork(); })
      this.secondary('重新读取', () => { this.load(); })
    } else {
      LedgerHeading({ title: '选择项目与伙伴', subtitle: '方案按已发布服务、报价和档期试算。' })
      Select(this.projectOptions()).value(text(this.config, 'projectId') ? text(this.config, 'name') : '新项目 · 确认发送后创建')
        .width('100%').height(52).onSelect((index: number) => {
          const row = this.projects()[index - 1];
          this.setProject(row ? text(row, 'id') : '');
        })
      FormField({ label: '项目名称', value: text(this.config, 'name'),
        onValueChange: (value: string) => { this.setConfig('name', value); } })
      FormNote({ label: '需求及交付标准', value: text(this.config, 'brief'), maxLength: 4000,
        onValueChange: (value: string) => { this.setConfig('brief', value); } })
      FormField({ label: '本批委托预算（元，选填）', value: text(this.config, 'limit'), inputType: InputType.NUMBER_DECIMAL,
        onValueChange: (value: string) => { this.setConfig('limit', value); } })
      FormDate({ label: '工作开始日', value: text(this.config, 'start'), onPick: () => { this.selectDay('start', true); } })
      FormDate({ label: '工作结束日', value: text(this.config, 'end'), onPick: () => { this.selectDay('end', true); } })
      if (text(this.config, 'projectId')) {
        this.secondary('选择参与规划的项目资料 · ' + this.inputFiles.length + ' 份', () => { this.chooseFiles('input'); })
      }
      LedgerHeading({ title: '伙伴范围 · 已选 ' + this.selected.length + ' 家', subtitle: '最多选择 24 家可接单并已发布服务的伙伴。' })
      Search({ value: this.query, placeholder: '搜伙伴、城市或服务' }).height(48).backgroundColor($r('app.color.input_surface'))
        .onChange((value: string) => { this.query = value; })
      if (!this.candidates().length) { this.note('没有符合条件的候选伙伴。') }
      ForEach(this.candidates(), (row: DataRecord) => {
        this.option(text(row, 'name') + ' · ' + text(row, 'code') + ' · ' +
          (row['shareBusy'] === true ? '已共享档期' : '档期待确认'), this.selected.includes(text(row, 'code')),
          () => { this.toggleCandidate(text(row, 'code')); })
      }, (row: DataRecord) => text(row, 'code'))
      if (this.isPending()) {
        LedgerStatus({ label: this.taskState === 'running' ? 'AI 正在整理' : 'AI 已排队', tone: 'warning' })
        this.secondary('刷新任务进度', () => { this.poll(); })
      } else {
        if (this.aiReady) {
          this.primary('用豆包生成待核对方案', this.selected.length > 0, () => { this.generate(true); })
          this.secondary('按本地规则试算', () => { this.generate(false); })
        } else {
          this.primary('按本地规则试算', this.selected.length > 0, () => { this.generate(false); })
          this.note('如果当前主账号已连接豆包，组队也可加入 AI 任务队列。')
        }
        this.secondary('生成个人 AI 提示词', () => { this.personal('export'); })
      }
    }
  }

  @Builder
  draftView() {
    LedgerHeading({ title: text(this.config, 'name'), subtitle: '方案来源 · ' + (text(this.plan, 'source') || '工作台') })
    LedgerInfoRow({ label: '本批委托参考总价', value: this.sumText() })
    if (this.draftLimit() > 0) { LedgerInfoRow({ label: '本次试算预算', value: amountText(this.draftLimit()) }) }
    if (text(this.plan, 'summary')) { this.note(text(this.plan, 'summary')) }
    ForEach(stringList(this.plan['warnings']), (line: string, index: number) => { this.note(line) }, (line: string, index: number) => line + index)
    ForEach(stringList(this.plan['steps']), (line: string, index: number) => {
      this.note((index + 1) + '. ' + line)
    }, (line: string, index: number) => line + index)
    if (stringList(this.plan['gaps']).length) { LedgerHeading({ title: '仍需确认' }) }
    ForEach(stringList(this.plan['gaps']), (line: string, index: number) => { this.note(line) }, (line: string, index: number) => line + index)
    LedgerHeading({ title: '逐单核对分工' })
    ForEach(this.drafts, (row: DataRecord) => {
      LedgerMenuRow({ title: text(row, 'title'), subtitle: text(this.partner(text(row, 'code')), 'name') + ' · ' +
        (row['sent'] === true ? '已发送' : '待核对'), value: this.estimate(row), onChoose: () => { this.setEdit(text(row, 'code')); } })
    }, (row: DataRecord) => text(row, 'requestId'))
    if (!this.dispatchLocked && this.drafts.length) {
      this.secondary('选择共用附件 · ' + this.sharedFiles.length + ' 份', () => { this.chooseFiles('shared'); })
      this.option('向参与方公开真实项目名称', this.showName, () => { this.showName = !this.showName; })
      FormNote({ label: '给参与方看的项目简介（选填）', value: this.publicBrief, maxLength: 800,
        onValueChange: (value: string) => { this.publicBrief = value; } })
    }
    if (this.drafts.length) { this.primary('核对发送内容', true, () => { this.reviewBatch(); }) }
    else { LedgerEmpty({ title: '当前方案没有待发委托', subtitle: '请核对候选伙伴、服务档位与预算。' }) }
  }

  @Builder
  editView() {
    LedgerHeading({ title: text(this.partner(this.current), 'name'), subtitle: text(this.form, 'reason') })
    FormField({ label: '对外委托名称', value: text(this.form, 'title'), onValueChange: (value: string) => { this.setForm('title', value); } })
    FormNote({ label: '对外工作范围与验收标准', value: text(this.form, 'scope'), maxLength: 1500,
      onValueChange: (value: string) => { this.setForm('scope', value); } })
    FormDate({ label: '开工日期', value: text(this.form, 'workStart'), onPick: () => { this.selectDay('workStart', false); } })
    FormDate({ label: '完工日期', value: text(this.form, 'workEnd'), onPick: () => { this.selectDay('workEnd', false); } })
    FormDate({ label: '交付日期', value: text(this.form, 'due'), onPick: () => { this.selectDay('due', false); } })
    FormDate({ label: '约定付款日期', value: text(this.form, 'payDue'), onPick: () => { this.selectDay('payDue', false); } })
    LedgerHeading({ title: '服务数量与档位' })
    ForEach(recordList(this.partner(this.current)['services']).filter((row: DataRecord) => Number(row['priceCents']) > 0), (row: DataRecord) => {
      FormField({ label: text(row, 'name') + ' · ' + amountText(row['priceCents']) + ' / ' + text(row, 'unit'),
        value: this.lineQuantity(text(row, 'id')), placeholder: '留空则不选择', inputType: InputType.Number,
        onValueChange: (value: string) => { this.setLine(text(row, 'id'), value); } })
    }, (row: DataRecord) => text(row, 'id'))
    LedgerInfoRow({ label: '当前单预计金额', value: this.estimate(this.form) })
    this.secondary('选择随本单发送的附件 · ' + recordList(this.form['files']).length + ' 份', () => { this.chooseFiles('single'); })
    this.option('允许该伙伴提交制作报价', this.form['allowCost'] === true,
      () => { this.setForm('allowCost', this.form['allowCost'] !== true); })
    this.primary('保存此单调整', true, () => { this.saveEdit(); })
    this.secondary('移除此单', () => { this.removeDraft(); })
  }

  @Builder
  reviewView() {
    LedgerHeading({ title: '确认发送范围', subtitle: '逐项核对接收方、金额和附件。' })
    LedgerInfoRow({ label: '本批合计', value: this.sumText() })
    if (!text(this.config, 'projectId') && !this.createdId) {
      this.note('确认后会先新建项目，自有预算为零，再发送逐单委托。')
    }
    ForEach(this.drafts, (row: DataRecord) => {
      Column({ space: 8 }) {
        LedgerHeading({ title: text(this.partner(text(row, 'code')), 'name'), subtitle: this.estimate(row) })
        LedgerInfoRow({ label: text(row, 'title'), value: text(row, 'scope') })
        LedgerInfoRow({ label: '日期', value: text(row, 'workStart') + ' 至 ' + text(row, 'workEnd') +
          ' · 交付 ' + text(row, 'due') + ' · 付款 ' + text(row, 'payDue') })
        if (row['allowCost'] === true) { this.note('允许提交制作报价') }
        ForEach(this.outFiles(row), (file: DataRecord) => {
          this.note('随单附件 · ' + text(file, 'name'))
        }, (file: DataRecord) => text(file, 'id'))
        if (row['sent'] === true) { LedgerStatus({ label: '已发送', tone: 'success' }) }
      }.width('100%').padding(14).backgroundColor($r('app.color.surface')).borderRadius(13)
    }, (row: DataRecord) => text(row, 'requestId'))
    this.option('已核对伙伴、分工、日期、金额和外发资料', this.reviewed, () => { this.reviewed = !this.reviewed; })
    this.primary('确认逐单发送', this.reviewed && this.drafts.some((row: DataRecord) => row['sent'] !== true),
      () => { this.sendBatch(); })
  }

  @Builder
  resultView() {
    LedgerHeading({ title: '本批委托结果', subtitle: '已确认的委托可以在协作单中查看。' })
    ForEach(this.drafts, (row: DataRecord) => {
      LedgerInfoRow({ label: text(this.partner(text(row, 'code')), 'name') + ' · ' +
        (row['sent'] === true ? '已发送' : '未确认'), value: text(row, 'error') || text(row, 'title') })
    }, (row: DataRecord) => text(row, 'requestId'))
    this.primary('查看协作单', true, () => { this.openNetwork(); })
    if (this.drafts.some((row: DataRecord) => row['sent'] !== true)) {
      this.secondary('核对并重试未确认的委托', () => { this.reviewBatch(); })
    }
    this.secondary('结束本次方案', () => { this.back(); })
  }

  @Builder
  filesView() {
    LedgerHeading({ title: this.fileMode === 'input' ? '选择项目规划资料' : '选择随单资料',
      subtitle: this.fileMode === 'input' ? '限项目资料包中允许识别的文件，最多 8 份。' : '对方只会收到你选中的文件。' })
    if (!this.fileChoices.length) { LedgerEmpty({ title: '没有可选文件', subtitle: '请在工作云盘中查看项目资料与文件权限。' }) }
    ForEach(this.fileChoices, (row: DataRecord) => {
      this.option(text(row, 'name'), this.pickedFiles().some((file: DataRecord) => text(file, 'id') === text(row, 'id')),
        () => { this.toggleFile(row); })
    }, (row: DataRecord) => text(row, 'id'))
    this.primary('完成选择 · ' + this.pickedFiles().length + ' 份', true, () => { this.back(); })
    this.secondary('打开项目资料和工作云盘', () => { this.openDrive(); })
  }

  private async openDrive(): Promise<void> {
    if (this.busy || !this.active()) return;
    const params: PlannerRoute = { projectId: text(this.config, 'projectId') };
    try { await router.pushUrl({ url: 'pages/Drive', params: params }); }
    catch (_) { this.error = '工作云盘暂未打开，请重试。'; }
  }

  @Builder
  personalView() {
    LedgerHeading({ title: '个人 AI 提示词', subtitle: '复制前请检查项目资料是否适合交给使用的工具。' })
    LedgerInfoRow({ label: '可复制提示词', value: this.personalPrompt })
    FormNote({ label: '粘贴工具返回的完整 JSON', value: this.personalReply, maxLength: 26000,
      onValueChange: (value: string) => { this.personalReply = value; } })
    this.primary('检验并导入方案', !!this.personalReply.trim(), () => { this.personal('import'); })
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.back(); } })
      Text('项目总览与智能组队').layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: 'planner' })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.active() || !this.visible) {
            Column() {
              LedgerEmpty({ title: '当前工作台已锁定' })
            }.width('100%').padding({ top: this.safeTop + TITLE_BAR_HEIGHT })
          } else {
            Scroll(this.scroller) {
              Column({ space: 12 }) {
                if (this.error) {
                  Text(this.error).width('100%').padding(12).borderRadius(12).fontSize(14).lineHeight(22)
                    .fontColor($r('app.color.contract_danger')).backgroundColor($r('app.color.input_surface'))
                }
                if (this.busy) { this.note(this.busy) }
                if (this.message) { this.note(this.message) }
                if (app.offline) {
                  LedgerEmpty({ title: '联网后继续组队', subtitle: '需先核对最新伙伴报价与委托权限。' })
                } else {
                  if (this.mode === 'setup') { this.setupView() }
                  if (this.mode === 'draft') { this.draftView() }
                  if (this.mode === 'edit') { this.editView() }
                  if (this.mode === 'review') { this.reviewView() }
                  if (this.mode === 'result') { this.resultView() }
                  if (this.mode === 'files') { this.filesView() }
                  if (this.mode === 'personal') { this.personalView() }
                }
              }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: this.safeTop + TITLE_BAR_HEIGHT + 12, left: 20, right: 20, bottom: 28 })
            }.width('100%').layoutWeight(1).scrollBar(BarState.Auto).align(Alignment.Top)
          }
        }.width('100%').height('100%').padding({ bottom: this.safeBottom })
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
