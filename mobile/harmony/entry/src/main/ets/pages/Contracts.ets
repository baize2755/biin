import { AttachmentThumbnail } from '../components/AttachmentThumbnail';
import { HdsNavigation, HdsNavigationTitleMode, HdsNavDestination } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { EnterpriseEntry } from '../components/EnterpriseEntry';
import { reviewAccess, pendingScreening } from '../core/Studio';
import { LedgerBackButton, LedgerMenuRow } from '../components/LedgerUI';
import { addonsForProject } from '../core/ProjectAddons';
import {LifeMilestonePreset} from '../components/ProjectMilestonePreset';
// Contract experience 1.3.2 · API26 · preserve installed signing configuration
import { router, uiMaterial } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { scanBarcode, scanCore } from '@kit.ScanKit';
import { appController as app } from '../services/AppController';
import { chooseContractFile, chooseAttachment } from '../services/HarmonyServices';
import { DataRecord, Draft, text, formatMoney, localDate, parseCents, LedgerError } from '../core/LedgerCore';
import { contractTotals } from '../core/ContractSummary';
import { CONTRACT_STATES, PARTY_KEYS, PARTY_LABELS, newContract, copyRecord, recordArray, stringValues, contractForm, buildContract, autofillContract, bindingKeys, bindingLabel, addTemplateField, templateUsage, paymentSources, allocationAvailable, buildContractEvent } from '../core/ContractForms';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';
import { FormDate } from '../components/FormFields';
import { ContractField, ContractNote, ContractHeading, ContractInfo, ContractPicker } from '../components/ContractFields';
import { baseContractIssue, dueMilestones, mergeLocatedFields } from '../core/ContractPresentation';
import { ContractLabelParams, contractForLabel, parseContractLabel } from '../core/ContractLabels';

