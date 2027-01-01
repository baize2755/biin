import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { LeadProposal } from '../components/LeadProposal';
import { PhaseChip } from '../components/PhaseChip';
import { pitchAccess, stageLabel } from '../core/Studio';
import { PageGuide } from '../components/PageGuide';
import { EnterpriseEntry } from '../components/EnterpriseEntry';
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { util } from '@kit.ArkTS';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';
import { formatMoney, LedgerError } from '../core/LedgerCore';
import {
  Lead, LeadClient, LeadConversion, LeadDraft, LeadHistory, LeadMaterial, LeadOverview, LeadPerson, LeadResult,
  leadFollow, leadChoices, leadIncomingText, LeadCategory, LeadMatch, LeadFollow, LeadTouchDetails,
  LeadRecognition, LeadSuggestionFields, LEAD_BATCH_LIMIT, canAttachLeadMaterials, leadBudgetCents, leadDate, leadSuggestion
} from '../core/Leads';
import { appController as app } from '../services/AppController';
import { WorkspaceFormField } from '../services/CloudClient';
import { leadInbox, SharedLeadPacket } from '../services/LeadShare';
import { captureLead, LeadSelection, selectLeadMaterials, uploadLeadMaterial } from '../services/LeadMaterials';
import { CommerceWorkspace } from './CommerceWorkspace';

const SOURCES: string[] = ['客户复购', '朋友转介绍', '代理公司', '微信', '小红书', '抖音', '活动现场', '主动开发', '官网', '其他'];
const PHASES: string[] = ['brief', 'proposal', 'submitted', 'waiting', 'paused', 'won', 'lost'];
const STAGE_TITLES: string[] = ['需求简报', '提案', '报价', '谈判'];
const STAGES: string[] = ['brief', 'proposal', 'quote', 'negotiation'];

interface LeadFilter {
  key: string;
  title: string;
}
const FILTERS: LeadFilter[] = [
  { key: 'open', title: '跟进中' }, { key: 'due', title: '待联系' },
  { key: 'converted', title: '已转商机' }, { key: 'archived', title: '已归档' }
];

interface LeadRoute {
  section?: string;
  timeline?: boolean;
  create?: boolean;
  leadId?: string;
  opportunityId?: string;
}

interface OriginalLeadForm {
  title: string;
  company: string;
  person: string;
  contact: string;
  source: string;
  sourceChanged: boolean;
  notes: string;
  budget: string;
  categoryId: string;
  followUpDate: string;
  requestId: string;
  initial: string;
}

interface LeadPreviewRoute {
  id: string;
  name: string;
  drive: boolean;
}

interface CommerceTab {
  key: string;
  title: string;
  permission: string;
}
const COMMERCIAL_TABS: CommerceTab[] = [
  { key: 'leads', title: '线索池', permission: 'sales.read' },
  { key: 'opportunities', title: '商机跟进', permission: 'sales.read' },
  { key: 'clients', title: '客户档案', permission: 'sales.read' },
  { key: 'procurement', title: '采购协作', permission: 'procurement.read' },
  { key: 'delivery', title: '交付验收', permission: 'delivery.read' }
];

@Entry
@Component
struct Leads {
  @StorageLink('locked') @Watch('onLockChanged') locked: boolean = true;
  @StorageLink('appVisible') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @StorageLink('leadShareHint') leadShareHint: string = '';
  @StorageLink('leadShareVersion') @Watch('inboxChanged') leadShareVersion: number = 0;
  @State private sharedNames: string = '';
  @State private sharedExcerpt: string = '';
  @State private categories: LeadCategory[] = [];
  @State private replyText: string = '';
  @State private replySteps: string[] = [];
  @State private showAdvice: boolean = false;
  @State private followReady: boolean = false;
  @State private follow: LeadFollow = leadFollow(undefined);
  @State private choices: LeadMatch[] = [];
  @State private switched: boolean = false;
  @State private mode: string = 'list';
  @State private timeline: boolean = false;
  @State private leadPhase: string = 'brief';
  @State private phaseFilter: string = '';
  @State private nextStep: string = '';
  @State private filter: string = 'open';
  @State private query: string = '';
  @State private rows: Lead[] = [];
  @State private clients: LeadClient[] = [];
  @State private people: LeadPerson[] = [];
  @State private selected: Lead | undefined = undefined;
  @State private loading: boolean = false;
  @State private saving: boolean = false;
  @State private allowWrite: boolean = false;
  @State private loaded: boolean = false;
  @State private notice: string = '';
  @State private fetchError: string = '';
  @State private conflict: boolean = false;
  @State private title: string = '';
  @State private company: string = '';
  @State private person: string = '';
  @State private contact: string = '';
  @State private source: string = '其他';
  @State private notes: string = '';
  @State private budget: string = '';
  @State private followUpDate: string = '';
  @State private clientId: string = '';
  @State private newCompany: boolean = false;
  @State private personId: string = '';
  @State private createPerson: boolean = false;
  @State private stage: string = 'brief';
  @State private section: string = 'leads';
  @State private commerceMode: string = 'list';
  @State private commerceId: string = '';
  @State private commerceBack: number = 0;
  @State private leadStep: string = 'fields';
  @State private contactGroupOpen: boolean = false;
  @State private detailGroupOpen: boolean = false;
  @State private pasteVisible: boolean = false;
  @State private materials: LeadMaterial[] = [];
  @State private materialsChanged: boolean = false;
  @State private materialText: string = '';
  @State private materialStatus: string = '';
  @State private pickingMaterials: boolean = false;
  @State private runningRecognition: boolean = false;
  @State private waitingConfirmation: boolean = false;
  @State private recognitionReady: boolean = false;
  @State private recognition: LeadSuggestionFields | undefined = undefined;
  @State private recognitionWarnings: string[] = [];
  private routeLoaded: boolean = false;
  private workspaceScope: string = '';
  private revision: number = 0;
  private editRevision: number = 0;
  private requestId: string = '';
  @State private categoryId: string = '';
  private original: OriginalLeadForm | undefined = undefined;
  private recognitionJob: number = 0;
  private sharedId: number = 0;
  private sourceChanged: boolean = false;
  private initialFields: string = '';
  private datePickerOpen: boolean = false;
  private active: boolean = false;
  private listScroller: Scroller = new Scroller();
  private commerceScroller: Scroller = new Scroller();
  private formScroller: Scroller = new Scroller();
  private materialsReturnToFields: boolean = false;
  private directDraft: boolean = false;
  private scopeEpoch: number = 0;

  async onPageShow(): Promise<void> {
    this.active = true;
    this.inboxChanged();
    if (!this.locked && app.scope) {
      if (this.workspaceScope && this.workspaceScope !== app.scope) this.clearWorkspace();
      this.workspaceScope = app.scope;
      const route = !this.routeLoaded ? router.getParams() as LeadRoute : {} as LeadRoute;
      this.routeLoaded = true;
      if (route?.section || !this.visibleTabs().some((tab: CommerceTab) => tab.key === this.section)) {
        const preferred = route?.section || 'leads';
        this.section = this.visibleTabs().find((tab: CommerceTab) => tab.key === preferred)?.key ||
          this.visibleTabs()[0]?.key || 'leads';
      }
      if (route?.opportunityId && this.section === 'opportunities') this.commerceId = route.opportunityId;
      if (this.section === 'leads' && await this.refresh()) {
        if (route?.leadId) {
          const target = this.rows.find((lead: Lead) => lead.id === route.leadId);
          if (target) this.openDetail(target, route.timeline === true);
          else this.notice = '这条线索已变更，或本账号没有查看权限。';
        } else if (route?.create) {
          this.startForm('new', true);
        }
      }
    }
  }

  onPageHide(): void {
    this.active = false;
  }

  onLockChanged(): void {
    if (!this.locked) return;
    this.clearWorkspace();
    if (this.active) router.back();
  }

  private clearWorkspace(): void {
    this.scopeEpoch += 1;
    try { this.listScroller.scrollEdge(Edge.Top); } catch (_) {}
    this.workspaceScope = '';
    this.rows = [];
    this.categories = [];
    this.sharedExcerpt = '';
    this.sharedNames = '';
    this.clients = [];
    this.people = [];
    this.selected = undefined;
    this.mode = 'list';
    this.loading = false;
    this.saving = false;
    this.loaded = false;
    this.allowWrite = false;
    this.query = '';
    this.notice = '';
    this.fetchError = '';
    this.initialFields = '';
    this.datePickerOpen = false;
    this.commerceMode = 'list';
    this.commerceId = '';
    this.pickingMaterials = false;
    this.runningRecognition = false;
    this.waitingConfirmation = false;
    this.directDraft = false;
    this.copyFields(undefined);
  }

  private sameScope(scope: string, epoch: number = this.scopeEpoch): boolean {
    return !this.locked && !!scope && epoch === this.scopeEpoch && scope === app.scope && scope === this.workspaceScope;
  }

  private copyFields(lead: Lead | undefined): void {
    this.title = lead?.title ?? '';
    this.company = lead?.company ?? '';
    this.person = lead?.person ?? '';
    this.contact = lead?.contact ?? '';
    this.source = lead?.source || '其他';
    this.notes = lead?.notes ?? '';
    this.leadPhase = lead?.phase || 'brief';
    this.nextStep = lead?.next || '';
    if (!lead) this.timeline = false;
    this.followUpDate = lead?.followUpDate ?? '';
    this.budget = lead?.expectedCents === null || lead?.expectedCents === undefined ? '' : String(lead.expectedCents / 100);
    this.categoryId = lead?.categoryId ?? '';
    this.clientId = '';
    this.personId = '';
    this.createPerson = false;
    this.newCompany = false;
    this.stage = 'brief';
    this.conflict = false;
    this.sourceChanged = !!lead;
    this.materials = lead?.materials.slice() ?? [];
    this.materialsChanged = false;
    this.materialText = '';
    this.materialStatus = '';
    this.resetReview();
    this.switched = false;
    this.original = undefined;
    this.followReady = false;
    this.recognitionReady = false;
    this.contactGroupOpen = false;
    this.detailGroupOpen = false;
    this.pasteVisible = false;
    this.materialsReturnToFields = false;
    this.leadStep = 'fields';
  }

