@Entry
@Component
struct QuickEntryCard {
  build() {
    Column({ space: 12 }) {
      Row() {
        Image($r('app.media.app_icon')).width(30).height(30).borderRadius(9)
        Text($r('app.string.app_name')).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).margin({ left: 10 })
        Blank()
        SymbolGlyph($r('sys.symbol.plus')).fontSize(22).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
      }.width('100%')
      Text('刚发生的一笔，现在记下来。').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      Row() {
        Text('进入记账').fontSize(13).fontColor($r('app.color.accent'))
        Blank()
        Text('金额仅在应用内可见').fontSize(10).fontColor($r('app.color.text_secondary'))
      }.width('100%')
    }.padding(18).width('100%').height('100%').justifyContent(FlexAlign.SpaceBetween)
    .backgroundColor($r('app.color.canvas')).borderRadius(20)
    .onClick(() => { postCardAction(this, { action: 'router', abilityName: 'EntryAbility', params: { action: 'quickEntry' } }); })
  }
}
