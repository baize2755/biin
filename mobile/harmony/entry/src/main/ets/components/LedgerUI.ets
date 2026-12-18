import { statusTone } from '../core/LedgerStatus';

@Component
export struct LedgerBackButton {
  @Prop label: string = '返回';
  @Prop tapEnabled: boolean = true;
  onBack: () => void = (): void => {};

  build() {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Image($r('app.media.contract_back')).width(22).height(22)
        .fillColor($r('app.color.text_primary')).accessibilityLevel('no')
    }.width(44).height(44).padding(0).borderRadius(14).backgroundColor(Color.Transparent)
      .enabled(this.tapEnabled).accessibilityText(this.label).onClick(() => { this.onBack(); })
  }
}

// Shared workspace components. Future modules follow docs/UI设计规范.md.
@Component
export struct LedgerHeading {
  @Prop title: string = '';
  @Prop subtitle: string = '';
  build() {Column({space:6}) {Text(this.title).fontSize(19).fontWeight(FontWeight.Medium).lineHeight(28).fontColor($r('app.color.text_primary')).width('100%');if(this.subtitle){Text(this.subtitle).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')}}.width('100%').alignItems(HorizontalAlign.Start).margin({top:12,bottom:16})}
}
@Component
export struct LedgerInfoRow {
  @Prop label: string = '';
  @Prop value: string = '';
  build(){Column({space:6}){Text(this.label).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%');Text(this.value || '未填写').fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary')).width('100%').copyOption(CopyOptions.LocalDevice)}.width('100%').alignItems(HorizontalAlign.Start).margin({bottom:18})}
}
@Component
export struct LedgerMenuRow {
  @Prop title: string = '';
  @Prop subtitle: string = '';
  @Prop value: string = '';
  leadingIcon?: Resource;
  onChoose: () => void = (): void => {};
  build() {
    Button() {
      Row({ space: 12 }) {
        if (this.leadingIcon) {
          Image(this.leadingIcon).width(22).height(22).accessibilityLevel('no')
        }
        Column({ space: 5 }) {
          Text(this.title).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary'))
            .width('100%').textAlign(TextAlign.Start)
          if (this.subtitle) {
            Text(this.subtitle).fontSize(12).lineHeight(20).fontColor($r('app.color.text_secondary'))
              .width('100%').textAlign(TextAlign.Start)
          }
        }.layoutWeight(1)
        if (this.value) {
          Text(this.value).fontSize(13).fontColor($r('app.color.text_secondary')).maxLines(1)
        }
        Image($r('app.media.contract_forward')).width(16).height(16)
      }.width('100%')
    }
    .type(ButtonType.Normal).width('100%').constraintSize({ minHeight: 72 }).padding(16)
    .backgroundColor($r('app.color.surface')).onClick(() => { this.onChoose() })
  }
}
@Component
export struct LedgerEmpty {
  @Prop title: string = '';
  @Prop subtitle: string = '';
  build(){Column({space:10}){Image($r('app.media.contract_document')).width(36).height(36).margin({bottom:6});Text(this.title).fontSize(19).fontColor($r('app.color.text_primary')).textAlign(TextAlign.Center);if(this.subtitle){Text(this.subtitle).fontSize(14).lineHeight(23).fontColor($r('app.color.text_secondary')).textAlign(TextAlign.Center)}}.width('100%').padding({top:44,bottom:44,left:20,right:20})}
}

@Component
export struct LedgerStatus {
  @Prop label: string = '';
  @Prop tone: string = '';

  build() {
    if (this.label) {
      Text(this.label)
        .fontSize(12).lineHeight(18).fontWeight(FontWeight.Medium)
        .fontColor(statusInk(this.tone || statusTone(this.label)))
        .backgroundColor(statusFill(this.tone || statusTone(this.label)))
        .padding({left:9,right:9,top:3,bottom:3})
        .borderRadius(8)
    }
  }
}

export function statusInk(tone:string):Resource {
  if(tone==='success')return $r('app.color.accent');
  if(tone==='danger')return $r('app.color.contract_danger');
  if(tone==='warning')return $r('app.color.warning_text');
  return $r('app.color.text_secondary');
}
export function statusFill(tone:string):Resource {
  if(tone==='success')return $r('app.color.contract_success_surface');
  if(tone==='danger')return $r('app.color.contract_danger_surface');
  if(tone==='warning')return $r('app.color.warning_surface');
  return $r('app.color.input_surface');
}
