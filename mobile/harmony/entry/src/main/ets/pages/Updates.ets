import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { bundleManager, common } from '@kit.AbilityKit';
import { appController as app } from '../services/AppController';
import { saveHarmonyRelease } from '../services/HarmonyUpdateFiles';
import { HARMONY_RELEASE_STATUS, HarmonyRelease, HarmonyReleaseStatus, isHarmonyVersion,
  readHarmonyReleaseStatus, sameHarmonyRelease } from '../core/HarmonyUpdates';
import { LedgerError } from '../core/LedgerCore';
import { LedgerBackButton, LedgerHeading, LedgerStatus } from '../components/LedgerUI';

@Entry
@Component
struct Updates {
  @StorageLink('locked') @Watch('lockChanged') private locked: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private installed: string = '';
  @State private latest: HarmonyRelease | undefined = undefined;
  @State private busy: boolean = false;
  @State private progress: string = '';
  @State private message: string = '';
  @State private failure: boolean = false;
  @State private connected: boolean = false;
  @State private trusted: boolean = false;
  @State private origin: string = '';
  @State private fingerprint: string = '';
  private shown: boolean = false;
  private generation: number = 0;

  aboutToAppear(): void {
    this.shown = true;
    try {
      const info = bundleManager.getBundleInfoForSelfSync(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT);
      this.installed = info.versionName;
    } catch (_) { this.installed = ''; }
    this.check();
  }

  aboutToDisappear(): void {
    this.shown = false;
    this.generation++;
  }

  lockChanged(): void {
    if (!this.locked) {
      this.check();
      return;
    }
    this.generation++;
    this.latest = undefined;
    this.busy = false;
    this.progress = '';
    this.origin = '';
    this.fingerprint = '';
    this.connected = false;
    this.trusted = false;
    this.message = '请解锁工作台后检查更新。';
  }

  private async check(): Promise<void> {
    if (!this.shown || this.busy) return;
    if (this.locked || !app.scope) {
      this.message = '请登录工作室后检查更新。';
      return;
    }
    if (!isHarmonyVersion(this.installed)) {
      this.failure = true;
      this.message = '系统未返回可比较的应用版本，请重新打开此页面。';
      return;
    }
    const request = ++this.generation;
    const scope = app.scope;
    const client = app.client;
    const active = (): boolean => this.shown && !this.locked && request === this.generation && scope === app.scope && client === app.client;
    this.busy = true;
    this.failure = false;
    this.message = '';
    this.latest = undefined;
    this.progress = '正在检查鸿蒙应用版本…';
    try {
      await app.verifyWorkspaceSession();
      if (!active()) return;
      const status = readHarmonyReleaseStatus(await client.workspaceGet(HARMONY_RELEASE_STATUS), this.installed);
      if (!active()) return;
      this.showStatus(status);
    } catch (error) {
      if (active()) {
        this.failure = true;
        this.message = (error as Error).message || '无法检查更新，请稍后重试。';
      }
    } finally {
      if (request === this.generation) {
        this.busy = false;
        this.progress = '';
      }
    }
  }

  private showStatus(status: HarmonyReleaseStatus): void {
    this.connected = status.connected;
    this.trusted = status.trusted;
    this.origin = status.origin;
    this.fingerprint = status.fingerprint;
    this.latest = status.latest;
    if (!status.connected) this.message = '工作室尚未接入柏应，请联系工作室管理员。';
    else if (!status.trusted) this.message = '请由工作室管理员核对并信任柏应发布方后再检查。';
    else if (!status.latest) this.message = '当前发布目录没有高于此设备版本的鸿蒙应用。';
  }

