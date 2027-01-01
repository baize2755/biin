import { AttachmentThumbnail } from '../components/AttachmentThumbnail';
import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { pickVouchers } from '../services/VoucherPicker';
import { ReimbursementAccount } from '../components/ReimbursementAccount';
import { DrivePicker } from '../components/DrivePicker';
import { canUseDrive } from '../services/DriveService';
import { DRIVE_LIMIT, DRIVE_VOUCHER_LIMIT } from '../core/Drive';
import { chooseVoucherFiles, saveCsv } from '../services/HarmonyServices';
import { Attachment } from '../services/CloudClient';
import { DataRecord, LedgerError, localDate, text } from '../core/LedgerCore';
import { copyRecord, recordArray, withoutKeys } from '../core/ContractForms';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';
import { REIMBURSEMENT_KIND, REIMBURSEMENT_CATEGORIES, RECEIPT_STATES, VAT_REVIEW, INCOME_TAX_REVIEW,
  MAX_LINES, MAX_LINE_FILES, ReimbursementParams, blankExpense, expensePlaceholder, billTotal, billAmount, billStatus, applyVoucher, expenseReview, draftTotalLabel } from '../core/ReimbursementForms';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { addonsForProject } from '../core/ProjectAddons';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';

interface AttachmentParams { id: string; name: string; }

@Entry
@Component
struct Reimbursements {
  @StorageLink('locked') @Watch('privacyChanged') private locked: boolean = true;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('dataEpoch') @Watch('readSnapshot') private epoch: number = 0;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private ready: boolean = false;
  @State private records: DataRecord[] = [];
  @State private mode: string = 'list';
  @State private view: DataRecord = {};
  @State private bill: DataRecord = {};
  @State private draft: DataRecord = {};
  @State private action: DataRecord = {};
  @State private lineId: string = '';
  @State private expanded: string = '';
  @State private duplicateNote: string = '';
  @State private progress: string = '';
  @State private message: string = '';
  @State private error: string = '';
  @State private detailLineId:string='';
  @State private paymentOpen:boolean=false;
  @State private invoiceOpen: boolean = false;
  @State private advanceIds: string[] = [];
  @State private expenseIds: string[] = [];
  @State private existingWriteOff: boolean = false;
  @State private correctionId: string = '';
  @State private advanceReview: DataRecord = {};
  @State private cloudPickerOpen: boolean = false;
  @State private cloudPickerLimit: number = 1;
  private scope: string = '';
  private initialId: string = '';
  private baseline: string = '';
  private context: common.UIAbilityContext | undefined = undefined;
  private alive: boolean = false;
  private dateOpen: boolean = false;
  private cloudTarget: string = '';
  private cloudOwnerId: string = '';
  private scroll: Scroller = new Scroller();

