import { common } from '@kit.AbilityKit';
import { router } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { pasteboard } from '@kit.BasicServicesKit';
import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { LedgerBackButton } from '../components/LedgerUI';
import { PageGuide } from '../components/PageGuide';

// Public tutorial only. Never initialize a WorkbenchSession or include the
// entered origin, account, password or login cookie in this page's URL.
const GUIDE = 'https://biin-setup.bzhome.site/';

@Entry
@Component
struct SetupGuide {
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @StorageLink('appVisible') visible: boolean = true;
  @State failed: boolean = false;
  @State progress: number = 0;
  private controller: webview.WebviewController = new webview.WebviewController();

  private tip(message: string): void {
    try { this.getUIContext().getPromptAction().showToast({ message: message }); } catch (_) {}
  }

  private async copyAddress(): Promise<void> {
    try {
      await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, GUIDE));
      this.tip('已复制部署教程网址');
    } catch (_) { this.tip('复制失败，请长按教程网址复制'); }
  }

  private async browse(): Promise<void> {
    try {
      const host = this.getUIContext().getHostContext() as common.UIAbilityContext;
      await host.startAbility({ action: 'ohos.want.action.viewData', entities: ['entity.system.browsable'], uri: GUIDE });
    } catch (_) { this.tip('无法启动浏览器，请复制网址打开'); }
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ label: '返回登录', onBack: () => { router.back(); } })
      Text('自建部署教程').layoutWeight(1).maxLines(1).minFontSize(15).maxFontSize(20)
        .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, signIn: true })
    }.height(TITLE_BAR_HEIGHT).width('100%').padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          Text(GUIDE).width('100%').copyOption(CopyOptions.LocalDevice)
            .padding({ left: 20, right: 20, top: 6 }).fontSize(13).fontColor($r('app.color.text_secondary'))
          Text('公开教程。请勿在此输入服务器密码或密钥。').fontSize(13).lineHeight(20)
            .fontColor($r('app.color.text_secondary')).width('100%').padding({ left: 20, right: 20, top: 2, bottom: 10 })
          if (this.failed) {
            Column({ space: 16 }) {
              Text('暂时无法加载教程').fontSize(18).fontColor($r('app.color.text_primary'))
              Button('重新加载').height(46).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
                .onClick(() => { this.controller = new webview.WebviewController(); this.progress = 0; this.failed = false; })
            }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center)
          } else {
            if (this.progress < 100) {
              Progress({ value: this.progress, total: 100, type: ProgressType.Linear }).width('100%').color($r('app.color.accent'))
            }
            Web({ src: GUIDE, controller: this.controller, incognitoMode: true })
              .javaScriptAccess(true).domStorageAccess(false).fileAccess(false).mixedMode(MixedMode.None)
              .geolocationAccess(false).multiWindowAccess(false).allowWindowOpenMethod(false)
              .width('100%').layoutWeight(1).opacity(this.visible ? 1 : 0)
              .onLoadIntercept((event) => {
                if (!event) return true;
                const url = event.data.getRequestUrl();
                if (url === GUIDE || url.startsWith(GUIDE + '#')) return false;
                this.tip('如需访问外部网站，请在浏览器打开教程');
                return true;
              })
              .onProgressChange((event) => { if (event) this.progress = event.newProgress; })
              .onHttpErrorReceive((event) => { if (event?.request.isMainFrame()) this.failed = true; })
              .onErrorReceive((event) => { if (event?.request.isMainFrame()) this.failed = true; })
              .onRenderExited(() => { this.failed = true; })
              .onShowFileSelector(() => true)
          }
          Row({ space: 12 }) {
            Button('复制网址').layoutWeight(1).constraintSize({ minHeight: 46 }).fontSize(15)
              .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
              .onClick(() => { this.copyAddress(); })
            Button('浏览器打开').layoutWeight(1).constraintSize({ minHeight: 46 }).fontSize(15)
              .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
              .onClick(() => { this.browse(); })
          }.width('100%').padding({ top: 12, bottom: 12, left: 20, right: 20 })
        }.width('100%').height('100%')
      }.width('100%').height('100%').mode(NavigationMode.Stack).hideBackButton(true)
        .titleMode(HdsNavigationTitleMode.MINI).titleBar(harmonyTitleBar((): void => this.harmonyHeader(), true))
        .backgroundColor(Color.Transparent)
    }.width('100%').height('100%').padding({ left: this.safeLeft, right: this.safeRight, bottom: this.safeBottom })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.3]] })
  }
}
