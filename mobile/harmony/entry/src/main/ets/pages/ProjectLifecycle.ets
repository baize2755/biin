import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
// Native API26 project lifecycle. Recognition always uses the authenticated Doubao bridge.
import { router, uiMaterial } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { chooseAttachment } from '../services/HarmonyServices';
import { DataRecord, text, LedgerError, localDate, validDate } from '../core/LedgerCore';
import { copyRecord, recordArray } from '../core/ContractForms';
import { PHASE_KEYS,PHASE_NAMES,ANCHOR_KEYS,ANCHOR_NAMES,DOCUMENT_KEYS,DOCUMENT_NAMES,CATEGORY_KEYS,CATEGORY_NAMES,objectAt,numeric,amountText,yuanText,named,nodeState,dateLists,assignedScheduleAccess,assignedTaskInput } from '../core/ProjectWorkspace';
import { calendarStart,calendarEnd,pickerDate,pickedValue } from '../core/DateFields';
import { FormDate } from '../components/FormFields';
import { ContractField,ContractNote,ContractHeading } from '../components/ContractFields';
import { LedgerBackButton, LedgerEmpty,LedgerInfoRow,LedgerMenuRow } from '../components/LedgerUI';
import { ProjectSchedule } from '../components/ProjectSchedule';
import { QuoteBreakdown } from '../components/QuoteBreakdown';
import { scheduleDayLabel, scheduleRange } from '../core/ProjectDisplay';
interface ProjectParams { projectId: string; fileId?: string; }
interface FileParams { id: string; name: string; }
@Component
struct LifeSelect {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop keys: string[] = [];
  @Prop names: string[] = [];
  onValue: (value:string) => void = (_value:string):void=>{};
  build() { Column({space:8}){Text(this.label).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%');Select(this.names.map((name:string):SelectOption=>{return {value:name};})).value(this.names[this.keys.indexOf(this.value)] || '请选择').height(52).width('100%').font({size:16}).backgroundColor($r('app.color.input_surface')).borderRadius(12).onSelect((index:number)=>{this.onValue(this.keys[index]);})}.width('100%').margin({bottom:20}) }
}
@Component
struct LifeCheck {
  @Prop label: string = '';
  @Prop checked: boolean = false;
  onValue: (value:boolean) => void = (_value:boolean):void=>{};
  build(){Row({space:12}){Text(this.label).fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary')).layoutWeight(1);Toggle({type:ToggleType.Switch,isOn:this.checked}).selectedColor($r('app.color.accent')).onChange((v:boolean)=>{this.onValue(v);})}.width('100%').margin({top:8,bottom:20})}
}
@Entry
@Component
struct ProjectLifecycle {
  @StorageLink('locked') @Watch('privacyChanged') locked: boolean = true;
  @StorageLink('appVisible') @Watch('privacyChanged') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @StorageLink('reducedMotion') reducedMotion: boolean = false;
  @State data: DataRecord = {};
  @State private schedulePreview: DataRecord[] | undefined = undefined;
  @State private schedulePending: boolean = false;
  @State preview: DataRecord = {};
  @State draft: DataRecord = {};
  @State reviewOptions: DataRecord = {};
  @State form: DataRecord = {};
  @State selected: DataRecord = {};
  @State tab: number = 0;
  @State mode: string = 'overview';
  @State sheet: boolean = false;
  @State sheetKind: string = '';
  @State busy: boolean = false;
  @State message: string = '';
  @State projectId: string = '';
  @State jobs: DataRecord[] = [];
  @State showReviewWarnings: boolean = false;
  private pageShown: boolean = false;
  private pollTimer: number = -1;
  private polling: boolean = false;
  private pollAgain: boolean = false;
  private uploading: boolean = false;
  private generation: number = 0;
  private scheduleRequest: number = 0;
  private loadError: string = '';
  private scope: string = '';
  private formBaseline: string = '';
  private mutationId: string = '';
  private context: common.UIAbilityContext | undefined = undefined;
  private dateOpen: boolean = false;
  private scroller: Scroller = new Scroller();
  private overviewScrollers: Scroller[] = [new Scroller(), new Scroller(), new Scroller(), new Scroller()];
  private assignedScroller: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    this.context = getContext(this) as common.UIAbilityContext;
    const params = router.getParams() as ProjectParams;
    this.projectId = params.projectId;
    this.run(async (): Promise<void> => {
      await this.load();
      if (params.fileId && this.active() && !this.assigned()) await this.recognize(params.fileId, 'timeline');
    });
  }

  onPageShow(): void {
    this.pageShown = true;
    if (!this.active()) return;
    if (!this.busy) this.refresh();
    this.pollJobs();
  }

  onPageHide(): void {
    this.pageShown = false;
    this.stopPolling();
  }

  aboutToDisappear(): void {
    this.onPageHide();
    this.generation++;
  }

  active(): boolean { return !this.locked && this.visible && !!this.scope && this.scope === app.scope; }

  privacyChanged(): void {
    if (!this.active()) {
      this.stopPolling();
      this.generation++;
      this.clearProject();
      this.busy = false;
      this.message = '';
    } else if (this.pageShown) {
      if (!Object.keys(this.data).length) this.refresh();
      this.pollJobs();
    }
  }

  async run(fn: () => Promise<void>): Promise<void> {
    if (this.busy || !this.active()) return;
    this.busy = true;
    const generation = this.generation;
    try {
      await fn();
    } catch (error) {
      if (this.active() && generation === this.generation) {
        this.message = (error as Error).message;
        if ((error as LedgerError).status === 401) app.lock();
      }
    } finally {
      if (generation === this.generation) this.busy = false;
    }
  }

  private clearProject(): void {
    this.data = {};
    this.schedulePreview = undefined;
    this.schedulePending = false;
    this.preview = {};
    this.draft = {};
    this.form = {};
    this.reviewOptions = {};
    this.selected = {};
    this.jobs = [];
    this.mode = 'overview';
    this.sheet = false;
  }

  async load(): Promise<void> {
    if (!this.active() || !this.projectId) return;
    const generation = this.generation;
    const projectId = this.projectId;
    const client = app.client;
    const key = 'schedule:' + projectId;
    const ticket = app.sessionViews.begin(this.scope, key);
    this.scheduleRequest = ticket;
    if (this.message === this.loadError) this.message = '';
    this.loadError = '';
    const input: DataRecord = { 'projectId':projectId };
    const current = (): boolean => this.active() && generation === this.generation && client === app.client &&
      projectId === this.projectId && ticket === this.scheduleRequest;
    // A project assignment can change without a role change. Restricted users
    // must wait for the per-project access decision on every open.
    if (!Object.keys(this.data).length && !this.assigned()) {
      const cached = app.sessionViews.read(this.scope, key);
      this.schedulePreview = cached ? recordArray(cached, 'tasks') : undefined;
    }
    this.schedulePending = true;
    try {
      const result = await client.projectAction('overview', input);
      if (current() && app.sessionViews.current(this.scope, key, ticket)) this.installOverview(result, ticket);
    } catch (error) {
      if (!app.sessionViews.current(this.scope, key, ticket)) return;
      const denied = [401, 403, 404].includes((error as LedgerError).status);
      if (denied) app.sessionViews.forget(this.scope, key);
      if (!current()) return;
      if (denied) {
        this.stopPolling();
        this.clearProject();
      }
      this.loadError = (error as Error).message;
      throw error as Error;
    } finally {
      if (current()) this.schedulePending = false;
    }
  }

  async refresh(): Promise<void> {
    await this.run(async (): Promise<void> => {
      const generation = this.generation;
      await this.load();
      if (!this.active() || generation !== this.generation || !text(this.preview, 'importId')) return;
      const input: DataRecord = { 'importId':text(this.preview, 'importId') };
      const result = await app.client.projectAction('preview', input);
      if (this.active() && generation === this.generation) this.preview = result;
    });
    this.pollJobs();
  }

  stopPolling(): void {
    if (this.pollTimer < 0) return;
    clearTimeout(this.pollTimer);
    this.pollTimer = -1;
  }

  pendingJobs(): DataRecord[] {
    return this.jobs.filter((job: DataRecord) => ['queued', 'running'].includes(text(job, 'state')));
  }

  async pollJobs(): Promise<void> {
    if (!this.pageShown || !this.active() || !this.projectId || this.assigned()) return;
    if (this.polling) { this.pollAgain = true; return; }
    this.stopPolling();
    this.polling = true;
    const generation = this.generation;
    let retry = false;
    try {
      const input: DataRecord = { 'projectId':this.projectId };
      const result = await app.client.projectAction('jobs', input);
      if (this.active() && this.pageShown && generation === this.generation) {
        this.jobs = recordArray(result, 'jobs');
      }
    } catch (error) {
      if (this.active() && generation === this.generation) {
        const failure = error as LedgerError;
        if (failure.status === 401) app.lock();
        else retry = failure.status !== 404 && failure.status !== 403;
      }
    } finally {
      this.polling = false;
      const delay = this.pollAgain ? 0 : 3000;
      const checkAgain = this.pollAgain || retry || this.pendingJobs().length || generation !== this.generation;
      this.pollAgain = false;
      if (this.active() && this.pageShown && checkAgain) {
        this.pollTimer = setTimeout(() => { this.pollTimer = -1; this.pollJobs(); }, delay);
      }
    }
  }

  showSubmitted(): void {
    this.mode = 'overview';
    this.tab = 3;
    this.message = '识别任务已提交，可在此查看进度和结果。';
    this.pollJobs();
  }

  async openJob(job: DataRecord): Promise<void> {
    if (text(this.preview, 'importId') === text(job, 'id')) {
      this.mode = 'review';
      return;
    }
    await this.run(async (): Promise<void> => {
      const generation = this.generation;
      const input: DataRecord = { 'importId':text(job, 'id') };
      const result = await app.client.projectAction('preview', input);
      if (!this.active() || generation !== this.generation) return;
      const source = this.rows('contractFiles').find((file: DataRecord) => text(file, 'id') === text(job, 'fileId')) || {};
      this.preview = result;
      this.draft = objectAt(result, 'editable');
      this.reviewOptions = { 'contractId':text(source, 'contractId') };
      this.mode = 'review';
      this.showReviewWarnings = false;
      this.message = '';
      this.scroller.scrollEdge(Edge.Top);
    });
  }

  async retryJob(job: DataRecord): Promise<void> {
    await this.run(async (): Promise<void> => {
      const generation = this.generation;
      const input: DataRecord = { 'jobId':text(job, 'id') };
      await app.client.projectAction('retry', input);
      if (this.active() && generation === this.generation) this.showSubmitted();
    });
  }

  jobLabel(job: DataRecord): string {
    const state = text(job, 'state');
    if (state === 'ready') return '待核对';
    if (state === 'failed') return '识别中断';
    if (state === 'queued') return '排队中';
    const stage = text(job, 'stage') || '读取原件';
    const total = numeric(job, 'total');
    return total > 0 ? stage + ' · ' + text(job, 'completed') + '/' + total : stage;
  }

  private assigned(): boolean {
    return text(this.data, 'scope') === 'assigned' || assignedScheduleAccess(app.client.session?.permissionKey || '').scoped;
  }

  private installOverview(result: DataRecord, ticket: number = 0): void {
    const id = text(objectAt(result, 'project'), 'id');
    if ((id && id !== this.projectId) || (this.assigned() &&
      (text(result, 'scope') !== 'assigned' || id !== this.projectId))) {
      throw new LedgerError('项目授权已改变，请返回项目列表重新核对。', 403);
    }
    if (ticket && (!id || (text(result, 'scope') !== 'assigned' && !Array.isArray(objectAt(result, 'plan')['tasks'])))) {
      throw new LedgerError('未取得完整项目排期，请刷新后核对。', 422);
    }
    this.data = result;
    this.schedulePreview = undefined;
    const key = 'schedule:' + this.projectId;
    if (ticket === 0) {
      // A confirmed mutation supersedes any older read in another view.
      app.sessionViews.forget(this.scope, 'calendar');
      app.sessionViews.forget(this.scope, 'brief');
    }
    if (this.assigned() || id !== this.projectId || !Array.isArray(this.plan()['tasks'])) {
      app.sessionViews.forget(this.scope, key);
      return;
    }
    const safe: DataRecord = { 'tasks':this.tasks() };
    const write = ticket || app.sessionViews.begin(this.scope, key);
    app.sessionViews.save(this.scope, key, write, safe);
  }

  private canAssignedTask(permission: string): boolean {
    const access = assignedScheduleAccess(app.client.session?.permissionKey || '');
    return text(this.data, 'scope') === 'assigned' && text(objectAt(this.data, 'project'), 'id') === this.projectId &&
      Array.isArray(this.plan()['tasks']) && access.permissions.includes('project.schedule') &&
      access.permissions.includes('project.' + permission);
  }

  private async changeAssignedProgress(): Promise<void> {
    if (!this.active() || this.busy || !this.canAssignedTask('progress')) return;
    const selected = this.selected;
    if (selected['done'] !== true) {
      this.open('progress', selected);
      return;
    }

    const generation = this.generation;
    const answer = await this.getUIContext().getPromptAction().showDialog({
      title: '撤销完成状态？', message: '此节点会恢复为待完成，并清除实际完成日期。',
      buttons: [{ text: '保留完成', color: $r('app.color.text_secondary') },
        { text: '撤销完成', color: $r('app.color.accent') }]
    });
    if (answer.index === 1 && this.active() && generation === this.generation && this.selected === selected) {
      const input: DataRecord = { 'id': text(selected, 'id'), 'done': false, 'actualDate': '' };
      await this.immediate('updateProgress', input);
    }
  }

  private async archiveAssignedTask(): Promise<void> {
    if (!this.active() || this.busy || !this.canAssignedTask('archiveTask')) return;
    const selected = this.selected;
    const generation = this.generation;
    const answer = await this.getUIContext().getPromptAction().showDialog({
      title: '归档此制片节点？', message: '归档后，此节点将从项目排期中移除。',
      buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '归档', color: $r('app.color.accent') }]
    });
    if (answer.index === 1 && this.active() && generation === this.generation && this.selected === selected) {
      const input: DataRecord = { 'id': text(selected, 'id') };
      await this.immediate('archiveTask', input);
    }
  }

  plan():DataRecord{return objectAt(this.data,'plan');}
  finance():DataRecord{return objectAt(this.data,'finance');}
  rows(key:string):DataRecord[]{return recordArray(this.data,key);}
  tasks():DataRecord[]{return recordArray(this.plan(),'tasks').filter((t:DataRecord)=>t['archived']!==true);}
  documents():DataRecord[]{return this.rows('documents');}
  title():string{return text(objectAt(this.data,'project'),'name')||'项目全周期';}
  label(id:string):string{return text(this.rows('contacts').concat(this.rows('contracts')).find((r:DataRecord)=>text(r,'id')===id)||{},'name')||'未关联';}
  ids(rows:DataRecord[]):string[]{return [''].concat(rows.map((r:DataRecord)=>text(r,'id')));}
  names(rows:DataRecord[]):string[]{return ['暂不选择'].concat(rows.map((r:DataRecord)=>text(r,'name')||text(r,'title')));}
  set(key:string,value:Object):void{const next=copyRecord(this.form);next[key]=value;this.form=next;}
  setReview(key:string,value:Object):void{const next=copyRecord(this.reviewOptions);next[key]=value;this.reviewOptions=next;}
  open(kind:string,row:DataRecord={}):void{
    if (this.assigned()) {
      const permission = kind === 'task' ? (text(row, 'id') ? 'editTask' : 'createTask') :
        kind === 'progress' && text(row, 'id') ? 'progress' : '';
      if (!permission || !this.canAssignedTask(permission)) return;
    }
    this.message='';this.sheetKind=kind;this.form=copyRecord(row);this.mutationId=util.generateRandomUUID();if(kind==='task'&&!text(row,'id')){this.set('phase','custom');if(!this.assigned()){this.set('done',false);this.set('remind',false);}}if(kind==='progress'){this.set('actualDate',localDate());}if(kind==='node'&&!text(row,'id')){this.usePreset('custom');}if(kind==='node'){this.set('amount',yuanText(row,'amountCents'));}if(kind==='import')this.set('documentType',this.tab===2?'quote':this.tab===1?'terms':'timeline');if(kind==='anchor')this.set('anchor','actualDelivery');if(kind==='budget'||kind==='commitment')this.set('amount',yuanText(row,'amountCents'));if(kind==='commitment'&&!text(row,'status'))this.set('status','draft');if(kind==='activate'){this.set('taxHandling','gross_as_cost');this.set('taxRate','0');}if(kind==='etc')this.set('amount',yuanText(this.finance(),'etcCents'));if(kind==='policy'){this.set('remindersEnabled',this.plan()['remindersEnabled']!==false);this.set('holidays',((objectAt(this.plan(),'calendar')['holidays']||[]) as string[]).join('\n'));this.set('workdays',((objectAt(this.plan(),'calendar')['workdays']||[]) as string[]).join('\n'));}this.formBaseline=JSON.stringify(this.form);this.sheet=true;}
  usePreset(id:string):void{const p=this.rows('presets').find((r:DataRecord)=>text(r,'id')===id)||{};const n=copyRecord(this.form);for(const k of ['category','anchor','conditions','offsetDays'])if(p[k]!==undefined)n[k]=p[k];n['title']=text(p,'name');n['preset']=id;n['amountMode']='fixed';n['calendarMode']='calendar';n['status']='open';this.form=n;}
  toggleCondition(key:string,value:boolean):void{const current=(this.form['conditions']||[]) as string[];this.set('conditions',value?current.filter((v:string)=>v!==key).concat([key]):current.filter((v:string)=>v!==key));}
  async closeSheet(action?:DismissSheetAction):Promise<void>{if(this.busy)return;if(this.formBaseline===JSON.stringify(this.form)){this.sheet=false;if(action)action.dismiss();return;}try{const r=await this.getUIContext().getPromptAction().showDialog({title:'保留这次填写？',message:'返回会放弃本次未保存的调整。',buttons:[{text:'继续填写',color:$r('app.color.accent')},{text:'放弃并返回',color:$r('app.color.text_secondary')}]});if(r.index===1&&this.active()){this.sheet=false;if(action)action.dismiss();}}catch(_){}}
  onBackPress():boolean{if(this.busy){this.message='正在处理，请稍候';return true;}if(this.sheet){this.closeSheet();return true;}if(this.mode!=='overview'){if(this.mode==='review'){this.getUIContext().getPromptAction().showDialog({title:'返回项目？',message:'可在「资料版本」再次打开。',buttons:[{text:'继续核对',color:$r('app.color.accent')},{text:'返回项目',color:$r('app.color.text_secondary')}]}).then((r)=>{if(r.index===1&&this.active())this.mode='overview';});}else this.mode='overview';return true;}router.back();return true;}
  async showRecord(mode: string, row: DataRecord): Promise<void> {
    if (mode !== 'document') {
      this.mode = mode;
      this.selected = copyRecord(row);
      this.message = '';
      this.scroller.scrollEdge(Edge.Top);
      return;
    }
    await this.run(async (): Promise<void> => {
      const generation = this.generation;
      const input: DataRecord = { 'projectId':this.projectId, 'documentId':text(row, 'id') };
      const result = await app.client.projectAction('document', input);
      if (!this.active() || generation !== this.generation) return;
      this.selected = result;
      this.mode = 'document';
      this.message = '';
      this.scroller.scrollEdge(Edge.Top);
    });
  }
  async command(action: string, input: DataRecord): Promise<void> {
    const assigned = this.assigned();
    if (assigned) {
      const id = text(input, 'id');
      const permission = action === 'saveTask' ? (id ? 'editTask' : 'createTask') :
        action === 'updateProgress' ? 'progress' : action === 'archiveTask' ? 'archiveTask' : '';
      if (!permission || !this.canAssignedTask(permission) ||
          ((action !== 'saveTask' || id) && !this.tasks().some(task => text(task, 'id') === id))) {
        throw new LedgerError('当前账号没有此排期操作权限。', 403);
      }
    }

    const generation = this.generation;
    const body: DataRecord = {
      'projectId': this.projectId, 'revision': numeric(this.data, 'revision'),
      'mutationId': this.mutationId || util.generateRandomUUID(), 'action': action,
      'input': assigned && action === 'saveTask' ? assignedTaskInput(input) : input, 'compact': true
    };
    const result = await app.client.projectAction('command', body);
    if (!this.active() || generation !== this.generation) return;

    this.installOverview(result);
    this.sheet = false;
    this.mutationId = '';
    this.mode = 'overview';
    this.message = assigned ? '已同步到项目排期' :
      action === 'deleteDocument' ? '资料版本已删除' : '已保存，关联日期与费用预测已更新';
    await app.refresh();
  }
  async immediate(action:string,input:DataRecord):Promise<void>{this.mutationId=util.generateRandomUUID();await this.run(async():Promise<void>=>{await this.command(action,input);});}
  async upload(): Promise<void> {
    if (!this.active() || this.busy || this.uploading || !this.context) return;
    const type = text(this.form, 'documentType') || 'timeline';
    const existing = text(this.form, 'existingFileId');
    const scheduleYear = type === 'timeline' ? text(this.form, 'scheduleYear') : '';
    if (scheduleYear && !/^20\d{2}$/.test(scheduleYear)) {
      this.message = '请填写四位排期年份，或留空由原件判断';
      return;
    }
    this.sheet = false;
    if (type === 'terms' && existing) {
      await this.run(async (): Promise<void> => { await this.recognize(existing, type); });
      return;
    }
    const projectId = this.projectId;
    const scope = this.scope;
    this.uploading = true;
    try {
      const file = await chooseAttachment(this.context, app.client, projectId, type, scheduleYear);
      if (file && this.pageShown && this.active() && app.scope === scope && this.projectId === projectId) {
        this.showSubmitted();
      }
    } catch (error) {
      if (this.active() && app.scope === scope) {
        this.message = (error as Error).message;
        if ((error as LedgerError).status === 401) app.lock();
      }
    } finally {
      this.uploading = false;
    }
  }

  async recognize(fileId: string, type: string): Promise<void> {
    const generation = this.generation;
    const input: DataRecord = { 'projectId':this.projectId, 'fileId':fileId, 'documentType':type };
    await app.client.projectAction('startJob', input);
    if (this.active() && generation === this.generation) this.showSubmitted();
  }

  async confirmImport():Promise<void>{await this.run(async():Promise<void>=>{if(this.reviewOptions['confirmed']!==true)throw new LedgerError('请核对原件并勾选确认');const body=copyRecord(this.reviewOptions);body['importId']=text(this.preview,'importId');body['revision']=numeric(this.preview,'revision');body['editedPayload']=this.draft;body['compact']=true;const generation=this.generation;const result=await app.client.projectAction('confirm',body);if(!this.active()||generation!==this.generation)return;this.installOverview(result);this.mode='overview';this.tab=3;this.preview={};this.draft={};this.message='新版本已保存';this.pollJobs();await app.refresh();});}
  editReview(kind:string,row:DataRecord):void{this.open(kind,row);}
  async saveForm():Promise<void>{await this.run(async():Promise<void>=>{const input=copyRecord(this.form),kind=this.sheetKind;
    if (kind === 'progress') {
      const actualDate = text(input, 'actualDate');
      if (!validDate(actualDate)) throw new LedgerError('请选择实际完成日期。');
      const progress: DataRecord = { 'id': text(input, 'id'), 'done': true, 'actualDate': actualDate };
      await this.command('updateProgress', progress);
      return;
    }
    if(kind==='reviewTask'||kind==='reviewItem'){const key=kind==='reviewTask'?'tasks':'items';const next=copyRecord(this.draft);next[key]=recordArray(this.draft,key).map((r:DataRecord)=>text(r,'id')===text(input,'id')?input:r);this.draft=next;this.sheet=false;return;}if(kind==='node'){if(!/^-?\d+$/.test(text(input,'offsetDays')))throw new LedgerError('请按合同补充有效的前后天数，不能采用空白天数');input['offsetDays']=Number(text(input,'offsetDays'));input['percent']=Number(text(input,'percent')||0);}if(kind==='policy'){const calendar:DataRecord={'holidays':dateLists(text(input,'holidays')),'workdays':dateLists(text(input,'workdays'))};input['calendar']=calendar;}if(kind==='payment'){const node=this.rows('nodes').find((r:DataRecord)=>text(r,'id')===text(input,'id'))||{};let allocations=recordArray(node,'entryAllocations').map((a:DataRecord):DataRecord=>{const row:DataRecord={'entryId':text(a,'entryId'),'amount':yuanText(a,'amountCents')};return row;});if(text(input,'entryId')){const a:DataRecord={'entryId':text(input,'entryId'),'amount':text(input,'amount')};allocations=allocations.filter((r:DataRecord)=>text(r,'entryId')!==text(input,'entryId')).concat([a]);}if(input['clear']===true)allocations=[];input['allocations']=allocations;}const actions:Record<string,string>={'task':'saveTask','node':'saveNode','anchor':'setAnchor','budget':'saveBudgetLine','etc':'setEtc','commitment':'saveCommitment','allocation':'allocateCost','payment':'matchPayment','activate':'activateBudget','policy':'setPolicy'};await this.command(actions[kind],input);});}
  pickDate(key:string):void{if(this.busy||this.dateOpen)return;this.dateOpen=true;const generation=this.generation;try{this.getUIContext().showDatePickerDialog({start:calendarStart(),end:calendarEnd(),selected:pickerDate(text(this.form,key)),lunar:false,showTime:false,mode:DatePickerMode.DATE,onDateAccept:(date:Date)=>{if(this.active()&&generation===this.generation&&!this.busy)this.set(key,pickedValue(date));},onDidDisappear:()=>{this.dateOpen=false;}});}catch(_){this.dateOpen=false;this.message='日期选择器未打开，请重试';}}
  async file(record: DataRecord): Promise<void> {
    const attachment = recordArray(record, 'attachments')[0];
    if (attachment) this.viewSource(attachment);
  }
  viewSource(attachment: DataRecord): void {
    if (!text(attachment, 'id')) return;
    const params: FileParams = {id:text(attachment, 'id'),name:text(attachment, 'name')};
    router.pushUrl({url:'pages/AttachmentPreview',params:params});
  }
  financeRows(key:string):DataRecord[]{return recordArray(this.finance(),key);}
  costChoices():DataRecord[]{return this.financeRows('costs').filter((c:DataRecord)=>numeric(c,'amountCents')>0).map((c:DataRecord):DataRecord=>{const r:DataRecord={'id':text(c,'entryId'),'name':(text(objectAt(c,'record'),'doc')||text(objectAt(c,'record'),'name')||'成本')+' · '+amountText(c,'amountCents')};return r;});}
  entryChoices():DataRecord[]{return this.rows('entries').filter((r:DataRecord)=>['sale_bank','receive_ar','receive_advance','vendor_bank','pay_vendor','prepay_vendor','refund_client','refund_advance','refund_vendor'].includes(text(r,'type'))).map((r:DataRecord):DataRecord=>{const row:DataRecord={'id':text(r,'id'),'name':text(r,'date')+' · '+text(r,'doc')+' · '+text(r,'amount')+'元'};return row;});}
  budgetChoices():DataRecord[]{return this.financeRows('lines');}
  documentActive(row:DataRecord):boolean{const active=objectAt(this.plan(),'activeDocuments');const refs:string[]=[text(active,'timeline'),text(active,'quote')];for(const v of Object.values(objectAt(active,'costs')))refs.push(String(v));for(const v of Object.values(objectAt(active,'terms')))refs.push(String(v));return refs.includes(text(row,'id'));}
  costDocuments():DataRecord[]{return this.documents().filter((d:DataRecord)=>text(d,'documentType')==='cost').map((d:DataRecord):DataRecord=>{const row:DataRecord={'id':text(d,'id'),'name':this.label(text(d,'contactId'))+' · V'+text(d,'version')+' · '+amountText(d,'acceptedTotalCents')};return row;});}
  material():uiMaterial.ImmersiveMaterial{const feedback:uiMaterial.LightEffectOptions={};const options:uiMaterial.ImmersiveOptions={style:uiMaterial.ImmersiveStyle.ULTRA_THIN,colorInvert:true,interactive:!this.reducedMotion,lightEffect:this.reducedMotion?null:feedback,applyShadow:true};return new uiMaterial.ImmersiveMaterial(options);}
  tabStyle(title:string):SubTabBarStyle{return new SubTabBarStyle(title).labelStyle({font:{size:14,weight:FontWeight.Medium}}).padding({top:12,bottom:12,left:8,right:8});}
  @Builder
  notice(){if(this.message){Text(this.message).fontSize(14).lineHeight(23).fontColor($r('app.color.warning_text')).width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(14).margin({bottom:18})}}
  @Builder
  field(key:string,label:string){ContractField({label:label,value:text(this.form,key),onValueChange:(v:string)=>{this.set(key,v);}})}
  @Builder
  numberField(key:string,label:string){ContractField({label:label,value:text(this.form,key),inputType:InputType.NUMBER_DECIMAL,onValueChange:(v:string)=>{this.set(key,v);}})}
  @Builder
  dateField(key:string,label:string){FormDate({label:label,value:text(this.form,key),optional:true,onPick:()=>{this.pickDate(key);},onClear:()=>{this.set(key,'');}})}
  @Builder
  choice(key:string,label:string,keys:string[],names:string[]){LifeSelect({label:label,value:text(this.form,key),keys:keys,names:names,onValue:(v:string)=>{this.set(key,v);}})}
  @Builder
  check(key:string,label:string){LifeCheck({label:label,checked:this.form[key]===true,onValue:(v:boolean)=>{this.set(key,v);}})}
  @Builder
  item(title:string,subtitle:string,mode:string,row:DataRecord){Column(){LedgerMenuRow({title:title,subtitle:subtitle,onChoose:()=>{this.showRecord(mode,row);}})}.width('100%').borderRadius(20).clip(true).margin({bottom:12})}
  @Builder
  mainMenu(){Menu(){MenuItem({content:'查看识别任务'}).onClick(()=>{this.mode='overview';this.tab=3;this.pollJobs();});MenuItem({content:'导入项目资料 · 豆包识别'}).onClick(()=>{this.open('import');});MenuItem({content:'记录实际交付 / 验收'}).onClick(()=>{this.open('anchor');});MenuItem({content:'提醒与工作日历'}).onClick(()=>{this.open('policy');});if(text(this.preview,'importId')){MenuItem({content:'继续核对识别草稿'}).onClick(()=>{this.mode='review';});}MenuItem({content:'刷新并保留填写'}).onClick(()=>{this.refresh();});}}
  @Builder
  production() {
    if (this.tasks().length || this.schedulePreview !== undefined ||
        (this.schedulePending && !Object.keys(this.data).length)) {
      ProjectSchedule({ tasks:this.schedulePreview || this.tasks(), readOnly:!Object.keys(this.data).length,
        pending:this.schedulePreview === undefined && this.schedulePending && !Object.keys(this.data).length,
        onTask:(row: DataRecord) => { this.showRecord('task', row); } })
      if (this.schedulePreview !== undefined && !this.schedulePending) {
        Text('正在查看上次同步的排期').fontSize(13).fontColor($r('app.color.text_secondary'))
      }
    } else if (Object.keys(this.data).length) {
      LedgerEmpty({ title:'还没有制片排期', subtitle:'上传制片时间表，或手动添加节点。' })
    }
  }
  @Builder
  business(){ContractHeading({title:'每个约定，都有依据',subtitle:'预付款跟随开拍日；交付后付款等待实际交付。默认天数只是示例，请按合同修改。'});Column(){LedgerInfoRow({label:'实际交付',value:text(objectAt(this.data,'anchors'),'actualDelivery')});LedgerInfoRow({label:'实际验收',value:text(objectAt(this.data,'anchors'),'acceptedAt')})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:20});ForEach(this.rows('nodes'),(r:DataRecord)=>{this.item(text(r,'title'),(text(r,'dueDate')||'等待实际条件')+' · '+nodeState(r),'node',r)},(r:DataRecord)=>text(r,'id')+JSON.stringify(r));if(!this.rows('nodes').length){LedgerEmpty({title:'从预设或合同条款开始',subtitle:'选择开拍前预付款、交付后尾款、验收且收票后付款，或自定义规则。'})}}
  @Builder
  costMenu(){Menu(){MenuItem({content:'增加预算费用行'}).onClick(()=>{this.open('budget');});MenuItem({content:'从供应商成本表建立预算'}).onClick(()=>{this.open('activate');});MenuItem({content:'更新剩余未承诺估算'}).onClick(()=>{this.open('etc');});MenuItem({content:'归集已入账成本'}).onClick(()=>{this.open('allocation');});MenuItem({content:'登记成本承诺'}).onClick(()=>{this.open('commitment');});}}
  @Builder
  costs(){ContractHeading({title:'报价与成本',subtitle:''});
    ForEach(this.documents().filter((d: DataRecord) => ['quote', 'cost'].includes(text(d, 'documentType')) && this.documentActive(d)),
      (d: DataRecord) => {
        this.item(text(d, 'title'), named(DOCUMENT_KEYS, DOCUMENT_NAMES, text(d, 'documentType')) + ' · V' + text(d, 'version') +
          (d['acceptedTotalCents'] === null ? '' : ' · ' + amountText(d, 'acceptedTotalCents')), 'document', d)
      }, (d: DataRecord) => text(d, 'id'));
    Column(){LedgerInfoRow({label:'项目参考含税额',value:amountText(this.finance(),'quoteGrossCents')});LedgerInfoRow({label:'制作预算',value:amountText(this.finance(),'budgetCents')});LedgerInfoRow({label:'已入账成本',value:amountText(this.finance(),'actualCents')});LedgerInfoRow({label:'已批准未履行承诺',value:amountText(this.finance(),'committedCents')});LedgerInfoRow({label:'剩余未承诺估算',value:amountText(this.finance(),'etcCents')});Text('完工成本预测').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({top:18});Text(amountText(this.finance(),'forecastCents')).fontSize(30).lineHeight(42).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%');Text((numeric(this.finance(),'varianceCents')<0?'预计超预算 ':'预算剩余空间 ')+amountText(this.finance(),'varianceCents')).fontSize(14).lineHeight(24).fontColor($r('app.color.warning_text')).width('100%');Text('未归集实际成本 '+amountText(this.finance(),'unallocatedCents')+'。同一费用已入账但未核销承诺时，预测可能暂时重复，请先归集。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%').margin({top:12})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({bottom:20});Row(){Text('预算与成本归集').fontSize(19).fontColor($r('app.color.text_primary')).layoutWeight(1);Button(){SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')}.width(44).height(44).backgroundColor(Color.Transparent).bindMenu(this.costMenu).accessibilityText('更多成本操作')}.width('100%');ForEach(this.financeRows('lines'),(r:DataRecord)=>{this.item(text(r,'name'),'预算 '+amountText(r,'amountCents')+' · 实际 '+amountText(r,'actualCents'),'budget',r)},(r:DataRecord)=>text(r,'id')+JSON.stringify(r));ContractHeading({title:'成本承诺',subtitle:'草稿不进入预测；批准后按尚未核销的部分计入。'});ForEach(this.financeRows('commitments'),(r:DataRecord)=>{this.item(text(r,'name'),(text(r,'status')==='approved'?'已批准':text(r,'status')==='draft'?'草稿':'已取消')+' · '+amountText(r,'amountCents')+' · 待核销 '+amountText(r,'remainingCents'),'commitment',r)},(r:DataRecord)=>text(r,'id')+JSON.stringify(r));ForEach(recordArray(this.plan(),'allocations'),(a:DataRecord)=>{Row({space:10}){Text('已归集 '+amountText(a,'amountCents')).fontSize(14).lineHeight(24).fontColor($r('app.color.text_secondary')).layoutWeight(1);Button('撤销归集').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{const p:DataRecord={'id':text(a,'id')};this.immediate('removeAllocation',p);})}.width('100%').margin({top:8,bottom:8})},(a:DataRecord)=>text(a,'id'));if(!this.financeRows('lines').length){LedgerEmpty({title:'建立一份可跟踪的成本预算',subtitle:'先上传供应商成本表核对，再从费用菜单采用；也可手动增加费用行。'})}}
  @Builder
  documentList(){
    if (this.jobs.length) {
      ContractHeading({ title:'识别任务', subtitle:'附件上传完成后，可返回或锁屏。识别完成后在这里核对。' })
      ForEach(this.jobs, (job: DataRecord) => {
        Column({ space:8 }) {
          Text(text(job, 'fileName')).fontSize(16).lineHeight(24).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).width('100%')
          Text(named(DOCUMENT_KEYS, DOCUMENT_NAMES, text(job, 'type')) + ' · ' + this.jobLabel(job))
            .fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
          if (text(job, 'error')) {
            Text(text(job, 'error')).fontSize(13).lineHeight(22).fontColor($r('app.color.warning_text')).width('100%')
          }
          if (text(job, 'state') === 'ready' || text(job, 'state') === 'failed') {
            Button(text(job, 'state') === 'ready' ? '核对结果' : '继续识别')
              .height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
              .enabled(!this.busy).onClick(() => {
                if (text(job, 'state') === 'ready') this.openJob(job);
                else this.retryJob(job);
              })
          }
        }.width('100%').padding(16).alignItems(HorizontalAlign.Start).backgroundColor($r('app.color.surface'))
          .borderRadius(18).margin({ bottom:12 })
      }, (job: DataRecord) => text(job, 'id') + ':' + text(job, 'updatedAt') + ':' + this.jobLabel(job))
    }
    ContractHeading({title:'已确认的版本',subtitle:''});
    ForEach(this.documents(),(r:DataRecord)=>{this.item(text(r,'title'),named(DOCUMENT_KEYS,DOCUMENT_NAMES,text(r,'documentType'))+' · V'+text(r,'version')+(this.documentActive(r)?' · 当前采用':'')+(r['acceptedTotalCents']!==null?' · '+amountText(r,'acceptedTotalCents'):''),'document',r)},(r:DataRecord)=>text(r,'id'));if(!this.documents().length){LedgerEmpty({title:'还没有确认的资料',subtitle:'上传排期、报价、成本表或合同条款，由豆包整理并在核对后保存。'})}}
  @Builder
  detailMenu(){Menu(){if(this.mode==='task'){MenuItem({content:'编辑制片节点'}).onClick(()=>{this.open('task',this.selected);});MenuItem({content:'归档节点'}).onClick(()=>{const p:DataRecord={'id':text(this.selected,'id')};this.immediate('archiveTask',p);});}else if(this.mode==='node'){MenuItem({content:'编辑履约规则'}).onClick(()=>{this.open('node',this.selected);});MenuItem({content:'匹配真实收付款'}).onClick(()=>{this.open('payment',this.selected);});MenuItem({content:'完成 / 恢复跟进'}).onClick(()=>{const p:DataRecord={'id':text(this.selected,'id'),'status':text(this.selected,'status')==='done'?'open':'done'};this.immediate('setNodeState',p);});MenuItem({content:'取消 / 恢复节点'}).onClick(()=>{const p:DataRecord={'id':text(this.selected,'id'),'status':text(this.selected,'status')==='cancelled'?'open':'cancelled'};this.immediate('setNodeState',p);});}else if(this.mode==='document'){MenuItem({content:'查看原件'}).onClick(()=>{this.file(this.selected);});MenuItem({content:'恢复采用此资料版本'}).onClick(()=>{this.confirmRestore();});MenuItem({content:'删除此资料版本'}).onClick(()=>{this.deleteDocument();});if(text(this.selected,'documentType')==='cost'){MenuItem({content:'采用成本表建立预算'}).onClick(()=>{const p:DataRecord={'documentId':text(this.selected,'id')};this.open('activate',p);});}if(text(this.selected,'documentType')==='quote'){MenuItem({content:'更新项目参考含税金额'}).onClick(()=>{this.adoptQuote();});}}}}
  async deleteDocument(): Promise<void> {
    const result = await this.getUIContext().getPromptAction().showDialog({
      title:'删除此资料版本？', message:'资料会移出版本列表并取消当前采用。已确认的预算、人工排期和履约记录会保留。',
      buttons:[{text:'返回',color:$r('app.color.text_secondary')},{text:'删除版本',color:'#B24640'}]
    });
    if (result.index !== 1 || !this.active()) return;
    const input: DataRecord = { 'documentId':text(this.selected,'id'), 'confirmed':true };
    await this.immediate('deleteDocument', input);
  }

  async confirmRestore():Promise<void>{const r=await this.getUIContext().getPromptAction().showDialog({title:'采用此历史版本？',message:'人工调整继续保留。真实交付、验收和预算不会随资料版本自动覆盖。',buttons:[{text:'保留当前',color:$r('app.color.text_secondary')},{text:'确认采用',color:$r('app.color.accent')}]});if(r.index===1&&this.active()){const p:DataRecord={'documentId':text(this.selected,'id'),'confirmed':true};this.immediate('restoreDocument',p);}}
  async adoptQuote():Promise<void>{const r=await this.getUIContext().getPromptAction().showDialog({title:'更新项目参考金额？',message:'采用当前客户报价版本的已确认总额；关联的正式合同金额不会修改。',buttons:[{text:'保留当前',color:$r('app.color.text_secondary')},{text:'确认采用',color:$r('app.color.accent')}]});if(r.index===1&&this.active()){const p:DataRecord={'confirmed':true};this.immediate('adoptQuoteAmount',p);}}
  @Builder
  detail(){Column({space:12}){Text(text(this.selected,'title')||text(this.selected,'name')).fontSize(26).lineHeight(37).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%');if(this.mode==='task'){LedgerInfoRow({label:'制片阶段',value:named(PHASE_KEYS,PHASE_NAMES,text(this.selected,'phase'))});LedgerInfoRow({label:'计划窗口',value:scheduleRange(this.selected)});LedgerInfoRow({label:'地点',value:text(this.selected,'location')});LedgerInfoRow({label:'实际完成日',value:text(this.selected,'actualDate') ? scheduleDayLabel(text(this.selected,'actualDate'), true) : ''});LedgerInfoRow({label:'来源依据',value:text(this.selected,'source')})}else if(this.mode==='node'){LedgerInfoRow({label:'履约方向',value:named(CATEGORY_KEYS,CATEGORY_NAMES,text(this.selected,'category'))});LedgerInfoRow({label:'关联约定',value:this.label(text(this.selected,'contractId'))});LedgerInfoRow({label:'截止日',value:text(this.selected,'dueDate')||'等待实际条件'});LedgerInfoRow({label:'金额',value:this.selected['amountCents']===null?'待确认':amountText(this.selected,'amountCents')});LedgerInfoRow({label:'款项状态',value:nodeState(this.selected)});LedgerInfoRow({label:'日期基准',value:named(ANCHOR_KEYS,ANCHOR_NAMES,text(this.selected,'anchor'))+' '+text(this.selected,'offsetDays')+' '+(text(this.selected,'calendarMode')==='working'?'工作日':'自然日')});LedgerInfoRow({label:'其他前提',value:((this.selected['conditions']||[]) as string[]).map((k:string)=>named(ANCHOR_KEYS,ANCHOR_NAMES,k)).join('、')});LedgerInfoRow({label:'等待条件',value:((this.selected['waiting']||[]) as string[]).map((k:string)=>named(ANCHOR_KEYS,ANCHOR_NAMES,k)).join('、')});LedgerInfoRow({label:'合同原文 / 依据',value:text(this.selected,'source')})}else if(this.mode==='budget'){LedgerInfoRow({label:'预算',value:amountText(this.selected,'amountCents')});LedgerInfoRow({label:'实际成本',value:amountText(this.selected,'actualCents')});LedgerInfoRow({label:'未履行承诺',value:amountText(this.selected,'remainingCommittedCents')})}else if(this.mode==='commitment'){LedgerInfoRow({label:'供应商',value:this.label(text(this.selected,'contactId'))});LedgerInfoRow({label:'承诺成本',value:amountText(this.selected,'amountCents')});LedgerInfoRow({label:'状态',value:text(this.selected,'status')});LedgerInfoRow({label:'说明',value:text(this.selected,'note')})}else{LedgerInfoRow({label:'资料类型',value:named(DOCUMENT_KEYS,DOCUMENT_NAMES,text(this.selected,'documentType'))});LedgerInfoRow({label:'版本',value:'V'+text(this.selected,'version')});LedgerInfoRow({label:'原件',value:text(recordArray(this.selected,'attachments')[0]||{},'name')});LedgerInfoRow({label:'模型',value:'豆包 · '+text(this.selected,'model')});if(this.selected['acceptedTotalCents']!==null){LedgerInfoRow({label:'确认金额',value:amountText(this.selected,'acceptedTotalCents')});LedgerInfoRow({label:'采用口径',value:text(this.selected,'totalLabel')})}LedgerInfoRow({label:'原件说明',value:text(objectAt(this.selected,'payload'),'sourceNote')})}}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20);if(this.mode==='document'){ForEach(recordArray(objectAt(this.selected,'payload'),'clauses'),(c:DataRecord)=>{Column(){Text(text(c,'title')).fontSize(18).lineHeight(28).fontColor($r('app.color.text_primary')).width('100%');if (text(c, 'reviewNote')) {
        Text(text(c, 'reviewNote')).fontSize(13).lineHeight(22).fontColor($r('app.color.warning_text')).width('100%')
      }
      Text(text(c,'source')).fontSize(14).lineHeight(24).fontColor($r('app.color.text_secondary')).width('100%');Button('据此建立履约规则').height(48).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.openClause(c);})}.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20).margin({top:16})},(c:DataRecord)=>text(c,'id'));if (['quote', 'cost'].includes(text(this.selected, 'documentType'))) {
        QuoteBreakdown({ rows:recordArray(objectAt(this.selected, 'payload'), 'items') })
      } else if (text(this.selected, 'documentType') === 'timeline') {
        ProjectSchedule({ tasks:recordArray(objectAt(this.selected, 'payload'), 'tasks'), readOnly:true })
      }
    }
  }
  openClause(clause: DataRecord): void {
    this.open('node');
    this.usePreset(text(clause, 'preset') || 'custom');
    for (const key of ['title', 'anchor', 'conditions', 'offsetDays', 'calendarMode', 'source']) {
      if (clause[key] !== undefined && clause[key] !== null) this.set(key, clause[key]);
    }
    this.set('contractId', text(this.selected, 'contractId'));
    if (clause['percent'] !== null && clause['percent'] !== undefined) {
      this.set('amountMode', 'percent');
      this.set('percent', clause['percent']);
    } else {
      this.set('amountMode', 'fixed');
      this.set('amount', yuanText(clause, 'amountCents'));
    }
    if (clause['offsetDays'] === null || clause['offsetDays'] === undefined) this.set('offsetDays', '');
  }
  warnings(): string[] {
    const warnings = objectAt(this.preview, 'reconciliation')['warnings'];
    return Array.isArray(warnings) ? warnings as string[] : [];
  }

  @Builder
  reviewWarnings() {
    if (this.warnings().length) {
      Column({ space:6 }) {
        Button((this.showReviewWarnings ? '收起核对提示' : '核对提示') + ' · ' + this.warnings().length + ' 条')
          .height(44).fontColor($r('app.color.warning_text')).backgroundColor(Color.Transparent)
          .onClick(() => { this.showReviewWarnings = !this.showReviewWarnings; })
        if (this.showReviewWarnings) {
          ForEach(this.warnings(), (warning: string) => {
            Text(warning).fontSize(13).lineHeight(22).fontColor($r('app.color.warning_text')).width('100%')
          }, (warning: string) => warning)
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding({left:12,right:12,bottom:6})
        .backgroundColor($r('app.color.surface')).borderRadius(14).margin({bottom:14})
    }
  }

  @Builder
  review(){ContractHeading({title:text(this.preview,'title')||'核对豆包识别结果',subtitle:text(objectAt(this.preview,'file'),'name')});if(text(this.draft,'sourceNote')&&text(this.preview,'type')==='timeline'){Text(text(this.draft,'sourceNote')).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')}
    Button('查看原件').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
      .onClick(() => { this.viewSource(objectAt(this.preview, 'file')); });
    this.reviewWarnings()
    if(text(this.preview,'type')==='timeline'){Text('新增 '+recordArray(objectAt(this.preview,'comparison'),'added').length+' 项 · 变化 '+recordArray(objectAt(this.preview,'comparison'),'changed').length+' 处 · 保留人工调整 '+recordArray(objectAt(this.preview,'comparison'),'conflicts').length+' 处').fontSize(14).lineHeight(24).fontColor($r('app.color.accent')).width('100%').margin({bottom:18});ForEach(recordArray(objectAt(this.preview,'comparison'),'changed'),(c:DataRecord)=>{Text(text(c,'title')+'：'+text(c,'field')+' '+text(c,'before')+' → '+text(c,'after')).fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')},(c:DataRecord)=>JSON.stringify(c));ForEach(recordArray(objectAt(this.preview,'comparison'),'removed'),(c:DataRecord)=>{Text(text(c,'title')+'：新版本未出现，将归档来源节点').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')},(c:DataRecord)=>text(c,'id'));ForEach(recordArray(objectAt(this.preview,'comparison'),'conflicts'),(c:DataRecord)=>{Text(text(c,'title')+'：保留 '+text(c,'kept')+'；新版本建议 '+text(c,'proposed')).fontSize(13).lineHeight(23).fontColor($r('app.color.warning_text')).width('100%')},(c:DataRecord)=>JSON.stringify(c));ProjectSchedule({ tasks:recordArray(this.draft, 'tasks'),
      onTask:(row: DataRecord) => { this.editReview('reviewTask', row); } })}else if(['quote','cost'].includes(text(this.preview,'type'))){ContractHeading({title:'选择本次采用的总额',subtitle:'优惠前、优惠后、税额和未税额分别保留，请核对实际口径。'});ForEach(recordArray(this.draft,'totals'),(t:DataRecord)=>{LifeCheck({label:text(t,'label')+' · '+text(t,'amount')+' 元',checked:text(this.reviewOptions,'totalId')===text(t,'id'),onValue:(v:boolean)=>{this.setReview('totalId',v?text(t,'id'):'');this.setReview('acceptedTotal','');}})},(t:DataRecord)=>text(t,'id'));ContractField({label:'或人工确认总额 · 元',value:text(this.reviewOptions,'acceptedTotal'),inputType:InputType.NUMBER_DECIMAL,onValueChange:(v:string)=>{this.setReview('acceptedTotal',v);this.setReview('totalId','');}});if(text(this.preview,'type')==='cost'){LifeSelect({label:'对应供应商',value:text(this.reviewOptions,'contactId'),keys:this.ids(this.rows('contacts')),names:this.names(this.rows('contacts')),onValue:(v:string)=>{this.setReview('contactId',v);}})}LifeSelect({label:'本次采用总额的税口径',value:text(this.reviewOptions,'totalTaxIncluded'),keys:['','gross','net'],names:['沿用原文标识 / 待确认','含税总额','未税金额'],onValue:(v:string)=>{this.setReview('totalTaxIncluded',v);}});QuoteBreakdown({ rows:recordArray(this.draft, 'items'), editable:true,
      onItem:(row: DataRecord) => { this.editReview('reviewItem', row); } })}else{LifeSelect({label:'关联本项目合同',value:text(this.reviewOptions,'contractId'),keys:this.ids(this.rows('contracts')),names:this.names(this.rows('contracts')),onValue:(v:string)=>{this.setReview('contractId',v);}});ForEach(recordArray(this.draft, 'clauses'), (row: DataRecord) => {
      Column({ space:8 }) {
        Text(text(row, 'title')).fontSize(16).lineHeight(24).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%')
        Text(text(row, 'source')).fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')
        if (text(row, 'reviewNote')) {
          Text(text(row, 'reviewNote')).fontSize(13).lineHeight(22).fontColor($r('app.color.warning_text')).width('100%')
        }
      }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(18).margin({ bottom:12 })
    }, (row: DataRecord) => text(row, 'id'))
    if (!recordArray(this.draft, 'clauses').length) {
      LedgerEmpty({ title:'没有识别到可核对的付款条款', subtitle:'可查看原件，或在商务履约手动新建节点。' })
    }
    }LifeCheck({label:'已核对原件、日期、金额和不确定项，确认保存为新版本',checked:this.reviewOptions['confirmed']===true,onValue:(v:boolean)=>{this.setReview('confirmed',v);}})}
  @Builder
  editForm(){
    if(this.sheetKind==='task'||this.sheetKind==='reviewTask'){this.field('title','制片节点名称');this.choice('phase','制片阶段',PHASE_KEYS,PHASE_NAMES);this.dateField('startDate','计划开始');this.dateField('endDate','计划结束');this.field('location','地点 / 说明');if(this.sheetKind==='task'&&!this.assigned()){this.dateField('actualDate','实际完成日 · 选填');this.check('done','此制片节点已实际完成');this.check('remind','通过小柏提醒此制片节点')}Text('计划窗口不会自动登记实际交付、验收或财务完工。人工改动会在新版本中继续保留。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')}
    else if (this.sheetKind === 'progress') {
      this.dateField('actualDate', '实际完成日期');
    }
    else if(this.sheetKind==='reviewItem'){this.field('name','费用名称');this.field('category','费用分类');this.numberField('amount','金额 · 元，未知可留空');Text(text(this.form,'source')+'\n'+text(this.form,'note')).fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')}
    else if(this.sheetKind==='node'){LifeSelect({label:'选择履约预设',value:text(this.form,'preset'),keys:this.rows('presets').map((r:DataRecord)=>text(r,'id')),names:this.rows('presets').map((r:DataRecord)=>text(r,'name')),onValue:(v:string)=>{this.usePreset(v);}});Text('预设30天仅为示例，请按合同核对；缺失的比例或天数不能直接采用。').fontSize(13).lineHeight(23).fontColor($r('app.color.warning_text')).width('100%').margin({bottom:18});this.field('title','履约节点名称');this.choice('contractId','关联合同',this.ids(this.rows('contracts')),this.names(this.rows('contracts')));this.choice('category','履约方向',CATEGORY_KEYS,CATEGORY_NAMES);this.choice('anchor','日期基准',ANCHOR_KEYS,ANCHOR_NAMES);if(text(this.form,'anchor')==='manual'){this.dateField('manualDate','指定截止日')}else{ContractField({label:'前后天数 · 之前填负数',value:text(this.form,'offsetDays'),onValueChange:(v:string)=>{this.set('offsetDays',v);}});this.choice('calendarMode','计日方式',['calendar','working'],['自然日','工作日']);ContractHeading({title:'其他必须同时满足的前提'});ForEach(ANCHOR_KEYS.filter((k:string)=>k!=='manual'&&k!==text(this.form,'anchor')),(k:string)=>{LifeCheck({label:named(ANCHOR_KEYS,ANCHOR_NAMES,k),checked:((this.form['conditions']||[]) as string[]).includes(k),onValue:(v:boolean)=>{this.toggleCondition(k,v);}})},(k:string)=>k)}this.dateField('dueOverride','人工固定截止日 · 选填');this.choice('amountMode','金额口径',['fixed','percent'],['固定金额','合同金额百分比']);if(text(this.form,'amountMode')==='percent'){this.numberField('percent','合同金额百分比 · %')}else{this.numberField('amount','节点金额 · 元，可留空')}ContractNote({label:'合同原文 / 设定依据',value:text(this.form,'source'),onValueChange:(v:string)=>{this.set('source',v);}});this.check('remindersMuted','暂停此节点提醒')}
    else if(this.sheetKind==='import'){this.choice('documentType','资料用途',DOCUMENT_KEYS,DOCUMENT_NAMES);if(text(this.form,'documentType')==='timeline'){this.numberField('scheduleYear','排期年份 · 仅有月日时可填')}if(text(this.form,'documentType')==='terms'){this.choice('existingFileId','或采用已保存的合同原件',this.ids(this.rows('contractFiles')),this.names(this.rows('contractFiles')));}Text('使用现有小柏豆包模型与额度，支持24MB内 PDF、DOC/DOCX、XLSX 和图片。PDF最多40页；原件保留，识别后核对确认。').fontSize(14).lineHeight(25).fontColor($r('app.color.text_secondary')).width('100%')}
    else if(this.sheetKind==='anchor'){this.choice('contractId','仅此合同 · 留空为项目公共事件',this.ids(this.rows('contracts')),this.names(this.rows('contracts')));this.choice('anchor','真实发生的事件',['actualDelivery','acceptedAt','invoiceAt','signedAt'],['实际交付','实际验收','实际收票 / 开票','合同签署']);this.dateField('date','实际发生日期 · 清空可撤回');Text('仅在事件真实发生后记录。清空后，依赖此事件的规则将恢复等待条件。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')}
    else if(this.sheetKind==='budget'){this.field('name','预算费用行名称');this.field('category','费用分类');this.numberField('amount','账务成本口径预算 · 元')}
    else if(this.sheetKind==='etc'){this.numberField('amount','剩余尚未承诺费用估算 · 元');Text('仅填尚未登记为承诺、也未入账的剩余费用，避免重复。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')}
    else if(this.sheetKind==='commitment'){this.field('name','成本承诺内容');this.choice('lineId','对应预算费用行',this.ids(this.budgetChoices()),this.names(this.budgetChoices()));this.choice('contactId','供应商',this.ids(this.rows('contacts')),this.names(this.rows('contacts')));this.numberField('amount','预计账务成本 · 元');this.choice('status','承诺状态',['draft','approved','cancelled'],['草稿','批准计入预测','取消']);ContractNote({label:'说明 / 超预算批准原因',value:text(this.form,'note'),onValueChange:(v:string)=>{this.set('note',v);}});this.check('overBudgetConfirmed','已核对并批准本次超预算承诺')}
    else if(this.sheetKind==='allocation'){this.choice('entryId','真实已入账成本',this.ids(this.costChoices()),this.names(this.costChoices()));this.choice('lineId','归属预算费用行',this.ids(this.budgetChoices()),this.names(this.budgetChoices()));this.choice('commitmentId','核销成本承诺 · 选填',this.ids(this.financeRows('commitments')),this.names(this.financeRows('commitments')));this.numberField('amount','归集账务成本 · 元');Text('只调整成本归属与承诺核销，不新建或修改账务，预付款不可作为实际成本。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')}
    else if(this.sheetKind==='payment'){this.choice('entryId','真实收付款流水',this.ids(this.entryChoices()),this.names(this.entryChoices()));this.numberField('amount','本节点匹配金额 · 元');this.check('clear','清空此节点全部收付款匹配');Text('同一流水再次选择会更新其分配金额。项目、付款方向、合作方及分配上限由服务端校验。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')}
    else if(this.sheetKind==='activate'){this.choice('documentId','已确认供应商成本表',this.ids(this.costDocuments()),this.names(this.costDocuments()));this.choice('taxHandling','预算成本口径',['gross_as_cost','net_of_recoverable_vat'],['价税合计计入成本','剔除可抵扣增值税']);this.numberField('taxRate','本成本表税率 · %');this.choice('totalBasis','当总额税口径未知时明确',['','gross','net'],['请按原件确认','含税总额','未税金额']);this.field('reason','采用本版的原因');this.check('apportionConfirmed','若分项与确认总额不同，同意按比例分配预算');this.check('confirmed','已核对原件与成本口径，采用本成本表建立预算');Text('同一供应商已有成本归集或承诺时不会直接覆盖预算，请手动修订费用行。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%')}
    else if(this.sheetKind==='policy'){this.check('remindersEnabled','通过已连接的小柏提醒项目节点');Text('沿用账本提醒设置的提前天数、时间和房间。工作日默认周一至周五；节假日和调休可在下方补充。').fontSize(13).lineHeight(23).fontColor($r('app.color.text_secondary')).width('100%').margin({bottom:20});ContractNote({label:'额外休息日 · 每行 YYYY-MM-DD',value:text(this.form,'holidays'),onValueChange:(v:string)=>{this.set('holidays',v);}});ContractNote({label:'额外工作日 · 每行 YYYY-MM-DD',value:text(this.form,'workdays'),onValueChange:(v:string)=>{this.set('workdays',v);}})}
  }
  @Builder
  editor(){Column(){Row(){Text(this.sheetKind==='import'?'导入资料 · 豆包识别':this.sheetKind==='progress'?'标记节点完成':this.sheetKind==='node'?'履约规则':this.sheetKind==='reviewTask'||this.sheetKind==='reviewItem'?'核对识别字段':'项目资料调整').fontSize(21).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1);PageGuide({ topic: 'lifecycle' });Button('返回').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.closeSheet();})}.width('100%').padding(20);Scroll(){Column(){this.notice();this.editForm();Button('刷新版本并保留填写').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.refresh();})}.width('100%').padding(20)}.width('100%').layoutWeight(1).align(Alignment.Top);Row(){Button(this.busy?'正在处理…':this.sheetKind==='import'?'选择文件并交给豆包':this.sheetKind==='progress'?'确认完成':'保存调整').height(50).layoutWeight(1).fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).enabled(!this.busy).onClick(()=>{if(this.sheetKind==='import')this.upload();else this.saveForm();})}.width('calc(100% - 32vp)').padding(10).borderRadius(28).systemMaterial(this.material()).margin({top:8,bottom:16})}.width('100%').height('100%').backgroundColor($r('app.color.canvas'))}
  @Builder
  itemForJobs() {
    Column() {
      LedgerMenuRow({ title:'豆包正在处理资料', subtitle:this.pendingJobs().length + ' 个任务 · 查看进度',
        onChoose:() => { this.tab = 3; this.pollJobs(); } })
    }.width('100%').borderRadius(18).clip(true).margin({ bottom:14 })
  }

  @Builder
  content(index: number) {
    Scroll(this.overviewScrollers[index]) {
      Column() {
        this.notice()
        if (index !== 3 && this.pendingJobs().length) {
          this.itemForJobs()
        }
        if (index === 0) {
          this.production()
        } else if (!Object.keys(this.data).length) {
          Text(this.schedulePending ? '正在同步项目资料…' : '请刷新后查看项目资料').fontSize(14)
            .fontColor($r('app.color.text_secondary'))
        } else if (index === 1) {
          this.business()
        } else if (index === 2) {
          this.costs()
        } else {
          this.documentList()
        }
      }.width('100%').constraintSize({ maxWidth: 760 }).padding({ left: 20, right: 20, top: 12, bottom: 24 })
        .alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').scrollBar(BarState.Auto).align(Alignment.Top)
  }

  @Builder
  assignedOverview() {
    Scroll(this.assignedScroller) {
      Column({ space: 14 }) {
        this.notice()
        if (text(this.data, 'scope') === 'assigned') {
          if (this.data['clientName'] !== undefined || this.data['budgetCents'] !== undefined) {
            Column() {
              if (this.data['clientName'] !== undefined) {
                LedgerInfoRow({ label: '客户', value: text(this.data, 'clientName') || '尚未登记' })
              }
              if (this.data['budgetCents'] !== undefined) {
                LedgerInfoRow({ label: '执行预算', value: amountText(this.data, 'budgetCents') })
              }
            }.width('100%').padding(16).borderRadius(16).backgroundColor($r('app.color.surface'))
          }
          if (Array.isArray(this.plan()['tasks'])) {
            if (this.tasks().length) {
              ProjectSchedule({ tasks: this.tasks(), onTask: (row: DataRecord) => { this.showRecord('task', row); } })
            } else {
              LedgerEmpty({ title: '暂无制片排期', subtitle: this.canAssignedTask('createTask') ? '可添加制片节点。' : '' })
            }
          } else {
            LedgerEmpty({ title: '可查看项目基本信息', subtitle: '查看制片排期需要项目负责人授权。' })
          }
        }
      }.width('100%').constraintSize({ maxWidth: 760 }).padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 12, bottom: 24 })
        .alignItems(HorizontalAlign.Start)
    }.width('100%').layoutWeight(1).align(Alignment.Top)
  }

  @Builder
  assignedActions() {
    if (this.mode === 'overview' && this.canAssignedTask('createTask')) {
      Button('添加制片节点').constraintSize({ minHeight: 50 }).width('calc(100% - 32vp)')
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(!this.busy).margin({ top: 8, bottom: 12 }).onClick(() => { this.open('task'); })
    } else if (this.mode === 'task' &&
        (this.canAssignedTask('editTask') || this.canAssignedTask('progress') || this.canAssignedTask('archiveTask'))) {
      Column({ space: 8 }) {
        if (this.canAssignedTask('editTask')) {
          Button('编辑制片节点').constraintSize({ minHeight: 44 }).width('100%')
            .fontColor($r('app.color.accent')).backgroundColor($r('app.color.surface'))
            .onClick(() => { this.open('task', this.selected); })
        }
        if (this.canAssignedTask('progress')) {
          Button(this.selected['done'] === true ? '撤销完成' : '标记完成').constraintSize({ minHeight: 44 }).width('100%')
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .onClick(() => { this.changeAssignedProgress(); })
        }
        if (this.canAssignedTask('archiveTask')) {
          Button('归档节点').constraintSize({ minHeight: 44 }).width('100%')
            .fontColor($r('app.color.contract_danger')).backgroundColor($r('app.color.surface'))
            .onClick(() => { this.archiveAssignedTask(); })
        }
      }.width('calc(100% - 32vp)').constraintSize({ maxWidth: 728 }).enabled(!this.busy).margin({ top: 8, bottom: 12 })
    }
  }

  private headerSubtitle(): string {
    const code = text(objectAt(this.data, 'project'), 'code');
    if (this.assigned()) return code;
    return code ? code + ' · 全周期管理' : '全周期管理';
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.onBackPress(); } })
      Column({ space: 2 }) {
        Text(this.title()).minFontSize(14).maxFontSize(20).maxLines(1).lineHeight(24)
          .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary'))
        if (this.headerSubtitle()) {
          Text(this.headerSubtitle()).fontSize(13).lineHeight(18).maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.text_secondary'))
        }
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      PageGuide({ glass: true, topic: 'lifecycle' })
      if (this.assigned() || !Object.keys(this.data).length) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(22)
            .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial()).accessibilityText('刷新项目')
          .enabled(!this.busy).onClick(() => { this.refresh(); })
      } else {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .bindMenu(this.mainMenu).accessibilityText('更多项目管理操作')
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  @Builder
  managementActions() {
    Row() {
      if (this.mode === 'overview') {
        Button(this.tab === 0 ? '添加制片节点' : this.tab === 1 ? '新建履约节点' : '导入资料')
          .height(50).layoutWeight(1).fontSize(16).fontColor($r('app.color.contract_on_action'))
          .backgroundColor($r('app.color.contract_action'))
          .onClick(() => { this.open(this.tab === 0 ? 'task' : this.tab === 1 ? 'node' : 'import'); })
      } else if (this.mode === 'review') {
        Button('确认保存新版本').height(50).layoutWeight(1).fontSize(16)
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .enabled(this.reviewOptions['confirmed'] === true).onClick(() => { this.confirmImport(); })
      } else {
        Button(this.mode === 'document' ? '查看原件' : '编辑资料').height(50).layoutWeight(1).fontSize(16)
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .onClick(() => {
            if (this.mode === 'document') this.file(this.selected);
            else this.open(this.mode, this.selected);
          })
        if (this.mode === 'task' || this.mode === 'node' || this.mode === 'document') {
          Button() {
            SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')
          }.width(44).height(48).backgroundColor(Color.Transparent)
            .bindMenu(this.detailMenu).accessibilityText('更多详情操作')
        }
      }
    }.width('calc(100% - 32vp)').constraintSize({ maxWidth: 728 }).padding(10).borderRadius(28)
      .systemMaterial(this.material()).enabled(!this.busy).margin({ top: 8, bottom: 12 })
  }

  build() {
    Column() {
      if (!this.active()) {
        LedgerEmpty({ title: '账本已锁定', subtitle: '解锁后继续查看项目。' })
      } else {
        HdsNavigation() {
          Column() {
            if (this.mode === 'overview' && this.assigned()) {
              this.assignedOverview()
            } else if (this.mode === 'overview') {
              Tabs({ index: this.tab }) {
                TabContent() { this.content(0) }.tabBar(this.tabStyle('制片排期'))
                TabContent() { this.content(1) }.tabBar(this.tabStyle('商务履约'))
                TabContent() { this.content(2) }.tabBar(this.tabStyle('报价费控'))
                TabContent() { this.content(3) }.tabBar(this.tabStyle('资料版本'))
              }.width('100%').layoutWeight(1).barHeight('auto').scrollable(false)
                .onChange((index: number) => {
                  this.tab = index;
                  if (index === 3) this.pollJobs();
                })
            } else {
              Scroll(this.scroller) {
                Column() {
                  this.notice()
                  if (this.mode === 'review') {
                    this.review()
                  } else {
                    this.detail()
                  }
                }.width('100%').constraintSize({ maxWidth: 760 })
                  .padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 12, bottom: 24 })
                  .alignItems(HorizontalAlign.Start)
              }.width('100%').layoutWeight(1).align(Alignment.Top)
            }
            if (this.assigned()) {
              this.assignedActions()
            } else if (Object.keys(this.data).length) {
              this.managementActions()
            }
            if (this.busy && !this.schedulePending) {
              Text('正在处理，请稍候；原件与已保存资料保留。').fontSize(12)
                .fontColor($r('app.color.text_secondary')).margin({ bottom: 8 })
            }
          }.width('100%').height('100%').padding({ bottom: this.safeBottom })
        }.width('100%').height('100%').mode(NavigationMode.Stack)
          .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
          .titleBar(harmonyTitleBar((): void => this.harmonyHeader(), this.mode === 'overview' && !this.assigned()))
          .bindToScrollable([this.mode === 'overview' ?
            (this.assigned() ? this.assignedScroller : this.overviewScrollers[this.tab]) : this.scroller])
      }
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
      .bindSheet($$this.sheet, this.editor, {
        height: SheetSize.LARGE, showClose: false, dragBar: true, backgroundColor: $r('app.color.canvas'),
        onWillDismiss: (action: DismissSheetAction) => { this.closeSheet(action); }
      })
  }
}
