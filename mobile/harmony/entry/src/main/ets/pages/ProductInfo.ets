import { bundleManager } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { LaunchMark } from '../components/LaunchMark';
import { LedgerBackButton, LedgerMenuRow } from '../components/LedgerUI';
import { PageGuide } from '../components/PageGuide';
import { DEVELOPER_NAME, PRIVACY_EMAIL, PRIVACY_REVISION, PRODUCT_SUMMARY, PolicySection,
  PRIVACY_SECTIONS } from '../core/ProductPrivacy';

interface ProductRoute {
  privacy?: boolean;
}

@Entry
@Component
struct ProductInfo {
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private privacy: boolean = false;
  @State private version: string = '';
  @State private bundle: string = '';
  private chromeScroll: Scroller = new Scroller();

  aboutToAppear(): void {
    this.privacy = (this.getUIContext().getRouter().getParams() as ProductRoute)?.privacy === true;
    try {
      const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
      this.version = info.versionName;
      this.bundle = info.name;
    } catch (_) {
      // The public identity and policy remain readable even if the system cannot return package metadata.
      this.version = '';
      this.bundle = '';
    }
  }

  private async copyEmail(): Promise<void> {
    let message = '已复制隐私联系邮箱';
    try {
      await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, PRIVACY_EMAIL));
    } catch (_) {
      message = '复制失败，请长按邮箱地址复制';
    }
    try { this.getUIContext().getPromptAction().showToast({ message: message }); } catch (_) {}
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.getUIContext().getRouter().back(); } })
      Text(this.privacy ? '隐私政策' : '关于柏应').layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, signIn: true, topic: 'privacy' })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  @Builder
  contactRow() {
    Row({ space: 10 }) {
      Column({ space: 4 }) {
        Text('隐私联系邮箱').fontSize(14).fontColor($r('app.color.text_secondary'))
        Text(PRIVACY_EMAIL).fontSize(16).fontColor($r('app.color.text_primary'))
          .copyOption(CopyOptions.LocalDevice).wordBreak(WordBreak.BREAK_ALL)
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Button('复制').constraintSize({ minHeight: 44, minWidth: 68 }).fontSize(15)
        .backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
        .accessibilityText('复制隐私联系邮箱').onClick(() => { this.copyEmail(); })
    }.width('100%')
  }

  @Builder
  identity() {
    Column({ space: 18 }) {
      Row({ space: 16 }) {
        LaunchMark({ edgeVp: 56, motionEnabled: false })
        Column({ space: 4 }) {
          Text(this.privacy ? '柏应隐私政策' : $r('app.string.app_name'))
            .fontSize(24).fontWeight(FontWeight.Bold).fontColor($r('app.color.text_primary'))
          Text(this.privacy ? '鸿蒙版 · ' + PRIVACY_REVISION : (this.version ? '鸿蒙版 ' + this.version : '鸿蒙版'))
            .fontSize(14).fontColor($r('app.color.text_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      }.width('100%')
      Column({ space: 5 }) {
        Text('开发者与运营方').fontSize(14).fontColor($r('app.color.text_secondary'))
        Text(DEVELOPER_NAME).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          .copyOption(CopyOptions.LocalDevice)
        if (!this.privacy && this.bundle) {
          Text(this.bundle).fontSize(14).fontColor($r('app.color.text_secondary')).copyOption(CopyOptions.LocalDevice)
        }
      }.width('100%').alignItems(HorizontalAlign.Start)
      Divider().color($r('app.color.contract_line'))
      this.contactRow()
    }.width('100%').padding(20).borderRadius(22)
      .linearGradient({ angle: 145, colors: [[$r('app.color.surface'), 0.35], [$r('app.color.home_lilac'), 1]] })
  }

  @Builder
  privacyPolicy() {
    Column({ space: 24 }) {
      ForEach(PRIVACY_SECTIONS, (section: PolicySection, index: number) => {
        Column({ space: 12 }) {
          Text((index + 1) + '  ' + section.title).fontSize(18).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.accent')).width('100%')
          ForEach(section.paragraphs, (paragraph: string) => {
            Text(paragraph).fontSize(16).lineHeight(27).fontColor($r('app.color.text_primary'))
              .width('100%').copyOption(CopyOptions.LocalDevice)
          }, (paragraph: string) => paragraph)
        }.width('100%')
      }, (section: PolicySection) => section.title)
      Divider().color($r('app.color.contract_line'))
      this.contactRow()
    }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface'))
  }

  build() {
    Column() {
      HdsNavigation() {
        Scroll(this.chromeScroll) {
          Column({ space: 16 }) {
            this.identity()
            if (this.privacy) {
              this.privacyPolicy()
            } else {
              Column() {
                Text(PRODUCT_SUMMARY).fontSize(16).lineHeight(27).fontColor($r('app.color.text_primary'))
                  .width('100%').padding(18)
                Divider().color($r('app.color.contract_line'))
                LedgerMenuRow({ title: '隐私政策', subtitle: PRIVACY_REVISION, leadingIcon: $r('sys.symbol.checkmark_shield'),
                  onChoose: () => {
                    this.getUIContext().getRouter().pushUrl({ url: 'pages/ProductInfo', params: { privacy: true } });
                  } })
              }.width('100%').borderRadius(20).clip(true).backgroundColor($r('app.color.surface'))
            }
          }.width('100%').constraintSize({ maxWidth: 740 })
            .padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 12, bottom: this.safeBottom + 28 })
        }.height('100%').width('100%').align(Alignment.Top)
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.chromeScroll])
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
  }
}
