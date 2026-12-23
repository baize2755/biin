// Contract-only form components: reactive inputs, comfortable spacing and native feedback.
@Component
export struct ContractField {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop placeholder: string = '请输入';
  @Prop hint: string = '';
  @Prop error: string = '';
  @Prop required: boolean = false;
  @Prop readOnly: boolean = false;
  @Prop inputType: InputType = InputType.Normal;
  @State focused: boolean = false;
  onValueChange: (value: string) => void = (_value: string): void => {};
  build() {
    Column({space:8}) {
      Row({space:4}) {
        Text(this.label).fontSize(14).fontColor($r('app.color.text_secondary'))
        if (this.required) { Text('*').fontSize(13).fontColor($r('app.color.contract_danger')) }
      }.width('100%')
      if (this.readOnly) {
        Text(this.value || '保存后自动分配').fontSize(16).lineHeight(24).fontColor($r('app.color.text_secondary')).width('100%').padding({top:14,bottom:14,left:14,right:14}).backgroundColor($r('app.color.input_surface')).borderRadius(12).copyOption(CopyOptions.LocalDevice)
      } else {
        TextInput({text:this.value,placeholder:this.placeholder}).height(52).fontSize(16).type(this.inputType)
          .fontColor($r('app.color.text_primary')).placeholderColor($r('app.color.text_secondary')).backgroundColor($r('app.color.input_surface')).borderRadius(12)
          .border({width:this.focused || !!this.error ? 1.5 : 0,color:this.error ? $r('app.color.contract_danger') : $r('app.color.accent')})
          .accessibilityText(this.label).onChange((value:string)=>{this.onValueChange(value);}).onFocus(()=>{this.focused=true;}).onBlur(()=>{this.focused=false;})
      }
      if (this.error || this.hint) { Text(this.error || this.hint).fontSize(12).lineHeight(19).fontColor(this.error ? $r('app.color.contract_danger') : $r('app.color.text_secondary')).width('100%') }
    }.width('100%').alignItems(HorizontalAlign.Start).margin({bottom:20})
  }
}

@Component
export struct ContractNote {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop placeholder: string = '选填';
  onValueChange: (value: string) => void = (_value: string): void => {};
  build() {
    Column({space:8}) {
      Text(this.label).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      TextArea({text:this.value,placeholder:this.placeholder}).height(112).fontSize(16).maxLength(4000).fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface')).borderRadius(12).accessibilityText(this.label).onChange((value:string)=>{this.onValueChange(value);})
    }.width('100%').margin({bottom:20})
  }
}

@Component
export struct ContractHeading {
  @Prop title: string = '';
  @Prop subtitle: string = '';
  build() {
    Column({space:6}) {
      Text(this.title).fontSize(19).fontWeight(FontWeight.Medium).lineHeight(28).fontColor($r('app.color.text_primary')).width('100%')
      if (this.subtitle) { Text(this.subtitle).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%') }
    }.width('100%').alignItems(HorizontalAlign.Start).margin({top:12,bottom:16})
  }
}

@Component
export struct ContractInfo {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop prominent: boolean = false;
  build() {
    Column({space:7}) {
      Text(this.label).fontSize(13).fontColor($r('app.color.text_secondary'))
      Text(this.value || '—').fontSize(this.prominent ? 28 : 19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).lineHeight(this.prominent ? 36 : 27).maxLines(2)
    }.alignItems(HorizontalAlign.Start).width('100%')
  }
}

@Component
export struct ContractPicker {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop error: string = '';
  onChoose: () => void = (): void => {};
  build() {
    Column({space:8}) {
      Text(this.label).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      Button() {
        Row({space:10}) {
          Text(this.value || '请选择').fontSize(16).lineHeight(24).fontColor(this.value ? $r('app.color.text_primary') : $r('app.color.text_secondary')).layoutWeight(1).textAlign(TextAlign.Start).maxLines(2)
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
      }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:52}).padding(14).borderRadius(12).backgroundColor($r('app.color.input_surface')).accessibilityText(this.label+'，'+(this.value || '请选择')).onClick(()=>{this.onChoose();})
      if (this.error) {Text(this.error).fontSize(12).fontColor($r('app.color.contract_danger')).width('100%')}
    }.width('100%').margin({bottom:20})
  }
}
