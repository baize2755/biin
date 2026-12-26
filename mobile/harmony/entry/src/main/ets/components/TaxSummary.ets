import { chinaToday } from '../core/ProjectDisplay';
import { homeText } from '../core/Today';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { checkedDashboard, taxEvents, taxTeaser, TAX_API } from '../core/TaxReminders';
import { LedgerStatus } from './LedgerUI';

@Component
export struct TaxSummary {
  @Prop masked: boolean = false;
  @Prop @Watch('refresh') active: boolean = false;
  @Prop @Watch('refresh') refreshKey: number = 0;
  @StorageLink('taxCalendarEpoch') private taxCalendarEpoch: number = 0;
  @StorageLink('locked') @Watch('refresh') private locked: boolean = true;
  @StorageLink('appVisible') @Watch('refresh') private visible: boolean = true;
  @State private label: string = '';
  @State private count: number = 0;
  @State private urgent: boolean = false;
  private generation: number = 0;
  private mounted: boolean = false;
  onOpen: () => void = (): void => {};

  aboutToAppear(): void {
    this.mounted = true;
    this.refresh();
  }

  aboutToDisappear(): void {
    this.mounted = false;
    this.generation++;
  }

  private resetTaxSummary(): void {
    this.generation++;
    this.label = '';
    this.count = 0;
    this.urgent = false;
  }

  private async refresh(): Promise<void> {
    this.resetTaxSummary();
    const token = this.generation;
    const scope = app.scope;
    if (!this.active || !this.visible || this.locked || !scope || !this.mounted) {
      return;
    }
    const client = app.client;
    const ticket = app.sessionViews.begin(scope, 'taxSummary');
    const taxEpoch = this.taxCalendarEpoch;
    const previous = app.sessionViews.read(scope, 'taxSummary');
    if (previous && previous['day'] === chinaToday() && previous['taxEpoch'] === this.taxCalendarEpoch) {
      this.label = text(previous, 'label');
      this.count = Number(previous['count']);
      this.urgent = previous['urgent'] === true;
    }
    const valid = (): boolean => token === this.generation && scope === app.scope && client === app.client &&
      !this.locked && this.visible && this.active && this.mounted && taxEpoch === this.taxCalendarEpoch;
    try {
      const response = await client.workspaceGet(TAX_API);
      if (!valid() || !app.sessionViews.current(scope, 'taxSummary', ticket)) {
        return;
      }
      const data = checkedDashboard(response);
      const upcoming = taxEvents(data, false).filter((event: DataRecord): boolean => text(event, 'status') !== 'later');
      this.urgent = upcoming.some((event: DataRecord): boolean => ['today', 'overdue'].includes(text(event, 'status')));
      this.count = upcoming.length;
      this.label = taxTeaser(data);
      const summary: DataRecord = { 'day':text(data, 'today'), 'taxEpoch':this.taxCalendarEpoch,
        'count':this.count, 'urgent':this.urgent, 'label':this.label };
      app.sessionViews.save(scope, 'taxSummary', ticket, summary);
    } catch (failure) {
      if (!app.sessionViews.current(scope, 'taxSummary', ticket)) return;
      const status = (failure as LedgerError).status;
      const denied = [401, 403, 404].includes(status);
      if (denied) app.sessionViews.forget(scope, 'taxSummary');
      if (!valid()) return;
      if (denied) {
        this.resetTaxSummary();
        if (status === 401) app.lock();
        else this.label = '请核对工作台版本及财务权限';
      } else {
        this.label = this.label ? this.label + '（上次同步）' : '暂未读取，点此查看并重试';
      }
    }
  }

  build() {
    if (this.active && this.visible && !this.locked) {
      Button() {
        Row({ space: 12 }) {
          Column({ space: 7 }) {
            Row({ space: 10 }) {
              Text('税务提醒').fontSize(17).fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.text_primary')).layoutWeight(1).textAlign(TextAlign.Start)
              if (this.count) {
                LedgerStatus({ label: String(this.count) + ' 项待核对', tone: this.urgent ? 'danger' : 'warning' })
              }
            }.width('100%')
            Text(homeText(this.label || '正在核对工作室日程…', this.masked)).fontSize(14).lineHeight(22).textAlign(TextAlign.Start)
              .fontColor(this.urgent ? $r('app.color.contract_danger') : $r('app.color.text_secondary')).width('100%')
          }.layoutWeight(1)
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%')
      }.type(ButtonType.Normal).padding(20).width('100%').backgroundColor($r('app.color.surface'))
        .borderRadius(20).margin({ bottom: 16 }).onClick(() => { this.onOpen(); })
    }
  }
}
