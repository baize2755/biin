import { util } from '@kit.ArkTS';
import { DataRecord,LedgerError,text,formatMoney,localDate } from '../core/LedgerCore';
import { recordArray,copyRecord } from '../core/ContractForms';
import { ADDON_STATES,addonsForProject,makeAddon } from '../core/ProjectAddons';
import { pickerDate,pickedValue,calendarStart,calendarEnd } from '../core/DateFields';
import { appController as app } from '../services/AppController';
import { FormDate,FormField,FormNote } from './FormFields';
import { LedgerEmpty,LedgerHeading,LedgerMenuRow,LedgerStatus } from './LedgerUI';

@Component
export struct ProjectAddons {
  @Prop @Watch('reset') projectId:string='';
  @StorageLink('dataEpoch') @Watch('refresh') epoch:number=0;
  @StorageLink('locked') @Watch('reset') locked:boolean=true;
  @State records:DataRecord[]=[];
  @State summaries:DataRecord[]=[];
  @State current:string='';
  @State sheet:boolean=false;
  @State form:DataRecord={};
  @State saving:boolean=false;
  @State message:string='';
  @State error:string='';
  private previous:string='';
  private baseline:string='';
  private dateOpen:boolean=false;
  private alive:boolean=false;
  private scope:string='';
  private generation:number=0;
  onContract:(addonId:string,contractId:string)=>void=(_addonId:string,_contractId:string):void=>{};
  onEntry:(addonId:string)=>void=(_addonId:string):void=>{};

  aboutToAppear():void{this.alive=true;this.scope=app.scope;this.refresh();}
  aboutToDisappear():void{this.alive=false;this.generation++;}
  private active():boolean{return this.alive&&!this.locked&&!!this.scope&&this.scope===app.scope;}
  private reset():void{
    this.current='';this.sheet=false;this.form={};this.summaries=[];this.records=[];this.previous='';this.baseline='';
    this.refresh();
  }
  private async refresh():Promise<void>{
    const generation=++this.generation;
    if(!this.active()||!this.projectId)return;
    this.records=app.snapshot.records.slice();
    try{
      const result=await app.client.projectPosition(this.projectId);
      if(this.active()&&generation===this.generation)this.summaries=recordArray(result,'addons');
    }catch(error){
      if(this.active()&&generation===this.generation){
        if((error as LedgerError).status===401)app.lock();
        else this.message='增项金额读取未完成，请刷新账套';
      }
    }
  }
  private addons():DataRecord[]{return addonsForProject(this.records,this.projectId);}
  private contracts(id:string):DataRecord[]{
    return this.records.filter((row:DataRecord)=>text(row,'kind')==='contract'&&text(row,'addonId')===id);
  }
  private summary(id:string):DataRecord{return this.summaries.find((row:DataRecord)=>text(row,'id')===id)||{};}
  private edit(row?:DataRecord):void{
    const id=row?text(row,'id'):util.generateRandomUUID();
    this.form=row?copyRecord(row):{'id':id,'projectId':this.projectId,'name':'','requestedOn':localDate(),'status':'待确认','quotedAmount':'','note':''};
    this.previous=row?JSON.stringify(row):'';
    this.baseline=JSON.stringify(this.form);this.error='';this.message='';this.sheet=true;
  }
  private patch(key:string,value:string):void{const form=copyRecord(this.form);form[key]=value;this.form=form;}
  private pick():void{
    if(this.dateOpen||!this.active())return;
    this.dateOpen=true;
    try{
      this.getUIContext().showDatePickerDialog({start:calendarStart(),end:calendarEnd(),selected:pickerDate(text(this.form,'requestedOn')),lunar:false,showTime:false,
        mode:DatePickerMode.DATE,onDateAccept:(date:Date)=>{if(this.active()&&this.sheet)this.patch('requestedOn',pickedValue(date));},onDidDisappear:()=>{this.dateOpen=false;}});
    }catch(_){this.dateOpen=false;this.error='日期选择器未打开，请重试';}
  }
  private async exitSheet(action?:DismissSheetAction):Promise<void>{
    if(this.saving)return;
    if(JSON.stringify(this.form)!==this.baseline){
      try{
        const answer=await this.getUIContext().getPromptAction().showDialog({title:'放弃本次修改？',buttons:[{text:'继续填写',color:$r('app.color.accent')},{text:'放弃',color:$r('app.color.text_secondary')}]});
        if(answer.index!==1||!this.active())return;
      }catch(_){return;}
    }
    this.sheet=false;if(action)action.dismiss();
  }
  private async save():Promise<void>{
    if(this.saving||!this.active())return;
    this.saving=true;this.error='';
    try{
      const record=makeAddon(this.form),id=text(record,'id');
      await app.refresh();
      if(!this.active())return;
      const latest=app.snapshot.records.find((row:DataRecord)=>text(row,'kind')==='projectAddon'&&text(row,'id')===id);
      const alreadySaved=latest&&Object.keys(record).every((key:string)=>text(record,key)===text(latest,key));
      if(!alreadySaved){
        if((latest?JSON.stringify(latest):'')!==this.previous){this.error='此增项已在另一端更新，请重新打开核对';return;}
        await app.client.save(app.snapshot.revision,record);
      }
      if(!this.active())return;
      this.sheet=false;this.current=id;this.message='增项已保存';
      try{await app.refresh();}catch(_){if(this.active())this.message='增项已保存，刷新后查看最新数据';}
    }catch(error){
      if(this.active()){
        if((error as LedgerError).status===401)app.lock();
        else this.error=(error as Error).message;
      }
    }finally{if(this.alive)this.saving=false;}
  }
  private cash(value:number):string{return '¥ '+formatMoney(value);}
  private amountFor(id:string,key:string):string{
    const item=this.summary(id);
    return item[key]==null?'—':this.cash(Number(item[key]));
  }