  aboutToAppear(): void {
    const params = router.getParams() as ReimbursementParams;
    this.initialId = params && typeof params.id==='string' ? params.id : '';
    this.scope = app.scope;this.context = getContext(this) as common.UIAbilityContext;
    this.alive = true;this.readSnapshot();this.initialize();
  }
  aboutToDisappear(): void { this.alive=false; }
  onBackPress(): boolean { this.back();return true; }
  private active(): boolean { return this.alive && !this.locked && !!this.scope && this.scope===app.scope; }
  privacyChanged(): void {
    if (this.active()) return;
    this.records=[];this.view={};this.bill={};this.draft={};this.action={};this.baseline='';this.error='';this.message='';this.ready=false;this.detailLineId='';this.paymentOpen=false;
    this.closeCloudPicker();
    this.resetAdvance();
  }
  readSnapshot(): void { if (this.active()) this.records=app.snapshot.records.slice(); }
  private async run(title: string, work: () => Promise<void>): Promise<void> {
    if (!this.active() || this.progress) return;
    this.progress=title;this.error='';this.message='';
    try { await work(); }
    catch (error) {
      if (!this.active()) return;
      const failure=error as LedgerError;
      if (failure.status===401) { app.lock(); return; }
      this.error=failure.message || '操作未完成';
    } finally { this.progress=''; }
  }
  private initialize(): void {
    this.run('读取项目报销单',async (): Promise<void> => {
      try { await app.client.reimbursement(); }
      catch (error) {
        if ((error as LedgerError).status===404) throw new LedgerError('当前工作台未开放项目报销接口，请核对服务版本。');
        throw error as Error;
      }
      if (!this.active()) return;
      await app.refresh();if (!this.active()) return;
      this.readSnapshot();this.ready=true;
      if (this.initialId) this.install(await app.client.reimbursement(this.initialId));
    });
  }
  private goto(mode: string): void {
    this.mode=mode;
    try { this.scroll.scrollEdge(Edge.Top); } catch (_) {}
  }
  private install(reply: DataRecord): void {
    if (!this.active()) return;
    this.view=reply;
    this.bill=reply['bill'] ? reply['bill'] as DataRecord : {};
    this.duplicateNote='';this.action={};this.draft={};this.baseline='';this.detailLineId='';this.paymentOpen=false;
    this.resetAdvance();
    this.goto(text(this.bill,'id') ? 'detail' : 'list');
  }
  private openBill(id: string): void {
    this.run('读取报销单详情',async (): Promise<void> => { this.install(await app.client.reimbursement(id)); });
  }
  private async confirm(title: string, message: string, action: string): Promise<boolean> {
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({title,message,buttons:[{text:'取消',color:$r('app.color.text_secondary')},{text:action,color:$r('app.color.accent')}]});
      return result.index===1 && this.active();
    } catch (_) { return false; }
  }
  private async back(): Promise<void> {
    if (this.progress && this.active()) return;
    if (!this.active() || this.mode==='list') { router.back();return; }
    if (this.mode==='draft' && JSON.stringify(this.draft)!==this.baseline && !(await this.confirm('放弃修改？','这次填写尚未保存到报销单。','放弃'))) return;
    if (this.mode==='detail') { this.bill={};this.view={};this.goto('list'); }
    else {this.draft={};this.action={};this.goto(text(this.bill,'id') ? 'detail' : 'list');}
    this.error='';this.message='';
  }
  private bills(): DataRecord[] {
    return this.records.filter((row:DataRecord)=>text(row,'kind')===REIMBURSEMENT_KIND)
      .sort((a:DataRecord,b:DataRecord)=>text(b,'updatedAt').localeCompare(text(a,'updatedAt')));
  }
  private label(id: string): string {
    const item = this.records.find((row:DataRecord)=>text(row,'id')===id);
    return item ? text(item,'name') : '';
  }
  private title(): string {
    if (this.mode==='draft') return '填写项目报销单';
    if (this.mode==='detail') return '报销单详情';
    if (this.mode==='payment') return '登记整单还款';
    if (this.mode==='advance') return '用备用金核销';
    if (this.mode==='supplement') return '补票到原明细';
    if (this.mode==='tax') return '财务核对';
    return '项目报销单';
  }
  private catalog(kind: string): DataRecord[] { return this.records.filter((row:DataRecord)=>text(row,'kind')===kind); }
  private options(values: string[]): SelectOption[] { return values.map((value:string):SelectOption=>({value:value})); }
  private referenceOptions(kind: string): SelectOption[] {
    return this.catalog(kind).map((row:DataRecord):SelectOption=>({value:(kind==='project' ? text(row,'code')+' · ' : '')+text(row,'name')}));
  }
  private draftAddons():DataRecord[]{return addonsForProject(this.records,text(this.draft,'projectId'));}
  private draftAddonOptions():SelectOption[]{
    const options: SelectOption[] = [{ value: '主项目' }];
    return options.concat(this.draftAddons().map((row: DataRecord): SelectOption => ({ value: text(row, 'name') })));
  }
  private paymentOptions(): SelectOption[] {
    const options: SelectOption[] = [{ value: '按银行回单登记' }];
    return options.concat(recordArray(this.view,'payments').map((row:DataRecord):SelectOption =>
      ({ value: text(row,'date')+' · '+text(row,'doc')+' · ¥ '+text(row,'amount') })));
  }
  private chooseReference(key: string, kind: string, index: number): void {
    this.patchDraft(key,text(this.catalog(kind)[index] || {},'id'));
    if(key==='projectId')this.patchDraft('addonId','');
  }
  private draftLine(rowId: string): DataRecord {
    return recordArray(this.draft,'lines').find((line:DataRecord)=>text(line,'id')===rowId) || {};
  }
  private draftValue(field: string): string { return text(this.draftLine(this.expanded),field); }
  private currentLine(): DataRecord {
    return recordArray(this.bill,'lines').find((row:DataRecord)=>text(row,'id')===this.lineId) || {};
  }
  private editDraft(existing: boolean): void {
    this.draft=existing ? copyRecord(this.bill) : {'id':util.generateRandomUUID(),'version':0,'projectId':'','contactId':'','lines':[blankExpense(util.generateRandomUUID())]};
    this.baseline=JSON.stringify(this.draft);this.expanded='';this.invoiceOpen=false;this.goto('draft');
  }
  private patchDraft(key: string, value: Object): void { const draft=copyRecord(this.draft);draft[key]=value;this.draft=draft; }
  private replaceLine(line: DataRecord): void {
    this.patchDraft('lines',recordArray(this.draft,'lines').map((old:DataRecord)=>text(old,'id')===text(line,'id') ? line : old));
  }
  private patchLine(id: string, key: string, value: Object): void {
    const old=recordArray(this.draft,'lines').find((line:DataRecord)=>text(line,'id')===id);
    if (!old) return;
    const line=copyRecord(old);line[key]=value;this.replaceLine(line);
  }
  private addLine(): void {
    const lines=recordArray(this.draft,'lines');
    const empty=lines.find((row:DataRecord)=>expensePlaceholder(row));
    if(empty){this.expanded=text(empty,'id');return;}
    if (lines.length>=MAX_LINES) return;
    const line=blankExpense(util.generateRandomUUID());this.patchDraft('lines',lines.concat([line]));this.expanded=text(line,'id');
  }
  private patchAction(key: string, value: Object): void { const action=copyRecord(this.action);action[key]=value;this.action=action; }
  private pickDate(field: string, current: string, rowId: string = ''): void {
    if (this.dateOpen || this.progress || !this.active()) return;
    this.dateOpen=true;
    try { this.getUIContext().showDatePickerDialog({start:calendarStart(),end:calendarEnd(),selected:pickerDate(current),lunar:false,showTime:false,mode:DatePickerMode.DATE,
      onDateAccept:(date:Date)=>{if(!this.active())return;if(rowId)this.patchLine(rowId,field,pickedValue(date));else this.patchAction(field,pickedValue(date));},
      onDidDisappear:()=>{this.dateOpen=false;}}); }
    catch (_) { this.dateOpen=false;this.error='日期选择器未打开，请重试'; }
  }
  private preview(file: DataRecord): void {
    const params: AttachmentParams = {id:text(file,'id'),name:text(file,'name')};
    router.pushUrl({url:'pages/AttachmentPreview',params:params});
  }
  private proof(file: Attachment, use: string): DataRecord { return {'id':file.id,'name':file.name,'size':file.size,'use':use}; }
  private async voucher(file: Attachment): Promise<DataRecord> {
    for(let attempt=0;attempt<3;attempt++){
      try {return await app.client.reimbursementReceipt(file.id);}
      catch(error) {
        if((error as LedgerError).status!==429||attempt===2||!this.active())throw error as Error;
        await new Promise<void>((resolve:()=>void)=>{setTimeout(resolve,(attempt+1)*1500);});
        if(!this.active())throw new Error('已离开报销单');
      }
    }
    throw new Error('票据服务暂忙，可对原附件重试');
  }
  private openCloudPicker(target: string): void {
    if (!this.active() || !this.visible || this.progress || !canUseDrive()) return;
    this.cloudPickerLimit = 1;
    if (target === 'batch') {
      const lines = recordArray(this.draft,'lines').filter((row: DataRecord): boolean => !expensePlaceholder(row));
      this.cloudPickerLimit = MAX_LINES - lines.length;
      if (this.cloudPickerLimit < 1) { this.error='本单最多 50 条明细'; return; }
    } else if (target === 'line') {
      if (recordArray(this.draftLine(this.expanded),'attachments').length >= MAX_LINE_FILES) {
        this.error='每条明细最多 8 份附件'; return;
      }
    }
    this.cloudTarget = target;
    this.cloudOwnerId = target === 'line' ? this.expanded : target === 'batch' ? text(this.draft,'id') : text(this.bill,'id') + ':' + this.mode;
    this.cloudPickerOpen = true;
  }
  private closeCloudPicker(): void { this.cloudPickerOpen = false; this.cloudOwnerId = ''; this.cloudTarget = ''; }
  private useCloudVouchers(files: Attachment[]): void {
    const target = this.cloudTarget;
    const ownerId = this.cloudOwnerId;
    const capacity = this.cloudPickerLimit;
    this.closeCloudPicker();
    if (!files.length || files.length > capacity || !this.active() || !this.visible || !canUseDrive()) return;
    if (target === 'batch' && this.mode === 'draft' && ownerId === text(this.draft,'id')) this.importInvoices('drive',files);
    if (target === 'line' && this.mode === 'draft' && ownerId === this.expanded) this.attachLine(this.draftLine(ownerId),'drive',files);
    if (target === 'action' && ownerId === text(this.bill,'id') + ':' + this.mode) this.attachAction(files);
  }
  private async acceptCloudVouchers(files: Attachment[], active: () => boolean,
      onFile: (file: Attachment, index: number, total: number) => Promise<void>): Promise<string[]> {
    for (let index = 0; index < files.length && active(); index++) await onFile(files[index],index + 1,files.length);
    return [];
  }
  private importInvoices(source: string = 'file', cloudFiles: Attachment[] = []): void {
    const context=this.context;if(!context)return;
    this.run('选择票据和凭证',async (): Promise<void>=>{
      const existing=recordArray(this.draft,'lines').filter((row:DataRecord)=>!expensePlaceholder(row));
      if(existing.length>=MAX_LINES)throw new Error('本单最多 50 条明细');
      const draftId=text(this.draft,'id');
      const inDraft=():boolean=>this.active()&&text(this.draft,'id')===draftId;
      const seen=new Set<string>();
      const key=(n:string):string=>n.trim().replace(/\s/g,'').toUpperCase();
      for(const row of existing){if(text(row,'invoiceNumber'))seen.add(key(text(row,'invoiceNumber')));}
      for(const row of this.records){
        if(text(row,'kind')==='entry'&&text(row,'invoice')&&text(row,'reimbursementId')!==draftId)seen.add(key(text(row,'invoice')));
        if(text(row,'kind')===REIMBURSEMENT_KIND&&text(row,'id')!==draftId){
          for(const prior of recordArray(row,'lines'))if(text(prior,'invoiceNumber'))seen.add(key(text(prior,'invoiceNumber')));
        }
      }
      const added:DataRecord[]=[];
      const warnings:string[]=[];
      const add=async(file:Attachment,index:number,total:number):Promise<void>=>{
          this.progress='正在识别 '+index+' / '+total+' · '+file.name;
          let line=blankExpense(util.generateRandomUUID());
          let use='evidence';
          try{
            const reply=await this.voucher(file);
            if(!inDraft())return;
            use=text(reply,'use')==='invoice'?'invoice':'evidence';
            line=applyVoucher(line,reply);
            line['recognitionLabel']=text(reply,'label');
            if(!text(reply,'use'))warnings.push(file.name+' · '+text(reply,'notice'));
          }catch(error){warnings.push(file.name+' · '+(error as Error).message);}
          if(!inDraft())return;
          const number=key(text(line,'invoiceNumber'));
          if(number&&seen.has(number))warnings.push(file.name+' · 票号与已导入或已登记的发票重复，请核对');
          if(number)seen.add(number);
          line['attachments']=[this.proof(file,use)];
          added.push(line);this.patchDraft('lines',existing.concat(added));this.expanded='';
        };
      const failed=source === 'drive' ?
        await this.acceptCloudVouchers(cloudFiles.slice(0,MAX_LINES-existing.length),inDraft,add) :
        await pickVouchers(context,app.client,MAX_LINES-existing.length,inDraft,add,source);
      if(!inDraft())return;
      if(added.length)this.message='已导入 '+added.length+' 条。点开待补信息的明细即可核对。';
      this.error=warnings.concat(failed).join('。');
    });
  }
  private attachLine(row:DataRecord,source:string='file',cloudFiles:Attachment[]=[]):void{
    const context=this.context;if(!context)return;
    this.run('添加票据或凭证',async():Promise<void>=>{
      let line=copyRecord(row);
      const files=recordArray(line,'attachments').slice();
      if(files.length>=MAX_LINE_FILES)throw new Error('每条明细最多 8 份附件');
      const add=async(file:Attachment):Promise<void>=>{
        let use='evidence';
        try{
          const reply=await this.voucher(file);
          if(!this.active())return;
          use=text(reply,'use')==='invoice'?'invoice':'evidence';
          line=applyVoucher(line,reply);line['recognitionLabel']=text(reply,'label');
        }catch(error){if(this.active())this.error=(error as Error).message;}
        if(!this.active())return;
        files.push(this.proof(file,use));line['attachments']=files;this.replaceLine(line);
      };
      const failed=source === 'drive' ?
        await this.acceptCloudVouchers(cloudFiles.slice(0,1),()=>this.active(),add) :
        await pickVouchers(context,app.client,1,()=>this.active(),add,source);
      if(this.active()&&failed.length)this.error=failed.join('。');
    });
  }
  private retryProof(row:DataRecord,file:DataRecord):void{
    this.run('重新识别原附件',async():Promise<void>=>{
      const reply=await this.voucher({id:text(file,'id'),name:text(file,'name'),size:Number(file['size']||0)});
      if(!this.active())return;
      const line=applyVoucher(row,reply);
      const use=text(reply,'use')||text(file,'use')||'evidence';
      const files=recordArray(line,'attachments').map((f:DataRecord):DataRecord=>{
        if(text(f,'id')!==text(file,'id'))return f;
        const changed=copyRecord(f);changed['use']=use;return changed;
      });
      if(!files.some((f:DataRecord)=>text(f,'use')==='invoice'))line['receiptStatus']='待补票';
      line['attachments']=files;line['recognitionLabel']=text(reply,'label');this.replaceLine(line);this.message=text(reply,'notice');
    });
  }
  private setProofUse(id:string,use:string,remove:boolean=false):void{
    const row=copyRecord(this.draftLine(this.expanded));
    const files=recordArray(row,'attachments').filter((f:DataRecord)=>!remove||text(f,'id')!==id).map((f:DataRecord):DataRecord=>{
      if(text(f,'id')!==id)return f;
      const updated=copyRecord(f);updated['use']=use;return updated;
    });
    row['attachments']=files;
    if(!files.some((f:DataRecord)=>text(f,'use')==='invoice'))row['receiptStatus']='待补票';
    else if(text(row,'invoiceNumber'))row['receiptStatus']='已取得发票';
    this.replaceLine(row);
  }
  private openAction(mode: string, rowId: string = ''): void {
    this.lineId=rowId;
    const line=this.currentLine();
    if (mode==='payment') this.action={'date':localDate(),'amount':(billTotal(this.bill)/100).toFixed(2),'entryId':'','bankRef':''};
    else if (mode==='supplement') this.action={'invoiceNumber':'','invoiceTax':'','invoiceDate':'','duplicateNote':''};
    else this.action={'vatReview':text(line,'vatReview'),'incomeTaxReview':text(line,'incomeTaxReview'),'taxNote':text(line,'taxNote')};
    this.error='';this.message='';this.goto(mode);
  }
  private resetAdvance(): void {
    this.advanceIds=[];this.expenseIds=[];this.existingWriteOff=false;this.correctionId='';this.advanceReview={};
  }
  private advanceOptions(kind: string): DataRecord[] {
    return recordArray(this.view['advanceOptions'] as DataRecord || {},kind);
  }
  private corrections(): DataRecord[] {
    const credit=this.existingWriteOff?'1405':'1221';
    return this.advanceOptions('corrections').filter((row:DataRecord)=>text(row,'credit')===credit);
  }
  private correctionChoices(): SelectOption[] {
    return this.options(['请选择',...this.corrections().map((row:DataRecord)=>[text(row,'date'),text(row,'doc'),text(row,'memo')].filter((s:string)=>!!s).join(' · ')),
      '确认本单尚未更正，生成更正凭证']);
  }
  private correctionTitle(): string {
    if (this.correctionId==='new') return '生成更正凭证';
    const item=this.corrections().find((row:DataRecord)=>text(row,'id')===this.correctionId);
    return item ? text(item,'doc') : '选择对应的调整凭证';
  }
  private openAdvance(): void {
    this.resetAdvance();
    this.existingWriteOff=text(this.bill,'status')==='approved' && this.advanceOptions('expenses').length>0;
    this.error='';this.message='';this.goto('advance');
  }
  private chooseAdvanceSource(existing: boolean): void {
    this.existingWriteOff=existing;this.expenseIds=[];this.correctionId='';this.advanceReview={};this.error='';
  }
  private toggleAdvance(id: string, checked: boolean, expense: boolean): void {
    const selected=expense?this.expenseIds:this.advanceIds;
    const next=selected.filter((item:string)=>item!==id);
    if (checked) next.push(id);
    if (expense) this.expenseIds=next;
    else this.advanceIds=next;
    this.advanceReview={};this.error='';
  }
  private advanceConfirmed(): boolean {
    return recordArray(this.advanceReview,'allocations').length>0;
  }
  private advanceReady(): boolean {
    return this.advanceIds.length>0 && (!this.existingWriteOff || this.expenseIds.length>0) &&
      (!this.advanceConfirmed() || !this.advanceOptions('corrections').length || !!this.correctionId);
  }
  private async confirmAdvance(): Promise<void> {
    if (!this.advanceReady()) return;
    const submit=this.advanceConfirmed();
    if (submit && !(await this.confirm('确认备用金核销？',text(this.bill,'status')==='approved' ?
      '请确认公司没有另行还款。系统会核销本单，并更正原垫付入账。' :
      '请核对所选预支。费用明细和票据会保存在报销单。','确认核销'))) return;
    const body: DataRecord={'action':submit?'settle-advance':'preview-advance','id':text(this.bill,'id'),
      'expectedVersion':Number(this.bill['version']),'advanceIds':this.advanceIds,
      'expenseIds':this.existingWriteOff?this.expenseIds:[],'correctionId':this.correctionId,
      'confirmed':submit,'duplicateNote':this.duplicateNote};
    if (submit) {
      body['expectedRevision']=Number(this.advanceReview['revision']);
      this.run('核销备用金',()=>this.send(body));
    } else {
      this.run('核对备用金分摊',async (): Promise<void> => {
        const reply=await app.client.reimbursementCommand(body);
        if (this.active()) {
          this.advanceReview=reply['preview'] as DataRecord || {};
          this.scroll.scrollEdge(Edge.Bottom);
        }
      });
    }
  }
  private attachAction(cloudFiles: Attachment[] = []): void {
    const context=this.context;if (!context) return;
    this.run('上传附件原件',async (): Promise<void> => {
      const supplement=this.mode==='supplement';const warnings: string[] = [];
      const add=async (file:Attachment): Promise<void> => {
        this.patchAction('file',this.proof(file,supplement ? 'invoice' : 'evidence'));
        if (!supplement) return;
        try {
          const reply=await this.voucher(file);
          if(text(reply,'use')!=='invoice')throw new Error('未确认是发票，请核对原件或更换补票附件');
          if(this.active())this.action=applyVoucher(this.action,reply,true);
        } catch (error) { warnings.push((error as Error).message); }
      };
      const failed=cloudFiles.length ? await this.acceptCloudVouchers(cloudFiles.slice(0,1),()=>this.active(),add) :
        await chooseVoucherFiles(context,app.client,1,()=>this.active(),add);
      if (this.active()) this.error=warnings.concat(failed).join('。');
    });
  }
  private async send(body: DataRecord): Promise<void> {
    const reply=await app.client.reimbursementCommand(body);
    if (!this.active()) return;
    this.install(reply);
    try { await app.refresh();this.readSnapshot(); }
    catch (_) { if (this.active()) this.message='报销单已保存，暂时无法刷新流水和余额'; }
  }
  private saveDraft(): void {
    this.run('保存云端报销草稿',async (): Promise<void> => {
      const body=copyRecord(this.draft);body['action']='save';body['expectedVersion']=Number(this.draft['version'] || 0);await this.send(body);
    });
  }
  private async approve(): Promise<void> {
    if (!(await this.confirm('审核并入账？','请核对每条费用的发生日、商家、金额和附件。确认后逐条登记员工垫付款。','审核入账'))) return;
    const body: DataRecord = {'action':'approve','id':text(this.bill,'id'),'expectedVersion':Number(this.bill['version']),'confirmed':true,'duplicateNote':this.duplicateNote};
    this.run('登记垫付费用',()=>this.send(body));
  }
  private async submitAction(): Promise<void> {
    if (this.mode==='payment' && !(await this.confirm('登记实际还款？','请确认公司已打款，且回单或流水对应这张报销单。','确认还款记录'))) return;
    const file: DataRecord = this.action['file'] ? this.action['file'] as DataRecord : {};
    const body: DataRecord = withoutKeys(this.action, ['file']);
    body['id']=text(this.bill,'id');body['action']=this.mode==='payment' ? 'repay' : this.mode;body['confirmed']=true;
    body['lineId']=this.lineId;body['expectedVersion']=Number(this.bill['version']);body['fileId']=text(file,'id');
    this.run('保存核对结果',()=>this.send(body));
  }
  private async discard(): Promise<void> {
    if (!(await this.confirm('删除草稿？','该报销单尚未入账。','删除草稿'))) return;
    const body: DataRecord = {'action':'discard','id':text(this.bill,'id'),'expectedVersion':Number(this.bill['version'])};
    this.run('删除草稿',()=>this.send(body));
  }
  private exportCsv(): void {
    const context=this.context;if (!context) return;
    this.run('生成会计明细',async (): Promise<void> => {
      const csv=await app.client.exportReimbursement(text(this.bill,'id'));
      if (!this.active()) return;
      if (await saveCsv(context,text(csv,'name'),text(csv,'text'),()=>this.active())) this.message='已保存报销明细 CSV';
    });
  }

  @Builder
  secondary(label: string, action: () => void) {
    Button(label).height(44).fontSize(14).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(action)
  }
  @Builder
  attachments(files: DataRecord[]) {
    ForEach(files,(file:DataRecord)=>{
      Column() {
        AttachmentThumbnail({fileId:text(file,'id'),fileName:text(file,'name')}).onClick(()=>{this.preview(file);})
        this.secondary(text(file,'name'),()=>{this.preview(file);})
      }.width('100%')
    },(file:DataRecord)=>text(file,'id'))
  }
  @Builder
  listPage() {
    if (!this.bills().length) { LedgerEmpty({title:'还没有项目报销单',subtitle:'将同一项目、同一人垫付的费用放进一张单。'}) }
    ForEach(this.bills(),(row:DataRecord)=>{
      Column() {LedgerMenuRow({title:this.label(text(row,'projectId')),subtitle:this.label(text(row,'contactId'))+' · '+billStatus(row)+' · '+recordArray(row,'lines').length+' 条明细',value:billAmount(row),onChoose:()=>{this.openBill(text(row,'id'));}})}
        .width('100%').borderRadius(18).clip(true).margin({bottom:12})
    },(row:DataRecord)=>text(row,'id')+':'+text(row,'version'))
    this.secondary('刷新报销单',()=>{this.initialize();})
  }
  @Builder
  sourceMenu(batch:boolean) {
    Menu(){
      MenuItem({content:'文件 · PDF 或图片'}).onClick(()=>{if(batch)this.importInvoices('file');else this.attachLine(this.draftLine(this.expanded),'file');})
      if (canUseDrive()) { MenuItem({content:'从工作云盘选择'}).onClick(() => { this.openCloudPicker(batch ? 'batch' : 'line'); }) }
      MenuItem({content:'从相册选择'}).onClick(()=>{if(batch)this.importInvoices('photos');else this.attachLine(this.draftLine(this.expanded),'photos');})
      MenuItem({content:'拍照'}).onClick(()=>{if(batch)this.importInvoices('camera');else this.attachLine(this.draftLine(this.expanded),'camera');})
    }
  }
  @Builder
  editLine() {
    if(text(this.draftLine(this.expanded),'recognitionLabel')) {
      Text(text(this.draftLine(this.expanded),'recognitionLabel')).fontSize(13).width('100%')
        .fontColor($r('app.color.accent')).margin({bottom:12})
    }
    FormDate({label:'费用发生日',value:this.draftValue('date'),onPick:()=>{this.pickDate('date',this.draftValue('date'),this.expanded);}})
    Select(this.options(REIMBURSEMENT_CATEGORIES)).value(this.draftValue('category') || '选择费用类别').height(50).width('100%')
      .onSelect((index:number)=>{this.patchLine(this.expanded,'category',REIMBURSEMENT_CATEGORIES[index]);}).margin({bottom:16})
    FormField({label:'用途',value:this.draftValue('purpose'),onValueChange:(value:string)=>{this.patchLine(this.expanded,'purpose',value);}})
    FormField({label:'原收款商家',value:this.draftValue('merchant'),onValueChange:(value:string)=>{this.patchLine(this.expanded,'merchant',value);}})
    FormField({label:'报销金额（元）',value:this.draftValue('amount'),inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.patchLine(this.expanded,'amount',value);}})
    Select(this.options(RECEIPT_STATES)).value(this.draftValue('receiptStatus')).height(50).width('100%').accessibilityText('票据状态')
      .onSelect((index:number)=>{this.patchLine(this.expanded,'receiptStatus',RECEIPT_STATES[index]);}).margin({bottom:16})
    this.secondary(this.invoiceOpen?'收起发票信息':'查看或填写发票信息',()=>{this.invoiceOpen=!this.invoiceOpen;})
    if(this.invoiceOpen){
    FormField({label:'发票号码',value:this.draftValue('invoiceNumber'),onValueChange:(value:string)=>{this.patchLine(this.expanded,'invoiceNumber',value);}})
    FormField({label:'票面税额（元）',value:this.draftValue('invoiceTax'),inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.patchLine(this.expanded,'invoiceTax',value);}})
    FormDate({label:'开票日（选填）',optional:true,value:this.draftValue('invoiceDate'),onPick:()=>{this.pickDate('invoiceDate',this.draftValue('invoiceDate'),this.expanded);},onClear:()=>{this.patchLine(this.expanded,'invoiceDate','');}})
    }
    ForEach(recordArray(this.draftLine(this.expanded),'attachments'),(file:DataRecord)=>{
      Row(){
        AttachmentThumbnail({fileId:text(file,'id'),fileName:text(file,'name'),compact:true}).onClick(()=>{this.preview(file);})
        LedgerMenuRow({title:text(file,'name'),subtitle:text(file,'use')==='invoice'?'发票':'其他凭证',onChoose:()=>{this.preview(file);}}).layoutWeight(1)
        Button(){SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')}.height(44).width(44).backgroundColor(Color.Transparent).bindMenu(this.proofMenu(file)).accessibilityText('重新识别或调整附件')
      }.width('100%')
    },(file:DataRecord)=>text(file,'id')+text(file,'use'))
    Button('添加票据或凭证').height(44).backgroundColor($r('app.color.input_surface')).fontColor($r('app.color.accent')).bindMenu(this.sourceMenu(false))
    if (recordArray(this.draft,'lines').length>1) {this.secondary('移除此明细',()=>{this.patchDraft('lines',recordArray(this.draft,'lines').filter((item:DataRecord)=>text(item,'id')!==this.expanded));})}
  }
  @Builder
  proofMenu(file:DataRecord){
    Menu(){
      MenuItem({content:'重新识别'}).onClick(()=>{this.retryProof(this.draftLine(this.expanded),file);})
      MenuItem({content:text(file,'use')==='invoice'?'标记为其他凭证':'标记为发票'}).onClick(()=>{this.setProofUse(text(file,'id'),text(file,'use')==='invoice'?'evidence':'invoice');})
      MenuItem({content:'移除附件'}).onClick(()=>{this.setProofUse(text(file,'id'),'',true);})
    }
  }
  @Builder
  draftPage() {
    Column({space:12}) {
      Text('所属项目').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      Select(this.referenceOptions('project')).value(this.label(text(this.draft,'projectId')) || '选择项目').height(50).width('100%')
        .onSelect((index:number)=>{this.chooseReference('projectId','project',index);})
      if(this.draftAddons().length){
        Text('所属增项 · 选填').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Select(this.draftAddonOptions()).value(this.label(text(this.draft,'addonId'))||'主项目').height(50).width('100%')
          .onSelect((index:number)=>{this.patchDraft('addonId',text(this.draftAddons()[index-1]||{},'id'));})
      }
      Text('垫付人').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      Select(this.referenceOptions('contact')).value(this.label(text(this.draft,'contactId')) || '选择已登记的往来方').height(50).width('100%')
        .onSelect((index:number)=>{this.chooseReference('contactId','contact',index);})
    }.padding(18).backgroundColor($r('app.color.surface')).borderRadius(18).width('100%')
    LedgerHeading({title:'费用明细',subtitle:draftTotalLabel(this.draft)})
    Button('批量添加票据 · 自动识别').height(50).width('100%').backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent')).bindMenu(this.sourceMenu(true)).margin({bottom:14})
    ForEach(recordArray(this.draft,'lines'),(line:DataRecord,index:number)=>{
      Column() {
        LedgerMenuRow({title:(index+1)+'. '+(text(this.draftLine(text(line,'id')),'category') || text(this.draftLine(text(line,'id')),'merchant') || '费用明细'),subtitle:expenseReview(this.draftLine(text(line,'id'))),value:text(this.draftLine(text(line,'id')),'amount') ? '¥ '+text(this.draftLine(text(line,'id')),'amount') : '待填金额',
          onChoose:()=>{this.invoiceOpen=false;this.expanded=this.expanded===text(line,'id') ? '' : text(line,'id');}})
        if (this.expanded===text(line,'id')) {Column() {this.editLine()}.width('100%').padding({left:16,right:16,bottom:12})}
      }.width('100%').borderRadius(18).backgroundColor($r('app.color.surface')).clip(true).margin({bottom:12})
    },(line:DataRecord)=>text(line,'id'))
    this.secondary('添加费用明细',()=>{this.addLine();})
  }
  @Builder
  detailMenu() {
    Menu(){
      MenuItem({content:'导出明细 CSV'}).onClick(()=>{this.exportCsv();})
      MenuItem({content:'刷新核对状态'}).onClick(()=>{this.openBill(text(this.bill,'id'));})
      if (text(this.bill,'status')==='draft') {
        MenuItem({content:'编辑草稿'}).onClick(()=>{this.editDraft(true);})
        MenuItem({content:'删除草稿'}).onClick(()=>{this.discard();})
      }
    }
  }
  private missingBills():number{
    return recordArray(this.bill,'lines').filter((row:DataRecord)=>text(row,'receiptStatus')==='待补票').length;
  }

  private paymentSummary():string{
    const payment=this.bill['payment'] as DataRecord||{};
    if(text(payment,'date'))return '已还款 · '+text(payment,'date');
    return this.view['bankAccount']?'可核对外部收款账户':'待登记还款';
  }

  private expenseTitle(line:DataRecord):string{
    return [text(line,'category')||'待填类别',text(line,'purpose')].filter((value:string)=>!!value).join(' · ');
  }

  @Builder
  detailDatum(label:string,value:string){
    if(value){
      Row({space:10}){
        Text(label).width(86).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary'))
        Text(value).layoutWeight(1).fontSize(14).lineHeight(21).fontColor($r('app.color.text_primary'))
      }.width('100%').alignItems(VerticalAlign.Top)
    }
  }

  @Builder
  settledBill() {
    Column({space:9}){
      Text(this.label(text(this.bill,'projectId'))).fontSize(17).lineHeight(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      if(text(this.bill,'addonId')){
        Text('增项 · '+this.label(text(this.bill,'addonId'))).fontSize(13).fontColor($r('app.color.accent')).width('100%')
      }
      Text(this.label(text(this.bill,'contactId'))+' · '+text(this.bill,'code')).fontSize(12).lineHeight(18).fontColor($r('app.color.text_secondary')).width('100%')
      Row({space:10}){
        Column({space:3}){
          Text('报销总额').fontSize(12).fontColor($r('app.color.text_secondary')).width('100%')
          Text(billAmount(this.bill)).fontSize(30).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        LedgerStatus({label:billStatus(this.bill)})
      }.width('100%').margin({top:6})
    }.width('100%').padding(18).borderRadius(18).backgroundColor($r('app.color.surface')).margin({bottom:12})
  }

  @Builder
  paymentCard(){
    Column(){
      LedgerMenuRow({title:this.paymentOpen?'收起款项与账户':'款项与账户',subtitle:this.paymentSummary(),onChoose:()=>{this.paymentOpen=!this.paymentOpen;}})
      if(this.paymentOpen){
        Column({space:8}){
          if(this.bill['payment']){
            this.detailDatum('实际还款日',text(this.bill['payment'] as DataRecord,'date'))
            this.detailDatum('还款单号',text(this.bill['payment'] as DataRecord,'doc'))
            this.attachments(recordArray(this.bill,'attachments'))
          }
          if(this.view['bankAccount']&&this.view['canReview']===true){
            ReimbursementAccount({targetId:text(this.bill,'id'),summary:this.view['bankAccount'] as DataRecord})
          }
        }.width('100%').padding({left:16,right:16,bottom:8})
      }
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface')).clip(true)
  }

  @Builder
  detailLine(row:DataRecord) {
    Column(){
      Button(){
        Column({space:7}){
          Row({space:8}){
            Text(this.expenseTitle(row)).layoutWeight(1).fontSize(16).lineHeight(23).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.text_primary')).textAlign(TextAlign.Start).maxLines(2).textOverflow({overflow:TextOverflow.Ellipsis})
            Text(text(row,'amount')?'¥ '+text(row,'amount'):'待填金额').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
            SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no').rotate({angle:this.detailLineId===text(row,'id')?90:0})
          }.width('100%')
          Row({space:6}){
            Text([text(row,'date'),text(row,'merchant')].filter((item:string)=>!!item).join(' · '))
              .layoutWeight(1).fontSize(12).fontColor($r('app.color.text_secondary')).textAlign(TextAlign.Start)
              .maxLines(1).textOverflow({overflow:TextOverflow.Ellipsis})
            LedgerStatus({label:text(row,'receiptStatus')==='已取得发票'?'已附发票':text(row,'receiptStatus')})
          }.width('100%')
        }.width('100%')
      }.type(ButtonType.Normal).width('100%').padding(15).backgroundColor(Color.Transparent)
        .onClick(()=>{this.detailLineId=this.detailLineId===text(row,'id')?'':text(row,'id');})
      if(this.detailLineId===text(row,'id')){
        Column({space:8}){
          Divider().color($r('app.color.contract_line'))
          this.detailDatum('用途',text(row,'purpose'))
          this.detailDatum('原收款商家',text(row,'merchant'))
          this.detailDatum('发票号码',text(row,'invoiceNumber'))
          this.detailDatum('发票税额',text(row,'invoiceTax')?'¥ '+text(row,'invoiceTax'):'')
          this.detailDatum('开票日',text(row,'invoiceDate'))
          if(text(this.bill,'status')!=='draft'){
            this.detailDatum('进项抵扣',text(row,'vatReview'))
            this.detailDatum('税前扣除',text(row,'incomeTaxReview'))
            this.detailDatum('财务备注',text(row,'taxNote'))
          }
          if(row['supplement']){this.detailDatum('补票时间',text(row['supplement'] as DataRecord,'at').slice(0,10))}
          if(recordArray(row,'attachments').length){
            Text('票据与凭证').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%').margin({top:5})
            this.attachments(recordArray(row,'attachments'))
          }
          if(text(this.bill,'status')!=='draft'){
            Row({space:8}){
              if(text(row,'receiptStatus')==='待补票'){this.secondary('补票',()=>{this.openAction('supplement',text(row,'id'));})}
              if(this.view['canReview']===true){this.secondary('财务核对',()=>{this.openAction('tax',text(row,'id'));})}
            }.width('100%')
          }
        }.width('100%').padding({left:15,right:15,bottom:10})
      }
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface')).margin({bottom:8})
  }

  @Builder
  detailPage() {
    this.settledBill()
    if(this.bill['payment']||this.view['bankAccount']){this.paymentCard()}
    if(this.view['advanceReceipt']){
      this.advanceReceipt(this.view['advanceReceipt'] as DataRecord)
    } else if(this.view['canReview']===true && this.advanceOptions('advances').length>0){
      Column(){
        LedgerMenuRow({title:'用备用金核销',subtitle:'选择已预支的款项，保留费用明细和票据',onChoose:()=>{this.openAdvance();}})
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface')).clip(true).margin({top:6,bottom:10})
    }
    LedgerHeading({title:'费用明细',subtitle:recordArray(this.bill,'lines').length+' 条'+(this.missingBills()?' · '+this.missingBills()+' 条待补票':'')})
    if(recordArray(this.view,'duplicates').length){
      Column({space:7}){
        Text('待核对的重复报销').fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.warning_text')).width('100%')
        ForEach(recordArray(this.view,'duplicates'),(row:DataRecord)=>{
          Text(text(row,'message')).fontSize(13).lineHeight(21).fontColor($r('app.color.warning_text')).width('100%')
        },(row:DataRecord,index:number)=>text(row,'lineId')+':'+index)
        if(this.view['canReview']===true){FormNote({label:'重复核对说明',value:this.duplicateNote,maxLength:500,onValueChange:(value:string)=>{this.duplicateNote=value;}})}
      }.width('100%').padding(14).backgroundColor($r('app.color.warning_surface')).borderRadius(14).margin({bottom:10})
    }
    ForEach(recordArray(this.bill,'lines'),(line:DataRecord)=>{this.detailLine(line)},(line:DataRecord)=>text(line,'id')+':'+text(this.bill,'version'))
  }
  @Builder
  advanceReceipt(receipt: DataRecord) {
    Column({space:10}) {
      Text(text(receipt,'remaining')?'本次分摊':'已用备用金核销').fontSize(16).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).width('100%')
      ForEach(recordArray(receipt,'allocations'),(row:DataRecord)=>{
        this.detailDatum('预支 ¥ '+text(row,'amount'),[text(row,'date'),text(row,'doc')].join(' · '))
      },(row:DataRecord)=>text(row,'id'))
      if (text(receipt,'remaining')) {
        this.detailDatum('核销后可用','¥ '+text(receipt,'remaining'))
      }
      ForEach(recordArray(receipt,'expenses'),(row:DataRecord)=>{
        this.detailDatum('沿用核销',text(row,'doc'))
      },(row:DataRecord)=>text(row,'id'))
      if (receipt['correction']) {
        this.detailDatum('更正凭证',text(receipt['correction'] as DataRecord,'doc'))
      }
    }.width('100%').padding(16).margin({bottom:10}).borderRadius(16).backgroundColor($r('app.color.surface'))
  }
  @Builder
  advanceRow(row: DataRecord, expense: boolean) {
    Row({space:10}) {
      Column({space:4}) {
        Text(text(row,'date')+' · '+(text(row,'doc')||'流水')).fontSize(14).lineHeight(21)
          .fontColor($r('app.color.text_primary')).width('100%').maxLines(2)
        Text(expense?(text(row,'memo')||'原核销流水'):'目前可用 ¥ '+text(row,'remaining')).fontSize(12).lineHeight(18)
          .fontColor($r('app.color.text_secondary')).width('100%').maxLines(2)
      }.layoutWeight(1)
      Text('¥ '+text(row,'amount')).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      Checkbox({name:text(row,'id')}).select((expense?this.expenseIds:this.advanceIds).includes(text(row,'id')))
        .accessibilityText((expense?'关联核销 ':'选择预支 ')+text(row,'doc'))
        .onChange((checked:boolean)=>{this.toggleAdvance(text(row,'id'),checked,expense);})
    }.width('100%').constraintSize({minHeight:52}).padding({left:12,right:10,top:6,bottom:6})
  }
  @Builder
  advancePage() {
    LedgerHeading({title:'本单需核销 '+billAmount(this.bill),subtitle:this.label(text(this.bill,'projectId'))+' · '+this.label(text(this.bill,'contactId'))})
    if (this.advanceOptions('expenses').length) {
      Select(this.options(['按本单费用核销','关联已有核销'])).value(this.existingWriteOff?'关联已有核销':'按本单费用核销')
        .height(50).width('100%').margin({bottom:10}).onSelect((index:number)=>{this.chooseAdvanceSource(index===1);})
    }
    if (this.existingWriteOff) {
      LedgerHeading({title:'原核销流水',subtitle:'选择对应本单的流水，合计须与报销单相同。'})
      Column(){
        ForEach(this.advanceOptions('expenses'),(row:DataRecord)=>{this.advanceRow(row,true)},(row:DataRecord)=>text(row,'id'))
      }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface')).margin({bottom:8})
    }
    LedgerHeading({title:'选择预支备用金',
      subtitle:this.existingWriteOff?'原核销金额会在核对时计入可分摊额。':'可选多笔，按预支日期从早到晚分摊。'})
    Column(){
      ForEach(this.advanceOptions('advances'),(row:DataRecord)=>{this.advanceRow(row,false)},(row:DataRecord)=>text(row,'id'))
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface')).margin({bottom:8})
    if (this.advanceOptions('corrections').length) {
      LedgerHeading({title:'核对已有调整凭证'})
      Select(this.correctionChoices()).value(this.correctionTitle()).height(50).width('100%').margin({bottom:12})
        .onSelect((index:number)=>{
          const matches=this.corrections();
          this.correctionId=index===0?'':index>matches.length?'new':text(matches[index-1],'id');
        })
    }
    if (this.advanceConfirmed()) { this.advanceReceipt(this.advanceReview) }
  }
  @Builder
  actionPage() {
    Column() {
      if (this.mode==='payment') {
        LedgerHeading({title:'应归还 '+billAmount(this.bill),subtitle:'收款人 '+this.label(text(this.bill,'contactId'))})
        if (recordArray(this.view,'payments').length) {
          Select(this.paymentOptions())
            .value(text(this.action,'entryId') ? '关联 '+text(this.action,'paymentLabel') : '按银行回单登记').height(50).width('100%')
            .onSelect((index:number)=>{const row=recordArray(this.view,'payments')[index-1] || {};this.patchAction('entryId',text(row,'id'));this.patchAction('paymentLabel',text(row,'doc'));}).margin({bottom:16})
        }
        if (!text(this.action,'entryId')) {
          FormDate({label:'实际还款日',value:text(this.action,'date'),onPick:()=>{this.pickDate('date',text(this.action,'date'));}})
          FormField({label:'实际还款金额（元）',value:text(this.action,'amount'),inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.patchAction('amount',value);}})
        }
        FormField({label:'银行回单号（选填）',value:text(this.action,'bankRef'),onValueChange:(value:string)=>{this.patchAction('bankRef',value);}})
        this.secondary('从手机上传银行回单',()=>{this.attachAction();})
        if (canUseDrive()) { this.secondary('从工作云盘选择回单',()=>{this.openCloudPicker('action');}) }
      } else if (this.mode==='supplement') {
        LedgerHeading({title:text(this.currentLine(),'purpose'),subtitle:text(this.currentLine(),'date')+' · 原费用 ¥ '+text(this.currentLine(),'amount')})
        this.secondary('从手机上传发票并识别',()=>{this.attachAction();})
        if (canUseDrive()) { this.secondary('从工作云盘选择发票',()=>{this.openCloudPicker('action');}) }
        FormField({label:'发票号码',value:text(this.action,'invoiceNumber'),onValueChange:(value:string)=>{this.patchAction('invoiceNumber',value);}})
        FormField({label:'票面税额（元）',value:text(this.action,'invoiceTax'),inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.patchAction('invoiceTax',value);}})
        FormDate({label:'开票日（选填）',optional:true,value:text(this.action,'invoiceDate'),onPick:()=>{this.pickDate('invoiceDate',text(this.action,'invoiceDate'));},onClear:()=>{this.patchAction('invoiceDate','');}})
        FormNote({label:'重复核对说明（如有提示）',value:text(this.action,'duplicateNote'),maxLength:500,onValueChange:(value:string)=>{this.patchAction('duplicateNote',value);}})
      } else {
        LedgerHeading({title:text(this.currentLine(),'purpose'),subtitle:'保存两项财务判断，实际税务分录由财务另行登记。'})
        Text('增值税进项抵扣').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Select(this.options(VAT_REVIEW)).value(text(this.action,'vatReview')).height(50).width('100%').margin({bottom:16})
          .onSelect((index:number)=>{this.patchAction('vatReview',VAT_REVIEW[index]);})
        Text('企业所得税税前扣除').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Select(this.options(INCOME_TAX_REVIEW)).value(text(this.action,'incomeTaxReview')).height(50).width('100%').margin({bottom:16})
          .onSelect((index:number)=>{this.patchAction('incomeTaxReview',INCOME_TAX_REVIEW[index]);})
        FormNote({label:'财务备注',value:text(this.action,'taxNote'),maxLength:500,onValueChange:(value:string)=>{this.patchAction('taxNote',value);}})
      }
      if (this.action['file']) {this.secondary(text(this.action['file'] as DataRecord,'name'),()=>{this.preview(this.action['file'] as DataRecord);})}
    }.width('100%').padding(18).borderRadius(18).backgroundColor($r('app.color.surface')).alignItems(HorizontalAlign.Start)
  }
  @Builder
  primary() {
    if (this.mode==='advance') {
      Button(this.advanceConfirmed()?'确认核销':'核对核销金额').width('100%').height(50).fontSize(16)
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(!this.progress && this.advanceReady()).onClick(()=>{this.confirmAdvance();})
    } else if (this.mode!=='detail' || (this.view['canReview']===true && ['draft','approved'].includes(text(this.bill,'status')))) {
      Button(this.mode==='list' ? '新建报销单' : this.mode==='draft' ? '保存草稿' : this.mode==='detail' ?
        (text(this.bill,'status')==='draft' ? '审核并入账' : '登记整单还款') :
        this.mode==='payment' ? '确认还款记录' : this.mode==='supplement' ? '保存补票' : '保存财务核对')
        .width('100%').height(50).fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).enabled(!this.progress)
        .onClick(()=>{if(this.mode==='list')this.editDraft(false);else if(this.mode==='draft')this.saveDraft();else if(this.mode==='detail'){
          if(text(this.bill,'status')==='draft')this.approve();else this.openAction('payment');
        }else this.submitAction();})
    }
  }
  @Builder
  cloudAttachmentSheet() {
    DrivePicker({maxSelection:this.cloudPickerLimit,voucherOnly:true,
      voucherLimit:this.cloudTarget === 'action' && this.mode === 'payment' ? DRIVE_LIMIT : DRIVE_VOUCHER_LIMIT,
      onChoose:(files: Attachment[]): void => { this.useCloudVouchers(files); },
      onClose:(): void => { this.closeCloudPicker(); }})
  }
  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.back(); } })
      Text(this.title()).maxLines(1).minFontSize(14).maxFontSize(20).textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'reimbursements' })
      if (this.mode==='detail' && !this.locked) {Button({ type: ButtonType.Circle }) { SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')}.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial()).bindMenu(this.detailMenu).accessibilityText('更多报销操作').enabled(!this.progress)}
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (this.locked || !this.visible) { Text('请解锁账本').fontSize(16).padding(24).margin({ top: this.safeTop + TITLE_BAR_HEIGHT }) }
          else {
            Scroll(this.scroll) {
              Column() {
                if (this.progress) {Row({space:8}){LoadingProgress().width(18).height(18);Text(this.progress).fontSize(14).layoutWeight(1)}.width('100%').padding(12)}
                if (this.error) {Text(this.error).fontSize(14).lineHeight(23).fontColor($r('app.color.contract_danger')).width('100%').padding(12).backgroundColor($r('app.color.surface')).borderRadius(12)}
                if (this.message) {Text(this.message).fontSize(14).lineHeight(23).fontColor($r('app.color.accent')).width('100%').padding(12)}
                Column() {
                  if (!this.ready && !this.progress) {this.secondary('重新读取报销单',()=>{this.initialize();})}
                  else if (this.ready) {
                    if (this.mode==='list') {this.listPage()}
                    else if (this.mode==='draft') {this.draftPage()}
                    else if (this.mode==='detail') {this.detailPage()}
                    else if (this.mode==='advance') {this.advancePage()}
                    else {this.actionPage()}
                  }
                }.width('100%').enabled(!this.progress)
              }.width('100%').constraintSize({maxWidth:760}).padding({left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: 20}).alignItems(HorizontalAlign.Start)
            }.width('100%').layoutWeight(1).align(Alignment.Top)
            if (this.ready) {Column(){this.primary()}.width('100%').constraintSize({maxWidth:760}).padding({left:20,right:20,top:6,bottom:12})}
          }
        }.width('100%').height('100%').padding({ bottom: this.safeBottom })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scroll])
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
      .bindSheet($$this.cloudPickerOpen,this.cloudAttachmentSheet,{height:SheetSize.LARGE,showClose:false,
        backgroundColor:$r('app.color.canvas'),onWillDismiss:(action: DismissSheetAction): void => { this.closeCloudPicker(); action.dismiss(); }})
  }
}
