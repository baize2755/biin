import { window } from '@kit.ArkUI';

// Window avoid rectangles are physical pixels; ArkUI padding is vp.
// Background remains edge-to-edge. Only foreground content receives these insets.
export class WindowInsets {
  private main: window.Window | undefined = undefined;
  private avoidListening: boolean = false;
  private sizeListening: boolean = false;
  private avoidChanged = (event: window.AvoidAreaOptions): void => {
    if (event.type === window.AvoidAreaType.TYPE_SYSTEM || event.type === window.AvoidAreaType.TYPE_CUTOUT ||
      event.type === window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR) this.refresh(event);
  };
  private sizeChanged = (_size: window.Size): void => { this.refresh(); };

  attach(main: window.Window): void {
    this.dispose(); this.main = main;
    // Read before loading the first page: no frame with an unprotected title bar.
    this.refresh();
    try { main.on('avoidAreaChange', this.avoidChanged); this.avoidListening = true; } catch (_) {}
    try { main.on('windowSizeChange', this.sizeChanged); this.sizeListening = true; } catch (_) {}
  }
  refresh(event?: window.AvoidAreaOptions): void {
    const main = this.main;
    if (!main) return;
    try {
      const system = event && event.type === window.AvoidAreaType.TYPE_SYSTEM ? event.area : main.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
      let cutout: window.AvoidArea = system;
      try { cutout = event && event.type === window.AvoidAreaType.TYPE_CUTOUT ? event.area : main.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT); } catch (_) {}
      let navigation: window.AvoidArea | undefined = undefined;
      try { navigation = event && event.type === window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR ? event.area : main.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR); } catch (_) {}
      const ui = main.getUIContext();
      // Max, not sum: a notch and status bar commonly occupy the same space.
      AppStorage.setOrCreate('safeTop', ui.px2vp(Math.max(0, system.topRect.height, cutout.topRect.height)));
      AppStorage.setOrCreate('safeBottom', ui.px2vp(Math.max(0, system.bottomRect.height, cutout.bottomRect.height, navigation ? navigation.bottomRect.height : 0)));
      AppStorage.setOrCreate('safeLeft', ui.px2vp(Math.max(0, system.leftRect.width, cutout.leftRect.width, navigation ? navigation.leftRect.width : 0)));
      AppStorage.setOrCreate('safeRight', ui.px2vp(Math.max(0, system.rightRect.width, cutout.rightRect.width, navigation ? navigation.rightRect.width : 0)));
    } catch (_) { /* Retain the last known geometry during a window transition. */ }
  }
  dispose(): void {
    if (this.main) {
      try { if (this.avoidListening) this.main.off('avoidAreaChange', this.avoidChanged); } catch (_) {}
      try { if (this.sizeListening) this.main.off('windowSizeChange', this.sizeChanged); } catch (_) {}
    }
    this.main = undefined; this.avoidListening = false; this.sizeListening = false;
  }
}
