import { appController as app } from '../services/AppController';
import { DataRecord, text } from '../core/LedgerCore';
import { objectRecord, amountText } from '../core/Collaboration';
import { JOINT_FINANCE_API, financeBooks, jointBook, financeHeadline, headlineAmount } from '../core/JointFinance';

export interface FinanceRoute {
  bookId?: string;
  projectId?: string;
}

@Component
export struct FinanceSummary {
  @Prop @Watch('refreshFunds') projectId: string = '';
  @Prop @Watch('refreshFunds') bookId: string = '';
  @StorageLink('locked') @Watch('refreshFunds') private locked: boolean = true;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('jointFinanceRevision') @Watch('refreshFunds') private revision: number = 0;
  @State private books: DataRecord[] = [];
  @State private status: string = '';
  private generation: number = 0;

  aboutToAppear(): void {
    this.refreshFunds();
  }

  aboutToDisappear(): void {
    this.generation++;
    this.books = [];
  }

  private async refreshFunds(): Promise<void> {
    const token = ++this.generation;
    this.books = [];
    const scope = app.scope;
    if (!scope || this.locked) {
      return;
    }
    this.status = '正在核对项目资金…';
    try {
      const result = await app.client.workspacePost(JOINT_FINANCE_API, { action: 'list' });
      if (scope !== app.scope || token !== this.generation || this.locked) {
        return;
      }
      const found = financeBooks(result).filter((book: DataRecord): boolean =>
        this.bookId ? text(book, 'id') === this.bookId : !!this.projectId && text(book, 'projectId') === this.projectId);
      this.books = found.filter((book: DataRecord): boolean => jointBook(book))
        .concat(found.filter((book: DataRecord): boolean => !jointBook(book)));
      this.status = this.books.length ? '' : '暂无关联资金单，可在合伙或委托详情核对。';
    } catch (_) {
      if (scope === app.scope && token === this.generation && !this.locked) {
        this.status = '暂未读取资金，点此核对连接与权限。';
      }
    }
  }

  private openFunds(): void {
    if (!this.visible || !app.scope || this.locked) {
      return;
    }
    const params: FinanceRoute = { bookId: this.bookId, projectId: this.projectId };
    this.getUIContext().getRouter().pushUrl({ url: 'pages/JointFinance', params: params }).catch(() => {
      this.status = '暂时无法打开，请稍后重试。';
    });
  }

  @Builder
  figure(label: string, value: string) {
    Column({ space: 4 }) {
      Text(label).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
      Scroll() {
        Text(value).maxLines(1).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      }.width('100%').align(Alignment.Start).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto)
        .accessibilityText(value)
    }.layoutWeight(1)
  }

  build() {
    if (this.visible && !this.locked) {
      Column({ space: 12 }) {
        Row() {
          Text('资金与收益').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
          if (this.books.length > 1) {
            Text(String(this.books.length) + ' 份协作').fontSize(13).fontColor($r('app.color.text_secondary'))
          }
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no').margin({ left: 6 })
        }.width('100%')
        if (this.books.length) {
          Text(financeHeadline(this.books[0]) + (this.books.length > 1 ? ' · ' + text(this.books[0], 'title') : ''))
            .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
          Scroll() {
            Text(headlineAmount(this.books[0])).maxLines(1).fontSize(26).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.accent'))
          }.width('100%').align(Alignment.Start).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Auto)
            .accessibilityText(headlineAmount(this.books[0]))
          Divider().color($r('app.color.contract_line'))
          Row({ space: 12 }) {
            this.figure('待补款', amountText(objectRecord(this.books[0]['my'])['dueCents']))
            this.figure('待收回', amountText(objectRecord(this.books[0]['my'])['receiveCents']))
          }.width('100%')
          Row({ space: 12 }) {
            this.figure('已垫付', amountText(objectRecord(this.books[0]['my'])['advancedCents']))
            this.figure('待核实', amountText(objectRecord(this.books[0]['my'])['pendingCents']))
          }.width('100%')
        }
        if (this.status) {
          Text(this.status).fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
        }
      }.padding(20).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
        .onClick(() => { this.openFunds(); }).accessibilityGroup(true)
    }
  }
}
