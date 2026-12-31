import { stageLabel } from '../core/Studio';

@Component
export struct PhaseChip {
  @Prop stage: string = '';
  @Prop label: string = '';
  onOpen: () => void = (): void => {};

  private ink(): Resource {
    if (this.stage === 'lost') return $r('app.color.contract_danger');
    if (this.stage === 'waiting') return $r('app.color.warning_text');
    if (this.stage === 'won') return $r('app.color.home_receipt');
    if (['paused', 'archived'].includes(this.stage)) return $r('app.color.text_secondary');
    if (['proposal', 'submitted'].includes(this.stage)) return $r('app.color.home_payment');
    return $r('app.color.accent');
  }

  private paper(): Resource {
    if (this.stage === 'lost') return $r('app.color.contract_danger_surface');
    if (this.stage === 'waiting') return $r('app.color.warning_surface');
    if (this.stage === 'won') return $r('app.color.home_receipt_surface');
    if (['paused', 'archived'].includes(this.stage)) return $r('app.color.input_surface');
    if (['proposal', 'submitted'].includes(this.stage)) return $r('app.color.home_payment_surface');
    return $r('app.color.accent_container');
  }

  build() {
    Button({ type: ButtonType.Normal }) {
      Text((this.label || stageLabel(this.stage)) + '  ›').fontWeight(FontWeight.Medium).fontSize(14)
        .fontColor(this.ink()).padding({ left: 11, right: 11, top: 6, bottom: 6 }).borderRadius(12)
        .backgroundColor(this.paper())
    }.constraintSize({ minHeight: 44 }).padding(0).backgroundColor(Color.Transparent)
      .accessibilityText((this.label || stageLabel(this.stage)) + '，查看推进时间线').onClick(this.onOpen)
  }
}
