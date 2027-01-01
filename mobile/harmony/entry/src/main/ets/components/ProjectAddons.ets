import { PageGuide } from './PageGuide';
import { util } from '@kit.ArkTS';
import { DataRecord,LedgerError,text,formatMoney } from '../core/LedgerCore';
import { recordArray,copyRecord } from '../core/ContractForms';
import { ADDON_STATES,PROJECT_ADDON,addonCandidates,addonContractAmounts,addonDate,addonInclusionLabel,addonMainContracts,addonQuoteCents,
  addonsForProject,linkAddonContract,makeAddon } from '../core/ProjectAddons';
import { pickerDate,pickedValue,calendarStart,calendarEnd } from '../core/DateFields';
import { appController as app } from '../services/AppController';
import { FormDate,FormField,FormNote } from './FormFields';
import { LedgerEmpty,LedgerHeading,LedgerInfoRow,LedgerMenuRow,LedgerStatus } from './LedgerUI';

@Component
export struct ProjectAddons {
  @Prop @Watch('reset') projectId:string='';
  @StorageLink('dataEpoch') @Watch('refresh') epoch:number=0;
  @StorageLink('locked') @Watch('reset') locked:boolean=true;
  @State records:DataRecord[]=[];
  @State summaries:DataRecord[]=[];
  @State contractAmounts:DataRecord={};
  @State current:string='';
  @State sheet:boolean=false;
  @State form:DataRecord={};
  @State saving:boolean=false;
  @State linking:boolean=false;
  @State linkAddonId:string='';
  @State linkContractId:string='';
  @State linkBaseId:string='';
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
    this.current='';this.sheet=false;this.form={};this.summaries=[];this.contractAmounts={};this.records=[];
    this.previous='';this.baseline='';this.error='';this.message='';
    this.refresh();
  }
  private async refresh():Promise<void>{
    const generation=++this.generation;
    if(!this.active()||!this.projectId)return;
    this.records=app.snapshot.records.slice();
    try{
      const result=await app.client.projectPosition(this.projectId);
      if(this.active()&&generation===this.generation){
        this.summaries=recordArray(result,'addons');
        const canonical=result['contractAmounts'] as DataRecord;
        if(canonical&&typeof canonical['totalCents']==='number'){
          this.contractAmounts=canonical;
        }else{
          const projection=addonContractAmounts(this.records,this.projectId,text(result,'asOf')||addonDate());
          this.contractAmounts=projection?{
            'baseCents':projection.baseCents,'signedCents':projection.signedCents,'provisionalCents':projection.provisionalCents,
            'pendingCents':projection.pendingCents,'totalCents':projection.totalCents,'addons':projection.addons
          }:{};
        }
      }
    }catch(error){
      if(this.active()&&generation===this.generation){
        if((error as LedgerError).status===401)app.lock();
        else this.message='增项金额读取未完成，请刷新账套';
      }
    }
  }
  private addons():DataRecord[]{return addonsForProject(this.records,this.projectId);}
  private contracts(id:string):DataRecord[]{
    return this.records.filter((row:DataRecord)=>text(row,'kind')==='contract'&&text(row,'projectId')===this.projectId&&text(row,'addonId')===id);
  }
  private summary(id:string):DataRecord{return this.summaries.find((row:DataRecord)=>text(row,'id')===id)||{};}
  private edit(row?:DataRecord):void{
    if(this.saving||!this.active())return;
    const id=row?text(row,'id'):util.generateRandomUUID();
    this.linking=false;
    this.form=row?copyRecord(row):{'id':id,'projectId':this.projectId,'name':'','requestedOn':addonDate(),'status':'待确认','quotedAmount':'','note':''};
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
    if(!this.linking&&JSON.stringify(this.form)!==this.baseline){
      try{
        const answer=await this.getUIContext().getPromptAction().showDialog({title:'放弃本次修改？',buttons:[{text:'继续填写',color:$r('app.color.accent')},{text:'放弃',color:$r('app.color.text_secondary')}]});
        if(answer.index!==1||!this.active())return;
      }catch(_){return;}
    }
    this.sheet=false;if(action)action.dismiss();
  }
  private async save():Promise<void>{
    if(this.saving||!this.active())return;
    const projectId=this.projectId;
    this.saving=true;this.error='';
    try{
      const record=makeAddon(this.form,this.records),id=text(record,'id');
      await app.refresh();
      if(!this.active()||this.projectId!==projectId)return;
      const latest=app.snapshot.records.find((row:DataRecord)=>text(row,'kind')===PROJECT_ADDON&&text(row,'id')===id);
      const alreadySaved=latest&&Object.keys(record).every((key:string)=>JSON.stringify(record[key])===JSON.stringify(latest[key]));
      if(!alreadySaved){
        if((latest?JSON.stringify(latest):'')!==this.previous){this.error='此增项已在另一端更新，请重新打开核对';return;}
        await app.client.save(app.snapshot.revision,record);
      }
      if(!this.active()||this.projectId!==projectId)return;
      this.sheet=false;this.current=id;this.message='增项已保存';
      try{await app.refresh();}catch(_){if(this.active())this.message='增项已保存，刷新后查看最新数据';}
    }catch(error){
      if(this.active()&&this.projectId===projectId){
        if((error as LedgerError).status===401)app.lock();
        else this.error=(error as Error).message;
      }
    }finally{if(this.alive)this.saving=false;}
  }
  private openLink(addonId:string):void{
    if(this.saving||!this.active())return;
    this.linkAddonId=addonId;this.linkContractId='';this.linkBaseId='';
    this.error='';this.message='';this.linking=true;this.sheet=true;
  }
  private linkCandidates():DataRecord[]{
    return addonCandidates(this.records,this.addons().find((row:DataRecord)=>text(row,'id')===this.linkAddonId)||{});
  }
  private selectedContract():DataRecord{
    return this.linkCandidates().find((row:DataRecord)=>text(row,'id')===this.linkContractId)||{};
  }
  private mainContracts():DataRecord[]{
    const candidate=this.selectedContract();
    return text(candidate,'id')?addonMainContracts(this.records,candidate):[];
  }
  private contractTitle(contract:DataRecord):string{
    const contact=this.records.find((row:DataRecord)=>text(row,'kind')==='contact'&&text(row,'id')===text(contract,'contactId'))||{};
    return [text(contract,'name'),text(contact,'name'),'我方'+text(contract,'role'),
      this.cash(addonQuoteCents(text(contract,'amount'))),text(contract,'code')].filter((value:string)=>!!value).join(' · ');
  }
  private contractOptions(rows: DataRecord[], placeholder: string): SelectOption[] {
    const options: SelectOption[] = [{ value: placeholder }];
    return options.concat(rows.map((row: DataRecord): SelectOption => ({ value: this.contractTitle(row) })));
  }
  private async saveLink():Promise<void>{
    if(this.saving||!this.active()||!this.linkContractId)return;
    const projectId=this.projectId,addonId=this.linkAddonId,contractId=this.linkContractId,baseId=this.linkBaseId;
    const selected=this.selectedContract();
    if(!text(selected,'id'))return;
    this.saving=true;this.error='';
    try{
      await app.refresh();
      if(!this.active()||this.projectId!==projectId)return;
      const records=app.snapshot.records;
      const latest=records.find((row:DataRecord)=>text(row,'kind')==='contract'&&text(row,'id')===contractId)||{};
      const alreadyLinked=text(latest,'projectId')===projectId&&text(latest,'addonId')===addonId&&text(latest,'baseContractId')===baseId;
      if(!alreadyLinked){
        this.records=records.slice();
        if(JSON.stringify(selected)!==JSON.stringify(latest)){
          this.linkContractId='';this.linkBaseId='';
          this.error='此合同已在另一端更新，请重新选择并核对合同金额。';return;
        }
        const record=linkAddonContract(records,addonId,contractId,baseId);
        if(baseId&&!addonMainContracts(records,latest).some((row:DataRecord)=>text(row,'id')===baseId)){
          this.linkBaseId='';
          this.error='所选主合同已经变更，请重新选择。';return;
        }
        await app.client.save(app.snapshot.revision,record);
      }
      if(!this.active()||this.projectId!==projectId)return;
      this.sheet=false;this.current=addonId;this.message='已关联增补合同';
      try{await app.refresh();}catch(_){if(this.active()&&this.projectId===projectId)this.message='已关联增补合同，刷新后查看最新数据';}
    }catch(error){
      if(this.active()&&this.projectId===projectId){
        if((error as LedgerError).status===401)app.lock();
        else this.error=(error as Error).message;
      }
    }finally{if(this.alive)this.saving=false;}
  }
  private cash(value:number):string{return Number.isSafeInteger(value)?'¥ '+formatMoney(value):'待核对';}
  private contractAmount(key:string):string{
    const value=this.contractAmounts[key];
    return typeof value==='number'?this.cash(value):'待核对';
  }
  private amountFor(id:string,key:string):string{
    const item=this.summary(id);
    const value=item[key];
    return typeof value==='number'?this.cash(value):'待核对';
  }
  private inclusion(id:string):string{
    const row=recordArray(this.contractAmounts,'addons').find((item:DataRecord)=>text(item,'id')===id)||{};
    const source=text(row,'source');
    const label=addonInclusionLabel(source);
    if(!label)return '';
    if(source==='provisional'){
      const addon=this.addons().find((item:DataRecord)=>text(item,'id')===id)||{};
      if(!Number.isSafeInteger(addonQuoteCents(text(addon,'quotedAmount'))))return '增项报价待核对，暂未计入金额。';
    }
    if(['signed','provisional'].includes(source))return label+' '+this.cash(Number(row['cents']));
    if(source==='cancelled'&&Number(this.summary(id)['signedCents'])>0){
      return label+'。仍有关联的已签协议，请在合同中心核对其履约状态。';
    }
    return label;
  }

  @Builder
  breakdown(){
    Column({space:8}){
      Column({space:6}){
        Text(this.contractAmounts['provisionalCents']?'项目合同含税额（含暂估）':'项目合同含税额')
          .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Text(this.contractAmount('totalCents')).fontSize(21).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%').wordBreak(WordBreak.BREAK_ALL)
      }.alignItems(HorizontalAlign.Start).width('100%')
      LedgerInfoRow({label:'原项目',value:this.contractAmount('baseCents')})
      LedgerInfoRow({label:'已签客户增补',value:this.contractAmount('signedCents')})
      if(this.contractAmounts['provisionalCents']){
        LedgerInfoRow({label:'未签约增项 · 按报价暂计',value:this.contractAmount('provisionalCents')})
      }
      if(this.contractAmounts['pendingCents']){
        Text('待确认 '+this.contractAmount('pendingCents')+'，未计入。').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
      }
    }.width('100%').padding(16).borderRadius(16).backgroundColor($r('app.color.surface'))
  }

  @Builder
  metricTile(label:string,value:string) {
    Column({space:5}){
      Text(label).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%')
      Text(value).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        .width('100%').wordBreak(WordBreak.BREAK_ALL)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
  @Builder
  addonDetails(row:DataRecord){
    if(text(row,'note')){
      Text(text(row,'note')).fontSize(14).lineHeight(21).fontColor($r('app.color.text_primary')).width('100%')
    }
    if(this.summary(text(row,'id'))['hasQuote']===true){
      Text('增项报价 '+this.amountFor(text(row,'id'),'quotedCents')).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
    }else if(text(row,'quotedAmount')){
      Text('增项报价 '+this.cash(addonQuoteCents(text(row,'quotedAmount')))).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
    }
    if(this.inclusion(text(row,'id'))){
      Text(this.inclusion(text(row,'id'))).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
    }
    Column({space:10}){
      this.metricTile('已签客户增补',this.amountFor(text(row,'id'),'signedCents'))
      this.metricTile('客户净收',this.amountFor(text(row,'id'),'receivedCents'))
      this.metricTile('已入账成本',this.amountFor(text(row,'id'),'costCents'))
    }.width('100%').padding({top:4,bottom:6})
    Divider().color($r('app.color.contract_line'))
    if(this.contracts(text(row,'id')).length){
      ForEach(this.contracts(text(row,'id')),(contract:DataRecord)=>{
        LedgerMenuRow({title:text(contract,'name'),subtitle:[text(contract,'code'),text(contract,'status'),
          this.cash(addonQuoteCents(text(contract,'amount')))].filter((value:string)=>!!value).join(' · '),
          onChoose:()=>{this.onContract(text(row,'id'),text(contract,'id'));}})
      },(contract:DataRecord)=>text(contract,'id')+text(contract,'status'))
    }else{Text('尚未登记增补合同').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')}
    Button('新建增补合同').height(46).width('100%').backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
      .onClick(()=>{this.onContract(text(row,'id'),'');})
    Button('关联已有合同').height(44).width('100%').backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
      .enabled(!this.saving).onClick(()=>{this.openLink(text(row,'id'));})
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
        Row() {
          LedgerHeading({title:this.previous?'编辑增项':'新增项目增项'}).layoutWeight(1)
          PageGuide({ topic: 'projectAddon' })
        }.width('100%').padding({ right: 44 })
        if(this.error){Text(this.error).fontSize(14).fontColor($r('app.color.contract_danger')).width('100%')}
        FormField({label:'增项名称',value:text(this.form,'name'),placeholder:'例如 补拍一组采访',onValueChange:(value:string)=>{this.patch('name',value);}})
        FormDate({label:'客户提出日期',value:text(this.form,'requestedOn'),onPick:()=>{this.pick();}})
        Text('进展').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Select(ADDON_STATES.map((value:string):SelectOption=>({value:value}))).value(text(this.form,'status')).height(48).width('100%')
          .onSelect((index:number)=>{this.patch('status',ADDON_STATES[index]);}).margin({bottom:12})
        FormField({label:'增项报价 · 元（选填）',value:text(this.form,'quotedAmount'),inputType:InputType.NUMBER_DECIMAL,onValueChange:(value:string)=>{this.patch('quotedAmount',value);}})
        Text('进行中、已完成的增项按含税报价暂计，签约后按已签客户增补金额计算。待确认和已取消的增项不计入。')
          .fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
        FormNote({label:'新增范围与确认事项',value:text(this.form,'note'),onValueChange:(value:string)=>{this.patch('note',value);}})
        Button(this.saving?'正在保存…':'保存增项').height(48).width('100%').fontColor($r('app.color.contract_on_action'))
          .backgroundColor($r('app.color.contract_action')).enabled(!this.saving).onClick(()=>{this.save();})
      }.width('100%').padding({left:20,right:20,bottom:28}).alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').align(Alignment.Top)
  }
  @Builder
  contractPicker(){
    Scroll(){
      Column({space:14}){
        Row() {
          LedgerHeading({title:'从合同中心关联'}).layoutWeight(1)
          PageGuide({ topic: 'contracts' })
        }.width('100%').padding({ right: 44 })
        Text('选择本次增补对应的合同。合同原有金额全额归入本增项，保留原合同和已有流水。')
          .fontSize(14).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
        if(this.error){Text(this.error).fontSize(14).fontColor($r('app.color.contract_danger')).width('100%')}
        if(!this.linkCandidates().length){
          LedgerEmpty({title:'该项目暂无可关联的独立合同',subtitle:'已有子合同的主合同、已归属增项或已终止的合同，以及已用于其他增项流水的合同不能选用。'})
        }else{
          Text('选择已有增补合同').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
          Select(this.contractOptions(this.linkCandidates(),'选择同项目下的合同'))
            .value(this.linkContractId?this.contractTitle(this.selectedContract()):'选择同项目下的合同').height(48).width('100%').enabled(!this.saving)
            .onSelect((index:number)=>{this.linkContractId=text(this.linkCandidates()[index-1]||{},'id');this.linkBaseId='';this.error='';})
          if(this.linkContractId){
            Text(text(this.selectedContract(),'status')+' · 归入本增项 '+this.cash(addonQuoteCents(text(this.selectedContract(),'amount'))))
              .fontSize(14).lineHeight(21).fontColor($r('app.color.text_primary')).width('100%')
            if(this.mainContracts().length){
              Text('关联主合同（选填）').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
              Select(this.contractOptions(this.mainContracts(),'暂不指定主合同'))
                .value(this.linkBaseId?this.contractTitle(this.mainContracts().find((row:DataRecord)=>text(row,'id')===this.linkBaseId)||{}):'暂不指定主合同')
                .height(48).width('100%').enabled(!this.saving)
                .onSelect((index:number)=>{this.linkBaseId=text(this.mainContracts()[index-1]||{},'id');})
            }
            Button(this.saving?'正在关联…':'确认关联').height(48).width('100%')
              .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
              .enabled(!this.saving).onClick(()=>{this.saveLink();})
          }
        }
      }.width('100%').padding({left:20,right:20,bottom:28}).alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').align(Alignment.Top)
  }
  @Builder
  sheetContent(){
    if(this.linking){this.contractPicker()}
    else{this.editor()}
  }
  build(){
    Column({space:10}){
      Row({space:8}){
        Text('项目增项').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button('新增增项').height(44).fontSize(14).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.edit();})
      }.width('100%')
      if(this.message){Text(this.message).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')}
      if(!this.addons().length){LedgerEmpty({title:'暂无增项',subtitle:'客户追加拍摄或交付内容时，可在这里跟进范围、费用和增补合同。'})}
      if(this.addons().length&&typeof this.contractAmounts['totalCents']==='number'){this.breakdown()}
      ForEach(this.addons(),(row:DataRecord)=>{
        Column(){
          Button(){
            Row({space:10}){
              Column({space:4}){
                Text(text(row,'name')).fontSize(17).lineHeight(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%').textAlign(TextAlign.Start)
                Text(text(row,'requestedOn')+' · '+this.contracts(text(row,'id')).length+' 份增补合同').fontSize(12).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
              }.layoutWeight(1)
              LedgerStatus({label:text(row,'status')})
              SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no').rotate({angle:this.current===text(row,'id')?90:0})
            }.width('100%')
          }.type(ButtonType.Normal).padding(16).width('100%').backgroundColor(Color.Transparent)
            .onClick(()=>{this.current=this.current===text(row,'id')?'':text(row,'id');})
          if(this.current===text(row,'id')){Column({space:10}){this.addonDetails(row)}.width('100%').padding({left:16,right:16,bottom:8})}
        }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface'))
      },(row:DataRecord)=>text(row,'id')+':'+JSON.stringify(row))
    }.width('100%').alignItems(HorizontalAlign.Start)
      .bindSheet($$this.sheet,this.sheetContent,{height:SheetSize.LARGE,showClose:true,backgroundColor:$r('app.color.canvas'),onWillDismiss:(action:DismissSheetAction)=>{this.exitSheet(action);}})
  }
}
