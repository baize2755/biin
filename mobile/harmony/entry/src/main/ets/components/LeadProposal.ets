@Component
export struct LeadProposal {
  @Prop label: string = '';
  @Prop value: string = '';
  @Prop applied: boolean = false;
  accept: () => void = (): void => {};

  build() {
    Row({ space: 14 }) {
      Column({ space: 3 }) {
        Text(this.label).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary'))
        Text(this.value).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary'))
          .copyOption(CopyOptions.LocalDevice)
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
      Button(this.applied ? '已填' : '采用', { buttonStyle: ButtonStyleMode.TEXTUAL })
        .fontSize(14).fontColor($r('app.color.accent')).constraintSize({ minHeight: 44, minWidth: 60 })
        .enabled(!this.applied).accessibilityText((this.applied ? '已填' : '采用') + this.label)
        .onClick(() => { this.accept(); })
    }.width('100%').padding({ top: 6, bottom: 6 }).alignItems(VerticalAlign.Top)
  }
}