interface ContractParams { projectId?: string; addonId?: string; contractId?: string; }
interface FileParams { id: string; name: string; }
@Entry
@Component
struct Contracts {
  @StorageLink('locked') @Watch('privacyChanged') locked: boolean = true;
  @StorageLink('reducedMotion') reducedMotion: boolean = false;
  @StorageLink('appVisible') @Watch('visibilityChanged') visible: boolean = true;
  @StorageLink('dataEpoch') @Watch('reloadView') epoch: number = 0;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State records: DataRecord[] = [];
  @State mode: string = 'list';
  @State section: string = 'contracts';
  @State stage: string = 'base';
  @State query: string = '';
  @State projectId: string = '';
  @State status: string = '全部状态';
  @State templateScope: string = '常用模板';
  @State selectedId: string = '';
  @State signatureChecks: DataRecord[] = [];
  private signatureTimer: number = -1;
  private signatureLoading: boolean = false;
  private signaturePageShown: boolean = false;
  @State busy: boolean = false;
  @State message: string = '';
  @State limit: number = 50;
  @State form: Record<string,string> = {};
  @State fillValues: Record<string,string> = {};
  @State milestones: DataRecord[] = [];
  @State working: DataRecord = {};
  @State template: DataRecord = {};
  @State templateInfo: DataRecord = {};
  @State eventRecord: DataRecord = {};
  @State eventValues: Record<string,string> = {};
  @State eventAttachments: DataRecord[] = [];
  @State manualParagraph: number = 0;
  @State manualOriginal: string = '';
  @State manualLabel: string = '';
  @State manualBinding: string = '';
  @State manualStart: number = -1;
  @State paragraphQuery: string = '';
  @State paragraphLimit: number = 100;
  @State deleteReason: string = '';
  @State company: DataRecord = {};
  @State defaults: DataRecord = {};
  @State generationUncertain: boolean = false;
  @State rootTab: number = 0;
  @State detailTab: number = 0;
  @State taskScope: string = '待跟进';
  @State sheetVisible: boolean = false;
  @State sheetKind: string = '';
  @State filterProject: string = '';
  @State filterStatus: string = '全部状态';
  @State selectionTarget: string = '';
  @State selectionQuery: string = '';
  @State mappingIndex: number = -1;
  @State mappingName: string = '';
  @State mappingError: string = '';
  @State mappingBinding: string = '';
  @State mappingEnabled: boolean = true;
  @State clauseText: string = '';
  @State clauseError: string = '';
  @State manualExpanded: boolean = false;
  @State noticeKind: string = 'info';
  @State formErrors: Record<string,string> = {};
  private editorBaseline: string = '';
  private mappingBaseline: string = '';
  private paths: NavPathStack = new NavPathStack();
  private listScrollers: Scroller[] = [new Scroller(), new Scroller(), new Scroller()];
  private editScroller: Scroller = new Scroller();
  private detailScroller: Scroller = new Scroller();
  private templateScroller: Scroller = new Scroller();
  private eventScroller: Scroller = new Scroller();
  private companyScroller: Scroller = new Scroller();
  private pendingAddon:string='';
  private pendingContract:string='';
  private originalJSON: string = '';
  private scope: string = '';
  private generation: number = 0;
  private dateOpen: boolean = false;
  private context: common.UIAbilityContext | undefined = undefined;
  aboutToAppear(): void {
    const params = router.getParams() as ContractParams;
    this.projectId = params && typeof params.projectId === 'string' ? params.projectId : '';
    this.pendingAddon=params&&typeof params.addonId==='string'?params.addonId:'';
    this.pendingContract=params&&typeof params.contractId==='string'?params.contractId:'';
    this.context = getContext(this) as common.UIAbilityContext; this.scope = app.scope; this.reloadView();this.consumeAddonRoute();
  }
  onPageShow(): void { this.signaturePageShown = true; this.refresh().then(()=>{this.consumeAddonRoute();}); this.pollSignatures(); }
  onPageHide(): void { this.signaturePageShown = false; this.stopSignatureTimer(); }
  aboutToDisappear(): void { this.onPageHide(); this.generation++; }
  onBackPress(): boolean { this.back(); return true; }
  privacyChanged(): void { if (this.locked || this.scope !== app.scope) { this.records = []; this.form = {}; this.fillValues = {}; this.template = {}; this.templateInfo = {}; this.clauseText = ''; this.clauseError = ''; this.company = {}; this.eventRecord = {}; this.eventValues = {}; this.eventAttachments = []; this.milestones = []; this.working = {}; this.defaults = {}; this.originalJSON = ''; this.selectedId = ''; this.signatureChecks = []; this.stopSignatureTimer(); this.message = ''; this.busy = false; this.go('list'); this.closeSheet(); this.formErrors = {}; this.generation++; } }
  active(): boolean { return !this.locked && !!this.scope && this.scope === app.scope; }
  reloadView(): void { if (this.active()) this.records = app.snapshot.records.slice(); }
  async run(action: () => Promise<void>): Promise<void> {
    if (this.busy || !this.active()) return;
    this.busy = true; const generation = this.generation;
    try { await action(); }
    catch (error) { if (this.active() && generation === this.generation) { this.message = (error as Error).message; this.noticeKind = 'error'; } if ((error as LedgerError).status === 401) app.lock(); }
    finally { if (generation === this.generation) this.busy = false; }
  }
  async refresh(): Promise<void> {
    await this.run(async (): Promise<void> => {
      await app.refresh(); if (!this.active()) return; this.reloadView();
      if (!Object.keys(this.defaults).length) { const info = await app.client.mobileInfo(); if (!this.active()) return; this.defaults = info['defaults'] ? info['defaults'] as DataRecord : {}; }
      if (this.generationUncertain) { this.generationUncertain = false; this.message = '已重新读取合同历史，请先核对是否已生成填写版或签署原件。'; }
    });
  }
  async confirm(title: string, message: string, affirmative: string): Promise<boolean> {
    const generation = this.generation;
    try { const result = await this.getUIContext().getPromptAction().showDialog({title:title,message:message,buttons:[{text:'继续保留',color:$r('app.color.text_secondary')},{text:affirmative,color:$r('app.color.accent')}]}); return result.index === 1 && this.active() && generation === this.generation; }
    catch (_) { return false; }
  }
  async back(): Promise<void> {
    if (this.busy) { this.message = '正在处理，请稍候'; return; }
    if (this.sheetIs('clause')) { if (await this.leaveClause()) this.closeSheet(); return; }
    if (this.sheetIs('mapping')) { if (this.mappingBaseline !== JSON.stringify([this.mappingName,this.mappingBinding,this.mappingEnabled]) && !(await this.confirm('放弃字段调整？','这次尚未确认的调整会丢弃。','放弃调整'))) return; this.closeSheet(); return; }
    if (this.sheetIs('selection')) { this.closeSheet(); return; }
    if (this.sheetIs('filters')) { this.closeSheet(); return; }
    if (this.hasUnsavedChanges() && !(await this.confirm('保留这次填写？','返回会放弃尚未保存的修改。','放弃并返回'))) return;
    this.generation++;
    if (this.mode === 'list') { router.back(); return; }
    const names: string[] = this.paths.getAllPathName();
    if (names.length > 1) this.paths.pop(); else this.paths.clear();
    const after: string[] = this.paths.getAllPathName();
    this.mode = after.length ? after[after.length-1] : 'list'; this.message = ''; this.editorBaseline = '';
  }
  list(kind: string): DataRecord[] { return this.records.filter((r: DataRecord) => text(r,'kind') === kind); }
  label(id: string): string { return text(this.records.find((r: DataRecord) => text(r,'id') === id) || {}, 'name') || '未关联'; }
  selected(): DataRecord { return this.records.find((r: DataRecord) => text(r,'id') === this.selectedId) || {}; }
  contracts(): DataRecord[] {
    const needle = this.query.trim().toLowerCase();
    return this.list('contract').filter((r: DataRecord) => (!this.projectId || text(r,'projectId') === this.projectId) && (this.status === '全部状态' || text(r,'status') === this.status) && (!needle || [text(r,'name'),text(r,'code'),text(r,'bodyNumber'),this.label(text(r,'projectId')),this.label(text(r,'contactId'))].join(' ').toLowerCase().includes(needle)));
  }
  templates(): DataRecord[] { return this.list('contractTemplate').filter((r: DataRecord) => (this.templateScope === '全部模板' || (this.templateScope === '已归档' ? r['archived'] === true : r['archived'] !== true)) && (!this.query.trim() || text(r,'name').includes(this.query.trim()))); }
  allMilestones(): DataRecord[] {
    const result: DataRecord[] = [];
    for (const c of this.list('contract')) { let position = 0; for (const item of recordArray(c,'milestones')) { const row = copyRecord(item); row['contractId'] = text(c,'id'); row['contractName'] = text(c,'name'); row['position'] = position++; result.push(row); } }
    return result;
  }
  projectOptions(): SelectOption[] { const options: SelectOption[] = [{ value: '全部项目' }]; for (const r of this.list('project')) options.push({ value: text(r,'code') + ' · ' + text(r,'name') }); return options; }
  options(values: string[]): SelectOption[] { return values.map((value: string): SelectOption => { return { value: value }; }); }
  selectionOptions(kind: string, first: string): SelectOption[] { const values: SelectOption[] = [{ value: first }]; for (const r of this.list(kind)) values.push({ value: text(r,'name') }); return values; }
  templateCandidates(): DataRecord[] { return this.list('contractTemplate').filter((r: DataRecord) => !pendingScreening(r) && (r['archived'] !== true || text(r,'id') === this.form['templateId']) && (text(r,'role') === '通用' || text(r,'role') === this.form['role'])); }
  templateOptions(): SelectOption[] { const values: SelectOption[] = [{ value: '先建台账，稍后选模板' }]; for (const r of this.templateCandidates()) values.push({ value: text(r,'name') }); return values; }
  activeTemplate(): DataRecord { return this.records.find((r: DataRecord) => text(r,'id') === this.form['templateId'] && text(r,'kind') === 'contractTemplate') || {}; }
  fillFields(): DataRecord[] { return recordArray(this.activeTemplate(),'fields').filter((r: DataRecord) => r['enabled'] !== false); }
  setForm(key: string, value: string): void { const next: Record<string,string> = JSON.parse(JSON.stringify(this.form)) as Record<string,string>; next[key] = value; this.form = next; }
  setFill(key: string, value: string): void { const next: Record<string,string> = JSON.parse(JSON.stringify(this.fillValues)) as Record<string,string>; next[key] = value; this.fillValues = next; }
  setEvent(key: string, value: string): void { const next: Record<string,string> = JSON.parse(JSON.stringify(this.eventValues)) as Record<string,string>; next[key] = value; this.eventValues = next; }
  setTemplate(key: string, value: Object): void { const next = copyRecord(this.template); next[key] = value; this.template = next; }
  setCompany(key: string, value: Object): void { const next = copyRecord(this.company); next[key] = value; this.company = next; }
  private consumeAddonRoute():void{
    if(!this.active()||this.busy||this.mode!=='list')return;
    if(this.pendingContract){
      const record=this.list('contract').find((row:DataRecord)=>text(row,'id')===this.pendingContract);
      if(!record)return;
      this.pendingContract='';this.pendingAddon='';this.openContract(record);
    }else if(this.pendingAddon){
      const addon=addonsForProject(this.records,this.projectId).find((row:DataRecord)=>text(row,'id')===this.pendingAddon);
      if(!addon)return;
      this.pendingAddon='';this.editContract(undefined,addon);
    }
  }
  private contractAddons():DataRecord[]{return addonsForProject(this.records,this.form['projectId']);}
  private mainContracts():DataRecord[]{
    return this.list('contract').filter((row:DataRecord)=>!text(row,'addonId')&&text(row,'id')!==text(this.working,'id')&&
      text(row,'projectId')===this.form['projectId']&&text(row,'contactId')===this.form['contactId']&&text(row,'role')===this.form['role']);
  }
  private optionalOptions(rows: DataRecord[], placeholder: string): SelectOption[] {
    const options: SelectOption[] = [{ value: placeholder }];
    return options.concat(rows.map((row: DataRecord): SelectOption => ({ value: text(row, 'name') })));
  }
  editContract(record?: DataRecord, addon?:DataRecord): void {
    if (this.busy || !this.active()) return; this.generation++;
    this.working = record ? copyRecord(record) : newContract(util.generateRandomUUID(), this.projectId);
    if(!record&&addon){
      this.working['addonId']=text(addon,'id');
      this.working['name']=text(addon,'name')+' · 增补合同';
      this.working['amount']=text(addon,'quotedAmount');
      this.working['depositRate']='';
      const project=this.list('project').find((row:DataRecord)=>text(row,'id')===text(addon,'projectId'));
      if(project){this.working['contactId']=text(project,'contactId');this.working['rate']=text(project,'rate');}
    }
    this.originalJSON = record ? JSON.stringify(record) : ''; this.form = contractForm(this.working); this.fillValues = stringValues(this.working,'values');
    this.milestones = recordArray(this.working,'milestones'); this.stage = 'base'; this.formErrors = {}; this.go('edit'); this.message = '';
  }
  selectTemplate(index: number): void {
    this.setForm('templateId', index ? text(this.templateCandidates()[index-1],'id') : '');
    const values: Record<string,string> = {}; for (const field of recordArray(this.activeTemplate(),'fields')) values[text(field,'id')] = text(field,'original'); this.fillValues = values;
  }
  async fill(replace: boolean = false): Promise<void> {
    if (replace && !(await this.confirm('重新带入所有映射字段？','会覆盖已有的手动填写，请确认合同金额与双方资料已核对。','重新带入'))) return;
    const contract = copyRecord(this.working); for (const key of Object.keys(this.form)) contract[key] = this.form[key];
    this.fillValues = autofillContract(contract, this.fillFields(), this.records, this.fillValues, replace); this.message = '已带入可用的双方资料和金额；公司地址、开户行未核验时会跳过。请逐项检查。';
  }
  addMilestone(): void { const milestone: DataRecord = { id:util.generateRandomUUID(),name:'',amount:'0',dueDate:'',condition:'',done:false }; this.milestones = this.milestones.concat([milestone]); }
  setMilestone(index: number, key: string, value: Object): void { this.milestones = this.milestones.map((r: DataRecord, at: number): DataRecord => { const next = copyRecord(r); if (index === at) next[key] = value; return next; }); }
  async saveContract(generate: boolean = false): Promise<void> {
    if (this.busy || !this.active()) return;
    const issue = baseContractIssue(this.form,this.records);
    if (issue) { const errors: Record<string,string> = {}; errors[issue.field] = issue.message; this.formErrors = errors; this.stage = 'base'; this.message = issue.message; this.noticeKind = 'error'; this.toTop(); return; }
    await this.run(async (): Promise<void> => {
      const record = buildContract(this.working,this.form,this.fillValues,this.milestones,this.records);
      this.message = await app.save(record,this.originalJSON); if (!this.active()) return;
      this.reloadView(); const pending: Draft[] = await app.store.list(app.scope);
      if (pending.some((d: Draft) => d.id === text(record,'id'))) return;
      this.selectedId = text(record,'id'); this.detailTab = 0; this.noticeKind = 'success'; this.go('detail'); this.originalJSON = '';
    });
    if (generate && this.mode === 'detail' && !this.busy) await this.generateWord();
  }
  async generateWord(): Promise<void> {
    if (this.generationUncertain || !text(this.selected(),'templateId')) { this.message = '请先选择并保存模板，或刷新核对上次生成结果'; return; }
    if (!(await this.confirm('生成填写版Word？','请确认所有替换字段已核对。将新增归档版本，原模板不会改写。','生成并归档'))) return;
    await this.run(async (): Promise<void> => {
      this.generationUncertain = true;
      const response = await app.client.contractAction('generate',this.selectedId);
      if (!this.active()) return;
      if (response['archived'] !== true) throw new LedgerError('尚未确认填写版归档，请刷新合同历史');
      await app.refresh(); this.reloadView(); this.generationUncertain = false;
      this.message = '填写版Word已归档，可在合同历史直接预览或保存原件。';
    });
  }
  async uploadTemplate(): Promise<void> {
    await this.run(async (): Promise<void> => {
      if (!this.context) return; const result = await chooseContractFile(this.context,app.client,'upload-template'); if (!result || !this.active()) return;
      this.template = result['record'] as DataRecord; this.templateInfo = result['info'] as DataRecord; this.originalJSON = ''; this.manualParagraph = 0; this.paragraphQuery = ''; this.paragraphLimit = 20; this.manualExpanded = false; this.go('template'); this.message = '原件已上传，请核对模板字段后保存';
    });
  }
  async editTemplate(record: DataRecord): Promise<void> {
    await this.run(async (): Promise<void> => {
      const info = await app.client.contractAction('template-info',text(record,'id')); if (!this.active()) return;
      this.template = copyRecord(record); this.templateInfo = info; this.originalJSON = JSON.stringify(record); this.manualParagraph = 0; this.manualStart = -1; this.manualOriginal = ''; this.manualLabel = ''; this.paragraphQuery = ''; this.paragraphLimit = 20; this.manualExpanded = false; this.go('template'); this.message = '';
    });
  }
  async analyzeTemplate(): Promise<void> {
    await this.run(async (): Promise<void> => {
      const result = await app.client.contractAction('analyze',this.template); if (!this.active() || this.mode !== 'template') return;
      if (!Array.isArray(result['fields'])) throw new LedgerError('未取得完整模板字段');
      this.setTemplate('fields', mergeLocatedFields(recordArray(this.template,'fields'),recordArray(result,'fields'))); this.setTemplate('recognition', text(result,'model')); this.noticeKind = 'success'; this.message = '识别完成，已有字段设置已保留，请核对新增项。';
    });
  }
  paragraphs(): DataRecord[] { return recordArray(this.templateInfo,'paragraphs').filter((r: DataRecord) => !!text(r,'text').trim() || recordArray(this.template,'textEdits').some((e:DataRecord)=>e['index']===r['index'] && e['part']===r['part'])); }
  filteredParagraphs(): DataRecord[] { return this.paragraphs().filter((r: DataRecord) => !this.paragraphQuery || text(r,'text').includes(this.paragraphQuery)); }
  paragraph(): DataRecord { return this.paragraphs()[this.manualParagraph] || {}; }
  chooseParagraph(row: DataRecord): void { this.manualParagraph = this.paragraphs().findIndex((r: DataRecord) => text(r,'part') === text(row,'part') && r['index'] === row['index']); this.manualStart = -1; }
  occurrences(): number[] { const result: number[] = []; const source = text(this.paragraph(),'text'); if (!this.manualOriginal) return result; let at = source.indexOf(this.manualOriginal); while (at >= 0 && result.length < 100) { result.push(at); at = source.indexOf(this.manualOriginal,at + Math.max(1,this.manualOriginal.length)); } return result; }
  occurrenceOptions(): SelectOption[] { const values: SelectOption[] = [{value:'请选择原文出现位置'}]; for(const at of this.occurrences()) values.push({value:'第 ' + (at + 1) + ' 个字符起'}); return values; }
  addField(): void {
    try { const positions = this.occurrences(); const start = this.manualStart >= 0 ? this.manualStart : positions.length === 1 ? positions[0] : -1;
      this.template = addTemplateField(this.template,this.paragraph(),this.manualOriginal,this.manualLabel,start,this.manualBinding,util.generateRandomUUID()); this.manualOriginal = ''; this.manualLabel = ''; this.manualStart = -1; this.message = '已添加定位字段，保存时会再次核验原文';
    } catch (error) { this.message = (error as Error).message; }
  }
  setTemplateField(index: number, key: string, value: Object): void { const fields = recordArray(this.template,'fields').map((r: DataRecord,at: number): DataRecord => { const next = copyRecord(r); if (at === index) next[key] = value; return next; }); this.setTemplate('fields',fields); }
  openClause(): void {
    this.clauseText = text(this.paragraph(),'text'); this.clauseError = ''; this.showSheet('clause');
  }
  async leaveClause(): Promise<boolean> {
    return this.clauseText === text(this.paragraph(),'text') || await this.confirm('放弃本段改字？','已应用到草稿的其他段落会保留。','放弃本段');
  }
  async applyClause(): Promise<void> {
    await this.run(async (): Promise<void> => {
      const p = this.paragraph();
      const change: DataRecord = { 'part':p['part'], 'index':p['index'], 'before':text(p,'text'), 'after':this.clauseText };
      const payload: DataRecord = { 'template':this.template, 'change':change };
      try {
        const result = await app.client.contractAction('edit-text',payload);
        if (!this.active() || !this.sheetIs('clause')) return;
        this.template = result['record'] as DataRecord; this.templateInfo = result['info'] as DataRecord;
        this.manualOriginal = ''; this.manualStart = -1; this.closeSheet();
        this.message = '本段修改已应用，保存模板后生效'; this.noticeKind = 'success';
      } catch (error) { if (this.active()) this.clauseError = (error as Error).message; }
    });
  }
  async saveTemplate(): Promise<void> {
    await this.run(async (): Promise<void> => {
      if (recordArray(this.template,'textEdits').length) {
        const payload: DataRecord = { 'template':this.template };
        if (this.originalJSON) payload['baseline'] = JSON.parse(this.originalJSON) as DataRecord;
        const result = await app.client.contractAction('save-text',payload);
        if (!this.active()) return;
        this.template = result['record'] as DataRecord; this.originalJSON = JSON.stringify(this.template); this.editorBaseline = this.editorValue();
        this.section = 'templates'; this.rootTab = 1; this.go('list');
        this.message = '已保存修订版 Word 模板'; this.noticeKind = 'success';
        try { await app.refresh(); this.reloadView(); } catch (_) { this.message = '修订版已保存，列表可稍后刷新'; }
        return;
      }
      await app.client.contractAction('check-fields',this.template); if (!this.active()) return;
      this.message = await app.save(this.template,this.originalJSON); if (!this.active()) return;
      this.reloadView(); if (!(await app.store.list(app.scope)).some((d: Draft) => d.id === text(this.template,'id'))) { this.section = 'templates'; this.rootTab = 1; this.go('list'); }
    });
  }
  async archiveTemplate(record: DataRecord): Promise<void> { await this.run(async (): Promise<void> => { const next = copyRecord(record); next['archived'] = record['archived'] !== true; next['archivedAt'] = next['archived'] ? new Date().toISOString() : ''; this.message = await app.save(next,JSON.stringify(record)); if (this.active()) this.reloadView(); }); }
  async archiveSelectedTemplate(): Promise<void> {
    if (this.hasUnsavedChanges() && !(await this.confirm('放弃修改并整理模板？','归档或恢复将以已保存的模板为准。','继续整理'))) return;
    await this.run(async (): Promise<void> => {
      const old = this.records.find((r:DataRecord)=>text(r,'id') === text(this.template,'id') && text(r,'kind') === 'contractTemplate'); if (!old) return;
      const next = copyRecord(old); next['archived'] = old['archived'] !== true; next['archivedAt'] = next['archived'] ? new Date().toISOString() : '';
      this.message = await app.save(next,JSON.stringify(old)); if (!this.active()) return; this.reloadView();
      if (!(await app.store.list(app.scope)).some((d:Draft)=>d.id === text(next,'id'))) { this.template = copyRecord(this.records.find((r:DataRecord)=>text(r,'id') === text(next,'id')) || next); this.originalJSON = JSON.stringify(this.template); this.editorBaseline = this.editorValue(); this.noticeKind = 'success'; }
    });
  }
  async deleteRecord(record: DataRecord, reason: string): Promise<void> {
    if (!reason.trim()) { this.message = '请先填写撤销或删除原因'; return; }
    if (!(await this.confirm('确认这次删除？','会记录操作原因。模板原件和原账务流水保留；合同版本与签署原件不支持删除。','确认删除'))) return;
    await this.run(async (): Promise<void> => { this.message = await app.remove(record,reason); if (!this.active()) return; this.reloadView(); this.go(text(record,'kind') === 'contractTemplate' ? 'list' : 'detail'); });
  }
  async toggleMilestone(contractId: string, milestoneId: string, index: number, value: boolean): Promise<void> {
    await this.run(async (): Promise<void> => {
      const old = this.records.find((r: DataRecord) => text(r,'id') === contractId && text(r,'kind') === 'contract'); if (!old) return;
      const record = copyRecord(old); record['milestones'] = recordArray(old,'milestones').map((m: DataRecord,at: number): DataRecord => { const next = copyRecord(m); if (milestoneId ? text(m,'id') === milestoneId : at === index) next['done'] = value; return next; });
      this.message = await app.save(record,JSON.stringify(old)); if (this.active()) this.reloadView();
    });
  }
  stopSignatureTimer(): void {
    if (this.signatureTimer >= 0) clearTimeout(this.signatureTimer);
    this.signatureTimer = -1;
  }

