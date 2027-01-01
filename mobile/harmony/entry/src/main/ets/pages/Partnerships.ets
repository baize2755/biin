import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { FinanceSummary } from '../components/FinanceSummary';
import { addonContractAmounts } from '../core/ProjectAddons';
import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { readOpcState, updateRecord, amountText, checkedAmount, cloudCents, objectRecord, recordList, stringList } from '../core/Collaboration';
import { AGREEMENTS_API, ASSESSMENT_API, BUDGET_API, SHARE_RISK, percent, starterStages, changeStage, stageAmounts,
  checkedStages, projectAmounts, overviewRequest, budgetRequest, saveBudgetRequest, profitPreview, invitationRequest, claimRequest,
  costRequest, partnershipState, shareInput, eligibleEntries, linkedReview, payoutPreview, checkedAgreements } from '../core/Partnership';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';
import { FormField, FormNote } from '../components/FormFields';

interface PartnershipRoute {
  projectId?: string;
  agreementId?: string;
  quoteCents?: number;
}

const INVOICE: Record<string, string> = { 'pending': '待补票', 'received': '已收票', 'none': '无需发票' };
const PAYMENT: Record<string, string> = { 'due': '待付款', 'paid': '已付待核实', 'verified': '已核实' };
const STEPS: Record<string, string> = { 'list': '项目合伙', 'select': '选择项目', 'budget': '项目评估与预算', 'overview': '编辑项目总览',
  'invite': '按序邀请', 'detail': '合伙详情', 'expense': '共担开支', 'invoice': '票税核对', 'settle': '结算清分' };

