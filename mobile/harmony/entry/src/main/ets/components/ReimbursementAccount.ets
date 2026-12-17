import { appController as app } from '../services/AppController';
import { DataRecord,text } from '../core/LedgerCore';
import { LedgerInfoRow } from './LedgerUI';

@Component
export struct ReimbursementAccount {
  @Prop @Watch('hide') targetId:string='';
  @Prop summary:DataRecord={};
  @Prop external:boolean=false;
  @StorageLink('locked') @Watch('hide') locked:boolean=true;
  @StorageLink('appVisible') @Watch('hide') visible:boolean=true;
  @State number:string='';
  @State message:string='';
  @State loading:boolean=false;
  private ticket:number=0;
  private timer:number=-1;
  aboutToDisappear():void{this.hide();}
  hide():void{this.ticket++;this.number='';this.message='';this.loading=false;if(this.timer>=0)clearTimeout(this.timer);this.timer=-1;}
  private async show():Promise<void>{
    if(this.loading||this.locked||!this.visible)return;
    const seq=++this.ticket,scope=app.scope;this.loading=true;
    const input:DataRecord={};input[this.external?'intakeId':'billId']=this.targetId;
    try{
      const reply=await app.client.reimbursementAccount(input);
      if(seq!==this.ticket||scope!==app.scope||this.locked||!this.visible)return;
      this.number=reply['account']?text(reply['account'] as DataRecord,'accountNumber'):'';
      if(!this.number)this.message='未提供收款账号';
      else this.timer=setTimeout(()=>{this.hide();},60000);
    }catch(error){if(seq===this.ticket)this.message=(error as Error).message;}
    finally{if(seq===this.ticket)this.loading=false;}
  }
  build(){Column(){
    Text('收款账户').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%').margin({bottom:12})
    if(this.summary['unavailable']===true){Text('收款资料暂时无法读取').fontSize(14).fontColor($r('app.color.text_secondary'))}
    else{
      LedgerInfoRow({label:text(this.summary,'bankName'),value:text(this.summary,'holderName')})
      Text(this.number||'•••• '+text(this.summary,'lastFour')).fontSize(17).fontColor($r('app.color.text_primary')).width('100%').copyOption(CopyOptions.LocalDevice)
      Button(this.number?'隐藏账号':this.loading?'正在读取':'查看完整账号').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{if(this.number)this.hide();else this.show();})
    }
    if(this.message){Text(this.message).fontSize(13).fontColor($r('app.color.warning_text'))}
  }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(18).backgroundColor($r('app.color.surface')).margin({bottom:12})}
}
