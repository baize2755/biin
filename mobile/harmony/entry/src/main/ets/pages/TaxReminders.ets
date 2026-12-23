import { PageGuide } from '../components/PageGuide';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { amountText, objectRecord, recordList, stringList, updateRecord } from '../core/Collaboration';
import { pickedValue, pickerDate } from '../core/DateFields';
import { checkedDashboard, taxDraft, taxEvents, taxIdentity, taxPath, taxPeriodProfile, taxRequest, taxStatus, TAX_API } from '../core/TaxReminders';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerStatus } from '../components/LedgerUI';
import { FormField } from '../components/FormFields';

const SECTIONS: string[] = ['申报日程', '催票清单', '分析建议'];

@Entry
@Component
struct TaxReminders {
  @StorageLink('locked') @Watch('visibilityChanged') private locked: boolean = true;
  @StorageLink('appVisible') @Watch('visibilityChanged') private visible: boolean = true;
  @StorageLink('safeLeft') private leftInset: number = 0;
  @StorageLink('safeRight') private rightInset: number = 0;
  @StorageLink('safeTop') private topInset: number = 0;
  @StorageLink('safeBottom') private bottomInset: number = 0;
  @State private data: DataRecord = {};
  @State private draft: DataRecord = {};
  @State private section: number = 0;
  @State private editing: boolean = false;
  @State private completed: boolean = false;
  @State private expanded: string = '';
  @State private limit: number = 6;
  @State private filter: string = '';
  @State private busy: string = '';
  @State private notice: string = '';
  @State private analysis: string = '';
  @State private failed: boolean = false;
  private generation: number = 0;
  private scope: string = '';
  private requestedEvent: string = '';
  @State private pinned: string = '';
  private scroll: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    const params = this.getUIContext().getRouter().getParams() as DataRecord;
    this.requestedEvent = params ? text(params, 'eventId') : '';
    this.refresh();
  }

  aboutToDisappear(): void {
    this.scope = '';
    this.clear();
  }

  private clear(): void {
    this.generation++;
    this.data = {};
    this.draft = {};
    this.editing = false;
    this.analysis = '';
    this.busy = '';
    this.notice = '';
    this.expanded = '';
    this.pinned = '';
  }

  private visibilityChanged(): void {
    if (this.locked || this.scope !== app.scope) {
      this.clear();
      this.scope = '';
    } else if (!this.visible) {
      this.generation++;
      this.busy = '';
      this.analysis = '';
    } else if (!this.editing) {
      this.refresh(text(this.data, 'month'));
    }
  }

  private valid(token: number): boolean {
    return !!this.scope && app.scope === this.scope && token === this.generation && !this.locked && this.visible;
  }

  private profile(): DataRecord {
    return objectRecord(this.data['profile']);
  }

  private evidence(): DataRecord {
    return objectRecord(this.data['evidence']);
  }

  private general(): boolean {
    return taxPeriodProfile(this.data)['vatType'] === 'general';
  }

  private events(): DataRecord[] {
    const events = taxEvents(this.data, this.completed);
    if (this.pinned) {
      const index = events.findIndex((row: DataRecord): boolean => text(row, 'id') === this.pinned);
      if (index > 0) {
        events.unshift(events.splice(index, 1)[0]);
      }
    }
    return events;
  }

  private invoices(): DataRecord[] {
    const rows = recordList(this.evidence()['rows']);
    return this.filter ? rows.filter((row: DataRecord): boolean => row[this.filter] === true) : rows;
  }

  private focusEvent(): void {
    if (!this.requestedEvent) {
      return;
    }
    const event = recordList(this.data['events']).find((row: DataRecord): boolean => text(row, 'id') === this.requestedEvent);
    if (event) {
      this.completed = event['done'] === true;
      this.expanded = this.requestedEvent;
      this.pinned = this.requestedEvent;
    }
    this.requestedEvent = '';
  }

  private showError(error: LedgerError): void {
    if (error.status === 401) {
      this.clear();
      app.lock();
      return;
    }
    if (error.status === 403 || error.status === 404) {
      this.clear();
    }
    this.failed = true;
    this.notice = error.status === 403 ? '请确认当前账号有财务权限，并核对工作台版本。' :
      error.status === 404 ? '工作台尚未支持税务提醒，请先更新服务。' :
      error.status === 409 ? '工作台状态有变化。请刷新后再核对，编辑中的设置请先取消。' :
      error.message || '暂时无法读取，请稍后重试。';
  }

  private async refresh(month: string = ''): Promise<void> {
    if (this.busy || this.editing || !this.valid(this.generation)) {
      return;
    }
    const token = ++this.generation;
    const client = app.client;
    this.busy = '正在读取税务日程…';
    this.analysis = '';
    this.failed = false;
    this.notice = '';
    try {
      const response = await client.workspaceGet(taxPath(month));
      if (this.valid(token) && client === app.client) {
        const next = checkedDashboard(response);
        if (text(this.data, 'month') !== text(next, 'month') ||
            taxPeriodProfile(next)['vatType'] !== taxPeriodProfile(this.data)['vatType']) {
          this.filter = '';
          this.limit = 6;
        }
        this.data = next;
        this.focusEvent();
      }
    } catch (failure) {
      if (this.valid(token) && client === app.client) {
        this.data = {};
        this.showError(failure as LedgerError);
      }
    } finally {
      if (token === this.generation) {
        this.busy = '';
      }
    }
  }

  private async submit(action: string, eventId: string = '', date: string = ''): Promise<void> {
    if (this.busy || !this.valid(this.generation)) {
      return;
    }
    const token = ++this.generation;
    const client = app.client;
    this.busy = action === 'analyze' ? '豆包正在核对汇总数据…' : '正在保存提醒…';
    this.analysis = '';
    this.failed = false;
    this.notice = '';
    try {
      const request = taxRequest(this.data, action, eventId, date, this.draft);
      const result = await client.workspacePost(TAX_API, request);
      if (!this.valid(token) || client !== app.client) {
        return;
      }
      if (action === 'analyze') {
        if (typeof result['analysis'] !== 'string' || !text(result, 'analysis').trim()) {
          throw new LedgerError('未取得有效分析，请稍后重试。', 422);
        }
        this.analysis = text(result, 'analysis');
        return;
      }
      this.data = checkedDashboard(result);
      if (action === 'configure') {
        this.completed = false;
        this.filter = '';
      }
      this.pinned = '';
      this.draft = {};
      this.editing = false;
      this.expanded = '';
      this.limit = 6;
      this.notice = '提醒已更新。实际申报及缴款请以税务机关回执为准。';
    } catch (failure) {
      if (this.valid(token) && client === app.client) {
        this.showError(failure as LedgerError);
      }
    } finally {
      if (token === this.generation) {
        this.busy = '';
      }
    }
  }

  private async confirmEvent(event: DataRecord, action: string, date: string = ''): Promise<void> {
    const token = this.generation;
    if (!this.valid(token) || this.busy || this.data['canConfigure'] !== true) {
      return;
    }
    const label = action === 'mark' ? (event['done'] === true ? '恢复待办' : '登记已核对') :
      date ? '调整至 ' + date : '恢复参考日';
    try {
      const answer = await this.getUIContext().getPromptAction().showDialog({
        title: label + '？',
        message: text(event, 'title') + ' · ' + text(event, 'period') + '\n仅更新本工作室提醒，不会申报或扣款。',
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: '确认', color: $r('app.color.accent') }]
      });
      if (answer.index === 1 && this.valid(token)) {
        await this.submit(action, text(event, 'id'), date);
      }
    } catch (_) {
      return;
    }
  }

  private pick(event?: DataRecord): void {
    const token = this.generation;
    if (!this.valid(token) || this.busy) {
      return;
    }
    try {
      this.getUIContext().showDatePickerDialog({
        start: new Date(2000, 0, 1), end: event ? new Date(2099, 11, 31) : pickerDate(text(this.data, 'today')),
        selected: pickerDate(event ? text(event, 'dueDate') : text(this.data, 'month'), !event),
        lunar: false, mode: event ? DatePickerMode.DATE : DatePickerMode.YEAR_AND_MONTH,
        onDateAccept: (chosen: Date) => {
          if (!this.valid(token)) {
            return;
          }
          if (event) {
            this.confirmEvent(event, 'date', pickedValue(chosen));
          } else {
            this.refresh(pickedValue(chosen, true));
          }
        }
      });
    } catch (_) {
      this.failed = true;
      this.notice = '暂时无法选择日期，请稍后重试。';
    }
  }

  private update(key: string, value: Object): void {
    this.draft = updateRecord(this.draft, key, value);
    if (key === 'vatType') {
      this.draft = updateRecord(this.draft, 'vatCycle', value === 'general' ? 'month' : 'quarter');
    }
  }

  private change(tab: number): void {
    this.section = tab;
    this.pinned = '';
    this.limit = 6;
    this.expanded = '';
    this.notice = '';
    this.filter = '';
    this.scroll.scrollEdge(Edge.Top);
  }

  private edit(enabled: boolean): void {
    this.editing = enabled;
    this.draft = enabled ? taxDraft(this.data) : {};
    this.notice = '';
    this.scroll.scrollEdge(Edge.Top);
  }

  private async cancelEdit(): Promise<void> {
    const token = this.generation;
    if (!this.valid(token) || this.busy) {
      return;
    }
    if (JSON.stringify(this.draft) !== JSON.stringify(taxDraft(this.data))) {
      try {
        const answer = await this.getUIContext().getPromptAction().showDialog({
          title: '放弃本次修改？', message: '已保存的提醒设置会保持不变。',
          buttons: [{ text: '继续编辑', color: $r('app.color.accent') }, { text: '放弃修改', color: $r('app.color.contract_danger') }]
        });
        if (answer.index !== 1 || !this.valid(token)) {
          return;
        }
      } catch (_) {
        return;
      }
    }
    this.edit(false);
  }

  onBackPress(): boolean {
    if (this.editing) {
      if (!this.busy) {
        this.cancelEdit();
      }
      return true;
    }
    return false;
  }

  @Builder
  hint(value: string) {
    Text(value).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  primary(label: string, action: () => void) {
    Button(label).width('100%').constraintSize({ minHeight: 48 }).fontSize(16)
      .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
      .enabled(!this.busy).onClick(action)
  }

  @Builder
  option(key: string, value: string, label: string) {
    Button(label).layoutWeight(1).constraintSize({ minHeight: 44 }).fontSize(14)
      .fontColor(this.draft[key] === value ? $r('app.color.accent') : $r('app.color.text_secondary'))
      .backgroundColor(this.draft[key] === value ? $r('app.color.accent_container') : $r('app.color.input_surface'))
      .accessibilityText(label + (this.draft[key] === value ? '，已选择' : ''))
      .onClick(() => { this.update(key, value); })
  }

  @Builder
  toggle(key: string, label: string) {
    Row({ space: 12 }) {
      Text(label).fontSize(16).layoutWeight(1).fontColor($r('app.color.text_primary'))
      Toggle({ type: ToggleType.Switch, isOn: this.draft[key] === true }).selectedColor($r('app.color.contract_action'))
        .accessibilityText(label).onChange((value: boolean) => { this.update(key, value); })
    }.width('100%').constraintSize({ minHeight: 44 })
  }

  @Builder
  settings() {
    this.hint('请按电子税务局的税费种认定填写。后续修改身份和申报周期从本月起生效，保留此前账月的规则。')
    this.hint('修改提醒不改变税率、账务或所得税优惠资格。')
    Column({ space: 12 }) {
      this.hint('增值税纳税人身份')
      Row({ space: 8 }) {
        this.option('vatType', 'general', '一般纳税人')
        this.option('vatType', 'small', '小规模纳税人')
      }.width('100%')
      this.hint('增值税申报周期')
      Row({ space: 8 }) {
        this.option('vatCycle', 'month', '按月')
        this.option('vatCycle', 'quarter', '按季')
      }.width('100%')
      this.hint('企业所得税预缴')
      Row({ space: 8 }) {
        this.option('citCycle', 'month', '按月')
        this.option('citCycle', 'quarter', '按季')
        this.option('citCycle', 'off', '不提醒')
      }.width('100%')
      Divider().color($r('app.color.contract_line'))
      this.toggle('pit', '个人所得税扣缴')
      this.toggle('stamp', '印花税（按季）')
      this.toggle('ad', '文化事业建设费')
      this.hint('单纯制片和广告发布须分别核实。请只打开适用的税费。')
      FormField({ label: '提前几天提醒（1 至 30 天）', value: text(this.draft, 'leadDays'), inputType: InputType.Number,
        onValueChange: (value: string) => { this.update('leadDays', value); } })
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  eventCard(event: DataRecord) {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text(text(event, 'dueDate')).fontSize(17).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).layoutWeight(1)
        LedgerStatus({ label: taxStatus(event), tone: ['overdue', 'today'].includes(text(event, 'status')) ?
          'danger' : text(event, 'status') === 'soon' ? 'warning' : '' })
      }.width('100%')
      Text(text(event, 'title')).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      this.hint(text(event, 'period') + ' · ' + text(event, 'source'))
      Button(this.expanded === text(event, 'id') ? '收起' : '查看事项').constraintSize({ minHeight: 44 })
        .width('100%').backgroundColor($r('app.color.input_surface')).fontColor($r('app.color.accent'))
        .onClick(() => { this.expanded = this.expanded === text(event, 'id') ? '' : text(event, 'id'); })
      if (this.expanded === text(event, 'id')) {
        this.hint(text(event, 'detail'))
        if (this.data['canConfigure'] === true) {
          this.primary(event['done'] === true ? '恢复待办' : '登记已核对', () => { this.confirmEvent(event, 'mark'); })
          Row({ space: 8 }) {
            Button('调整日期').constraintSize({ minHeight: 44 }).layoutWeight(1)
              .backgroundColor(Color.Transparent).fontColor($r('app.color.accent')).onClick(() => { this.pick(event); })
            if (objectRecord(this.profile()['dates'])[text(event, 'id')]) {
              Button('恢复参考日').constraintSize({ minHeight: 44 }).layoutWeight(1)
                .backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
                .onClick(() => { this.confirmEvent(event, 'date'); })
            }
          }.width('100%')
        }
      }
    }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface'))
  }

  @Builder
  timeline() {
    Row({ space: 12 }) {
      Text(this.completed ? '已登记' : '待办 ' + this.events().length).fontSize(19)
        .fontColor($r('app.color.text_primary')).fontWeight(FontWeight.Medium).layoutWeight(1)
      Button(this.completed ? '返回待办' : '已登记 ' + taxEvents(this.data, true).length).constraintSize({ minHeight: 44 })
        .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
        .onClick(() => { this.completed = !this.completed; this.limit = 6; this.expanded = ''; this.pinned = ''; })
    }.width('100%')
    this.hint('今天 ' + text(this.data, 'today') + ' · 参考日按电子税务局通知核实。内部催票节点不代表法定期限。')
    ForEach(this.events().slice(0, this.limit), (event: DataRecord) => {
      this.eventCard(event)
    }, (event: DataRecord) => JSON.stringify(event))
    if (!this.events().length) {
      LedgerEmpty({ title: this.completed ? '暂无登记记录' : '暂无提醒', subtitle: '请按核定情况核对纳税身份与周期。' })
    } else if (this.events().length > this.limit) {
      Button('更多日程').width('100%').constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
        .backgroundColor($r('app.color.surface')).onClick(() => { this.limit += 10; })
    }
  }

  @Builder
  evidenceList() {
    Row({ space: 8 }) {
      Text('核算月份').layoutWeight(1).fontSize(17).fontColor($r('app.color.text_primary'))
      Button(text(this.data, 'month')).constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
        .backgroundColor($r('app.color.accent_container')).onClick(() => { this.pick(); })
    }.width('100%')
    Column() {
      LedgerInfoRow({ label: text(this.evidence(), 'year') + ' 年待补凭证 · ' + text(this.evidence(), 'missingCount') + ' 笔',
        value: amountText(this.evidence()['missingFen']) })
      LedgerInfoRow({ label: '其中本季度待补凭证 · ' + text(this.evidence(), 'quarterMissingCount') + ' 笔',
        value: amountText(this.evidence()['quarterMissingFen']) })
      if (this.general()) {
        LedgerInfoRow({ label: '待确认进项 · ' + text(this.evidence(), 'pendingCount') + ' 笔',
          value: amountText(this.evidence()['pendingFen']) })
        LedgerInfoRow({ label: '增值税试算', value: amountText(this.evidence()['dueFen']) })
        LedgerInfoRow({ label: '符合条件且本期确认后最多减少', value: amountText(this.evidence()['possibleSavingFen']) })
        this.hint(text(this.evidence(), 'periodStart') + ' 至 ' + text(this.evidence(), 'asOf') +
          '。未及时确认可能增加当期现金支出，后续抵扣资格仍须核实。')
      }
      this.hint('截至 ' + text(this.evidence(), 'asOf') + '。' + text(this.evidence(), 'note'))
    }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
    Row({ space: 8 }) {
      ForEach(['', 'missing', 'pending'], (key: string) => {
        if (key !== 'pending' || this.general()) {
          Button(key === '' ? '全部' : key === 'missing' ? '待补' : '待确认').layoutWeight(1)
            .constraintSize({ minHeight: 44 }).fontSize(14)
            .fontColor(this.filter === key ? $r('app.color.accent') : $r('app.color.text_secondary'))
            .backgroundColor(this.filter === key ? $r('app.color.accent_container') : $r('app.color.surface'))
            .onClick(() => { this.filter = key; this.limit = 6; })
        }
      }, (key: string) => 'filter-' + key + '-' + text(taxPeriodProfile(this.data), 'vatType'))
    }.width('100%')
    ForEach(this.invoices().slice(0, this.limit), (row: DataRecord) => {
      Column({ space: 8 }) {
        Text(text(row, 'party') || text(row, 'title')).fontSize(17).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary')).width('100%')
        this.hint(text(row, 'date') + ' · ' + text(row, 'title'))
        Text(amountText(row['amountFen'])).fontSize(21).fontWeight(FontWeight.Medium).wordBreak(WordBreak.BREAK_ALL)
          .fontColor($r('app.color.text_primary')).width('100%')
        if (row['taxFen'] !== null && this.general()) {
          this.hint('已知税额 ' + amountText(row['taxFen']))
        }
        this.hint(text(row, 'reason'))
      }.padding(20).width('100%').backgroundColor($r('app.color.surface')).borderRadius(20)
    }, (row: DataRecord) => JSON.stringify(row))
    if (!this.invoices().length) {
      LedgerEmpty({ title: '此范围暂无待核对凭证' })
    } else if (this.invoices().length > this.limit) {
      Button('更多凭证').width('100%').constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
        .backgroundColor($r('app.color.surface')).onClick(() => { this.limit += 10; })
    }
  }

  @Builder
  advice() {
    Column({ space: 14 }) {
      LedgerHeading({ title: '核对建议', subtitle: text(this.data, 'month') + ' · 切换账月请到「催票清单」' })
      ForEach(stringList(this.data['tips']), (tip: string) => {
        this.hint(tip)
      }, (tip: string) => tip)
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    if (this.analysis) {
      Column({ space: 12 }) {
        LedgerHeading({ title: '豆包分析', subtitle: '建议供财务复核，不代替实际申报。' })
        Text(this.analysis).fontSize(16).lineHeight(25).fontColor($r('app.color.text_primary')).width('100%')
      }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
    }
    if (this.data['canAnalyze'] === true && this.data['canConfigure'] === true && taxPeriodProfile(this.data)['vatType'] !== 'unknown') {
      this.hint('点按后将本期汇总交给已连接的豆包分析，消耗服务额度。不会自动发信、入账或申报。')
      this.primary(this.analysis ? '重新分析' : '请豆包分析', () => { this.submit('analyze'); })
    } else {
      this.hint('请先设置纳税身份，由工作台主账号连接豆包或选择已获授权的服务后发起分析。')
    }
  }

  build() {
    Column() {
      Row() {
        LedgerBackButton({ onBack: () => {
          if (!this.onBackPress()) {
            this.getUIContext().getRouter().back();
          }
        } })
        Text(this.editing ? '提醒设置' : '税务提醒').layoutWeight(1).fontSize(22)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        PageGuide({ topic: 'tax' })
        if (!this.editing) {
          Button('刷新').constraintSize({ minHeight: 44 }).backgroundColor(Color.Transparent)
            .fontColor($r('app.color.accent')).enabled(!this.busy)
            .onClick(() => { this.refresh(text(this.data, 'month')); })
        }
      }.width('100%')
      if (this.visible && !this.locked && this.scope) {
        Scroll(this.scroll) {
          Column({ space: 14 }) {
            if (this.editing) {
              this.settings()
            } else if (this.data['profile']) {
              Row({ space: 8 }) {
                Text('当前 · ' + taxIdentity(this.profile())).fontSize(15).fontWeight(FontWeight.Medium)
                  .fontColor($r('app.color.text_primary')).layoutWeight(1)
                if (this.data['canConfigure'] === true) {
                  Button('提醒设置').constraintSize({ minHeight: 44 }).fontSize(14)
                    .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
                    .onClick(() => { this.edit(true); })
                }
              }.width('100%')
              Row({ space: 6 }) {
                ForEach(SECTIONS, (title: string, index: number) => {
                  Button(title).layoutWeight(1).constraintSize({ minHeight: 44 }).fontSize(14)
                    .fontColor(this.section === index ? $r('app.color.contract_on_action') : $r('app.color.text_secondary'))
                    .backgroundColor(this.section === index ? $r('app.color.contract_action') : $r('app.color.surface'))
                    .onClick(() => { this.change(index); })
                }, (title: string) => title)
              }.width('100%')
              if (this.section !== 0 && taxIdentity(taxPeriodProfile(this.data)) !== taxIdentity(this.profile())) {
                this.hint(text(this.data, 'month') + ' 适用 ' + taxIdentity(taxPeriodProfile(this.data)))
              }
              if (this.section === 0) {
                this.timeline()
              } else if (this.section === 1) {
                this.evidenceList()
              } else {
                this.advice()
              }
            }
          }.width('100%').padding({ top: 12, bottom: 20 }).enabled(!this.busy)
        }.width('100%').layoutWeight(1)
        if (this.busy || this.notice) {
          Text(this.busy || this.notice).fontSize(14).lineHeight(22).width('100%').margin({ bottom: 12 })
            .fontColor(this.failed ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
        }
        if (this.editing) {
          this.primary('保存提醒设置', () => { this.submit('configure'); })
        }
      }
    }.padding({ left: this.leftInset + 20, right: this.rightInset + 20, top: this.topInset + 8,
      bottom: this.bottomInset + 16 }).width('100%').height('100%').backgroundColor($r('app.color.canvas'))
  }
}
