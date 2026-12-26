import { AttachmentThumbnail } from './AttachmentThumbnail';
import { util } from '@kit.ArkTS';
import { LengthMetrics } from '@kit.ArkUI';
import { appController as app } from '../services/AppController';
import { DataRecord,text,formatMoney,LedgerError } from '../core/LedgerCore';
import { recordArray } from '../core/ContractForms';
import { businessTitle } from '../core/LedgerStatus';
import { LedgerHeading,LedgerMenuRow,LedgerEmpty,LedgerStatus } from './LedgerUI';

@Component
export struct BusinessWorkspace {
  @Prop @Watch('reset') projectId:string='';
  @StorageLink('dataEpoch') @Watch('changed') epoch:number=0;
  @StorageLink('locked') @Watch('changed') locked:boolean=true;
  @State rows:DataRecord[]=[];
  @State group:DataRecord={};
  @State candidates:DataRecord[]=[];
  @State q:string='';
  @State total:number=0;
  @State busy:boolean=false;
  @State saving:boolean=false;
  @State error:string='';
  @State more:boolean=false;
  @State choice:string='';
  @State actionType:string='';
  private alive:boolean=false;
  private generation:number=0;
  private timer:number=-1;
  private revision:number=-1;
  onEntry:(group:DataRecord,type:string)=>void=(_g:DataRecord,_t:string):void=>{};
  onRecord:(id:string)=>void=(_id:string):void=>{};
  onBill:(id:string)=>void=(_id:string):void=>{};
  private eventFiles(event: DataRecord): DataRecord[] {
    const row = app.snapshot.records.find((item: DataRecord) =>
      text(item, 'kind') === 'entry' && text(item, 'id') === text(event, 'id'));
    return row ? recordArray(row, 'attachments') : [];
  }
  aboutToAppear():void{this.alive=true;this.read();}
  aboutToDisappear():void{this.alive=false;this.generation++;if(this.timer>=0)clearTimeout(this.timer);}
  private reset():void{this.group={};this.q='';this.rows=[];this.total=0;this.read();}
  private changed():void{if(this.locked){this.generation++;this.rows=[];this.group={};this.candidates=[];this.q='';this.error='';this.total=0;return;}this.read(text(this.group,'id'));}
  private search(value:string):void{
    this.q=value;this.generation++;this.group={};this.rows=[];this.total=0;
    if(this.timer>=0)clearTimeout(this.timer);
    this.timer=setTimeout(()=>{this.read();},240);
  }
  private async read(id:string='',append:boolean=false):Promise<void>{
    if(!this.alive||this.locked||!app.scope)return;
    const ticket=++this.generation,scope=app.scope;this.busy=true;this.error='';
    const query=id?'id='+encodeURIComponent(id):'project='+encodeURIComponent(this.projectId)+'&q='+encodeURIComponent(this.q)+'&offset='+(append?this.rows.length:0);
    try{
      const reply=await app.client.business(query);
      if(ticket!==this.generation||!this.alive||this.locked||scope!==app.scope)return;
      if(id){
        this.group=reply['group'] as DataRecord;this.candidates=recordArray(reply,'candidates');
        this.choice='';this.actionType='';this.more=false;
      }else{
        if(append&&this.revision!==Number(reply['revision'])){await this.read();return;}
        this.group={};this.rows=append?this.rows.concat(recordArray(reply,'rows')):recordArray(reply,'rows');this.total=Number(reply['total']);
      }
      this.revision=Number(reply['revision']);
    }catch(err){if(ticket===this.generation&&this.alive){if((err as LedgerError).status===401)app.lock();else this.error=(err as LedgerError).status===404?'请刷新业务列表，并确认云端已升级到 2.1.0':(err as Error).message;}}
    finally{if(ticket===this.generation)this.busy=false;}
  }
  private async assign(id:string,remove:boolean=false):Promise<void>{
    if(this.saving||this.busy||this.locked)return;
    const root=text(this.group,'id'),scope=app.scope;
    this.saving=true;
    try{
      const answer=await this.getUIContext().getPromptAction().showDialog({title:remove?'解除这条流水的关联？':'将这条流水归入当前业务？',message:'原始流水及入账金额保留。',buttons:[{text:'取消',color:$r('app.color.text_secondary')},{text:'确认',color:$r('app.color.accent')}]});
      if(answer.index!==1||!this.alive||this.locked||scope!==app.scope)return;
      if(remove)await app.client.remove(this.revision,{'id':id,'kind':'businessLink'},'解除业务归集');
      else await app.client.businessLink(this.revision,{'id':util.generateRandomUUID(),'kind':'businessLink','rootId':root,'entryId':id});
      if(this.alive&&!this.locked&&scope===app.scope){await app.refresh();await this.read(root);}
    }catch(error){if(this.alive&&!this.locked&&scope===app.scope){await this.read(root);this.error=(error as Error).message;}}
    finally{if(this.alive)this.saving=false;}
  }
  private actionOptions():SelectOption[]{return recordArray(this.group,'actions').map((a:DataRecord):SelectOption=>({value:text(a,'label')}));}
  private pickOptions():SelectOption[]{return this.candidates.map((r:DataRecord):SelectOption=>({value:text(r,'latest')+' · '+text(r,'title')+' · '+text(r,'amountText')+' · '+text(r,'code')}));}
  private actionLabel(type:string):string{const a=recordArray(this.group,'actions').find((r:DataRecord)=>text(r,'type')===type);return a?text(a,'label'):'';}
  private candidateLabel():string{const r=this.candidates.find((v:DataRecord)=>text(v,'id')===this.choice);return r?text(r,'title')+' · '+text(r,'amountText'):'选择已有流水';}
  private caseMetadata(row:DataRecord):string{
    return [text(row,'projectName'),text(row,'addonName'),text(row,'family')==='bill'?'':text(row,'contactName'),text(row,'latest')]
      .filter((value:string)=>!!value).join(' · ');
  }
  @Builder
  detail(){
    Button('返回业务清单').height(44).backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).onClick(()=>{this.read();})
    LedgerHeading({title:businessTitle(text(this.group,'title')),subtitle:[text(this.group,'projectName'),text(this.group,'addonName'),text(this.group,'contactName')].filter((s:string)=>!!s).join(' · ')})
    Flex({wrap:FlexWrap.Wrap,space:{main:LengthMetrics.vp(6),cross:LengthMetrics.vp(6)}}){
      LedgerStatus({label:text(this.group,'state')})
      LedgerStatus({label:text(this.group,'invoiceStatus')})
    }.width('100%')
    Column({space:10}){
      ForEach(recordArray(this.group,'measures'),(m:DataRecord)=>{
        Row(){Text(text(m,'label')).layoutWeight(1).fontSize(14).fontColor($r('app.color.text_secondary'));Text(text(m,'text')).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))}.width('100%')
      },(m:DataRecord)=>text(m,'label'))
      if(text(this.group,'family')==='bill'){Button('查看项目报销单').width('100%').height(46).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.onBill(text(this.group,'id'));})}
      else if(text(this.group,'next')){Button(this.actionLabel(text(this.group,'next'))).width('100%').height(46).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(()=>{this.onEntry(this.group,text(this.group,'next'));})}
    }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(18)
    if (recordArray(this.group,'advanceBills').length) {
      LedgerHeading({title:'关联报销单'})
      ForEach(recordArray(this.group,'advanceBills'),(bill:DataRecord)=>{
        LedgerMenuRow({title:'项目报销单',subtitle:text(bill,'code'),value:text(bill,'amountText'),onChoose:()=>{this.onBill(text(bill,'id'));}})
      },(bill:DataRecord)=>text(bill,'id'))
    }
    LedgerHeading({title:'业务记录',subtitle:recordArray(this.group,'events').length+' 条原始流水'})
    ForEach(recordArray(this.group,'events'),(e:DataRecord)=>{
      LedgerMenuRow({title:text(e,'title'),subtitle:text(e,'date')+' · '+text(e,'doc'),value:'¥ '+formatMoney(Number(e['amount'])),onChoose:()=>{this.onRecord(text(e,'id'));}})
      ForEach(this.eventFiles(e), (file: DataRecord) => {
        AttachmentThumbnail({fileId:text(file,'id'),fileName:text(file,'name')})
          .onClick(() => { this.onRecord(text(e, 'id')); })
      }, (file: DataRecord) => text(file, 'id'))
      if(this.more&&text(e,'linkId')){Button('解除此条关联').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.assign(text(e,'linkId'),true);})}
    },(e:DataRecord)=>text(e,'id'))
    if(recordArray(this.group,'actions').length){
      Button(this.more?'收起操作':'登记或关联流水').height(46).width('100%').fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface')).onClick(()=>{this.more=!this.more;})
      if(this.more){
        LedgerHeading({title:'新增业务环节'})
        Select(this.actionOptions()).value(this.actionLabel(this.actionType)||'选择实际发生的事项').height(48).width('100%').onSelect((i:number)=>{this.actionType=text(recordArray(this.group,'actions')[i],'type');})
        Button('开始登记').height(44).enabled(!!this.actionType).onClick(()=>{this.onEntry(this.group,this.actionType);})
        LedgerHeading({title:'关联已有流水',subtitle:'可选择同项目、同往来方和同方向的独立流水。'})
        if(this.candidates.length){
          Select(this.pickOptions()).value(this.candidateLabel()).width('100%').height(48).onSelect((i:number)=>{this.choice=text(this.candidates[i],'id');})
          Button('确认关联').height(44).enabled(!!this.choice).onClick(()=>{this.assign(this.choice);})
        }else{Text('没有符合条件的独立流水').fontSize(14).fontColor($r('app.color.text_secondary'))}
      }
    }
  }
  build(){Column({space:8}){
    if(this.error){Text(this.error).width('100%').fontSize(14).fontColor($r('app.color.warning_text'));Button('刷新清单').onClick(()=>{this.read();})}
    if(text(this.group,'id')){this.detail()}else{
      Search({value:this.q,placeholder:'搜索业务、项目或票号'}).height(46).onChange((value:string)=>{this.search(value);})
      Text(this.busy?'正在读取业务…':this.total+' 笔业务 · 跨月跟踪').width('100%').fontSize(13).fontColor($r('app.color.text_secondary'))
      ForEach(this.rows,(r:DataRecord)=>{
        Button(){
          Column({space:8}){
            Row({space:8}){
              Text(businessTitle(text(r,'title'))).layoutWeight(1).fontSize(16).lineHeight(23).fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.text_primary')).textAlign(TextAlign.Start).maxLines(2).textOverflow({overflow:TextOverflow.Ellipsis})
              Text(text(r,'amountText')).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
              SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
            }.width('100%')
            Text(this.caseMetadata(r)).fontSize(13).lineHeight(19).fontColor($r('app.color.text_secondary'))
              .width('100%').textAlign(TextAlign.Start).maxLines(2).textOverflow({overflow:TextOverflow.Ellipsis})
            Flex({wrap:FlexWrap.Wrap,space:{main:LengthMetrics.vp(6),cross:LengthMetrics.vp(6)}}){
              LedgerStatus({label:text(r,'state')})
              LedgerStatus({label:text(r,'invoiceStatus')})
            }.width('100%')
          }.width('100%').alignItems(HorizontalAlign.Start)
        }.type(ButtonType.Normal).width('100%').padding(16).borderRadius(16).backgroundColor($r('app.color.surface'))
          .onClick(()=>{this.read(text(r,'id'));})
      },(r:DataRecord)=>text(r,'id')+text(r,'state')+text(r,'amountText')+text(r,'title')+text(r,'invoiceStatus')+text(r,'latest'))
      if(!this.busy&&!this.rows.length&&!this.error){LedgerEmpty({title:'还没有匹配的业务'})}
      if(this.rows.length<this.total){Button('显示更多').height(44).enabled(!this.busy).onClick(()=>{this.read('',true);})}
    }
  }.width('100%').alignItems(HorizontalAlign.Start).enabled(!this.saving)}
}