@Entry
@Component
struct Partnerships {
  @StorageLink('locked') @Watch('lockChanged') private locked: boolean = true;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private screen: string = 'list';
  @State private feedback: string = '';
  @State private failed: boolean = false;
  @State private busy: string = '';
  @State private agreements: DataRecord[] = [];
  @State private agreementId: string = '';
  @State private projects: DataRecord[] = [];
  @State private me: string = '';
  @State private members: DataRecord[] = [];
  @State private draft: DataRecord = {};
  @State private stages: DataRecord[] = [];
  @State private summary: string = '';
  @State private suggestion: DataRecord = {};
  @State private assessment: DataRecord = {};
  @State private assessmentNote: string = '';
  @State private overviewForm: DataRecord = {};
  @State private conflict: DataRecord = {};
  private originalOverview: string = '';
  @State private autoBudget: boolean = false;
  private assessmentTimer: number = -1;
  private budgetRoute: boolean = false;
  private pageActive: boolean = true;
  @State private invitees: string[] = [];
  @State private shareValue: string = '20';
  @State private cost: DataRecord = {};
  @State private actual: string = '';
  @State private query: string = '';
  @State private version: number = -1;
  private scope: string = '';
  private generation: number = 0;
  private idempotency: string = '';
  private lastCommand: string = '';
  private dirty: boolean = false;
  private scroller: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    const params = this.getUIContext().getRouter().getParams() as PartnershipRoute;
    this.projects = app.snapshot.records.filter((row: DataRecord) => text(row, 'kind') === 'project' && text(row, 'status') !== '已归档');
    const project = this.projects.find((row: DataRecord) => text(row, 'id') === params?.projectId);
    if (project) {
      this.budgetRoute = true;
      this.openBudget(project, params?.quoteCents || 0);
    } else {
      this.load(params?.agreementId || '');
    }
  }

  onPageHide(): void {
    this.pageActive = false;
    this.stopPolling();
  }

  onPageShow(): void {
    this.pageActive = true;
    if (this.screen === 'detail' && this.agreementId && !this.busy && this.scope === app.scope && !this.locked) {
      this.load(this.agreementId);
    }
    this.scheduleRead();
  }

  aboutToDisappear(): void {
    this.stopPolling();
    this.assessment = {};
    this.assessmentNote = '';
    this.overviewForm = {};
    this.conflict = {};
    this.originalOverview = '';
    this.generation++;
    this.scope = '';
  }

  lockChanged(): void {
    if (!this.locked) return;
    this.aboutToDisappear();
    this.draft = {};
    this.cost = {};
    this.suggestion = {};
    this.agreements = [];
    this.members = [];
    this.projects = [];
    this.stages = [];
    this.invitees = [];
    this.lastCommand = '';
    this.summary = '';
    this.actual = '';
    this.feedback = '';
    this.busy = '';
    this.screen = 'list';
  }

  private valid(run: number): boolean {
    return !!this.scope && this.scope === app.scope && !this.locked && this.generation === run;
  }

  private message(value: string, failed: boolean = false): void {
    this.feedback = value;
    this.failed = failed;
  }

  private go(next: string): void {
    this.stopPolling();
    this.screen = next;
    this.scheduleRead();
    this.message('');
    this.query = '';
    try {
      this.scroller.scrollEdge(Edge.Top);
    } catch (_) {
      // The first route can be opened before Scroll is mounted.
    }
  }

  private async confirm(title: string, message: string, action: string): Promise<boolean> {
    const run = this.generation;
    if (!this.valid(run) || !this.visible || this.busy) return false;
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({ title: title, message: message,
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: action, color: $r('app.color.accent') }] });
      return this.valid(run) && this.visible && result.index === 1;
    } catch (_) {
      return false;
    }
  }

  onBackPress(): boolean {
    if (!this.scope || (this.screen === 'list' && !this.busy)) return false;
    this.back();
    return true;
  }

  private async back(): Promise<void> {
    if (this.busy) return;
    if (!this.scope || this.screen === 'list') {
      this.getUIContext().getRouter().back();
      return;
    }
    if (this.screen === 'overview') {
      if (this.originalOverview !== JSON.stringify(this.overviewForm) &&
        !await this.confirm('放弃总览修改？', '原有方案和预算将保留。', '放弃')) {
        return;
      }
      this.finishOverview();
      return;
    }
    if (this.screen === 'invite') {
      this.go('budget');
      return;
    }
    if (this.dirty && !await this.confirm('放弃本次填写？', '未提交的修改会丢失。', '放弃')) return;
    this.dirty = false;
    if (this.screen === 'budget' && this.budgetRoute) {
      this.getUIContext().getRouter().back();
      return;
    }
    if (['expense', 'invoice', 'settle'].includes(this.screen)) {
      this.go('detail');
    } else {
      this.go('list');
      if (!this.me) this.load();
    }
  }

  private item(): DataRecord {
    return this.agreements.find((row: DataRecord) => text(row, 'id') === this.agreementId) || {};
  }

  private owner(): boolean {
    return !!this.me && text(this.item(), 'owner') === this.me;
  }

  private member(code: string): string {
    const row = this.members.find((entry: DataRecord) => text(entry, 'code') === code);
    return code === this.me ? '我方' : row ? text(row, 'name') + ' · ' + code : code;
  }

  private candidates(): DataRecord[] {
    return this.members.filter((row: DataRecord) => row['available'] !== false && !this.invitees.includes(text(row, 'code')) &&
      (text(row, 'name') + text(row, 'code')).toLowerCase().includes(this.query.trim().toLowerCase()));
  }

  private choose(agreementId: string): void {
    this.agreementId = agreementId;
    this.dirty = false;
    this.shareValue = String(Number(this.item()['remainingBps']) / 100);
    this.go('detail');
  }

  private async load(target: string = '', inviting: boolean = false): Promise<void> {
    if (!this.valid(this.generation) || this.busy) return;
    const run = ++this.generation;
    this.busy = '正在核对协作身份…';
    this.message('');
    try {
      const response = await app.client.workspaceGet('/ledger/api/opc/state');
      if (!this.valid(run)) return;
      const state = readOpcState(response);
      if (!state.connected || state.revoked || response['stale'] === true) {
        this.me = '';
        this.members = [];
        this.agreements = [];
        throw new LedgerError('预算可独立使用。发起合伙前，请先在协作网络中连接工作室。');
      }
      this.me = text(state.me, 'code');
      this.members = state.members.filter((row: DataRecord) => text(row, 'code') !== this.me);
      const result = await app.client.workspacePost(AGREEMENTS_API, { action: 'list' });
      if (!this.valid(run)) return;
      this.agreements = checkedAgreements(result, this.me);
      if (inviting) {
        if (this.existingId()) throw new LedgerError('已有合伙安排，保存预算不会改变原有条款。');
        if (state.capabilities['order'] === false) throw new LedgerError('尚无发起合伙的权限。');
        this.invitees = this.invitees.filter((code: string) => this.members.some((row: DataRecord) =>
          text(row, 'code') === code && row['available'] !== false));
        this.go('invite');
        return;
      }
      if (target && this.agreements.some((row: DataRecord) => text(row, 'id') === target)) {
        this.choose(target);
      } else if (target) {
        this.go('list');
        this.message('此合伙已结束或当前工作室不可见。', true);
      }
    } catch (error) {
      if (this.valid(run)) this.message((error as Error).message, true);
    } finally {
      if (this.valid(run)) this.busy = '';
    }
  }

  private existingId(): string {
    const item = this.agreements.find((row: DataRecord) => text(row, 'owner') === this.me &&
      text(row, 'projectId') === text(this.draft, 'projectId') && text(row, 'status') !== 'cancelled');
    return item ? text(item, 'id') : '';
  }

  private async viewExisting(): Promise<void> {
    if (this.dirty && !await this.confirm('查看原有合伙？', '未保存的预算调整会丢失。', '继续')) return;
    this.choose(this.existingId());
  }

  private stopPolling(): void {
    if (this.assessmentTimer >= 0) {
      clearTimeout(this.assessmentTimer);
      this.assessmentTimer = -1;
    }
  }

  private pendingAssessment(): boolean {
    return ['queued', 'running'].includes(text(this.assessment, 'status'));
  }

  private scheduleRead(): void {
    this.stopPolling();
    if (this.screen !== 'budget' || !this.pendingAssessment() || !this.pageActive ||
      !this.valid(this.generation) || !this.visible) {
      return;
    }
    this.assessmentTimer = setTimeout(() => { this.pollAssessment(); }, 3000);
  }

  private async pollAssessment(): Promise<void> {
    if (!this.valid(this.generation) || !this.visible || !this.pageActive ||
      this.screen !== 'budget' || !this.pendingAssessment()) {
      return;
    }
    if (this.busy) {
      this.scheduleRead();
      return;
    }
    const run = this.generation;
    await this.readAssessment(run);
    if (!this.valid(run) || this.screen !== 'budget' || !this.pageActive || !this.visible) {
      return;
    }
    if (text(this.assessment, 'status') === 'done') {
      await this.budget('read');
    }
    this.scheduleRead();
  }

  private async readAssessment(run: number): Promise<void> {
    const projectId = text(this.draft, 'projectId');
    if (!app.client.session.isWorkspaceOwner || !this.valid(run) || !projectId) {
      return;
    }
    try {
      const packet: DataRecord = { action: 'read', projectId: projectId };
      const reply = await app.client.workspacePost(ASSESSMENT_API, packet);
      if (!this.valid(run) || this.screen !== 'budget' || text(this.draft, 'projectId') !== projectId) {
        return;
      }
      this.assessment = reply;
      const status = text(reply, 'status');
      if (this.pendingAssessment()) {
        this.assessmentNote = '正在评估项目，完成后会更新建议。';
      } else if (status === 'unconfigured') {
        this.assessmentNote = '连接豆包后可在项目卡片重新评估。';
      } else if (status === 'failed' || status === 'cancelled') {
        this.assessmentNote = text(reply, 'error') || '本次评估未完成，可以从项目卡片重新评估。';
      } else {
        this.assessmentNote = '';
      }
    } catch (error) {
      if (this.valid(run) && this.screen === 'budget') {
        this.assessment = {};
        this.assessmentNote = (error as LedgerError).status === 404 ? '' : '暂时无法读取评估，仍可查看或编辑预算。';
      }
    }
  }

  private overview(): DataRecord {
    const result = objectRecord(this.assessment['result']);
    return objectRecord(this.assessment['overview'] || result['overview']);
  }

  private beginOverview(value: DataRecord): void {
    if (this.busy || this.pendingAssessment() || !this.valid(this.generation)) {
      return;
    }
    this.conflict = {};
    this.overviewForm = { summary: text(value, 'summary'), steps: stringList(value['steps']).join('\n'),
      roles: stringList(value['roles']).join('\n'), risks: stringList(value['risks']).join('\n') };
    this.originalOverview = JSON.stringify(this.overviewForm);
    this.go('overview');
  }

  private finishOverview(): void {
    this.conflict = {};
    this.overviewForm = {};
    this.originalOverview = '';
    this.go('budget');
  }

  private acceptVersion(): void {
    if (!this.conflict['version']) {
      return;
    }
    this.assessment = this.conflict;
    this.conflict = {};
    this.message('已保留本页修改，核对后再保存。');
  }

  private async saveOverview(): Promise<void> {
    if (this.busy || this.screen !== 'overview' || !this.valid(this.generation) || this.conflict['version']) {
      return;
    }
    const run = ++this.generation;
    const projectId = text(this.draft, 'projectId');
    this.busy = '正在保存项目总览…';
    try {
      const version = cloudCents(this.assessment['version']);
      const packet = overviewRequest(projectId, version, this.overviewForm);
      const next = await app.client.workspacePost(ASSESSMENT_API, packet);
      if (!this.valid(run)) {
        return;
      }
      if (!(cloudCents(next['version']) > version) || !text(objectRecord(next['overview']), 'summary')) {
        throw new LedgerError('未能确认保存结果，请核对云端总览。');
      }
      this.assessment = next;
      this.finishOverview();
      this.message('已保存项目总览，原有预算和委托保持不变。');
    } catch (error) {
      if (!this.valid(run)) {
        return;
      }
      this.message((error as Error).message, true);
      if ((error as LedgerError).status === 409) {
        try {
          const read: DataRecord = { action: 'read', projectId: projectId };
          const latest = await app.client.workspacePost(ASSESSMENT_API, read);
          if (this.valid(run) && cloudCents(latest['version']) > cloudCents(this.assessment['version'])) {
            this.conflict = latest;
            this.message('总览有更新，已保留输入。请先核对当前版本。', true);
          }
        } catch (_) {
          if (this.valid(run)) {
            this.message('无法读取最新总览，已保留输入。请稍后重试。', true);
          }
        }
      }
    } finally {
      if (this.valid(run)) {
        this.busy = '';
      }
    }
  }

  private teamTask(): string {
    const planner = objectRecord(objectRecord(this.assessment['result'])['planner']);
    if (!planner['result'] || !planner['input']) {
      return '';
    }
    return text(this.assessment, 'taskId');
  }

  private async viewTeam(): Promise<void> {
    const taskId = this.teamTask();
    const run = this.generation;
    if (!taskId || !this.valid(run) || !this.visible || this.busy) {
      return;
    }
    const params: DataRecord = { taskId: taskId, projectId: text(this.draft, 'projectId') };
    try {
      await this.getUIContext().getRouter().pushUrl({ url: 'pages/TeamPlanner', params: params });
    } catch (_) {
      if (this.valid(run)) {
        this.message('未能打开组队建议，请刷新后再试。', true);
      }
    }
  }

  private async openBudget(project: DataRecord, quoteCents: number = 0): Promise<void> {
    this.draft = projectAmounts(project);
    const amounts = addonContractAmounts(app.snapshot.records, text(project, 'id'));
    if (amounts) this.draft = updateRecord(this.draft, 'revenue', String(amounts.totalCents / 100));
    if (Number.isSafeInteger(quoteCents) && quoteCents > 0 && !Number(this.draft['revenue'])) {
      this.draft = updateRecord(this.draft, 'revenue', String(quoteCents / 100));
    }
    this.shareValue = '20';
    this.stages = starterStages();
    this.invitees = [];
    this.summary = '';
    this.suggestion = {};
    this.version = -1;
    this.dirty = false;
    this.assessment = {};
    this.assessmentNote = '';
    this.autoBudget = false;
    this.go('budget');
    const run = ++this.generation;
    this.busy = '正在读取项目评估…';
    await this.readAssessment(run);
    if (!this.valid(run)) {
      return;
    }
    this.busy = '';
    await this.budget('read');
    this.scheduleRead();
  }

  private async budget(mode: string): Promise<void> {
    if (!this.valid(this.generation) || this.busy) return;
    if (mode === 'analyse' && !await this.confirm('请豆包分析成本结构？',
      '将按设置的来源发送项目与关联线索摘要、预算、预计收入和补充说明。选用网络额度时会经中台转发。预计收入 ' +
      text(this.draft, 'revenue') + ' 元，预算 ' + (text(this.draft, 'budget') || '0') + ' 元。金额仅供试算，取消后可手动编辑。', '授权分析')) return;
    const run = ++this.generation;
    this.busy = mode === 'analyse' ? '豆包正在估算分项…' : '正在核对项目预算…';
    this.message('');
    try {
      let packet: DataRecord = { action: 'read', projectId: text(this.draft, 'projectId') };
      if (mode === 'analyse') packet = budgetRequest(this.draft);
      if (mode === 'save') packet = saveBudgetRequest(this.draft, this.version, this.stages, this.summary);
      const response = await app.client.workspacePost(BUDGET_API, packet);
      if (!this.valid(run)) return;
      if (mode === 'analyse') {
        checkedStages(recordList(response['stages']));
        checkedAmount(String(cloudCents(response['budgetCents']) / 100));
        this.suggestion = response;
        this.message('请核对建议后再采用。');
      } else {
        const version = cloudCents(response['version']);
        if (!Number.isSafeInteger(version) || version < 0) throw new LedgerError('预算版本不完整，请刷新。');
        if (version > 0) {
          const rows = checkedStages(recordList(response['stages']));
          const revenue = String(cloudCents(response['revenueCents']) / 100);
          const budget = String(cloudCents(response['budgetCents']) / 100);
          checkedAmount(revenue, true);
          checkedAmount(budget);
          // During a background refresh a person may already be editing the old draft.
          // Only an automatic draft may advance the base version without discarding input.
          if (mode === 'read' && (this.dirty || this.suggestion['stages'])) {
            if (response['auto'] === true && version > this.version) {
              this.version = version;
            }
            this.assessmentNote = '评估已完成。已保留本页修改，保存后以人工预算为准。';
            if (!this.suggestion['stages']) {
              this.showBudgetAlternative();
            }
            return;
          }
          this.stages = rows;
          this.draft = updateRecord(updateRecord(this.draft, 'revenue', revenue), 'budget', budget);
          this.summary = text(response, 'summary');
        }
        this.autoBudget = response['auto'] === true;
        this.version = version;
        this.dirty = false;
        if (mode === 'read' && version > 0 && !this.autoBudget) {
          this.showBudgetAlternative();
        }
        this.message(mode === 'save' ? '预算已存到工作台。已发出的合伙约定保持原值。' : '');
      }
    } catch (error) {
      if (this.valid(run)) this.message((error as Error).message, true);
    } finally {
      if (this.valid(run)) {
        this.busy = '';
        this.scheduleRead();
      }
    }
  }

  private showBudgetAlternative(): void {
    const proposal = objectRecord(objectRecord(this.assessment['result'])['budget']);
    const amount = cloudCents(proposal['budgetCents']);
    if (!(amount > 0)) {
      return;
    }
    const rows = checkedStages(recordList(proposal['stages']));
    if (Number(text(this.draft, 'budget')) !== amount / 100 || JSON.stringify(rows) !== JSON.stringify(this.stages) ||
      text(proposal, 'summary') !== this.summary) {
      this.suggestion = proposal;
    }
  }

  private editDraft(key: string, value: string): void {
    this.dirty = true;
    this.draft = updateRecord(this.draft, key, value);
    if (key !== 'title') this.suggestion = {};
  }

  private applyProposal(): void {
    this.stages = checkedStages(recordList(this.suggestion['stages']));
    this.summary = text(this.suggestion, 'summary');
    this.editDraft('budget', String(Number(this.suggestion['budgetCents']) / 100));
    this.message('已采用建议，可调整后保存。');
  }

  private editStage(index: number, name: string): void {
    const next = this.stages.slice();
    next[index] = updateRecord(next[index], 'name', name);
    this.stages = next;
    this.dirty = true;
  }

  private addStage(): void {
    const row: DataRecord = { name: '', bps: 1000 };
    const next = this.stages.concat([row]);
    this.stages = changeStage(next, next.length - 1, 1000);
    this.dirty = true;
  }

  private removeStage(index: number): void {
    if (this.stages.length < 2) return;
    this.stages = changeStage(this.stages.filter((_row: DataRecord, i: number) => index !== i), -1, 0);
    this.dirty = true;
  }

  private invite(): void {
    try {
      if (!checkedAmount(text(this.draft, 'budget'))) return;
      checkedAmount(text(this.draft, 'revenue'), true);
      checkedStages(this.stages);
      this.load('', true);
    } catch (error) {
      this.message((error as Error).message, true);
    }
  }

  private changeOrder(index: number, remove: boolean): void {
    const result = this.invitees.slice();
    const code = result.splice(index, 1)[0];
    if (!remove) result.splice(index - 1, 0, code);
    this.invitees = result;
    this.dirty = true;
  }

  private sendInvitations(): void {
    try {
      const pool = shareInput(this.shareValue, 10000);
      const packet = invitationRequest(updateRecord(this.draft, 'poolBps', pool), this.stages, this.invitees, this.me);
      this.submit(packet, '确认按顺序邀请？', text(packet, 'title') + ' · 开放 ' + percent(pool) + '，至少保留 ' + percent(10000 - pool) +
        '。\n' + this.invitees.map((code: string) => this.member(code)).join(' → ') +
        '\n共享项目名、预计收入 ' + amountText(packet['revenueCents']) + '、预算 ' + amountText(packet['budgetCents']) +
        '、分项与后续共同费用票税状态。\n' + SHARE_RISK, '同意并发出');
    } catch (error) {
      this.message((error as Error).message, true);
    }
  }

  private claim(): void {
    try {
      const remaining = Number(this.item()['remainingBps']);
      const bps = shareInput(this.shareValue, remaining);
      const packet = claimRequest(this.item(), this.me, bps);
      this.submit(packet, '确认认领 ' + percent(bps) + '？', SHARE_RISK + '\n预计分担 ' +
        this.preview(false) + '，预计利润 ' + this.preview(true) + '。确认后不能自行退出。', '同意并认领');
    } catch (error) {
      this.message((error as Error).message, true);
    }
  }

  private preview(profit: boolean): string {
    const row = this.item();
    const bps = shareInput(this.shareValue, Number(row['remainingBps']));
    if (!bps) return '待核对';
    const base = profit ? Number(row['revenueCents']) - Number(row['budgetCents']) : Number(row['budgetCents']);
    return amountText(Math.round(base * bps / 10000));
  }

  private openCost(expense?: DataRecord): void {
    this.dirty = false;
    if (expense) {
      this.cost = { expenseId: text(expense, 'id'), title: text(expense, 'title'), amount: String(Number(expense['amountCents']) / 100),
        invoice: text(expense, 'invoice'), tax: String(Number(expense['taxCents']) / 100) };
      this.go('invoice');
    } else {
      this.cost = { invoice: 'pending' };
      this.go('expense');
    }
  }

  private ledgerOptions(): SelectOption[] {
    const options: SelectOption[] = [{ value: '自行填写' }];
    for (const row of eligibleEntries(app.snapshot.records, this.item())) {
      options.push({ value: text(row, 'date') + ' · ' + text(row, 'doc') + ' · ' + text(row, 'amount') + ' 元' });
    }
    return options;
  }

  private selectEntry(index: number): void {
    const row = eligibleEntries(app.snapshot.records, this.item())[index - 1];
    this.dirty = true;
    if (!row) {
      this.cost = { 'invoice': 'pending' };
    } else {
      this.cost = { 'invoice': 'pending', 'amount': text(row, 'amount'), 'tax': text(row, 'vat'),
        'ref': 'entry-' + text(row, 'id'), 'doc': text(row, 'doc') };
    }
  }

  private editCost(key: string, value: string): void {
    this.cost = updateRecord(this.cost, key, value);
    this.dirty = true;
  }

  private submitCost(): void {
    try {
      const packet = costRequest(this.cost, Number(this.item()['budgetCents']) - Number(this.item()['expenseCents']));
      const fresh = this.screen === 'expense';
      this.submit(packet, fresh ? '生成每方待付款？' : '确认调整票税？',
        text(this.cost, 'title') + ' · ' + amountText(checkedAmount(text(this.cost, 'amount'))) +
        ' · ' + INVOICE[text(packet, 'invoice')] + ' · 已含税 ' + amountText(packet['taxCents']) +
        (fresh ? '。请核对本次共担是否已与各方约定，提交后不可撤销。' : '。不改变共担金额。'), '确认');
    } catch (error) {
      this.message((error as Error).message, true);
    }
  }

  private settle(): void {
    try {
      const net = checkedAmount(this.actual, true);
      if (!payoutPreview(this.actual, this.item()).length) throw new LedgerError('请先核实各方付款并补齐票据状态。');
      this.submit({ action: 'settle', actualRevenueCents: net }, '锁定最终清分？',
        '实际净回款 ' + amountText(net) + '，项目利润 ' + amountText(net - Number(this.item()['expenseCents'])) +
        '。已含税开支只扣一次。请先核对实收、票据和垫付。清分后不能再新增开支，不自动转账。', '锁定清分');
    } catch (error) {
      this.message((error as Error).message, true);
    }
  }

  private async submit(packet: DataRecord, title: string, detail: string, action: string): Promise<void> {
    if (!await this.confirm(title, detail, action)) return;
    const run = ++this.generation;
    const creating = text(packet, 'action') === 'create';
    if (!creating) {
      packet['id'] = this.agreementId;
      packet['version'] = this.item()['version'];
    }
    const request = JSON.stringify(packet);
    if (this.lastCommand !== request) this.idempotency = util.generateRandomUUID();
    this.lastCommand = request;
    packet['requestId'] = this.idempotency;
    this.busy = '正在提交…';
    this.message('');
    try {
      const response = await app.client.workspacePost(AGREEMENTS_API, packet);
      if (!this.valid(run)) return;
      this.agreements = checkedAgreements(response, this.me);
      this.lastCommand = '';
      this.dirty = false;
      if (creating || !text(this.item(), 'id')) this.go('list');
      else this.choose(this.agreementId);
      this.message('已提交至协作网络。');
    } catch (error) {
      if (this.valid(run)) this.message((error as Error).message, true);
    } finally {
      if (this.valid(run)) this.busy = '';
    }
  }

  private async reloadBudget(): Promise<void> {
    if (this.dirty && !await this.confirm('重新读取云端预算？', '未保存的预算调整会丢失。', '重新读取')) return;
    const project = this.projects.find((row: DataRecord) => text(row, 'id') === text(this.draft, 'projectId'));
    if (project) this.openBudget(project);
  }

  @Builder
  note(message: string) {
    Text(message).fontSize(14).lineHeight(22).width('100%').fontColor($r('app.color.text_secondary'))
  }

  @Builder
  actionButton(label: string, run: () => void, primary: boolean = false) {
    Button(label).width('100%').constraintSize({ minHeight: 48 }).fontSize(15).enabled(!this.busy)
      .fontColor(primary ? $r('app.color.contract_on_action') : $r('app.color.accent'))
      .backgroundColor(primary ? $r('app.color.contract_action') : $r('app.color.accent_container'))
      .onClick(() => { run(); })
  }

  @Builder
  agreementList() {
    LedgerHeading({ title: '共同投入，按份清分', subtitle: '项目份额与原有按价委托分别管理。' })
    if (this.me && !this.agreements.length && !this.busy && !this.failed) {
      Row({ space: 14 }) {
        Stack() {
          SymbolGlyph($r('sys.symbol.person_2')).fontSize(23).fontColor([$r('app.color.accent')])
        }.width(46).height(46).backgroundColor($r('app.color.accent_container')).borderRadius(15).accessibilityLevel('no')
        Column({ space: 6 }) {
          Text('尚无项目合伙').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          Text('先选项目，核对预算后再邀请伙伴。').fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.surface'))
    }
    ForEach(this.agreements, (row: DataRecord) => {
      Column({ space: 8 }) {
        LedgerMenuRow({ title: text(row, 'title'), subtitle: partnershipState(row, this.me),
          onChoose: () => { this.choose(text(row, 'id')); } })
        if (text(row, 'status') !== 'cancelled' && text(row, 'current') !== this.me) {
          this.note('我方 ' + percent(Number(objectRecord(row['my'])['bps'])) +
            (text(row, 'status') === 'settled' ? ' · 实际利润 ' + amountText(objectRecord(row['my'])['profitCents']) :
              ' · 预计利润 ' + amountText(objectRecord(row['my'])['expectedProfitCents'])))
        }
      }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(20)
    }, (row: DataRecord) => text(row, 'id') + ':' + text(row, 'version'))
  }

  @Builder
  projectList() {
    Search({ value: this.query, placeholder: '项目名称或编号' }).height(48).backgroundColor($r('app.color.input_surface'))
      .onChange((value: string) => { this.query = value; })
    if (!this.projects.length) {
      LedgerEmpty({ title: '还没有可选项目', subtitle: '请先立项，再设置费用预算。' })
    }
    ForEach(this.projects, (row: DataRecord) => {
      if ((text(row, 'name') + text(row, 'code')).includes(this.query.trim())) {
        LedgerMenuRow({ title: text(row, 'name'), subtitle: text(row, 'code'), onChoose: () => { this.openBudget(row); } })
      }
    }, (row: DataRecord) => text(row, 'id'))
  }

  @Builder
  stageSummary(rows: DataRecord[], amount: number) {
    ForEach(rows, (row: DataRecord, index: number) => {
      this.note(text(row, 'name') + ' · ' + percent(Number(row['bps'])) + ' · ' + stageAmounts(String(amount / 100), rows)[index])
    }, (row: DataRecord) => text(row, 'name') + ':' + text(row, 'bps') + ':' + amount)
  }

  @Builder
  overviewText(title: string, value: DataRecord) {
    LedgerHeading({ title: title, subtitle: text(value, 'summary') })
    if (stringList(value['steps']).length > 0) {
      this.note('执行安排 · ' + stringList(value['steps']).join('。'))
    }
    if (stringList(value['roles']).length > 0) {
      this.note('推荐分工 · ' + stringList(value['roles']).join('、'))
    }
    if (stringList(value['risks']).length > 0) {
      Text('关注风险 · ' + stringList(value['risks']).join('。')).fontSize(14).lineHeight(22)
        .width('100%').fontColor($r('app.color.warning_text'))
    }
  }

  @Builder
  overviewEditor() {
    Column({ space: 8 }) {
      LedgerHeading({ title: text(this.draft, 'title'), subtitle: '分工、安排和风险每行填写一项，每类最多 12 项。' })
      FormNote({ label: '项目思路', value: text(this.overviewForm, 'summary'), maxLength: 1500, placeholder: '说明目标和执行方式',
        onValueChange: (value: string) => { this.overviewForm = updateRecord(this.overviewForm, 'summary', value); } })
      FormNote({ label: '推荐分工', value: text(this.overviewForm, 'roles'), placeholder: '填写岗位和职责',
        onValueChange: (value: string) => { this.overviewForm = updateRecord(this.overviewForm, 'roles', value); } })
      FormNote({ label: '执行安排', value: text(this.overviewForm, 'steps'), placeholder: '按执行顺序填写',
        onValueChange: (value: string) => { this.overviewForm = updateRecord(this.overviewForm, 'steps', value); } })
      FormNote({ label: '关注风险', value: text(this.overviewForm, 'risks'), placeholder: '填写风险和应对措施',
        onValueChange: (value: string) => { this.overviewForm = updateRecord(this.overviewForm, 'risks', value); } })
      if (this.conflict['version']) {
        this.overviewText('云端当前版本', objectRecord(this.conflict['overview'] || objectRecord(this.conflict['result'])['overview']))
      }
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  assessmentCard() {
    Column({ space: 10 }) {
      this.overviewText('项目总览', this.overview())
      if (!this.pendingAssessment()) {
        LedgerMenuRow({ title: '编辑总览', subtitle: '修改项目思路、分工、执行安排和风险',
          onChoose: () => { this.beginOverview(this.overview()); } })
        if (this.assessment['overview']) {
          LedgerMenuRow({ title: '查看豆包建议', subtitle: '可在建议基础上调整，保存前保留原总览',
            onChoose: () => { this.beginOverview(objectRecord(objectRecord(this.assessment['result'])['overview'])); } })
        }
      }
      if (this.teamTask()) {
        LedgerMenuRow({ title: '智能组队', subtitle: '按伙伴报价与档期试算，查看和调整委托草稿',
          onChoose: () => { this.viewTeam(); } })
      }
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  budgetEditor() {
    if (this.assessmentNote) {
      this.note(this.assessmentNote)
    }
    if (text(this.overview(), 'summary')) {
      this.assessmentCard()
    }
    Column({ space: 12 }) {
      LedgerHeading({ title: text(this.draft, 'title'), subtitle: '项目预计利润 ' + profitPreview(this.draft, 10000) })
      if (this.autoBudget) {
        this.note('豆包已填入预算建议，可直接调整。保存后保留人工预算，不会自动入账。')
      } else if (this.version === 0) {
        this.note('初始值参考合同、已计入增项或本次赢单批准的报价。请核对暂估金额、预计回款与税费。')
      }
      FormField({ label: '预计收入（元）', value: text(this.draft, 'revenue'), inputType: InputType.NUMBER_DECIMAL,
        onValueChange: (value: string) => { this.editDraft('revenue', value); } })
      FormField({ label: '费用总额，含预计税费（元）', value: text(this.draft, 'budget'), placeholder: '留空请豆包估算',
        inputType: InputType.NUMBER_DECIMAL, onValueChange: (value: string) => { this.editDraft('budget', value); } })
      FormNote({ label: '补充说明（仅供本次分析）', value: text(this.draft, 'brief'), maxLength: 2000,
        placeholder: '例如拍摄天数、场景或交付规格', onValueChange: (value: string) => { this.editDraft('brief', value); } })
      if (app.client.session.isWorkspaceOwner) {
        this.actionButton('按补充说明单独试算', () => { this.budget('analyse'); })
      }
    }.padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).width('100%')
    if (this.suggestion['stages']) {
      Column({ space: 10 }) {
        LedgerHeading({ title: '建议预算 ' + amountText(this.suggestion['budgetCents']), subtitle: text(this.suggestion, 'summary') })
        this.stageSummary(recordList(this.suggestion['stages']), Number(this.suggestion['budgetCents']))
        this.actionButton('采用建议并调整', () => { this.applyProposal(); })
      }.padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).width('100%')
    }
    LedgerHeading({ title: '费用构成', subtitle: '调整一项后，其他项目等比例变化，总额不变。' + this.summary })
    Column({ space: 12 }) {
      ForEach(this.stages, (_stage: DataRecord, index: number) => {
        Row({ space: 10 }) {
          TextInput({ text: text(this.stages[index], 'name'), placeholder: '费用名称' }).height(48).layoutWeight(1)
            .maxLength(24).backgroundColor($r('app.color.input_surface')).accessibilityText('费用名称 ' + (index + 1))
            .onChange((value: string) => { this.editStage(index, value); })
          if (this.stages.length > 1) {
            Button('移除').height(44).backgroundColor(Color.Transparent).fontColor($r('app.color.contract_danger'))
              .accessibilityText('移除第 ' + (index + 1) + ' 项').onClick(() => { this.removeStage(index); })
          }
        }.width('100%')
        this.note(percent(Number(this.stages[index]['bps'])) + ' · ' + stageAmounts(text(this.draft, 'budget'), this.stages)[index])
        if (this.stages.length > 1) {
          Slider({ value: Number(this.stages[index]['bps']), min: 0, max: 10000, step: 50 })
            .selectedColor($r('app.color.accent')).width('100%').accessibilityText(text(this.stages[index], 'name') + '预算占比')
            .onChange((value: number) => {
              this.stages = changeStage(this.stages, index, Math.round(value));
              this.dirty = true;
            })
        }
      }, (_stage: DataRecord, index: number) => String(index))
      if (this.stages.length < 12) {
        this.actionButton('增添一项费用', () => { this.addStage(); })
      }
    }.padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).width('100%')
    this.note('保存预算不会入账，也不会改变已有合伙。发起合伙会将本页金额与分项固定为新的约定。')
    if (this.version >= 0) {
      this.actionButton('仅保存项目预算', () => { this.budget('save'); })
    }
  }

  @Builder
  shareSlider(maximum: number) {
    Text('占项目总额的比例（%）').width('100%').fontSize(14).fontColor($r('app.color.text_secondary'))
    TextInput({ text: this.shareValue, placeholder: '最多 ' + percent(maximum) }).type(InputType.NUMBER_DECIMAL)
      .height(48).backgroundColor($r('app.color.input_surface')).accessibilityText('所占项目份额百分比')
      .onChange((value: string) => { this.shareValue = value; this.dirty = true; })
    Slider({ value: shareInput(this.shareValue, maximum), min: 0, max: maximum, step: 1 })
      .selectedColor($r('app.color.accent')).width('100%').accessibilityText('调整项目份额')
      .onChange((value: number) => { this.shareValue = String(Math.round(value) / 100); this.dirty = true; })
    if (!shareInput(this.shareValue, maximum)) {
      this.note('请填写 0.01% 至 ' + percent(maximum) + '，最多两位小数。')
    }
    Text(SHARE_RISK).fontSize(14).lineHeight(22).fontColor($r('app.color.warning_text'))
      .width('100%').padding(12).backgroundColor($r('app.color.warning_surface')).borderRadius(12)
  }

  @Builder
  invitation() {
    Column({ space: 12 }) {
      FormField({ label: '共享项目名称', value: text(this.draft, 'title'),
        onValueChange: (value: string) => { this.editDraft('title', value); } })
      LedgerHeading({ title: '开放 ' + percent(shareInput(this.shareValue, 10000)) +
        ' · 保留 ' + percent(10000 - shareInput(this.shareValue, 10000)), subtitle: '未认领部分自动归还。若份额全部认领，我方预计利润 ' +
          profitPreview(this.draft, 10000 - shareInput(this.shareValue, 10000)) })
      this.shareSlider(10000)
    }.padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).width('100%')
    LedgerHeading({ title: '邀请顺序 · ' + this.invitees.length, subtitle: '上一位确认或谢绝后，下一位才能认领余量。无人认领则自动取消。' })
    ForEach(this.invitees, (code: string, index: number) => {
      Row({ space: 4 }) {
        Text((index + 1) + '. ' + this.member(code)).layoutWeight(1).fontSize(15).fontColor($r('app.color.text_primary'))
        if (index > 0) {
          Button('上移').height(44).fontSize(14).backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
            .onClick(() => { this.changeOrder(index, false); })
        }
        Button('移除').height(44).fontSize(14).backgroundColor(Color.Transparent).fontColor($r('app.color.contract_danger'))
          .onClick(() => { this.changeOrder(index, true); })
      }.width('100%').padding(10).backgroundColor($r('app.color.surface')).borderRadius(16)
    }, (code: string, index: number) => code + ':' + index)
    if (this.invitees.length < 20) {
      Search({ value: this.query, placeholder: '选择伙伴 · 名称或柏应号' }).height(48)
        .backgroundColor($r('app.color.input_surface')).onChange((value: string) => { this.query = value; })
      if (!this.candidates().length) {
        this.note('没有其他匹配的工作室。')
      }
      ForEach(this.candidates(), (row: DataRecord) => {
        LedgerMenuRow({ title: text(row, 'name'), subtitle: text(row, 'code'), value: '加入顺序',
          onChoose: () => {
            this.invitees = this.invitees.concat([text(row, 'code')]);
            this.dirty = true;
            this.query = '';
          } })
      }, (row: DataRecord) => text(row, 'code'))
    }
  }

  @Builder
  claimPanel() {
    Column({ space: 12 }) {
      LedgerHeading({ title: '本轮可选 ' + percent(Number(this.item()['remainingBps'])), subtitle: '按整个项目计算，其他成员只能认领剩余份额。' })
      this.shareSlider(Number(this.item()['remainingBps']))
      LedgerInfoRow({ label: '预计分担 · 以最终清分到分为准', value: this.preview(false) })
      LedgerInfoRow({ label: '预计利润', value: this.preview(true) })
      this.actionButton('谢绝本轮', () => { this.submit({ action: 'decline' }, '谢绝合伙？', '不认领份额，将继续流转。', '确认谢绝'); })
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  shareDetail(row: DataRecord) {
    Column({ space: 8 }) {
      LedgerHeading({ title: this.member(text(row, 'code')) + ' · ' + percent(Number(row['bps'])),
        subtitle: '预计利润 ' + amountText(row['expectedProfitCents']) + ' · 共担上限 ' + amountText(row['budgetCents']) })
      if (text(this.item(), 'status') === 'settled') {
        LedgerInfoRow({ label: '实际利润', value: amountText(row['profitCents']) })
        LedgerInfoRow({ label: '清分应收（已含垫付）', value: amountText(row['payoutCents']) })
      }
      this.note('已核实 ' + amountText(row['paidCents']) + ' · 待核实 ' + amountText(row['pendingCents']))
      if (Number(row['dueCents']) > 0) {
        LedgerStatus({ label: '待付款 ' + amountText(row['dueCents']), tone: 'danger' })
      }
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  costRow(expense: DataRecord) {
    Column({ space: 10 }) {
      LedgerHeading({ title: text(expense, 'title'), subtitle: amountText(expense['amountCents']) + ' · ' +
        INVOICE[text(expense, 'invoice')] + ' · 含税额 ' + amountText(expense['taxCents']) })
      if (text(expense, 'financeId')) {
        this.note('在「资金与收益」核对垫付、收付差额和发票。')
      } else if (this.owner()) {
        LedgerInfoRow({ label: '本地单据与报销核对', value: linkedReview(app.snapshot.records, text(this.item(), 'projectId'), expense) })
        if (text(expense, 'ref') && !text(expense, 'ref').startsWith('entry-')) {
          this.note('关联编号 ' + text(expense, 'ref'))
        }
      }
      ForEach(recordList(expense['parts']), (part: DataRecord) => {
        this.note(this.member(text(part, 'code')) + ' · ' + amountText(part['amountCents']) + ' · ' +
          (text(expense, 'financeId') && text(part, 'state') === 'paid' ? '资金核对中' : PAYMENT[text(part, 'state')]))
        if (!text(expense, 'financeId') && this.owner() && (text(part, 'state') === 'paid' || (text(part, 'code') === this.me && text(part, 'state') === 'due'))) {
          this.actionButton(text(part, 'code') === this.me ? '核实我方已付' : '核实伙伴到账', () => {
            this.submit({ action: 'verify', expenseId: text(expense, 'id'), code: text(part, 'code') },
              '已核对收付凭证？', this.member(text(part, 'code')) + ' · ' + text(expense, 'title') + ' · ' +
                amountText(part['amountCents']) + '。核实后才计入已付。', '确认核实');
          })
        } else if (!text(expense, 'financeId') && !this.owner() && text(part, 'code') === this.me && text(part, 'state') === 'due') {
          this.actionButton('登记我已支付', () => {
            this.submit({ action: 'pay', expenseId: text(expense, 'id') }, '确认已支付给发起人？',
              text(expense, 'title') + ' · ' + amountText(part['amountCents']) + '。仅登记实际付款，不会转账。', '登记付款');
          })
        }
      }, (row: DataRecord) => text(row, 'code') + ':' + text(row, 'state'))
      if (!text(expense, 'financeId') && this.owner() && text(this.item(), 'status') === 'active') {
        LedgerMenuRow({ title: '更新票据与税额', onChoose: () => { this.openCost(expense); } })
      }
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  detail() {
    if (['active', 'settled'].includes(text(this.item(), 'status'))) {
      FinanceSummary({ bookId: text(this.item(), 'id') })
    }
    Column({ space: 10 }) {
      LedgerHeading({ title: text(this.item(), 'title'), subtitle: this.member(text(this.item(), 'owner')) + ' 发起 · ' +
        partnershipState(this.item(), this.me) })
      this.note('预计收入 ' + amountText(this.item()['revenueCents']) + ' · 预算 ' + amountText(this.item()['budgetCents']))
      this.note('开放 ' + percent(Number(this.item()['poolBps'])) +
        (text(this.item(), 'status') === 'inviting' ? ' · 尚余 ' : ' · 归还发起人 ') + percent(Number(this.item()['remainingBps'])))
      this.stageSummary(recordList(this.item()['stages']), Number(this.item()['budgetCents']))
      if (text(this.item(), 'status') === 'settled') {
        LedgerInfoRow({ label: '实际净回款', value: amountText(this.item()['actualRevenueCents']) })
      }
      if (text(this.item(), 'status') === 'inviting' && this.owner()) {
        this.note('邀请顺序 ' + stringList(this.item()['invitees']).map((code: string) => this.member(code)).join(' → '))
        this.note('正在等待 ' + this.member(text(this.item(), 'current')) + '。我方暂持尚未认领的部分。')
        this.actionButton('跳过当前伙伴', () => {
          this.submit({ action: 'skip' }, '确认跳过当前伙伴？', '该伙伴将失去本轮认领资格，未认领的部分继续流转。', '跳过');
        })
        this.actionButton('撤回本轮邀请', () => {
          this.submit({ action: 'cancel' }, '撤回整轮邀请？', '所有已选份额将取消。', '撤回');
        })
      }
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    if (text(this.item(), 'current') === this.me) {
      this.claimPanel()
    } else if (text(this.item(), 'status') !== 'cancelled') {
      ForEach(recordList(this.item()['shares']), (row: DataRecord) => {
        this.shareDetail(row)
      }, (row: DataRecord) => text(row, 'code') + ':' + text(this.item(), 'version'))
    }
    if (['active', 'settled'].includes(text(this.item(), 'status'))) {
      LedgerHeading({ title: '共担开支 ' + amountText(this.item()['expenseCents']), subtitle: '分摊、票据核实与正式入账分开处理。' })
      ForEach(recordList(this.item()['expenses']), (row: DataRecord) => {
        this.costRow(row)
      }, (row: DataRecord) => text(row, 'id') + ':' + text(this.item(), 'version'))
      if (this.item()['financeOpen'] === true) {
        this.note('请先在「资金与收益」完成审批、收付款、验收和票据核对，再办理清分。')
      } else if (text(this.item(), 'status') === 'active' && this.owner()) {
        LedgerMenuRow({ title: '办理最终清分', subtitle: '全部付款已核实、发票已处理后办理',
          onChoose: () => { this.actual = ''; this.go('settle'); } })
      }
    }
  }

  @Builder
  costEditor() {
    Column({ space: 12 }) {
      if (this.screen === 'expense') {
        LedgerHeading({ title: '待分摊', subtitle: '剩余可用 ' + amountText(Number(this.item()['budgetCents']) - Number(this.item()['expenseCents'])) })
        this.note('从本项目费用流水选取，仅关联同一笔全额支出。票号及凭证保留在本地。')
        Select(this.ledgerOptions()).value(text(this.cost, 'doc') || '自行填写').height(48).width('100%')
          .onSelect((index: number) => { this.selectEntry(index); })
        FormField({ label: '费用名称（各方可见）', value: text(this.cost, 'title'),
          onValueChange: (value: string) => { this.editCost('title', value); } })
        FormField({ label: '含税金额（元）', readOnly: !!text(this.cost, 'doc'), value: text(this.cost, 'amount'), inputType: InputType.NUMBER_DECIMAL,
          onValueChange: (value: string) => { this.editCost('amount', value); } })
        if (!text(this.cost, 'doc')) {
          FormField({ label: '防重复编号（中台保留，伙伴不可见）', value: text(this.cost, 'ref'), placeholder: '可选，勿填写敏感信息',
            onValueChange: (value: string) => { this.editCost('ref', value); } })
        }
      } else {
        LedgerHeading({ title: text(this.cost, 'title'), subtitle: '含税金额 ' + text(this.cost, 'amount') + ' 元' })
      }
      Text('票据状态').fontSize(14).width('100%').fontColor($r('app.color.text_secondary'))
      Select(Object.keys(INVOICE).map((key: string): SelectOption => {
        const choice: SelectOption = { value: INVOICE[key] };
        return choice;
      })).value(INVOICE[text(this.cost, 'invoice')]).width('100%').height(48)
        .onSelect((index: number) => { this.editCost('invoice', Object.keys(INVOICE)[index]); })
      FormField({ label: '已含税额（元，不重复计入成本）', value: text(this.cost, 'tax'), placeholder: '未核对时留空，按 0 记录',
        inputType: InputType.NUMBER_DECIMAL, onValueChange: (value: string) => { this.editCost('tax', value); } })
      this.note('分摊单不替代原始凭证。发票抬头、进项抵扣和报税口径需各工作室自行核对。')
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  finalEditor() {
    Column({ space: 12 }) {
      LedgerHeading({ title: text(this.item(), 'title'), subtitle: '已确认支出 ' + amountText(this.item()['expenseCents']) })
      FormField({ label: '实际净回款（元）', value: this.actual, inputType: InputType.NUMBER_DECIMAL,
        onValueChange: (value: string) => { this.actual = value; this.dirty = true; } })
      ForEach(payoutPreview(this.actual, this.item()), (row: DataRecord) => {
        LedgerInfoRow({ label: this.member(text(row, 'code')), value: '应分回款 ' + amountText(row['payout']) +
          ' · 实际利润 ' + amountText(row['profit']) })
      }, (row: DataRecord) => text(row, 'code') + ':' + text(row, 'payout'))
      this.note('仅扣除未记入开支的项目税费。清分应收包含已核实的垫付款，扣除垫付即为实际利润。')
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  footer() {
    if (this.screen === 'list') {
      this.actionButton('编制预算与发起合伙', () => { this.go('select'); }, true)
    } else if (this.screen === 'overview') {
      if (this.conflict['version']) {
        this.actionButton('保留修改并更新版本', () => { this.acceptVersion(); }, true)
      } else {
        this.actionButton('保存总览', () => { this.saveOverview(); }, true)
      }
    } else if (this.screen === 'budget' && this.existingId()) {
      this.actionButton('查看已有合伙', () => { this.viewExisting(); }, true)
    } else if (this.screen === 'budget') {
      this.actionButton('邀请项目伙伴', () => { this.invite(); }, true)
    } else if (this.screen === 'invite') {
      this.actionButton('核对并发出邀请', () => { this.sendInvitations(); }, true)
    } else if (this.screen === 'detail' && text(this.item(), 'current') === this.me && this.me) {
      this.actionButton('确认份额与风险', () => { this.claim(); }, true)
    } else if (this.screen === 'detail' && text(this.item(), 'status') === 'active' && this.owner()) {
      if (Number(this.item()['financeReservedCents']) > 0) {
        this.note('请先处理「资金与收益」内未结付款，避免重复分摊。')
      } else {
        this.actionButton('新增共担开支', () => { this.openCost(); }, true)
      }
    } else if (this.screen === 'expense' || this.screen === 'invoice') {
      this.actionButton('核对并提交', () => { this.submitCost(); }, true)
    } else if (this.screen === 'settle') {
      this.actionButton('核对清分结果', () => { this.settle(); }, true)
    }
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ tapEnabled: !this.busy, onBack: () => { this.back(); } })
      Text(STEPS[this.screen]).layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: 'network' })
      if (['list', 'detail', 'budget'].includes(this.screen)) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21)
            .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .accessibilityText('刷新').enabled(!this.busy)
          .onClick(() => {
            if (this.screen === 'budget') this.reloadBudget();
            else this.load(this.screen === 'detail' ? this.agreementId : '');
          })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (this.scope && !this.locked && this.visible) {
            Scroll(this.scroller) {
              Column({ space: 16 }) {
                if (this.screen === 'list') {
                  this.agreementList()
                } else if (this.screen === 'select') {
                  this.projectList()
                } else if (this.screen === 'budget') {
                  this.budgetEditor()
                } else if (this.screen === 'overview') {
                  this.overviewEditor()
                } else if (this.screen === 'invite') {
                  this.invitation()
                } else if (this.screen === 'detail' && text(this.item(), 'id')) {
                  this.detail()
                } else if (this.screen === 'expense' || this.screen === 'invoice') {
                  this.costEditor()
                } else if (this.screen === 'settle') {
                  this.finalEditor()
                }
              }.width('100%').padding({ top: this.safeTop + TITLE_BAR_HEIGHT + 14, bottom: 20 }).enabled(!this.busy)
            }.layoutWeight(1).width('100%').align(Alignment.Top)
            if (this.busy || this.feedback) {
              Text(this.busy || this.feedback).width('100%').fontSize(14).lineHeight(22).margin({ bottom: 10 })
                .fontColor(this.failed ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
            }
            this.footer()
          }
        }.width('100%').constraintSize({ maxWidth: 760 }).height('100%')
          .padding({ left: 20, right: 20, bottom: this.safeBottom + 14 })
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
