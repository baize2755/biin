import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { LedgerBackButton } from '../components/LedgerUI';
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { image } from '@kit.ImageKit';
import { appController as app } from '../services/AppController';
import { LABEL_COPY_LIMIT, LabelPrinterDevice, PrinterTransport, labelPrinter } from '../services/LabelPrinter';
import { ContractLabelParams, LabelLayout, makeContractLabel, readContractLabel } from '../core/ContractLabels';

@Entry
@Component
struct ContractLabel {
  @StorageLink('locked') @Watch('privacyChanged') private locked: boolean = true;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('dataEpoch') @Watch('recordsChanged') private epoch: number = 0;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private bitmap: image.PixelMap | undefined = undefined;
  @State private previewText: string = '';
  @State private previewError: string = '';
  @State private transport: PrinterTransport = 'ble';
  @State private devices: LabelPrinterDevice[] = [];
  @State private connected: string = '';
  @State private searching: boolean = false;
  @State private activity: string = '';
  @State private feedback: string = '';
  @State private copies: number = 1;
  private layout: LabelLayout | undefined = undefined;
  private renderedContent: string = '';
  private contractId: string = '';
  private scope: string = '';
  @State private shown: boolean = false;
  private scanGeneration: number = 0;

  private context(): common.UIAbilityContext {
    return this.getUIContext().getHostContext() as common.UIAbilityContext;
  }

  aboutToAppear(): void {
    const params = router.getParams() as ContractLabelParams;
    this.contractId = params && typeof params.id === 'string' ? params.id : '';
    this.scope = app.scope;
  }

  onPageShow(): void {
    this.shown = true;
    if (!this.permitted()) return;
    labelPrinter.setObserver((name: string) => {
      if (this.permitted()) this.connected = name;
    });
    this.refreshPreview();
  }

  onPageHide(): void {
    this.shown = false;
    this.stopSearch();
    labelPrinter.setObserver();
    this.releasePreview();
  }

  aboutToDisappear(): void { this.onPageHide(); }
  onBackPress(): boolean { this.goBack(); return true; }

  private permitted(): boolean { return this.shown && !this.locked && !!this.scope && this.scope === app.scope; }

  private goBack(): void {
    if (this.activity && this.permitted()) {
      this.feedback = '请等当前操作结束后再返回';
      return;
    }
    router.back();
  }

  privacyChanged(): void {
    if (this.permitted()) return;
    this.stopSearch();
    this.releasePreview();
    this.devices = [];
  }

  recordsChanged(): void { if (this.permitted() && !this.activity) this.refreshPreview(); }

  private releasePreview(): void {
    const old = this.bitmap;
    this.bitmap = undefined;
    this.layout = undefined;
    this.renderedContent = '';
    this.previewText = '';
    if (old) old.release().catch(() => {});
  }

  private refreshPreview(): void {
    if (!this.permitted()) return;
    this.previewError = '';
    try {
      const content = readContractLabel(app.snapshot.records, this.contractId);
      const key = JSON.stringify(content);
      if (key === this.renderedContent && this.bitmap) return;
      this.releasePreview();
      const measure = this.getUIContext().getMeasureUtils();
      const layout = makeContractLabel(content, (value: string, size: number, bold: boolean): number => {
        // Measure in pixels at a large scale; the geometry given to LPAPI is in millimetres.
        return measure.measureText({textContent: value, fontSize: `${size * 32}px`,
          fontFamily: 'sans-serif', fontWeight: bold ? FontWeight.Bold : FontWeight.Regular}) / 32;
      });
      this.layout = layout;
      this.renderedContent = key;
      this.previewText = content.title + '，项目 ' + content.project + '，合同编号 ' + content.number +
        (content.ledgerNumber ? '，台账编号 ' + content.ledgerNumber : '');
      try {
        labelPrinter.attach(this.context());
        this.connected = labelPrinter.connected;
        this.bitmap = labelPrinter.preview(layout);
      } catch (_) {
        this.previewError = '暂时无法生成预览，可以连接打印机后重试';
      }
    } catch (error) {
      this.releasePreview();
      this.previewError = (error as Error).message || '标签预览未生成，请重试';
    }
  }

