import { LAUNCH_EDGE_PX, LaunchMark } from '../components/LaunchMark';
import { AttachmentThumbnail } from '../components/AttachmentThumbnail';
import { HdsNavigation, HdsNavDestination, HdsNavigationTitleMode, HdsTabs, hdsMaterial } from '@kit.UIDesignKit';
import { glassButtonMaterial, harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { TodayAssistant } from '../components/TodayAssistant';
import { amountPreferenceKey } from '../services/HomePreferences';
import { HIDDEN_AMOUNT, homeText, homeMoneyWidth, homeCashSize, stackHomeMetrics } from '../core/Today';
import { TaxSummary } from '../components/TaxSummary';
import { pitchAccess, reviewAccess } from '../core/Studio';
import { FinanceSummary } from '../components/FinanceSummary';
import { ASSESSMENT_API } from '../core/Partnership';
import { objectRecord, updateRecord } from '../core/Collaboration';
import { ProjectAddons } from '../components/ProjectAddons';
import { DrivePicker } from '../components/DrivePicker';
import { WorkspaceCalendar } from '../components/WorkspaceCalendar';
import { EnterpriseEntry } from '../components/EnterpriseEntry';
import { HomeLoadState, HomeSource, HomeTodo, homeCanRetry, homeFailureState, homeResultState, homeStatusNote, workspaceTodos } from '../core/WorkspaceHome';
import { addonContractAmounts, addonForEntry, addonsForProject, ProjectContractAmounts } from '../core/ProjectAddons';
import { BusinessWorkspace } from '../components/BusinessWorkspace';
import { ProjectPosition } from '../components/ProjectPosition';
import { billIdForEntry, ReimbursementParams } from '../core/ReimbursementForms';
import { projectBucket, projectStage } from '../core/ProjectDisplay';
import { common } from '@kit.AbilityKit';
import { router, SymbolGlyphModifier, uiMaterial } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { Attachment } from '../services/CloudClient';
import { chooseAttachment, shareText } from '../services/HarmonyServices';
import { DataRecord, Draft, EntryInput, ENTRY_TYPES, EntryType, LedgerError, buildEntry, buildProject, buildContact, canonical, text, localDate, formatMoney } from '../core/LedgerCore';
import { mergeRecognition, recognitionForEntry, recognizedDocuments, selectRecognizedDocument, receiptCounterparty, matchReceiptContact, undoRecognition, RECOGNITION_FIELDS, RECOGNITION_LABELS } from '../core/Recognition';
import { businessGroups, businessChoices, amountLabel, requiresOriginalRate } from '../core/BusinessCatalog';
import { ContactInput, ProjectInput, CONTACT_ROLES, PROJECT_STATUSES, buildContactRecord, buildProjectRecord, referenceRecords } from '../core/RecordForms';
import { TYPE_TITLES } from '../core/EntryLabels';
import { FormField, FormNote, FormDate } from '../components/FormFields';
import { LedgerBackButton, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerEmpty } from '../components/LedgerUI';
import { recordArray, withoutKeys } from '../core/ContractForms';
import { filterProjects, workspaceSteps, entrySummary, projectActivity } from '../core/WorkspacePresentation';
import { generatedIdentifier } from '../core/Identifiers';
import { CONTACT_TEXT_KEYS, CONTACT_TEXT_LABELS, parseContactText, contactShareText } from '../core/ContactText';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';

interface LifecycleNavParams { projectId: string; fileId: string; }
interface ContractNavParams { projectId: string; addonId: string; contractId: string; }
interface AttachmentNavParams { id: string; name: string; }
interface WorkbenchNavParams { section: string; }
interface CommerceNavParams { section: string; create: boolean; leadId: string; opportunityId: string; }
interface OpcNavParams { orderId: string; projectId: string; }
interface TeamNavParams { taskId: string; projectId: string; }

@Entry
@Component
struct Index {
  @StorageLink('locked') @Watch('onLockChanged') locked: boolean = true;
  @StorageLink('appVisible') @Watch('onVisibilityChanged') visible: boolean = true;
  @StorageLink('dataEpoch') @Watch('reloadView') epoch: number = 0;
  @StorageLink('taxCalendarEpoch') @Watch('taxCalendarChanged') private taxCalendarEpoch: number = 0;
  @StorageLink('leadShareHint') leadShareHint: string = '';
  @StorageLink('quickEntryPending') @Watch('consumeQuickAction') quickPending: boolean = false;
  @StorageLink('reducedMotion') reducedMotion: boolean = false;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State ready: boolean = false;
  @State private resuming: boolean = true;
  @State private ledgerHint: string = '';
  private viewRequest: number = 0;
  private retryAt: number = 0;
  @State busy: boolean = false;
  @State message: string = '';
  @State private accountRoles: string[] = [];
  @State private permissions: string[] = [];
  @State workspaceAddress: string = '';
  @State username: string = '';
  @State password: string = '';
  @State tab: number = 0;
  @State private detailCompact: boolean = false;
  @State private detailWidth: number = 320;
  private actionScrollAnchor: number = 0;
  @State private calendarDay: string = localDate();
  @State private calendarEpoch: number = 0;
  @State private meSection: string = '';
  @State private homeMonth: string = localDate().slice(0, 7);
  @State private homeCrm: DataRecord = {};
  @State private homeNetwork: DataRecord = {};
  @State private homeFinance: DataRecord = {};
  @State private hideMoney: boolean = true;
  @State private moneyReady: boolean = false;
  @State private savingMoneyChoice: boolean = false;
  private moneyRequest: number = 0;
  private moneyWrite: Promise<void> = Promise.resolve();
  @State private homeInnerWidth: number = 276;
  @State private homeFontScale: number = 1;
  @State private homeFinanceState: HomeLoadState = 'idle';
  @State private homeCrmState: HomeLoadState = 'idle';
  @State private homeNetworkState: HomeLoadState = 'idle';
  @State private taxEpoch: number = 0;
  @State private homeLoading: boolean = false;
  @State private homeFilter: string = '全部';
  @State private showAllTodos: boolean = false;
  @State private startingAssessment: string = '';
  @State private taskRows: DataRecord[] = [];
  @State private taskSheetVisible: boolean = false;
  @State private taskMessage: string = '';
  @State private activeTaskId: string = '';
  @State private receiptSourceVisible: boolean = false;
  @State private captureCloudOpen: boolean = false;
  @State private editorCloudOpen: boolean = false;
  private nativeRefreshTimer: number = -1;
  private nativeRequests: number = 0;
  private taskGeneration: number = 0;
  private taskRequestActive: boolean = false;
  private loadedHomeAt: number = 0;
  private homeScope: string = '';
  @State records: DataRecord[] = [];
  @State drafts: Draft[] = [];
  @State query: string = '';
  @State limit: number = 60;
  @State editorVisible: boolean = false;
  @State editorKind: string = 'entry';
  private timelineImportRequested: boolean = false;
  @State timelineFileId: string = '';
  @State timelineFileName: string = '';
  @State editorId: string = '';
  @State private editorOpcOrderId: string = '';
  @State originalJSON: string = '';
  @State formDate: string = localDate();
  @State formDoc: string = '';
  @State formType: string = '';
  @State formAmount: string = '';
  @State formContact: string = '';
  @State formProject: string = '';
  @State formRate: string = '';
  @State formVat: string = '';
  @State formInvoice: string = '';
  @State formMemo: string = '';
  @State formDeductible: boolean = false;
  @State formEvidenceStatus: string = '待补';
  @State formName: string = '';
  @State formCode: string = '';
  @State formBudget: string = '';
  @State formRole: string = '供应商';
  @State attachments: Attachment[] = [];
  @State recognizing: boolean = false;
  @State autoRecognize: boolean = true;
  @State recognitionMessage: string = '';
  @State recognitionNames: string = '';
  @State biometric: boolean = false;
  @State formContract: string = '';
  @State formAddon:string='';
  @State projectInfoOpen:boolean=false;
  @State private linkedContractsOpen: boolean = false;
  @State formStatus: string = '制作中';
  @State formCompletion: string = '';
  @State completionConfirmed: boolean = false;
  @State formNote: string = '';
  @State formTaxId: string = '';
  @State formAddress: string = '';
  @State formPhone: string = '';
  @State formBank: string = '';
  @State formBankAccount: string = '';
  @State formRepresentative: string = '';
  @State formMailAddress: string = '';
  @State formContactName: string = '';
  @State formEmail: string = '';
  @State formContactPhone: string = '';
  @State formPostcode: string = '';
  @State contactsQuery: string = '';
  @State contactRoleFilter: string = '全部';
  @State contactLimit: number = 60;
  @State caseMode:boolean=true;
  private businessRoot:string='';
  private businessLinkId:string='';
  @State entryGroupFilter: string = '全部业务';
  @State entryMonthFilter: string = '';
  @State scenarioVisible: boolean = false;
  @State scenarioGroup: string = '';
  @State scenarioQuery: string = '';
  @State quickVisible: boolean = false;
  @State quickBusy: boolean = false;
  @State quickName: string = '';
  @State quickRole: string = '供应商';
  @State quickTaxId: string = '';
  @State quickAddress: string = '';
  @State quickPhone: string = '';
  @State quickBank: string = '';
  @State quickAccount: string = '';
  @State quickError: string = '';
  @State recognitionChoices: DataRecord[] = [];
  @State recognitionIndex: number = -1;
  @State recognitionCandidates: string[] = [];
  @State hasRecognitionUndo: boolean = false;
  @State contactRecognizing: boolean = false;
  @State contactTextInput: string = '';
  @State contactTextMessage: string = '';
  @State contactTextConflicts: string[] = [];
  @State deleteReason: string = '';
  @State projectQuery: string = '';
  @State projectStatusFilter: string = '进行中';
  @State projectLimit: number = 60;
  @State detailId: string = '';
  private detailScope: string = '';
  @State detailKind: string = '';
  @State detailSection: number = 0;
  @State editorStep: number = 0;
  @State editorProblem: string = '';
  @State toolsExpanded: boolean = false;
  @State deleteExpanded: boolean = false;
  @State draftExpanded: boolean = false;
    @State flowFiltersVisible: boolean = false;
  @State pendingFlowGroup: string = '全部业务';
  @State pendingFlowMonth: string = '';
  private detailHistory: DataRecord[] = [];
  private paths: NavPathStack = new NavPathStack();
  private editorScroller: Scroller = new Scroller();
  private detailScroller: Scroller = new Scroller();
  private loginScroller: Scroller = new Scroller();
  private homeScroller: Scroller = new Scroller();
  private projectScroller: Scroller = new Scroller();
  private calendarScroller: Scroller = new Scroller();
  private entriesScroller: Scroller = new Scroller();
  private meScroller: Scroller = new Scroller();
  private meMenuOffset: number = 0;
  private editorBaseline: string = '';
  private filterGeneration: number = 0;
  private previewReturn: boolean = false;
  private parsedContact: DataRecord = {};
  private editingJSON: string = '';
  private recognitionBatch: DataRecord = {};
  private recognitionBefore: Record<string, string> = {};
  private recognitionApplied: Record<string, string> = {};
  private recognitionContactId: string = '';
  private dirty: string[] = [];
  private latestRecognition: DataRecord = {};
  private datePickerOpen: boolean = false;
  private editorGeneration: number = 0;

  async aboutToAppear(): Promise<void> {
    try {
      await app.init(getContext(this) as common.UIAbilityContext);
      this.workspaceAddress = app.workspaceOrigin;
      this.biometric = app.policy.biometric;
      this.ready = true;
      if (this.workspaceAddress && !this.biometric) await this.unlock();
      if (this.nativeRefreshTimer < 0) this.nativeRefreshTimer = setInterval(() => {
        if (!this.locked && this.visible) {
          this.retrySaved();
          if (this.tab === 0) this.refreshHome();
          this.refreshTasks();
        }
      }, 15000);
    } catch (error) { this.message = (error as Error).message; }
    finally { this.resuming = false; }
  }
  private retrySaved(): void {
    if (!app.showingSaved || app.refreshingSaved || this.busy || Date.now() < this.retryAt) return;
    this.retryAt = Date.now() + 60000;
    const scope = app.scope;
    const client = app.client;
    app.refresh().then((): void => {
      if (!this.locked && this.visible && scope === app.scope && client === app.client) {
        if (this.tab === 0) this.refreshHome(true);
      }
    }).catch(() => {});
  }
  aboutToDisappear(): void {
    if (this.nativeRefreshTimer >= 0) clearInterval(this.nativeRefreshTimer);
    this.nativeRefreshTimer = -1;
  }
  onPageShow(): void {
    if (this.ready && !this.locked && !this.busy) {
      this.refresh();
      if (this.previewReturn) { this.previewReturn = false; this.editorVisible = true; }
      this.consumeContractEntry();
      this.consumeOpcEntry();
      this.refreshTasks();
    }
  }
  onVisibilityChanged(): void {
    if (!this.visible) {
      this.resetMoneyChoice();
      this.nativeRequests++;
      this.taskGeneration++;
      this.startingAssessment = '';
      this.homeLoading = false;
      this.loadedHomeAt = 0;
      this.taskRequestActive = false;
      this.taskSheetVisible = false;
      this.taskMessage = '';
    } else if (!this.locked) {
      this.retrySaved();
      this.refreshHome();
      this.refreshTasks();
    }
  }
  consumeContractEntry(): void {
    const raw: string = AppStorage.get<string>('contractEntrySeed') || '';
    if (!raw || this.locked || this.busy) return;
    AppStorage.setOrCreate('contractEntrySeed', '');
    if (!this.canWriteFinance()) return;
    try { const seed = JSON.parse(raw) as DataRecord; if (text(seed,'scope') !== app.scope) return; this.openEditor('entry'); this.formProject = text(seed, 'projectId'); this.formContact = text(seed, 'contactId'); this.formContract = text(seed, 'contractId');this.formAddon=text(seed,'addonId'); this.message = '请选择实际收付款场景，确认金额与日期后保存。'; } catch (_) { this.message = '收付款关联参数无效，请重新打开合同'; }
  }
  private consumeOpcEntry(): void {
    const raw = AppStorage.get<string>('opcEntrySeed') || '';
    if (!raw || this.locked || this.busy || this.editorVisible) return;
    AppStorage.setOrCreate('opcEntrySeed', '');
    if (!this.canWriteFinance()) return;
    try {
      const seed = JSON.parse(raw) as DataRecord;
      if (text(seed, 'scope') !== app.scope) return;
      const orderId = text(seed, 'id');
      const amount = seed['amountCents'];
      if (!orderId || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) throw new LedgerError('委托金额无效。');
      const existing = this.references('entry').find((row: DataRecord) => text(row, 'opcOrderId') === orderId);
      if (existing) { this.openRecord(existing); return; }
      const partner = text(seed, 'partnerName');
      const contact = this.references('contact').find((row: DataRecord) => text(row, 'name') === partner);
      this.tab = 3;
      this.openEditor('entry');
      this.editorOpcOrderId = orderId;
      this.formType = seed['incoming'] === true ? 'sale_ar' : 'vendor_ap';
      this.formAmount = (amount / 100).toFixed(2);
      this.formContact = contact ? text(contact, 'id') : '';
      this.formProject = this.references('project').some((row: DataRecord) => text(row, 'id') === text(seed, 'projectId')) ? text(seed, 'projectId') : '';
      this.formMemo = '委托 ' + text(seed, 'title') + ' · ' + partner + ' (' + text(seed, 'partnerCode') + ')';
      this.message = '请核对挂账的往来方、税率与日期。实际收付可另记流水。';
    } catch (error) { this.message = (error as Error).message; }
  }
  onLockChanged(): void {
    if (this.locked) {
      this.viewRequest++;
      this.ledgerHint = '';
      this.retryAt = 0;
      this.nativeRequests++;
      this.taskGeneration++;
      this.startingAssessment = '';
      this.resetHome();
      this.homeFilter = '全部'; this.showAllTodos = false;
      this.taskRows = []; this.taskRequestActive = false; this.taskSheetVisible = false; this.activeTaskId = ''; this.taskMessage = '';
      this.receiptSourceVisible = false; this.captureCloudOpen = false; this.editorCloudOpen = false; this.meSection = '';
      this.editorOpcOrderId = ''; AppStorage.setOrCreate('opcEntrySeed', '');
      this.accountRoles = [];
      this.permissions = [];
      this.businessRoot='';this.businessLinkId='';this.paths.clear(); this.detailHistory = []; this.detailId = ''; this.detailScope = ''; this.detailKind = ''; this.flowFiltersVisible = false; this.editorBaseline = '';
      this.previewReturn = false; this.records = []; this.drafts = []; this.editorVisible = false; this.password = '';
      this.contactRecognizing = false; this.contactTextInput = ''; this.contactTextMessage = ''; this.contactTextConflicts = []; this.parsedContact = {}; this.deleteReason = '';
      this.originalJSON = ''; this.editingJSON = ''; this.scenarioVisible = false; this.quickVisible = false; this.formBankAccount = ''; this.formTaxId = ''; this.formContactPhone = ''; this.formEmail = ''; this.recognitionChoices = []; this.formAmount = ''; this.formInvoice = ''; this.formMemo = ''; this.attachments = [];
    } else {
      this.reloadView().then(() => { this.consumeQuickAction(); }).catch((error: Error) => {
        if (!this.locked) this.message = error.message;
      });
    }
  }
  async reloadView(): Promise<void> {
    if (this.locked || !app.scope) return;
    const scope = app.scope;
    const request = ++this.viewRequest;
    const client = app.client;
    this.ledgerHint = app.showingSaved ? (app.refreshingSaved ? '正在同步' : '显示上次账套') + ' · ' + this.updatedAt() : '';
    this.records = app.snapshot.records.slice();
    this.biometric = app.policy.biometric;
    try {
      const grant = JSON.parse(app.client.session.permissionKey) as string[][];
      this.accountRoles = grant[0] || [];
      this.permissions = grant[1] || [];
    } catch (_) {
      this.accountRoles = [];
      this.permissions = [];
    }
    if (this.tab === 0) this.refreshHome();
    this.refreshTasks();
    // Several watches can fire in the same turn on unlock. Read drafts once
    // after rendering the verified snapshot, never overwrite a newer account.
    await Promise.resolve();
    if (this.locked || request !== this.viewRequest || client !== app.client || scope !== app.scope) return;
    const drafts = await app.store.list(scope);
    if (this.locked || request !== this.viewRequest || client !== app.client || scope !== app.scope) return;
    this.drafts = drafts;
  }
  async unlock(): Promise<void> {
    if (!this.ready || this.busy || !this.canUnlockWorkspace()) return;
    this.busy = true;
    try {
      await app.unlock();
      this.message = '';
      await this.reloadView();
    }
    catch (error) { this.message = (error as Error).message; }
    finally { this.busy = false; this.consumeQuickAction(); }
  }
  canUnlockWorkspace(): boolean {
    return !!app.workspaceOrigin && this.workspaceAddress.trim() === app.workspaceOrigin;
  }
  async login(): Promise<void> {
    if (!this.ready || this.busy || !this.workspaceAddress.trim() || !this.username.trim() || !this.password) return;
    this.busy = true;
    try {
      app.connectWorkspace(this.workspaceAddress);
      this.workspaceAddress = app.workspaceOrigin;
      await app.login(this.username, this.password);
      this.password = '';
      this.message = '';
      await this.reloadView();
    }
    catch (error) { this.message = (error as Error).message; }
    finally { this.password = ''; this.busy = false; this.consumeQuickAction(); }
  }
  async refresh(): Promise<void> {
    try { await app.refresh(); await this.reloadView(); if (this.tab === 0) this.refreshHome(true); this.message = '已读取云端账套 · ' + this.updatedAt(); }
    catch (error) { if ((error as LedgerError).status === 401) app.lock(); this.message = (error as Error).message + (app.snapshot.fetchedAt ? ' · 当前为本机缓存' : ''); }
  }
  updatedAt(): string {
    if (!app.snapshot.fetchedAt) return '尚未同步'; const d = new Date(app.snapshot.fetchedAt);
    return localDate(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  consumeQuickAction(): void {
    if (!this.quickPending || this.locked || !this.ready || this.busy) return;
    this.quickPending = false;
    this.openEditor('entry');
  }
  pendingReferences(): DataRecord[] {
    const pending: DataRecord[] = [];
    for (const draft of this.drafts) {
      if (draft.state !== 'pending') continue;
      try { pending.push(JSON.parse(draft.recordJSON) as DataRecord); } catch (_) {}
    }
    return referenceRecords(this.records, pending);
  }
  references(kind: string): DataRecord[] { return this.pendingReferences().filter((r: DataRecord) => text(r, 'kind') === kind); }
  isPending(id: string): boolean { return this.drafts.some((draft: Draft) => draft.id === id); }
  groups(): string[] { return businessGroups(); }
  sceneChoices(): EntryType[] { return businessChoices(this.scenarioQuery.trim() ? '' : this.scenarioGroup, this.scenarioQuery); }
  sceneNote(): string { const item = ENTRY_TYPES.find((t: EntryType) => t.key === this.formType); return item ? item.note : '先选业务分类，再选择具体场景。'; }
  moneyLabel(): string { return amountLabel(this.formType); }
  rateRequired(): boolean { return requiresOriginalRate(this.formType); }
  contactOptions(): SelectOption[] { return this.references('contact').map((r: DataRecord): SelectOption => { return { value: text(r, 'name') + ' · ' + text(r, 'role') }; }); }
  contractRecords(): DataRecord[] {
    return this.records.filter((r: DataRecord) => text(r, 'kind') === 'contract' &&
      (!this.formProject || !text(r, 'projectId') || text(r, 'projectId') === this.formProject) &&
      (!this.formContact || !text(r, 'contactId') || text(r, 'contactId') === this.formContact));
  }
  contractOptions(): SelectOption[] {
    const result: SelectOption[] = [{ value: '暂不关联' }];
    for (const r of this.contractRecords()) result.push({ value: text(r, 'code') + ' · ' + text(r, 'name') });
    return result;
  }
  contacts(): DataRecord[] {
    const needle: string = this.contactsQuery.trim().toLowerCase();
    return this.references('contact').filter((r: DataRecord) => (this.contactRoleFilter === '全部' || text(r, 'role') === this.contactRoleFilter) &&
      (!needle || ['name', 'taxId', 'contactName', 'contactPhone', 'email', 'phone', 'bank'].map((key: string) => text(r, key)).join(' ').toLowerCase().includes(needle)));
  }
  entryGroups(): SelectOption[] {
    const result: SelectOption[] = [{ value: '全部业务' }];
    for (const group of this.groups()) result.push({ value: group });
    return result;
  }
  list(kind: string): DataRecord[] { return this.records.filter((r: DataRecord) => text(r, 'kind') === kind); }
  label(id: string): string { const r = this.pendingReferences().find((v: DataRecord) => text(v, 'id') === id); return r ? text(r, 'name') : '未关联'; }
  typeTitle(key: string): string { if (!key) return '请选择实际业务场景'; const t = ENTRY_TYPES.find((v: EntryType) => v.key === key); return t ? t.title : TYPE_TITLES[key] || '其他业务'; }
  draftState(value: string): string { const labels: Record<string, string> = { 'pending': '待同步', 'uncertain': '等待确认', 'conflict': '存在冲突', 'blocked': '待处理' }; return labels[value] || value; }
  projectOptions(): SelectOption[] {
    const options: SelectOption[] = [{ value: '暂不关联' }];
    for (const record of this.references('project')) {
      const option: SelectOption = { value: text(record, 'name') };
      options.push(option);
    }
    return options;
  }
  typeMode(): string { const t = ENTRY_TYPES.find((v: EntryType) => v.key === this.formType); return t ? t.mode : 'money'; }
  entries(): DataRecord[] {
    return this.list('entry').filter((r: DataRecord) => {
      const type = ENTRY_TYPES.find((t: EntryType) => t.key === text(r, 'type'));
      return (!this.entryMonthFilter || text(r, 'date').startsWith(this.entryMonthFilter)) &&
        (this.entryGroupFilter === '全部业务' || (type !== undefined && type.group === this.entryGroupFilter));
    }).filter((r: DataRecord) => !this.query || [text(r, 'memo'), text(r, 'doc'), text(r, 'date'), text(r, 'invoice'), this.label(text(r, 'projectId')), this.label(text(r, 'contactId'))].join(' ').includes(this.query))
      .sort((a: DataRecord, b: DataRecord) => text(b, 'date').localeCompare(text(a, 'date')));
  }
  mark(key: string): void { if (!this.dirty.includes(key)) this.dirty.push(key); }
  selectDate(target: string): void {
    if (this.locked || !this.visible || this.busy || this.recognizing || this.datePickerOpen) return;
    const isMonth: boolean = target === 'month' || target === 'filterMonth' || target === 'homeMonth';
    if (target === 'filterMonth' && !this.flowFiltersVisible) return;
    if (!isMonth && !this.editorVisible) return;
    const scope = app.scope; const editorId = this.editorId; const kind = this.editorKind; const generation = this.editorGeneration; const filterGeneration = this.filterGeneration;
    const value = target === 'homeMonth' ? this.homeMonth : target === 'filterMonth' ? this.pendingFlowMonth :
      target === 'month' ? this.entryMonthFilter : target === 'completion' ? this.formCompletion : this.formDate;
    this.datePickerOpen = true;
    try {
      this.getUIContext().showDatePickerDialog({
        start: calendarStart(), end: calendarEnd(), selected: pickerDate(value, isMonth),
        lunar: false, showTime: false, mode: isMonth ? DatePickerMode.YEAR_AND_MONTH : DatePickerMode.DATE,
        systemMaterial: this.navigationMaterial(),
        textStyle: { color: $r('sys.color.font_secondary'), font: { size: 16 } },
        selectedTextStyle: { color: $r('sys.color.font_primary'), font: { size: 21, weight: FontWeight.Medium } },
        onDateAccept: (selected: Date) => {
          if (this.locked || !this.visible || this.busy || this.recognizing || app.scope !== scope) return;
          const date = pickedValue(selected, isMonth);
          if (!date) return;
          if (target === 'homeMonth') {
            if (date !== this.homeMonth) {
              this.homeMonth = date;
              this.homeFinance = {};
              this.refreshHome(true, this.homeLoading ? '' : 'finance');
            }
            return;
          }
          if (target === 'filterMonth') { if (this.flowFiltersVisible && filterGeneration === this.filterGeneration) this.pendingFlowMonth = date; return; }
          if (target === 'month') { this.entryMonthFilter = date; this.limit = 60; return; }
          if (!this.editorVisible || this.editorId !== editorId || this.editorKind !== kind || generation !== this.editorGeneration) return;
          if (target === 'completion') {
            if (date !== this.formCompletion) { this.formCompletion = date; this.completionConfirmed = false; }
          } else { this.formDate = date; this.mark('date'); }
        },
        onDidDisappear: () => { this.datePickerOpen = false; }
      });
    } catch (_) { this.datePickerOpen = false; this.message = '日期选择器暂未打开，请重试。'; }
  }
  clearDate(target: string): void {
    if (this.busy || this.recognizing) return;
    if (target === 'month') { this.entryMonthFilter = ''; this.limit = 60; }
    else if (target === 'completion') { this.formCompletion = ''; this.completionConfirmed = false; }
  }
  pageGutter(): number { return 20; }
  openEditor(kind: string, record?: DataRecord, baseJSON?: string, fromTask: boolean = false): void {
    if (this.busy || this.recognizing) return;
    if (record && kind === 'entry') {
      const reimbursementId = billIdForEntry(this.records,record);
      if (reimbursementId && this.canReadFinance()) {this.openReimbursements(reimbursementId);return;}
    }
    if (kind === 'entry' && !this.canWriteFinance()) {
      this.message = '当前账号没有编辑流水的权限。';
      return;
    }
    if (record && kind === 'entry' && !fromTask && !ENTRY_TYPES.some((t: EntryType) => t.key === text(record, 'type'))) { this.openWorkbench(); return; }
    this.editorCloudOpen = false;
    this.editorOpcOrderId = record ? text(record, 'opcOrderId') : '';
    this.businessRoot='';this.businessLinkId='';
    this.editorGeneration++; this.editorKind = kind; this.originalJSON = baseJSON === undefined ? record ? JSON.stringify(record) : '' : baseJSON;
    this.editingJSON = record ? JSON.stringify(record) : '';
    const draft = record ? this.drafts.find((item: Draft) => item.id === text(record, 'id')) : undefined;
    if (draft && baseJSON === undefined) this.originalJSON = draft.baseJSON;
    this.editorId = record ? text(record, 'id') : util.generateRandomUUID(); this.dirty = record ? ['date'] : [];
    this.formDate = record ? text(record, 'date') : localDate(); this.formDoc = record && text(record, 'doc') ? text(record, 'doc') : generatedIdentifier('entry', this.editorId);
    this.formType = record ? text(record, 'type') : ''; this.formAmount = record ? text(record, kind === 'project' ? 'contract' : 'amount') : '';
    this.formContact = record ? text(record, 'contactId') : ''; this.formProject = record ? text(record, 'projectId') : '';
    this.formRate = record ? text(record, 'rate') : ''; this.formVat = record ? text(record, 'vat') : '';
    this.formInvoice = record ? text(record, 'invoice') : ''; this.formMemo = record ? text(record, 'memo') : '';
    this.formDeductible = record ? record['deductible'] === true : false; this.formEvidenceStatus = record ? text(record, 'evidence') || '待补' : '待补';
    this.formContract = record ? text(record, 'contractId') : '';
    this.formAddon=record?addonForEntry(record,this.records):'';
    this.formStatus = record ? text(record, 'status') || '制作中' : '制作中';
    this.formCompletion = record ? text(record, 'completionDate') : ''; this.completionConfirmed = false;
    this.formNote = record ? text(record, 'note') : '';
    this.formTaxId = record ? text(record, 'taxId') : ''; this.formAddress = record ? text(record, 'address') : '';
    this.formPhone = record ? text(record, 'phone') : ''; this.formBank = record ? text(record, 'bank') : '';
    this.formBankAccount = record ? text(record, 'bankAccount') : ''; this.formRepresentative = record ? text(record, 'representative') : '';
    this.formMailAddress = record ? text(record, 'mailAddress') : ''; this.formContactName = record ? text(record, 'contactName') : '';
    this.formContactPhone = record ? text(record, 'contactPhone') : ''; this.formEmail = record ? text(record,'email') : ''; this.formPostcode = record ? text(record, 'postcode') : '';
    this.formName = record ? text(record, 'name') : ''; this.formCode = record && text(record, 'code') ? text(record, 'code') : '';
    this.contactRecognizing = false; this.contactTextInput = ''; this.contactTextMessage = ''; this.contactTextConflicts = []; this.parsedContact = {}; this.deleteReason = '';
    this.formBudget = record ? text(record, 'budget') : ''; this.formRole = record ? text(record, 'role') : '供应商';
    this.timelineImportRequested=false;this.timelineFileId = record ? text(record,'pendingTimelineFileId') : '';this.timelineFileName = record ? text(record,'pendingTimelineName') : '';
    this.attachments = record && Array.isArray(record['attachments']) ? record['attachments'] as Attachment[] : [];
    this.recognitionMessage = ''; this.recognitionNames = ''; this.recognitionContactId = ''; this.latestRecognition = {}; this.recognitionBatch = {}; this.recognitionChoices = []; this.recognitionIndex = -1; this.recognitionCandidates = []; this.hasRecognitionUndo = false; this.scenarioVisible = false; this.quickVisible = false; this.message = ''; this.editorStep = 0; this.editorProblem = ''; this.toolsExpanded = false; this.deleteExpanded = false; this.editorBaseline = this.editorValue(); this.editorVisible = true;
  }
  async saveEditor(): Promise<void> {
    if (this.busy || this.recognizing || this.quickBusy || this.contactRecognizing) return;
    for(let at=0;at<2;at++){const issue=this.stepProblem(at);if(issue){this.editorProblem=issue;this.editorStep=at;this.scrollEditorTop();return;}}
    this.busy = true;
    try {
      let record: DataRecord;
      if (this.editorKind === 'entry') {
        const input = new EntryInput(); input.id = this.editorId; input.date = this.formDate; input.doc = this.formDoc;
        input.type = this.formType; input.amount = this.formAmount; input.contactId = this.formContact; input.projectId = this.formProject;
        input.contractId = this.formContract; input.rate = this.formRate; input.vat = this.formVat; input.invoice = this.formInvoice; input.memo = this.formMemo;
        input.deductible = this.formDeductible; input.evidence = this.formEvidenceStatus;
        record = buildEntry(this.editingJSON, input, this.pendingReferences()); record['attachments'] = this.attachments;
        if (this.editorOpcOrderId) record['opcOrderId'] = this.editorOpcOrderId;
        if (this.formAddon) {
          record['addonId'] = this.formAddon;
        } else {
          record = withoutKeys(record, ['addonId']);
        }
      } else if (this.editorKind === 'project') {
        const input = new ProjectInput(); input.id = this.editorId; input.name = this.formName; input.code = this.formCode;
        input.contactId = this.formContact; input.contract = this.formAmount; input.budget = this.formBudget; input.rate = this.formRate;
        input.status = this.formStatus; input.completionDate = this.formCompletion; input.note = this.formNote;
        const original: DataRecord = this.editingJSON ? JSON.parse(this.editingJSON) as DataRecord : {};
        if (input.completionDate && input.completionDate !== text(original, 'completionDate') && !this.completionConfirmed) throw new LedgerError('请先确认完工成本结转日期的账务影响');
        record = buildProjectRecord(this.editingJSON, input, this.pendingReferences());record['attachments']=this.attachments;if(this.timelineFileId){record['pendingTimelineFileId']=this.timelineFileId;record['pendingTimelineName']=this.timelineFileName;}
      } else {
        const input = new ContactInput(); input.id = this.editorId; input.name = this.formName; input.role = this.formRole;
        input.taxId = this.formTaxId; input.address = this.formAddress; input.phone = this.formPhone; input.bank = this.formBank;
        input.bankAccount = this.formBankAccount; input.representative = this.formRepresentative; input.mailAddress = this.formMailAddress;
        input.contactName = this.formContactName; input.contactPhone = this.formContactPhone; input.email = this.formEmail; input.postcode = this.formPostcode; input.note = this.formNote;
        record = buildContactRecord(this.editingJSON, input, this.pendingReferences());
      }
      if(this.businessRoot&&this.editorKind==='entry'){
        const scope=app.scope;
        const link:DataRecord={'kind':'businessLink','id':this.businessLinkId,'rootId':this.businessRoot,'entryId':this.editorId};
        const exists=app.snapshot.records.find((r:DataRecord)=>text(r,'id')===this.editorId);
        const paired=app.snapshot.records.some((r:DataRecord)=>text(r,'kind')==='businessLink'&&text(r,'entryId')===this.editorId&&text(r,'rootId')===this.businessRoot);
        if(exists&&!paired)throw new Error('单据已存在，请刷新后核对归属');
        if(!paired){
          try{await app.client.businessLink(app.snapshot.revision,link,record);}
          catch(error){if(scope===app.scope&&!this.locked)await app.refresh();throw error as Error;}
        }
        if(this.locked||scope!==app.scope)return;
        this.editorVisible=false;this.businessRoot='';this.businessLinkId='';this.message='已保存业务环节';
        await app.refresh();
      }else{this.message = await app.save(record, this.originalJSON);}
      this.editorVisible = false; await this.reloadView();if(this.editorKind==='project'&&this.timelineImportRequested&&this.timelineFileId&&this.records.some((r:DataRecord)=>text(r,'id')===this.editorId)&&!(await app.store.list(app.scope)).some((d:Draft)=>d.id===this.editorId))this.openProjectLifecycle(this.editorId,this.timelineFileId);
    } catch (error) { this.message = (error as Error).message; }
    finally { this.busy = false; }
  }
  async startReceiptCapture(): Promise<void> {
    if (this.locked || this.busy || this.recognizing || !this.canWriteFinance()) return;
    const scope = app.scope; this.busy = true;
    try {
      // Finish the system picker before presenting a form sheet.
      const attachment = await chooseAttachment(getContext(this) as common.UIAbilityContext, app.client);
      if (!attachment || this.locked || scope !== app.scope) return;
      this.busy = false;
      await this.captureReceipt(attachment);
    } catch (error) { if (scope === app.scope) this.message = (error as Error).message; }
    finally { this.busy = false; }
  }
  private showReceiptSources(): void {
    if (this.locked || this.busy || this.recognizing || !this.canWriteFinance()) return;
    if (!this.canUseCollaboration()) { this.startReceiptCapture(); return; }
    this.captureCloudOpen = false;
    this.receiptSourceVisible = true;
  }
  private async captureReceipt(attachment: Attachment): Promise<void> {
    if (this.locked || this.busy || this.recognizing || !app.scope) return;
    this.receiptSourceVisible = false;
    this.openEditor('entry');
    this.attachments = [attachment];
    this.formEvidenceStatus = '齐全';
    if (this.canRecognize(attachment)) await this.recognize(attachment.id);
    else this.recognitionMessage = '附件已添加。豆包票据识别支持 8 MB 以内的 PDF 或图片。';
  }
  private async addReceiptFile(attachment: Attachment): Promise<void> {
    if (this.locked || !this.editorVisible || this.busy || this.recognizing || !app.scope) return;
    this.editorCloudOpen = false;
    if (!this.attachments.some((file: Attachment) => file.id === attachment.id)) this.attachments = this.attachments.concat([attachment]);
    if (this.autoRecognize && this.canRecognize(attachment)) await this.recognize(attachment.id);
  }
  canRecognize(attachment: Attachment): boolean { return attachment.size <= 8 * 1024 * 1024 && /\.(pdf|png|jpe?g|webp)$/i.test(attachment.name); }
  previewAttachment(attachment: Attachment): void { const params: AttachmentNavParams = { id: attachment.id, name: attachment.name }; this.previewReturn = this.editorVisible; this.editorVisible = false; router.pushUrl({ url: 'pages/AttachmentPreview', params: params }); }
  rawRecognition(key: string): string { return text(this.latestRecognition, key); }
  async upload(): Promise<void> {
    if (this.busy || this.recognizing) return;
    const formId = this.editorId; const scope = app.scope; this.busy = true;
    try {
      const attachment = await chooseAttachment(getContext(this) as common.UIAbilityContext, app.client);
      if (!attachment || !this.editorVisible || formId !== this.editorId || scope !== app.scope) return;
      this.attachments = this.attachments.concat([attachment]); this.message = '附件已上传，保存业务后关联';
      if (this.autoRecognize && this.canRecognize(attachment)) { this.busy = false; await this.recognize(attachment.id); }
    } catch (error) { this.message = (error as Error).message; }
    finally { this.busy = false; }
  }
  async recognize(id: string): Promise<void> {
    if (this.recognizing) return; this.recognizing = true;
    this.recognitionMessage = '豆包正在识别票据信息…'; const formId = this.editorId; const scope = app.scope;
    try {
      const result = await app.client.recognize(id);
      if (this.locked || !this.editorVisible || formId !== this.editorId || scope !== app.scope) return;
      this.recognitionBatch = result; this.recognitionChoices = recognizedDocuments(result); this.recognitionIndex = -1;
      if (this.recognitionChoices.length > 1) {
        this.recognitionMessage = '识别到 ' + this.recognitionChoices.length + ' 张独立票据。请选择本次要使用的一张，不自动相加。';
        this.latestRecognition = {}; this.recognitionCandidates = []; return;
      }
      this.applyRecognition(this.recognitionChoices.length === 1 ? selectRecognizedDocument(result, 0) : result);
    } catch (error) { this.recognitionMessage = '识别未完成，附件已保留：' + (error as Error).message; }
    finally { this.recognizing = false; }
  }
  private async refreshTasks(): Promise<void> {
    if (this.locked || !this.visible || !app.scope || !this.canUseAiTasks() || this.taskRequestActive) return;
    const scope = app.scope;
    const generation = this.taskGeneration;
    this.taskRequestActive = true;
    try {
      const result = await app.client.workspaceGet('/ledger/api/assistant/tasks');
      if (scope === app.scope && generation === this.taskGeneration) this.taskRows = recordArray(result, 'tasks');
    } catch (error) {
      if (scope === app.scope && generation === this.taskGeneration && this.taskSheetVisible) this.taskMessage = (error as Error).message;
    } finally { if (generation === this.taskGeneration) this.taskRequestActive = false; }
  }
  private assessmentPending(projectId: string): boolean {
    return this.startingAssessment === projectId || this.taskRows.some((row: DataRecord) =>
      text(row, 'kind') === 'assessment' && text(row, 'projectId') === projectId &&
      ['queued', 'running'].includes(text(row, 'status')));
  }

  private async reassess(projectId: string): Promise<void> {
    if (!projectId || !this.visible || this.locked || !app.scope || !this.canUseAiTasks() || !this.permissions.includes('sales.read') || this.busy ||
      this.startingAssessment || this.assessmentPending(projectId) || this.isPending(projectId)) {
      return;
    }
    const scope = app.scope;
    const generation = this.taskGeneration;
    this.startingAssessment = projectId;
    try {
      const packet: DataRecord = { action: 'start', projectId: projectId };
      const reply = await app.client.workspacePost(ASSESSMENT_API, packet);
      if (scope !== app.scope || generation !== this.taskGeneration) {
        return;
      }
      const status = text(reply, 'status');
      if (status === 'unconfigured') {
        this.message = '请先在工作台设置连接豆包。';
      } else if (status === 'queued' || status === 'running' || status === 'done') {
        this.message = status === 'done' ? '项目评估已更新。' : '评估已加入 AI 任务，可继续其他工作。';
        await this.refreshTasks();
      } else {
        this.message = text(reply, 'error') || '未能确认项目评估状态，请在 AI 任务核对。';
      }
    } catch (error) {
      if (scope === app.scope && generation === this.taskGeneration) {
        this.message = (error as LedgerError).status === 404 ? '该项目不可用或工作台尚未升级，原有预算仍可查看。' :
          (error as Error).message;
      }
    } finally {
      if (generation === this.taskGeneration) {
        this.startingAssessment = '';
      }
    }
  }

  private taskBadge(): number {
    return this.taskRows.filter((row: DataRecord) => ['queued', 'running'].includes(text(row, 'status')) || row['seen'] !== true).length;
  }
  private taskState(row: DataRecord): string {
    if (text(row, 'kind') === 'assessment' && text(row, 'status') === 'running') {
      return '评估中';
    }
    const choices: Record<string, string> = { 'queued': '排队中', 'running': '识别中', 'done': '已完成', 'failed': '待处理', 'cancelled': '已停止' };
    return choices[text(row, 'status')] || '待核对';
  }
  private async taskAction(row: DataRecord, action: string): Promise<void> {
    if (this.activeTaskId || this.locked || !app.scope) return;
    const scope = app.scope;
    const generation = this.taskGeneration;
    const id = text(row, 'id');
    this.activeTaskId = id; this.taskMessage = '';
    try {
      if (action === 'cancel' || action === 'remove') {
        const answer = await this.getUIContext().getPromptAction().showDialog({
          title: action === 'cancel' ? '停止此任务？' : '移除此任务记录？',
          message: action === 'cancel' ? '已发送的识别请求可能已消耗额度。' : '任务的核对草稿随之移除。',
          buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '确认', color: $r('app.color.contract_danger') }]
        });
        if (answer.index !== 1 || scope !== app.scope || generation !== this.taskGeneration) return;
        await app.client.workspacePost('/ledger/api/assistant/tasks', { action: action, id: id });
        await this.refreshTasks();
        return;
      }
      const detail = await app.client.workspaceGet('/ledger/api/assistant/tasks?id=' + encodeURIComponent(id));
      if (scope !== app.scope || generation !== this.taskGeneration || this.locked) return;
      const kind = text(detail, 'kind');
      if (kind === 'assessment') {
        const projectId = text(objectRecord(detail['input']), 'projectId');
        if (!projectId || !this.canUseAiTasks()) {
          throw new LedgerError('缺少关联项目或访问权限。');
        }
        if (!app.snapshot.records.some((item: DataRecord) => text(item, 'kind') === 'project' && text(item, 'id') === projectId)) {
          await app.refresh();
        }
        if (scope !== app.scope || generation !== this.taskGeneration || this.locked) {
          return;
        }
        if (!app.snapshot.records.some((item: DataRecord) => text(item, 'kind') === 'project' &&
          text(item, 'id') === projectId && text(item, 'status') !== '已归档')) {
          throw new LedgerError('项目已归档或不可见，请先同步项目列表。');
        }
        const params: DataRecord = { projectId: projectId };
        await this.getUIContext().getRouter().pushUrl({ url: 'pages/Partnerships', params: params });
      } else if (kind === 'planner') {
        const params: TeamNavParams = { taskId: id, projectId: '' };
        await router.pushUrl({ url: 'pages/TeamPlanner', params: params });
      } else if (kind === 'naming') {
        await router.pushUrl({ url: 'pages/Drive', params: { naming: true, namingId: id } });
      } else if (kind === 'receipt') {
        this.resumeReceiptTask(detail);
      } else {
        throw new LedgerError('暂不支持这类任务，请更新应用。');
      }
      this.taskSheetVisible = false;
      await app.client.workspacePost('/ledger/api/assistant/tasks', { action: 'seen', id: id });
      await this.refreshTasks();
    } catch (error) {
      if (scope === app.scope && generation === this.taskGeneration) this.taskMessage = (error as Error).message;
    } finally { if (scope === app.scope) this.activeTaskId = ''; }
  }
  private resumeReceiptTask(detail: DataRecord): void {
    const draft = (detail['draft'] || {}) as DataRecord;
    const initial = (draft['initial'] || {}) as DataRecord;
    const input = (detail['input'] || {}) as DataRecord;
    const originalId = text(initial, 'id');
    if (!originalId || text(initial, 'kind') !== 'entry' || originalId !== text(input, 'recordId')) {
      throw new LedgerError('未找到此识别任务对应的流水草稿。');
    }
    const existing = this.records.find((record: DataRecord) => text(record, 'id') === originalId);
    if (draft['existing'] === true ? !existing || canonical(existing) !== canonical(initial) : !!existing) {
      throw new LedgerError('这笔流水已变更，请在流水页核对原记录。');
    }
    if (this.editorVisible || this.busy || this.recognizing) throw new LedgerError('请先完成当前编辑。');
    this.taskSheetVisible = false;
    const record = (draft['record'] || initial) as DataRecord;
    this.openEditor('entry', record, existing ? JSON.stringify(existing) : '', true);
    const caseRoot = text(draft, 'caseRoot');
    if (caseRoot) { this.businessRoot = caseRoot; this.businessLinkId = util.generateRandomUUID(); }
    const result = detail['result'] as DataRecord;
    if (result && text(detail, 'status') === 'done') {
      this.recognitionBatch = result;
      this.recognitionChoices = recognizedDocuments(result);
      if (this.recognitionChoices.length > 1) {
        this.recognitionMessage = '识别到 ' + this.recognitionChoices.length + ' 张票据，请在票据附件中选择。';
      } else {
        this.applyRecognition(this.recognitionChoices.length === 1 ? selectRecognizedDocument(result, 0) : result);
      }
    } else this.recognitionMessage = text(detail, 'error') || '可核对附件后重新识别。';
  }
  async sync(): Promise<void> {
    if (this.busy) return; this.busy = true;
    try { await app.sync(); await this.reloadView(); this.message = this.drafts.length ? '同步完成，仍有待处理草稿' : '全部草稿已确认保存到云端'; }
    catch (error) { this.message = (error as Error).message; await this.reloadView(); }
    finally { this.busy = false; }
  }
  matchContact(): void {
    if (this.dirty.includes('contactId')) return;
    if (this.recognitionContactId && this.formContact === this.recognitionContactId) this.formContact = '';
    if (!this.formContact) {
      this.formContact = matchReceiptContact(this.latestRecognition, this.formType, this.pendingReferences());
      this.recognitionContactId = this.formContact;
    }
  }
  currentRecognitionValues(): Record<string, string> {
    return { 'date': this.formDate, 'amount': this.formAmount, 'vat': this.formVat, 'rate': this.formRate, 'invoice': this.formInvoice, 'memo': this.formMemo };
  }
  setRecognitionValues(values: Record<string, string>): void {
    this.formDate = values['date']; this.formAmount = values['amount']; this.formVat = values['vat'];
    this.formRate = values['rate']; this.formInvoice = values['invoice']; this.formMemo = values['memo'];
  }
  undoAutoFill(): void {
    this.setRecognitionValues(undoRecognition(this.currentRecognitionValues(), this.recognitionBefore, this.recognitionApplied, this.dirty));
    this.hasRecognitionUndo = false; this.recognitionApplied = {};
    if (this.recognitionContactId && this.formContact === this.recognitionContactId && !this.dirty.includes('contactId')) this.formContact = '';
    this.recognitionContactId = '';
  }
  applyRecognition(result: DataRecord): void {
    if (this.hasRecognitionUndo) this.undoAutoFill();
    const projected: DataRecord = recognitionForEntry(result, this.formType);
    const current: Record<string, string> = this.currentRecognitionValues();
    const merged = mergeRecognition(current, projected, this.dirty);
    this.recognitionBefore = current; this.recognitionApplied = {};
    for (const key of merged.applied) this.recognitionApplied[key] = merged.values[key];
    this.hasRecognitionUndo = merged.applied.length > 0; this.setRecognitionValues(merged.values);
    this.latestRecognition = result; this.matchContact(); this.recognitionCandidates = merged.conflicts;
    this.recognitionNames = '销售方：' + (text(result, 'seller') || '未识别') + '；购买方：' + (text(result, 'buyer') || '未识别');
    this.recognitionMessage = (merged.applied.length ? '已填入 ' + merged.applied.length + ' 项，核对后由你保存。' : '识别完成。请选择下面的实际业务场景，再采用票面金额；无需重新上传。') + merged.warnings.join('；');
    if (this.formInvoice && this.records.some((r: DataRecord) => text(r, 'kind') === 'entry' && text(r, 'id') !== this.editorId && text(r, 'invoice') === this.formInvoice)) this.recognitionMessage += ' 同一发票号已有业务，请核对是否真实分摊。';
  }
  chooseDocument(index: number): void {
    try { this.applyRecognition(selectRecognizedDocument(this.recognitionBatch, index)); this.recognitionIndex = index; }
    catch (error) { this.recognitionMessage = (error as Error).message; }
  }
  documentOptions(): SelectOption[] {
    return this.recognitionChoices.map((doc: DataRecord, index: number): SelectOption => {
      return { value: '第 ' + (index + 1) + ' 张 · ' + (text(doc, 'invoiceNumber') || text(doc, 'kind')) + ' · ' + (text(doc, 'totalAmount') || '金额待核对') };
    });
  }
  candidateValue(key: string): string { return text(recognitionForEntry(this.latestRecognition, this.formType), key); }
  candidateLabel(key: string): string { return RECOGNITION_LABELS[key] || key; }
  adoptCandidate(key: string): void {
    const values = this.currentRecognitionValues(); values[key] = '';
    const projected = recognitionForEntry(this.latestRecognition, this.formType);
    const clean: string[] = this.dirty.filter((value: string) => value !== key);
    const merged = mergeRecognition(values, projected, clean);
    if (!merged.applied.includes(key)) { this.recognitionMessage = '此候选值仍需核对，请对照原件手动填写'; return; }
    const current = this.currentRecognitionValues(); current[key] = merged.values[key]; this.setRecognitionValues(current); this.mark(key);
    this.recognitionCandidates = this.recognitionCandidates.filter((value: string) => value !== key);
  }
  async chooseType(key: string): Promise<void> {
    const old = ENTRY_TYPES.find((item: EntryType) => item.key === this.formType);
    const next = ENTRY_TYPES.find((item: EntryType) => item.key === key);
    if (!next || this.busy || this.recognizing) return;
    if (this.formAmount && ((old ? old.mode === 'tax' : false) !== (next.mode === 'tax'))) {
      try {
        const result = await this.getUIContext().getPromptAction().showDialog({ title: '切换金额口径', message: '税额与价税合计 / 收付款额不是同一金额。切换后清空当前金额，重新按所选业务核对。', buttons: [{ text: '保留原场景', color: $r('app.color.text_secondary') }, { text: '清空并切换', color: $r('app.color.accent') }] });
        if (result.index !== 1) return;
      } catch (_) { return; }
      this.formAmount = ''; this.dirty = this.dirty.filter((item: string) => item !== 'amount');
    }
    this.formType = key; this.scenarioVisible = false;
    if (next.mode !== 'cost') this.formDeductible = false;
    if (Object.keys(this.latestRecognition).length) this.applyRecognition(this.latestRecognition);
    this.matchContact();
  }
  openQuickContact(): void {
    const party: DataRecord = receiptCounterparty(this.latestRecognition, this.formType);
    this.quickName = text(party, 'name'); this.quickTaxId = text(party, 'taxId'); this.quickAddress = text(party, 'address');
    this.quickPhone = text(party, 'phone'); this.quickBank = text(party, 'bank'); this.quickAccount = text(party, 'bankAccount');
    this.quickRole = this.typeMode() === 'sale' ? '客户' : '供应商'; this.quickError = ''; this.quickVisible = true;
  }
  async saveQuickContact(): Promise<void> {
    if (this.quickBusy) return; this.quickBusy = true;
    const scope: string = app.scope; const formId: string = this.editorId;
    try {
      const input = new ContactInput(); input.id = util.generateRandomUUID(); input.name = this.quickName; input.role = this.quickRole;
      input.taxId = this.quickTaxId; input.address = this.quickAddress; input.phone = this.quickPhone; input.bank = this.quickBank; input.bankAccount = this.quickAccount;
      const record = buildContactRecord('', input, this.pendingReferences());
      const message = await app.save(record, ''); await this.reloadView();
      if (this.locked || scope !== app.scope || formId !== this.editorId) return;
      if (!this.references('contact').some((item: DataRecord) => text(item, 'id') === input.id)) { this.quickError = '资料尚未有效保存，请到草稿中处理：' + message; return; }
      this.formContact = input.id; this.formContract = ''; this.mark('contactId'); this.quickVisible = false; this.message = message;
    } catch (error) { this.quickError = (error as Error).message; }
    finally { this.quickBusy = false; }
  }
  closeEditor(action?: DismissSheetAction): void {
    if (this.busy || this.recognizing || this.quickBusy || this.contactRecognizing) return;
    if (this.editorValue() === this.editorBaseline) { this.editorVisible = false; if (action) action.dismiss(); return; }
    const generation = this.editorGeneration; const scope = app.scope;
    this.getUIContext().getPromptAction().showDialog({ title: '保留这次填写？', message: '返回会放弃尚未保存的修改。', buttons: [{ text: '继续填写', color: $r('app.color.accent') }, { text: '放弃并返回', color: $r('app.color.text_secondary') }] }).then((result) => {
      if (result.index === 1 && generation === this.editorGeneration && scope === app.scope && !this.locked) { if (action) action.dismiss(); this.editorVisible = false; }
    }).catch(() => {});
  }
  openProjectLifecycle(projectId: string, fileId: string = ''): void { if(this.locked)return;const params:LifecycleNavParams={projectId:projectId,fileId:fileId};router.pushUrl({url:'pages/ProjectLifecycle',params:params}); }
  async uploadTimeline():Promise<void>{if(this.busy)return;this.busy=true;const id=this.editorId,scope=app.scope;try{const file=await chooseAttachment(getContext(this) as common.UIAbilityContext,app.client);if(file&&this.editorVisible&&this.editorId===id&&app.scope===scope&&!this.locked){this.timelineImportRequested=true;this.timelineFileId=file.id;this.timelineFileName=file.name;this.attachments=this.attachments.concat([file]);}}catch(error){this.message=(error as Error).message;}finally{this.busy=false;}}
  openBusinessEntry(group:DataRecord,type:string):void{
    this.openEditor('entry');if(!this.editorVisible)return;
    this.businessRoot=text(group,'id');this.businessLinkId=util.generateRandomUUID();
    this.formContact=text(group,'contactId');this.formProject=text(group,'projectId');this.formContract=text(group,'contractId');this.formAddon=text(group,'addonId');
    this.formType=type;
    const root=this.records.find((r:DataRecord)=>text(r,'id')===this.businessRoot);
    if(root)this.formRate=text(root,'rate');
    if(type===text(group,'next')&&['receive_ar','pay_vendor','repay_employee'].includes(type)&&Number(group['remaining'])>0)this.formAmount=(Number(group['remaining'])/100).toFixed(2);
    this.editorBaseline=this.editorValue();
  }
  openBusinessSource(id:string):void{
    const row=this.records.find((r:DataRecord)=>text(r,'id')===id);
    if(row)this.openRecord(row);else this.message='账套已更新，请刷新后查看原始流水';
  }
  openExternal():void{if(!this.locked)router.pushUrl({url:'pages/ExternalIntake'});}
  openReimbursements(id: string = ''): void {
    if (this.locked || this.busy) return;
    const params: ReimbursementParams = {id:id};
    router.pushUrl({url:'pages/Reimbursements',params:params});
  }
  async openReimbursementFromScene(): Promise<void> {
    if (this.locked || this.busy || this.recognizing || this.quickBusy) return;
    this.scenarioVisible=false;
    const generation=this.editorGeneration, scope=app.scope;
    if (this.editorValue()!==this.editorBaseline) {
      try {
        const answer=await this.getUIContext().getPromptAction().showDialog({title:'打开项目报销单？',message:'当前流水填写尚未保存。',buttons:[{text:'继续填写',color:$r('app.color.accent')},{text:'放弃并打开',color:$r('app.color.text_secondary')}]});
        if (answer.index!==1) return;
      } catch (_) { return; }
    }
    if (this.locked || scope!==app.scope || generation!==this.editorGeneration) return;
    this.editorVisible=false;this.openReimbursements();
  }
  private openTax(eventId: string = ''): void {
    if (!this.visible || this.locked || !this.canReadFinance()) {
      return;
    }
    const params: DataRecord = { 'eventId': eventId };
    this.getUIContext().getRouter().pushUrl({ url: 'pages/TaxReminders', params: params }).catch(() => {
      this.message = '税务提醒暂未打开，请稍后重试。';
    });
  }
  openWorkbench(section: string = ''): void {
    if (this.locked) return;
    const params: WorkbenchNavParams = { section: section };
    router.pushUrl({ url: 'pages/Workbench', params: params }).catch(() => {
      this.message = '无法打开工作台页面，请稍后重试。';
    });
  }
  openNative(page: string): void {
    if (this.locked) return;
    router.pushUrl({ url: page }).catch(() => { this.message = '页面暂未打开，请稍后重试。'; });
  }
  openCommerce(section: string = '', create: boolean = false, id: string = ''): void {
    if (this.locked || !this.canUseCrm()) return;
    const params: CommerceNavParams = { section: section, create: create,
      leadId: section === 'leads' ? id : '', opportunityId: section === 'opportunities' ? id : '' };
    router.pushUrl({ url: 'pages/Leads', params: params }).catch(() => {
      this.message = '商务与客户暂未打开，请稍后重试。';
    });
  }
  openNetwork(orderId: string = '', projectId: string = ''): void {
    if (this.locked || !this.canUseCollaboration()) return;
    const params: OpcNavParams = { orderId: orderId, projectId: projectId };
    router.pushUrl({ url: 'pages/OpcNetwork', params: params }).catch(() => {
      this.message = '协作网络暂未打开，请稍后重试。';
    });
  }
  private openPartnership(projectId: string = '', agreementId: string = ''): void {
    if (this.locked || !this.canUseCollaboration()) return;
    const params: DataRecord = { projectId: projectId, agreementId: agreementId };
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Partnerships', params: params }).catch(() => {
      this.message = '项目合伙暂未打开，请稍后重试。';
    });
  }
  showCalendar(day: string): void {
    this.calendarDay = day; this.calendarEpoch++; this.tab = 2;
  }
  canCreateLead(): boolean { return this.permissions.includes('sales.read') && this.permissions.includes('sales.write'); }
  canUseCollaboration(): boolean {
    return this.accountRoles.includes('admin') &&
      ['accounts.manage', 'settings.manage', 'finance.read', 'procurement.approve'].every((permission: string) =>
        this.permissions.includes(permission));
  }
  canReadFinance(): boolean {
    return this.permissions.includes('finance.read');
  }
  canWriteFinance(): boolean {
    return this.canReadFinance() && this.permissions.includes('finance.write');
  }
  canWriteProject(): boolean {
    // Project records and entries both use POST /api/data.
    return this.canWriteFinance() && !this.accountRoles.includes('employee') && !this.accountRoles.includes('contractor');
  }
  canViewLifecycle(): boolean {
    return this.permissions.includes('project.read') || this.canReadFinance();
  }
  openProjectAction(action: string): void {
    if (this.locked || !this.visible || !app.scope || this.busy || this.editorVisible || this.recognizing ||
      this.quickBusy || this.contactRecognizing) {
      return;
    }
    if (action === 'new') {
      if (this.canWriteProject() && !this.detailId) {
        this.openEditor('project');
      }
      return;
    }
    const row = this.currentRecord();
    if (this.detailKind !== 'project' || this.detailScope !== app.scope || !this.detailId || text(row, 'id') !== this.detailId) {
      return;
    }
    if (action === 'lifecycle' && this.canViewLifecycle()) {
      this.openProjectLifecycle(this.detailId);
    } else if (action === 'contracts' && this.canReadFinance()) {
      this.openContracts(this.detailId);
    } else if (action === 'edit' && this.canWriteProject()) {
      this.openEditor('project', row);
    } else if (action === 'entry' && this.canWriteProject()) {
      this.openEditor('entry');
      this.formProject = this.detailId;
      this.formContact = text(row, 'contactId');
      this.editorBaseline = this.editorValue();
    }
  }
  workspaceGuideTopic(): string {
    if (this.tab === 1) {
      return 'projects';
    }
    if (this.tab === 2) {
      return 'calendar';
    }
    if (this.tab === 3) {
      return 'entries';
    }
    if (this.tab === 4) {
      if (this.meSection === 'contacts') {
        return 'contacts';
      }
      if (this.meSection === 'sync') {
        return 'sync';
      }
      if (this.meSection === 'finance') {
        return 'report';
      }
      return this.meSection ? 'settings' : 'profile';
    }
    return 'overview';
  }
  canUseAiTasks(): boolean {
    return this.canUseCollaboration() && this.canWriteFinance() && this.permissions.includes('project.read') &&
      app.client.session.isWorkspaceOwner;
  }
  canUseCrm(): boolean {
    return ['sales.read', 'procurement.read', 'delivery.read'].some((permission: string) => this.permissions.includes(permission));
  }
  canUseWorkspaceSettings(): boolean {
    return this.permissions.includes('settings.manage') && this.permissions.includes('finance.read');
  }
  private resetMoneyChoice(): void {
    this.moneyRequest++;
    this.hideMoney = true;
    this.moneyReady = false;
    this.savingMoneyChoice = false;
  }

  private maskHome(): boolean {
    return this.locked || !this.visible || !this.moneyReady || this.homeScope !== app.scope || this.hideMoney;
  }

  private async restoreMoneyChoice(): Promise<void> {
    if (this.moneyReady || this.savingMoneyChoice) {
      return;
    }
    const request = ++this.moneyRequest;
    const scope = this.homeScope;
    const client = app.client;
    const valid = (): boolean => request === this.moneyRequest && !!scope && scope === app.scope &&
      client === app.client && !this.locked && this.visible;
    try {
      await this.moneyWrite;
      if (!valid()) {
        return;
      }
      const stored = await app.vault.read(amountPreferenceKey(client.origin, client.session.accountId));
      if (valid()) {
        this.hideMoney = stored !== '' && stored !== 'show';
      }
    } catch (_) {
      if (valid()) {
        this.hideMoney = true;
        this.message = '无法读取本机偏好，已隐藏首页金额。';
      }
    } finally {
      if (valid()) {
        this.moneyReady = true;
      }
    }
  }

  private async toggleMoney(): Promise<void> {
    if (!this.moneyReady || this.savingMoneyChoice || this.locked || !this.visible ||
      !this.canReadFinance() || !app.scope || this.homeScope !== app.scope) {
      return;
    }
    const request = ++this.moneyRequest;
    this.savingMoneyChoice = true;
    this.hideMoney = !this.hideMoney;
    try {
      const key = amountPreferenceKey(app.client.origin, app.client.session.accountId);
      const pending = app.vault.write(key, this.hideMoney ? 'hide' : 'show');
      this.moneyWrite = pending.catch(() => {});
      await pending;
    } catch (_) {
      if (request === this.moneyRequest && this.homeScope === app.scope) {
        this.message = '未能记住本次选择，重新打开时请核对金额显示。';
      }
    } finally {
      if (request === this.moneyRequest) {
        this.savingMoneyChoice = false;
        this.moneyWrite = Promise.resolve();
      }
    }
  }

  private async taxCalendarChanged(): Promise<void> {
    // A completed or hidden reminder must not reappear from a pre-save overview request.
    this.loadedHomeAt = 0;
    if (this.locked || !this.homeScope || this.homeScope !== app.scope || !this.canReadFinance()) {
      return;
    }
    this.nativeRequests++;
    this.homeLoading = false;
    const otherItems = recordArray(this.homeFinance, 'items')
      .filter((item: DataRecord): boolean => text(item, 'kind') !== 'tax');
    this.homeFinance = updateRecord(this.homeFinance, 'items', otherItems);
    if (this.visible && this.tab === 0) {
      await this.refreshHome(true);
    }
  }

  private resetHome(): void {
    this.resetMoneyChoice();
    this.homeScope = '';
    this.loadedHomeAt = 0;
    this.homeLoading = false;
    this.homeFinance = {}; this.homeFinanceState = 'idle';
    this.homeCrm = {}; this.homeCrmState = 'idle';
    this.homeNetwork = {}; this.homeNetworkState = 'idle';
  }
  private homeStatus(source: HomeSource): HomeLoadState {
    if (source === 'finance') return this.homeFinanceState;
    return source === 'crm' ? this.homeCrmState : this.homeNetworkState;
  }
  private setHomeStatus(source: HomeSource, state: HomeLoadState): void {
    if (source === 'finance') this.homeFinanceState = state;
    else if (source === 'crm') this.homeCrmState = state;
    else this.homeNetworkState = state;
  }
  private assignHome(source: HomeSource, result: DataRecord): void {
    if (source === 'finance') this.homeFinance = result;
    else if (source === 'crm') this.homeCrm = result;
    else this.homeNetwork = result;
  }
  private homeHasMonth(): boolean {
    return this.homeScope === app.scope && text(this.homeFinance, 'month') === this.homeMonth;
  }
  private homeSourceNote(source: HomeSource): string {
    const cached = source === 'finance' ? this.homeHasMonth() : source === 'crm' ?
      Array.isArray(this.homeCrm['leads']) : this.homeNetwork['connected'] === true;
    return homeStatusNote(source, this.homeStatus(source), cached && this.homeScope === app.scope);
  }
  private homeSourceUnknown(source: HomeSource): boolean {
    return !['ready', 'disconnected'].includes(this.homeStatus(source));
  }
  private async refreshHome(force: boolean = false, only: HomeSource | '' = ''): Promise<void> {
    if (!app.scope || this.locked || !this.visible) return;
    const scope = app.scope;
    if (scope !== this.homeScope) { this.resetHome(); this.homeScope = scope; }
    if (!force && (this.homeLoading || Date.now() - this.loadedHomeAt < 90000)) return;
    const month = this.homeMonth;
    if (!only || only === 'finance') {
      this.taxEpoch++;
    }
    const call = ++this.nativeRequests;
    this.homeLoading = true;
    const client = app.client;
    const active = (): boolean => call === this.nativeRequests && scope === app.scope && client === app.client && !this.locked && this.visible;
    const load = async (source: HomeSource, path: string, available: boolean): Promise<void> => {
      if (only && only !== source) return;
      if (!available) { this.assignHome(source, {}); this.setHomeStatus(source, 'idle'); return; }
      const financeKey = 'finance:' + month;
      const ticket = source === 'finance' ? app.sessionViews.begin(scope, financeKey) : 0;
      if (source === 'finance' && !this.homeHasMonth()) {
        const saved = app.sessionViews.read(scope, financeKey);
        if (saved && homeResultState('finance', saved, month) === 'ready') this.homeFinance = saved;
      }
      this.setHomeStatus(source, 'loading');
      let result: DataRecord = {};
      let state: HomeLoadState;
      try {
        result = await client.workspaceGet(path);
        state = homeResultState(source, result, month);
      } catch (error) { state = homeFailureState(error as Error); }
      if (!active()) return;
      if (source === 'finance' && state === 'forbidden') {
        // Earlier OPC versions deny unknown endpoints with 403. Their existing mobile
        // descriptor and the overview both require finance.read on the same session.
        try {
          const mobile = await client.workspaceGet('/ledger/api/mobile');
          if (mobile?.['projectLifecycle'] === true && text(mobile, 'version')) state = 'unsupported';
        } catch (error) {
          if (homeFailureState(error as Error) === 'session') state = 'session';
        }
        if (!active()) return;
      }
      if (state === 'session') {
        this.nativeRequests++;
        this.resetHome();
        app.lock();
        return;
      }
      if (state === 'ready') {
        this.assignHome(source, result);
        if (source === 'finance') {
          const empty: DataRecord[] = [];
          const metrics: DataRecord = { 'month':month, 'metrics':result['metrics'], 'items':empty };
          app.sessionViews.save(scope, financeKey, ticket, metrics);
        }
      } else if (!homeCanRetry(state)) {
        if (source === 'finance') app.sessionViews.forget(scope, financeKey);
        this.assignHome(source, {});
      }
      this.setHomeStatus(source, state);
    };
    try {
      await Promise.all([
        this.restoreMoneyChoice(),
        load('crm', '/ledger/api/crm', this.permissions.includes('sales.read')),
        load('network', '/ledger/api/opc/partners', this.canUseCollaboration()),
        load('finance', '/ledger/api/mobile/overview?month=' + encodeURIComponent(month), this.canReadFinance())
      ]);
      if (active() && !only) this.loadedHomeAt = Date.now();
    } finally { if (call === this.nativeRequests) this.homeLoading = false; }
  }
  private displayedMetric(key: string): string {
    return this.maskHome() ? HIDDEN_AMOUNT : this.homeMetric(key);
  }

  private homeMetric(key: string): string {
    if (!this.canReadFinance() || !this.homeHasMonth() || !this.homeFinance['metrics']) return '—';
    const value = (this.homeFinance['metrics'] as DataRecord)[key];
    return typeof value === 'number' && Number.isSafeInteger(value) ? '¥ ' + formatMoney(value) : '—';
  }
  private homeTodos(): HomeTodo[] {
    if (!this.homeScope || this.homeScope !== app.scope) return workspaceTodos(this.records, {}, {}, {});
    return workspaceTodos(this.records, this.permissions.includes('sales.read') ? this.homeCrm : {},
      this.canUseCollaboration() ? this.homeNetwork : {}, this.canReadFinance() && this.homeHasMonth() ? this.homeFinance : {});
  }
  private homeTodoIncomplete(filter: string = '全部'): boolean {
    return ((filter === '全部' || filter === '商务') && this.permissions.includes('sales.read') && this.homeSourceUnknown('crm')) ||
      ((filter === '全部' || filter === '协作') && this.canUseCollaboration() && this.homeSourceUnknown('network')) ||
      ((filter === '全部' || filter === '财务' || filter === '税务') && this.canReadFinance() && this.homeSourceUnknown('finance'));
  }
  private homeTodoTitle(): string {
    const count = this.homeTodos().length;
    if (this.homeTodoIncomplete()) return count ? '待处理 · 已加载 ' + count + ' 项' : '待处理';
    return '待处理 ' + count;
  }
  private emptyTodoLabel(): string {
    if (this.homeFilter === '协作' && this.homeNetworkState === 'disconnected') return '';
    if (!this.homeTodoIncomplete(this.homeFilter)) {
      return this.homeFilter === '税务' ? '当前没有待处理的税务提醒' : '当前没有待处理事项';
    }
    if (this.homeFilter === '财务' || this.homeFilter === '税务') return '请在经营情况查看本月读取状态。';
    if (this.homeFilter === '全部') return this.homeLoading ? '正在读取待处理事项…' : '已加载范围内暂无待处理事项';
    return '';
  }
  private filteredTodos(): HomeTodo[] {
    return this.homeTodos().filter((row: HomeTodo) => this.homeFilter === '全部' || this.homeFilter === row.category);
  }
  private todoFilters(): string[] {
    const filters: string[] = ['全部'];
    if (this.canUseCollaboration()) filters.push('协作');
    if (this.permissions.includes('sales.read')) filters.push('商务');
    if (this.permissions.includes('project.read')) filters.push('项目');
    if (this.canReadFinance()) {
      filters.push('财务');
      if (this.homeFilter === '税务' || this.homeTodos().some((row: HomeTodo): boolean => row.destination === 'tax')) {
        filters.push('税务');
      }
    }
    return filters;
  }
  private openTodo(row: HomeTodo): void {
    if (row.destination === 'tax') {
      if (this.homeScope === app.scope && this.homeTodos().some((item: HomeTodo): boolean =>
        item.destination === 'tax' && item.target === row.target)) {
        this.openTax(row.target);
      }
      return;
    }
    if (row.destination === 'order') this.openNetwork(row.target);
    else if (row.destination === 'jointFinance' && this.canUseCollaboration() && this.canWriteFinance()) {
      const params: DataRecord = { bookId: row.target };
      this.getUIContext().getRouter().pushUrl({ url: 'pages/JointFinance', params: params }).catch(() => {
        this.message = '暂时无法打开资金与收益，请重试。';
      });
    }
    else if (row.destination === 'partnership') this.openPartnership('', row.target);
    else if (row.destination === 'lead') this.openCommerce('leads', false, row.target);
    else if (row.destination === 'opportunity') this.openCommerce('opportunities', false, row.target);
    else if (row.destination === 'project' || row.destination === 'receivable') this.openProjectLifecycle(row.target);
    else if (row.destination === 'issue') this.showFinanceTodo(row);
  }
  private async showFinanceTodo(row: HomeTodo): Promise<void> {
    await this.getUIContext().getPromptAction().showDialog({ title: homeText(row.detail, this.maskHome()),
      message: homeText(row.title, this.maskHome()),
      buttons: [{ text: '知道了', color: $r('app.color.accent') }] }).catch(() => {});
  }
  private openMe(section: string): void {
    if (this.tab === 4 && !this.meSection) {
      this.meMenuOffset = this.meScroller.currentOffset().yOffset;
    }
    this.meSection = section;
    this.tab = 4;
    this.meScroller.scrollEdge(Edge.Top);
  }
  private closeMeSection(): void {
    this.meSection = '';
    this.message = '';
    setTimeout(() => {
      if (this.tab === 4 && !this.meSection && !this.locked) {
        this.meScroller.scrollTo({ xOffset: 0, yOffset: this.meMenuOffset });
      }
    }, 0);
  }
  private meSectionTitle(): string {
    if (this.meSection === 'contacts') return '往来';
    if (this.meSection === 'sync') return '同步与草稿';
    if (this.meSection === 'security') return '外观与应用锁';
    if (this.meSection === 'finance') return '财务工具';
    return '工作台设置';
  }
  onBackPress(): boolean {
    if (this.tab === 4 && this.meSection && !this.detailId && !this.editorVisible) {
      this.closeMeSection();
      return true;
    }
    return false;
  }
  projectContractCaption(amounts: ProjectContractAmounts | undefined): string {
    return amounts && amounts.provisionalCents !== 0 ? '合同含税参考额（含暂计增项）' : '合同含税额';
  }
  projectContractValue(amounts: ProjectContractAmounts | undefined): string {
    return amounts && Number.isSafeInteger(amounts.totalCents) ? '¥ ' + formatMoney(amounts.totalCents) : '待核对';
  }
  projectBudgetValue(record: DataRecord): string {
    const budget = text(record, 'budget');
    if (!budget.trim()) return '待核对';
    const cents = Math.round(Number(budget) * 100);
    return Number.isSafeInteger(cents) ? '¥ ' + formatMoney(cents) : '待核对';
  }
  openContracts(projectId: string = '', addonId:string='',contractId:string=''): void {
    if (this.locked) return;
    const params: ContractNavParams = { projectId: projectId,addonId:addonId,contractId:contractId };
    router.pushUrl({ url: 'pages/Contracts', params: params });
  }
  openFinancialSource(row:DataRecord):void{
    if(text(row,'kind')==='contract'){this.openContracts(text(row,'projectId'),text(row,'addonId'),text(row,'id'));}
    else if(text(row,'kind')==='entry')this.openRecord(row);
  }
  openAddonEntry(id:string):void{
    if(this.busy||this.locked||!this.canWriteFinance())return;
    this.openEditor('entry');
    this.formType = 'sale_ar';
    this.formProject = this.detailId;
    this.formAddon = id;
    this.editorBaseline = this.editorValue();
  }
  private editorAddons():DataRecord[]{return addonsForProject(this.records,this.formProject);}
  private editorAddonOptions():SelectOption[]{
    const options: SelectOption[] = [{ value: '主项目' }];
    return options.concat(this.editorAddons().map((row: DataRecord): SelectOption => ({ value: text(row, 'name') })));
  }
  private chooseAddon(index:number):void{
    this.formAddon=text(this.editorAddons()[index-1]||{},'id');
    const current=this.records.find((row:DataRecord)=>text(row,'id')===this.formContract);
    if(current&&text(current,'addonId')&&text(current,'addonId')!==this.formAddon)this.formContract='';
  }
  private chooseEntryContract(index:number):void{
    const row=this.contractRecords()[index-1]||{};
    this.formContract=text(row,'id');
    if(text(row,'addonId'))this.formAddon=text(row,'addonId');
  }
  async shareProject(record: DataRecord): Promise<void> {
    const amounts = addonContractAmounts(this.records, text(record, 'id'));
    let summary = '柏应 · ' + text(record, 'name') + '\n编号：' + text(record, 'code') +
      '\n状态：' + text(record, 'status');
    if (amounts) summary += '\n' + this.projectContractCaption(amounts) + '：' + this.projectContractValue(amounts);
    if (text(record, 'budget')) summary += '\n预算：' + this.projectBudgetValue(record);
    try { await shareText(getContext(this) as common.UIAbilityContext, summary); }
    catch (_) { this.message = '分享面板未打开或已取消'; }
  }
  confirmRemoveDraft(draft: Draft): void {
    if (draft.state === 'uncertain' || this.busy) { this.message = '请先同步确认云端保存结果，再处理草稿'; return; }
    this.getUIContext().getPromptAction().showDialog({ title: '删除本机草稿？', message: '仅移除此草稿。云端正式记录保持原样。', buttons: [{ text: '保留', color: $r('app.color.text_secondary') }, { text: '删除草稿', color: '#B04B39' }] }).then(async (result) => {
      if (result.index === 1) { await app.store.remove(draft.id, app.scope); await this.reloadView(); }
    }).catch(() => {});
  }

  contactValues(): DataRecord {
    return { name: this.formName, role: this.formRole, taxId: this.formTaxId, address: this.formAddress, phone: this.formPhone,
      bank: this.formBank, bankAccount: this.formBankAccount, representative: this.formRepresentative, contactName: this.formContactName,
      contactPhone: this.formContactPhone, email: this.formEmail, mailAddress: this.formMailAddress, postcode: this.formPostcode };
  }
  setContactValue(key: string, value: string): void {
    if (key === 'name') this.formName = value;
    else if (key === 'role') this.formRole = value;
    else if (key === 'taxId') this.formTaxId = value;
    else if (key === 'address') this.formAddress = value;
    else if (key === 'phone') this.formPhone = value;
    else if (key === 'bank') this.formBank = value;
    else if (key === 'bankAccount') this.formBankAccount = value;
    else if (key === 'representative') this.formRepresentative = value;
    else if (key === 'contactName') this.formContactName = value;
    else if (key === 'email') this.formEmail = value;
    else if (key === 'contactPhone') this.formContactPhone = value;
    else if (key === 'mailAddress') this.formMailAddress = value;
    else if (key === 'postcode') this.formPostcode = value;
  }
  async recognizeContactText(): Promise<void> {
    if (this.locked || this.busy || this.contactRecognizing || this.editorKind !== 'contact') return;
    const source: string = this.contactTextInput; const scope = app.scope; const generation = this.editorGeneration;
    if (!source.trim() || source.length > 16000) { this.contactTextMessage = '请粘贴1至16000字资料'; return; }
    this.contactRecognizing = true; this.contactTextMessage = '豆包正在识别资料，已有填写内容会保留…';
    try {
      const result = await app.client.recognizeContactText(source);
      if (this.locked || !this.editorVisible || scope !== app.scope || generation !== this.editorGeneration || this.editorKind !== 'contact') return;
      if (source !== this.contactTextInput) { this.contactTextMessage = '资料已变化，未采用旧结果，请重新识别。'; return; }
      if (result['ok'] !== true || !result['fields']) throw new LedgerError('未取得完整资料字段');
      this.parsedContact = result['fields'] as DataRecord;
      const current = this.contactValues(); const conflicts: string[] = []; let count = 0;
      for (const key of CONTACT_TEXT_KEYS) {
        const value = text(this.parsedContact, key); if (!value) continue;
        if (!text(current, key).trim()) { this.setContactValue(key, value); count++; }
        else if (text(current, key) !== value) conflicts.push(key);
      }
      this.contactTextConflicts = conflicts;
      const warnings: string[] = Array.isArray(result['warnings']) ? result['warnings'] as string[] : [];
      this.contactTextMessage = '豆包已填入 ' + count + ' 项空白资料' + (conflicts.length ? '，不同内容可逐项采用。' : '，核对后保存。') + warnings.join('；');
      if (!count && !conflicts.length) this.contactTextMessage += '未找到明确资料，可将多个人或多家公司资料分开识别。';
    } catch (error) { if (scope === app.scope && generation === this.editorGeneration) this.contactTextMessage = '豆包识别未完成，原文已保留：' + (error as Error).message; }
    finally { if (generation === this.editorGeneration) this.contactRecognizing = false; }
  }
  extractContactLocally(): void {
    if (this.locked || this.contactRecognizing) return;
    try {
      this.parsedContact = parseContactText(this.contactTextInput);
      const current = this.contactValues(); const conflicts: string[] = []; let count = 0;
      for (const key of CONTACT_TEXT_KEYS) { const value = text(this.parsedContact, key); if (!value) continue; if (!text(current, key)) { this.setContactValue(key, value); count++; } else if (text(current, key) !== value) conflicts.push(key); }
      this.contactTextConflicts = conflicts; this.contactTextMessage = '离线标题匹配填入 ' + count + ' 项；自然句子可使用上方豆包识别。';
    } catch (error) { this.contactTextMessage = (error as Error).message; }
  }
  adoptContactValue(key: string): void {
    if (this.locked || this.busy || this.editorKind !== 'contact') return;
    const value = text(this.parsedContact, key); if (!value) return;
    this.setContactValue(key, value); this.contactTextConflicts = this.contactTextConflicts.filter((item: string) => item !== key);
  }
  async shareContact(): Promise<void> {
    if (this.locked || this.editorKind !== 'contact') return;
    try { await shareText(getContext(this) as common.UIAbilityContext, contactShareText(this.contactValues()), '柏应 · 补充往来方资料'); }
    catch (_) { this.message = '分享面板未打开或已取消'; }
  }
  async deleteEditor(): Promise<void> {
    if (this.locked || !this.editorVisible || this.busy || this.recognizing || this.isPending(this.editorId) || !this.originalJSON || !this.deleteReason.trim()) return;
    const scope = app.scope; const id = this.editorId; const record = JSON.parse(this.originalJSON) as DataRecord;
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({ title: this.editorKind === 'project' ? '删除这个项目？' : '删除这笔流水？',
        message: '编号：' + (text(record, 'doc') || text(record, 'code')) + '\n删除后云端账套会同步更新，未保存的修改会丢弃。',
        buttons: [{ text: '保留记录', color: $r('app.color.text_secondary') }, { text: '确认删除', color: '#B04B39' }] });
      if (result.index !== 1 || this.locked || !this.editorVisible || id !== this.editorId || scope !== app.scope || this.busy) return;
      this.busy = true;
      this.message = await app.remove(record, this.deleteReason);
      if (scope === app.scope && id === this.editorId) { this.editorVisible = false; if (this.detailId === id) {this.paths.clear();this.detailHistory=[];this.detailId='';this.detailKind='';} }
      await this.reloadView();
    } catch (error) { this.message = (error as Error).message; }
    finally { this.busy = false; }
  }

  async setProjectStatus(next: string): Promise<void> {
    const current = this.currentRecord();
    const id = text(current,'id');
    const scope = app.scope;
    if (this.locked || this.busy || !this.canWriteProject() || !id || this.detailKind !== 'project' || this.isPending(id)) return;
    const previous = projectBucket(current);
    if ((next === '已归档' && previous !== '已完工') ||
        (next === '已完工' && previous === '已完工')) return;
    const action = next === '已归档' ? '归档项目' : previous === '已归档' ? '恢复项目' : '完结项目';
    let started = false;
    try {
      const dialog = await this.getUIContext().getPromptAction().showDialog({
        title:action+'？',
        message:next==='已归档' ? '项目会收进「已归档」，可以从那里恢复。'
          : previous==='已归档' ? '项目会回到「已完工」。' : '项目会移到「已完工」。成本结转日由财务资料单独填写。',
        buttons:[{text:'返回',color:$r('app.color.text_secondary')},{text:action,color:$r('app.color.accent')}]
      });
      if (dialog.index !== 1 || this.locked || this.busy || this.detailId !== id || app.scope !== scope) return;
      this.busy = true;
      started = true;
      const updated = JSON.parse(JSON.stringify(current)) as DataRecord;
      updated['status'] = next;
      updated['statusChangedAt'] = new Date().toISOString();
      this.message = await app.save(updated,JSON.stringify(current));
      await this.reloadView();
    } catch(error) {
      this.message = (error as Error).message;
    } finally {
      if (started && app.scope === scope) this.busy = false;
    }
  }

  projects(): DataRecord[] { return filterProjects(this.references('project'),this.projectQuery,this.projectStatusFilter); }
  currentRecord(): DataRecord { return this.pendingReferences().find((r:DataRecord)=>text(r,'id') === this.detailId && text(r,'kind') === this.detailKind) || {}; }
  recordMoney(record: DataRecord, key: string): string { return formatMoney(Math.round(Number(record[key] || 0)*100)); }
  openRecord(record: DataRecord): void {
    if (this.locked || this.busy || !['project','entry','contact'].includes(text(record,'kind'))) return;
    if(this.detailId && this.detailId !== text(record,'id')) {const previous:DataRecord={'id':this.detailId,'kind':this.detailKind,'section':this.detailSection};this.detailHistory=this.detailHistory.concat([previous]);}
    this.detailScope = app.scope;
    this.detailId = text(record,'id'); this.detailKind = text(record,'kind'); this.detailSection = 0; this.detailCompact = false; this.actionScrollAnchor = 0; this.projectInfoOpen=false; this.linkedContractsOpen = false; this.message = '';if(!this.paths.getAllPathName().length)this.paths.pushPathByName('record','');try{this.detailScroller.scrollEdge(Edge.Top);}catch(_){}
  }
  closeRecord(): void { if(this.busy)return;const previous=this.detailHistory.pop();if(previous){this.detailId=text(previous,'id');this.detailKind=text(previous,'kind');this.detailSection=Number(previous['section'] || 0);}else{this.paths.clear();this.detailHistory=[];this.detailId='';this.detailKind='';}this.message=''; }
  detailTitle(): string { return this.detailKind === 'project' ? '项目详情' : this.detailKind === 'contact' ? '往来方资料' : '流水详情'; }
  detailEntries(): DataRecord[] { return projectActivity(this.list('entry'),this.detailKind,this.detailId); }
  detailContracts(): DataRecord[] { return this.list('contract').filter((r:DataRecord)=>text(r,this.detailKind === 'project' ? 'projectId' : 'contactId') === this.detailId); }
  entrySummary(): string { return entrySummary(this.entries()); }
  prepareDelete(): void { const row = this.currentRecord(); if (!text(row,'id')) return; this.openEditor(this.detailKind,row); this.deleteExpanded = true; this.editorStep = 2; }
  shareCurrent(): void { if (this.detailKind === 'project') this.shareProject(this.currentRecord()); else if (this.detailKind === 'contact') this.shareContactRecord(this.currentRecord()); }
  async shareContactRecord(record: DataRecord): Promise<void> { try { await shareText(getContext(this) as common.UIAbilityContext,contactShareText(record),'柏应 · 往来资料'); } catch (_) {this.message='分享面板未打开或已取消';} }
  previewRecordFile(file: DataRecord): void { const params: AttachmentNavParams = {id:text(file,'id'),name:text(file,'name')};router.pushUrl({url:'pages/AttachmentPreview',params:params}); }
  steps(): string[] { return workspaceSteps(this.editorKind); }
  editorValue(): string { const values: DataRecord = {'kind':this.editorKind,'date':this.formDate,'type':this.formType,'amount':this.formAmount,'contact':this.formContact,'project':this.formProject,'contract':this.formContract,'addon':this.formAddon,'rate':this.formRate,'vat':this.formVat,'invoice':this.formInvoice,'memo':this.formMemo,'deductible':this.formDeductible,'evidence':this.formEvidenceStatus,'name':this.formName,'budget':this.formBudget,'status':this.formStatus,'completion':this.formCompletion,'note':this.formNote,'role':this.formRole,'taxId':this.formTaxId,'address':this.formAddress,'phone':this.formPhone,'bank':this.formBank,'bankAccount':this.formBankAccount,'representative':this.formRepresentative,'mailAddress':this.formMailAddress,'contactName':this.formContactName,'contactPhone':this.formContactPhone,'email':this.formEmail,'postcode':this.formPostcode,'attachments':this.attachments,'sourceText':this.contactTextInput};return JSON.stringify(values); }
  stepProblem(index: number): string {
    if (this.editorKind === 'entry') {
      if (index === 0) {if (!this.formType) return '请先选择实际业务场景';if (!/^\d+(\.\d{1,2})?$/.test(this.formAmount.trim())) return '请填写有效金额，最多两位小数';if (!this.formDate) return '请选择业务日期';}
      if (index === 1) {if (!this.formContact) return '请选择往来方';const type=ENTRY_TYPES.find((r:EntryType)=>r.key === this.formType);if (type && type.project && !this.formProject) return '此业务需要关联项目';}
    } else if (index === 0 && !this.formName.trim()) return this.editorKind === 'project' ? '请填写项目名称' : '请填写往来方名称';
    return '';
  }
  changeEditorStep(next: number): void {
    if (this.busy || this.recognizing || this.contactRecognizing || next < 0 || next > 2) return;
    for(let at=0;at<next;at++){const issue=this.stepProblem(at);if(issue){this.editorProblem=issue;this.editorStep=at;this.scrollEditorTop();return;}}
    this.editorStep=next;this.editorProblem='';this.scrollEditorTop();
  }
  scrollEditorTop(): void { try {this.editorScroller.scrollEdge(Edge.Top);} catch (_) {} }
  openFlowFilters(): void {this.filterGeneration++;this.pendingFlowGroup=this.entryGroupFilter;this.pendingFlowMonth=this.entryMonthFilter;this.flowFiltersVisible=true;}
  applyFlowFilters(): void {this.entryGroupFilter=this.pendingFlowGroup;this.entryMonthFilter=this.pendingFlowMonth;this.limit=60;this.flowFiltersVisible=false;}
  resetFlowFilters(): void {this.pendingFlowGroup='全部业务';this.pendingFlowMonth='';}
  openDraft(draft: Draft): void {if(!['pending','blocked'].includes(draft.state))return;try{const row=JSON.parse(draft.recordJSON) as DataRecord;this.openEditor(text(row,'kind'),row,draft.baseJSON);}catch(_){this.message='草稿内容无法读取，请先同步核对';}}
  async logout(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({
        title: '退出当前账号？',
        message: this.drafts.length ? '本机还有草稿，重新登录同一工作台和原账号即可继续查看。' : '退出后可以登录原账号或切换工作台。',
        buttons: [{ text: '保留登录', color: $r('app.color.accent') }, { text: '退出账号', color: $r('app.color.text_secondary') }]
      });
      if (result.index === 1) {
        this.message = await app.logout();
        this.workspaceAddress = app.workspaceOrigin;
      }
    } catch (error) {
      this.message = (error as Error).message;
    } finally {
      this.busy = false;
    }
  }
  @Builder
  contactTools() {
    Column() {
      Row({space:12}) {
        Column({space:5}) {Text('收到资料，直接识别').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%');Text('粘贴聊天、开票或收款资料，再核对结果').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')}.layoutWeight(1)
        Button(this.toolsExpanded ? '收起' : '粘贴识别').height(44).fontSize(13).backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent')).onClick(()=>{this.toolsExpanded=!this.toolsExpanded;})
      }.width('100%')
      if(this.toolsExpanded) {
        FormNote({label:'粘贴收到的资料',maxLength:16000,value:this.contactTextInput,placeholder:'例如：这位是客户，开票名称…开户银行…',onValueChange:(value:string)=>{this.contactTextInput=value;}})
        Button(this.contactRecognizing ? '豆包正在识别…' : '豆包识别并填入空项').height(48).width('100%').fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).enabled(!this.busy && !this.contactRecognizing && !!this.contactTextInput.trim()).onClick(()=>{this.recognizeContactText();})
        Row() {Text('已有填写会保留，冲突项可逐项采用。').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).layoutWeight(1);Button('离线匹配').height(44).fontSize(12).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).enabled(!this.contactRecognizing).onClick(()=>{this.extractContactLocally();})}.width('100%').margin({top:8})
        Text('识别会使用已连接的豆包模型，请核对税号与账号。').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
      }
      if(this.contactTextMessage){Text(this.contactTextMessage).fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%').margin({top:12})}
      ForEach(this.contactTextConflicts,(key:string)=>{Row({space:12}){Text(CONTACT_TEXT_LABELS[key]+'：'+text(this.parsedContact,key)).fontSize(14).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1);Button('采用').height(44).fontSize(13).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.adoptContactValue(key);})}.width('100%').padding(12).backgroundColor($r('app.color.input_surface')).borderRadius(12).margin({top:10})},(key:string)=>key+':'+text(this.parsedContact,key))
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:20})
  }
  @Builder
  formSection(title: string, note: string) {LedgerHeading({title:title,subtitle:note})}
  @Builder
  status() {
    if(this.message && !this.message.startsWith('已读取云端账套')) {Row({space:10}){Text(this.message).fontSize(14).lineHeight(22).fontColor($r('app.color.text_primary')).layoutWeight(1);Button(){SymbolGlyph($r('sys.symbol.xmark')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')}.width(44).height(44).backgroundColor(Color.Transparent).onClick(()=>{this.message='';}).accessibilityText('关闭提示')}.width('100%').padding({left:14,right:4,top:8,bottom:8}).backgroundColor($r('app.color.accent_container')).borderRadius(14).margin({bottom:16})}
  }
  @Builder
  empty(content: string) {LedgerEmpty({title:'这里还没有内容',subtitle:content})}
  @Builder
  signInHeader() {
    Row() {
      Text('登录').fontSize(20).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, signIn: true })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 20, right: 16 })
  }

  @Builder
  productLinks() {
    Row() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text('关于柏应').fontSize(15).fontColor($r('app.color.accent')).textAlign(TextAlign.Center)
      }.layoutWeight(1).constraintSize({ minHeight: 48 }).accessibilityText('关于柏应')
        .onClick(() => { router.pushUrl({ url: 'pages/ProductInfo' }); })
      Divider().vertical(true).height(16).color($r('app.color.contract_line'))
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Text('隐私政策').fontSize(15).fontColor($r('app.color.accent')).textAlign(TextAlign.Center)
      }.layoutWeight(1).constraintSize({ minHeight: 48 }).accessibilityText('隐私政策')
        .onClick(() => { router.pushUrl({ url: 'pages/ProductInfo', params: { privacy: true } }); })
    }.width('100%').constraintSize({ maxWidth: 420 }).margin({ top: 12 })
  }

  @Builder
  loginView() {
    Scroll(this.loginScroller) {
      Column() {
        LaunchMark({ edgeVp: 60, motionEnabled: this.ready && !this.reducedMotion }).margin({ top: 20, bottom: 14 })
        Text($r('app.string.app_name')).fontSize(28).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).margin({ bottom: 10 })
        Text('连接你自己的服务器').fontSize(15).fontColor($r('app.color.text_secondary'))
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 6 }) {
            Text('首次使用？查看自建部署教程').fontSize(14).fontColor($r('app.color.accent'))
            SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(13).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          }
        }.constraintSize({ minHeight: 46 }).margin({ bottom: 10 })
          .enabled(!this.busy).accessibilityText('还没有服务器？在应用内查看柏应部署教程')
          .onClick(() => { router.pushUrl({ url: 'pages/SetupGuide' }); })
        this.status()
        Column() {
          FormField({ label: '工作台地址', value: this.workspaceAddress, placeholder: 'https://工作室域名',
            onValueChange: (value: string) => { this.workspaceAddress = value; } })
          FormField({ label: '工作室账号', value: this.username, placeholder: '输入工作室账号',
            onValueChange: (value: string) => { this.username = value; } })
          FormField({ label: '密码', value: this.password, placeholder: '输入密码', inputType: InputType.Password,
            onValueChange: (value: string) => { this.password = value; } })
          Button(this.busy ? '正在连接…' : '登录工作台').constraintSize({ minHeight: 50 }).width('100%')
            .fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .enabled(!!this.workspaceAddress.trim() && !!this.username.trim() && !!this.password)
            .onClick(() => { this.login(); })
        }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
          .enabled(this.ready && !this.busy)
        if (this.canUnlockWorkspace()) {
          Button(this.biometric ? '用指纹或面容解锁' : '恢复上次登录').width('100%')
            .constraintSize({ minHeight: 48 }).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
            .enabled(this.ready && !this.busy).onClick(() => { this.unlock(); })
        }
        this.productLinks()
      }.width('100%').constraintSize({ maxWidth: 480 }).padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT, bottom: this.safeBottom + 28 })
    }.width('100%').height('100%').align(Alignment.Top)
  }
  @Builder
  entryRow(record: DataRecord) {
    Button() {
      Column({ space: 12 }) {
        Row({ space: 10 }) {
          Text(this.typeTitle(text(record, 'type'))).fontSize(17).lineHeight(26).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).layoutWeight(1).maxLines(2).textAlign(TextAlign.Start)
          Text(text(record, 'date')).fontSize(12).fontColor($r('app.color.text_secondary'))
        }.width('100%').alignItems(VerticalAlign.Top)
        Row() {
          Column({ space: 6 }) {
            Text('¥ ' + this.recordMoney(record, 'amount')).maxLines(1).minFontSize('12vp').maxFontSize(23)
              .heightAdaptivePolicy(TextHeightAdaptivePolicy.MIN_FONT_SIZE_FIRST)
              .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
            Text(this.label(text(record, 'contactId'))).fontSize(13).lineHeight(21)
              .fontColor($r('app.color.text_secondary')).maxLines(2)
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          ForEach(recordArray(record, 'attachments').slice(0, 1), (file: DataRecord) => {
            AttachmentThumbnail({fileId:text(file,'id'),fileName:text(file,'name'),compact:true})
          }, (file: DataRecord) => text(file, 'id'))
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(18).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
        Text(this.label(text(record, 'projectId')) + ' · ' + (text(record, 'evidence') || '待补凭证'))
          .fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%').maxLines(1)
          .textAlign(TextAlign.Start)
      }.width('100%').alignItems(HorizontalAlign.Start)
    }.type(ButtonType.Normal).width('100%').padding(20)
      .backgroundColor($r('app.color.surface')).borderRadius(20)
      .margin({ bottom: 14 }).enabled(!this.busy).onClick(() => { this.openRecord(record); })
      .accessibilityText(this.typeTitle(text(record, 'type')) + '，查看流水详情')
  }
  @Builder
  ProjectContractSummary(amounts: ProjectContractAmounts | undefined) {
    Column({ space: 4 }) {
      Text(this.projectContractCaption(amounts)).fontSize(12).fontColor($r('app.color.text_secondary'))
      Text(this.projectContractValue(amounts)).maxLines(1).minFontSize('12vp').maxFontSize(23)
        .heightAdaptivePolicy(TextHeightAdaptivePolicy.MIN_FONT_SIZE_FIRST)
        .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
  }
  @Builder
  projectCard(record: DataRecord) {
    Column() {
      Button() {
        Column({ space: 14 }) {
          Row({ space: 10 }) {
            Text(text(record, 'name')).fontSize(18).lineHeight(27).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.text_primary')).maxLines(2).layoutWeight(1).textAlign(TextAlign.Start)
            Text(this.isPending(text(record, 'id')) ? '待同步' : projectBucket(record) === '进行中' ?
              projectStage(text(record, 'id'), this.records) : projectBucket(record))
              .fontSize(12).fontColor($r('app.color.accent')).padding({ left: 9, right: 9, top: 5, bottom: 5 })
              .borderRadius(9).backgroundColor($r('app.color.accent_container'))
          }.width('100%').alignItems(VerticalAlign.Top)
          Text((text(record, 'code') || '编号待分配') + ' · ' + this.label(text(record, 'contactId')))
            .fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%').maxLines(2).textAlign(TextAlign.Start)
          Row({ space: 12 }) {
            this.ProjectContractSummary(addonContractAmounts(this.records, text(record, 'id')))
            SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(18).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
          }.width('100%')
          Text('制作预算 ' + this.projectBudgetValue(record)).fontSize(12).lineHeight(20)
            .fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
        }.width('100%')
      }.type(ButtonType.Normal).width('100%').padding(20).backgroundColor(Color.Transparent).borderRadius(20)
        .enabled(!this.busy).onClick(() => { this.openRecord(record); })
        .accessibilityText(text(record, 'name') + '，查看项目详情')
      if (this.canUseAiTasks() && this.permissions.includes('sales.read') &&
        !this.isPending(text(record, 'id')) && projectBucket(record) !== '已归档') {
        Row() {
          Button() {
            Row({ space: 6 }) {
              SymbolGlyph($r('sys.symbol.star_fill')).fontSize(15).fontColor([$r('app.color.home_star')]).accessibilityLevel('no')
              Text(this.assessmentPending(text(record, 'id')) ? '正在评估…' : '重新评估')
                .fontSize(14).fontColor($r('app.color.accent'))
            }
          }.constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent).padding({ left: 12, right: 12 })
            .accessibilityText(this.assessmentPending(text(record, 'id')) ? '正在评估…' : '重新评估该项目')
            .enabled(!this.busy && !this.startingAssessment && !this.assessmentPending(text(record, 'id')))
            .onClick(() => { this.reassess(text(record, 'id')); })
        }.width('100%').justifyContent(FlexAlign.End).padding({ right: 8, bottom: 4 })
      }
    }.width('100%').backgroundColor($r('app.color.surface'))
      .borderRadius(20).margin({ bottom: 14 })
  }
  recentEntries(): DataRecord[] {
    return this.list('entry').slice().sort((a: DataRecord, b: DataRecord) => text(b, 'date').localeCompare(text(a, 'date'))).slice(0, 4);
  }
  private cashSize(): number {
    return homeCashSize(this.homeInnerWidth, this.homeFontScale, this.displayedMetric('customerReceived'),
      this.displayedMetric('supplierPaid'));
  }

  private stackMetrics(): boolean {
    return stackHomeMetrics(this.homeInnerWidth, this.homeFontScale, [this.displayedMetric('receivable'),
      this.displayedMetric('revenue'), this.displayedMetric('grossProfit'), this.displayedMetric('bank')]);
  }

  private moneyColor(key: string): ResourceColor {
    if (this.displayedMetric(key) === '—') {
      return $r('app.color.text_secondary');
    }
    if (key === 'customerReceived') {
      return $r('app.color.home_receipt');
    }
    return key === 'supplierPaid' ? $r('app.color.home_payment') : $r('app.color.text_primary');
  }

  @Builder
  moneyLine(key: string, primary: boolean) {
    if (homeMoneyWidth(this.displayedMetric(key), (primary ? 20 : 15) * this.homeFontScale) > this.homeInnerWidth) {
      Scroll() {
        Text(this.displayedMetric(key)).maxLines(1).fontSize(primary ? this.cashSize() : 17)
          .fontColor(this.moneyColor(key)).fontWeight(primary ? FontWeight.Bold : FontWeight.Medium)
      }.width('100%').align(Alignment.Start).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto)
        .accessibilityText(this.displayedMetric(key))
    } else {
      Text(this.displayedMetric(key)).width('100%').maxLines(1).minFontSize(primary ? 19 : 14).maxFontSize(primary ? this.cashSize() : 17)
        .heightAdaptivePolicy(TextHeightAdaptivePolicy.MIN_FONT_SIZE_FIRST)
        .fontWeight(primary ? FontWeight.Bold : FontWeight.Medium).fontColor(this.moneyColor(key))
        .textAlign(TextAlign.Start)
    }
  }

  @Builder
  cashLabel(receipt: boolean) {
    Row({ space: 6 }) {
      SymbolGlyph(receipt ? $r('sys.symbol.arrow_down') : $r('sys.symbol.arrow_up')).fontSize(16)
        .fontColor([receipt ? $r('app.color.home_receipt') : $r('app.color.home_payment')])
        .rotate({ angle: 45 }).accessibilityLevel('no')
      Text(receipt ? '本月客户实收' : '本月供应商实付').fontSize(14).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_secondary')).flexShrink(1)
    }
  }

  @Builder
  cashRow(key: string) {
    Column({ space: 8 }) {
      this.cashLabel(key === 'customerReceived')
      this.moneyLine(key, true)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  metric(label: string, key: string) {
    Column({ space: 7 }) {
      Text(label).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
      this.moneyLine(key, false)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  metricPair(leftLabel: string, left: string, rightLabel: string, right: string) {
    if (this.stackMetrics()) {
      this.metric(leftLabel, left)
      this.metric(rightLabel, right)
    } else {
      Row({ space: 20 }) {
        Column() { this.metric(leftLabel, left) }.layoutWeight(1)
        Column() { this.metric(rightLabel, right) }.layoutWeight(1)
      }.width('100%').alignItems(VerticalAlign.Top)
    }
  }

  @Builder
  homeFinancePanel() {
    Column({ space: 22 }) {
      Row({ space: 8 }) {
        Row() {
          Text('经营情况').maxLines(1).minFontSize('14vp').maxFontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
            .flexShrink(1)
          Button() {
            SymbolGlyph(this.maskHome() ? $r('sys.symbol.eye_slash') : $r('sys.symbol.eye'))
              .fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
          }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).flexShrink(0)
            .enabled(this.moneyReady && !this.savingMoneyChoice)
            .accessibilityText(this.maskHome() ? '显示首页金额' : '隐藏首页金额')
            .onClick(() => { this.toggleMoney(); })
        }.layoutWeight(1).justifyContent(FlexAlign.Start)
        Button({ type: ButtonType.Normal }) {
          Row({ space: 6 }) {
            SymbolGlyph($r('sys.symbol.calendar')).fontSize(16).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
            Text(this.homeMonth).maxLines(1).minFontSize('12vp').maxFontSize(14).fontColor($r('app.color.accent'))
              .constraintSize({ maxWidth: 84 })
          }
        }.constraintSize({ minHeight: 44 }).padding({ left: 6, right: 0 }).backgroundColor(Color.Transparent)
          .accessibilityText('核算月份 ' + this.homeMonth).onClick(() => { this.selectDate('homeMonth'); })
      }.width('100%')
      this.cashRow('customerReceived')
      this.cashRow('supplierPaid')
      if (this.homeHasMonth() && (this.displayedMetric('customerReceived') === '—' || this.displayedMetric('supplierPaid') === '—')) {
        Text('工作台未提供完整的实收实付，请核对服务版本。').fontSize(13).lineHeight(20)
          .fontColor($r('app.color.text_secondary')).width('100%')
      }
      Divider().color($r('app.color.contract_line'))
      this.metricPair('期末应收', 'receivable', '本月确认收入', 'revenue')
      this.metricPair('本月项目毛利', 'grossProfit', '期末银行账面', 'bank')
      this.homeStatusRow('finance')
    }.width('100%').padding({ left: 20, right: 20, top: 14, bottom: 24 }).borderRadius(24)
      .linearGradient({ angle: 135, colors: [[$r('app.color.home_receipt_surface'), 0], [$r('app.color.surface'), 0.46],
        [$r('app.color.surface'), 0.74], [$r('app.color.home_payment_surface'), 1]] })
      .margin({ bottom: 14 }).onAreaChange((_previous: Area, area: Area) => {
        const width = Number(area.width);
        if (Number.isFinite(width) && width > 40) {
          this.homeInnerWidth = width - 40;
        }
        const ui = this.getUIContext();
        this.homeFontScale = Math.max(1, ui.px2vp(ui.fp2px(16)) / 16);
      })
  }

  private ongoingProjects(): DataRecord[] {
    return this.references('project').filter((record: DataRecord) => projectBucket(record) === '进行中').slice(0, 3);
  }

  @Builder
  overviewHeading(label: string, target: number, action: string) {
    Row({ space: 8 }) {
      Text(label).fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
      Button({ type: ButtonType.Normal }) {
        Row({ space: 4 }) {
          Text(action).fontSize(13).fontColor($r('app.color.accent'))
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(12).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
        }
      }.constraintSize({ minHeight: 44 }).padding({ left: 8, right: 2 })
        .backgroundColor(Color.Transparent).accessibilityText(action).onClick(() => { this.tab = target; })
    }.width('100%').margin({ top: 14, bottom: 8 })
  }

  @Builder
  overviewProject(record: DataRecord) {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 8 }) {
        Row({ space: 10 }) {
          Text(homeText(text(record, 'name'), this.maskHome())).fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start).maxLines(2)
          Text(this.isPending(text(record, 'id')) ? '待同步' : projectStage(text(record, 'id'), this.records))
            .fontSize(12).fontColor($r('app.color.accent')).maxLines(1).constraintSize({ maxWidth: '36%' })
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14)
            .fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
        Text(homeText((text(record, 'code') || '编号待分配') + ' · ' + this.label(text(record, 'contactId')), this.maskHome()))
          .fontSize(13).fontColor($r('app.color.text_secondary')).width('100%').maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).textAlign(TextAlign.Start)
        if (this.canReadFinance()) {
          Row({ space: 12 }) {
            Text(this.projectContractCaption(addonContractAmounts(this.records, text(record, 'id'))))
              .fontSize(12).fontColor($r('app.color.text_secondary')).layoutWeight(1).textAlign(TextAlign.Start)
            Text(this.maskHome() ? HIDDEN_AMOUNT : this.projectContractValue(addonContractAmounts(this.records, text(record, 'id'))))
              .maxLines(1).minFontSize('12vp').maxFontSize(18).fontWeight(FontWeight.Medium)
              .constraintSize({ maxWidth: '64%' }).fontColor($r('app.color.text_primary')).textAlign(TextAlign.End)
          }.width('100%').margin({ top: 4 })
          Text('制作预算 ' + (this.maskHome() ? HIDDEN_AMOUNT : this.projectBudgetValue(record)))
            .fontSize(12).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
        }
      }.alignItems(HorizontalAlign.Start).width('100%')
    }.width('100%').padding({ top: 17, bottom: 17, left: 18, right: 18 }).backgroundColor(Color.Transparent)
      .enabled(!this.busy).onClick(() => { this.openRecord(record); })
      .accessibilityText(homeText(text(record, 'name'), this.maskHome()) + '，查看项目详情')
  }

  @Builder
  overviewEntry(record: DataRecord) {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 7 }) {
        Row({ space: 10 }) {
          Text(this.typeTitle(text(record, 'type'))).fontSize(15).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).textAlign(TextAlign.Start).layoutWeight(1)
          Text(this.maskHome() ? HIDDEN_AMOUNT : '¥ ' + this.recordMoney(record, 'amount'))
            .maxLines(1).minFontSize('12vp').maxFontSize(17).fontWeight(FontWeight.Medium)
            .constraintSize({ maxWidth: '62%' }).fontColor($r('app.color.text_primary')).textAlign(TextAlign.End)
        }.width('100%')
        Row({ space: 8 }) {
          Text(homeText(this.label(text(record, 'projectId')) + ' · ' + this.label(text(record, 'contactId')), this.maskHome()))
            .fontSize(12).fontColor($r('app.color.text_secondary')).layoutWeight(1).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis }).textAlign(TextAlign.Start)
          Text(text(record, 'date')).fontSize(12).fontColor($r('app.color.text_secondary'))
        }.width('100%')
      }.width('100%')
    }.width('100%').padding({ top: 16, bottom: 16, left: 18, right: 18 }).backgroundColor(Color.Transparent)
      .enabled(!this.busy).onClick(() => { this.openRecord(record); })
      .accessibilityText(this.typeTitle(text(record, 'type')) + '，查看流水详情')
  }

  @Builder
  overview() {
    if (this.leadShareHint) {
      Column() {
        LedgerMenuRow({ title: this.leadShareHint, subtitle: this.canCreateLead() ? '核对并导入线索 · 仅在本机暂存' : '请切换到可登记线索的工作室',
          leadingIcon: $r('sys.symbol.doc_text'),
          onChoose: () => { if (this.canCreateLead() && !this.busy) this.openCommerce('leads', true); } })
      }.width('100%').borderRadius(18).clip(true).margin({ bottom: 12 })
    }
    TodayAssistant({ active: this.tab === 0, masked: this.maskHome(), refreshKey: this.taxEpoch })
    if (this.canReadFinance()) {
      this.homeFinancePanel()
    }
    if (this.canCreateLead()) {
      Button() {
        Row({ space: 8 }) {
          SymbolGlyph($r('sys.symbol.plus')).fontSize(18).fontColor([$r('app.color.contract_on_action')]).accessibilityLevel('no')
          Text('记线索').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.contract_on_action'))
        }
      }.width('100%').constraintSize({ minHeight: 52 }).backgroundColor($r('app.color.contract_action'))
        .accessibilityText('记线索').enabled(!this.busy).onClick(() => { this.openCommerce('leads', true); }).margin({ bottom: 26 })
    }
    if (this.canUseCollaboration() && this.permissions.includes('project.read')) {
      WorkspaceCalendar({ compact: true, masked: this.maskHome(), active: this.tab === 0,
        onOpen: (day: string) => { this.showCalendar(day); },
        onTax: (eventId: string) => { this.openTax(eventId); },
        onOrders: () => { this.openNetwork(); }, onProject: (projectId: string) => { this.openProjectLifecycle(projectId); } })
    }
    this.todoCard()
    if (this.canReadFinance()) {
      TaxSummary({ active: this.tab === 0, masked: this.maskHome(), refreshKey: this.taxEpoch, onOpen: () => { this.openTax(); } })
    }
    if (this.permissions.includes('project.read') || this.canReadFinance()) {
      this.overviewHeading('进行中的项目', 1, '查看全部')
      if (this.ongoingProjects().length) {
        Column() {
          ForEach(this.ongoingProjects(), (record: DataRecord, index: number) => {
            if (index > 0) {
              Divider().color($r('app.color.contract_line')).width('calc(100% - 36vp)')
            }
            this.overviewProject(record)
          }, (record: DataRecord, index: number) => String(index) + ':' + JSON.stringify(record) + ':' + String(this.maskHome()))
        }.width('100%').borderRadius(22).backgroundColor($r('app.color.surface')).clip(true).margin({ bottom: 14 })
      } else {
        LedgerEmpty({ title: '暂时没有进行中的项目' })
      }
    }
    if (this.canWriteFinance()) {
      Row({ space: 12 }) {
        Button('记一笔').height(48).layoutWeight(1).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
          .onClick(() => { this.openEditor('entry'); })
        Button('识别发票').height(48).layoutWeight(1).fontColor($r('app.color.accent')).backgroundColor($r('app.color.surface'))
          .onClick(() => { this.showReceiptSources(); })
      }.width('100%').margin({ top: 8 })
    }
    if (this.canReadFinance() && this.recentEntries().length > 0) {
      this.overviewHeading('最近的业务', 3, '全部流水')
      Column() {
        ForEach(this.recentEntries(), (record: DataRecord, index: number) => {
          if (index > 0) {
            Divider().color($r('app.color.contract_line')).width('calc(100% - 36vp)')
          }
          this.overviewEntry(record)
        }, (record: DataRecord, index: number) => String(index) + ':' + JSON.stringify(record) + ':' + String(this.maskHome()))
      }.width('100%').borderRadius(22).backgroundColor($r('app.color.surface')).clip(true)
    }
  }
  @Builder
  homeStatusRow(source: HomeSource) {
    if (this.homeSourceNote(source)) {
      Row({ space: 6 }) {
        Text(this.homeSourceNote(source)).fontSize(13).lineHeight(20).layoutWeight(1)
          .fontColor($r('app.color.text_secondary')).textAlign(TextAlign.Start)
        if (homeCanRetry(this.homeStatus(source))) {
          Button('重试').height(44).fontSize(13).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
            .enabled(!this.homeLoading).accessibilityText(source === 'finance' ? '重试读取经营情况' :
              source === 'crm' ? '重试读取商务待办' : '重试读取协作待办').onClick(() => { this.refreshHome(true, source); })
        }
      }.width('100%')
    }
  }
  @Builder
  todoCard() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text(this.homeTodoTitle()).fontSize(19).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).layoutWeight(1)
      }.width('100%')
      Scroll() {
        Row({ space: 8 }) {
          ForEach(this.todoFilters(), (filter: string) => {
            Button(filter).height(44).fontSize(13).padding({ left: 10, right: 10 })
              .fontColor(this.homeFilter === filter ? $r('app.color.accent') : $r('app.color.text_secondary'))
              .backgroundColor(this.homeFilter === filter ? $r('app.color.accent_container') : Color.Transparent)
              .onClick(() => { this.homeFilter = filter; this.showAllTodos = false; })
          }, (filter: string) => filter)
        }
      }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
      if (this.permissions.includes('sales.read') && (this.homeFilter === '商务' ||
          (this.homeFilter === '全部' && !['idle', 'loading'].includes(this.homeCrmState)))) {
        this.homeStatusRow('crm')
      }
      if (this.canUseCollaboration() && (this.homeFilter === '协作' ||
          (this.homeFilter === '全部' && !['idle', 'loading', 'disconnected'].includes(this.homeNetworkState)))) {
        this.homeStatusRow('network')
      }
      if (!this.filteredTodos().length && this.emptyTodoLabel()) {
        Text(this.emptyTodoLabel())
          .fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%').padding({ bottom: 8 })
      }
      ForEach(this.filteredTodos().slice(0, this.showAllTodos ? this.filteredTodos().length : 5), (row: HomeTodo) => {
        Button() {
          Row({ space: 10 }) {
            Text(row.category).fontSize(12).lineHeight(20).padding({ top: 3, bottom: 3, left: 7, right: 7 }).borderRadius(8)
              .fontColor(row.category === '协作' ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
              .backgroundColor(row.category === '协作' ? $r('app.color.contract_danger_surface') : $r('app.color.input_surface'))
            Column({ space: 4 }) {
              Text(homeText(row.title, this.maskHome())).fontSize(15).lineHeight(22).fontWeight(FontWeight.Medium).maxLines(2)
                .fontColor($r('app.color.text_primary')).width('100%').textAlign(TextAlign.Start)
              Text(row.destination === 'receivable' && this.maskHome() ? '应收余额 ' + HIDDEN_AMOUNT : homeText(row.detail, this.maskHome())).fontSize(12).lineHeight(19).fontColor($r('app.color.text_secondary'))
                .width('100%').textAlign(TextAlign.Start).maxLines(2)
            }.layoutWeight(1)
            if (row.day) {
              Text(row.day === localDate() ? '今天' : row.day.slice(5)).fontSize(12)
                .fontColor(row.day < localDate() ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
            }
            SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
          }.width('100%')
        }.type(ButtonType.Normal).width('100%').constraintSize({ minHeight: 56 }).padding({ top: 8, bottom: 8, left: 6, right: 6 })
          .backgroundColor(Color.Transparent).onClick(() => { this.openTodo(row); })
      }, (row: HomeTodo) => row.category + ':' + row.id + ':' + String(this.maskHome()) +
        (row.destination === 'tax' ? ':' + row.day + ':' + row.detail : ''))
      if (!this.showAllTodos && this.filteredTodos().length > 5) {
        Button('查看剩余 ' + (this.filteredTodos().length - 5) + ' 项').width('100%').height(44)
          .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(() => { this.showAllTodos = true; })
      }
      Divider().color($r('app.color.contract_line')).margin({ top: 6 })
    }.width('100%').margin({ top: 14, bottom: 16 })
  }
  @Builder
  projectsView() {
    Search({ value: this.projectQuery, placeholder: '搜索项目名称或编号' })
      .width('100%').height(48).textFont({ size: 15 }).fontColor($r('app.color.text_primary'))
      .placeholderColor($r('app.color.text_secondary')).backgroundColor($r('app.color.surface'))
      .border({ width: 1, color: $r('app.color.contract_line'), radius: 24 })
      .onChange((value: string) => { this.projectQuery = value; this.projectLimit = 60; })
      .margin({ bottom: 16 })
    Row() {
      ForEach(['全部项目', '进行中', '已完工', '已归档'], (value: string) => {
        Button({ type: ButtonType.Normal }) {
          Column({ space: 8 }) {
            Text(value === '全部项目' ? '全部' : value).width('100%').textAlign(TextAlign.Center)
              .maxLines(1).minFontSize('13vp').maxFontSize(16)
              .fontWeight(this.projectStatusFilter === value ? FontWeight.Medium : FontWeight.Regular)
              .fontColor(this.projectStatusFilter === value ? $r('app.color.accent') : $r('app.color.text_secondary'))
            Row().width(24).height(3).borderRadius(2)
              .backgroundColor(this.projectStatusFilter === value ? $r('app.color.accent') : Color.Transparent).accessibilityLevel('no')
          }.width('100%').alignItems(HorizontalAlign.Center)
        }.layoutWeight(1).constraintSize({ minHeight: 48 }).padding({ top: 10, bottom: 5, left: 0, right: 0 })
          .backgroundColor(Color.Transparent).accessibilityText(value).accessibilitySelected(this.projectStatusFilter === value)
          .onClick(() => { this.projectStatusFilter = value; this.projectLimit = 60; })
      }, (value: string) => value)
    }.width('100%')
    Divider().color($r('app.color.contract_line')).margin({ bottom: 20 })
    ForEach(this.projects().slice(0,this.projectLimit),(r:DataRecord)=>{this.projectCard(r)},(r:DataRecord)=>text(r,'id')+':'+JSON.stringify(r))
    if (!this.projects().length) {
      LedgerEmpty({ title: this.projectQuery ? '没有找到匹配项目' : '暂无项目',
        subtitle: this.projectQuery ? '试试项目名称或 P 编号。' :
          this.canWriteProject() ? '点右下角的加号新建项目。' : '可尝试切换状态或核对账号权限。' })
    }
    if(this.projects().length > this.projectLimit){Button('加载更多项目').height(44).width('100%').fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.projectLimit+=60;})}
  }
  @Builder
  flowFilterSheet() {
    Scroll(){Column(){Row() { LedgerHeading({title:'筛选流水',subtitle:'选好条件后显示结果'}).layoutWeight(1); PageGuide({ topic: 'entries' }) }.width('100%');Text('业务分类').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Select(this.entryGroups()).value(this.pendingFlowGroup).width('100%').height(52).font({size:16}).onSelect((index:number)=>{this.pendingFlowGroup=this.entryGroups()[index].value as string;}).margin({bottom:24});FormDate({label:'业务月份',value:this.pendingFlowMonth,monthOnly:true,optional:true,onPick:()=>{this.selectDate('filterMonth');},onClear:()=>{this.pendingFlowMonth='';}});Row({space:12}){Button('重置').height(48).width(90).fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface')).onClick(()=>{this.resetFlowFilters();});Button('显示结果').height(48).layoutWeight(1).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.applyFlowFilters();})}.width('100%')}.width('100%').padding({left:24,right:24,bottom:32}).backgroundColor($r('app.color.canvas'))}.width('100%').height('100%').align(Alignment.Top)
  }
  @Builder
  entriesView() {
    Row({ space: 8 }) {
      Text(this.caseMode ? '按业务跟进收款、开票与报销' : this.entrySummary()).fontSize(14).lineHeight(22)
        .fontColor($r('app.color.text_secondary')).layoutWeight(1)
      if (this.canWriteFinance()) {
        Button('识别发票').height(44).fontSize(14).fontColor($r('app.color.accent'))
          .backgroundColor($r('app.color.accent_container')).onClick(() => { this.showReceiptSources(); })
      }
    }.width('100%').margin({ bottom: 16 })
    Column(){
      LedgerMenuRow({title:'项目报销单',subtitle:'员工垫付与整单还款',onChoose:()=>{this.openReimbursements();}})
      Divider().color($r('app.color.contract_line'))
      LedgerMenuRow({title:'外部报销',subtitle:'发送填写链接，核对外部提交',onChoose:()=>{this.openExternal();}})
    }.width('100%').borderRadius(16).clip(true).margin({bottom:14})
    Row({space:8}){
      Button('按业务').height(44).layoutWeight(1).fontColor(this.caseMode?$r('app.color.accent'):$r('app.color.text_secondary')).backgroundColor(this.caseMode?$r('app.color.accent_container'):Color.Transparent).onClick(()=>{this.caseMode=true;})
      Button('原始流水').height(44).layoutWeight(1).fontColor(!this.caseMode?$r('app.color.accent'):$r('app.color.text_secondary')).backgroundColor(!this.caseMode?$r('app.color.accent_container'):Color.Transparent).onClick(()=>{this.caseMode=false;})
    }.width('100%').margin({bottom:14})
    if(this.caseMode){this.businessList('')}else{
    Row({space:12}){Search({value:this.query,placeholder:'搜索项目、往来方或发票号'}).height(48).textFont({size:15}).backgroundColor($r('app.color.input_surface')).borderRadius(14).layoutWeight(1).onChange((value:string)=>{this.query=value;this.limit=60;});Button(){SymbolGlyph($r('sys.symbol.funnel')).fontSize(22).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')}.width(48).height(48).backgroundColor(this.entryGroupFilter !== '全部业务' || this.entryMonthFilter ? $r('app.color.accent_container') : $r('app.color.surface')).onClick(()=>{this.openFlowFilters();}).accessibilityText('筛选流水分类和月份').bindSheet($$this.flowFiltersVisible,this.flowFilterSheet,{height:SheetSize.MEDIUM,showClose:true,backgroundColor:$r('app.color.canvas')})}.width('100%').margin({bottom:12})
    Row(){Button(this.entryMonthFilter || '全部月份').height(44).fontSize(13).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.selectDate('month');});Text(this.entryGroupFilter).fontSize(12).fontColor($r('app.color.text_secondary')).layoutWeight(1).textAlign(TextAlign.End);if(this.entryMonthFilter || this.entryGroupFilter !== '全部业务'){Button('清除').height(44).fontSize(13).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.entryMonthFilter='';this.entryGroupFilter='全部业务';this.limit=60;})}}.width('100%').margin({bottom:12})
    ForEach(this.entries().slice(0,this.limit),(r:DataRecord)=>{this.entryRow(r)},(r:DataRecord)=>text(r,'id')+':'+JSON.stringify(r))
    if(!this.entries().length){LedgerEmpty({title:'没有匹配的业务',subtitle:'调整月份、业务分类，或换个关键词试试。'})}
    if(this.entries().length > this.limit){Button('加载更多流水').height(44).width('100%').fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.limit+=60;})}
    }
  }
  @Builder
  settingsMenu() {Menu(){MenuItem({content:'刷新云端账套'}).onClick(()=>{this.refresh();});MenuItem({content:'退出当前账号'}).onClick(()=>{this.logout();})}}
  @Builder
  draftMenu(draft: Draft) {Menu(){MenuItem({content:'删除本机草稿'}).enabled(draft.state !== 'uncertain').onClick(()=>{this.confirmRemoveDraft(draft);})}}
  @Builder
  meShortcut(title: string, icon: Resource, action: () => void) {
    Button() {
      Column({ space: 9 }) {
        SymbolGlyph(icon).fontSize(24).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
        Text(title).fontSize(15).lineHeight(23).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          .width('100%').textAlign(TextAlign.Start)
      }.alignItems(HorizontalAlign.Start).width('100%')
    }.type(ButtonType.Normal).layoutWeight(1).constraintSize({ minHeight: 84 }).padding(14)
      .backgroundColor($r('app.color.surface')).borderRadius(16).onClick(action).accessibilityText(title)
  }
  @Builder
  meView() {
    if (this.meSection) {
      if (this.meSection === 'contacts') {
        this.contactsView()
      } else if (this.meSection === 'sync') {
        this.draftSettings()
      } else if (this.meSection === 'security') {
        this.securitySettings()
      } else if (this.meSection === 'finance') {
        this.financeSettings()
      } else {
        this.workspaceSettings()
      }
    } else {
      Row({ space: 14 }) {
        SymbolGlyph($r('sys.symbol.person_crop_circle_fill_1')).fontSize(30).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
        Column({ space: 5 }) {
          Text(app.client.session.username).fontSize(18).lineHeight(26).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).width('100%')
          Text(app.workspaceOrigin).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary'))
            .width('100%').maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        }.layoutWeight(1)
        Button() { SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no') }
          .width(44).height(44).backgroundColor(Color.Transparent).bindMenu(this.settingsMenu).accessibilityText('账号操作')
      }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(20).margin({ bottom: 18 })
      if (this.canUseCrm() || this.canUseCollaboration()) {
        Row({ space: 12 }) {
          if (this.canUseCrm()) {
            this.meShortcut('商务与客户', $r('sys.symbol.person_2'), () => { this.openCommerce(); })
          }
          if (this.canUseCollaboration()) {
            this.meShortcut('协作网络', $r('sys.symbol.link'), () => { this.openNetwork(); })
          }
        }.width('100%').margin({ bottom: 12 })
      }
      Row({ space: 12 }) {
        if (this.canUseCollaboration()) {
          this.meShortcut('工作云盘', $r('sys.symbol.icloud'), () => { this.openNative('pages/Drive'); })
        }
        this.meShortcut('往来', $r('sys.symbol.person_square_fill'), () => { this.openMe('contacts'); })
      }.width('100%').margin({ bottom: 20 })
      Column() {
        if (this.canReadFinance()) {
          LedgerMenuRow({ title: '财务工具', subtitle: '合同、发票、报表与月结', leadingIcon: $r('sys.symbol.calculator_1'),
            onChoose: () => { this.openMe('finance'); } })
          Divider().color($r('app.color.contract_line'))
        }
        LedgerMenuRow({ title: '工作台设置', subtitle: '工作室、权限和模型连接', leadingIcon: $r('sys.symbol.gearshape'),
          onChoose: () => { this.openMe('workspace'); } })
        Divider().color($r('app.color.contract_line'))
        LedgerMenuRow({ title: '同步与草稿', value: this.drafts.length ? this.drafts.length + ' 份' : '', leadingIcon: $r('sys.symbol.arrow_2_circlepath'),
          onChoose: () => { this.openMe('sync'); } })
        Divider().color($r('app.color.contract_line'))
        LedgerMenuRow({ title: '外观与应用锁', leadingIcon: $r('sys.symbol.checkmark_shield'),
          onChoose: () => { this.openMe('security'); } })
        Divider().color($r('app.color.contract_line'))
        LedgerMenuRow({ title: '帮助与反馈', subtitle: '使用咨询、问题反馈与商务合作', leadingIcon: $r('sys.symbol.doc_text'),
          onChoose: () => { router.pushUrl({ url: 'pages/NetworkEnrollment', params: { support: true } }); } })
      }.width('100%').borderRadius(20).clip(true)
      this.productLinks()
      Button('打开完整工作台', { type: ButtonType.Normal })
        .constraintSize({ minHeight: 48 }).width('100%').fontSize(14).fontWeight(FontWeight.Normal)
        .fontColor($r('app.color.text_secondary')).backgroundColor(Color.Transparent)
        .enabled(!this.busy && !this.locked && !app.offline).onClick(() => { this.openWorkbench(); })
      if (app.offline) {
        Text('联网后可使用完整工作台').fontSize(12).fontColor($r('app.color.text_secondary'))
      }
    }
  }
  @Builder
  securitySettings() {
    Column(){Row({space:14}){Column({space:5}){Text('指纹 / 面容应用锁').fontSize(16).fontColor($r('app.color.text_primary')).width('100%');Text('离开应用30秒后重新解锁').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')}.layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.biometric}).selectedColor($r('app.color.accent')).onChange(async(value:boolean)=>{try{await app.setBiometric(value);this.biometric=value;}catch(error){this.message=(error as Error).message;this.biometric=app.policy.biometric;}})}.width('100%').padding(16);Divider().color($r('app.color.contract_line')).margin({left:16,right:16});Row({space:14}){Column({space:5}){Text('减少动态效果').fontSize(16).fontColor($r('app.color.text_primary')).width('100%');Text('减轻转场和交互动效').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')}.layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.reducedMotion}).selectedColor($r('app.color.accent')).onChange(async(value:boolean)=>{await app.setReducedMotion(value);})}.width('100%').padding(16)}.width('100%').backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:20})
  }
  @Builder
  draftSettings() {
    Text((app.offline ? '本机加密缓存' : '云端账套') + ' · 最近读取 ' + this.updatedAt()).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary'))
      .width('100%').margin({ bottom: 12 })
    Column(){LedgerMenuRow({title:'本机草稿',subtitle:this.drafts.length ? '离线、冲突和等待确认的内容' : '没有待处理草稿',value:this.drafts.length+' 份',onChoose:()=>{this.draftExpanded=!this.draftExpanded;}});if(this.drafts.length){Divider().color($r('app.color.contract_line')).margin({left:16,right:16});Button(this.busy ? '正在同步…' : '同步草稿').width('100%').height(48).fontSize(14).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).enabled(!this.busy).onClick(()=>{this.sync();})}}.width('100%').backgroundColor($r('app.color.surface')).borderRadius(20).clip(true).margin({bottom:14})
    if(this.draftExpanded){ForEach(this.drafts,(draft:Draft)=>{Column({space:10}){Row(){Text(this.draftState(draft.state)).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.warning_text')).layoutWeight(1);Button(){SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')}.width(44).height(44).backgroundColor(Color.Transparent).bindMenu(this.draftMenu(draft)).accessibilityText('草稿操作')}.width('100%');Text(draft.error || '等待同步').fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%');Button('继续编辑').height(44).width('100%').fontSize(14).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).enabled(['pending','blocked'].includes(draft.state)).onClick(()=>{this.openDraft(draft);})}.width('100%').padding(18).backgroundColor($r('app.color.warning_surface')).borderRadius(18).margin({bottom:12})},(draft:Draft)=>draft.id)}
  }
  @Builder
  workspaceSettings() {
    if (this.canUseWorkspaceSettings() || this.permissions.includes('accounts.manage') || this.canUseCollaboration()) {
      LedgerHeading({ title: '工作室与成员' })
      Column() {
        if (this.canUseWorkspaceSettings()) { this.WorkbenchModule('settings', '公司资料', '品牌与账套偏好') }
        if (this.permissions.includes('accounts.manage')) { this.WorkbenchModule('accounts', '账号与权限', '角色与授权范围') }
        if (this.canUseCollaboration()) { this.WorkbenchModule('website', '门户网站', '设置工作室主页') }
      }.width('100%').backgroundColor($r('app.color.surface')).borderRadius(20).clip(true).margin({ bottom: 20 })
    }
    LedgerHeading({ title: '智能服务与费用' })
    Column() {
      PageGuide({ topic: 'settings', startSettings: true })
      if (this.canUseCollaboration() && app.client.session.isWorkspaceOwner) {
        Divider().color($r('app.color.contract_line'))
        EnterpriseEntry({ scene: 'settings' })
        LedgerMenuRow({ title: '服务点与订单', subtitle: '余额、计费标准与开票记录',
          onChoose: () => { this.openNative('pages/ServiceBilling'); } })
      }
    }.width('100%').backgroundColor($r('app.color.surface')).borderRadius(20).clip(true).margin({ bottom: 20 })
    LedgerHeading({ title: '设备与版本' })
    Column() {
      LedgerMenuRow({ title: '版本与升级', subtitle: '检查鸿蒙客户端更新', onChoose: () => { this.openNative('pages/Updates'); } })
    }.width('100%').backgroundColor($r('app.color.surface')).borderRadius(20).clip(true)
  }
  @Builder
  financeSettings() {
    Column() {
      if (this.canUseCollaboration()) {
        LedgerMenuRow({ title: '合伙对账', subtitle: '付款、票据、税额与清分', onChoose: () => { this.openPartnership(); } })
      }
      LedgerMenuRow({ title: '合同管理', subtitle: '模板、履约、收付与原件', onChoose: () => { this.openContracts(); } })
      this.WorkbenchModule('invoices', '发票与凭证', '整理票据及原件')
      this.WorkbenchModule('people', '工资与劳务', '工资与劳务记录')
      this.WorkbenchModule('assets', '固定资产', '原值与折旧')
      this.WorkbenchModule('reports', '财务报表', '按账期核对经营数据')
      LedgerMenuRow({ title: '税务提醒', subtitle: '申报日程、待补凭证与豆包分析',
        onChoose: () => { this.openTax(); } })
      this.WorkbenchModule('tax', '税务与月结', '凭证核对与结账')
    }.width('100%').borderRadius(20).clip(true)
  }
  @Builder
  WorkbenchModule(section: string, label: string, subtitle: string) {
    LedgerMenuRow({ title: label, subtitle: subtitle, onChoose: () => { this.openWorkbench(section); } })
  }
  @Builder
  contactsView() {
    Text(this.references('contact').length + ' 位合作伙伴').fontSize(13).lineHeight(21)
      .fontColor($r('app.color.text_secondary')).width('100%').margin({ bottom: 12 })
    Search({value:this.contactsQuery,placeholder:'搜索名称、税号、联系人或邮箱'}).height(48).textFont({size:15}).backgroundColor($r('app.color.input_surface')).borderRadius(14).onChange((value:string)=>{this.contactsQuery=value;this.contactLimit=60;}).margin({bottom:12})
    Row(){Text('往来类型').fontSize(13).fontColor($r('app.color.text_secondary')).layoutWeight(1);Select(['全部'].concat(CONTACT_ROLES).map((role:string):SelectOption=>{return {value:role};})).value(this.contactRoleFilter).height(44).font({size:14}).onSelect((index:number)=>{this.contactRoleFilter=['全部'].concat(CONTACT_ROLES)[index];this.contactLimit=60;})}.width('100%').margin({bottom:16})
    ForEach(this.contacts().slice(0, this.contactLimit), (record: DataRecord) => {
      Row({ space: 10 }) {
        Button({ type: ButtonType.Normal }) {
          Column({ space: 6 }) {
            Text(text(record, 'name')).fontSize(18).lineHeight(26).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.text_primary')).width('100%').maxLines(3).textAlign(TextAlign.Start)
            Text((this.isPending(text(record, 'id')) ? '待同步 · ' : '') + text(record, 'role'))
              .fontSize(14).fontColor($r('app.color.accent')).width('100%').textAlign(TextAlign.Start)
            Text(text(record, 'contactName') || text(record, 'contactPhone') ||
              (text(record, 'taxId') ? '已填写开票资料' : '点击补充合作资料')).fontSize(14).lineHeight(21)
              .fontColor($r('app.color.text_secondary')).width('100%').maxLines(1).textAlign(TextAlign.Start)
          }.width('100%')
        }.layoutWeight(1).padding({ left: 16, top: 15, bottom: 15 }).backgroundColor(Color.Transparent)
          .onClick(() => { this.openRecord(record); })
        if (app.client.session.isWorkspaceOwner && !this.isPending(text(record, 'id'))) {
          EnterpriseEntry({ scene: 'report', compact: true, contactId: text(record, 'id'), keyword: text(record, 'name'),
            creditCode: text(record, 'taxId') })
        } else {
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')])
            .accessibilityLevel('no')
        }
      }.width('100%').padding({ right: 14 }).backgroundColor($r('app.color.surface')).borderRadius(20)
        .margin({ bottom: 12 }).enabled(!this.busy)
    }, (record: DataRecord): string => text(record, 'id') + ':' + JSON.stringify(record))
    if(!this.contacts().length){LedgerEmpty({title:'没有匹配的往来方',subtitle:'换个关键词，或新建公司和个人资料。'})}
    if(this.contacts().length > this.contactLimit){Button('加载更多往来方').height(44).width('100%').fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.contactLimit+=60;})}
  }
  @Builder
  recordMenu() {
    Menu() {
      if (this.detailKind === 'project') {
        if (this.canWriteProject()) {
          MenuItem({ content: '编辑' }).onClick(() => { this.openProjectAction('edit'); })
          if (projectBucket(this.currentRecord()) === '进行中') {
            MenuItem({ content: '完结项目' }).onClick(() => { this.setProjectStatus('已完工'); })
          }
          if (projectBucket(this.currentRecord()) === '已完工') {
            MenuItem({ content: '归档项目' }).onClick(() => { this.setProjectStatus('已归档'); })
          }
          if (projectBucket(this.currentRecord()) === '已归档') {
            MenuItem({ content: '恢复到已完工' }).onClick(() => { this.setProjectStatus('已完工'); })
          }
        }
        MenuItem({ content: '分享项目摘要' }).onClick(() => { this.shareCurrent(); })
        if (this.canUseCollaboration()) {
          MenuItem({ content: '查看项目协作' }).onClick(() => { this.openNetwork('', this.detailId); })
        }
      }
      if (this.detailKind === 'contact') {
        MenuItem({ content: '分享补充资料' }).onClick(() => { this.shareCurrent(); })
      }
      if (((this.detailKind === 'project' && this.canWriteProject()) ||
        (this.detailKind === 'entry' && this.canWriteFinance())) && !billIdForEntry(this.records, this.currentRecord())) {
        MenuItem({ content: this.detailKind === 'project' ? '删除项目' : '删除流水' })
          .enabled(!this.isPending(this.detailId)).onClick(() => { this.prepareDelete(); })
      }
    }
  }
  @Builder
  businessList(projectId:string){
    BusinessWorkspace({projectId:projectId,onEntry:(group:DataRecord,type:string)=>{this.openBusinessEntry(group,type);},
      onRecord:(id:string)=>{this.openBusinessSource(id);},onBill:(id:string)=>{this.openReimbursements(id);}})
  }
  @Builder
  recordOverview() {
    if(this.detailKind==='project'){
      if (this.canReadFinance()) {
        Column() {
          LedgerMenuRow({ title: this.linkedContractsOpen ? '收起关联合同' : '关联合同',
            subtitle: this.detailContracts().length + ' 份 · 本机已同步',
            onChoose: () => { this.linkedContractsOpen = !this.linkedContractsOpen; } })
          if (reviewAccess(app.client.session.permissionKey, app.client.session.isWorkspaceOwner)) {
            LedgerMenuRow({ title: '来稿审查', subtitle: '按本项目归档来稿和风险提示', onChoose: () => {
              this.getUIContext().getRouter().pushUrl({ url: 'pages/IncomingReview', params: { projectId: this.detailId } });
            } })
          }
          if (this.linkedContractsOpen) {
            this.recordDocuments()
          }
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface')).clip(true).margin({ bottom: 16 })
      }
      if (this.canUseCollaboration() && this.canWriteFinance() && this.permissions.includes('project.read')) {
        Column() {
          FinanceSummary({ projectId: this.detailId })
          if (pitchAccess(app.client.session.permissionKey)) {
            LedgerMenuRow({ title: '前期投入', subtitle: '查看原线索的内部投入与协作分担', onChoose: () => {
              this.getUIContext().getRouter().pushUrl({ url: 'pages/Pitches', params: { audience: 'local', projectId: this.detailId } });
            } })
          }
        }.width('100%').margin({ bottom: 28 })
      }
      Column() {
        ProjectPosition({ projectId: this.detailId, onSource: (row: DataRecord) => { this.openFinancialSource(row); } })
      }.width('100%').margin({ bottom: 20 })
      if (this.canUseCollaboration() && text(this.currentRecord(), 'status') !== '已归档') {
        LedgerMenuRow({ title: '项目预算与合伙', subtitle: '查看项目评估、调整预算和邀请伙伴',
          onChoose: () => { this.openPartnership(this.detailId); } })
      }
      Column(){
        LedgerMenuRow({title:this.projectInfoOpen?'收起项目资料':'项目资料',subtitle:this.label(text(this.currentRecord(),'contactId')),
          onChoose:()=>{this.projectInfoOpen=!this.projectInfoOpen;}})
        if(this.projectInfoOpen){
          Column(){
            if(text(this.currentRecord(),'contract')){LedgerInfoRow({label:'原项目合同含税额',value:'¥ '+this.recordMoney(this.currentRecord(),'contract')})}
            LedgerInfoRow({label:'制作状态',value:projectStage(this.detailId,this.records)})
            LedgerInfoRow({label:'合同税率',value:text(this.currentRecord(),'rate')+'%'})
            LedgerInfoRow({label:'完工成本结转日',value:text(this.currentRecord(),'completionDate')})
            if(text(this.currentRecord(),'note')){LedgerInfoRow({label:'项目备注',value:text(this.currentRecord(),'note')})}
          }.width('100%').padding({left:16,right:16})
        }
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface')).clip(true)
    }else{
    Column(){if(this.detailKind === 'entry'){LedgerInfoRow({label:'往来方',value:this.label(text(this.currentRecord(),'contactId'))});LedgerInfoRow({label:'关联项目',value:this.label(text(this.currentRecord(),'projectId'))});if(text(this.currentRecord(),'contractId')){LedgerInfoRow({label:'关联合同',value:this.label(text(this.currentRecord(),'contractId'))})}LedgerInfoRow({label:'内部单据号',value:text(this.currentRecord(),'doc')});LedgerInfoRow({label:'业务备注',value:text(this.currentRecord(),'memo')})}else{LedgerInfoRow({label:'税号 / 社会信用代码',value:text(this.currentRecord(),'taxId')});LedgerInfoRow({label:'注册地址',value:text(this.currentRecord(),'address')});LedgerInfoRow({label:'开票电话',value:text(this.currentRecord(),'phone')});LedgerInfoRow({label:'开户银行',value:text(this.currentRecord(),'bank')});LedgerInfoRow({label:'银行账号',value:text(this.currentRecord(),'bankAccount')});LedgerInfoRow({label:'签约代表',value:text(this.currentRecord(),'representative')})}}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:16})
    }
    if(this.detailKind === 'contact'){LedgerHeading({title:'联系与邮寄'});Column(){LedgerInfoRow({label:'联系人 / 收件人',value:text(this.currentRecord(),'contactName')});LedgerInfoRow({label:'联系手机',value:text(this.currentRecord(),'contactPhone')});LedgerInfoRow({label:'邮箱',value:text(this.currentRecord(),'email')});LedgerInfoRow({label:'邮寄地址',value:text(this.currentRecord(),'mailAddress')});LedgerInfoRow({label:'邮编',value:text(this.currentRecord(),'postcode')});LedgerInfoRow({label:'合作备注',value:text(this.currentRecord(),'note')})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}
  }
  @Builder
  recordDocuments() {
    if (this.detailKind === 'entry' && text(this.currentRecord(), 'contactId')) {
      EnterpriseEntry({ scene: 'verify', keyword: this.label(text(this.currentRecord(), 'contactId')),
        creditCode: text(this.records.find((row: DataRecord) => text(row, 'id') === text(this.currentRecord(), 'contactId')) || {}, 'taxId') })
    }
    if(this.detailKind === 'entry'){Column(){LedgerInfoRow({label:'发票号码',value:text(this.currentRecord(),'invoice')});LedgerInfoRow({label:'凭证状态',value:text(this.currentRecord(),'evidence')});if(text(this.currentRecord(),'rate')){LedgerInfoRow({label:'适用税率',value:text(this.currentRecord(),'rate')+'%'})}if(text(this.currentRecord(),'vat')){LedgerInfoRow({label:'税额',value:'¥ '+this.recordMoney(this.currentRecord(),'vat')})}}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:16});LedgerHeading({title:'原始附件'});ForEach(recordArray(this.currentRecord(),'attachments'),(file:DataRecord)=>{Column(){AttachmentThumbnail({fileId:text(file,'id'),fileName:text(file,'name')}).onClick(()=>{this.previewRecordFile(file);});LedgerMenuRow({title:text(file,'name'),subtitle:'查看详情或保存原件',onChoose:()=>{this.previewRecordFile(file);}})}.width('100%').borderRadius(16).clip(true).margin({bottom:10})},(file:DataRecord)=>text(file,'id'));if(!recordArray(this.currentRecord(),'attachments').length){LedgerEmpty({title:'还没有附件',subtitle:'可在编辑流水时上传发票、凭证或其他原件。'})}}
    else{ForEach(this.detailContracts(),(row:DataRecord)=>{Column(){LedgerMenuRow({title:text(row,'name'),subtitle:(text(row,'addonId')?'增补合同 · ':'')+text(row,'status')+' · ¥'+this.recordMoney(row,'amount'),onChoose:()=>{this.openContracts(text(row,'projectId'),text(row,'addonId'),text(row,'id'));}})}.width('100%').borderRadius(18).clip(true).margin({bottom:12})},(row:DataRecord)=>text(row,'id')+':'+JSON.stringify(row));if(!this.detailContracts().length){LedgerEmpty({title:'还没有关联合同',subtitle:'合同管理中的记录会在这里按关联显示。'})}}
  }
  @Builder
  recordGuide() {
    PageGuide({ glass: true, projectId: this.detailKind === 'project' ? this.detailId : '', topic: this.detailKind === 'project' ?
      (this.detailSection === 1 ? 'entries' : this.detailSection === 2 ? 'projectAddon' : 'project') :
      this.detailKind === 'contact' ? 'contacts' : this.detailSection === 1 ? 'invoice' : 'entries' })
  }
  @Builder
  recordSummary() {
    Column({ space: 10 }) {
      Text(this.detailKind === 'entry' ? this.typeTitle(text(this.currentRecord(), 'type')) : text(this.currentRecord(), 'name'))
        .fontSize(25).lineHeight(35).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      Text(this.detailKind === 'entry' ? text(this.currentRecord(), 'date') : this.detailKind === 'project' ?
        (text(this.currentRecord(), 'code') || '编号待分配') + ' · ' + projectBucket(this.currentRecord()) + ' · ' +
          projectStage(this.detailId, this.records) : text(this.currentRecord(), 'role'))
        .fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
      if (this.detailKind === 'entry') {
        Text('业务金额').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%').margin({ top: 10 })
        Text('¥ ' + this.recordMoney(this.currentRecord(), 'amount')).maxLines(1).minFontSize('12vp').maxFontSize(30)
          .heightAdaptivePolicy(TextHeightAdaptivePolicy.MIN_FONT_SIZE_FIRST)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      } else if (this.detailKind === 'project') {
        if (this.canReadFinance()) {
          Row() {
            this.ProjectContractSummary(addonContractAmounts(this.records, this.detailId))
          }.width('100%').margin({ top: 6 })
          Text('制作预算 ' + this.projectBudgetValue(this.currentRecord())).fontSize(14).lineHeight(23)
            .fontColor($r('app.color.text_secondary')).width('100%')
        }
        if (this.canViewLifecycle()) {
          Button() {
            Row({ space: 6 }) {
              Text('全周期管理').fontSize(15).fontWeight(FontWeight.Medium).layoutWeight(1)
                .fontColor($r('app.color.accent')).textAlign(TextAlign.Start)
              SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(18).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
            }.width('100%')
          }.type(ButtonType.Normal).width('100%').constraintSize({ minHeight: 46 }).padding({ left: 14, right: 12 })
            .borderRadius(15).backgroundColor($r('app.color.surface')).enabled(!this.busy)
            .accessibilityText('打开项目全周期管理').onClick(() => { this.openProjectAction('lifecycle'); })
        }
      }
    }.width('100%').padding(20).borderRadius(22).margin({ bottom: 18 })
      .linearGradient({ angle: 145, colors: [
        [this.detailKind === 'project' ? $r('app.color.home_sky') : $r('app.color.surface'), 0],
        [this.detailKind === 'project' ? $r('app.color.home_lilac') : $r('app.color.surface'), 0.48],
        [this.detailKind === 'project' ? $r('app.color.home_mist') : $r('app.color.surface'), 1]
      ] })
  }
  private followDetailScroll(): void {
    if (this.detailKind !== 'project' || this.reducedMotion) {
      this.detailCompact = false;
      this.actionScrollAnchor = 0;
      return;
    }
    const offset: number = Math.max(0, this.detailScroller.currentOffset().yOffset);
    if (offset < 32 || (this.detailCompact && offset < this.actionScrollAnchor - 24)) {
      this.detailCompact = false;
      this.actionScrollAnchor = offset;
    } else if (!this.detailCompact && offset > 88 && offset > this.actionScrollAnchor + 36) {
      this.detailCompact = true;
      this.actionScrollAnchor = offset;
    } else {
      this.actionScrollAnchor = this.detailCompact ? Math.max(offset, this.actionScrollAnchor) :
        Math.min(offset, this.actionScrollAnchor);
    }
  }

  private projectBarWidth(): number {
    return Math.min(this.detailWidth - 32, this.detailCompact ? 236 : 424);
  }

  private showProjectActionLabels(): boolean {
    return !this.detailCompact && this.detailWidth >= 300;
  }

  @Builder
  recordActions() {
    Row({ space: 6 }) {
      if (this.canReadFinance()) {
        Button({ type: ButtonType.Capsule, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 4 }) {
            SymbolGlyph($r('sys.symbol.doc_text')).fontSize(19)
              .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
            if (this.showProjectActionLabels()) {
              Text('合同').fontColor($r('sys.color.font_primary')).maxLines(1).minFontSize('12vp').maxFontSize(15)
            }
          }
        }.width(this.showProjectActionLabels() ? 70 : 48).height(48).padding(0)
          .accessibilityText('查看本项目合同').onClick(() => { this.openProjectAction('contracts'); })
      }
      if (this.canWriteProject()) {
        Button({ type: ButtonType.Capsule }) {
          Row({ space: 6 }) {
            SymbolGlyph($r('sys.symbol.plus')).fontSize(18).fontColor([$r('app.color.contract_on_action')])
              .accessibilityLevel('no')
            Text('记业务').maxLines(1).minFontSize('13vp').maxFontSize(16).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.contract_on_action'))
          }
        }.height(48).layoutWeight(1).padding(0).backgroundColor($r('app.color.contract_action'))
          .accessibilityText('记业务').onClick(() => { this.openProjectAction('entry'); })
      } else {
        Text('只读').fontSize(14).layoutWeight(1).textAlign(TextAlign.Center).fontColor($r('sys.color.font_primary'))
      }
      Button({ type: ButtonType.Capsule, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 4 }) {
          SymbolGlyph($r('sys.symbol.more')).fontSize(21).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
          if (this.showProjectActionLabels()) {
            Text('更多').fontColor($r('sys.color.font_primary')).maxLines(1).minFontSize('12vp').maxFontSize(15)
          }
        }
      }.width(this.showProjectActionLabels() ? 70 : 48).height(48).padding(0)
        .bindMenu(this.recordMenu).accessibilityText('更多项目操作')
    }.width('100%').height('100%').padding({ left: 6, right: 6 }).enabled(!this.busy)
  }

  @Builder
  recordEditActions() {
    Row({ space: 8 }) {
      Button(this.detailKind === 'entry' ?
        (billIdForEntry(this.records, this.currentRecord()) ? '查看项目报销单' : '编辑流水') : '编辑资料')
        .constraintSize({ minHeight: 48 }).layoutWeight(1).fontSize(16)
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .onClick(() => { this.openEditor(this.detailKind, this.currentRecord()); })
      if (this.detailKind !== 'entry' || this.canWriteFinance()) {
        Button() {
          SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width(48).height(48).padding(0).backgroundColor(Color.Transparent).bindMenu(this.recordMenu)
          .accessibilityText('更多记录操作')
      }
    }.width('calc(100% - 32vp)').constraintSize({ maxWidth: 424 })
      .padding(8).borderRadius(34).backgroundColor(Color.Transparent)
      .systemMaterial(this.navigationMaterial()).enabled(!this.busy)
      .margin({ bottom: this.safeBottom + 12 })
      .animation({ duration: this.reducedMotion ? 0 : 200, curve: Curve.EaseOut })
  }

  @Builder
  recordHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.closeRecord(); } })
      Text(this.detailTitle()).layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      this.recordGuide()
      if (this.detailKind === 'contact' && !this.locked && this.visible && app.client.session.isWorkspaceOwner &&
        text(this.currentRecord(), 'id')) {
        EnterpriseEntry({ scene: 'report', compact: true, contactId: this.detailId, keyword: text(this.currentRecord(), 'name'),
          creditCode: text(this.currentRecord(), 'taxId') })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  @Builder
  recordScrollContent() {
    Scroll(this.detailScroller) {
      Column() {
        this.status()
        this.recordSummary()
        Row({ space: 8 }) {
          ForEach(this.detailKind === 'entry' ? ['概览', '票据附件'] :
            this.detailKind === 'project' ? ['概览', '业务', '增项'] : ['概览', '业务', '合同'],
            (label: string, index: number) => {
              Button(label).constraintSize({ minHeight: 44 }).layoutWeight(1).fontSize(14)
                .fontColor(this.detailSection === index ? $r('app.color.accent') : $r('app.color.text_secondary'))
                .backgroundColor(this.detailSection === index ? $r('app.color.accent_container') : Color.Transparent)
                .onClick(() => { this.detailSection = index; })
            }, (label: string) => label)
        }.width('100%').margin({ bottom: 18 })
        if (this.detailSection === 0) {
          this.recordOverview()
        } else if (this.detailKind === 'project' && this.detailSection === 2) {
          ProjectAddons({ projectId: this.detailId,
            onContract: (addon: string, contract: string) => { this.openContracts(this.detailId, addon, contract); },
            onEntry: (addon: string) => { this.openAddonEntry(addon); } })
        } else if (this.detailKind === 'project' && this.detailSection === 1) {
          this.businessList(this.detailId)
        } else if (this.detailKind !== 'entry' && this.detailSection === 1) {
          ForEach(this.detailEntries(), (row: DataRecord) => {
            this.entryRow(row)
          }, (row: DataRecord) => text(row, 'id') + ':' + JSON.stringify(row))
          if (!this.detailEntries().length) {
            LedgerEmpty({ title: '还没有关联业务', subtitle: '保存并关联到这里的流水会在此显示。' })
          }
        } else {
          this.recordDocuments()
        }
      }.width('100%').constraintSize({ maxWidth: 760 }).padding({ left: 20, right: 20,
        top: this.safeTop + TITLE_BAR_HEIGHT + 12, bottom: this.safeBottom + 106 })
        .alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').align(Alignment.Top)
      .onDidScroll(() => { this.followDetailScroll(); })
  }

  @Builder
  recordDestination(_name: string) {
    HdsNavDestination() {
      if (this.locked || !this.visible) {
        Text('账本已锁定').fontSize(16).margin({ top: this.safeTop + TITLE_BAR_HEIGHT })
      } else if (!text(this.currentRecord(), 'id')) {
        LedgerEmpty({ title: '记录已更新', subtitle: '请返回列表刷新后查看。' }).margin({ top: this.safeTop + TITLE_BAR_HEIGHT })
      } else if (this.detailKind === 'project') {
        // 单个详情页使用 HDS 原生悬浮栏。三个按钮只执行项目操作，不切换页签。
        HdsTabs({ index: 0 }) {
          TabContent() { this.recordScrollContent() }.tabBar(this.recordActions())
        }.width('100%').height('100%').barPosition(BarPosition.End).vertical(false).scrollable(false)
          .barOverlap(true).barHeight(62).animationDuration(0)
          .barFloatingStyle({
            barWidth: {
              smallWidth: this.projectBarWidth(), mediumWidth: this.projectBarWidth(), largeWidth: this.projectBarWidth()
            },
            barSideMargin: 16, barBottomMargin: this.safeBottom + 12,
            gradientMask: { maskColor: $r('app.color.canvas'), maskHeight: this.safeBottom + 86 },
            systemMaterialEffect: { materialType: hdsMaterial.MaterialType.IMMERSIVE, materialLevel: hdsMaterial.MaterialLevel.ADAPTIVE }
          })
          .onAreaChange((_previous: Area, area: Area) => {
            const width = Number(area.width);
            if (Number.isFinite(width) && width > 32 && width !== this.detailWidth) {
              this.detailWidth = width;
            }
          })
      } else {
        Stack({ alignContent: Alignment.Bottom }) {
          this.recordScrollContent()
          if (this.detailKind !== 'entry' || this.canWriteFinance() || billIdForEntry(this.records, this.currentRecord())) {
            this.recordEditActions()
          }
        }.width('100%').height('100%')
      }
    }.hideBackButton(true).titleBar(harmonyTitleBar((): void => this.recordHeader()))
      .bindToScrollable([this.detailScroller])
      .backgroundColor($r('app.color.canvas'))
      .linearGradient({ angle: 180, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.30]] })
      .onBackPressed(() => { this.closeRecord(); return true; })
  }
  @Builder
  scenePicker() {
    Column({ space: 14 }) {
      Row() { Text('选择真实业务场景').fontSize(21).fontWeight(FontWeight.Medium).layoutWeight(1); PageGuide({ topic: 'entry' }); Button('关闭').onClick(() => { this.scenarioVisible = false; }) }.width('100%')
      TextInput({ text: this.scenarioQuery, placeholder: '搜索全部 45 种业务，例如预付款、报销、抵扣' })
        .onChange((value: string) => { this.scenarioQuery = value; })
      Row({ space: 12 }) {
        Scroll() {
          Column({ space: 10 }) {
            Button('全部业务').width('100%').fontSize(13).onClick(() => { this.scenarioGroup = ''; this.scenarioQuery = ''; })
            ForEach(this.groups(), (group: string) => {
              Button(group).width('100%').height(48).fontSize(13)
                .backgroundColor(this.scenarioGroup === group ? $r('app.color.accent_container') : $r('app.color.input_surface'))
                .fontColor($r('app.color.text_primary')).onClick(() => { this.scenarioGroup = group; this.scenarioQuery = ''; })
            }, (group: string) => group)
          }.width('100%')
        }.width(104).height('100%').scrollBar(BarState.Off).align(Alignment.Top)
        Scroll() {
          Column({ space: 10 }) {
            if ((this.scenarioGroup === '制片报销' || !this.scenarioGroup) && (!this.scenarioQuery || '项目报销单 员工垫付 制片报销'.includes(this.scenarioQuery.trim()))) {
              LedgerMenuRow({title:'项目报销单',subtitle:'按项目汇总个人垫付',onChoose:()=>{this.openReimbursementFromScene();}})
            }
            ForEach(this.sceneChoices(), (item: EntryType) => {
              Column({ space: 8 }) {
                Text(item.title).fontSize(15).lineHeight(24).fontWeight(FontWeight.Medium).width('100%').fontColor($r('app.color.text_primary'))
                Text(item.note).fontSize(12).lineHeight(21).width('100%').fontColor($r('app.color.text_secondary'))
                Text(item.group + (item.project ? ' · 需关联项目' : '')).fontSize(11).lineHeight(18).width('100%').fontColor($r('app.color.accent'))
              }.width('100%').padding(18).borderRadius(18)
                .backgroundColor(this.formType === item.key ? $r('app.color.accent_container') : $r('app.color.surface'))
                .onClick(() => { this.chooseType(item.key); })
            }, (item: EntryType) => item.key)
            if (!this.sceneChoices().length) { Text('没有匹配的业务，试试其他关键词').fontSize(13) }
          }.width('100%').padding({ bottom: 20 })
        }.layoutWeight(1).height('100%').align(Alignment.Top)
      }.layoutWeight(1).width('100%')
    }.padding(20).width('100%').height('100%').backgroundColor($r('app.color.canvas'))
  }
  @Builder
  quickContactSheet() {
    Column() {
      Row() {
        Text('新建并选用往来方').fontSize(21).fontWeight(FontWeight.Medium).layoutWeight(1)
        PageGuide({ topic: 'contactsForm' })
      }.width('100%').margin({ bottom: 12 })
      Scroll() {
        Column() {
          if (this.quickError) { Text(this.quickError).fontSize(13).fontColor($r('app.color.warning_text')).margin({ bottom: 14 }) }
          Text('票据资料仅作候选，请核对名称、税号与账号后保存。').fontSize(12).lineHeight(20).margin({ bottom: 16 })
          FormField({ label: '公司全称 / 姓名', value: this.quickName, placeholder: '必填', onValueChange: (value: string) => { this.quickName = value; } })
          Select(CONTACT_ROLES.map((role: string): SelectOption => { return { value: role }; })).value(this.quickRole).width('100%').onSelect((index: number) => { this.quickRole = CONTACT_ROLES[index]; }).margin({ bottom: 18 })
          FormField({ label: '税号', value: this.quickTaxId, placeholder: '个人可留空', onValueChange: (value: string) => { this.quickTaxId = value; } })
          FormField({ label: '注册地址', value: this.quickAddress, placeholder: '选填', onValueChange: (value: string) => { this.quickAddress = value; } })
          FormField({ label: '开票电话', value: this.quickPhone, placeholder: '选填', onValueChange: (value: string) => { this.quickPhone = value; } })
          FormField({ label: '开户银行', value: this.quickBank, placeholder: '选填', onValueChange: (value: string) => { this.quickBank = value; } })
          FormField({ label: '银行账号', value: this.quickAccount, placeholder: '按文本完整保存', onValueChange: (value: string) => { this.quickAccount = value; } })
        }.width('100%')
      }.layoutWeight(1).width('100%').align(Alignment.Top)
      Row({ space: 12 }) {
        Button('返回记账').layoutWeight(1).enabled(!this.quickBusy).onClick(() => { this.quickVisible = false; })
        Button(this.quickBusy ? '保存中…' : '确认保存并选用').layoutWeight(1).enabled(!this.quickBusy).onClick(() => { this.saveQuickContact(); })
      }.width('100%').margin({ top: 14, bottom: 12 })
    }.padding(22).width('100%').height('100%').backgroundColor($r('app.color.canvas'))
  }
  @Builder
  selectContact() {
    Row(){Text('往来方 · 必选').fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1);Button('新建并选用').height(44).fontSize(13).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.openQuickContact();}).bindSheet($$this.quickVisible,this.quickContactSheet,{height:SheetSize.LARGE,showClose:false,onWillDismiss:(action:DismissSheetAction)=>{if(!this.quickBusy){this.quickVisible=false;action.dismiss();}}})}.width('100%').margin({bottom:8})
    Select(this.contactOptions()).value(this.formContact ? this.label(this.formContact) : '选择往来方').height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.formContact=text(this.references('contact')[index],'id');this.formContract='';this.mark('contactId');}).margin({bottom:24})
    Text('关联项目').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
    Select(this.projectOptions()).value(this.formProject ? this.label(this.formProject) : '暂不关联').height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.formProject=index ? text(this.references('project')[index-1],'id') : '';this.formContract='';this.formAddon='';this.mark('projectId');}).margin({bottom:24})
    if(this.editorAddons().length){
      Text('所属增项 · 选填').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
      Select(this.editorAddonOptions()).value(this.formAddon?this.label(this.formAddon):'主项目').height(48).width('100%')
        .onSelect((index:number)=>{this.chooseAddon(index);}).margin({bottom:18})
    }
    if(this.contractRecords().length){Text('关联合同 · 选填').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Select(this.contractOptions()).value(this.formContract ? this.label(this.formContract) : '暂不关联').height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.chooseEntryContract(index);}).margin({bottom:12});Text('选择合同不会自动分摊，实际款项仍在合同详情核对。').fontSize(12).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')}
  }
  @Builder
  fileMenu(file: Attachment) {Menu(){MenuItem({content:'用豆包识别此附件'}).enabled(this.canRecognize(file) && !this.recognizing && !this.busy).onClick(()=>{this.recognize(file.id);});MenuItem({content:'移除此附件'}).enabled(!this.recognizing && !this.busy).onClick(()=>{this.attachments=this.attachments.filter((item:Attachment)=>item.id !== file.id);})}}
  @Builder
  editorMoreMenu() {Menu(){if(this.editorKind === 'contact'){MenuItem({content:'分享补充资料'}).onClick(()=>{this.shareContact();})}if(this.hasRecognitionUndo){MenuItem({content:'撤销本次自动填入'}).onClick(()=>{this.undoAutoFill();})}if(this.editingJSON && ['entry','project'].includes(this.editorKind)){MenuItem({content:this.editorKind === 'project' ? '删除项目' : '删除流水'}).enabled(!this.isPending(this.editorId)).onClick(()=>{this.deleteExpanded=true;this.editorStep=2;this.scrollEditorTop();})}}}
  @Builder
  receiptSummary() {
    if(this.recognitionMessage){Text(this.recognitionMessage+(this.recognitionNames ? '\n'+this.recognitionNames : '')).fontSize(13).lineHeight(22).fontColor($r('app.color.warning_text')).width('100%').padding(14).backgroundColor($r('app.color.warning_surface')).borderRadius(14).margin({bottom:16})}
    if(this.recognitionChoices.length > 1){Text('本次需要录入的票据').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Select(this.documentOptions()).value(this.recognitionIndex >= 0 ? this.documentOptions()[this.recognitionIndex].value : '选择一张票据').height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.chooseDocument(index);}).margin({bottom:20})}
    if(Object.keys(this.latestRecognition).length){Column({space:10}){Text('票面识别摘要').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%');Text('总额 '+(this.rawRecognition('amount') || '待核对')+' 元 · 税额 '+(this.rawRecognition('vat') || '待核对')+' 元').fontSize(14).lineHeight(24).fontColor($r('app.color.text_primary')).width('100%');Text((this.rawRecognition('date') || '日期待核对')+'\n发票号 '+(this.rawRecognition('invoice') || '待核对')).fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%');Text('先按真实业务选择场景，再核对带入内容。').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')}.width('100%').padding(18).backgroundColor($r('app.color.surface')).borderRadius(18).margin({bottom:20})}
  }
  @Builder
  entryBase() {
    Button(this.recognizing ? '豆包正在识别…' : this.autoRecognize ? '上传发票或凭证并识别' : '上传发票或凭证')
      .width('100%').constraintSize({ minHeight: 48 }).fontSize(14).fontColor($r('app.color.accent'))
      .backgroundColor($r('app.color.accent_container')).enabled(!this.recognizing && !this.busy)
      .onClick(() => { this.upload(); }).margin({ bottom: 16 })
    this.receiptSummary()
    LedgerHeading({title:'先记清这笔业务',subtitle:'选择实际场景，核对金额和发生日期'})
    Column(){Text('实际业务场景 · 必选').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Button(){Row({space:10}){Text(this.typeTitle(this.formType)).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start);SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')}.width('100%')}.type(ButtonType.Normal).width('100%').constraintSize({minHeight:52}).padding(14).borderRadius(12).backgroundColor($r('app.color.input_surface')).onClick(()=>{const item=ENTRY_TYPES.find((t:EntryType)=>t.key === this.formType);this.scenarioGroup=item ? item.group : '';this.scenarioQuery='';this.scenarioVisible=true;}).bindSheet($$this.scenarioVisible,this.scenePicker,{height:SheetSize.LARGE,showClose:false}).margin({bottom:12});Text(this.sceneNote()).fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:20});FormField({label:this.moneyLabel(),value:this.formAmount,placeholder:'0.00',inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.formAmount=value;this.mark('amount');}});FormDate({label:'业务日期',value:this.formDate,onPick:()=>{this.selectDate('entry');}})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }
  @Builder
  entryDocuments() {
    LedgerHeading({title:'票据与附件',subtitle:'已有资料会保留，按实际票面核对'})
    Column(){if(this.typeMode() === 'sale' || this.typeMode() === 'cost'){FormField({label:'票面税率 · %',value:this.formRate,inputType:InputType.NUMBER_DECIMAL,placeholder:'例如 6',onValueChange:(value:string)=>{this.formRate=value;this.mark('rate');}});FormField({label:'票面税额 · 元',value:this.formVat,inputType:InputType.NUMBER_DECIMAL,placeholder:'可留空由账本换算',onValueChange:(value:string)=>{this.formVat=value;this.mark('vat');}});if(this.typeMode() === 'cost'){Row({space:12}){Text('符合进项抵扣条件（自行核实）').fontSize(14).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.formDeductible}).selectedColor($r('app.color.accent')).onChange((value:boolean)=>{this.formDeductible=value;})}.width('100%').margin({bottom:20})}}if(this.rateRequired()){FormField({label:'原适用税率 · %',value:this.formRate,inputType:InputType.NUMBER_DECIMAL,placeholder:'按原业务填写',onValueChange:(value:string)=>{this.formRate=value;this.mark('rate');}})}FormField({label:'发票号码',value:this.formInvoice,placeholder:'按文本保留前导零',onValueChange:(value:string)=>{this.formInvoice=value;this.mark('invoice');}});Text('凭证状态').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Select([{value:'齐全'},{value:'待补'},{value:'无需发票'}]).value(this.formEvidenceStatus).height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.formEvidenceStatus=['齐全','待补','无需发票'][index];}).margin({bottom:20});FormNote({label:'业务备注',value:this.formMemo,placeholder:'记下这笔款的来由',onValueChange:(value:string)=>{this.formMemo=value;this.mark('memo');}});FormField({label:'内部单据号 · 自动生成',value:this.formDoc,readOnly:true})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:18})
    ForEach(this.recognitionCandidates,(key:string)=>{Row({space:12}){Text(this.candidateLabel(key)+'候选：'+this.candidateValue(key)).fontSize(14).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1);Button('采用').height(44).fontSize(13).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.adoptCandidate(key);})}.width('100%').padding(14).backgroundColor($r('app.color.warning_surface')).borderRadius(14).margin({bottom:10})},(key:string)=>key)
    LedgerHeading({title:'原始附件',subtitle:'点文件预览，更多操作位于右侧菜单'})
    ForEach(this.attachments,(file:Attachment)=>{Row({space:8}){Button(){Row({space:10}){AttachmentThumbnail({fileId:file.id,fileName:file.name,compact:true});Text(file.name).fontSize(14).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start).maxLines(2)}.width('100%')}.type(ButtonType.Normal).layoutWeight(1).constraintSize({minHeight:56}).padding(12).backgroundColor(Color.Transparent).onClick(()=>{this.previewAttachment(file);});Button(){SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')}.width(44).height(48).backgroundColor(Color.Transparent).bindMenu(this.fileMenu(file)).accessibilityText('附件识别或移除')}.width('100%').padding(4).backgroundColor($r('app.color.surface')).borderRadius(14).margin({bottom:10})},(file:Attachment)=>file.id)
    Row({space:12}){Text('上传后自动识别票据').fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.autoRecognize}).selectedColor($r('app.color.accent')).onChange((value:boolean)=>{this.autoRecognize=value;})}.width('100%').margin({top:8,bottom:12})
    Row({ space: 12 }) {
      Button('从手机上传').height(48).layoutWeight(1).fontSize(14).fontColor($r('app.color.accent'))
        .backgroundColor($r('app.color.accent_container')).enabled(!this.busy && !this.recognizing).onClick(() => { this.upload(); })
      if (this.canUseCollaboration()) {
        Button('从工作云盘选').height(48).layoutWeight(1).fontSize(14).fontColor($r('app.color.accent'))
          .backgroundColor($r('app.color.surface')).enabled(!this.busy && !this.recognizing).onClick(() => { this.editorCloudOpen = true; })
      }
    }.width('100%')
    Text('票据识别支持8MB内PDF或图片；普通附件可预览并保存原件。开启识别会使用已连接的豆包模型。').fontSize(12).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%').margin({top:12})
  }
  @Builder
  projectEditor() {
    if(this.editorStep === 0){LedgerHeading({title:'为项目留一份清楚的资料',subtitle:'编号由云端统一分配，和网页保持一致'});Column(){FormField({label:'项目名称',value:this.formName,placeholder:'例如：品牌短片拍摄制作',onValueChange:(value:string)=>{this.formName=value;}});FormField({label:'内部项目编号 · 只读',value:this.formCode,readOnly:true})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}
    else if(this.editorStep === 1){LedgerHeading({title:'金额与合作',subtitle:'按合同与制作计划填写，未知金额可先填0'});Column(){FormField({label:'原项目合同含税额 · 元',value:this.formAmount,inputType:InputType.NUMBER_DECIMAL,placeholder:'0.00',onValueChange:(value:string)=>{this.formAmount=value;}});FormField({label:'制作预算 · 元',value:this.formBudget,inputType:InputType.NUMBER_DECIMAL,placeholder:'0.00',onValueChange:(value:string)=>{this.formBudget=value;}});FormField({label:'合同税率 · %',value:this.formRate,inputType:InputType.NUMBER_DECIMAL,placeholder:'按合同填写',onValueChange:(value:string)=>{this.formRate=value;}});Text('客户 / 代理 · 选填').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Select(this.contactOptions()).value(this.formContact ? this.label(this.formContact) : '暂不关联').height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.formContact=text(this.references('contact')[index],'id');})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}
    else{LedgerHeading({title:'制片排期 timeline',subtitle:'保存项目后进入豆包识别与核对；与商务履约分开'});Column(){if(this.timelineFileName){Text(this.timelineFileName).fontSize(15).lineHeight(24).fontColor($r('app.color.text_primary')).width('100%').margin({bottom:12})}Button(this.timelineFileId?'更换排期文件':'上传 Word / PDF / Excel 排期').height(48).width('100%').fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).enabled(!this.busy).onClick(()=>{this.uploadTimeline();})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:20});LedgerHeading({title:'制作进度',subtitle:'进度与成本结转按实际情况分别核对'});Column(){Text('制作状态').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Select(PROJECT_STATUSES.map((status:string):SelectOption=>{return {value:status};})).value(this.formStatus).height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.formStatus=PROJECT_STATUSES[index];}).margin({bottom:24});FormDate({label:'完工成本结转日 · 选填',value:this.formCompletion,optional:true,onPick:()=>{this.selectDate('completion');},onClear:()=>{this.clearDate('completion');}});if(this.formCompletion){Text('填写完工日会按云端规则结转已发生投入，制作状态本身不等于确认收入。').fontSize(13).lineHeight(22).fontColor($r('app.color.warning_text')).width('100%').margin({bottom:12});Row({space:12}){Text('已核对成本结转日期及影响').fontSize(14).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.completionConfirmed}).selectedColor($r('app.color.accent')).onChange((value:boolean)=>{this.completionConfirmed=value;})}.width('100%').margin({bottom:20})}FormNote({label:'项目备注',value:this.formNote,onValueChange:(value:string)=>{this.formNote=value;}})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}
  }
  @Builder
  contactEditor() {
    if(this.editorStep === 0){this.contactTools();LedgerHeading({title:'先认识这位合作伙伴',subtitle:'核心资料先填写，其他信息可以逐步补全'});Column(){FormField({label:'往来方名称 / 姓名',value:this.formName,placeholder:'填写名称',onValueChange:(value:string)=>{this.formName=value;}});Text('往来类型').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8});Select(CONTACT_ROLES.map((role:string):SelectOption=>{return {value:role};})).value(this.formRole).height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.formRole=CONTACT_ROLES[index];})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}
    else if(this.editorStep === 1){LedgerHeading({title:'开票与收款资料',subtitle:'账号、税号按文本保留，填写后请核对'});Column(){FormField({label:'税号 / 社会信用代码',value:this.formTaxId,placeholder:'个人可留空',onValueChange:(value:string)=>{this.formTaxId=value;}});FormField({label:'注册地址',value:this.formAddress,onValueChange:(value:string)=>{this.formAddress=value;}});FormField({label:'开票电话',value:this.formPhone,inputType:InputType.PhoneNumber,onValueChange:(value:string)=>{this.formPhone=value;}});FormField({label:'开户银行',value:this.formBank,placeholder:'完整支行名称',onValueChange:(value:string)=>{this.formBank=value;}});FormField({label:'银行账号',value:this.formBankAccount,placeholder:'按文本保留前导零',onValueChange:(value:string)=>{this.formBankAccount=value;}});FormField({label:'签约代表',value:this.formRepresentative,onValueChange:(value:string)=>{this.formRepresentative=value;}})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}
    else{LedgerHeading({title:'联系与邮寄',subtitle:'按实际合作需要补充，也可稍后完善'});Column(){FormField({label:'联系人 / 收件人',value:this.formContactName,onValueChange:(value:string)=>{this.formContactName=value;}});FormField({label:'联系手机',value:this.formContactPhone,inputType:InputType.PhoneNumber,onValueChange:(value:string)=>{this.formContactPhone=value;}});FormField({label:'邮箱',value:this.formEmail,placeholder:'name@example.com',inputType:InputType.Email,onValueChange:(value:string)=>{this.formEmail=value;}});FormField({label:'邮寄地址',value:this.formMailAddress,onValueChange:(value:string)=>{this.formMailAddress=value;}});FormField({label:'邮编',value:this.formPostcode,onValueChange:(value:string)=>{this.formPostcode=value;}});FormNote({label:'合作备注',value:this.formNote,onValueChange:(value:string)=>{this.formNote=value;}})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}
  }
  @Builder
  deleteSection() {
    if(this.deleteExpanded && this.editingJSON && ['entry','project'].includes(this.editorKind)){LedgerHeading({title:'删除记录',subtitle:'删除会同步到云端，有关联或已月结时需先处理'});Column(){FormNote({label:'删除原因',value:this.deleteReason,placeholder:'填写本次删除的实际原因',onValueChange:(value:string)=>{this.deleteReason=value;}});Button(this.editorKind === 'project' ? '删除项目' : '删除流水').height(48).width('100%').fontSize(15).fontColor($r('app.color.contract_danger')).backgroundColor($r('app.color.contract_danger_surface')).enabled(!this.busy && !this.recognizing && !this.isPending(this.editorId) && !!this.deleteReason.trim()).onClick(()=>{this.deleteEditor();})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({top:12});if(this.isPending(this.editorId)){Text('此记录有本机草稿，请先同步并核对。').fontSize(13).lineHeight(22).fontColor($r('app.color.warning_text')).width('100%')}}
  }
  @Builder
  editor() {
    if (this.editorCloudOpen) {
      DrivePicker({ maxSelection: 1, voucherOnly: true, onClose: () => { this.editorCloudOpen = false; },
        onChoose: (files: Attachment[]) => { if (files.length) this.addReceiptFile(files[0]); } })
    } else {
      this.recordEditor()
    }
  }
  @Builder
  editorHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ tapEnabled: !this.busy && !this.recognizing && !this.contactRecognizing,
        onBack: () => { this.closeEditor(); } })
      Text((this.editingJSON ? '编辑' : '新建') +
        (this.editorKind === 'entry' ? '流水' : this.editorKind === 'project' ? '项目' : '往来方'))
        .maxLines(1).minFontSize(14).maxFontSize(20).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: this.editorKind === 'project' ? 'projectForm' :
        this.editorKind === 'entry' ? (this.editorStep === 2 ? 'invoice' : 'entry') : 'contactsForm' })
      if (this.editingJSON || this.editorKind === 'contact' || this.hasRecognitionUndo) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .bindMenu(this.editorMoreMenu).accessibilityText('更多表单操作')
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  @Builder
  recordEditor() {
    HdsNavigation() {
      Column() {
        Scroll(this.editorScroller){Column(){this.status();Row({space:6}){ForEach(this.steps(),(label:string,index:number)=>{Button(){Column({space:8}){Text(String(index+1)).fontSize(13).fontColor(index <= this.editorStep ? $r('app.color.accent') : $r('app.color.text_secondary')).width(26).height(26).textAlign(TextAlign.Center).borderRadius(13).backgroundColor(index <= this.editorStep ? $r('app.color.accent_container') : $r('app.color.input_surface'));Text(label).fontSize(13).lineHeight(22).fontColor(index === this.editorStep ? $r('app.color.text_primary') : $r('app.color.text_secondary'))}.width('100%')}.type(ButtonType.Normal).layoutWeight(1).constraintSize({minHeight:72}).padding({top:4,bottom:4}).backgroundColor(Color.Transparent).onClick(()=>{this.changeEditorStep(index);})},(label:string)=>label)}.width('100%').margin({bottom:20});if(this.editorProblem){Text(this.editorProblem).fontSize(14).lineHeight(23).fontColor($r('app.color.contract_danger')).width('100%').padding(14).backgroundColor($r('app.color.contract_danger_surface')).borderRadius(14).margin({bottom:16})}if(this.editorKind === 'entry'){if(this.editorStep === 0){this.entryBase()}else if(this.editorStep === 1){LedgerHeading({title:'关联业务资料',subtitle:'明确往来方和项目，后续对账更清楚'});Column(){this.selectContact()}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)}else{this.entryDocuments()}}else if(this.editorKind === 'project'){this.projectEditor()}else{this.contactEditor()}this.deleteSection();Text('核对后保存；离线内容会保留为本机草稿。').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%').margin({top:24,bottom:12})}.width('100%').padding({left:20,right:20,top:TITLE_BAR_HEIGHT + 12,bottom:24}).alignItems(HorizontalAlign.Start).enabled(!this.busy)}.layoutWeight(1).width('100%').scrollBar(BarState.Auto).align(Alignment.Top);Row({space:10}){if(!this.editingJSON && this.editorStep > 0){Button('上一步').height(48).width(88).fontSize(14).fontColor($r('sys.color.font_primary')).backgroundColor(Color.Transparent).onClick(()=>{this.changeEditorStep(this.editorStep-1);})}Button(this.busy ? '正在保存…' : this.editingJSON ? '保存修改' : this.editorStep < 2 ? '下一步' : '确认保存').height(48).layoutWeight(1).fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).enabled(!this.busy && !this.recognizing && !this.contactRecognizing).onClick(()=>{if(this.editingJSON || this.editorStep === 2)this.saveEditor();else this.changeEditorStep(this.editorStep+1);})}.width('calc(100% - 32vp)').padding(10).borderRadius(28).systemMaterial(this.navigationMaterial()).margin({top:8,bottom:16})
      }.width('100%').height('100%')
    }.width('100%').height('100%').mode(NavigationMode.Stack).hideBackButton(true)
      .titleMode(HdsNavigationTitleMode.MINI).titleBar(harmonyTitleBar((): void => this.editorHeader()))
      .bindToScrollable([this.editorScroller]).backgroundColor($r('app.color.canvas'))
  }

  navigationMaterial(): uiMaterial.ImmersiveMaterial {
    // ArkUI's material level is device-adaptive by definition. ADAPTIVE belongs
    // to hdsMaterial, not uiMaterial.ImmersiveOptions. Do not force a fixed level.
    const feedback: uiMaterial.LightEffectOptions = {};
    const options: uiMaterial.ImmersiveOptions = { style: uiMaterial.ImmersiveStyle.ULTRA_THIN,
      colorInvert: true, interactive: !this.reducedMotion, lightEffect: this.reducedMotion ? null : feedback, applyShadow: true };
    return new uiMaterial.ImmersiveMaterial(options);
  }
  private tabScroller(index: number): Scroller {
    if (index === 0) {
      return this.homeScroller;
    }
    if (index === 1) {
      return this.projectScroller;
    }
    if (index === 2) {
      return this.calendarScroller;
    }
    if (index === 3) {
      return this.entriesScroller;
    }
    return this.meScroller;
  }

  navStyle(normal: Resource, selected: Resource, title: string): BottomTabBarStyle {
    const font: Font = { size: 12, weight: FontWeight.Medium };
    const labels: LabelStyle = { font: font, maxLines: 1, selectedColor: $r('app.color.accent'), unselectedColor: $r('app.color.text_secondary') };
    const icons: TabBarIconStyle = { selectedColor: $r('app.color.accent'), unselectedColor: $r('app.color.text_secondary') };
    const symbols: TabBarSymbol = {
      normal: new SymbolGlyphModifier(normal),
      selected: new SymbolGlyphModifier(selected)
    };
    return BottomTabBarStyle.of(symbols, title).labelStyle(labels).iconStyle(icons).layoutMode(LayoutMode.VERTICAL);
  }
  private showsAdd(index: number): boolean {
    return (index === 1 && this.canWriteProject()) ||
      (index === 3 && this.canWriteFinance()) ||
      (index === 4 && this.meSection === 'contacts');
  }

  private addFromTab(index: number): void {
    if (!this.visible || this.locked || this.busy || this.tab !== index || !this.showsAdd(index)) {
      return;
    }
    if (index === 1) {
      this.openProjectAction('new');
    } else {
      this.openEditor(index === 3 ? 'entry' : 'contact');
    }
  }

  @Builder
  pageContent(index: number) {
    Column() {
      Stack({ alignContent: Alignment.BottomEnd }) {
        Scroll(this.tabScroller(index)) {
          Column() {
            if (this.ledgerHint) {
              Text(this.ledgerHint).fontSize(12).lineHeight(18).fontColor($r('app.color.text_secondary'))
                .width('100%').margin({ bottom: 12 }).accessibilityText('账套' + this.ledgerHint)
            }
            this.status()
            if (index === 0 && this.drafts.length) {
              Text(this.drafts.length + ' 份草稿待处理')
                .fontSize(13).fontColor($r('app.color.warning_text')).width('100%').margin({ bottom: 12 })
            }
            if (index === 0) {
              this.overview()
            } else if (index === 1) {
              this.projectsView()
            } else if (index === 2) {
              WorkspaceCalendar({ active: this.tab === 2, requestedDay: this.calendarDay, requestedEpoch: this.calendarEpoch,
                onTax: (eventId: string) => { this.openTax(eventId); },
                onOrders: () => { this.openNetwork(); }, onProject: (projectId: string) => { this.openProjectLifecycle(projectId); } })
            } else if (index === 3) {
              if (this.canReadFinance()) { this.entriesView() }
              else { LedgerEmpty({ title: '当前账号暂无流水查看权限' }) }
            } else {
              this.meView()
            }
          }.width('100%').constraintSize({ maxWidth: 760 })
            .padding({ left: this.pageGutter(), right: this.pageGutter(), top: this.safeTop + TITLE_BAR_HEIGHT + 12,
              bottom: this.safeBottom + (this.showsAdd(index) ? 166 : 100) })
            .alignItems(HorizontalAlign.Start)
        }.width('100%').height('100%').align(Alignment.Top).scrollBar(BarState.Auto)
        if (this.showsAdd(index)) {
          Button({ type: ButtonType.Circle }) {
            SymbolGlyph($r('sys.symbol.plus')).fontSize(25).fontColor([$r('app.color.contract_on_action')])
              .accessibilityLevel('no')
          }.width(54).height(54).padding(0).backgroundColor($r('app.color.contract_action'))
            .shadow(ShadowStyle.OUTER_DEFAULT_SM).margin({ right: 20, bottom: this.safeBottom + 88 })
            .enabled(!this.busy).accessibilityText(index === 1 ? '新建项目' : index === 3 ? '记一笔' : '新建往来方')
            .onClick(() => { this.addFromTab(index); })
        }
      }.width('100%').constraintSize({ maxWidth: 760 }).layoutWeight(1)
    }.width('100%').height('100%')
      .linearGradient({ angle: 180, colors: [
        [$r('app.color.home_sky'), 0],
        [index === 0 ? $r('app.color.home_lilac') : $r('app.color.canvas'), 0.15],
        [index === 0 ? $r('app.color.home_mist') : $r('app.color.canvas'), 0.28],
        [$r('app.color.canvas'), 0.46]
      ] })
  }
  @Builder
  receiptSourceSheet() {
    if (this.captureCloudOpen) {
      DrivePicker({ maxSelection: 1, voucherOnly: true, onClose: () => { this.captureCloudOpen = false; },
        onChoose: (files: Attachment[]) => { if (files.length) this.captureReceipt(files[0]); } })
    } else {
      Column({ space: 14 }) {
        Row() {
          LedgerHeading({ title: '添加发票', subtitle: '选择原件后，用豆包识别票号、金额和税额' }).layoutWeight(1)
          PageGuide({ topic: 'invoice' })
        }.width('100%')
        Button('从手机上传').width('100%').height(48).fontColor($r('app.color.contract_on_action'))
          .backgroundColor($r('app.color.contract_action')).onClick(() => {
            this.receiptSourceVisible = false; this.startReceiptCapture();
          })
        Button('从工作云盘选').width('100%').height(48).fontColor($r('app.color.accent'))
          .backgroundColor($r('app.color.accent_container')).onClick(() => { this.captureCloudOpen = true; })
      }.width('100%').padding(20)
    }
  }
  @Builder
  aiTaskSheet() {
    Scroll() {
      Column({ space: 12 }) {
        Row() {
          Text('AI 任务').fontSize(21).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
          PageGuide({ topic: 'tasks' })
          Button() { SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(20).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no') }
            .width(44).height(44).backgroundColor(Color.Transparent).accessibilityText('刷新 AI 任务')
            .onClick(() => { this.refreshTasks(); })
        }.width('100%')
        if (this.taskMessage) {
          Text(this.taskMessage).fontSize(13).lineHeight(21).fontColor($r('app.color.warning_text')).width('100%')
        }
        ForEach(this.taskRows, (row: DataRecord) => {
          Column({ space: 8 }) {
            Text(text(row, 'title') || (text(row, 'kind') === 'assessment' ? '项目评估' : text(row, 'kind') === 'planner' ? 'AI 组队' : text(row, 'kind') === 'naming' ? '云盘整理' : '票据识别'))
              .fontSize(16).lineHeight(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
            Text(this.taskState(row) + (text(row, 'progress') ? ' · ' + text(row, 'progress') : ''))
              .fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
            Row({ space: 10 }) {
              if (['queued', 'running'].includes(text(row, 'status'))) {
                Button('停止任务').height(44).fontColor($r('app.color.contract_danger')).backgroundColor($r('app.color.contract_danger_surface'))
                  .enabled(!this.activeTaskId).onClick(() => { this.taskAction(row, 'cancel'); })
              } else {
                Button('查看与核对').height(44).layoutWeight(1).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
                  .enabled(!this.activeTaskId).onClick(() => { this.taskAction(row, 'open'); })
                Button('移除').height(44).fontColor($r('app.color.text_secondary')).backgroundColor(Color.Transparent)
                  .enabled(!this.activeTaskId).onClick(() => { this.taskAction(row, 'remove'); })
              }
            }.width('100%')
          }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(16)
        }, (row: DataRecord) => text(row, 'id') + ':' + text(row, 'status'))
        if (!this.taskRows.length) { LedgerEmpty({ title: '当前没有任务' }) }
      }.width('100%').padding({ left: 20, right: 20, top: 12, bottom: 28 })
    }.width('100%').align(Alignment.Top)
  }
  private workspaceTitle(): string {
    if (this.tab === 1) {
      return '项目';
    }
    if (this.tab === 2) {
      return '工作日历';
    }
    if (this.tab === 3) {
      return '流水';
    }
    if (this.tab === 4) {
      return this.meSection ? this.meSectionTitle() : '我的';
    }
    return '柏应';
  }

  @Builder
  workspaceToolbar() {
    Row({ space: 8 }) {
      if (this.tab === 4 && this.meSection) {
        LedgerBackButton({ label: '返回我的', onBack: () => { this.closeMeSection(); } })
      }
      Row({ space: 10 }) {
        Text(this.workspaceTitle()).maxLines(1).minFontSize(14).maxFontSize(this.tab === 4 && this.meSection ? 20 : 24)
          .fontWeight(FontWeight.Bold).fontColor($r('app.color.text_primary')).flexShrink(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (this.tab === 1) {
          Text(String(this.references('project').length)).fontSize(14).fontColor($r('app.color.text_secondary'))
            .accessibilityText('共 ' + this.references('project').length + ' 个项目')
        }
      }.layoutWeight(1).justifyContent(FlexAlign.Start)
      PageGuide({ glass: true, topic: this.workspaceGuideTopic() })
      if (this.tab === 4 && this.meSection === 'contacts' && !this.locked && this.visible && app.client.session.isWorkspaceOwner) {
        EnterpriseEntry({ scene: 'search', compact: true, lookupText: this.contactsQuery })
      }
      if (this.tab !== 4 || !this.meSection) {
        if (this.canUseAiTasks() && this.taskBadge() > 0) {
          Button({ type: ButtonType.Circle }) {
            Stack({ alignContent: Alignment.TopEnd }) {
              SymbolGlyph($r('sys.symbol.checkmark')).fontSize(20).fontColor([$r('app.color.accent')])
                .width(38).height(38).accessibilityLevel('no')
              Text(this.taskBadge() > 99 ? '99+' : String(this.taskBadge())).fontSize('10vp')
                .fontWeight(FontWeight.Bold).fontColor($r('app.color.contract_on_action'))
                .backgroundColor($r('app.color.contract_action')).borderRadius(9)
                .constraintSize({ minWidth: 16, minHeight: 16 }).padding({ left: 3, right: 3 })
                .textAlign(TextAlign.Center).accessibilityLevel('no')
            }
          }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
            .accessibilityText('AI 任务 ' + this.taskBadge() + ' 项').onClick(() => {
              this.taskMessage = ''; this.taskSheetVisible = true; this.refreshTasks();
            }).bindSheet($$this.taskSheetVisible, this.aiTaskSheet, { height: SheetSize.LARGE, backgroundColor: $r('app.color.canvas') })
        }
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial()).enabled(!this.busy)
          .onClick(async () => { this.busy = true; await this.refresh(); this.busy = false; })
          .accessibilityText('刷新云端账套')
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: this.tab === 4 && this.meSection ? 12 : 20, right: 16 })
  }

  build() {
    if (!this.visible || (this.locked && this.resuming)) {
      Stack({ alignContent: Alignment.Center }) {
        LaunchMark({ edgeVp: this.getUIContext().px2vp(LAUNCH_EDGE_PX),
          motionEnabled: this.ready && this.visible && this.resuming && !this.reducedMotion })
        Column() {
          Text('柏应').margin({ top: 18 }).fontColor($r('app.color.accent'))
          if (this.visible && this.resuming && this.workspaceAddress) {
            Text('正在核对工作室…').margin({ top: 10 }).fontSize(13).fontColor($r('app.color.text_secondary'))
          }
        }.width('100%').position({ x: 0, y: '50%' }).translate({ y: this.getUIContext().px2vp(LAUNCH_EDGE_PX / 2) })
      }
        .height('100%').width('100%').backgroundColor($r('app.color.canvas'))
    } else if (this.locked) {
      Column() {
        HdsNavigation() {
          this.loginView()
        }.width('100%').height('100%').mode(NavigationMode.Stack).hideBackButton(true)
          .titleMode(HdsNavigationTitleMode.MINI).titleBar(harmonyTitleBar((): void => this.signInHeader()))
          .bindToScrollable([this.loginScroller]).backgroundColor(Color.Transparent)
      }.width('100%').height('100%').padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
        .linearGradient({ angle: 180, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
    } else {
      Column() {
        HdsNavigation(this.paths) {
          HdsTabs({ index: this.tab }) {
            TabContent() { this.pageContent(0) }.tabBar(this.navStyle($r('sys.symbol.house'), $r('sys.symbol.house_fill'), '总览'))
            TabContent() { this.pageContent(1) }.tabBar(this.navStyle($r('sys.symbol.folder'), $r('sys.symbol.folder_fill'), '项目'))
            TabContent() { this.pageContent(2) }.tabBar(this.navStyle($r('sys.symbol.calendar'), $r('sys.symbol.calendar_fill'), '日历'))
            TabContent() { this.pageContent(3) }.tabBar(this.navStyle($r('sys.symbol.list_bullet_square'), $r('sys.symbol.list_bullet_square_fill'), '流水'))
            TabContent() { this.pageContent(4) }.tabBar(this.navStyle($r('sys.symbol.person'), $r('sys.symbol.person_fill'), '我的'))
          }.width('100%').height('100%').barPosition(BarPosition.End).vertical(false).scrollable(false)
            .barOverlap(true).barHeight(62).animationDuration(this.reducedMotion ? 0 : 220)
            .barFloatingStyle({ barSideMargin: 16, barBottomMargin: this.safeBottom + 12, adaptToHandedness: true, gradientMask: { maskColor: $r('app.color.canvas'), maskHeight: this.safeBottom + 86 },
              systemMaterialEffect: { materialType: hdsMaterial.MaterialType.IMMERSIVE, materialLevel: hdsMaterial.MaterialLevel.ADAPTIVE } })
            .onChange((index: number) => { this.tab = index; this.message = ''; if (index === 0) this.refreshHome(); })
        }.mode(NavigationMode.Stack).hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI)
          .titleBar(harmonyTitleBar((): void => this.workspaceToolbar()))
          .bindToScrollable([this.tabScroller(this.tab)]).navDestination(this.recordDestination)
          .width('100%').height('100%').backgroundColor(Color.Transparent)
          .bindSheet($$this.receiptSourceVisible, this.receiptSourceSheet, { height: SheetSize.LARGE, backgroundColor: $r('app.color.canvas') })
      }.width('100%').height('100%').padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
        .linearGradient({ angle: 180, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.home_sky'), 0.08], [$r('app.color.canvas'), 0.36]] })
        .bindSheet($$this.editorVisible, this.editor, { height: SheetSize.LARGE, showClose: false, dragBar: true,
          backgroundColor: $r('app.color.canvas'), onWillDismiss: (action: DismissSheetAction) => { this.closeEditor(action); } })
    }
  }
}
