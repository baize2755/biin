import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
// API26 compile hotfix 20261110-r2
import { LedgerBackButton } from '../components/LedgerUI';
import { common } from '@kit.AbilityKit';
import { fileIo, fileUri, picker } from '@kit.CoreFileKit';
import { webview } from '@kit.ArkWeb';
import { util } from '@kit.ArkTS';
import { pdfService, pdfViewManager, PdfView } from '@kit.PDFKit';
import { appController as app } from '../services/AppController';
import { OriginalFile } from '../services/AttachmentFiles';
import { DataRecord, text } from '../core/LedgerCore';
import { driveGrant } from '../core/Drive';

interface PreviewParams { id: string; name: string; drive?: boolean; }
@Entry
@Component
struct AttachmentPreview {
  @StorageLink('locked') @Watch('privacyChanged') locked: boolean = true;
  @StorageLink('appVisible') @Watch('privacyChanged') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State name: string = '附件预览';
  @State kind: string = '';
  @State localPath: string = '';
  @State content: string = '';
  @State notice: string = '';
  @State message: string = '';
  @State loading: boolean = false;
  @State saving: boolean = false;
  @State saveMessage: string = '';
  @State stage: string = '';
  @State received: number = 0;
  @State total: number = 0;
  @State pdfProgress: number = -1;
  @State renderFailed: boolean = false;
  @State pageMode: boolean = false;
  @State pageImage: string = '';
  @State pageIndex: number = 0;
  @State pageCount: number = 0;
  @State pageLoading: boolean = false;
  @State pageError: string = '';
  private requestedPage: number = 1;
  private previewEpoch: number = 0;
  private attachmentId: string = '';
  private driveOriginal: boolean = false;
  private scope: string = '';
  private generation: number = 0;
  private renderToken: number = 0;
  private alive: boolean = false;
  private webReady: boolean = false;
  private docLoaded: boolean = false;
  private pdfLoaded: boolean = false;
  private original: OriginalFile | undefined = undefined;
  private context: common.UIAbilityContext | undefined = undefined;
  private controller: webview.WebviewController = new webview.WebviewController();
  private pdf: pdfViewManager.PdfController = new pdfViewManager.PdfController();
  private progressChanged: (n: number, total: number) => void = (n: number,total: number): void => {
    if (this.permitted()) { this.received = n; this.total = total; }
  };
  aboutToAppear(): void {
    const params = this.getUIContext().getRouter().getParams() as PreviewParams;
    this.attachmentId = params && typeof params.id === 'string' ? params.id : '';
    this.driveOriginal = !!params && params.drive === true;
    this.name = params && params.name ? params.name : '附件';
    this.context = getContext(this) as common.UIAbilityContext;
    this.scope = app.scope; this.alive = true; this.load();
  }
  permitted(): boolean {
    return this.alive && !!this.scope && this.scope === app.scope && !this.locked &&
      (!this.driveOriginal || (!app.offline && driveGrant(app.client.session.permissionKey)));
  }
  active(): boolean { return this.permitted() && this.visible; }
  aboutToDisappear(): void { this.alive = false; this.release(); }
  privacyChanged(): void {
    if (this.locked || this.scope !== app.scope) { this.release(); return; }
    if (!this.visible) { this.resetRenderer(); return; }
    if (!this.pageMode && !this.kind && !this.loading && !this.message) this.load();
  }
  resetRenderer(): void {
    this.renderToken++; this.docLoaded = false; this.webReady = false; this.pdfLoaded = false;
    try { this.pdf.releaseDocument(); } catch (_) {}
    this.pdfProgress = -1;
  }
  release(): void {
    this.generation++; this.previewEpoch++; this.resetRenderer();
    this.pageMode = false; this.pageImage = ''; this.pageLoading = false; this.pageCount = 0; this.pageIndex = 0; this.pageError = '';
    if (this.original) { app.originals.release(this.original,this.progressChanged); this.original = undefined; }
    try { this.controller.loadUrl('about:blank'); } catch (_) {}
    this.localPath = ''; this.content = ''; this.kind = ''; this.name = '附件预览';
    this.stage = ''; this.message = ''; this.saveMessage = ''; this.notice = ''; this.loading = false; this.saving = false;
  }
  async originalPath(): Promise<string> {
    if (!this.permitted()) throw new Error('请先解锁账本');
    if (!this.original) this.original = app.originals.open(this.scope,app.workspaceOrigin,app.client.session.cookie,this.attachmentId,this.name,this.progressChanged,this.driveOriginal);
    const file = this.original;
    try { return await file.ready; }
    catch (e) { if (this.original === file) { app.originals.release(file,this.progressChanged); this.original = undefined; } throw e as Error; }
  }
  async load(): Promise<void> {
    if (!this.active() || this.loading) return;
    const g = this.previewEpoch;
    this.loading = true; this.renderFailed = false; this.message = ''; this.stage = '读取附件信息';
    try {
      const suffix = this.name.toLowerCase().split('.').pop() || '';
      let kind = suffix === 'pdf' ? 'pdf' : ['jpg','jpeg','png','webp'].includes(suffix) ? 'image' : '';
      if (!kind) {
        if (this.driveOriginal) { this.kind = 'unsupported'; this.message = '此格式可保存原件后查看'; this.stage = ''; return; }
        const info: DataRecord = await app.client.attachmentInfo(this.attachmentId);
        if (!this.permitted() || g !== this.previewEpoch) return;
        this.name = text(info,'name') || this.name; this.notice = text(info,'notice'); kind = text(info,'previewKind');
        if (kind === 'text') { this.content = text(info,'text'); this.kind = kind; this.stage = ''; return; }
        if (!['pdf','docx','image'].includes(kind)) { this.kind = 'unsupported'; this.message = this.notice || '此格式可保存原件后查看'; this.stage = ''; return; }
      }
      this.stage = '下载原件';
      const path = await this.originalPath();
      if (!this.permitted() || g !== this.previewEpoch) return;
      this.stage = kind === 'pdf' ? '打开 PDF' : kind === 'image' ? '打开图片' : '打开 Word';
      this.localPath = path; this.kind = kind;
    } catch (e) { if (this.permitted() && g === this.previewEpoch) { this.stage = ''; this.message = (e as Error).message; this.renderFailed = true; } }
    finally { if (g === this.previewEpoch) this.loading = false; }
  }
  async loadPdf(): Promise<void> {
    if (!this.active() || this.pdfLoaded || !this.localPath) return;
    this.stage = '打开 PDF'; this.pdfLoaded = true; const token = this.renderToken;
    try {
      const result: pdfService.ParseResult = await this.pdf.loadDocument(this.localPath,'',0,(value: number) => {
        if (this.active() && token === this.renderToken && value > 1 && value <= 100) this.pdfProgress = Math.min(99,Math.floor(value));
      });
      if (!this.active() || token !== this.renderToken) return;
      this.stage = '';
      if (result !== pdfService.ParseResult.PARSE_SUCCESS) this.failRender('PDF 无法预览，可能需要打开密码。可以直接保存原件。');
    } catch (e) { if (this.active() && token === this.renderToken) this.failRender('PDF 暂时无法打开，可以直接保存原件。'); }
  }
  failRender(message: string): void { this.stage = ''; this.renderFailed = true; this.message = message; this.resetRenderer(); }
  retry(): void {
    if (!this.active() || this.loading) return;
    this.resetRenderer(); this.message = ''; this.renderFailed = false;
    if (this.kind && this.localPath) { this.stage = '打开附件'; return; }
    this.load();
  }
  canReadPages(): boolean { return !this.driveOriginal && (this.kind === 'pdf' || this.name.toLowerCase().endsWith('.pdf')); }
  async showPage(page: number): Promise<void> {
    if (!this.active() || this.driveOriginal || this.pageLoading || page < 1) return;
    if (!this.pageMode) {
      this.previewEpoch++; this.loading = false; this.stage = ''; this.message = ''; this.resetRenderer();
      if (this.original && !this.original.complete && !this.saving) {
        app.originals.release(this.original,this.progressChanged); this.original = undefined;
      }
      this.pageMode = true;
    }
    const epoch = this.previewEpoch;
    this.pageLoading = true; this.pageError = ''; this.requestedPage = page;
    try {
      const data = await app.client.pdfPage(this.attachmentId,page);
      if (!this.permitted() || epoch !== this.previewEpoch) return;
      const image = text(data,'base64'), pages = Number(data['pages']);
      if (!image || Number(data['page']) !== page || !Number.isInteger(pages) || pages < page) throw new Error('页面图片读取不完整');
      this.pageImage = 'data:image/jpeg;base64,' + image; this.pageIndex = page; this.pageCount = pages;
    } catch (e) { if (this.permitted() && epoch === this.previewEpoch) this.pageError = (e as Error).message; }
    finally { if (epoch === this.previewEpoch) this.pageLoading = false; }
  }
  openPdfView(): void {
    this.previewEpoch++; this.pageMode = false; this.pageImage = ''; this.pageIndex = 0;
    this.pageCount = 0; this.pageLoading = false; this.pageError = ''; this.kind = ''; this.localPath = '';
    this.load();
  }
  async loadDocx(): Promise<void> {
    if (!this.active() || this.docLoaded || !this.webReady || !this.localPath) return;
    const generation = this.renderToken; let source: fileIo.File | undefined = undefined;
    try {
      source = fileIo.openSync(this.localPath, fileIo.OpenMode.READ_ONLY);
      const size: number = fileIo.statSync(source.fd).size; if (!size || size > 24 * 1024 * 1024) throw new Error('Word文件过大');
      const buffer = new ArrayBuffer(size); if (fileIo.readSync(source.fd, buffer) !== size) throw new Error('Word文件未完整读取');
      const base64 = new util.Base64Helper().encodeToStringSync(new Uint8Array(buffer));
      if (!this.active() || generation !== this.renderToken) return;
      this.docLoaded = true;
      await this.controller.runJavaScript('window.openDocument(' + JSON.stringify(base64) + ',' + JSON.stringify(this.name) + ')');
      if (this.active() && generation === this.renderToken) this.stage = '';
    } catch (error) { if (this.active() && generation === this.renderToken) this.failRender('Word 预览未完成，可以直接保存原件'); }
    finally { if (source) fileIo.closeSync(source); }
  }
  async saveOriginal(): Promise<void> {
    if (!this.active() || this.saving || !this.context) return;
    const generation = this.generation;
    this.saving = true; this.saveMessage = '正在准备原件';
    try {
      const path = await this.originalPath();
      if (!this.permitted() || generation !== this.generation) return;
      const view = new picker.DocumentViewPicker(this.context);
      const cleanName = this.name.replace(/[\\/<>:"|?*\u0000-\u001f]/g,'_') || '附件';
      const uris: string[] = await view.save({ newFileNames:[cleanName] });
      if (!this.permitted() || generation !== this.generation) return;
      if (!uris.length) { this.saveMessage = ''; return; }
      const target = fileIo.openSync(uris[0],fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
      try {
        const size = fileIo.statSync(path).size;
        await fileIo.copyFile(path,target.fd);
        if (fileIo.statSync(target.fd).size !== size) throw new Error('原件未完整保存，请重试');
      } finally { fileIo.closeSync(target); }
      if (this.permitted() && generation === this.generation) this.saveMessage = '原件已保存到所选位置';
    } catch (e) {
      if (this.permitted() && generation === this.generation) this.saveMessage = '保存未完成 · ' + (e as Error).message;
    } finally { if (generation === this.generation) this.saving = false; }
  }
  progressLabel(): string {
    if (this.stage !== '下载原件') return this.stage;
    if (this.total > 0) return '下载原件 · ' + Math.floor(this.received * 100 / this.total) + '%';
    return this.received ? '已下载 ' + (this.received / 1048576).toFixed(1) + ' MB' : '正在连接原件';
  }
  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.getUIContext().getRouter().back(); } })
      Text('附件预览').maxLines(1).minFontSize(14).maxFontSize(20).textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'drive' })
      Button(this.saving ? '保存中…' : '保存原件').fontSize(13).height(44).fontColor($r('app.color.accent')).padding({ left: 10, right: 10 }).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial()).enabled(this.active() && !this.saving).onClick(()=>{this.saveOriginal();})
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.locked && this.visible && this.name) {
            Text(this.name).fontSize(13).fontColor($r('app.color.text_secondary')).maxLines(2)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
              .padding({ left: 20, right: 20, top: 10, bottom: 10 })
          }
          if (this.locked || !this.visible) {
            Text('账本已锁定，请返回解锁').layoutWeight(1)
          } else {
            if (this.stage) {
              Row({space:10}) { LoadingProgress().width(18).height(18); Text(this.progressLabel()).fontSize(13).fontColor($r('app.color.text_secondary')) }.width('100%').padding({left:16,bottom:8})
              if ((this.stage === '下载原件' && this.total > 0) || (this.stage === '打开 PDF' && this.pdfProgress >= 0)) {
                Progress({value:this.stage === '下载原件' ? Math.min(100,this.received * 100 / this.total) : this.pdfProgress,total:100,type:ProgressType.Linear}).width('92%').height(4).color($r('app.color.accent')).margin({bottom:8})
              }
            }
            if (this.saveMessage) { Text(this.saveMessage).fontSize(13).width('100%').padding(12).fontColor($r('app.color.text_primary')) }
            if (this.message) { Text(this.message).fontSize(13).lineHeight(21).width('100%').padding(14).fontColor($r('app.color.warning_text')) }
            if (this.notice) { Text(this.notice).fontSize(12).lineHeight(18).width('100%').padding({ left: 16, right: 16, bottom: 10 }).fontColor($r('app.color.text_secondary')) }
            if (!this.pageMode && this.canReadPages()) {
              Button('按页看图片').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(()=>{this.showPage(1);})
            }
            if (this.pageMode) {
              if (this.pageLoading) { Row({space:8}) {LoadingProgress().width(18).height(18);Text('正在读取第 '+this.requestedPage+' 页').fontSize(14)}.height(44) }
              if (this.pageError) { Text(this.pageError).fontSize(14).fontColor($r('app.color.warning_text')).padding(12);Button('重新读取本页').height(44).onClick(()=>{this.showPage(this.requestedPage);}) }
              if (this.pageImage) { Scroll() { Image(this.pageImage).width('100%').objectFit(ImageFit.Contain) }.width('100%').layoutWeight(1) }
              if (this.pageCount > 0) {
                Row({space:12}) {
                  Button('上一页').enabled(!this.pageLoading && this.pageIndex>1).height(44).onClick(()=>{this.showPage(this.pageIndex-1);})
                  Text(this.pageIndex+' / '+this.pageCount).fontSize(14).fontColor($r('app.color.text_secondary'))
                  Button('下一页').enabled(!this.pageLoading && this.pageIndex<this.pageCount).height(44).onClick(()=>{this.showPage(this.pageIndex+1);})
                }.justifyContent(FlexAlign.Center).width('100%')
              }
              Button('返回 PDF 预览').height(44).backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).onClick(()=>{this.openPdfView();})
            } else if (this.renderFailed) {
              Button('重试预览').height(48).fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container')).onClick(()=>{this.retry();}).margin(16)
            } else if (this.kind === 'pdf' && this.localPath) {
              PdfView({ controller: this.pdf, pageLayout: pdfService.PageLayout.LAYOUT_SINGLE, isContinuous: true, showScroll: true, pageFit:pdfService.PageFit.FIT_WIDTH })
                .width('100%').layoutWeight(1).onAppear(() => { this.loadPdf(); })
            } else if (this.kind === 'docx' && this.localPath) {
              Web({ src: $rawfile('attachment-viewer/index.html'), controller: this.controller })
                .javaScriptAccess(true).domStorageAccess(false).fileAccess(true).onlineImageAccess(false)
                .mixedMode(MixedMode.None).zoomAccess(true).width('100%').layoutWeight(1)
                .onPageEnd(() => { this.webReady = true; this.loadDocx(); })
                .onLoadIntercept((event) => {
                  if (!event) return true;
                  const url: string = event.data.getRequestUrl();
                  return !(url === 'about:blank' || url.startsWith('resource://rawfile/attachment-viewer/') || (url.startsWith('file:///data/storage/') && url.includes('/resources/rawfile/attachment-viewer/')));
                })
            } else if (this.kind === 'image' && this.localPath) {
              Scroll() { Image(fileUri.getUriFromPath(this.localPath)).width('100%').objectFit(ImageFit.Contain)
                  .onComplete(()=>{if(this.active())this.stage='';}).onError(()=>{if(this.active())this.failRender('图片暂时无法显示，可以直接保存原件。');}) }.layoutWeight(1).width('100%')
            } else if (this.kind === 'text') {
              Scroll() { Text(this.content || '文档没有可显示的文字').fontColor($r('app.color.text_primary')).fontSize(15).lineHeight(27).copyOption(CopyOptions.LocalDevice).width('100%').padding(20) }.layoutWeight(1).width('100%').align(Alignment.Top)
            }
          }
        }.width('100%').height('100%').padding({ bottom: this.safeBottom })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader(), true))
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
  }
}
