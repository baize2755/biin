import { DataRecord, formatMoney, text } from '../core/LedgerCore';
import { QuoteGroup, displayedExpenseCents, expenseSpec, quoteGroups } from '../core/ProjectDisplay';

@Component
export struct QuoteBreakdown {
  @Prop rows: DataRecord[] = [];
  @Prop editable: boolean = false;
  @State private query: string = '';
  @State private openGroup: string = '';
  @State private limit: number = 30;
  onItem: (row: DataRecord) => void = (_row: DataRecord): void => {};

  toggle(key: string): void {
    this.openGroup = this.openGroup === key ? '' : key;
    this.limit = 30;
  }

  itemMoney(row: DataRecord): string {
    const cents = displayedExpenseCents(row);
    return cents === null ? '待核对' : '¥ ' + formatMoney(cents);
  }

  @Builder
  detail(row: DataRecord) {
    Column({ space:6 }) {
      Row({ space:10 }) {
        Text(text(row, 'name')).fontSize(15).lineHeight(22).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Text(this.itemMoney(row)).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      }.width('100%')
      if (expenseSpec(row)) {
        Text(expenseSpec(row)).fontSize(12).lineHeight(19).fontColor($r('app.color.text_secondary')).width('100%')
      }
      if (text(row, 'note')) {
        Text(text(row, 'note')).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).width('100%')
      }
      if (text(row, 'source')) {
        Text(text(row, 'source')).fontSize(11).lineHeight(18).fontColor($r('app.color.text_secondary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start).padding({left:14,right:14,top:12,bottom:12})
  }

  @Builder
  group(group: QuoteGroup) {
    Column() {
      Button({ type:ButtonType.Normal }) {
        Row({ space:10 }) {
          Column({ space:5 }) {
            Text(group.title).fontSize(16).lineHeight(23).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.text_primary')).width('100%')
            Text((group.sheet ? group.sheet + ' · ' : '') + group.items.length + ' 项' +
              (group.unknown ? ' · ' + group.unknown + ' 项待核对' : ''))
              .fontSize(12).lineHeight(18).fontColor($r('app.color.text_secondary')).width('100%')
          }.layoutWeight(1).alignItems(HorizontalAlign.Start)
          Text(group.unknown === group.items.length ? '待核对' : '¥ ' + formatMoney(group.amountCents)).fontSize(15).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary'))
          SymbolGlyph(this.openGroup === group.key ? $r('sys.symbol.chevron_up') : $r('sys.symbol.chevron_down'))
            .fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
      }.width('100%').padding(15).borderRadius(16).backgroundColor($r('app.color.surface'))
        .onClick(() => { this.toggle(group.key); })
      if (this.openGroup === group.key) {
        ForEach(group.matches.slice(0, this.limit), (row: DataRecord) => {
          Divider().color($r('app.color.contract_line')).margin({left:14,right:14})
          if (this.editable) {
            Button({ type:ButtonType.Normal }) { this.detail(row); }
              .width('100%').padding(0).backgroundColor(Color.Transparent).onClick(() => { this.onItem(row); })
          } else {
            this.detail(row)
          }
        }, (row: DataRecord) => JSON.stringify(row))
        if (group.matches.length > this.limit) {
          Button('加载更多明细').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
            .onClick(() => { this.limit += 30; })
        }
      }
    }.width('100%').borderRadius(16).backgroundColor($r('app.color.surface'))
  }

  build() {
    Column({ space:10 }) {
      if (this.rows.length) {
        Text('费用明细 · ' + this.rows.length + ' 项').fontSize(17).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%')
        TextInput({ text:this.query, placeholder:'搜索分类、费用或备注' }).height(44).fontSize(14)
          .fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface'))
          .onChange((value: string) => { this.query = value; this.limit = 30; })
        ForEach(quoteGroups(this.rows, this.query), (group: QuoteGroup) => { this.group(group); },
          (group: QuoteGroup) => group.key + '|' + JSON.stringify(group.matches))
        if (quoteGroups(this.rows, this.query).length === 0) {
          Text('没有匹配的费用').fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
        }
      } else {
        Text('暂无费用明细').fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