  private stopSearch(): void {
    this.scanGeneration++;
    this.searching = false;
    labelPrinter.stopScan();
  }

  private setTransport(transport: PrinterTransport): void {
    if (this.transport === transport) return;
    this.stopSearch();
    this.transport = transport;
    this.devices = [];
    this.feedback = '';
  }

  private async findPrinters(): Promise<void> {
    if (!this.permitted() || !this.visible || this.searching || this.activity) return;
    this.searching = true;
    this.devices = [];
    this.feedback = '';
    const scan = ++this.scanGeneration;
    try {
      await labelPrinter.discover(this.context(), this.transport, (devices: LabelPrinterDevice[]) => {
        if (this.permitted() && scan === this.scanGeneration) this.devices = devices;
      });
      if (this.permitted() && scan === this.scanGeneration && !this.devices.length) {
        this.feedback = '未找到打印机。请检查电源，靠近后再搜索。';
      }
    } catch (error) {
      if (this.permitted() && scan === this.scanGeneration) this.feedback = (error as Error).message;
    } finally {
      if (scan === this.scanGeneration) this.searching = false;
    }
  }

  private async usePrinter(activity: string, action: () => Promise<void>): Promise<void> {
    if (!this.permitted() || !this.visible || this.activity) return;
    this.stopSearch();
    this.activity = activity;
    this.feedback = '';
    try { await action(); }
    catch (error) { if (this.permitted()) this.feedback = (error as Error).message; }
    finally {
      this.activity = '';
      if (this.permitted()) {
        this.connected = labelPrinter.connected;
        this.refreshPreview();
      }
    }
  }

  private connect(device: LabelPrinterDevice): void {
    this.usePrinter('正在连接打印机', async (): Promise<void> => {
      await labelPrinter.connect(device);
    });
  }

  private disconnect(): void {
    this.usePrinter('正在断开连接', (): Promise<void> => labelPrinter.disconnect());
  }

  private sendLabel(): void {
    if (!this.permitted() || !this.visible || this.activity || !this.connected) return;
    this.refreshPreview();
    const layout = this.layout;
    if (!layout || !this.bitmap) return;
    const copies = this.copies;
    this.usePrinter('正在打印合同标签', async (): Promise<void> => {
      const printed = await labelPrinter.print(layout, copies, (): boolean => this.permitted() && this.visible);
      if (this.permitted()) {
        this.feedback = printed.message;
        if (printed.completed > 0 && printed.completed < copies) this.copies = copies - printed.completed;
      }
    });
  }

  @Builder
  transportOption(name: string, key: PrinterTransport) {
    Button(name).layoutWeight(1).height(44).type(ButtonType.Normal).borderRadius(12).enabled(!this.activity)
      .fontColor(this.transport === key ? $r('app.color.accent') : $r('app.color.text_secondary'))
      .backgroundColor(this.transport === key ? $r('app.color.accent_container') : $r('app.color.input_surface'))
      .onClick(() => { this.setTransport(key); })
  }

