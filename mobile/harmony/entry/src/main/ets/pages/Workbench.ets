import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { workspaceTopic } from '../core/PageGuide';
import { LedgerBackButton } from '../components/LedgerUI';
import { webview } from '@kit.ArkWeb';
import { router } from '@kit.ArkUI';
import { picker } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { appController as app } from '../services/AppController';
import { prepareWorkbenchSession } from '../services/WorkbenchSession';
import { WorkbenchDownloads } from '../services/WorkbenchDownloads';
import { exportWorkbenchPdf } from '../services/WorkbenchPdf';
import { allowedDownloadUrl, allowedWorkbenchUrl, isWorkbenchLogin, webLoadError } from '../core/WebPolicy';
import { getWorkspaceSection, workspaceBackScript, workspaceUrl, workspaceReadyScript } from '../core/ContractWorkspace';

interface WorkspaceParams { section?: string; projectId?: string; contractCode?: string; month?: string; }

@Entry
@Component
struct Workbench {
  @StorageLink('locked') @Watch('onLockChanged') locked: boolean = true;
  @StorageLink('appVisible') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State webReady: boolean = false;
  @State loading: boolean = true;
  @State progress: number = 0;
  @State loadError: string = '';
  @State downloadMessage: string = '';
  @State promptVisible: boolean = false;
  @State promptText: string = '';
  @State promptMessage: string = '';
  @State exportingPdf: boolean = false;
  @State section: string = '';
  @State sourceUrl: string = 'about:blank';
  private scope: string = '';
  private origin: string = '';
  private projectId: string = '';
  private contractCode: string = '';
  private sourceMonth: string = '';
  private controller: webview.WebviewController = new webview.WebviewController();
  private downloads: WorkbenchDownloads | undefined = undefined;
  private promptResult: JsResult | undefined = undefined;
  private backPending: boolean = false;
  private attached: boolean = false;
  private generation: number = 0;
  private timeoutId: number = -1;
  private renderTimer: number = -1;