  private async getRelease(): Promise<void> {
    const item = this.latest;
    if (!this.shown || this.locked || !app.scope || this.busy || !item || !this.trusted) return;
    const request = ++this.generation;
    const scope = app.scope;
    const client = app.client;
    const active = (): boolean => this.shown && !this.locked && request === this.generation && scope === app.scope && client === app.client;
    const verify = async (): Promise<void> => {
      if (!active()) throw new LedgerError('请重新登录工作室后操作。');
      const status = readHarmonyReleaseStatus(await client.workspaceGet(HARMONY_RELEASE_STATUS), this.installed);
      if (!active() || status.origin !== this.origin || status.fingerprint !== this.fingerprint ||
          !status.trusted || !sameHarmonyRelease(item, status.latest)) {
        throw new LedgerError('发布信息已变更，请重新检查更新。');
      }
    };
    this.busy = true;
    this.failure = false;
    this.message = '';
    try {
      const answer = await this.getUIContext().getPromptAction().showDialog({
        title: item.url ? '前往华为应用市场？' : '下载并校验鸿蒙安装包？',
        message: item.url ? '由系统打开官方页面，请在应用市场核对并确认更新。' :
          '下载完成后会校验 SHA-256。请选择保存位置，再按工作室的授权分发方式处理。',
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '继续', color: $r('app.color.accent') }]
      });
      if (answer.index !== 1 || !active()) return;
      this.progress = '正在复核柏应发布信息…';
      await app.verifyWorkspaceSession();
      await verify();
      const host = this.getUIContext().getHostContext();
      if (!host) throw new LedgerError('系统窗口暂不可用，请重新打开版本与升级。');
      const context = host as common.UIAbilityContext;
      if (item.url) {
        await context.openLink(item.url, { appLinkingOnly: true });
        if (active()) this.message = '已将应用市场地址交给系统处理。';
      } else {
        const saved = await saveHarmonyRelease(context, item,
          (path: string): Promise<ArrayBuffer> => client.workspaceDownload(path), verify, active,
          (done: number, total: number): void => {
            if (active()) this.progress = '正在下载并校验 ' + Math.floor(done * 100 / total).toString() + '%';
          });
        if (active()) this.message = saved ? '文件已核对 SHA-256 并保存，请交给工作室的授权分发渠道。' : '已取消保存。';
      }
    } catch (error) {
      if (active()) {
        this.failure = true;
        this.message = (error as Error).message || '未能交付应用更新，请重试。';
      }
    } finally {
      if (request === this.generation) {
        this.busy = false;
        this.progress = '';
      }
    }
  }

  @Builder
  releaseCard(item: HarmonyRelease) {
    Column({ space: 14 }) {
      LedgerHeading({ title: '鸿蒙 ' + item.version, subtitle: item.notes })
      if (item.url) {
        Text('在华为应用市场核对应用签名和版本后确认更新。')
          .fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
      } else {
        Text(item.name + ' · ' + (item.size / (1024 * 1024)).toFixed(1) + ' MB')
          .fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
        Text(item.name.endsWith('.app') ? 'APP 分发包需交给发布人员，通过授权渠道分发。' : 'HAP 安装需要设备和签名符合授权测试或受管分发要求。')
          .fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
      }
      Button(item.url ? '前往华为应用市场' : '校验并保存安装包')
        .enabled(!this.busy && !this.locked).width('100%').constraintSize({ minHeight: 50 })
        .backgroundColor($r('app.color.action')).fontColor($r('app.color.on_action')).onClick(() => { this.getRelease(); })
    }.width('100%').padding(18).borderRadius(18).backgroundColor($r('app.color.surface'))
  }

  private chromeScroll: Scroller = new Scroller();

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.getUIContext().getRouter().back(); } })
      Text('鸿蒙版本与升级').maxLines(1).minFontSize(14).maxFontSize(20).textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'updates' })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          Scroll(this.chromeScroll) {
            Column({ space: 15 }) {
              Column({ space: 12 }) {
                Row({ space: 14 }) {
                  Column({ space: 5 }) {
                    Text('当前版本').fontSize(14).fontColor($r('app.color.text_secondary'))
                    Text(this.installed || '版本待核对').fontSize(28).fontWeight(FontWeight.Bold)
                      .fontColor($r('app.color.text_primary'))
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start)
                  LedgerStatus({ label: '鸿蒙客户端', tone: 'neutral' })
                }.width('100%')
                Text('此处只更新设备上的应用。工作台服务请在管理员的「公司与设置」中升级。')
                  .fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
                Button('检查更新').enabled(!this.locked && !this.busy).width('100%').constraintSize({ minHeight: 48 })
                  .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(() => { this.check(); })
                if (this.progress || this.message) {
                  Text(this.progress || this.message).fontSize(14).lineHeight(22).width('100%')
                    .fontColor(this.failure ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
                    .accessibilityDescription(this.progress || this.message)
                }
              }.width('100%').padding(20).borderRadius(22)
                .linearGradient({ angle: 150, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.home_lilac'), 1]] })
              if (this.latest) {
                this.releaseCard(this.latest)
              }
              if (this.connected) {
                Column({ space: 9 }) {
                  LedgerStatus({ label: this.trusted ? '已受信任的柏应发布源' : '等待管理员核对发布源', tone: this.trusted ? 'success' : 'warning' })
                  Text(this.origin).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%').copyOption(CopyOptions.LocalDevice)
                  Text(this.fingerprint).fontSize(12).lineHeight(19).fontColor($r('app.color.text_secondary')).width('100%').copyOption(CopyOptions.LocalDevice)
                }.width('100%').alignItems(HorizontalAlign.Start).padding(18).borderRadius(18).backgroundColor($r('app.color.surface'))
              }
            }.width('100%').padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: this.safeBottom + 24 })
          }.layoutWeight(1).width('100%').align(Alignment.Top)
        }.width('100%').height('100%')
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