  @Builder
  previewCard() {
    Column({space:12}) {
      Text('40 × 30 mm').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      if (this.bitmap) {
        Image(this.bitmap).width('100%').constraintSize({maxWidth:292}).aspectRatio(4/3)
          .objectFit(ImageFit.Contain).backgroundColor(Color.White).borderRadius(8).accessibilityText(this.previewText)
      } else if (this.previewError) {
        Text(this.previewError).fontSize(15).lineHeight(24).fontColor($r('app.color.contract_danger')).width('100%')
        Button('重新预览').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
          .onClick(() => { this.refreshPreview(); })
      }
    }.width('100%').padding(18).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  printerCard() {
    Column({space:12}) {
      Text('标签打印机').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      if (this.connected) {
        Row({space:10}) {
          Text(this.connected).fontSize(15).fontColor($r('app.color.text_primary')).layoutWeight(1)
          Button('断开').height(44).enabled(!this.activity).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
            .onClick(() => { this.disconnect(); })
        }.width('100%')
        Divider().color($r('app.color.contract_line'))
        Row({space:8}) {
          Text('打印份数').fontSize(15).fontColor($r('app.color.text_primary')).layoutWeight(1)
          Button() { SymbolGlyph($r('sys.symbol.minus')).fontSize(18).fontColor([$r('app.color.accent')]).accessibilityLevel('no') }.width(44).height(44).padding(0).enabled(!this.activity && this.copies > 1).accessibilityText('减少一张')
            .fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface')).onClick(() => { this.copies--; })
          Text(this.copies.toString()).fontSize(16).width(26).textAlign(TextAlign.Center).fontColor($r('app.color.text_primary'))
          Button() { SymbolGlyph($r('sys.symbol.plus')).fontSize(18).fontColor([$r('app.color.accent')]).accessibilityLevel('no') }.width(44).height(44).padding(0).enabled(!this.activity && this.copies < LABEL_COPY_LIMIT).accessibilityText('增加一张')
            .fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface')).onClick(() => { this.copies++; })
        }.width('100%')
      } else {
        Row({space:8}) { this.transportOption('蓝牙', 'ble'); this.transportOption('星闪', 'sle'); }.width('100%')
        Button(this.searching ? '停止搜索' : '搜索打印机').height(46).width('100%').enabled(!this.activity)
          .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
          .onClick(() => { if (this.searching) this.stopSearch(); else this.findPrinters(); })
        ForEach(this.devices, (device: LabelPrinterDevice) => {
          Row({space:12}) {
            Text(device.name).fontSize(15).fontColor($r('app.color.text_primary')).layoutWeight(1)
            Button('连接').height(44).enabled(!this.activity).fontColor($r('app.color.accent'))
              .backgroundColor($r('app.color.input_surface')).onClick(() => { this.connect(device); })
          }.width('100%')
        }, (device: LabelPrinterDevice): string => device.id)
      }
      if (this.searching || this.activity) {
        Row({space:8}) {
          LoadingProgress().width(18).height(18).color($r('app.color.accent'))
          Text(this.searching ? '正在搜索附近打印机' : this.activity).fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1)
        }.width('100%')
      }
      if (this.feedback) { Text(this.feedback).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%') }
    }.width('100%').padding(18).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  private chromeScroll: Scroller = new Scroller();

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
        LedgerBackButton({ label: '返回合同详情', onBack: () => { this.goBack(); } })
        Text('打印归档标签').maxLines(1).minFontSize(14).maxFontSize(20).textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        PageGuide({ glass: true, topic: 'contractLabel' })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.permitted() || !this.visible) {
            Text('请解锁后查看标签').fontSize(16).fontColor($r('app.color.text_secondary')).padding(24).margin({ top: this.safeTop + TITLE_BAR_HEIGHT })
          } else {
            Scroll(this.chromeScroll) {
              Column({space:16}) {
                this.previewCard()
                if (this.previewText) { this.printerCard() }
              }.width('100%').constraintSize({maxWidth:600}).padding({left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: 20})
            }.width('100%').layoutWeight(1).align(Alignment.Top)
            if (this.bitmap && this.connected) {
              Row() {
                Button('打印 ' + this.copies + ' 张').width('100%').height(50).fontSize(16).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
                  .enabled(!this.activity).onClick(() => { this.sendLabel(); })
              }.width('100%').constraintSize({maxWidth:600}).padding({left:20,right:20,top:8,bottom:14})
            }
          }
        }.width('100%').height('100%').padding({ bottom: this.safeBottom })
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