  async pollSignatures(): Promise<void> {
    if (!this.active() || !this.visible || !this.signaturePageShown || this.mode !== 'detail' ||
      !this.selectedId || this.signatureLoading) return;
    this.stopSignatureTimer();
    this.signatureLoading = true;
    const id = this.selectedId;
    const generation = this.generation;
    try {
      const result = await app.client.signatureJobs(id);
      if (!this.active() || id !== this.selectedId || generation !== this.generation) return;
      this.signatureChecks = recordArray(result, 'jobs');
      if (!this.busy && this.signatureNeedsRefresh()) {
        await app.refresh();
        this.reloadView();
      }
    } catch (_) {
      // Keep showing the saved history if status is temporarily unavailable.
    } finally {
      this.signatureLoading = false;
      if (this.active() && this.signaturePageShown && this.mode === 'detail' && this.visible &&
        (id !== this.selectedId || this.signatureNeedsRefresh() || this.signatureChecks.some((job: DataRecord) => ['queued','running'].includes(text(job,'state'))))) {
        this.signatureTimer = setTimeout(() => { this.pollSignatures(); }, 3000);
      }
    }
  }

  signatureNeedsRefresh(): boolean {
    return ['草稿','待签署'].includes(text(this.selected(),'status')) &&
      this.signatureChecks.some((job: DataRecord) => this.signatureVerification(job)['statusUpdated'] === true &&
        Number(job['updatedAt']) > Date.parse(text(this.selected(),'statusChangedAt') || '1970-01-01'));
  }

  signatureFor(event: DataRecord): DataRecord {
    return this.signatureChecks.find((job: DataRecord) => text(job,'eventId') === text(event,'id')) || {};
  }

  signatureVerification(job: DataRecord): DataRecord {
    return job['verification'] ? job['verification'] as DataRecord : {};
  }

  signatureSummary(job: DataRecord): string {
    const state = text(job,'state');
    if (state === 'queued' || state === 'running') return '豆包正在核验签章';
    if (state === 'failed') return text(job,'error') || '核验中断，可继续核验';
    if (state === 'ready') return this.signatureVerification(job)['verified'] === true
      ? '已识别双方签章' : '签章证据不足，请查看原件';
    return '待核验签章';
  }

  async checkSignature(event: DataRecord): Promise<void> {
    await this.run(async (): Promise<void> => {
      const id = this.selectedId;
      const job = this.signatureFor(event);
      const result = text(job,'state') === 'failed'
        ? await app.client.projectAction('retry', { 'jobId':text(job,'id') } as DataRecord)
        : await app.client.checkSignature(id, text(event,'id'));
      if (!this.active() || id !== this.selectedId) return;
      this.rememberSignatureJob(result);
    });
    this.pollSignatures();
  }

  rememberSignatureJob(result: DataRecord): void {
    const job = (result['signatureJob'] || result['job']) as DataRecord;
    if (job && text(job,'id')) {
      this.signatureChecks = [job].concat(this.signatureChecks.filter((row: DataRecord) => text(row,'id') !== text(job,'id')));
      this.message = '签署原件已归档，豆包正在后台核验签章';
    } else {
      this.message = text(result,'signatureMessage') || '签署原件已归档，可在历史中核验签章';
    }
  }

  async changeStatus(status: string): Promise<void> {
    const old = this.selected();
    if (!text(old,'id') || status === text(old,'status') || !CONTRACT_STATES.includes(status)) return;
    if (status === '已终止' && !(await this.confirm('终止此合同？','本次调整会写入合同履约状态。','确认终止'))) return;
    await this.run(async (): Promise<void> => {
      const updated = copyRecord(old);
      updated['status'] = status;
      updated['statusChangedAt'] = new Date().toISOString();
      this.message = await app.save(updated, JSON.stringify(old));
      this.reloadView();
    });
  }

