// Reactive component inputs are deliberate: multi-argument @Builder parameters
// are value snapshots and cannot display asynchronous or picker updates.
@Component
export struct FormField {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop placeholder: string = '';
  @Prop readOnly: boolean = false;
  @Prop inputType: InputType = InputType.Normal;
  @State focused: boolean = false;
  onValueChange: (value: string) => void = (_value: string): void => {};

  build() {
    Column({ space: 8 }) {
      Text(this.label).fontSize(14).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
      if (this.readOnly) {
        Text(this.value || '保存后自动生成').fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary'))
          .width('100%').constraintSize({ minHeight: 52 }).padding(16)
          .backgroundColor($r('app.color.input_surface')).borderRadius(12)
          .copyOption(CopyOptions.LocalDevice).accessibilityText(this.label + '，' + this.value + '，只读')
      } else {
        TextInput({ text: this.value, placeholder: this.placeholder }).height(52).borderRadius(12).type(this.inputType)
          .fontColor($r('app.color.text_primary')).placeholderColor($r('app.color.text_secondary')).border({width:this.focused ? 1.5 : 0,color:$r('app.color.accent')}).onFocus(()=>{this.focused=true;}).onBlur(()=>{this.focused=false;}).accessibilityText(this.label)
          .backgroundColor($r('app.color.input_surface')).fontSize(16)
          .onChange((value: string) => { this.onValueChange(value); })
      }
    }.width('100%').alignItems(HorizontalAlign.Start).margin({ bottom: 20 })
  }
}

@Component
export struct FormNote {
  @Prop maxLength: number = 4000;
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop placeholder: string = '选填，可记录合作说明和注意事项';
  onValueChange: (value: string) => void = (_value: string): void => {};
  build() {
    Column({ space: 8 }) {
      Text(this.label).fontSize(14).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
      TextArea({ text: this.value, placeholder: this.placeholder }).height(112).maxLength(this.maxLength)
        .fontSize(16).fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface')).borderRadius(12).accessibilityText(this.label)
        .onChange((value: string) => { this.onValueChange(value); })
    }.width('100%').margin({ bottom: 20 })
  }
}

@Component
export struct FormDate {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop monthOnly: boolean = false;
  @Prop optional: boolean = false;
  onPick: () => void = (): void => {};
  onClear: () => void = (): void => {};
  build() {
    Column({ space: 8 }) {
      Text(this.label).fontSize(14).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
      Button({ type: ButtonType.Normal }) {
        Row({ space: 12 }) {
          SymbolGlyph($r('sys.symbol.calendar')).fontSize(20).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          Text(this.value || (this.monthOnly ? '全部月份' : '请选择日期')).fontSize(16).lineHeight(24)
            .fontColor(this.value ? $r('app.color.text_primary') : $r('app.color.text_secondary'))
            .layoutWeight(1).textAlign(TextAlign.Start)
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
      }.width('100%').constraintSize({ minHeight: 52 }).padding({ left: 16, right: 16, top: 14, bottom: 14 })
        .backgroundColor($r('app.color.input_surface')).borderRadius(12).onClick(() => { this.onPick(); })
        .accessibilityText(this.label + '，' + (this.value || '未选择') + '，打开日期选择器')
      if (this.optional && this.value) {
        Button(this.monthOnly ? '查看全部月份' : '清除日期').constraintSize({ minHeight: 44 }).fontSize(13)
          .backgroundColor(Color.Transparent).fontColor($r('app.color.text_secondary'))
          .onClick(() => { this.onClear(); })
      }
    }.width('100%').alignItems(HorizontalAlign.Start).margin({ bottom: 20 })
  }
}

@Component
export struct SummaryCard {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop note: string = '';
  @Prop compact: boolean = false;
  build() {
    Column({ space: 10 }) {
      Text(this.label).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).maxLines(2)
      Text(this.value).fontSize(this.compact ? 24 : 28).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        .width('100%').wordBreak(WordBreak.BREAK_ALL)
      Text(this.note).fontSize(12).lineHeight(18).fontColor($r('app.color.text_secondary')).maxLines(2)
    }.alignItems(HorizontalAlign.Start).padding(20).width(this.compact ? '100%' : '48%')
      .backgroundColor($r('app.color.surface')).borderRadius(20)
  }
}


@Component
export struct FormHint {
  @Prop value: string = '';
  build() {
    Text(this.value).fontSize(12).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%').margin({ bottom:16 })
  }
}

@Component
export struct FormHeading {
  @Prop value: string = '';
  build() {
    Text(this.value).fontSize(20).lineHeight(31).fontWeight(FontWeight.Medium).width('100%').margin({ top:12,bottom:20 })
  }
}