  aboutToAppear(): void {
    const params = router.getParams() as WorkspaceParams;
    this.section = getWorkspaceSection(params?.section || '').id;
    this.sourceMonth = params && typeof params.month === 'string' ? params.month : '';
    this.projectId = params && typeof params.projectId === 'string' ? params.projectId : '';
    this.contractCode = params && typeof params.contractCode === 'string' ? params.contractCode : '';
    this.loadWorkbench();
  }
  aboutToDisappear(): void {
    this.generation++; this.clearTimers(); this.cancelPrompt();
    if (this.downloads) this.downloads.dispose();
    try { if (this.attached) this.controller.stop(); } catch (_) {}
    this.webReady = false;
  }
  onLockChanged(): void {
    if (!this.locked) return;
    this.generation++; this.clearTimers(); this.cancelPrompt();
    if (this.downloads) this.downloads.dispose();
    try { if (this.attached) this.controller.loadUrl('about:blank'); } catch (_) {}
    this.webReady = false; this.scope = ''; this.origin = ''; this.loading = false;
  }
  private active(): boolean {
    return !this.locked && !!this.scope && app.scope === this.scope && app.client.origin === this.origin;
  }
  private clearTimers(): void {
    if (this.timeoutId >= 0) clearTimeout(this.timeoutId);
    if (this.renderTimer >= 0) clearTimeout(this.renderTimer);
    this.timeoutId = -1; this.renderTimer = -1;
  }
  private fail(message: string): void {
    this.clearTimers(); this.loadError = message; this.loading = false;
  }
  private async loadWorkbench(): Promise<void> {
    if (this.locked || !app.scope) { this.fail('请返回账本解锁后再打开工作台'); return; }
    const run: number = ++this.generation;
    const client = app.client;
    this.scope = app.scope; this.origin = client.origin;
    const active = (): boolean => run === this.generation && app.client === client && this.active();
    this.clearTimers(); this.loadError = ''; this.loading = true; this.progress = 0;
    if (this.downloads) this.downloads.dispose();
    try { if (this.attached) this.controller.stop(); } catch (_) {}
    this.attached = false; this.webReady = false;
    this.controller = new webview.WebviewController();
    this.timeoutId = setTimeout(() => {
      if (active()) this.fail('工作台加载超时，请检查网络后重试。');
    }, 30000);
    try {
      this.sourceUrl = workspaceUrl(this.origin, this.section);
      await prepareWorkbenchSession(client, active, () => app.verifyWorkspaceSession());
      if (!active()) return;
      // The first navigation is the real URL, after the private HttpOnly cookie is ready.
      this.webReady = true;
    } catch (error) {
      if (!active()) return;
      this.fail('无法准备工作台会话：' + ((error as Error).message || '请返回账本重新登录').slice(0, 180));
    }
  }
  private onAttached(): void {
    if (!this.active()) return;
    this.attached = true;
    // Restrict web checkout inside the native workspace. This hint grants no
    // privileges and is never a substitute for hub-side payment verification.
    try {
      const agent = webview.WebviewController.getDefaultUserAgent();
      this.controller.setCustomUserAgent(agent + ' BIIN-Harmony');
    } catch (_) {
      try { this.controller.stop(); } catch (_) {}
      this.fail('无法确认应用内浏览器身份，请刷新后重试。');
      return;
    }
    try {
      const downloadLimitMessage = this.section === 'drive' ?
        '文件超过 64 MB。请通过右上角菜单在浏览器中打开云盘。' : undefined;
      this.downloads = new WorkbenchDownloads(getContext(this) as common.UIAbilityContext, this.scope, this.origin,
        (message: string) => { this.downloadMessage = message; }, downloadLimitMessage);
      this.controller.setDownloadDelegate(this.downloads.delegate);
    } catch (_) { this.downloadMessage = '下载组件未就绪，可刷新后重试'; }
  }
  private async checkRendered(attempt: number = 0): Promise<void> {
    const run: number = this.generation;
    if (!this.active() || !this.attached || this.loadError) return;
    try {
      if (!allowedDownloadUrl(this.origin, this.controller.getUrl())) return;
      const result: string = await this.controller.runJavaScript(workspaceReadyScript(this.section, this.projectId, this.contractCode, this.sourceMonth));
      if (run !== this.generation || !this.active()) return;
      if (/^"?1"?$/.test(result.trim())) { this.clearTimers(); this.progress = 100; this.loading = false; return; }
      if (attempt < 20) {
        this.renderTimer = setTimeout(() => { this.checkRendered(attempt + 1); }, 500);
      } else {
        this.fail(this.sectionFailure());
      }
    } catch (_) {
      if (run === this.generation) this.fail('工作台渲染检查未完成，请重试');
    }
  }
  private intercept(url: string): boolean {
    if (url === 'about:blank') return false;
    if (!this.active()) return true;
    if (!allowedWorkbenchUrl(this.origin, url)) {
      this.downloadMessage = '已拦截外部页面；需要时请在浏览器中打开';
      return true;
    }
    if (isWorkbenchLogin(this.origin, url)) {
      this.fail('工作台登录状态未生效，请返回重新登录');
      return true;
    }
    const localPath = url.startsWith(this.origin + '/') ?
      decodeURIComponent(url.slice(this.origin.length).split(/[?#]/)[0]) : '';
    if (this.section && (localPath === '/ledger/portal' || localPath.startsWith('/ledger/portal/'))) {
      this.fail(this.sectionFailure());
      return true;
    }
    return false;
  }
  private async openBrowser(): Promise<void> {
    if (!this.active() || (this.section && this.section !== 'drive')) return;
    const url = workspaceUrl(this.origin, this.section);
    if (!allowedWorkbenchUrl(this.origin, url)) return;
    try {
      const context = getContext(this) as common.UIAbilityContext;
      await context.startAbility({ action: 'ohos.want.action.viewData', uri: url });
    } catch (_) { this.downloadMessage = '浏览器未打开，可手动访问当前工作台地址。'; }
  }
  private async exportPdf(): Promise<void> {
    if (!this.active() || this.loading || !this.attached || this.exportingPdf) return;
    this.exportingPdf = true;
    try { this.downloadMessage = await exportWorkbenchPdf(this.controller, getContext(this) as common.UIAbilityContext, app.scope); }
    catch (error) { this.downloadMessage = (error as Error).message; }
    finally { this.exportingPdf = false; }
  }
  private cancelPrompt(): void {
    if (this.promptResult) this.promptResult.handleCancel();
    this.promptResult = undefined; this.promptVisible = false;
  }
  onBackPress(): boolean {
    this.requestBack();
    return true;
  }
  private async requestBack(): Promise<void> {
    if (this.promptVisible) {
      this.cancelPrompt();
      return;
    }
    if (this.backPending) return;
    if (!this.active() || !this.attached || !this.webReady) {
      router.back();
      return;
    }
    const run = this.generation;
    this.backPending = true;
    try {
      if (!allowedDownloadUrl(this.origin, this.controller.getUrl())) {
        router.back();
        return;
      }
      const result = (await this.controller.runJavaScript(workspaceBackScript())).trim();
      if (run !== this.generation || !this.active()) return;
      if (/^"?0"?$/.test(result)) router.back();
      else if (!/^"?1"?$/.test(result)) this.downloadMessage = '请先在页面内保存或关闭当前窗口。';
    } catch (_) {
      if (run === this.generation && this.active()) this.downloadMessage = '请先在页面内保存或关闭当前窗口。';
    } finally {
      this.backPending = false;
    }
  }
  private sectionFailure(): string {
    const page = getWorkspaceSection(this.section);
    return '未能打开' + page.title + '。' + page.hint;
  }
  private openFullWorkbench(): void {
    this.section = '';
    this.projectId = '';
    this.contractCode = '';
    this.sourceMonth = '';
    this.loadWorkbench();
  }
  @Builder
  toolsMenu() {
    Menu() {
      MenuItem({ content: '刷新工作台' }).enabled(!this.locked).onClick(() => { this.loadWorkbench(); })
      MenuItem({ content: this.exportingPdf ? '正在生成PDF…' : '导出当前页面PDF' })
        .enabled(this.webReady && this.active() && this.visible && !this.loading && !this.exportingPdf)
        .onClick(() => { this.exportPdf(); })
      if (this.section) {
        MenuItem({ content: '打开完整工作台' }).enabled(this.active()).onClick(() => { this.openFullWorkbench(); })
        if (this.section === 'drive') {
          MenuItem({ content: '在浏览器中打开云盘' }).enabled(this.active())
            .onClick(() => { this.openBrowser(); })
        }
      } else {
        MenuItem({ content: '在浏览器中打开' }).enabled(this.active()).onClick(() => { this.openBrowser(); })
      }
    }
  }
  @Builder
  promptSheet() {
    Column({ space: 18 }) {
      Text('工作台确认').fontSize(20).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      Text(this.promptMessage).fontSize(15).lineHeight(25).fontColor($r('app.color.text_primary'))
      TextInput({ text: this.promptText, placeholder: '按提示输入确认内容' }).maxLength(200).height(52).fontSize(16).fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface')).borderRadius(12)
        .onChange((value: string) => { this.promptText = value; })
      Row({ space: 16 }) {
        Button('取消').layoutWeight(1).height(48).fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface')).onClick(() => { this.cancelPrompt(); })
        Button('确认').layoutWeight(1).height(48).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(() => {
          if (this.promptResult) this.promptResult.handlePromptConfirm(this.promptText);
          this.promptResult = undefined; this.promptVisible = false;
        })
      }.width('100%')
    }.padding(24).width('100%')
  }
  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ label: '返回', onBack: () => { this.requestBack(); } })
      Text(getWorkspaceSection(this.section).title).maxLines(1).minFontSize(14).maxFontSize(20).textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: workspaceTopic(this.section) })
      Button({ type: ButtonType.Circle }) { SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')}.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial()).bindMenu(this.toolsMenu).accessibilityText('工作台操作菜单')
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (this.downloadMessage && !this.locked && this.visible) {
            Text(this.downloadMessage).width('100%').padding(12).fontSize(12).fontColor($r('app.color.text_secondary'))
          }
          Stack() {
            if (this.webReady) {
              Web({ src: this.sourceUrl, controller: this.controller, incognitoMode: true })
                .javaScriptAccess(true).domStorageAccess(true).fileAccess(false).mixedMode(MixedMode.None)
                .width('100%').height('100%').opacity(this.locked || !this.visible ? 0 : 1)
                .enabled(!this.locked && this.visible && !this.loadError)
                .onControllerAttached(() => { this.onAttached(); })
                .onLoadIntercept((event) => { return event ? this.intercept(event.data.getRequestUrl()) : true; })
                .onPageBegin((event) => {
                  if (event && this.active() && allowedDownloadUrl(this.origin, event.url)) { this.loading = true; this.loadError = ''; }
                })
                .onProgressChange((event) => { if (event) this.progress = event.newProgress; })
                .onPageEnd((event) => {
                  if (event && this.active() && allowedDownloadUrl(this.origin, event.url)) this.checkRendered();
                })
                .onErrorReceive((event) => {
                  if (event && this.active() && event.request.isMainFrame() && event.request.getRequestUrl() !== 'about:blank') this.fail(webLoadError(event.error.getErrorCode()));
                })
                .onHttpErrorReceive((event) => {
                  if (event && this.active() && event.request.isMainFrame()) this.fail(webLoadError(event.response.getResponseCode()));
                })
                .onRenderExited(() => { this.fail('工作台渲染进程已退出，请重新连接'); })
                .onShowFileSelector((event) => {
                  if (!event || !this.active()) return false;
                  const scope: string = app.scope;
                  const run: number = this.generation;
                  const view = new picker.DocumentViewPicker(getContext(this) as common.UIAbilityContext);
                  const maximum: number = Number(event.fileSelector.getMode()) === 1 ? 10 : 1;
                  view.select({ maxSelectNumber: maximum }).then((uris: string[]) => {
                    event.result.handleFileList(!this.active() || run !== this.generation || app.scope !== scope ? [] : uris);
                  }).catch(() => { event.result.handleFileList([]); });
                  return true;
                })
                .onAlert((event) => {
                  if (!event || !this.active()) return false;
                  const run: number = this.generation;
                  this.getUIContext().getPromptAction().showDialog({ title: '柏应', message: event.message.slice(0, 1600),
                    buttons: [{ text: '知道了', color: $r('app.color.accent') }] }).then(() => {
                      if (run === this.generation && this.active()) event.result.handleConfirm();
                      else event.result.handleCancel();
                    })
                    .catch(() => { event.result.handleCancel(); });
                  return true;
                })
                .onConfirm((event) => {
                  if (!event || !this.active()) return false;
                  const run: number = this.generation;
                  this.getUIContext().getPromptAction().showDialog({ title: '确认工作台操作', message: event.message.slice(0, 1600),
                    buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '确认', color: $r('app.color.accent') }] })
                    .then((result) => {
                      if (result.index === 1 && run === this.generation && this.active()) event.result.handleConfirm();
                      else event.result.handleCancel();
                    })
                    .catch(() => { event.result.handleCancel(); });
                  return true;
                })
                .onPrompt((event) => {
                  if (!event || !this.active()) return false;
                  this.cancelPrompt(); this.promptResult = event.result;
                  this.promptMessage = event.message.slice(0, 1600); this.promptText = event.value;
                  this.promptVisible = true; return true;
                })
            }
            if (this.locked || !this.visible) {
              Column({ space: 16 }) {
                Image($r('app.media.app_icon')).width(64).height(64)
                Text(this.locked ? '工作台已锁定，请返回解锁' : '柏应').fontColor($r('app.color.text_primary'))
                if (this.locked) { Button('返回账本').onClick(() => { router.back(); }) }
              }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor($r('app.color.canvas'))
            } else if (this.loadError) {
              Column({ space: 18 }) {
                Text('工作台暂未打开').fontSize(23).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
                Text(this.loadError).fontSize(14).lineHeight(24).textAlign(TextAlign.Center).fontColor($r('app.color.text_secondary'))
                Button('重新连接').height(48).width('100%').fontSize(16).fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action')).onClick(() => { this.loadWorkbench(); })
                if (this.section) {
                  Button('打开完整工作台').height(48).width('100%').fontSize(14).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(() => { this.openFullWorkbench(); })
                }
                if (this.section === 'drive') {
                  Button('在浏览器中打开云盘').height(48).width('100%').fontSize(14)
                    .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
                    .onClick(() => { this.openBrowser(); })
                  Text('浏览器使用独立的登录状态。需要登录时，请用原账号登录后选择「工作云盘」。')
                    .fontSize(12).fontColor($r('app.color.text_secondary'))
                } else if (!this.section) {
                  Button('在浏览器中打开').height(48).width('100%').fontSize(14).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(() => { this.openBrowser(); })
                  Text('浏览器使用自己的登录状态，需要时用原账号登录。').fontSize(12).fontColor($r('app.color.text_secondary'))
                }
              }.width('100%').height('100%').padding(28).justifyContent(FlexAlign.Center).backgroundColor($r('app.color.canvas'))
            } else if (this.loading) {
              Column({ space: 16 }) {
                LoadingProgress().width(40).height(40)
                Text(this.webReady ? '正在打开工作台… ' + this.progress + '%' : '正在准备安全会话…')
                  .fontSize(14).fontColor($r('app.color.text_secondary'))
              }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor($r('app.color.canvas'))
            }
          }.layoutWeight(1).width('100%')
        }.width('100%').height('100%').padding({ bottom: this.safeBottom })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader(), true))
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
      .bindSheet($$this.promptVisible, this.promptSheet, { height: SheetSize.MEDIUM, showClose: false,
        onWillDismiss: (action: DismissSheetAction) => { this.cancelPrompt(); action.dismiss(); } })
  }
}