  @Builder
  metricTile(label:string,value:string) {
    Column({space:5}){
      Text(label).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%')
      Text(value).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
    }.layoutWeight(1)
  }
  @Builder
  addonDetails(row:DataRecord){
    if(text(row,'note')){
      Text(text(row,'note')).fontSize(14).lineHeight(21).fontColor($r('app.color.text_primary')).width('100%')
    }
    if(text(row,'quotedAmount')){
      Text('增项报价 '+this.cash(Math.round(Number(row['quotedAmount'])*100))).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
    }
    Row({space:8}){
      this.metricTile('已签客户增补',this.amountFor(text(row,'id'),'signedCents'))
      this.metricTile('客户净收',this.amountFor(text(row,'id'),'receivedCents'))
      this.metricTile('已入账成本',this.amountFor(text(row,'id'),'costCents'))
    }.width('100%').padding({top:4,bottom:6})
    Divider().color($r('app.color.contract_line'))
    if(this.contracts(text(row,'id')).length){
      ForEach(this.contracts(text(row,'id')),(contract:DataRecord)=>{
        LedgerMenuRow({title:text(contract,'name'),subtitle:'增补合同 · '+text(contract,'status'),
          value:this.cash(Math.round(Number(contract['amount'])*100)),onChoose:()=>{this.onContract(text(row,'id'),text(contract,'id'));}})
      },(contract:DataRecord)=>text(contract,'id')+text(contract,'status'))
    }else{Text('尚未登记增补合同').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')}
    Button('新建增补合同').height(46).width('100%').backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
      .onClick(()=>{this.onContract(text(row,'id'),'');})
    Row({space:8}){
      Button('记一笔增项业务').height(44).fontSize(13).backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
        .onClick(()=>{this.onEntry(text(row,'id'));})
      Button('编辑增项').height(44).fontSize(13).backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).onClick(()=>{this.edit(row);})
    }.width('100%')
  }
  @Builder
  editor(){
    Scroll(){
      Column({space:9}){
        LedgerHeading({title:this.previous?'编辑增项':'新增项目增项'})
        if(this.error){Text(this.error).fontSize(14).fontColor($r('app.color.contract_danger')).width('100%')}
        FormField({label:'增项名称',value:text(this.form,'name'),placeholder:'例如 补拍一组采访',onValueChange:(value:string)=>{this.patch('name',value);}})
        FormDate({label:'客户提出日期',value:text(this.form,'requestedOn'),onPick:()=>{this.pick();}})
        Text('进展').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Select(ADDON_STATES.map((value:string):SelectOption=>({value:value}))).value(text(this.form,'status')).height(48).width('100%')
          .onSelect((index:number)=>{this.patch('status',ADDON_STATES[index]);}).margin({bottom:12})
        FormField({label:'增项报价 · 元（选填）',value:text(this.form,'quotedAmount'),inputType:InputType.NumberDecimal,onValueChange:(value:string)=>{this.patch('quotedAmount',value);}})
        FormNote({label:'新增范围与确认事项',value:text(this.form,'note'),onValueChange:(value:string)=>{this.patch('note',value);}})
        Button(this.saving?'正在保存…':'保存增项').height(48).width('100%').fontColor($r('app.color.contract_on_action'))
          .backgroundColor($r('app.color.contract_action')).enabled(!this.saving).onClick(()=>{this.save();})
      }.width('100%').padding({left:20,right:20,bottom:28}).alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%')
  }
  build(){
    Column({space:10}){
      Row({space:8}){
        Text('项目增项').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button('新增增项').height(44).fontSize(14).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.edit();})
      }.width('100%')
      if(this.message){Text(this.message).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')}
      if(!this.addons().length){LedgerEmpty({title:'暂无增项',subtitle:'客户追加拍摄或交付内容时，可在这里跟进范围、费用和增补合同。'})}
      ForEach(this.addons(),(row:DataRecord)=>{
        Column(){
          Button(){
            Row({space:10}){
              Column({space:4}){
                Text(text(row,'name')).fontSize(17).lineHeight(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%').textAlign(TextAlign.Start)
                Text(text(row,'requestedOn')+' · '+this.contracts(text(row,'id')).length+' 份增补合同').fontSize(12).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
              }.layoutWeight(1)
              LedgerStatus({label:text(row,'status')})
              Image($r('app.media.contract_forward')).width(14).height(14).rotate({angle:this.current===text(row,'id')?90:0})
            }.width('100%')
          }.type(ButtonType.Normal).padding(16).width('100%').backgroundColor(Color.Transparent)
            .onClick(()=>{this.current=this.current===text(row,'id')?'':text(row,'id');})
          if(this.current===text(row,'id')){Column({space:10}){this.addonDetails(row)}.width('100%').padding({left:16,right:16,bottom:8})}
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface'))
      },(row:DataRecord)=>text(row,'id')+':'+JSON.stringify(row))
    }.width('100%').alignItems(HorizontalAlign.Start)
      .bindSheet($$this.sheet,this.editor,{height:SheetSize.LARGE,showClose:true,backgroundColor:$r('app.color.canvas'),onWillDismiss:(action:DismissSheetAction)=>{this.exitSheet(action);}})
  }
}