  private async refresh(): Promise<boolean> {
    if (this.loading) return false;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    if (!this.sameScope(scope, epoch)) return false;
    this.loading = true;
    this.fetchError = '';
    try {
      const overview: LeadOverview = await app.client.leads();
      if (!this.sameScope(scope, epoch)) return false;
      this.rows = overview.leads;
      this.categories = overview.categories;
      this.clients = overview.clients;
      this.people = overview.people;
      this.allowWrite = overview.canWrite;
      this.revision = overview.revision;
      if (this.selected) {
        const id = this.selected.id;
        this.selected = this.rows.find((lead: Lead) => lead.id === id);
        if (!this.selected) this.mode = 'list';
      }
      this.loaded = true;
      return true;
    } catch (error) {
      if (!this.sameScope(scope, epoch)) return false;
      const reason = error as LedgerError;
      if (reason.status === 401) {
        app.lock();
      } else {
        this.fetchError = reason.message || '暂时无法读取线索。';
        if (reason.status === 403) {
          this.rows = [];
          this.clients = [];
          this.people = [];
          this.selected = undefined;
          this.allowWrite = false;
          this.loaded = false;
          this.mode = 'list';
          this.initialFields = '';
          this.copyFields(undefined);
        }
      }
      return false;
    } finally {
      if (this.sameScope(scope, epoch)) this.loading = false;
    }
  }

  private due(lead: Lead): boolean {
    return lead.status === 'open' && !!lead.followUpDate && lead.followUpDate <= leadDate();
  }

  private shown(): Lead[] {
    const query = this.query.trim().toLowerCase();
    return this.rows.filter((lead: Lead) => (this.filter === 'due' ? this.due(lead) : lead.status === this.filter) &&
      (!this.phaseFilter || this.phaseFilter === lead.phase) &&
      [lead.title, lead.company, lead.person, lead.contact, lead.notes, lead.source, lead.owner, lead.next].join(' ')
        .toLowerCase().includes(query))
      .sort((a: Lead, b: Lead) => this.filter === 'open' || this.filter === 'due' ?
        (a.followUpDate || '9999').localeCompare(b.followUpDate || '9999') : 0);
  }

  private statusLabel(lead: Lead): string {
    if (lead.status === 'archived') return '已归档';
    if (lead.status === 'converted') return '已转商机';
    if (!lead.followUpDate) return '待安排';
    const today = leadDate();
    if (lead.followUpDate === today) return '今天联系';
    return lead.followUpDate < today ? '联系已到期' : '跟进中';
  }

  private leadSummary(lead: Lead): string {
    const summary: string[] = [];
    if (lead.company) summary.push(lead.company);
    if (lead.person) summary.push(lead.person);
    if (lead.source) summary.push(lead.source);
    return summary.join(' · ') || '客户信息待补充';
  }

  private budgetText(lead: Lead): string {
    return lead.expectedCents === null ? '预算待核对' : '¥' + formatMoney(lead.expectedCents);
  }

  private selects(values: string[]): SelectOption[] {
    return values.map((value: string): SelectOption => ({ value: value }));
  }

  private clientName(): string {
    return this.clients.find((client: LeadClient) => client.id === this.clientId)?.name || '请选择已建档客户';
  }

  private clientPeople(): LeadPerson[] {
    return this.people.filter((person: LeadPerson) => person.clientId === this.clientId);
  }

  private peopleOptions(): SelectOption[] {
    const list = this.clientPeople();
    const options: SelectOption[] = [{ value: '暂不关联联系人' }];
    for (const person of list) {
      options.push({ value: person.name + (person.phone ? ' · ' + person.phone : '') });
    }
    return options;
  }

  private formFields(): string {
    return JSON.stringify([this.title, this.categoryId, this.company, this.person, this.contact, this.source, this.notes, this.budget,
      this.followUpDate, this.leadPhase, this.nextStep, this.clientId, this.personId, this.createPerson, this.newCompany, this.stage,
      this.materialText, this.materials.map((row: LeadMaterial) => row.id)]);
  }

  private openDetail(lead: Lead, timeline: boolean = false): void {
    this.timeline = timeline;
    this.scrollToFormStart();
    this.selected = lead;
    this.notice = '';
    this.mode = 'detail';
  }

  private startForm(mode: string, directDraft: boolean = false): void {
    if (!this.allowWrite || this.loading || this.saving) return;
    if (mode === 'new') this.selected = undefined;
    const selected = mode === 'new' ? undefined : this.selected;
    if (mode !== 'new' && selected?.status !== 'open') return;
    this.copyFields(selected);
    if (mode === 'touch') {
      this.notes = '';
      this.company = '';
      this.person = '';
      this.contact = '';
      this.materials = [];
    }
    if (mode === 'convert' && selected?.company) {
      const matches = this.clients.filter((client: LeadClient) => client.name === selected.company);
      if (matches.length === 1) this.clientId = matches[0].id;
    }
    this.editRevision = this.revision;
    this.requestId = util.generateRandomUUID();
    this.initialFields = this.formFields();
    this.mode = mode;
    this.notice = '';
    this.directDraft = directDraft;
    if (mode === 'new' && this.canSelectMaterials()) this.openMaterialStep(false);
    else {
      if (mode === 'touch') this.checkRecognition();
      this.scrollToFormStart();
    }
  }

  private visibleTabs(): CommerceTab[] {
    try {
      const grants = JSON.parse(app.client.session.permissionKey) as string[][];
      return COMMERCIAL_TABS.filter((tab: CommerceTab) => grants[1].includes(tab.permission));
    } catch (_) {
      return [];
    }
  }

  private changeSection(section: string, recordId: string = ''): void {
    if (this.saving || this.pickingMaterials || this.runningRecognition || !this.sameScope(this.workspaceScope)) return;
    this.mode = 'list';
    this.section = section;
    this.commerceMode = 'list';
    this.commerceId = recordId;
    this.notice = '';
    if (section === 'leads') this.refresh();
  }

  private closeMode(): void {
    if (this.mode === 'list' || (this.mode === 'new' && this.directDraft)) {
      router.back();
      return;
    }
    this.mode = this.mode === 'detail' || !this.selected ? 'list' : 'detail';
    this.notice = '';
    this.conflict = false;
  }

  private async goBack(): Promise<void> {
    if (this.saving || this.pickingMaterials || this.runningRecognition || this.waitingConfirmation) return;
    if (this.section !== 'leads' && this.commerceMode !== 'list') {
      this.commerceBack += 1;
      return;
    }
    if (this.mode === 'new' || this.mode === 'edit' || this.mode === 'touch') {
      if (this.switched && !this.materialsReturnToFields) {
        this.backToNew();
        return;
      }
      if (this.leadStep === 'materials' && this.materialsReturnToFields) {
        this.openFormFields();
        return;
      }
      if (this.mode === 'new' && this.leadStep === 'fields' && this.canSelectMaterials()) {
        this.openMaterialStep(false);
        return;
      }
    }
    if (this.mode !== 'list' && this.mode !== 'detail' && this.formFields() !== this.initialFields) {
      try {
        const scope = this.workspaceScope;
        const epoch = this.scopeEpoch;
        const result = await this.getUIContext().getPromptAction().showDialog({
          title: '放弃未保存的修改？',
          buttons: [{ text: '继续填写', color: $r('app.color.accent') }, { text: '放弃', color: $r('app.color.text_secondary') }]
        });
        if (!this.sameScope(scope, epoch) || result.index !== 1) return;
      } catch (_) { return; }
    }
    this.closeMode();
  }

  onBackPress(): boolean {
    this.goBack();
    return true;
  }

  private pickDate(): void {
    if (this.saving || this.datePickerOpen || !this.sameScope(this.workspaceScope)) return;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    const form = this.mode;
    this.datePickerOpen = true;
    try {
      this.getUIContext().showDatePickerDialog({
        start: calendarStart(), end: calendarEnd(), selected: pickerDate(this.followUpDate),
        lunar: false, showTime: false, mode: DatePickerMode.DATE,
        onDateAccept: (date: Date) => {
          if (this.sameScope(scope, epoch) && this.mode === form) this.followUpDate = pickedValue(date);
        },
        onDidDisappear: () => { if (epoch === this.scopeEpoch) this.datePickerOpen = false; }
      });
    } catch (_) {
      this.datePickerOpen = false;
      this.notice = '日期选择器未打开，请重试。';
    }
  }

  private canSelectMaterials(): boolean {
    return this.allowWrite && canAttachLeadMaterials(app.client.session.permissionKey);
  }

  private hasMaterialInput(): boolean {
    return this.materials.length > 0 || !!this.materialText.trim();
  }

  private canUsePrimaryMaterialAction(): boolean {
    return !this.pickingMaterials && !this.runningRecognition && !this.saving && !this.waitingConfirmation;
  }

  private materialActionTitle(): string {
    if (this.pickingMaterials) return '正在处理材料…';
    if (this.runningRecognition) return '正在识别…';
    if (this.recognition) return this.mode === 'touch' ? '填入空白项，核对跟进' : '填入空白项，核对线索';
    if (!this.canSelectMaterials()) return '手动填写';
    return this.recognitionReady ? '用豆包识别' : '提取可读文字';
  }

  private recognizedBudget(): string {
    const cents = this.recognition?.expectedCents;
    return typeof cents === 'number' ? '¥' + formatMoney(cents) : '';
  }

  private scrollToFormStart(): void {
    try { this.formScroller.scrollEdge(Edge.Top); } catch (_) {}
  }

  private openMaterialStep(returnToFields: boolean): void {
    this.notice = '';
    this.materialsReturnToFields = returnToFields;
    this.leadStep = 'materials';
    this.scrollToFormStart();
    this.checkRecognition();
  }

