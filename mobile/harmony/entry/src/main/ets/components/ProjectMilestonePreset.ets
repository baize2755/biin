
@Component
export struct LifeMilestonePreset {
  onChoose:(name:string)=>void=(_name:string):void=>{};
  build(){Select([{value:'选择常用履约节点'},{value:'客户预付款'},{value:'客户尾款'},{value:'供应商预付款'},{value:'供应商尾款'},{value:'交付验收'},{value:'开票'},{value:'自定义节点'}]).value('选择常用履约节点').height(52).width('100%').font({size:15}).onSelect((index:number,value:string)=>{if(index>0)this.onChoose(value);}).margin({top:12,bottom:16})}
}