  async signedOriginal(): Promise<void> {
    await this.run(async (): Promise<void> => {
      if (!this.context) return;
      const result = await chooseContractFile(this.context,app.client,'signed',this.selectedId);
      if (!result || !this.active()) return;
      if (result['ok'] !== true) throw new LedgerError('尚未确认签署原件归档，请刷新历史');
      this.rememberSignatureJob(result);
      this.detailTab = 2;
      await app.refresh();
      this.reloadView();
    });
    this.pollSignatures();
  }
  events(): DataRecord[] { return this.list('contractEvent').filter((r: DataRecord) => text(r,'contractId') === this.selectedId).sort((a: DataRecord,b: DataRecord) => text(b,'date').localeCompare(text(a,'date'))); }
  eventName(row: DataRecord): string { const names: Record<string,string> = {"invoice":'发票登记',"payment":'收付款关联',"version":'填写版归档',"signed":'签署原件',"note":'跟进备注'}; return names[text(row,'eventType')] || '合同历史'; }
  openEvent(kind: string, existing?: DataRecord): void {
    if (existing) {
      this.eventRecord = copyRecord(existing);
    } else {
      // API26 requires an explicit type for the new record literal.
      const created: DataRecord = { id:util.generateRandomUUID(),kind:'contractEvent',contractId:this.selectedId,eventType:kind,date:localDate(),number:'',amount:'',color:'蓝字',status:'有效',entryId:'',invoiceEntryId:'',note:'' };
      this.eventRecord = created;
    }
    this.eventValues = {}; const values: Record<string,string> = {}; for(const key of ['date','number','amount','color','status','entryId','invoiceEntryId','note'])values[key] = text(this.eventRecord,key); this.eventValues = values;
    const source = this.records.find((row: DataRecord) => text(row,'kind') === 'entry' &&
      text(row,'id') === text(this.eventRecord,'invoiceEntryId'));
    this.eventAttachments = source ? recordArray(source,'attachments') : recordArray(this.eventRecord,'attachments'); this.originalJSON = existing ? JSON.stringify(existing) : ''; this.deleteReason = ''; this.go('event'); this.message = ''; this.noticeKind = 'info';
  }
  sources(): DataRecord[] { return text(this.eventRecord,'eventType') === 'payment' ? paymentSources(this.selected(),this.records) : this.list('entry').filter((r: DataRecord) => text(r,'projectId') === text(this.selected(),'projectId') && text(r,'contactId') === text(this.selected(),'contactId') && !!text(r,'invoice')); }
  sourceOptions(): SelectOption[] { const values: SelectOption[] = [{value:text(this.eventRecord,'eventType') === 'payment' ? '请选择实际收付款流水' : '独立登记履约发票，不重复记账'}]; for (const r of this.sources()) values.push({value:text(r,'date') + ' / ' + (text(r,'invoice') || text(r,'doc')) + ' / ¥' + text(r,'amount')}); return values; }
  sourceKey(): string { return text(this.eventRecord,'eventType') === 'payment' ? 'entryId' : 'invoiceEntryId'; }
  sourceLabel(): string { const r = this.sources().find((row: DataRecord) => text(row,'id') === this.eventValues[this.sourceKey()]); return r ? (text(r,'invoice') || text(r,'doc')) + ' · ' + text(r,'amount') : '请选择 / 暂不关联'; }
  linkedInvoice(): boolean {
    return text(this.eventRecord,'eventType') === 'invoice' && !!this.eventValues['invoiceEntryId'];
  }
  selectSource(index: number): void {
    const row: DataRecord = index ? this.sources()[index-1] : {};
    const wasLinked = this.linkedInvoice();
    this.setEvent(this.sourceKey(),text(row,'id'));
    if (text(row,'date')) this.setEvent('date',text(row,'date'));
    if (this.linkedInvoice()) {
      this.setEvent('number',text(row,'invoice'));
      const cents = Math.max(0, allocationAvailable(row,this.records,text(this.eventRecord,'id'),'invoice'));
      this.setEvent('amount',(cents / 100).toFixed(2));
      this.eventAttachments = recordArray(row,'attachments');
    } else if (wasLinked) {
      this.eventAttachments = [];
      this.setEvent('amount','');
      this.setEvent('number','');
    }
  }
  available(): string { const source = this.sources().find((r: DataRecord) => text(r,'id') === this.eventValues[this.sourceKey()]); if (!source) return ''; try { return formatMoney(allocationAvailable(source,this.records,text(this.eventRecord,'id'),text(this.eventRecord,'eventType'))); } catch (_) { return ''; } }
  async attachEvent(): Promise<void> { await this.run(async (): Promise<void> => { if (!this.context) return; const file = await chooseAttachment(this.context,app.client); if (file && this.active()) { const attachment: DataRecord = JSON.parse(JSON.stringify(file)) as DataRecord; this.eventAttachments = this.eventAttachments.concat([attachment]); } }); }
  async saveEvent(): Promise<void> { await this.run(async (): Promise<void> => { const record = buildContractEvent(this.eventRecord,this.eventValues,this.selected(),this.records,this.eventAttachments); this.message = await app.save(record,this.originalJSON); if (!this.active()) return; this.reloadView(); if (!(await app.store.list(app.scope)).some((d: Draft) => d.id === text(record,'id'))) { this.noticeKind = 'success'; this.go('detail'); } }); }
  newPayment(): void { const seed: DataRecord = {scope:app.scope,projectId:text(this.selected(),'projectId'),contactId:text(this.selected(),'contactId'),contractId:this.selectedId,addonId:text(this.selected(),'addonId')}; AppStorage.setOrCreate('contractEntrySeed',JSON.stringify(seed)); router.back(); }
  preview(id: string, name: string): void { const params: FileParams = {id:id,name:name}; router.pushUrl({url:'pages/AttachmentPreview',params:params}); }
  async openContractLabel(): Promise<void> {
    if (!this.selectedId) return;
    const params: ContractLabelParams = {id: this.selectedId};
    await this.run(async (): Promise<void> => { await router.pushUrl({url: 'pages/ContractLabel', params: params}); });
  }
  async scanContractLabel(): Promise<void> {
    const context = this.context;
    if (!context || !this.visible || this.mode !== 'list') return;
    const generation = this.generation;
    let match: DataRecord | undefined;
    await this.run(async (): Promise<void> => {
      this.message = '';
      const options: scanBarcode.ScanOptions = {scanTypes: [scanCore.ScanType.QR_CODE], enableMultiMode: false, enableAlbum: true};
      let value = '';
      try {
        const result = await scanBarcode.startScanForResult(context, options);
        value = result.originalValue ?? '';
      } catch (error) {
        if ((error as BusinessError).code === 1000500002) return;
        throw new LedgerError('扫码暂时无法使用，可在合同列表搜索标签上的编号');
      }
      if (!this.active() || generation !== this.generation || !value) return;
      const id = parseContractLabel(value);
      if (!id) throw new LedgerError('请扫描有效的合同归档标签');
      match = contractForLabel(app.snapshot.records, id);
      if (!match) {
        await app.refresh();
        if (!this.active() || generation !== this.generation) return;
        match = contractForLabel(app.snapshot.records, id);
      }
      if (!match) throw new LedgerError('当前账本里没有找到这份合同，可以试试按编号搜索');
      this.reloadView();
    });
    if (match && this.active() && generation === this.generation && this.mode === 'list') this.openContract(match);
  }
  money(key: string): string { const totals = contractTotals(this.selected(),this.records); return formatMoney(key === 'paid' ? totals.paid : key === 'invoiced' ? totals.invoiced : key === 'remaining' ? totals.remaining : key === 'unbilled' ? totals.amount-totals.invoiced : totals.amount); }
  async pickDate(target: string, index: number = -1): Promise<void> {
    if (this.busy || this.dateOpen || !this.active()) return;
    const generation = this.generation; this.dateOpen = true;
    const value: string = target === 'sign' ? this.form['signDate'] : target === 'event' ? this.eventValues['date'] : text(this.milestones[index] || {},'dueDate');
    try { this.getUIContext().showDatePickerDialog({ start:calendarStart(),end:calendarEnd(),selected:pickerDate(value || ''),lunar:false,showTime:false,mode:DatePickerMode.DATE,
      onDateAccept:(date: Date) => { if (!this.active() || generation !== this.generation || this.busy) return; const day = pickedValue(date); if (target === 'sign')this.setForm('signDate',day); else if(target === 'event')this.setEvent('date',day); else this.setMilestone(index,'dueDate',day); },onDidDisappear:() => { this.dateOpen = false; } });
    } catch (_) { this.dateOpen = false; this.message = '日期选择器未打开，请重试'; }
  }
  openCompany(): void { this.company = copyRecord(this.list('settings')[0] || this.defaults); if (!Object.keys(this.company).length) { this.message = '请先连接配套云端读取公司资料'; return; } this.company['id'] = 'settings'; this.company['kind'] = 'settings'; this.originalJSON = this.list('settings').length ? JSON.stringify(this.list('settings')[0]) : ''; this.go('company'); }
  async saveCompany(): Promise<void> { await this.run(async (): Promise<void> => { this.message = await app.save(this.company,this.originalJSON); if (this.active()) { this.reloadView(); if (!(await app.store.list(app.scope)).some((d: Draft) => d.id === 'settings'))this.go('list'); } }); }
  visibilityChanged(): void { if(this.visible)this.pollSignatures();else this.stopSignatureTimer(); if (!this.visible && this.sheetKind !== 'clause') this.closeSheet(); }
  sheetIs(kind: string): boolean { return this.sheetVisible && this.sheetKind === kind; }
  showSheet(kind: string): void { this.sheetKind = kind; this.sheetVisible = true; }
  closeSheet(): void { this.sheetVisible = false; }
  async dismissSheet(action: DismissSheetAction): Promise<void> { if (this.sheetKind === 'clause') { if (!this.busy && await this.leaveClause()) { this.closeSheet(); action.dismiss(); } } else if (this.sheetKind === 'mapping') await this.dismissMapping(action); else { this.closeSheet(); action.dismiss(); } }
  go(next: string): void {
    const current: string = this.mode; this.mode = next;
    if (next === 'detail') this.pollSignatures();
    else this.stopSignatureTimer();
    if (next === 'list') { this.paths.clear(); this.editorBaseline = ''; return; }
    const names: string[] = this.paths.getAllPathName();
    if (names.includes(next)) this.paths.popToName(next);
    else if (next === 'detail' && ['edit','event'].includes(current) && names.length) this.paths.replacePathByName(next,'');
    else this.paths.pushPathByName(next,'');
    if (['edit','template','event','company'].includes(next)) this.editorBaseline = this.editorValue();
  }
  editorValue(): string {
    if (this.mode === 'edit') return JSON.stringify([this.form,this.fillValues,this.milestones]);
    if (this.mode === 'template') return JSON.stringify(this.template);
    if (this.mode === 'event') return JSON.stringify([this.eventValues,this.eventAttachments]);
    if (this.mode === 'company') return JSON.stringify(this.company);
    return '';
  }
  hasUnsavedChanges(): boolean { return (this.mode === 'template' && !this.originalJSON) || (!!this.editorBaseline && this.editorValue() !== this.editorBaseline); }
  openContract(row: DataRecord): void { if (this.busy) return; this.selectedId = text(row,'id'); this.signatureChecks = []; this.detailTab = 0; this.message = ''; this.noticeKind = 'info'; this.go('detail'); }
  openFilters(): void { this.filterProject = this.projectId; this.filterStatus = this.status; this.showSheet('filters'); }
  applyFilters(): void { this.projectId = this.filterProject; this.status = this.filterStatus; this.limit = 50; this.closeSheet(); }
  clearFilters(): void { this.filterProject = ''; this.filterStatus = '全部状态'; }
  changeSection(index: number): void { this.rootTab = index; this.section = ['contracts','templates','tasks'][index]; this.query = ''; this.message = ''; }
  pageTitle(name: string): string { if (name === 'detail') return '合同详情'; if (name === 'edit') return this.originalJSON ? '编辑合同' : '新建合同'; if (name === 'template') return '模板设置'; if (name === 'company') return '公司资料'; return this.eventName(this.eventRecord); }
  rowMoney(row: DataRecord, key: string): string { const totals = contractTotals(row,this.records); return formatMoney(key === 'paid' ? totals.paid : key === 'remaining' ? totals.remaining : totals.amount); }
  progress(row: DataRecord): number { const totals = contractTotals(row,this.records); return totals.amount > 0 ? Math.max(0,Math.min(100,totals.paid/totals.amount*100)) : 0; }
  pendingCount(): number { return dueMilestones(this.list('contract'),localDate()).length; }
  displayTasks(): DataRecord[] {
    if (this.taskScope === '待跟进') return dueMilestones(this.list('contract'),localDate());
    return this.allMilestones().filter((r:DataRecord)=>this.taskScope !== '已完成' || r['done'] === true).sort((a:DataRecord,b:DataRecord)=>(text(a,'dueDate') || '9999').localeCompare(text(b,'dueDate') || '9999'));
  }
  stepIndex(): number { return ['base','fill','milestones'].indexOf(this.stage); }
  async nextStep(): Promise<void> {
    if (this.busy) return;
    if (this.stage === 'base') {
      const issue = baseContractIssue(this.form,this.records); this.formErrors = {};
      if (issue) { const errors: Record<string,string> = {}; errors[issue.field] = issue.message; this.formErrors = errors; this.message = issue.message; this.noticeKind = 'error'; return; }
    }
    this.message = ''; this.stage = this.stage === 'base' ? 'fill' : 'milestones'; this.toTop();
  }
  previousStep(): void { if (this.busy) return; this.stage = this.stage === 'milestones' ? 'fill' : 'base'; this.message = ''; this.toTop(); }
  toTop(): void { try { this.editScroller.scrollEdge(Edge.Top); } catch (_) {} }
  chooseStep(index: number): void { if (this.busy || index < 0 || index > 2) return; if (index > this.stepIndex()) { const issue = baseContractIssue(this.form,this.records); if (issue) { const errors: Record<string,string> = {}; errors[issue.field] = issue.message; this.formErrors = errors; this.noticeKind = 'error'; this.message = issue.message; return; } } this.stage = ['base','fill','milestones'][index]; this.toTop(); }
  openSelection(target: string): void { this.selectionTarget = target; this.selectionQuery = ''; this.showSheet('selection'); }
  selectionRows(): DataRecord[] { const rows = this.selectionTarget === 'templateId' ? this.templateCandidates() : this.list(this.selectionTarget === 'projectId' ? 'project' : 'contact'); const q = this.selectionQuery.trim().toLowerCase(); return rows.filter((r:DataRecord)=>!q || (text(r,'name')+' '+text(r,'code')).toLowerCase().includes(q)); }
  async chooseSelection(row: DataRecord): Promise<void> {
    if (this.busy || !this.active()) return;
    const target = this.selectionTarget; const id = text(row,'id');
    if (target === 'templateId') {
      if (id === this.form['templateId']) { this.closeSheet(); return; }
      if (Object.keys(this.fillValues).length && !(await this.confirm('更换合同模板？','当前填充内容会按新模板重新初始化。','更换模板'))) return;
      const index = this.templateCandidates().findIndex((r:DataRecord)=>text(r,'id') === id); this.selectTemplate(index+1);
    }else{
      if(this.form[target]!==id){
        if(target==='projectId')this.setForm('addonId','');
        if(['projectId','contactId'].includes(target))this.setForm('baseContractId','');
      }
      this.setForm(target,id);
    }
    this.formErrors = {}; this.closeSheet();
  }
  async changeRole(role: string): Promise<void> {
    if (role === this.form['role'] || this.busy) return;
    if (Object.keys(this.fillValues).length && !(await this.confirm('更改我方角色？','已选模板及填充内容需要重新核对。','更改角色'))) return;
    this.setForm('role',role); this.setForm('baseContractId','');this.setForm('templateId',''); this.fillValues = {};
  }
  openMapping(index: number): void { const field = recordArray(this.template,'fields')[index]; if (!field) return; this.mappingIndex = index; this.mappingError = ''; this.mappingName = text(field,'label'); this.mappingBinding = text(field,'binding'); this.mappingEnabled = field['enabled'] !== false; this.mappingBaseline = JSON.stringify([this.mappingName,this.mappingBinding,this.mappingEnabled]); this.showSheet('mapping'); }
  saveMapping(): void { if (!this.mappingName.trim()) { this.mappingError = '请填写字段名称'; return; } this.setTemplateField(this.mappingIndex,'label',this.mappingName.trim()); this.setTemplateField(this.mappingIndex,'binding',this.mappingBinding); this.setTemplateField(this.mappingIndex,'enabled',this.mappingEnabled); this.closeSheet(); }
  async removeMapping(): Promise<void> { if (!(await this.confirm('移除此填充字段？','原合同内容保留，保存模板后此位置不再自动替换。','移除字段'))) return; this.setTemplate('fields',recordArray(this.template,'fields').filter((_r:DataRecord,index:number)=>index !== this.mappingIndex)); this.closeSheet(); }
  async dismissMapping(action: DismissSheetAction): Promise<void> { if (this.mappingBaseline !== JSON.stringify([this.mappingName,this.mappingBinding,this.mappingEnabled]) && !(await this.confirm('放弃字段调整？','这次尚未确认的调整会丢弃。','放弃调整'))) return; this.closeSheet(); action.dismiss(); }
  scrollerFor(name: string): Scroller { return name === 'detail' ? this.detailScroller : name === 'edit' ? this.editScroller : name === 'template' ? this.templateScroller : name === 'event' ? this.eventScroller : this.companyScroller; }
  tabStyle(title: string): SubTabBarStyle {
    const font: Font = {size:15,weight:FontWeight.Medium};
    const label: LabelStyle = {font:font,maxLines:1,selectedColor:$r('app.color.accent'),unselectedColor:$r('app.color.text_secondary')};
    const indicator: IndicatorStyle = {color:$r('app.color.accent')};
    return new SubTabBarStyle(title).labelStyle(label).indicator(indicator).padding({top:12,bottom:12,left:8,right:8});
  }
  navigationMaterial(): uiMaterial.ImmersiveMaterial {
    const feedback: uiMaterial.LightEffectOptions = {};
    const options: uiMaterial.ImmersiveOptions = {style:uiMaterial.ImmersiveStyle.ULTRA_THIN,colorInvert:true,interactive:!this.reducedMotion,lightEffect:this.reducedMotion ? null : feedback,applyShadow:true};
    return new uiMaterial.ImmersiveMaterial(options);
  }
  @Builder
  notice() {
    if (this.message) {
      Row({space:10}) {
        Text(this.message).fontSize(14).lineHeight(22).layoutWeight(1).fontColor(this.noticeKind === 'error' ? $r('app.color.contract_danger') : $r('app.color.text_primary'))
        Button() { SymbolGlyph($r('sys.symbol.xmark')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no') }.width(44).height(44).backgroundColor(Color.Transparent).onClick(()=>{this.message='';}).accessibilityText('关闭提示')
      }.width('100%').padding({left:14,right:4,top:10,bottom:10}).borderRadius(14).backgroundColor(this.noticeKind === 'error' ? $r('app.color.contract_danger_surface') : this.noticeKind === 'success' ? $r('app.color.contract_success_surface') : $r('app.color.input_surface')).margin({bottom:16})
    }
  }
  @Builder
  rootMenu() {
    Menu() {
      MenuItem({content:'扫一扫找合同'}).onClick(()=>{this.scanContractLabel();})
      MenuItem({content:'公司合同资料'}).onClick(()=>{this.openCompany();})
      MenuItem({content:'刷新账本'}).onClick(()=>{this.refresh();})
    }
  }
  @Builder
  detailMenu() {
    Menu() {
      MenuItem({content:'登记实际发票'}).onClick(()=>{this.openEvent('invoice');})
      MenuItem({content:'生成填写版 Word'}).enabled(!this.generationUncertain && !!text(this.selected(),'templateId')).onClick(()=>{this.generateWord();})
      MenuItem({content:'上传签署原件'}).onClick(()=>{this.signedOriginal();})
      MenuItem({content:'打印归档标签'}).onClick(()=>{this.openContractLabel();})
      MenuItem({content:'添加跟进备注'}).onClick(()=>{this.openEvent('note');})
    }
  }
  @Builder
  paymentMenu() {
    Menu() {
      MenuItem({content:'登记新的实际收付款'}).onClick(()=>{this.newPayment();})
      MenuItem({content:'关联已有收付款流水'}).onClick(()=>{this.openEvent('payment');})
    }
  }
  @Builder
  templateMenu() {
    Menu() {
      MenuItem({content:this.template['archived'] === true ? '恢复到常用模板' : '归档此模板'}).onClick(()=>{this.archiveSelectedTemplate();})
      if (this.originalJSON && templateUsage(this.template,this.records) === 0) {
        MenuItem({content:'删除未使用模板'}).onClick(()=>{this.deleteReason='整理未使用模板';this.deleteRecord(JSON.parse(this.originalJSON) as DataRecord,this.deleteReason);})
      }
    }
  }
  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ label: '返回账本', onBack: () => { this.back(); } })
      Text('合同管理').minFontSize(14).maxFontSize(20).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'contracts' })
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
      }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
        .enabled(!this.busy).bindMenu(this.rootMenu).accessibilityText('更多合同管理操作')
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }
  private canReview(): boolean {
    return reviewAccess(app.client.session.permissionKey, app.client.session.isWorkspaceOwner);
  }
  private openReview(templateId: string): void {
    if (!this.canReview() || !this.active() || this.busy) return;
    this.getUIContext().getRouter().pushUrl({ url: 'pages/IncomingReview',
      params: { projectId: this.projectId, templateId: templateId }
    }).catch(() => { this.message = '来稿审查暂时无法打开。'; });
  }
  @Builder
  reviewEntry() {
    if (this.canReview()) {
      Column() {
        LedgerMenuRow({ title: '来稿审查', subtitle: '核对风险与待填字段 · 存入模板库',
          onChoose: () => { this.openReview(''); } })
      }.width('100%').borderRadius(16).clip(true).margin({ bottom: 14 })
    }
  }
  @Builder
  contractList() {
    Column() {
      this.reviewEntry()
      Row({space:12}) {
        Search({value:this.query,placeholder:'搜索合同、项目或合作方'}).height(48).textFont({size:15}).backgroundColor($r('app.color.input_surface')).borderRadius(14).layoutWeight(1).onChange((value:string)=>{this.query=value;this.limit=50;})
        Button() { SymbolGlyph($r('sys.symbol.funnel')).fontSize(22).fontColor([$r('app.color.accent')]).accessibilityLevel('no') }.width(48).height(48).backgroundColor(this.projectId || this.status !== '全部状态' ? $r('app.color.accent_container') : $r('app.color.surface')).onClick(()=>{this.openFilters();}).accessibilityText('筛选项目和合同状态')
      }.width('100%').margin({bottom:12})
      if (this.projectId || this.status !== '全部状态') {
        Row() {
          Text((this.projectId ? this.label(this.projectId) : '全部项目') + ' · ' + this.status).fontSize(13).fontColor($r('app.color.accent')).layoutWeight(1).maxLines(1)
          Button('清除').height(40).fontSize(13).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.projectId='';this.status='全部状态';})
        }.width('100%').margin({bottom:6})
      }
      Row() {
        Text(this.contracts().length + ' 份合同').fontSize(13).fontColor($r('app.color.text_secondary')).layoutWeight(1)
        Text('按项目持续跟进').fontSize(12).fontColor($r('app.color.text_secondary'))
      }.width('100%').margin({bottom:14})
      this.notice()
      ForEach(this.contracts().slice(0,this.limit),(row:DataRecord)=>{
        Button() {
          Column({space:14}) {
            Row({space:10}) {
              Text(text(row,'name')).fontSize(18).lineHeight(27).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).maxLines(2).layoutWeight(1).textAlign(TextAlign.Start)
              Text(text(row,'status')).fontSize(12).fontColor($r('app.color.accent')).padding({left:9,right:9,top:5,bottom:5}).borderRadius(9).backgroundColor($r('app.color.accent_container'))
            }.width('100%').alignItems(VerticalAlign.Top)
            Text(this.label(text(row,'contactId')) + ' · ' + (text(row,'role') === '乙方' ? '我方提供服务' : '我方委托服务')).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start).maxLines(2)
            Row({space:10}) {
              Column({space:4}) {
                Text('合同含税额').fontSize(12).fontColor($r('app.color.text_secondary'))
                Text('¥ ' + this.rowMoney(row,'amount')).fontSize(23).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).maxLines(1).minFontSize(17).maxFontSize(23).heightAdaptivePolicy(TextHeightAdaptivePolicy.MIN_FONT_SIZE_FIRST)
              }.layoutWeight(1).alignItems(HorizontalAlign.Start)
              SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(18).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
            }.width('100%')
            Progress({value:this.progress(row),total:100,type:ProgressType.Linear}).color($r('app.color.accent')).backgroundColor($r('app.color.input_surface')).width('100%').height(4)
            Row() {
              Text(this.label(text(row,'projectId'))).fontSize(12).fontColor($r('app.color.text_secondary')).layoutWeight(1).textAlign(TextAlign.Start).maxLines(1)
              Text('待收付 ¥' + this.rowMoney(row,'remaining')).fontSize(12).fontColor($r('app.color.text_secondary')).maxLines(1)
            }.width('100%')
          }.width('100%').alignItems(HorizontalAlign.Start)
        }.type(ButtonType.Normal).width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface')).onClick(()=>{this.openContract(row);}).margin({bottom:14}).enabled(!this.busy).accessibilityText(text(row,'name') + '，' + text(row,'status') + '，查看合同详情')
      },(row:DataRecord)=>text(row,'id')+':'+JSON.stringify(row))
      if (!this.contracts().length) {
        Column({space:12}) {
          SymbolGlyph($r('sys.symbol.doc_text')).fontSize(40).fontColor([$r('app.color.accent')]).accessibilityLevel('no').margin({bottom:4})
          Text(this.query || this.projectId || this.status !== '全部状态' ? '没有找到匹配合同' : '从第一份合同开始').fontSize(20).fontColor($r('app.color.text_primary'))
          Text(this.query ? '试试合同名称、项目或合作方' : '关联项目与合作方，款项和履约一起跟进').fontSize(14).lineHeight(23).textAlign(TextAlign.Center).fontColor($r('app.color.text_secondary'))
        }.width('100%').padding({top:60,bottom:60,left:20,right:20})
      }
      if (this.contracts().length > this.limit) { Button('加载更多合同').height(44).width('100%').backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).onClick(()=>{this.limit+=50;}) }
    }.width('100%')
  }
  @Builder
  templateList() {
    Column() {
      this.reviewEntry()
      Search({value:this.query,placeholder:'搜索模板名称'}).height(48).backgroundColor($r('app.color.input_surface')).borderRadius(14).onChange((value:string)=>{this.query=value;this.limit=50;}).margin({bottom:10})
      Row({space:8}) {
        ForEach(['常用模板','已归档','全部模板'],(value:string)=>{
          Button(value).height(40).fontSize(13).backgroundColor(this.templateScope === value ? $r('app.color.accent_container') : Color.Transparent).fontColor(this.templateScope === value ? $r('app.color.accent') : $r('app.color.text_secondary')).onClick(()=>{this.templateScope=value;})
        },(value:string)=>value)
      }.width('100%').margin({bottom:18})
      this.notice()
      ForEach(this.templates().slice(0,this.limit),(row:DataRecord)=>{
        Button() {
          Row({space:14}) {
            SymbolGlyph($r('sys.symbol.doc_text')).fontSize(26).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
            Column({space:7}) {
              Text(text(row,'name')).fontSize(17).lineHeight(25).fontColor($r('app.color.text_primary')).maxLines(2).width('100%').textAlign(TextAlign.Start)
              if (pendingScreening(row)) {
                Text('待核对 · 暂不可套用').fontSize(14).fontColor($r('app.color.warning_text')).width('100%')
              }
              Text('我方' + text(row,'role') + ' · ' + recordArray(row,'fields').length + ' 个填充字段').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
              Text(row['archived'] === true ? '已归档 · 可恢复' : '用于 ' + templateUsage(row,this.records) + ' 份合同').fontSize(12).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
            }.layoutWeight(1)
            SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
          }.width('100%')
        }.type(ButtonType.Normal).width('100%').padding(20).borderRadius(18).backgroundColor($r('app.color.surface')).enabled(!this.busy).onClick(()=>{this.editTemplate(row);}).margin({bottom:12})
        if (row['screening'] && this.canReview()) {
          Button(pendingScreening(row) ? '审查记录与启用' : '查看来稿审查记录').constraintSize({ minHeight: 44 })
            .fontSize(15).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
            .width('100%').onClick(() => { this.openReview(text(row, 'id')); }).margin({ bottom: 16 })
        }
      },(row:DataRecord)=>text(row,'id')+':'+JSON.stringify(row))
      if (!this.templates().length) {
        ContractHeading({title:'模板随项目沉淀',subtitle:'上传一份 DOCX，核对填充字段，之后直接复用。'})
      }
    }.width('100%')
  }
  @Builder
  taskList() {
    Column() {
      Row({space:8}) {
        ForEach(['待跟进','已完成','全部节点'],(value:string)=>{
          Button(value).height(40).fontSize(13).backgroundColor(this.taskScope === value ? $r('app.color.accent_container') : Color.Transparent).fontColor(this.taskScope === value ? $r('app.color.accent') : $r('app.color.text_secondary')).onClick(()=>{this.taskScope=value;})
        },(value:string)=>value)
      }.width('100%').margin({bottom:16})
      this.notice()
      ForEach(this.displayTasks(),(row:DataRecord)=>{
        Column({space:12}) {
          Row({space:10}) {
            Column({space:5}) {
              Text(text(row,'name')).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
              Text(text(row,'contractName')).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).maxLines(2).width('100%')
            }.layoutWeight(1)
            Toggle({type:ToggleType.Checkbox,isOn:row['done'] === true}).width(44).height(44).padding(8).selectedColor($r('app.color.accent')).enabled(!this.busy).onChange((value:boolean)=>{this.toggleMilestone(text(row,'contractId'),text(row,'id'),Number(row['position'] || 0),value);}).accessibilityText('标记' + text(row,'name') + '跟进完成')
          }.width('100%')
          Row() {
            Text(text(row,'dueDate') || '待确定日期').fontSize(13).fontColor(row['overdue'] === true ? $r('app.color.contract_danger') : $r('app.color.text_secondary')).layoutWeight(1)
            Text('¥' + formatMoney(Math.round(Number(row['amount'] || 0)*100))).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          }.width('100%')
          if (text(row,'condition')) { Text(text(row,'condition')).fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%') }
          Button('查看合同').height(40).width('100%').fontSize(13).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{const contract = this.records.find((r:DataRecord)=>text(r,'id') === text(row,'contractId'));if(contract)this.openContract(contract);})
        }.width('100%').padding(20).borderRadius(18).backgroundColor($r('app.color.surface')).margin({bottom:12})
      },(row:DataRecord)=>text(row,'contractId')+':'+text(row,'position')+':'+JSON.stringify(row))
      if (!this.displayTasks().length) { ContractHeading({title:this.taskScope === '待跟进' ? '当前没有待跟进节点' : '暂无记录',subtitle:'履约计划可在合同详情中添加或调整。'}) }
    }.width('100%')
  }
  @Builder
  statusMenu() {
    Menu() {
      ForEach(CONTRACT_STATES,(status: string) => {
        MenuItem({content:status}).enabled(status !== text(this.selected(),'status'))
          .onClick(() => { this.changeStatus(status); })
      },(status: string) => status)
    }
  }
  @Builder
  signatureHistory(event: DataRecord) {
    Text(this.signatureSummary(this.signatureFor(event))).fontSize(13).lineHeight(22)
      .fontColor($r('app.color.accent')).width('100%')
    ForEach(recordArray(this.signatureVerification(this.signatureFor(event)), 'marks'), (mark: DataRecord) => {
      Text(text(mark,'party') + ' · ' + text(mark,'evidence'))
        .fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
    }, (mark: DataRecord) => JSON.stringify(mark))
    if (['','failed'].includes(text(this.signatureFor(event),'state'))) {
      Button(text(this.signatureFor(event),'state') === 'failed' ? '继续核验' : '核验签章')
        .height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
        .enabled(!this.busy).onClick(() => { this.checkSignature(event); })
    }
  }
  @Builder
  detailSummary() {
    Column({space:14}) {
      Row({space:10}) {
        Text(text(this.selected(),'code')+(text(this.selected(),'addonId')?' · 增补合同':'')).fontSize(13).fontColor($r('app.color.text_secondary')).layoutWeight(1)
        Button() {
          Row({ space: 6 }) {
            Text(text(this.selected(), 'status')).fontSize(13).fontColor($r('app.color.accent'))
            SymbolGlyph($r('sys.symbol.chevron_down')).fontSize(12).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          }
        }.constraintSize({ minHeight: 44 }).padding({ left: 14, right: 14 })
          .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
          .accessibilityText('调整履约状态，当前' + text(this.selected(),'status')).enabled(!this.busy).bindMenu(this.statusMenu)
      }.width('100%')
      Text(text(this.selected(),'name')).fontSize(25).lineHeight(35).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      Text(this.label(text(this.selected(),'contactId')) + ' · 我方' + text(this.selected(),'role')).fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')
      if (text(this.selected(), 'contactId')) {
        EnterpriseEntry({ scene: 'verify', keyword: this.label(text(this.selected(), 'contactId')),
          creditCode: text(this.records.find((row: DataRecord) => text(row, 'id') === text(this.selected(), 'contactId')) || {}, 'taxId') })
      }
      Divider().color($r('app.color.contract_line')).margin({top:4,bottom:4})
      ContractInfo({label:'合同含税总额',value:'¥ ' + this.money('amount'),prominent:true})
      Row({space:20}) {
        ContractInfo({label:'收付净额',value:'¥ ' + this.money('paid')}).layoutWeight(1)
        ContractInfo({label:'待收付',value:'¥ ' + this.money('remaining')}).layoutWeight(1)
      }.width('100%').margin({top:8})
      if(text(this.selected(),'addonId')){ContractInfo({label:'所属增项',value:this.label(text(this.selected(),'addonId'))})}
      if(text(this.selected(),'baseContractId')){ContractInfo({label:'关联主合同',value:this.label(text(this.selected(),'baseContractId'))})}
    }.width('100%').alignItems(HorizontalAlign.Start).padding(22).borderRadius(22).backgroundColor($r('app.color.surface')).margin({bottom:20})
  }
  @Builder
  detailOverview() {
    Column() {
      ContractHeading({title:'合同资料'})
      Column({space:16}) {
        Text('所属项目').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
        Text(this.label(text(this.selected(),'projectId'))).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary')).width('100%')
        Divider().color($r('app.color.contract_line'))
        Row({space:20}) {
          ContractInfo({label:'签约日期',value:text(this.selected(),'signDate')}).layoutWeight(1)
          ContractInfo({label:'合同税率',value:text(this.selected(),'rate') + '%'}).layoutWeight(1)
        }.width('100%')
        Text('正文编号  ' + (text(this.selected(),'bodyNumber') || '未填写')).fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')
        if (text(this.selected(),'note')) { Text(text(this.selected(),'note')).fontSize(15).lineHeight(25).fontColor($r('app.color.text_primary')).width('100%') }
      }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(18).margin({bottom:20})
      ContractHeading({title:'发票进度',subtitle:'按已登记的实际发票汇总'})
      Row({space:20}) {
        ContractInfo({label:'开票净额',value:'¥ ' + this.money('invoiced')}).layoutWeight(1)
        ContractInfo({label:'待开票',value:'¥ ' + this.money('unbilled')}).layoutWeight(1)
      }.width('100%').padding(20).borderRadius(18).backgroundColor($r('app.color.surface'))
      if (this.generationUncertain) { Button('刷新并核对上次生成结果').width('100%').height(48).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.refresh();}).margin({top:18}) }
    }.width('100%')
  }
  @Builder
  detailMilestones() {
    Column() {
      ContractHeading({title:'履约计划',subtitle:'日期、金额与完成状态一处跟进'})
      ForEach(recordArray(this.selected(),'milestones'),(row:DataRecord,index:number)=>{
        Column({space:13}) {
          Row({space:12}) {
            Text(text(row,'name')).fontSize(18).fontColor($r('app.color.text_primary')).layoutWeight(1)
            Toggle({type:ToggleType.Checkbox,isOn:row['done'] === true}).width(44).height(44).padding(8).selectedColor($r('app.color.accent')).enabled(!this.busy).onChange((value:boolean)=>{this.toggleMilestone(this.selectedId,text(row,'id'),index,value);}).accessibilityText('标记节点完成')
          }.width('100%')
          Row() {
            Text(text(row,'dueDate') || '日期待定').fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1)
            Text('¥' + formatMoney(Math.round(Number(row['amount'] || 0)*100))).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          }.width('100%')
          if (text(row,'condition')) { Text(text(row,'condition')).fontSize(14).lineHeight(24).fontColor($r('app.color.text_secondary')).width('100%') }
        }.width('100%').padding(20).borderRadius(18).backgroundColor($r('app.color.surface')).margin({bottom:12})
      },(row:DataRecord,index:number)=>index+':'+JSON.stringify(row))
      if (!recordArray(this.selected(),'milestones').length) { Text('还没有履约节点，可在编辑合同中添加。').fontSize(15).lineHeight(25).fontColor($r('app.color.text_secondary')).width('100%').padding(20) }
      Button('调整履约计划').width('100%').height(48).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).enabled(!this.busy).onClick(()=>{this.editContract(this.selected());this.stage='milestones';}).margin({top:8})
    }.width('100%')
  }
  @Builder
  attachmentRows(rows: DataRecord[]) {
    ForEach(rows,(file:DataRecord)=>{
      Column() {
        AttachmentThumbnail({fileId:text(file,'id'),fileName:text(file,'name')}).onClick(()=>{this.preview(text(file,'id'),text(file,'name'));})
      Button() {
        Row({space:10}) {
          SymbolGlyph($r('sys.symbol.doc_text')).fontSize(22).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          Text(text(file,'name')).fontSize(14).lineHeight(22).fontColor($r('app.color.accent')).layoutWeight(1).maxLines(2).textAlign(TextAlign.Start)
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(15).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
      }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:48}).padding(12).borderRadius(12).backgroundColor($r('app.color.input_surface')).onClick(()=>{this.preview(text(file,'id'),text(file,'name'));})
      }.width('100%').margin({top:12})
    },(file:DataRecord)=>text(file,'id'))
  }
  @Builder
  detailHistory() {
    Column() {
      Row() {
        Text('单据与记录').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button('登记发票').fontSize(13).height(44).backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).onClick(()=>{this.openEvent('invoice');})
      }.width('100%').margin({bottom:12})
      ForEach(this.events(),(event:DataRecord)=>{
        Column({space:8}) {
          Row({space:10}) {
            Text(this.eventName(event)).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
            Text(text(event,'date')).fontSize(12).fontColor($r('app.color.text_secondary'))
          }.width('100%')
          if (text(event,'amount')) { Text('¥ ' + formatMoney(Math.round(Number(event['amount'])*100))).fontSize(22).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%') }
          if (text(event,'number')) { Text(text(event,'number') + ' · ' + text(event,'color') + ' · ' + text(event,'status')).fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).copyOption(CopyOptions.LocalDevice).width('100%') }
          if (text(event,'note')) { Text(text(event,'note')).fontSize(14).lineHeight(24).fontColor($r('app.color.text_secondary')).width('100%') }
          this.attachmentRows(recordArray(event,'attachments'))
          if (text(event,'eventType') === 'signed') { this.signatureHistory(event) }
          if (['invoice','payment','note'].includes(text(event,'eventType'))) { Button('更正此记录').height(44).width('100%').fontSize(13).backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).enabled(!this.busy).onClick(()=>{this.openEvent(text(event,'eventType'),event);}) }
        }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(18).margin({bottom:12})
      },(event:DataRecord)=>text(event,'id')+':'+JSON.stringify(event)+JSON.stringify(this.signatureFor(event)))
      if (!this.events().length) { Text('合同生成、签署原件及款项记录都会保存在这里。').fontSize(15).lineHeight(25).fontColor($r('app.color.text_secondary')).width('100%').padding(20) }
    }.width('100%')
  }
  @Builder
  detailView() {
    this.detailSummary()
    Row({space:8}) {
      Button('概览').height(44).layoutWeight(1).fontSize(14).fontColor(this.detailTab === 0 ? $r('app.color.accent') : $r('app.color.text_secondary')).backgroundColor(this.detailTab === 0 ? $r('app.color.accent_container') : Color.Transparent).onClick(()=>{this.detailTab=0;})
      Button('履约').height(44).layoutWeight(1).fontSize(14).fontColor(this.detailTab === 1 ? $r('app.color.accent') : $r('app.color.text_secondary')).backgroundColor(this.detailTab === 1 ? $r('app.color.accent_container') : Color.Transparent).onClick(()=>{this.detailTab=1;})
      Button('单据').height(44).layoutWeight(1).fontSize(14).fontColor(this.detailTab === 2 ? $r('app.color.accent') : $r('app.color.text_secondary')).backgroundColor(this.detailTab === 2 ? $r('app.color.accent_container') : Color.Transparent).onClick(()=>{this.detailTab=2;})
    }.width('100%').margin({bottom:12})
    if (this.detailTab === 0) { this.detailOverview() }
    else if (this.detailTab === 1) { this.detailMilestones() }
    else { this.detailHistory() }
  }
  @Builder
  contractEditor() {
    Row({space:6}) {
      ForEach(['合同资料','填充内容','履约计划'],(value:string,index:number)=>{
        Button() {
          Column({space:8}) {
            Text(String(index+1)).fontSize(13).fontColor(index <= this.stepIndex() ? $r('app.color.accent') : $r('app.color.text_secondary')).width(26).height(26).textAlign(TextAlign.Center).borderRadius(13).backgroundColor(index <= this.stepIndex() ? $r('app.color.accent_container') : $r('app.color.input_surface'))
            Text(value).fontSize(13).fontColor(index === this.stepIndex() ? $r('app.color.text_primary') : $r('app.color.text_secondary'))
          }.width('100%')
        }.type(ButtonType.Normal).layoutWeight(1).height(66).backgroundColor(Color.Transparent).onClick(()=>{this.chooseStep(index);})
      },(value:string)=>value)
    }.width('100%').margin({bottom:24})
    if (this.stage === 'base') {
      ContractHeading({title:'先把基本信息记清楚',subtitle:'项目、合作方与合同金额是后续跟进的基础'})
      Column() {
        ContractField({label:'合同名称',value:this.form['name'],placeholder:'例如：品牌短片拍摄制作合同',required:true,error:this.formErrors['name'] || '',onValueChange:(value:string)=>{this.setForm('name',value);}})
        ContractPicker({label:'所属项目 *',value:this.form['projectId'] ? this.label(this.form['projectId']) : '',error:this.formErrors['projectId'] || '',onChoose:()=>{this.openSelection('projectId');}})
        ContractPicker({label:'合作方 *',value:this.form['contactId'] ? this.label(this.form['contactId']) : '',error:this.formErrors['contactId'] || '',onChoose:()=>{this.openSelection('contactId');}})
        Text('我方角色').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
        Row({space:10}) {
          Button('乙方 · 提供服务').height(48).layoutWeight(1).fontSize(13).fontColor($r('app.color.accent')).backgroundColor(this.form['role'] === '乙方' ? $r('app.color.accent_container') : $r('app.color.input_surface')).onClick(()=>{this.changeRole('乙方');})
          Button('甲方 · 委托服务').height(48).layoutWeight(1).fontSize(13).fontColor($r('app.color.accent')).backgroundColor(this.form['role'] === '甲方' ? $r('app.color.accent_container') : $r('app.color.input_surface')).onClick(()=>{this.changeRole('甲方');})
        }.width('100%').margin({bottom:20})
        if(this.contractAddons().length){
          Text('所属增项').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:7})
          Select(this.optionalOptions(this.contractAddons(),'主项目合同')).value(this.form['addonId']?this.label(this.form['addonId']):'主项目合同').height(48).width('100%')
            .onSelect((index:number)=>{this.setForm('addonId',text(this.contractAddons()[index-1]||{},'id'));this.setForm('baseContractId','');}).margin({bottom:14})
        }
        if(this.form['addonId']&&this.mainContracts().length){
          Text('关联主合同 · 选填').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:7})
          Select(this.optionalOptions(this.mainContracts(),'暂不关联主合同')).value(this.form['baseContractId']?this.label(this.form['baseContractId']):'暂不关联主合同')
            .height(48).width('100%').onSelect((index:number)=>{this.setForm('baseContractId',text(this.mainContracts()[index-1]||{},'id'));}).margin({bottom:14})
        }
        ContractField({label:this.form['addonId']?'本次增补含税金额 · 元':'合同含税金额 · 元',value:this.form['amount'],placeholder:'0.00',required:true,error:this.formErrors['amount'] || '',inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.setForm('amount',value);}})
        Row({space:14}) {
          Column() { ContractField({label:'税率 · %',value:this.form['rate'],inputType:InputType.NUMBER_DECIMAL,error:this.formErrors['rate'] || '',onValueChange:(value:string)=>{this.setForm('rate',value);}}) }.layoutWeight(1)
          Column() { ContractField({label:'首款比例 · %',value:this.form['depositRate'],inputType:InputType.NUMBER_DECIMAL,error:this.formErrors['depositRate'] || '',onValueChange:(value:string)=>{this.setForm('depositRate',value);}}) }.layoutWeight(1)
        }.width('100%').alignItems(VerticalAlign.Top)
        Text('履约状态').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
        Select(this.options(CONTRACT_STATES)).value(this.form['status']).height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.setForm('status',CONTRACT_STATES[index]);}).margin({bottom:20})
        FormDate({label:'签约日期 · 选填',value:this.form['signDate'],optional:true,onPick:()=>{this.pickDate('sign');},onClear:()=>{this.setForm('signDate','');}})
        ContractField({label:'对方合同编号 · 选填',value:this.form['bodyNumber'],placeholder:'客户要求写入正文的编号',onValueChange:(value:string)=>{this.setForm('bodyNumber',value);}})
        ContractNote({label:'备注',value:this.form['note'],placeholder:'补充项目约定或沟通要点',onValueChange:(value:string)=>{this.setForm('note',value);}})
        Text('内部编号  ' + (text(this.working,'code') || '保存后自动分配')).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%').copyOption(CopyOptions.LocalDevice)
      }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    } else if (this.stage === 'fill') {
      ContractHeading({title:'选择模板，核对填充内容',subtitle:'先建合同台账也可以，模板可稍后补充'})
      Column() {
        ContractPicker({label:'合同模板',value:text(this.activeTemplate(),'name'),onChoose:()=>{this.openSelection('templateId');}})
        if (this.fillFields().length) {
          Button('带入双方资料与金额').width('100%').height(48).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.fill();}).margin({bottom:12})
          Button('重新带入并覆盖已填内容').width('100%').height(44).fontSize(12).fontColor($r('app.color.text_secondary')).backgroundColor(Color.Transparent).onClick(()=>{this.fill(true);}).margin({bottom:16})
          ForEach(this.fillFields(),(field:DataRecord)=>{
            ContractNote({label:text(field,'label'),value:this.fillValues[text(field,'id')] || '',placeholder:text(field,'original'),onValueChange:(value:string)=>{this.setFill(text(field,'id'),value);}})
            Text(bindingLabel(text(field,'binding'))).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%').margin({top:-12,bottom:20})
          },(field:DataRecord)=>text(field,'id'))
        } else { Text('选择已有模板后，这里会显示需要填写的内容。').fontSize(15).lineHeight(25).fontColor($r('app.color.text_secondary')).width('100%').padding({top:12,bottom:16}) }
      }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface'))
    } else {
      ContractHeading({title:'安排接下来的履约节点',subtitle:'首款、交付、验收、尾款，按实际约定添加'})
      ForEach(this.milestones,(row:DataRecord,index:number)=>{
        Column() {
          Row() {
            Text('节点 ' + (index+1)).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
            Button('移除').height(40).fontSize(13).backgroundColor(Color.Transparent).fontColor($r('app.color.contract_danger')).onClick(()=>{this.milestones=this.milestones.filter((_r:DataRecord,at:number)=>at !== index);})
          }.width('100%').margin({bottom:10})
          ContractField({label:'节点名称',value:text(this.milestones[index],'name'),placeholder:'例如：收到首款',onValueChange:(value:string)=>{this.setMilestone(index,'name',value);}})
          ContractField({label:'对应金额 · 元',value:text(this.milestones[index],'amount'),inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.setMilestone(index,'amount',value);}})
          FormDate({label:'到期日期 · 选填',value:text(this.milestones[index],'dueDate'),optional:true,onPick:()=>{this.pickDate('milestone',index);},onClear:()=>{this.setMilestone(index,'dueDate','');}})
          ContractNote({label:'完成条件',value:text(this.milestones[index],'condition'),placeholder:'例如：合同签署后3个工作日内支付',onValueChange:(value:string)=>{this.setMilestone(index,'condition',value);}})
          Row() { Text('已完成跟进').fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.milestones[index]['done'] === true}).onChange((value:boolean)=>{this.setMilestone(index,'done',value);}) }.width('100%')
        }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:16})
      },(row:DataRecord,index:number)=>text(row,'id') || String(index))
      LifeMilestonePreset({onChoose:(name:string)=>{this.addMilestone();this.setMilestone(this.milestones.length-1,'name',name);}})
      Button('项目联动履约 · 开拍 / 交付规则').height(48).width('100%').fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).enabled(!!this.form['projectId']).onClick(()=>{const params:ContractParams={projectId:this.form['projectId']};router.pushUrl({url:'pages/ProjectLifecycle',params:params});})
      Button() {
        Row({ space: 8 }) {
          SymbolGlyph($r('sys.symbol.plus')).fontSize(16).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          Text('添加节点').fontSize(16).fontColor($r('app.color.accent'))
        }
      }.height(48).width('100%').fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).enabled(this.milestones.length < 30).onClick(()=>{this.addMilestone();})
      Text('完成跟进不会自动记账，款项按实际流水登记。').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%').margin({top:16})
    }
  }
  @Builder
  templateEditor() {
    Column() {
      Column({space:8}) {
        Row({space:12}) {
          SymbolGlyph($r('sys.symbol.doc_text')).fontSize(30).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          Column({space:4}) {
            Text(text(this.template,'name')).fontSize(20).lineHeight(29).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
            Text(recordArray(this.template,'fields').length + ' 个填充字段 · 我方' + text(this.template,'role')).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
          }.layoutWeight(1)
        }.width('100%')
        AttachmentThumbnail({fileId:text(this.template,'fileId'),fileName:text(this.template,'name')}).onClick(()=>{this.preview(text(this.template,'fileId'),text(this.template,'name')+'.docx');})
        Button(text(this.template,'originalFileId') ? '预览修订版模板' : '预览模板原件').height(44).width('100%').fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.preview(text(this.template,'fileId'),text(this.template,'name')+'.docx');})
        if (text(this.template,'originalFileId')) {
          Button('查看上传原件').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.preview(text(this.template,'originalFileId'),text(this.template,'name')+'.docx');})
        }
      }.padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:20})
      Column() {
        ContractField({label:'模板名称',value:text(this.template,'name'),onValueChange:(value:string)=>{this.setTemplate('name',value);}})
        Text('适用角色').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
        Select(this.options(['甲方','乙方','通用'])).value(text(this.template,'role')).height(52).width('100%').font({size:16}).onSelect((index:number)=>{this.setTemplate('role',['甲方','乙方','通用'][index]);})
      }.padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:20})
      Row() {
        Text('填充字段').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button(this.busy ? '识别中…' : '豆包识别').height(44).fontSize(13).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).enabled(!this.busy).onClick(()=>{this.analyzeTemplate();})
      }.width('100%').margin({bottom:10})
      Text('点选字段调整名称与资料来源，已有设置会保留。').fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:12})
      Column() {
        ForEach(recordArray(this.template,'fields'),(field:DataRecord,index:number)=>{
          Button() {
            Row({space:12}) {
              Column({space:5}) {
                Text(text(field,'label')).fontSize(16).lineHeight(24).fontColor($r('app.color.text_primary')).width('100%').textAlign(TextAlign.Start)
                Text(field['enabled'] === false ? '未参与填充' : bindingLabel(text(field,'binding'))).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
              }.layoutWeight(1)
              SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
            }.width('100%')
          }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:72}).padding(16).backgroundColor($r('app.color.surface')).onClick(()=>{this.openMapping(index);})
          if (index < recordArray(this.template,'fields').length-1) { Divider().color($r('app.color.contract_line')).margin({left:16,right:16}) }
        },(field:DataRecord)=>text(field,'id')+':'+JSON.stringify(field))
      }.width('100%').borderRadius(18).clip(true)
      Button(this.manualExpanded ? '收起原文定位' : '从原文补充字段').width('100%').height(48).fontSize(14).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.manualExpanded=!this.manualExpanded;}).margin({top:16,bottom:16})
      if (this.manualExpanded) {
        Column() {
          Search({value:this.paragraphQuery,placeholder:'搜索模板原文'}).height(48).onChange((value:string)=>{this.paragraphQuery=value;this.paragraphLimit=20;}).margin({bottom:14})
          ForEach(this.filteredParagraphs().slice(0,this.paragraphLimit),(paragraph:DataRecord)=>{
            Button() { Text(text(paragraph,'text') || '（空段落）').fontSize(14).lineHeight(23).fontColor($r('app.color.text_primary')).maxLines(4).width('100%').textAlign(TextAlign.Start) }.type(ButtonType.Normal).width('100%').padding(14).borderRadius(12).backgroundColor($r('app.color.input_surface')).onClick(()=>{this.chooseParagraph(paragraph);}).margin({bottom:8})
          },(paragraph:DataRecord)=>text(paragraph,'part')+':'+text(paragraph,'index'))
          if (this.filteredParagraphs().length > this.paragraphLimit) { Button('显示更多段落').height(44).onClick(()=>{this.paragraphLimit+=20;}) }
          Text('已选段落：' + text(this.paragraph(),'text')).fontSize(13).lineHeight(22).fontColor($r('app.color.text_secondary')).copyOption(CopyOptions.LocalDevice).width('100%').margin({top:12,bottom:16})
          Button('修改本段文字').height(48).width('100%').enabled(!this.busy && !!text(this.paragraph(),'part')).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.openClause();}).margin({bottom:20})
          ContractNote({label:'从段落复制连续原文',value:this.manualOriginal,placeholder:'需要替换的原始文字',onValueChange:(value:string)=>{this.manualOriginal=value;this.manualStart=-1;}})
          ContractField({label:'字段名称',value:this.manualLabel,placeholder:'例如：甲方单位名称',onValueChange:(value:string)=>{this.manualLabel=value;}})
          if (this.occurrences().length > 1) { Select(this.occurrenceOptions()).value(this.manualStart >= 0 ? '第'+(this.manualStart+1)+'个字符起' : '选择出现位置').height(52).width('100%').onSelect((index:number)=>{this.manualStart=index ? this.occurrences()[index-1] : -1;}).margin({bottom:16}) }
          Select(bindingKeys().map((key:string):SelectOption=>{return {value:bindingLabel(key)};})).value(bindingLabel(this.manualBinding)).height(52).width('100%').onSelect((index:number)=>{this.manualBinding=bindingKeys()[index];}).margin({bottom:16})
          Button('添加此字段').height(48).width('100%').fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.addField();})
        }.padding(18).backgroundColor($r('app.color.surface')).borderRadius(18).width('100%')
      }
      Text('豆包识别使用已连接的模型；保存模板前请核对字段。').fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
    }.width('100%')
  }
  @Builder
  eventEditor() {
    ContractHeading({title:this.eventName(this.eventRecord),subtitle:text(this.selected(),'name')})
    Column() {
      FormDate({label:text(this.eventRecord,'eventType') === 'invoice' ? '发票开具日期' : '实际发生日期',value:this.eventValues['date'],onPick:()=>{this.pickDate('event');}})
      if (text(this.eventRecord,'eventType') !== 'note') {
        Text(text(this.eventRecord,'eventType') === 'payment' ? '关联实际流水 *' : '关联已入账的发票业务 · 选填').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
        Select(this.sourceOptions()).value(this.sourceLabel()).height(52).width('100%').onSelect((index:number)=>{this.selectSource(index);}).margin({bottom:8})
        if (this.available()) { Text('尚可分摊 ¥' + this.available()).fontSize(13).fontColor($r('app.color.accent')).width('100%').margin({bottom:20}) }
        if (text(this.eventRecord,'eventType') === 'invoice') {
          ContractField({label:'发票号码',value:this.eventValues['number'],placeholder:'保留完整号码与前导零',onValueChange:(value:string)=>{this.setEvent('number',value);}})
          Row({space:12}) {
            Select(this.options(['蓝字','红字'])).value(this.eventValues['color']).height(52).layoutWeight(1).onSelect((index:number)=>{this.setEvent('color',['蓝字','红字'][index]);})
            Select(this.options(['有效','作废'])).value(this.eventValues['status']).height(52).layoutWeight(1).onSelect((index:number)=>{this.setEvent('status',['有效','作废'][index]);})
          }.width('100%').margin({bottom:20})
        }
        ContractField({label:'本合同对应金额 · 元',value:this.eventValues['amount'],required:true,placeholder:'正数金额',inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.setEvent('amount',value);}})
      }
      ContractNote({label:'备注',value:this.eventValues['note'],placeholder:'补充这次记录的说明',onValueChange:(value:string)=>{this.setEvent('note',value);}})
      if (this.linkedInvoice()) {
        Text(this.eventAttachments.length ? '沿用入账发票附件' : '关联发票业务暂无附件')
          .fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
      } else {
        Button('添加凭证附件').height(48).width('100%').fontColor($r('app.color.accent'))
          .backgroundColor($r('app.color.accent_container')).onClick(()=>{this.attachEvent();})
      }
      ForEach(this.eventAttachments,(file:DataRecord)=>{
        Row({space:8}) {
          AttachmentThumbnail({fileId:text(file,'id'),fileName:text(file,'name'),compact:true}).onClick(()=>{this.preview(text(file,'id'),text(file,'name'));})
          Button(text(file,'name')).fontSize(13).height(48).layoutWeight(1).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.preview(text(file,'id'),text(file,'name'));})
          if (!this.linkedInvoice()) {
            Button() {SymbolGlyph($r('sys.symbol.xmark')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')}.height(44).width(44)
              .backgroundColor(Color.Transparent).onClick(()=>{this.eventAttachments=this.eventAttachments.filter((r:DataRecord)=>text(r,'id') !== text(file,'id'));})
              .accessibilityText('移除此附件关联')
          }
        }.width('100%').margin({top:6})
      },(file:DataRecord)=>text(file,'id'))
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    Text('款项分摊与发票登记用于履约跟进，不重复生成账务。').fontSize(12).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%').margin({top:16,bottom:16})
    if (this.originalJSON) {
      Column() {
        ContractNote({label:'撤销原因',value:this.deleteReason,placeholder:'需要撤销时填写',onValueChange:(value:string)=>{this.deleteReason=value;}})
        Button('撤销此记录').height(44).width('100%').fontColor($r('app.color.contract_danger')).backgroundColor($r('app.color.contract_danger_surface')).enabled(!!this.deleteReason.trim()).onClick(()=>{this.deleteRecord(JSON.parse(this.originalJSON) as DataRecord,this.deleteReason);})
      }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    }
  }
  @Builder
  companyEditor() {
    ContractHeading({title:'公司合同资料',subtitle:'核对后可自动带入合同，无需重复填写'})
    Column() {
      ForEach(PARTY_KEYS,(key:string,index:number)=>{ContractField({label:PARTY_LABELS[index],value:text(this.company,key),onValueChange:(value:string)=>{this.setCompany(key,value);}})},(key:string)=>key)
      Row({space:14}) {Text('已核对公司地址和开户银行').fontSize(14).lineHeight(23).fontColor($r('app.color.text_primary')).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.company['profileVerified'] === true}).onChange((value:boolean)=>{this.setCompany('profileVerified',value);})}.width('100%')
    }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface'))
  }
  @Builder
  actionBar(name: string) {
    Row({space:10}) {
      if (name === 'detail') {
        Button('编辑').height(48).width(76).fontSize(15).fontColor($r('sys.color.font_primary')).backgroundColor(Color.Transparent).onClick(()=>{this.editContract(this.selected());})
        Button('登记款项').height(48).layoutWeight(1).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).bindMenu(this.paymentMenu)
        Button() {SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')}.height(48).width(44).backgroundColor(Color.Transparent).bindMenu(this.detailMenu).accessibilityText('更多合同操作')
      } else if (name === 'edit') {
        if (!this.originalJSON && this.stepIndex() > 0) { Button('上一步').height(48).width(90).fontSize(14).fontColor($r('sys.color.font_primary')).backgroundColor(Color.Transparent).onClick(()=>{this.previousStep();}) }
        if (this.originalJSON) { Button('保存修改').height(48).layoutWeight(1).fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.saveContract();}) }
        else if (this.stage !== 'milestones') { Button('下一步').height(48).layoutWeight(1).fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.nextStep();}) }
        else { Button('保存合同').height(48).layoutWeight(1).fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.saveContract();}) }
      } else {
        if (name === 'template' && this.originalJSON) { Button() {SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')}.height(48).width(48).backgroundColor(Color.Transparent).bindMenu(this.templateMenu).accessibilityText('整理此模板') }
        Button(name === 'template' ? '保存模板' : name === 'company' ? '保存公司资料' : '保存记录').height(48).layoutWeight(1).fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{if(name === 'template')this.saveTemplate();else if(name === 'company')this.saveCompany();else this.saveEvent();})
      }
    }.width('100%').padding(10).borderRadius(28).systemMaterial(this.navigationMaterial()).enabled(!this.busy).margin({top:8,bottom:12})
  }
  @Builder
  destinationHeader(name: string) {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.back(); } })
      Text(this.pageTitle(name)).minFontSize(14).maxFontSize(20).maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'contracts' })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }
  @Builder
  destination(name: string) {
    HdsNavDestination() {
      if (!this.active() || !this.visible) { Text('账本已锁定').fontSize(16) }
      else {
        Column() {
          Scroll(this.scrollerFor(name)) {
            Column() {
              if (this.busy) {
                Row({ space: 10 }) {
                  LoadingProgress().width(18).height(18)
                  Text('正在处理，请稍候').fontSize(13).fontColor($r('app.color.text_secondary'))
                }.width('100%').padding({ bottom: 6 })
              }
              this.notice()
              if (name === 'detail') { this.detailView() }
              else if (name === 'edit') { this.contractEditor() }
              else if (name === 'template') { this.templateEditor() }
              else if (name === 'event') { this.eventEditor() }
              else if (name === 'company') { this.companyEditor() }
            }.width('100%').constraintSize({maxWidth:760}).padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 8, bottom: 24 })
              .alignItems(HorizontalAlign.Start).enabled(!this.busy)
          }.width('100%').layoutWeight(1).scrollBar(BarState.Auto).align(Alignment.Top)
          Column() {this.actionBar(name)}.width('100%').constraintSize({maxWidth:760}).padding({left:16,right:16,bottom:this.safeBottom})
        }.width('100%').height('100%')
      }
    }.hideBackButton(true).hideTitleBar(!this.active() || !this.visible)
      .titleBar(harmonyTitleBar((): void => this.destinationHeader(name)))
      .bindToScrollable([this.scrollerFor(name)])
      .backgroundColor($r('app.color.canvas'))
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
      .onBackPressed(() => { this.back(); return true; })
  }
  @Builder
  filtersSheet() {
    Column() {
      Row() {
        ContractHeading({title:'筛选合同'}).layoutWeight(1)
        PageGuide({ topic: 'contracts' })
      }.width('100%').padding({ right: 44 })
      Text('所属项目').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
      Select(this.projectOptions()).value(this.filterProject ? this.label(this.filterProject) : '全部项目').height(52).width('100%').onSelect((index:number)=>{this.filterProject=index ? text(this.list('project')[index-1],'id') : '';}).margin({bottom:24})
      Text('履约状态').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
      Select(this.options(['全部状态'].concat(CONTRACT_STATES))).value(this.filterStatus).height(52).width('100%').onSelect((index:number)=>{this.filterStatus=['全部状态'].concat(CONTRACT_STATES)[index];}).margin({bottom:24})
      Row({space:12}) {
        Button('重置').height(48).width(90).fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface')).onClick(()=>{this.clearFilters();})
        Button('显示结果').height(48).layoutWeight(1).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.applyFilters();})
      }.width('100%')
    }.width('100%').padding({left:24,right:24,bottom:32}).backgroundColor($r('app.color.canvas'))
  }
  @Builder
  selectionSheet() {
    Column() {
      Row() {
        ContractHeading({title:this.selectionTarget === 'templateId' ? '选择合同模板' : this.selectionTarget === 'projectId' ? '选择项目' : '选择合作方'}).layoutWeight(1)
        PageGuide({ topic: 'contracts' })
      }.width('100%').padding({ right: 44 })
      Search({value:this.selectionQuery,placeholder:'输入名称搜索'}).height(48).backgroundColor($r('app.color.input_surface')).borderRadius(14).onChange((value:string)=>{this.selectionQuery=value;}).margin({bottom:16})
      Scroll() {
        Column() {
          if (this.selectionTarget === 'templateId') {Button('暂不选择模板').height(48).width('100%').fontColor($r('app.color.text_secondary')).backgroundColor($r('app.color.surface')).onClick(()=>{const blank:DataRecord={};this.chooseSelection(blank);}).margin({bottom:8})}
          ForEach(this.selectionRows(),(row:DataRecord)=>{
            Button() {Row({space:12}) {Text(text(row,'name')).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start);if(text(row,'id') === this.form[this.selectionTarget]){SymbolGlyph($r('sys.symbol.checkmark')).fontSize(20).fontColor([$r('app.color.accent')]).accessibilityLevel('no')}}.width('100%')}.type(ButtonType.Normal).width('100%').constraintSize({minHeight:56}).padding(16).backgroundColor($r('app.color.surface')).borderRadius(12).onClick(()=>{this.chooseSelection(row);}).margin({bottom:8})
          },(row:DataRecord)=>text(row,'id'))
          if (!this.selectionRows().length) {Text('没有匹配结果，请先在账本中登记。').fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%').padding(20)}
        }.width('100%')
      }.width('100%').layoutWeight(1).align(Alignment.Top)
    }.width('100%').height('100%').padding({left:24,right:24,bottom:24}).backgroundColor($r('app.color.canvas'))
  }
  @Builder
  mappingSheet() {
    Scroll() {
      Column() {
        Row() {
          ContractHeading({title:'调整填充字段'}).layoutWeight(1)
          PageGuide({ topic: 'contracts' })
        }.width('100%').padding({ right: 44 })
        ContractField({label:'字段名称',value:this.mappingName,error:this.mappingError,onValueChange:(value:string)=>{this.mappingName=value;this.mappingError='';}})
        Text('资料来源').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
        Select(bindingKeys().map((key:string):SelectOption=>{return {value:bindingLabel(key)};})).value(bindingLabel(this.mappingBinding)).height(52).width('100%').onSelect((index:number)=>{this.mappingBinding=bindingKeys()[index];}).margin({bottom:20})
        Text('模板原文').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:8})
        Text(text(recordArray(this.template,'fields')[this.mappingIndex] || {},'original')).fontSize(15).lineHeight(25).fontColor($r('app.color.text_primary')).width('100%').padding(14).borderRadius(12).backgroundColor($r('app.color.input_surface')).copyOption(CopyOptions.LocalDevice).margin({bottom:20})
        Row() {Text('参与合同填充').fontSize(15).fontColor($r('app.color.text_primary')).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.mappingEnabled}).onChange((value:boolean)=>{this.mappingEnabled=value;})}.width('100%').margin({bottom:24})
        Button('完成字段调整').height(48).width('100%').fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.saveMapping();}).margin({bottom:12})
        Button('移除此字段').height(44).width('100%').fontSize(14).fontColor($r('app.color.contract_danger')).backgroundColor(Color.Transparent).onClick(()=>{this.removeMapping();})
      }.width('100%').padding({left:24,right:24,bottom:28})
    }.width('100%').height('100%').backgroundColor($r('app.color.canvas')).align(Alignment.Top)
  }
  @Builder
  clauseSheet() {
    Column({space:16}) {
      Row() {
        ContractHeading({title:'修改条款文字',subtitle:'应用到草稿后，点保存模板生成修订版 Word'}).layoutWeight(1)
        PageGuide({ topic: 'contracts' })
      }.width('100%').padding({ right: 44 })
      TextArea({text:this.clauseText}).layoutWeight(1).width('100%').fontSize(16).fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface')).accessibilityText('本段文字').onChange((v:string)=>{this.clauseText=v;})
      if (this.clauseError) { Text(this.clauseError).fontSize(14).fontColor($r('app.color.warning_text')).width('100%') }
      Button('应用到模板草稿').width('100%').height(48).enabled(!this.busy).onClick(()=>{this.applyClause();})
    }.padding(20).width('100%').height('100%').backgroundColor($r('app.color.canvas'))
  }
  @Builder
  activeSheet() {
    if (this.sheetKind === 'filters') { this.filtersSheet() }
    else if (this.sheetKind === 'selection') { this.selectionSheet() }
    else if (this.sheetKind === 'clause') { this.clauseSheet() }
    else { this.mappingSheet() }
  }
  build() {
    Column() {
      HdsNavigation(this.paths) {
        if (!this.active() || !this.visible) {Text('账本已锁定').fontSize(16)}
        else {
          Column() {
            Text(this.list('contract').length + ' 份合同 · ' + this.pendingCount() + ' 个待跟进节点').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%').padding({left:24,right:24,top:2,bottom:14})
            if (this.message) { Column() { this.notice() }.width('100%').constraintSize({maxWidth:760}).padding({left:20,right:20}) }
            Tabs({index:this.rootTab,barPosition:BarPosition.Start}) {
              TabContent() {Scroll(this.listScrollers[0]){Column(){this.contractList()}.width('100%').constraintSize({maxWidth:760}).padding({left:20,right:20,top:18,bottom:24})}.width('100%').height('100%').align(Alignment.Top)}.tabBar(this.tabStyle('合同'))
              TabContent() {Scroll(this.listScrollers[1]){Column(){this.templateList()}.width('100%').constraintSize({maxWidth:760}).padding({left:20,right:20,top:18,bottom:24})}.width('100%').height('100%').align(Alignment.Top)}.tabBar(this.tabStyle('模板'))
              TabContent() {Scroll(this.listScrollers[2]){Column(){this.taskList()}.width('100%').constraintSize({maxWidth:760}).padding({left:20,right:20,top:18,bottom:24})}.width('100%').height('100%').align(Alignment.Top)}.tabBar(this.tabStyle('待办'))
            }.layoutWeight(1).width('100%').barMode(BarMode.Fixed).barHeight('auto').onChange((index:number)=>{this.changeSection(index);})
            if (this.rootTab !== 2) {
              Row() {Button(this.busy ? '正在处理…' : this.rootTab === 1 ? '上传合同模板' : '新建合同').height(50).width('100%').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).enabled(!this.busy).onClick(()=>{if(this.rootTab === 1)this.uploadTemplate();else this.editContract();})}.width('100%').constraintSize({maxWidth:760}).padding({left:20,right:20,top:10,bottom:16})
            }
          }.width('100%').height('100%').padding({ bottom: this.safeBottom })
        }
      }.width('100%').height('100%').mode(NavigationMode.Stack).navDestination(this.destination)
        .hideBackButton(true).hideTitleBar(!this.active() || !this.visible).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader(), true))
        .bindToScrollable([this.listScrollers[this.rootTab]])
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
      .bindSheet($$this.sheetVisible,this.activeSheet,{height:this.sheetKind === 'filters' ? SheetSize.MEDIUM : SheetSize.LARGE,showClose:true,backgroundColor:$r('app.color.canvas'),onWillDismiss:(action:DismissSheetAction)=>{this.dismissSheet(action);}})
  }
}
