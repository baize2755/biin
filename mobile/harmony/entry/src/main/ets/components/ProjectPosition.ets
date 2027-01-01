import { PageGuide } from './PageGuide';
import { appController as app } from '../services/AppController';
import { DataRecord,text,formatMoney,LedgerError } from '../core/LedgerCore';
import { recordArray } from '../core/ContractForms';
import { LedgerHeading,LedgerMenuRow,LedgerEmpty,LedgerStatus,statusInk } from './LedgerUI';

@Component
export struct ProjectPosition {
  @Prop @Watch('load') projectId:string='';
  @StorageLink('dataEpoch') @Watch('load') epoch:number=0;
  @StorageLink('locked') @Watch('load') locked:boolean=true;
  @StorageLink('reducedMotion') reducedMotion:boolean=false;
  @State data:DataRecord={};
  @State focus:string='';
  @State sheetOpen:boolean=false;
  @State message:string='';
  @State loading:boolean=false;
  private live:boolean=false;
  private seq:number=0;
  private loadedId:string='';
  onSource:(row:DataRecord)=>void=(_row:DataRecord):void=>{};

  aboutToAppear():void{this.live=true;this.load();}
  aboutToDisappear():void{this.live=false;this.seq++;}
  private async load():Promise<void>{
    const ticket=++this.seq;
    const scope=app.scope;
    if(this.locked||this.loadedId!==this.projectId){this.data={};this.sheetOpen=false;this.focus='';}
    if(!this.live||this.locked||!scope||!this.projectId)return;
    this.loading=true;this.message='';
    try{
      const data=await app.client.projectPosition(this.projectId);
      if(this.live&&ticket===this.seq&&scope===app.scope&&!this.locked){this.loadedId=this.projectId;this.data=data;}
    }catch(error){
      if(this.live&&ticket===this.seq){
        if((error as LedgerError).status===401)app.lock();
        else this.message=(error as Error).message;
      }
    }finally{if(ticket===this.seq)this.loading=false;}
  }

  private metric(key:string):DataRecord{
    return recordArray(this.data,'metrics').find((row:DataRecord)=>text(row,'key')===key)||{};
  }
  private value(key:string):number{return Number(this.metric(key)['value'])||0;}
  private cash(value:number):string{return '¥ '+formatMoney(value);}
  private contract():DataRecord{return this.data['contractWait'] as DataRecord||{};}
  private budget():number{return Number(this.data['budget'])||0;}
  private budgetPercent():number{return this.budget()>0?Math.max(0,Math.round(this.value('cost')/this.budget()*100)):0;}
  private cashScale():number{return Math.max(1,Math.abs(this.value('received')),Math.abs(this.value('paid')));}
  private depositTarget():number{return Number(this.data['target'])||0;}
  private depositPercent():number{return this.depositTarget()>0?Math.round(Math.min(1,Math.max(0,Number(this.data['matched'])/this.depositTarget()))*100):0;}
  private late(key:string):boolean{
    const date=text(this.data,key);return !!date&&date<text(this.data,'asOf');
  }
  private showSources(key:string):void{this.focus=key;this.sheetOpen=true;}
  private sourceTitle():string{
    if(this.focus==='deposit')return '客户预付款';
    if(this.focus==='contract')return '已签合同待收';
    return text(this.metric(this.focus),'label');
  }
  private sources():string[]{
    if(this.focus==='deposit'){
      const ids=new Set<string>(this.data['depositSources'] as string[]||[]);
      recordArray(this.data,'targets').forEach((target:DataRecord)=>{
        (target['sources'] as string[]||[]).forEach((id:string)=>{ids.add(id);});
      });
      return Array.from(ids);
    }
    if(this.focus==='contract')return this.contract()['sources'] as string[]||[];
    return this.metric(this.focus)['sources'] as string[]||[];
  }
  private sourceRow(id:string):DataRecord{
    return app.snapshot.records.find((row:DataRecord)=>text(row,'id')===id)||{};
  }
  private sourceLabel(id:string):string{
    const row=this.sourceRow(id);
    return text(row,'memo')||text(row,'name')||text(row,'doc')||'账务记录';
  }
  private sourceMetadata(id:string):string{
    const row=this.sourceRow(id);
    return [text(row,'date')||text(row,'signDate')||text(row,'month')||text(row,'useDate'),
      text(row,'amount')?this.cash(Math.round(Number(row['amount'])*100)):''].filter((item:string)=>!!item).join(' · ');
  }
  private viewSource(id:string):void{
    const row=this.sourceRow(id);
    if(['entry','contract'].includes(text(row,'kind'))){this.sheetOpen=false;this.onSource(row);}
  }

