import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { LedgerBackButton, LedgerEmpty } from '../components/LedgerUI';
import { WorkspaceCalendar } from '../components/WorkspaceCalendar';
import { appController as app } from '../services/AppController';
import { validDisplayDay } from '../core/ProjectDisplay';
import { DataRecord, text } from '../core/LedgerCore';

// Keep the originating page and any drafts in the navigation stack. This
// reuses the calendar itself, including its permission and refresh checks.
@Entry
@Component
struct AnswerDay {
  @StorageLink('locked') @Watch('onLock') private locked: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private day: string = '';
  @State private active: boolean = false;
  @State private message: string = '';
  private scope: string = '';
  private scrollView: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    const params = this.getUIContext().getRouter().getParams() as DataRecord;
    const date = params ? text(params, 'day') : '';
    if (validDisplayDay(date)) this.day = date;
  }

  onPageShow(): void {
    if (!this.scope || this.scope !== app.scope || this.locked) {
      this.getUIContext().getRouter().back();
      return;
    }
    this.active = true;
  }

  onPageHide(): void { this.active = false; }

  private onLock(): void {
    if (this.locked) {
      this.day = '';
      if (this.active) this.getUIContext().getRouter().back();
    }
  }

  private open(url: string, params: DataRecord): void {
    if (this.locked || !this.active || app.scope !== this.scope) return;
    this.getUIContext().getRouter().pushUrl({ url: url, params: params }).catch(() => {
      this.message = '暂时无法打开，请返回日历后重试。';
    });
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.getUIContext().getRouter().back(); } })
      Text('工作日历').fontSize(20).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'calendar' })
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          Scroll(this.scrollView) {
            Column({ space: 12 }) {
              if (this.message) {
                Text(this.message).fontSize(15).fontColor($r('app.color.warning_text')).width('100%')
              }
              if (!this.locked && this.day) {
                WorkspaceCalendar({ active: this.active, requestedDay: this.day, requestedEpoch: 1,
                  onTax: (eventId: string): void => { this.open('pages/TaxReminders', { 'eventId': eventId }); },
                  onOrders: (): void => { this.open('pages/OpcNetwork', {}); },
                  onProject: (projectId: string): void => { this.open('pages/ProjectLifecycle', { 'projectId': projectId }); } })
              } else {
                LedgerEmpty({ title: '日期不可用', subtitle: '请返回小星星，核对查询日期。' })
              }
            }.width('100%').constraintSize({ maxWidth: 760 })
              .padding({ left: 18, right: 18, top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: this.safeBottom + 24 })
          }.layoutWeight(1).width('100%').align(Alignment.Top)
        }.width('100%').height('100%')
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scrollView])
    }.width('100%').height('100%').padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
  }
}
