// The system splash uses the same corner ratio on its independent, pixel-sized mark.
export const LAUNCH_EDGE_PX: number = 216;

@Component
export struct LaunchMark {
  @Prop edgeVp: number = 60;
  @Prop motionEnabled: boolean = false;
  @State private swept: boolean = false;

  build() {
    Stack() {
      Image($r('app.media.app_icon'))
        .width('100%').height('100%').objectFit(ImageFit.Contain)
      if (this.motionEnabled) {
        Stack() {
          Column() {}
            .width('100%').height('100%')
            .linearGradient({ angle: 112, colors: [
              ['#00FFFFFF', 0.27], ['#38FFFFFF', 0.5], ['#00FFFFFF', 0.73]
            ] })
            .translate({ x: this.swept ? this.edgeVp : -this.edgeVp })
            .animation({ duration: 460, curve: Curve.EaseInOut })
        }.width('100%').height('100%')
          .onVisibleAreaChange([0.01], (visible: boolean, ratio: number) => {
            if (visible && ratio > 0 && !this.swept) {
              this.swept = true;
            }
          })
      }
    }
    .width(this.edgeVp).height(this.edgeVp).borderRadius(this.edgeVp / 4).clip(true)
    .hitTestBehavior(HitTestMode.None).accessibilityLevel('no')
  }
}