  private openFormFields(): void {
    this.materialsReturnToFields = false;
    this.leadStep = 'fields';
    this.scrollToFormStart();
  }

  private formCurrent(scope: string, epoch: number, request: string): boolean {
    return this.sameScope(scope, epoch) && request === this.requestId && (this.mode === 'new' || this.mode === 'edit' || this.mode === 'touch');
  }

  private async checkRecognition(): Promise<void> {
    if (!this.canSelectMaterials()) return;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    const request = this.requestId;
    try {
      const status = await app.client.workspaceGet('/ledger/api/leads/status');
      if (this.formCurrent(scope, epoch, request)) {
        this.recognitionReady = status['aiReady'] === true;
        this.followReady = status['intakeVersion'] === 2;
      }
    } catch (_) {}
  }

  private resetReview(): void {
    this.recognitionJob++;
    this.runningRecognition = false;
    this.recognition = undefined;
    this.choices = [];
    this.replyText = '';
    this.replySteps = [];
    this.showAdvice = false;
    this.follow = leadFollow(undefined);
    this.recognitionWarnings = [];
  }

  private inboxChanged(): void {
    const packet = leadInbox.first();
    this.sharedId = packet?.id || 0;
    this.sharedNames = packet?.files.map((file: LeadSelection) => file.name).join('、') || '';
    this.sharedExcerpt = packet?.text.slice(0, 120) || '';
  }

  private receiveShare(): void {
    const packet = leadInbox.first();
    if (!packet || packet.id !== this.sharedId) {
      this.materialStatus = '分享已过期，请重新分享。';
      return;
    }
    this.addMaterials(false, false, packet);
  }

  private async pasteChat(): Promise<void> {
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    const request = this.requestId;
    if (!this.canSelectMaterials() || !this.canUsePrimaryMaterialAction()) return;
    this.pasteVisible = true;
    try {
      const value = (await pasteboard.getSystemPasteboard().getData()).getPrimaryText();
      if (!this.formCurrent(scope, epoch, request) || !this.canUsePrimaryMaterialAction()) return;
      if (!value?.trim()) {
        this.materialStatus = '剪贴板里没有文字。请从相册选择截图，或在输入框里粘贴。';
        return;
      }
      this.materialText = leadIncomingText(this.materialText, value);
      this.resetReview();
      this.materialStatus = '';
    } catch (_) {
      if (this.formCurrent(scope, epoch, request)) this.materialStatus = '请在输入框中粘贴，合计不超过 16000 字。';
    }
  }

