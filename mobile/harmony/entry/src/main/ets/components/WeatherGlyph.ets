// Small, native ArkUI scene. Only animate while the weather is on screen.
@Component
export struct WeatherGlyph {
  @Prop @Watch('syncMotion') active: boolean = false;
  @Prop @Watch('syncMotion') condition: string = '';
  @StorageLink('reducedMotion') @Watch('syncMotion') private reducedMotion: boolean = false;
  @State private phase: number = 0;
  private inView: boolean = false;
  private live: boolean = false;

  aboutToAppear(): void {
    this.live = true;
  }

  aboutToDisappear(): void {
    this.live = false;
  }

  private precipitation(): boolean {
    return ['rain', 'snow', 'storm'].includes(this.condition);
  }

  private syncMotion(): void {
    if (!this.live) {
      return;
    }
    const context = this.getUIContext();
    context.animateTo({ duration: 0 }, () => {
      this.phase = 0;
    });
    if (this.active && this.inView && !this.reducedMotion) {
      const falling = this.precipitation();
      context.animateTo({
        duration: falling ? (this.condition === 'snow' ? 2100 : 1300) : 2800,
        iterations: -1, playMode: falling ? PlayMode.Normal : PlayMode.Alternate,
        curve: falling ? Curve.Linear : Curve.EaseInOut
      }, () => {
        this.phase = 1;
      });
    }
  }

  @Builder
  cloud() {
    Stack() {
      Column().width(39).height(13).backgroundColor($r('app.color.home_shadow')).borderRadius(9).offset({ y: 4 })
      Circle().width(22).height(22).fill($r('app.color.home_cloud')).offset({ x: 1, y: -4 })
      Circle().width(15).height(15).fill($r('app.color.home_cloud')).offset({ x: -12, y: 1 })
      Circle().width(17).height(17).fill($r('app.color.home_cloud')).offset({ x: 11, y: 0 })
      Column().width(33).height(10).backgroundColor($r('app.color.home_cloud')).borderRadius(8).offset({ y: 3 })
    }.width(40).height(30)
      .offset({ x: this.precipitation() ? 0 : 3 + this.phase * 3, y: this.precipitation() ? -4 : 4 })
  }

  @Builder
  drops() {
    Stack() {
      ForEach([0, 1, 2, 3], (index: number) => {
        Stack() {
          Column().width(this.condition === 'snow' ? 3 : 2).height(this.condition === 'snow' ? 3 : 6)
            .borderRadius(2).backgroundColor($r('app.color.home_rain')).rotate({ angle: 18 })
            .offset({ x: (index - 1.5) * 8 - 3 * this.phase, y: index % 2 * 4 + 9 * this.phase - 6 })
          Column().width(this.condition === 'snow' ? 3 : 2).height(this.condition === 'snow' ? 3 : 6)
            .borderRadius(2).backgroundColor($r('app.color.home_rain')).rotate({ angle: 18 })
            .offset({ x: (index - 1.5) * 8 + 3 - 3 * this.phase, y: index % 2 * 4 + 9 * this.phase - 15 })
        }.width(38).height(14)
      }, (index: number) => String(index))
    }.width(38).height(14).clip(true).offset({ y: 12 })
  }

  build() {
    Stack() {
      if (this.condition === 'sun' || this.condition === 'cloudy' || !this.condition) {
        Stack() {
          Circle().width(37).height(37).fill($r('app.color.home_sun')).opacity(0.15)
            .scale({ x: 1 + this.phase * 0.14, y: 1 + this.phase * 0.14 })
          Column().width(27).height(27).borderRadius(14)
            .linearGradient({ angle: 155, colors: [[$r('app.color.home_glow'), 0], [$r('app.color.home_sun'), 0.8]] })
        }.width(42).height(42).offset({ x: this.condition === 'sun' ? 0 : -8, y: this.condition === 'sun' ? 0 : -5 })
      }
      if (this.precipitation()) {
        this.drops()
      }
      if (this.condition !== 'sun') {
        this.cloud()
      }
      if (this.condition === 'storm') {
        SymbolGlyph($r('sys.symbol.bolt_fill')).fontSize(16).fontColor([$r('app.color.home_sun')]).accessibilityLevel('no').offset({ y: 10 })
      } else if (this.condition === 'fog') {
        Column().width(33).height(3).borderRadius(2).backgroundColor($r('app.color.home_rain'))
          .offset({ x: -8 + this.phase * 6, y: 9 })
        Column().width(23).height(3).borderRadius(2).backgroundColor($r('app.color.home_shadow'))
          .offset({ x: 6 - this.phase * 3, y: 15 })
      }
    }.width(56).height(48).accessibilityLevel('no')
      .onVisibleAreaChange([0.01], (_visible: boolean, ratio: number) => {
        this.inView = ratio >= 0.01;
        this.syncMotion();
      })
  }
}