  @Builder
  chartBar(key:string,label:string,tone:string) {
    Button(){
      Column({space:6}){
        Row({space:8}){
          Text(label).fontSize(13).fontColor($r('app.color.text_secondary')).layoutWeight(1).textAlign(TextAlign.Start)
          Text(this.cash(this.value(key))).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        }.width('100%')
        Progress({value:Math.abs(this.value(key)),total:this.cashScale(),type:ProgressType.Linear})
          .width('100%').style({strokeWidth:6,enableSmoothEffect:!this.reducedMotion})
          .backgroundColor($r('app.color.input_surface'))
          .color(tone==='danger'?$r('app.color.contract_danger'):tone==='success'?$r('app.color.accent'):$r('app.color.schedule_post'))
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:48}).padding(0).backgroundColor(Color.Transparent)
      .onClick(()=>{this.showSources(key);}).accessibilityText(label+' '+this.cash(this.value(key))+'，查看来源')
  }

  @Builder
  financeRow(key:string,label:string,amount:string,tone:string) {
    Button(){
      Row({space:8}){
        Text(label).fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1).textAlign(TextAlign.Start)
        Text(amount).fontSize(16).fontWeight(FontWeight.Medium)
          .fontColor(tone?statusInk(tone):$r('app.color.text_primary'))
        SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:44}).padding(0).backgroundColor(Color.Transparent)
      .onClick(()=>{this.showSources(key);}).accessibilityText(label+' '+amount+'，查看来源')
  }

  @Builder
  finances() {
    Column({space:12}){
      Text('收款与支出').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      this.chartBar('received',this.value('received')<0?'客户净流出':'客户净实收',this.value('received')<0?'danger':'success')
      this.chartBar('paid','实际已支出','blue')
      Divider().color($r('app.color.contract_line'))
      Column(){
        this.financeRow('ar','账面应收',this.cash(this.value('ar')),this.value('ar')>0?'danger':'')
        if(text(this.contract(),'text')){
          this.financeRow('contract','已签合同待收',text(this.contract(),'text'),'')
          if(this.contract()['unmatched']===true){
            Text('有客户款项待关联合同').fontSize(12).lineHeight(18).fontColor($r('app.color.warning_text')).width('100%')
          }
        }
      }.width('100%')
    }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(18)
  }

  @Builder
  deposits() {
    Button(){
      Column({space:9}){
        Row({space:8}){
          Text('客户预付款').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start)
          LedgerStatus({label:text(this.data,'status'),tone:this.late('depositDue')?'danger':''})
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(14).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
        Text('净到账 '+this.cash(Number(this.data['advance'])||0)+(this.depositTarget()>0?'  ·  目标 '+this.cash(this.depositTarget()):''))
          .fontSize(14).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%').textAlign(TextAlign.Start)
        if(this.depositTarget()>0){
          Progress({value:this.depositPercent(),total:100,type:ProgressType.Linear}).width('100%')
            .style({strokeWidth:6,enableSmoothEffect:!this.reducedMotion}).backgroundColor($r('app.color.input_surface')).color($r('app.color.accent'))
            .accessibilityText('预付款已匹配 '+this.depositPercent()+'%')
        }
        if(this.late('depositDue')){
          Text('待跟进 · '+text(this.data,'depositDue')).fontSize(13).fontColor($r('app.color.contract_danger')).width('100%').textAlign(TextAlign.Start)
        }
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').padding(16).borderRadius(18).backgroundColor($r('app.color.surface')).onClick(()=>{this.showSources('deposit');})
  }

  @Builder
  costs() {
    Column({space:12}){
      Text('成本与预算').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      if(this.budget()>0){
        Row({space:14}){
          Stack({alignContent:Alignment.Center}){
            Progress({value:this.budgetPercent(),total:100,type:ProgressType.Ring})
              .width(72).height(72).style({strokeWidth:7,enableSmoothEffect:!this.reducedMotion})
              .color(this.budgetPercent()>100?$r('app.color.contract_danger'):$r('app.color.accent'))
              .backgroundColor($r('app.color.input_surface'))
            Text(this.budgetPercent()+'%').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          }.width(72).height(72).accessibilityText('预算使用 '+this.budgetPercent()+'%')
          Column({space:6}){
            Text(text(this.data,'budgetLabel')).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%')
            Text(this.cash(this.budget())).fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
            Text((Number(this.data['available'])<0?'超预算 ':'剩余 ')+this.cash(Math.abs(Number(this.data['available'])))).fontSize(13)
              .fontColor(Number(this.data['available'])<0?$r('app.color.contract_danger'):$r('app.color.text_secondary')).width('100%')
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        }.width('100%').padding({top:2,bottom:3})
      }else{
        Text('尚未设置制作预算').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
      }
      Column(){
        this.financeRow('cost','已入账项目成本',this.cash(this.value('cost')),'')
        Divider().color($r('app.color.contract_line'))
        this.financeRow('ap','供应商待付',this.cash(this.value('ap')),this.value('ap')>0?'danger':'')
        this.financeRow('employee','员工待还垫付',this.cash(this.value('employee')),this.value('employee')>0?'danger':'')
      }.width('100%')
    }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(18)
  }

  @Builder
  progressRow(label:string,title:string,date:string,late:boolean) {
    Row({space:10}){
      Column({space:4}){
        Text(label).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%')
        Text(title).fontSize(15).lineHeight(21).fontColor($r('app.color.text_primary')).width('100%')
      }.layoutWeight(1)
      if(date){Text(date).fontSize(13).fontColor(late?$r('app.color.contract_danger'):$r('app.color.text_secondary'))}
    }.width('100%').padding({top:6,bottom:6})
  }

  @Builder
  sourceSheet(){
    Scroll(){
      Column({space:8}){
        Row() {
          LedgerHeading({ title: this.sourceTitle(), subtitle: '金额来源 · 截至 ' + text(this.data, 'asOf') }).layoutWeight(1)
          PageGuide({ topic: 'report' })
        }.width('100%').padding({ right: 44 })
        if(this.focus==='deposit'){
          ForEach(recordArray(this.data,'targets'),(row:DataRecord)=>{
            Column({space:6}){
              Text(text(row,'title')).fontSize(16).fontColor($r('app.color.text_primary')).width('100%')
              Text('已匹配 '+this.cash(Number(row['received'])||0)+' / '+(row['planned']==null?'待定':this.cash(Number(row['planned']))))
                .fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
            }.width('100%').padding(14).backgroundColor($r('app.color.input_surface')).borderRadius(12)
          },(row:DataRecord)=>text(row,'id'))
        }
        if(!this.sources().length){LedgerEmpty({title:'暂无对应入账记录'})}
        ForEach(this.sources(),(id:string)=>{
          if(['entry','contract'].includes(text(this.sourceRow(id),'kind'))){
            LedgerMenuRow({title:this.sourceLabel(id),subtitle:this.sourceMetadata(id),onChoose:()=>{this.viewSource(id);}})
          }else{
            Column({space:4}){
              Text(this.sourceLabel(id)).fontSize(15).fontColor($r('app.color.text_primary')).width('100%')
              Text(this.sourceMetadata(id)).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
            }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(12)
          }
        },(id:string)=>id)
      }.width('100%').padding({left:20,right:20,bottom:30}).alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').align(Alignment.Top)
  }

  build(){
    Column({space:12}){
      Row({ space: 10 }){
        Text('项目经营概况').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        if(this.data['asOf']){Text('截至 '+text(this.data,'asOf')).fontSize(12).fontColor($r('app.color.text_secondary'))}
      }.width('100%').margin({bottom:6})
      if(this.data['asOf']){
        this.finances()
        this.deposits()
        this.costs()
        Column({space:6}){
          Text('项目进度').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
          this.progressRow('制片排期',text(this.data,'task')||'暂无待进行排期',text(this.data,'taskDate'),false)
          Divider().color($r('app.color.contract_line'))
          this.progressRow('商务履约',text(this.data,'nextNode')||'暂无已定日期的待办',text(this.data,'dueDate'),this.late('dueDate'))
        }.width('100%').padding(16).borderRadius(18).backgroundColor($r('app.color.surface'))
      }
      if(this.message){
        Text(this.message).fontSize(14).fontColor($r('app.color.warning_text')).width('100%')
        Button('重新读取').height(44).onClick(()=>{this.load();})
      }else if(this.loading&&!this.data['asOf']){
        Row({space:9}){LoadingProgress().width(20).height(20);Text('正在读取项目数据').fontSize(14).fontColor($r('app.color.text_secondary'))}
      }
    }.width('100%').margin({bottom:18})
      .bindSheet($$this.sheetOpen,this.sourceSheet,{height:SheetSize.LARGE,showClose:true,backgroundColor:$r('app.color.canvas')})
  }
}