  private async addMaterials(photos: boolean, camera: boolean = false, shared?: SharedLeadPacket): Promise<void> {
    if (!this.canSelectMaterials() || this.pickingMaterials || this.runningRecognition || this.saving ||
        this.waitingConfirmation || (!shared && this.materials.length >= 8) || !app.context) return;
    const context: common.UIAbilityContext = app.context;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    const request = this.requestId;
    const current = (): boolean => this.formCurrent(scope, epoch, request);
    const client = app.client;
    this.pickingMaterials = true;
    this.materialStatus = '';
    try {
      const chosen: LeadSelection[] = shared ? shared.files : camera ? await captureLead(context, current) :
        await selectLeadMaterials(context, 8 - this.materials.length, photos);
      if (!current() || (!chosen.length && !shared?.text)) return;
      const merged = shared?.text ? leadIncomingText(this.materialText, shared.text) : this.materialText;
      const bytes = this.materials.reduce((size: number, material: LeadMaterial) => size + material.size, 0) +
        chosen.reduce((size: number, entry: LeadSelection) => size + entry.size, 0);
      if (this.materials.length + chosen.length > 8 || bytes > LEAD_BATCH_LIMIT) {
        this.materialStatus = '最多添加 8 份，单份 8 MB 以内，合计不超过 24 MB。';
        return;
      }
      const choice = await this.getUIContext().getPromptAction().showDialog({
        title: chosen.length ? '上传至工作盘内部区？' : '导入分享的文字？',
        message: app.client.session.username + ' · ' + app.client.origin + '\n' +
          (chosen.length ? chosen.map((file: LeadSelection) => file.name).join('、') + '\n共 ' +
          chosen.length + ' 份，保存后关联本次记录。' : '仅填入当前表单，暂不识别。'),
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') },
          { text: chosen.length ? '上传' : '导入', color: $r('app.color.accent') }]
      });
      if (!current() || choice.index !== 1) return;
      if (shared && leadInbox.first()?.id !== shared.id) {
        this.materialStatus = '分享已过期，请重新分享。';
        return;
      }
      this.resetReview();
      for (const entry of chosen) {
        if (!current()) return;
        this.materialStatus = '正在上传 ' + entry.name;
        const stored = await uploadLeadMaterial(client, entry, current);
        if (stored && current()) {
          this.materials = this.materials.concat([stored]);
          this.materialsChanged = true;
        }
      }
      if (current()) {
        if (shared) {
          this.materialText = merged;
          if (shared.text) this.pasteVisible = true;
          leadInbox.forget(shared.id);
        }
        this.materialStatus = '';
      }
    } catch (error) {
      if (!current()) return;
      const reason = error as LedgerError;
      if (reason.status === 401) app.lock();
      else this.materialStatus = reason.message || '材料未能添加，请核对后重试。';
    } finally {
      if (current()) this.pickingMaterials = false;
    }
  }

  private removeMaterial(id: string): void {
    if (!this.canSelectMaterials() || this.pickingMaterials || this.runningRecognition || this.saving) return;
    this.materials = this.materials.filter((item: LeadMaterial) => item.id !== id);
    this.materialsChanged = true;
    this.resetReview();
    this.materialStatus = '已移出本次记录，云盘原件保留。';
  }

  private previewMaterial(material: LeadMaterial): void {
    if (!this.sameScope(this.workspaceScope) || this.pickingMaterials || this.runningRecognition ||
        !/^[a-f0-9-]{36}$/.test(material.id)) return;
    const params: LeadPreviewRoute = { id: material.id, name: material.name, drive: true };
    router.pushUrl({ url: 'pages/AttachmentPreview', params: params }).catch(() => {
      if (!this.locked) this.materialStatus = '原件暂未打开，请稍后重试。';
    });
  }

  private async recognizeMaterials(allowAI: boolean): Promise<void> {
    if (this.pickingMaterials || this.runningRecognition || this.saving || this.waitingConfirmation ||
        !this.canSelectMaterials() || !this.hasMaterialInput()) return;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    const request = this.requestId;
    if (!this.formCurrent(scope, epoch, request)) return;
    const client = app.client;
    const job = ++this.recognitionJob;
    const current = (): boolean => this.formCurrent(scope, epoch, request) && job === this.recognitionJob;
    if (this.mode === 'touch' && !this.followReady) {
      this.materialStatus = '工作台暂不支持跟进识别，可以手动记录。';
      return;
    }
    this.runningRecognition = true;
    try {
      if (allowAI) {
        const choice = await this.getUIContext().getPromptAction().showDialog({
          title: '授权豆包读取客户材料？',
          message: '本次所选原件及粘贴文字将交由工作室配置的豆包处理。识别结果需核对后保存。',
          buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '同意并识别', color: $r('app.color.accent') }]
        });
        if (!current() || choice.index !== 1) return;
      }
      this.materialStatus = allowAI ? '豆包正在整理客户材料…' : '正在提取可读文字…';
      const fields: WorkspaceFormField[] = this.materials.map((file: LeadMaterial): WorkspaceFormField =>
        ({ name: 'id', value: file.id }));
      fields.push({ name: 'text', value: this.materialText.trim() }, { name: 'allowAI', value: allowAI ? 'true' : 'false' });
      const response = await client.workspaceForm('/ledger/api/leads/recognize', fields);
      if (!current()) return;
      const result = response as Object as LeadRecognition;
      if (this.mode === 'touch' && result.intakeVersion !== 2) {
        this.materialStatus = '工作台版本已变化，请核对后重试。';
        return;
      }
      this.follow = leadFollow(result.follow);
      this.replyText = result.guide?.reply || '';
      this.replySteps = (result.guide?.nextSteps || []).concat(result.guide?.execution || []);
      this.choices = this.mode === 'new' ? leadChoices(result, this.rows, this.clients) : [];
      const proposal = leadSuggestion(result.draft);
      const valid = !!proposal.title || !!proposal.company || !!proposal.person || !!proposal.contact ||
        !!proposal.notes || !!this.follow.note || !!this.follow.next || !!this.follow.followUpDate ||
        !!this.follow.phase || proposal.expectedCents !== null;
      this.recognition = valid ? proposal : undefined;
      this.recognitionWarnings = Array.isArray(result.warnings) ? result.warnings.slice(0, 6) : [];
      this.materialStatus = valid ? '' : '暂未提取到可用字段，可以手动填写。';
      if (valid) this.scrollToFormStart();
    } catch (error) {
      if (!current()) return;
      const reason = error as LedgerError;
      if (reason.status === 401) app.lock();
      else this.materialStatus = reason.message || '识别未完成，材料仍可继续使用。';
    } finally {
      if (current()) this.runningRecognition = false;
    }
  }

  private applyMatch(match: LeadMatch): void {
    if (this.mode !== 'new' || !this.followReady || !this.recognition || !this.canUsePrimaryMaterialAction()) return;
    if (match.type === 'client') {
      this.company = match.company;
      this.adoptSuggestion();
      return;
    }
    const row = this.rows.find((item: Lead) => item.id === match.id);
    if (!row || row.status !== 'open' || row.phase === 'won' || row.phase === 'lost') {
      this.materialStatus = '这条线索已变化，请刷新后重试。';
      return;
    }
    this.original = { title: this.title, company: this.company, person: this.person, contact: this.contact,
      notes: this.notes, source: this.source, sourceChanged: this.sourceChanged, categoryId: this.categoryId,
      budget: this.budget, followUpDate: this.followUpDate, requestId: this.requestId, initial: this.initialFields };
    this.selected = row;
    this.switched = true;
    this.mode = 'touch';
    this.requestId = util.generateRandomUUID();
    this.leadPhase = row.phase || 'brief';
    if (!this.followUpDate) this.followUpDate = row.followUpDate || '';
    this.nextStep = row.next || '';
    this.adoptSuggestion();
  }

  private backToNew(): void {
    const saved = this.original;
    if (!saved || !this.canUsePrimaryMaterialAction()) return;
    this.title = saved.title;
    this.company = saved.company;
    this.person = saved.person;
    this.contact = saved.contact;
    this.source = saved.source;
    this.sourceChanged = saved.sourceChanged;
    this.categoryId = saved.categoryId;
    this.notes = saved.notes;
    this.budget = saved.budget;
    this.followUpDate = saved.followUpDate;
    this.requestId = saved.requestId;
    this.initialFields = saved.initial;
    this.leadPhase = 'brief';
    this.nextStep = '';
    this.selected = undefined;
    this.original = undefined;
    this.switched = false;
    this.mode = 'new';
    this.notice = '';
    this.openMaterialStep(false);
  }

  private categoryName(id: string): string {
    return this.categories.find((entry: LeadCategory) => entry.id === id)?.name || '未分类';
  }

  private adoptSuggestion(): void {
    const proposal = this.recognition;
    if (!proposal || this.runningRecognition || this.pickingMaterials) return;
    if (!this.title.trim()) this.title = proposal.title || '';
    if (!this.company.trim()) this.company = proposal.company || '';
    if (!this.person.trim()) this.person = proposal.person || '';
    if (!this.contact.trim()) this.contact = proposal.contact || '';
    if (!this.followUpDate) this.followUpDate = this.follow.followUpDate;
    if (this.mode === 'touch') {
      if (!this.notes.trim()) this.notes = this.follow.note || proposal.notes || proposal.title || '';
      if (!this.nextStep.trim()) this.nextStep = this.follow.next;
      this.contactGroupOpen = !!this.company || !!this.person || !!this.contact;
      this.notice = '';
      this.openFormFields();
      return;
    }
    if (!this.notes.trim()) this.notes = proposal.notes || '';
    if (!this.categoryId) this.categoryId = proposal.categoryId || '';
    if (!this.sourceChanged && SOURCES.includes(proposal.source || '')) this.source = proposal.source || '';
    if (!this.budget.trim() && typeof proposal.expectedCents === 'number') this.budget = String(proposal.expectedCents / 100);
    this.notice = '已填入空白字段。请核对建议和原件，再确认保存。';
    this.contactGroupOpen = !!this.person || !!this.contact || !!this.followUpDate;
    this.detailGroupOpen = !!this.budget || !!this.notes || this.source !== '其他';
    this.openFormFields();
  }

  private async submit(): Promise<void> {
    if (this.saving || this.loading || this.pickingMaterials || this.runningRecognition || this.waitingConfirmation ||
        !this.allowWrite || this.conflict || !this.sameScope(this.workspaceScope)) return;
    const lead = this.selected;
    if (this.mode !== 'new' && !lead) return;
    if (this.mode !== 'touch' && !this.title.trim()) {
      this.notice = '请填写需求简述。';
      this.scrollToFormStart();
      return;
    }
    if (this.mode === 'touch' && !this.notes.trim()) {
      this.notice = '请填写沟通记录。';
      return;
    }
    if (this.mode === 'convert' && (this.newCompany ? !this.company.trim() : !this.clientId)) {
      this.notice = this.newCompany ? '请填写新客户全称。' : '请选择现有客户，或选择新建客户。';
      return;
    }
    const id = lead?.id ?? '';
    const revision = this.editRevision;
    const date = this.followUpDate;
    if (this.mode === 'touch') {
      if (this.materials.length > 0 && (!this.followReady || !this.canSelectMaterials())) {
        this.notice = '工作台版本或账号权限已变更，请核对原件后再保存。';
        return;
      }
      const details: LeadTouchDetails = { requestId: this.requestId };
      if (this.followReady) {
        details.company = this.company.trim();
        details.person = this.person.trim();
        details.contact = this.contact.trim();
        if (this.materials.length > 0) details.materialIds = this.materials.map((file: LeadMaterial) => file.id);
      }
      if (this.switched || this.hasMaterialInput() || this.leadPhase === 'lost' || this.leadPhase === 'won') {
        const scope = this.workspaceScope;
        const epoch = this.scopeEpoch;
        const request = this.requestId;
        const snapshot = this.formFields();
        this.waitingConfirmation = true;
        try {
          const choice = await this.getUIContext().getPromptAction().showDialog({
            title: '确认保存这次跟进？',
            message: (lead?.title || '') + ' · ' + stageLabel(this.leadPhase) +
              (this.materials.length > 0 ? ' · ' + this.materials.length + ' 份内部材料' : ''),
            buttons: [{ text: '返回核对', color: $r('app.color.text_secondary') },
              { text: '保存跟进', color: $r('app.color.accent') }]
          });
          if (choice.index !== 1 || !this.formCurrent(scope, epoch, request) || snapshot !== this.formFields()) return;
        } catch (_) { return; }
        finally { if (this.formCurrent(scope, epoch, request)) this.waitingConfirmation = false; }
      }
      await this.commit(() => app.client.touchLead(revision, id, this.notes.trim(), date, this.leadPhase, this.nextStep,
        details), id, '已记录跟进。');
    } else if (this.mode === 'convert') {
      const request: LeadConversion = { id: id, title: this.title.trim(), categoryId: this.categoryId,
        company: this.newCompany ? this.company.trim() : '', clientId: this.newCompany ? '' : this.clientId,
        personId: this.newCompany ? '' : this.personId, createPerson: this.createPerson && !this.personId,
        stage: this.stage, followUpDate: date };
      await this.commit(() => app.client.convertLead(revision, request), id, '已转为商机。');
    } else {
      let cents: number | null;
      try { cents = leadBudgetCents(this.budget); }
      catch (_) {
        this.detailGroupOpen = true;
        this.notice = '请填写有效预算，最多两位小数。';
        this.scrollToFormStart();
        return;
      }
      const draft: LeadDraft = { title: this.title.trim(), company: this.company.trim(), categoryId: this.categoryId,
        person: this.person.trim(), contact: this.contact.trim(), notes: this.notes.trim(), source: this.source,
        followUpDate: date, expectedCents: cents };
      if (this.materialsChanged) draft.materialIds = this.materials.map((file: LeadMaterial) => file.id);
      const scope = this.workspaceScope;
      const epoch = this.scopeEpoch;
      const request = this.requestId;
      const values = this.formFields();
      this.waitingConfirmation = true;
      try {
        const answer = await this.getUIContext().getPromptAction().showDialog({
          title: '确认保存线索？',
          message: draft.title + (draft.company ? '\n' + draft.company : '') +
            (this.materials.length ? '\n关联 ' + this.materials.length + ' 份内部材料' : ''),
          buttons: [{ text: '继续核对', color: $r('app.color.text_secondary') }, { text: '保存线索', color: $r('app.color.accent') }]
        });
        if (!this.formCurrent(scope, epoch, request) || values !== this.formFields() || answer.index !== 1) return;
      } catch (_) {
        return;
      } finally {
        if (this.formCurrent(scope, epoch, request)) this.waitingConfirmation = false;
      }
      await this.commit(() => app.client.saveLead(revision, draft, this.requestId, this.mode === 'new' ? '' : id),
        this.mode === 'new' ? '' : id, '线索已保存。');
    }
  }

  private async archive(lead: Lead): Promise<void> {
    if (!this.allowWrite || this.saving || this.loading || lead.status === 'converted') return;
    try {
      const scope = this.workspaceScope;
      const epoch = this.scopeEpoch;
      const revision = this.revision;
      const archived = lead.status !== 'archived';
      const action = archived ? '归档' : '恢复';
      const result = await this.getUIContext().getPromptAction().showDialog({
        title: action + '这条线索？',
        message: archived ? '归档后，记录仍可在「已归档」查看。' : '恢复后，这条线索将回到跟进中。',
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: action, color: $r('app.color.accent') }]
      });
      if (result.index === 1 && this.sameScope(scope, epoch)) {
        await this.commit(() => app.client.archiveLead(revision, lead.id, archived), lead.id, '线索已' + action + '。');
      }
    } catch (_) {}
  }

  private async commit(run: () => Promise<LeadResult>, leadId: string, confirmation: string): Promise<void> {
    if (this.saving || this.loading || !this.allowWrite) return;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    if (!this.sameScope(scope, epoch)) return;
    this.saving = true;
    this.notice = '';
    try {
      const result: LeadResult = await run();
      if (!this.sameScope(scope, epoch)) return;
      this.timeline = this.mode === 'touch';
      const showTimeline = this.timeline;
      this.mode = 'list';
      this.initialFields = '';
      this.copyFields(undefined);
      const updated = await this.refresh();
      if (!this.sameScope(scope, epoch)) return;
      if (updated) {
        this.selected = this.rows.find((lead: Lead) => lead.id === (leadId || result.id));
        if (this.selected) { this.mode = 'detail'; this.timeline = showTimeline; this.scrollToFormStart(); }
      }
      this.notice = updated ? confirmation : confirmation + ' 刷新未完成，请稍后重试。';
    } catch (error) {
      if (!this.sameScope(scope, epoch)) return;
      const reason = error as LedgerError;
      if (reason.status === 401) {
        app.lock();
      } else if (reason.status === 409 || !reason.status) {
        const conflictingForm = this.mode !== 'detail';
        const updated = await this.refresh();
        if (!this.sameScope(scope, epoch)) return;
        this.conflict = conflictingForm;
        this.notice = reason.status === 409 ?
          conflictingForm ? '数据已经变化，请核对最新线索后重新操作。' : '数据已经变化，请核对后重试。' :
          updated ? '提交结果未确认。请核对最新线索和跟进记录，再决定是否重试。' :
            '提交结果未确认，暂时无法刷新，请在网络恢复后核对。';
      } else {
        this.notice = reason.message || '未能保存，请稍后重试。';
      }
    } finally {
      if (this.sameScope(scope, epoch)) this.saving = false;
    }
  }

  private eventStamp(event: LeadHistory): string {
    const stamp = event.createdAt || event.date || '';
    if (stamp.length <= 10 || !Number.isFinite(Date.parse(stamp))) return stamp;
    return new Date(Date.parse(stamp) + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
  }

  @Builder
  LeadCard(lead: Lead) {
    Row({ space: 8 }) {
      Button({ type: ButtonType.Normal }) {
        Column({ space: 5 }) {
          Text(lead.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
            .width('100%').maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.leadSummary(lead)).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          if (lead.next || lead.followUpDate) {
            Text([lead.followUpDate, lead.next].filter((s: string): boolean => !!s).join(' · '))
              .fontSize(14).fontColor(this.due(lead) ? $r('app.color.warning_text') : $r('app.color.accent'))
              .width('100%').maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
          }
        }.alignItems(HorizontalAlign.Start).width('100%')
      }.layoutWeight(1).padding({ left: 16, top: 14, bottom: 14 }).backgroundColor(Color.Transparent)
        .onClick(() => { this.openDetail(lead); })
      PhaseChip({ stage: lead.phase || 'brief', onOpen: () => { this.openDetail(lead, true); } })
    }.width('100%').padding({ right: 12 }).backgroundColor($r('app.color.surface')).borderRadius(18)
  }

  @Builder
  ListContent() {
    Column({ space: 14 }) {
      if (this.leadShareHint && this.allowWrite && this.canSelectMaterials()) {
        LedgerMenuRow({ title: this.leadShareHint, subtitle: '查看本机分享，选择新建或跟进',
          onChoose: () => { this.startForm('new'); } })
      }
      Search({ value: this.query, placeholder: '搜索需求、客户或联系方式' })
        .height(48).textFont({ size: 16 }).backgroundColor($r('app.color.input_surface')).borderRadius(14)
        .onChange((value: string) => { this.query = value; }).width('100%')
      Scroll() {
        Row({ space: 6 }) {
          ForEach(FILTERS, (filter: LeadFilter) => {
            Button(filter.title)
              .constraintSize({ minHeight: 44 }).fontSize(14).padding({ left: 12, right: 12 })
              .fontColor(this.filter === filter.key ? $r('app.color.accent') : $r('app.color.text_secondary'))
              .backgroundColor(this.filter === filter.key ? $r('app.color.accent_container') : Color.Transparent)
              .onClick(() => { this.filter = filter.key; this.phaseFilter = ''; })
          }, (filter: LeadFilter) => filter.key)
        }
      }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
      if (this.filter === 'open' || this.filter === 'due') {
        Row({ space: 10 }) {
          Text(String(this.shown().length) + ' 条线索').layoutWeight(1).fontSize(14).fontColor($r('app.color.text_secondary'))
          Select(this.selects(['全部阶段'].concat(PHASES.map((v: string): string => stageLabel(v)))))
            .value(this.phaseFilter ? stageLabel(this.phaseFilter) : '全部阶段')
            .constraintSize({ minHeight: 44 }).font({ size: 15 })
            .onSelect((i: number) => { this.phaseFilter = PHASES[i - 1] || ''; })
        }.width('100%')
      }
      if (this.loading && !this.loaded) {
        LedgerEmpty({ title: '正在读取线索' })
      } else if (this.loaded && this.shown().length === 0) {
        LedgerEmpty({ title: this.query ? '没有匹配的线索' : '暂无此状态的线索' })
        if (this.query) {
          Button('清除搜索', { buttonStyle: ButtonStyleMode.TEXTUAL })
            .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
            .onClick(() => { this.query = ''; })
        }
      } else {
        ForEach(this.shown(), (lead: Lead) => { this.LeadCard(lead) },
          (lead: Lead) => lead.id + ':' + JSON.stringify(lead))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  DetailContent(lead: Lead) {
    Column({ space: 18 }) {
      Column({ space: 10 }) {
        Text(lead.title).fontSize(26).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        LedgerStatus({ label: this.statusLabel(lead), tone: this.due(lead) ? 'warning' : 'neutral' })
        PhaseChip({ stage: lead.phase || 'brief', onOpen: () => { this.timeline = true; } })
        if (lead.next) {
          Text('下一步 · ' + lead.next).fontSize(16).fontColor($r('app.color.text_primary'))
        }
        Text(this.budgetText(lead)).fontSize(21).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
      }.width('100%').alignItems(HorizontalAlign.Start).padding(20).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      Column() {
        LedgerMenuRow({ title: this.timeline ? '返回线索详情' : '推进时间线',
          subtitle: this.timeline ? lead.title : '查看沟通、报价与商机进展',
          onChoose: () => { this.timeline = !this.timeline; this.scrollToFormStart(); } })
        if (pitchAccess(app.client.session.permissionKey)) {
          Divider().color($r('app.color.contract_line'))
          LedgerMenuRow({ title: '前期投入与协作', subtitle: '工作室内部成本 · 合伙分担 · 能力采购',
            onChoose: () => {
              this.getUIContext().getRouter().pushUrl({ url: 'pages/Pitches',
                params: { audience: 'local', leadId: lead.id } });
            } })
        }
      }.width('100%').borderRadius(20).clip(true)
      if (!this.timeline) {
      Column() {
        LedgerInfoRow({ label: '客户 / 品牌', value: lead.company })
        EnterpriseEntry({ scene: 'search', lookupText: lead.company })
        LedgerInfoRow({ label: '联系人', value: lead.person })
        LedgerInfoRow({ label: '联系方式', value: lead.contact })
        LedgerInfoRow({ label: '下次联系', value: lead.followUpDate || '待安排' })
        if (lead.owner) { LedgerInfoRow({ label: '跟进人', value: lead.owner }) }
        if (lead.notes) { LedgerInfoRow({ label: '需求备注', value: lead.notes }) }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(20).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      if (lead.materials.length > 0) {
        Column({ space: 8 }) {
          LedgerHeading({ title: '客户材料' })
          ForEach(lead.materials, (material: LeadMaterial) => {
            LedgerMenuRow({ title: material.name, subtitle: '查看云盘原件',
              onChoose: () => { this.previewMaterial(material); } })
          }, (material: LeadMaterial) => material.id)
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
      } else {
        LedgerHeading({ title: '推进时间线' })
        ForEach(lead.timeline || lead.history, (record: LeadHistory) => {
          Row({ space: 12 }) {
            Circle().size({ width: 10, height: 10 }).fill($r('app.color.accent')).margin({ top: 21 })
            Column({ space: 6 }) {
              Text(this.eventStamp(record) + (record.actorName ? ' · ' + record.actorName : ''))
                .fontSize(14).fontColor($r('app.color.text_secondary'))
              Text(record.summary || (record.phase ? stageLabel(record.phase) : '跟进'))
                .fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
              Text(record.note).fontSize(16).fontColor($r('app.color.text_primary'))
              if (record.company || record.person || record.contact) {
                Text([record.company || '', record.person || '', record.contact || ''].filter((v: string) => !!v).join(' · '))
                  .fontSize(14).fontColor($r('app.color.text_secondary')).copyOption(CopyOptions.InApp)
              }
              ForEach(record.materials || [], (file: LeadMaterial) => {
                LedgerMenuRow({ title: file.name, subtitle: '本次跟进原件', onChoose: () => { this.previewMaterial(file); } })
              }, (file: LeadMaterial) => file.id)
              if (record.next) {
                Text('下一步 · ' + record.next).fontSize(15).fontColor($r('app.color.text_primary'))
              }
              if (record.followUpDate) {
                Text('下次联系 ' + record.followUpDate).fontSize(14).fontColor($r('app.color.text_secondary'))
              }
            }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding(16).borderRadius(16)
              .backgroundColor($r('app.color.surface'))
          }.width('100%').alignItems(VerticalAlign.Top)
        }, (record: LeadHistory) => record.id + JSON.stringify(record))
      }
      if (this.allowWrite && lead.status === 'open') {
        Column() {
          LedgerMenuRow({ title: '编辑线索', onChoose: () => { this.startForm('edit'); } })
          Divider().color($r('app.color.contract_line'))
          LedgerMenuRow({ title: '转为商机', onChoose: () => { this.startForm('convert'); } })
          Divider().color($r('app.color.contract_line'))
          LedgerMenuRow({ title: '归档线索', onChoose: () => { this.archive(lead); } })
        }.width('100%').borderRadius(20).clip(true)
      } else if (lead.status === 'converted' && lead.opportunityId) {
        Button('查看关联商机', { buttonStyle: ButtonStyleMode.TEXTUAL })
          .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
          .onClick(() => { this.changeSection('opportunities', lead.opportunityId); })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  FieldSelector(label: string, value: string, choices: SelectOption[], onSelect: (index: number) => void) {
    Column({ space: 8 }) {
      Text(label).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      Select(choices).value(value).font({ size: 16 }).constraintSize({ minHeight: 48 }).width('100%')
        .onSelect((index: number) => { onSelect(index); })
    }.width('100%').margin({ bottom: 20 })
  }

  @Builder
  ConvertContent() {
    FormField({ label: '商机名称', value: this.title, placeholder: '填写商机名称',
      onValueChange: (value: string) => { this.title = value; } })
    Row({ space: 12 }) {
      Button('选择已有客户', { buttonStyle: ButtonStyleMode.TEXTUAL })
        .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent')).onClick(() => { this.newCompany = false; })
      Button('新建客户', { buttonStyle: ButtonStyleMode.TEXTUAL })
        .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent')).onClick(() => {
          this.newCompany = true; this.personId = ''; this.createPerson = false;
        })
    }.width('100%').margin({ bottom: 12 })
    if (this.newCompany) {
      FormField({ label: '新客户全称', value: this.company, placeholder: '填写正式客户名称',
        onValueChange: (value: string) => { this.company = value; } })
      EnterpriseEntry({ scene: 'search', keyword: this.company })
    } else {
      this.FieldSelector('关联客户', this.clientName(), this.selects(this.clients.map((client: LeadClient) => client.name)),
        (index: number) => {
          this.clientId = this.clients[index].id;
          this.personId = '';
          this.createPerson = false;
        })
      if (this.clientPeople().length > 0) {
        this.FieldSelector('已有联系人', this.clientPeople().find((person: LeadPerson) => person.id === this.personId)?.name ||
          '暂不关联联系人', this.peopleOptions(), (index: number) => {
          this.personId = index > 0 ? this.clientPeople()[index - 1].id : '';
          this.createPerson = false;
        })
      }
    }
    if (!this.personId && this.selected?.person) {
      Row({ space: 8 }) {
        Text('新建联系人 · ' + this.selected.person).layoutWeight(1).fontSize(14).fontColor($r('app.color.text_primary'))
        Toggle({ type: ToggleType.Switch, isOn: this.createPerson }).selectedColor($r('app.color.accent'))
          .onChange((on: boolean) => { this.createPerson = on; }).accessibilityText('新建联系人')
      }.width('100%').margin({ bottom: 16 })
    }
    this.FieldSelector('商机阶段', STAGE_TITLES[STAGES.indexOf(this.stage)], this.selects(STAGE_TITLES),
      (index: number) => { this.stage = STAGES[index]; })
  }

  @Builder
  MaterialSourceMenu() {
    Menu() {
      MenuItem({ content: '拍摄现场材料' }).enabled(this.materials.length < 8)
        .onClick(() => { this.addMaterials(false, true); })
      MenuItem({ content: '从相册选截图' }).enabled(this.materials.length < 8)
        .onClick(() => { this.addMaterials(true); })
      MenuItem({ content: '从文件选 Brief 或文档' }).enabled(this.materials.length < 8)
        .onClick(() => { this.addMaterials(false); })
      MenuItem({ content: '粘贴聊天或需求文字' }).onClick(() => { this.pasteVisible = true; })
    }
  }

  @Builder
  MaterialFileMenu(file: LeadMaterial) {
    Menu() {
      MenuItem({ content: '移除关联' }).onClick(() => { this.removeMaterial(file.id); })
    }
  }

  @Builder
  ShareNotice() {
    if (this.leadShareHint) {
      Column({ space: 8 }) {
        Text(this.leadShareHint).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        if (this.sharedNames) {
          Text(this.sharedNames).fontSize(14).maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontColor($r('app.color.text_primary'))
        }
        if (this.sharedExcerpt) {
          Text(this.sharedExcerpt).fontSize(14).maxLines(3).textOverflow({ overflow: TextOverflow.Ellipsis })
            .fontColor($r('app.color.text_secondary'))
        }
        Text('仅在本机暂存 1 小时，退出进程后清除。').fontSize(13).fontColor($r('app.color.text_secondary'))
        Row({ space: 12 }) {
          if (this.sharedNames || this.sharedExcerpt) {
            Button('导入这组材料', { buttonStyle: ButtonStyleMode.NORMAL })
              .fontColor($r('app.color.accent')).constraintSize({ minHeight: 44 }).onClick(() => { this.receiveShare(); })
          }
          Button('移除', { buttonStyle: ButtonStyleMode.TEXTUAL }).constraintSize({ minHeight: 44 })
            .fontColor($r('app.color.text_secondary')).onClick(() => { leadInbox.forget(this.sharedId); })
        }.enabled(this.canUsePrimaryMaterialAction())
      }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(18)
        .backgroundColor($r('app.color.accent_container'))
    }
  }

  @Builder
  MatchPreview() {
    if (this.mode === 'new' && this.choices.length > 0 && this.followReady) {
      Column({ space: 8 }) {
        LedgerHeading({ title: '可能已有记录', subtitle: '不选择就继续新建。只有保存后才会追加跟进。' })
        ForEach(this.choices, (match: LeadMatch) => {
          Column({ space: 8 }) {
            Text(match.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
            Text((match.type === 'lead' && match.company ? match.company + ' · ' : '') + match.reason)
              .fontSize(14).lineHeight(21).fontColor($r('app.color.text_secondary'))
            Row({ space: 8 }) {
              LedgerStatus({ label: match.type === 'lead' ? stageLabel(match.phase || 'brief') : '客户档案' })
              Blank()
              Button(match.type === 'lead' ? '追加跟进' : '使用客户名称', { buttonStyle: ButtonStyleMode.TEXTUAL })
                .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
                .enabled(this.canUsePrimaryMaterialAction()).onClick(() => { this.applyMatch(match); })
            }.width('100%')
          }.padding(16).borderRadius(16).width('100%').alignItems(HorizontalAlign.Start)
            .backgroundColor($r('app.color.surface'))
        }, (match: LeadMatch) => match.type + match.id)
      }.width('100%').alignItems(HorizontalAlign.Start)
    }
  }

  @Builder
  TouchProposals() {
    if (this.follow.note) {
      LeadProposal({ label: '沟通记录', value: this.follow.note, applied: this.notes === this.follow.note,
        accept: () => { this.notes = this.follow.note; } })
    }
    if (this.follow.phase) {
      LeadProposal({ label: '建议阶段', value: stageLabel(this.follow.phase), applied: this.leadPhase === this.follow.phase,
        accept: () => { this.leadPhase = this.follow.phase; } })
    }
    if (this.follow.next) {
      LeadProposal({ label: '下一步', value: this.follow.next, applied: this.nextStep === this.follow.next,
        accept: () => { this.nextStep = this.follow.next; } })
    }
  }

  @Builder
  RecognitionPreview() {
    if (this.recognition) {
      Column({ space: 4 }) {
        LedgerHeading({ title: '核对识别建议', subtitle: '逐项采用可更新已有内容。下方按钮只填空白项。' })
        if (this.mode === 'touch') {
          this.TouchProposals()
        } else {
          if (this.recognition.title) {
            LeadProposal({ label: '需求简述', value: this.recognition.title || '', applied: this.title === this.recognition.title,
              accept: () => { this.title = this.recognition?.title || ''; } })
          }
          if (this.recognizedBudget()) {
            LeadProposal({ label: '预算', value: this.recognizedBudget(),
              applied: !!this.budget && Math.round(Number(this.budget) * 100) === this.recognition.expectedCents,
              accept: () => { this.budget = String((this.recognition?.expectedCents ?? 0) / 100); } })
          }
          if (this.recognition.categoryId) {
            LeadProposal({ label: '业务类别', value: this.categoryName(this.recognition.categoryId || ''),
              applied: this.categoryId === this.recognition.categoryId,
              accept: () => { this.categoryId = this.recognition?.categoryId || ''; } })
          }
          if (this.recognition.source) {
            LeadProposal({ label: '来源', value: this.recognition.source || '', applied: this.source === this.recognition.source,
              accept: () => { this.source = this.recognition?.source || '其他'; this.sourceChanged = true; } })
          }
          if (this.recognition.notes) {
            LeadProposal({ label: '需求备注', value: this.recognition.notes || '', applied: this.notes === this.recognition.notes,
              accept: () => { this.notes = this.recognition?.notes || ''; } })
          }
        }
        if (this.follow.followUpDate) {
          LeadProposal({ label: '下次联系', value: this.follow.followUpDate, applied: this.followUpDate === this.follow.followUpDate,
            accept: () => { this.followUpDate = this.follow.followUpDate; } })
        }
        if (this.recognition.company) {
          LeadProposal({ label: '客户 / 品牌', value: this.recognition.company || '', applied: this.company === this.recognition.company,
            accept: () => { this.company = this.recognition?.company || ''; } })
        }
        if (this.recognition.person) {
          LeadProposal({ label: '联系人', value: this.recognition.person || '', applied: this.person === this.recognition.person,
            accept: () => { this.person = this.recognition?.person || ''; } })
        }
        if (this.recognition.contact) {
          LeadProposal({ label: '联系方式', value: this.recognition.contact || '', applied: this.contact === this.recognition.contact,
            accept: () => { this.contact = this.recognition?.contact || ''; } })
        }
        if (this.replyText || this.replySteps.length > 0) {
          Button(this.showAdvice ? '收起沟通建议' : '查看沟通建议与回复草稿', { buttonStyle: ButtonStyleMode.TEXTUAL })
            .fontColor($r('app.color.accent')).constraintSize({ minHeight: 44 }).onClick(() => { this.showAdvice = !this.showAdvice; })
          if (this.showAdvice) {
            ForEach(this.replySteps, (step: string) => {
              Text(step).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary'))
            }, (step: string, index: number) => index + step)
            if (this.replyText) {
              Text(this.replyText).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary'))
                .copyOption(CopyOptions.LocalDevice).padding(14).backgroundColor($r('app.color.input_surface')).borderRadius(12)
            }
          }
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(20).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
    }
  }

  @Builder
  MaterialContent() {
    Column({ space: 16 }) {
      this.ShareNotice()
      this.MatchPreview()
      this.RecognitionPreview()
      Column({ space: 12 }) {
        if (!this.hasMaterialInput() && !this.pasteVisible) {
          SymbolGlyph($r('sys.symbol.doc_text')).fontSize(24).fontColor([$r('app.color.accent')]).padding(12).accessibilityLevel('no')
            .backgroundColor($r('app.color.accent_container')).borderRadius(12)
        }
        Text(this.hasMaterialInput() ? '客户材料' : this.recognitionReady ? 'AI 识别客户材料' : '从客户材料开始')
          .fontSize(19).lineHeight(28).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%')
        if (!this.hasMaterialInput() && !this.pasteVisible) {
          Text('选择截图、Word 或 PDF，也可以粘贴客户的聊天记录。').fontSize(14).lineHeight(22)
            .fontColor($r('app.color.text_secondary')).width('100%')
        }
        if (this.canSelectMaterials()) {
          Row({ space: 8 }) {
            Button('截图').layoutWeight(1).constraintSize({ minHeight: 48 }).fontSize(15)
              .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
              .enabled(this.materials.length < 8).onClick(() => { this.addMaterials(true); })
            Button('拍照').layoutWeight(1).constraintSize({ minHeight: 48 }).fontSize(15)
              .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
              .enabled(this.materials.length < 8).onClick(() => { this.addMaterials(false, true); })
            Button('文件').layoutWeight(1).constraintSize({ minHeight: 48 }).fontSize(15)
              .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
              .enabled(this.materials.length < 8).onClick(() => { this.addMaterials(false); })
            PasteButton({ text: PasteDescription.PASTE, buttonType: ButtonType.Capsule }).height(48).width('23%')
              .fontSize(15).backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
              .onClick((_event: ClickEvent, result: PasteButtonOnClickResult) => {
                if (result === PasteButtonOnClickResult.SUCCESS) this.pasteChat();
                else this.pasteVisible = true;
              })
          }.width('100%').enabled(this.canUsePrimaryMaterialAction())
          ForEach(this.materials, (file: LeadMaterial) => {
            Row({ space: 4 }) {
              LedgerMenuRow({ title: file.name, subtitle: '原件', onChoose: () => { this.previewMaterial(file); } })
                .layoutWeight(1)
              Button() { SymbolGlyph($r('sys.symbol.more')).fontSize(21).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no') }
                .width(44).height(44).backgroundColor(Color.Transparent)
                .enabled(!this.pickingMaterials && !this.runningRecognition)
                .bindMenu(this.MaterialFileMenu(file)).accessibilityText('更多材料操作，' + file.name)
            }.width('100%')
          }, (file: LeadMaterial) => file.id)
          if (this.pasteVisible) {
            FormNote({ label: '聊天或需求文字', value: this.materialText, maxLength: 16000,
              placeholder: '粘贴或输入客户需求',
              onValueChange: (value: string) => {
                this.materialText = value;
                this.resetReview();
              } })
              .enabled(!this.pickingMaterials && !this.runningRecognition)
          }
          if (!this.pasteVisible) {
            Button('输入聊天记录', { buttonStyle: ButtonStyleMode.TEXTUAL })
              .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
              .enabled(this.canUsePrimaryMaterialAction()).onClick(() => { this.pasteVisible = true; })
          } else {
            Text(this.materialText.length + ' / 16000 字').fontSize(13).fontColor($r('app.color.text_secondary'))
          }
          if (this.runningRecognition) {
            Button('停止识别', { buttonStyle: ButtonStyleMode.TEXTUAL }).constraintSize({ minHeight: 44 })
              .fontColor($r('app.color.accent')).onClick(() => { this.resetReview(); this.materialStatus = '已停止接收识别结果。'; })
          } else if (this.recognition) {
            Button('重新识别', { buttonStyle: ButtonStyleMode.TEXTUAL }).constraintSize({ minHeight: 44 })
              .fontColor($r('app.color.accent')).enabled(this.canUsePrimaryMaterialAction())
              .onClick(() => { this.resetReview(); this.recognizeMaterials(this.recognitionReady); })
          }
        }
        if (this.materialStatus) {
          Text(this.materialStatus).fontSize(14).lineHeight(22)
            .fontColor($r('app.color.text_secondary')).width('100%')
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(20).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      ForEach(this.recognitionWarnings, (warning: string) => {
        Text(warning).fontSize(13).lineHeight(21).width('100%').fontColor($r('app.color.warning_text'))
      }, (warning: string) => warning)
      if (this.recognitionReady && this.hasMaterialInput() && !this.recognition) {
        Button('仅提取可读文字', { buttonStyle: ButtonStyleMode.TEXTUAL })
          .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
          .enabled(!this.pickingMaterials && !this.runningRecognition)
          .onClick(() => { this.recognizeMaterials(false); })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  FollowUpField() {
    FormDate({ label: '下次联系', value: this.followUpDate, optional: true,
      onPick: () => { this.pickDate(); }, onClear: () => { this.followUpDate = ''; } })
  }

  @Builder
  FormGroupToggle(group: string) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        Column({ space: 4 }) {
          Text(group === 'contact' ? this.mode === 'touch' ? '本次联系人' : '联系与跟进' : '预算与备注').fontSize(17).lineHeight(25)
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
            .textAlign(TextAlign.Start)
          Text(group === 'contact' ? this.mode === 'touch' ? this.person || this.company || '公司、联系人和联系方式' : this.followUpDate ? '下次联系 ' + this.followUpDate : '联系人、联系方式、下次联系' :
            this.budget ? '预算 ¥' + this.budget : '预算、线索来源、需求备注')
            .fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
            .textAlign(TextAlign.Start)
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
          .rotate({ angle: (group === 'contact' ? this.contactGroupOpen : this.detailGroupOpen) ? 270 : 90 })
      }.width('100%')
    }.width('100%').constraintSize({ minHeight: 48 }).padding({ bottom: 8 })
      .backgroundColor(Color.Transparent)
      .accessibilityText((group === 'contact' ? '联系与跟进' : '预算与备注') +
        ((group === 'contact' ? this.contactGroupOpen : this.detailGroupOpen) ? '，已展开' : '，已折叠'))
      .onClick(() => {
        if (group === 'contact') this.contactGroupOpen = !this.contactGroupOpen;
        else this.detailGroupOpen = !this.detailGroupOpen;
      })
  }

  @Builder
  LeadFields() {
    Column({ space: 12 }) {
      Column() {
        Text('基本信息').fontSize(19).lineHeight(28).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%').margin({ bottom: 16 })
        FormField({ label: '需求简述（必填）', value: this.title, placeholder: '例如品牌短片拍摄',
          onValueChange: (value: string) => { this.title = value; } })
        FormField({ label: '客户 / 品牌', value: this.company, placeholder: '选填',
          onValueChange: (value: string) => { this.company = value; } })
        EnterpriseEntry({ scene: 'search', lookupText: this.company })
        if (this.categories.length > 0) {
          this.FieldSelector('业务类别', this.categoryName(this.categoryId),
            this.selects(['未分类'].concat(this.categories.map((row: LeadCategory) => row.name))),
            (index: number) => { this.categoryId = index ? this.categories[index - 1].id : ''; })
        }
      }.width('100%').padding({ left: 20, right: 20, top: 18 }).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      Column() {
        this.FormGroupToggle('contact')
        if (this.contactGroupOpen) {
          FormField({ label: '联系人', value: this.person, placeholder: '选填',
            onValueChange: (value: string) => { this.person = value; } })
          FormField({ label: '联系方式', value: this.contact, placeholder: '手机号、微信或邮箱',
            onValueChange: (value: string) => { this.contact = value; } })
          this.FollowUpField()
        }
      }.width('100%').padding({ left: 20, right: 20, top: 12, bottom: 6 }).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      Column() {
        this.FormGroupToggle('details')
        if (this.detailGroupOpen) {
          FormField({ label: '预算（元）', value: this.budget, placeholder: '待核对可留空', inputType: InputType.NUMBER_DECIMAL,
            onValueChange: (value: string) => { this.budget = value; } })
          this.FieldSelector('线索来源', this.source, this.selects(SOURCES), (index: number) => {
            this.source = SOURCES[index]; this.sourceChanged = true;
          })
          FormNote({ label: '需求备注', value: this.notes, maxLength: 2000, placeholder: '范围、时间和待确认事项',
            onValueChange: (value: string) => { this.notes = value; } })
        }
      }.width('100%').padding({ left: 20, right: 20, top: 12, bottom: 6 }).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      if (this.canSelectMaterials()) {
        Column() {
          LedgerMenuRow({ title: '客户材料', subtitle: this.hasMaterialInput() ? '查看或补充' : '导入材料辅助录入',
            value: this.materials.length ? this.materials.length + ' 份' : '',
            onChoose: () => { this.openMaterialStep(true); } })
        }.width('100%').borderRadius(20).clip(true)
      }
    }.width('100%').enabled(!this.saving && !this.waitingConfirmation)
  }

  @Builder
  FormContent() {
    if (this.mode === 'new' || this.mode === 'edit') {
      this.LeadFields()
    } else {
      if (this.mode === 'touch') {
        Column({ space: 6 }) {
          Text(this.switched ? '追加到已有线索' : '本次跟进').fontSize(13).fontColor($r('app.color.text_secondary'))
          Text(this.selected?.title || '').fontSize(20).lineHeight(28).fontColor($r('app.color.text_primary'))
            .fontWeight(FontWeight.Medium)
          if (this.selected?.company) {
            Text(this.selected?.company || '').fontSize(14).fontColor($r('app.color.text_secondary'))
          }
          if (this.switched) {
            Button('返回新建，恢复原稿', { buttonStyle: ButtonStyleMode.TEXTUAL })
              .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent')).onClick(() => { this.backToNew(); })
          }
        }.alignItems(HorizontalAlign.Start).width('100%').padding(18).borderRadius(18)
          .backgroundColor($r('app.color.accent_container'))
        if (this.canSelectMaterials()) {
          Column() {
            LedgerMenuRow({ title: this.recognition ? '核对本次识别' : '识别聊天和文件',
              leadingIcon: $r('sys.symbol.doc_text'), value: this.materials.length ? this.materials.length + ' 份' : '',
              subtitle: !this.followReady ? '检查服务版本，或在下方手填' :
                this.leadShareHint || '截图、拍照、粘贴、Word 和 PDF',
              onChoose: () => { if (this.followReady) this.openMaterialStep(true); else this.checkRecognition(); } })
            if (this.followReady && this.recognition) {
              Column() {
                if (this.follow.phase && this.leadPhase !== this.follow.phase) {
                  LeadProposal({ label: '建议阶段', value: stageLabel(this.follow.phase),
                    accept: () => { this.leadPhase = this.follow.phase; } })
                }
                if (this.follow.next && this.nextStep !== this.follow.next) {
                  LeadProposal({ label: '下一步', value: this.follow.next, accept: () => { this.nextStep = this.follow.next; } })
                }
                if (this.follow.followUpDate && this.followUpDate !== this.follow.followUpDate) {
                  LeadProposal({ label: '下次联系', value: this.follow.followUpDate,
                    accept: () => { this.followUpDate = this.follow.followUpDate; } })
                }
              }.padding({ left: 18, right: 18 })
            }
          }.width('100%').borderRadius(18).clip(true).backgroundColor($r('app.color.surface'))
            .enabled(this.canUsePrimaryMaterialAction())
        }
      }
      Column() {
        if (this.mode === 'touch') {
          this.FieldSelector('当前阶段', stageLabel(this.leadPhase),
            this.selects(PHASES.map((key: string): string => stageLabel(key))),
            (i: number) => { this.leadPhase = PHASES[i]; })
          FormNote({ label: '沟通记录', value: this.notes, maxLength: 2200, placeholder: '记下本次沟通和下一步',
            onValueChange: (value: string) => { this.notes = value; } })
          FormField({ label: '下一步', value: this.nextStep, placeholder: '如，确认提案时间',
            onValueChange: (value: string) => { this.nextStep = value; } })
        } else if (this.mode === 'convert') {
          this.ConvertContent()
        }
        if (this.mode === 'touch' && this.leadPhase === 'lost') {
          Text('未中选将移除跟进提醒。协作分担仍依邀请约定单独结算。')
            .fontSize(14).fontColor($r('app.color.text_secondary'))
        } else {
          this.FollowUpField()
        }
      }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface'))
        .enabled(!this.saving && !this.waitingConfirmation)
      if (this.mode === 'touch' && this.followReady) {
        Column() {
          this.FormGroupToggle('contact')
          if (this.contactGroupOpen) {
            FormField({ label: '本次沟通的公司', value: this.company, placeholder: '选填',
              onValueChange: (s: string) => { this.company = s; } })
            FormField({ label: '本次联系人', value: this.person, placeholder: '选填',
              onValueChange: (s: string) => { this.person = s; } })
            FormField({ label: '联系方式', value: this.contact, placeholder: '手机、微信或邮箱',
              onValueChange: (s: string) => { this.contact = s; } })
            Text('本次记录会保留联系人，只补全线索中相符的空白项。').fontSize(14).lineHeight(21)
              .fontColor($r('app.color.text_secondary')).margin({ bottom: 12 })
          }
        }.width('100%').padding({ left: 20, right: 20, top: 12, bottom: 6 }).borderRadius(20)
          .backgroundColor($r('app.color.surface')).enabled(!this.saving && !this.waitingConfirmation)
      }
    }
  }

  private pageTitle(): string {
    if (this.mode === 'list') return '商务与客户';
    if (this.mode === 'detail') return this.timeline ? '推进时间线' : '线索详情';
    if (this.mode === 'touch') return '记录跟进';
    if (this.mode === 'convert') return '转为商机';
    return this.mode === 'new' ? '新建线索' : '编辑线索';
  }

  @Builder
  Feedback() {
    if (this.notice || this.fetchError) {
      Text(this.notice || this.fetchError).fontSize(14).lineHeight(22)
        .fontColor($r('app.color.warning_text')).width('100%').padding(12).borderRadius(12)
        .backgroundColor($r('app.color.warning_surface'))
    }
  }

  @Builder
  MaterialActions() {
    Column({ space: 4 }) {
      if (!this.hasMaterialInput() && !this.recognition && this.canSelectMaterials() && this.canUsePrimaryMaterialAction()) {
        Button('添加识别材料').width('100%').constraintSize({ minHeight: 50 })
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .bindMenu(this.MaterialSourceMenu)
      } else {
        Button(this.materialActionTitle()).width('100%').constraintSize({ minHeight: 50 })
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .enabled(this.canUsePrimaryMaterialAction())
          .onClick(() => {
            if (this.recognition) this.adoptSuggestion();
            else if (this.canSelectMaterials()) this.recognizeMaterials(this.recognitionReady);
            else this.openFormFields();
          })
      }
      if (this.canSelectMaterials()) {
        Button(this.materialsReturnToFields ? this.mode === 'touch' ? '返回跟进表单' : '返回线索表单' : '手动填写', { buttonStyle: ButtonStyleMode.TEXTUAL })
          .width('100%').constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
          .enabled(this.canUsePrimaryMaterialAction()).onClick(() => { this.openFormFields(); })
      }
    }.width('100%')
  }

  @Builder
  PrimaryAction() {
    if (this.mode === 'list' && this.allowWrite) {
      Button('新建线索').width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(!this.loading).onClick(() => { this.startForm('new'); })
    } else if (this.mode === 'detail' && this.allowWrite && this.selected && this.selected.status !== 'converted') {
      Button(this.selected.status === 'archived' ? '恢复线索' : '记录跟进')
        .width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(!this.saving && !this.loading).onClick(() => {
          if (this.selected?.status === 'archived') this.archive(this.selected);
          else this.startForm('touch');
        })
    } else if ((this.mode === 'new' || this.mode === 'edit' || this.mode === 'touch') && this.leadStep === 'materials') {
      this.MaterialActions()
    } else if (this.mode !== 'list' && this.mode !== 'detail') {
      Button(this.saving ? '正在提交…' : this.mode === 'convert' ? '确认转商机' :
        this.mode === 'touch' ? '保存跟进' : '保存线索')
        .width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(this.allowWrite && !this.loading && !this.saving && !this.conflict && !this.waitingConfirmation)
        .onClick(() => { this.submit(); })
    }
  }

  @Builder
  CommerceTabs() {
    Scroll() {
      Row({ space: 6 }) {
        ForEach(this.visibleTabs(), (tab: CommerceTab) => {
          Button(tab.title, { buttonStyle: ButtonStyleMode.TEXTUAL }).fontSize(14)
            .constraintSize({ minHeight: 44 }).fontColor(this.section === tab.key ?
              $r('app.color.accent') : $r('app.color.text_secondary'))
            .backgroundColor(this.section === tab.key ? $r('app.color.accent_container') : Color.Transparent)
            .onClick(() => { if (tab.key !== this.section) this.changeSection(tab.key); })
        }, (tab: CommerceTab) => tab.key)
      }.padding({ left: 20, right: 20 })
    }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%').constraintSize({ maxWidth: 760 })
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ tapEnabled: this.canUsePrimaryMaterialAction(), onBack: () => { this.onBackPress(); } })
      Text(this.pageTitle()).minFontSize(14).maxFontSize(20).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, leadId: this.mode === 'detail' && this.section === 'leads' ? this.selected?.id || '' : '',
        topic: this.section === 'leads' ?
        (this.mode === 'list' || this.mode === 'detail' ? 'leads' : 'leadForm') :
        this.section === 'clients' ? (this.commerceMode === 'form' ? 'contactsForm' : 'contacts') : 'network' })
      if (this.mode === 'list' && this.section === 'leads') {
        Button({ type: ButtonType.Circle }) {
          if (this.loading) {
            LoadingProgress().width(20).height(20).color($r('app.color.accent')).accessibilityLevel('no')
          } else {
            SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(22)
              .fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')
          }
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .accessibilityText(this.loading ? '读取中' : '刷新线索')
          .enabled(!this.loading && !this.saving).onClick(() => { this.refresh(); })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    if (this.locked || !this.visible) {
      Column().width('100%').height('100%').backgroundColor($r('app.color.canvas'))
    } else {
      Column() {
        HdsNavigation() {
          Column() {
            if (this.mode === 'list' && this.commerceMode === 'list') {
              this.CommerceTabs()
            }
            if (this.section !== 'leads') {
              CommerceWorkspace({ contentScroller: this.commerceScroller, section: this.section, mode: $commerceMode, recordId: $commerceId, backRequest: this.commerceBack,
                onRelated: (section: string, id: string) => { this.changeSection(section, id); } })
                .width('100%').layoutWeight(1)
            } else {
              Stack({ alignContent: Alignment.Top }) {
                Scroll(this.listScroller) {
                  Column({ space: 12 }) {
                    if (this.mode === 'list') {
                      this.Feedback()
                    }
                    this.ListContent()
                  }.width('100%').constraintSize({ maxWidth: 760 })
                    .padding({ left: 20, right: 20, top: 10, bottom: 20 }).alignItems(HorizontalAlign.Start)
                }.width('100%').height('100%').align(Alignment.Top)
                  .visibility(this.mode === 'list' ? Visibility.Visible : Visibility.Hidden)
                if (this.mode !== 'list') {
                  Scroll(this.formScroller) {
                    Column({ space: 12 }) {
                      this.Feedback()
                      if (this.mode === 'detail' && this.selected) {
                        this.DetailContent(this.selected)
                      } else if ((this.mode === 'new' || this.mode === 'edit' || this.mode === 'touch') && this.leadStep === 'materials') {
                        this.MaterialContent()
                      } else {
                        this.FormContent()
                      }
                    }.width('100%').constraintSize({ maxWidth: 760 })
                      .padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 10, bottom: 20 }).alignItems(HorizontalAlign.Start)
                  }.width('100%').height('100%').align(Alignment.Top)
                }
              }.width('100%').layoutWeight(1)
              Column() {
                this.PrimaryAction()
              }.width('100%').constraintSize({ maxWidth: 760 }).padding({ left: 20, right: 20, bottom: 12 })
            }
          }.width('100%').height('100%').padding({ bottom: this.safeBottom })
        }.width('100%').height('100%').mode(NavigationMode.Stack)
          .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
          .titleBar(harmonyTitleBar((): void => this.harmonyHeader(), this.mode === 'list' || this.section !== 'leads'))
          .bindToScrollable([this.section === 'leads' ?
            (this.mode === 'list' ? this.listScroller : this.formScroller) : this.commerceScroller])
      }.width('100%').height('100%')
        .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
        .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
    }
  }
}
