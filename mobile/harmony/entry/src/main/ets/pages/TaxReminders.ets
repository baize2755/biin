import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { amountText, objectRecord, recordList, stringList, updateRecord } from '../core/Collaboration';
import { pickedValue, pickerDate } from '../core/DateFields';
import {
  checkedDashboard, taxCalendarChoice, TaxCalendarChoice, TAX_CALENDAR_CHOICES, taxDraft, taxEvents,
  taxIdentity, taxPath, taxPeriodProfile, taxRequest, taxSettingsAction, taxStatus, TAX_API
} from '../core/TaxReminders';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerInfoRow, statusInk } from '../components/LedgerUI';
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
  @StorageLink('taxCalendarEpoch') private taxCalendarEpoch: number = 0;
  @State private calendarExpanded: boolean = false;
  @State private data: DataRecord = {};
  @State private draft: DataRecord = {};
  @State private section: number = 0;
  @State private editing: boolean = false;
  @State private completed: boolean = false;
  @State private urgency: string = '';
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
    const month = params ? text(params, 'month') : '';
    this.refresh(/^20\d\d-(0[1-9]|1[012])$/.test(month) ? month : '');
  }

  aboutToDisappear(): void {
    this.scope = '';
    this.clear();
  }

  private clear(): void {
    this.generation++;
    this.data = {};
    this.draft = {};
    this.calendarExpanded = false;
    this.editing = false;
    this.analysis = '';
    this.busy = '';
    this.notice = '';
    this.expanded = '';
    this.pinned = '';
    this.urgency = '';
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
    const events = taxEvents(this.data, this.completed).filter((row: DataRecord): boolean =>
      this.completed || !this.urgency || this.urgency === text(row, 'status'));
    if (this.pinned) {
      const index = events.findIndex((row: DataRecord): boolean => text(row, 'id') === this.pinned);
      if (index > 0) {
        events.unshift(events.splice(index, 1)[0]);
      }
    }
    return events;
  }

  // The header always describes the live profile. A historical accounting
  // month may have a different VAT identity, displayed below the section tabs.
  private identityLabel(): string {
    const type = text(this.profile(), 'vatType');
    if (type === 'general') return '一般纳税人';
    if (type === 'small') return '小规模纳税人';
    return '纳税人身份待核对';
  }

  private cycleLabel(): string {
    const profile = this.profile();
    if (profile['vatType'] === 'general' || profile['vatType'] === 'small') {
      if (profile['vatCycle'] === 'quarter') return '增值税按季申报';
      if (profile['vatCycle'] === 'month') return '增值税按月申报';
    }
    return this.data['canConfigure'] === true ? '请在提醒设置中核对申报周期' : '请联系管理员核对申报周期';
  }

  private groupLabel(done: boolean): string {
    return (done ? '已登记 ' : '待办 ') + taxEvents(this.data, done).length;
  }

  private switchGroup(): void {
    if (this.busy || !this.valid(this.generation)) return;
    this.completed = !this.completed;
    this.urgency = '';
    this.limit = 6;
    this.expanded = '';
    this.pinned = '';
  }

  private countDue(status: string): number {
    return taxEvents(this.data, false).filter((event: DataRecord): boolean => text(event, 'status') === status).length;
  }

  private focusDue(status: string): void {
    if (this.busy || !this.valid(this.generation)) return;
    this.urgency = this.urgency === status ? '' : status;
    this.completed = false;
    this.limit = 6;
    this.expanded = '';
    this.pinned = '';
  }

  private eventTone(event: DataRecord): string {
    if (event['done'] === true) return 'success';
    const status = text(event, 'status');
    if (status === 'overdue' || status === 'today') return 'danger';
    return status === 'soon' ? 'warning' : 'neutral';
  }

  private eventContext(event: DataRecord): string {
    const period = text(event, 'period');
    const source = text(event, 'source');
    return period && source ? period + ' · ' + source : period || source;
  }

  private eventLabel(event: DataRecord): string {
    const detail = this.eventContext(event);
    return text(event, 'title') + '，' + text(event, 'dueDate') + '，' + taxStatus(event) +
      (detail ? '，' + detail : '') + (this.expanded === text(event, 'id') ? '，收起事项' : '，查看事项');
  }

  private toggleEvent(event: DataRecord): void {
    if (this.busy || !this.valid(this.generation)) return;
    const id = text(event, 'id');
    this.expanded = this.expanded === id ? '' : id;
  }

  private invoices(): DataRecord[] {
    const rows = recordList(this.evidence()['rows']);
    return this.filter ? rows.filter((row: DataRecord): boolean => row[this.filter] === true) : rows;
  }

  private focusEvent(): void {
    if (!this.requestedEvent) {
      return;
    }
    if (this.requestedEvent === 'evidence') this.change(1);
    if (this.requestedEvent === 'settings' && this.data['canConfigure'] === true) this.edit(true);
    const event = recordList(this.data['events']).find((row: DataRecord): boolean => text(row, 'id') === this.requestedEvent);
    if (event) {
      this.urgency = '';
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
      const saved = checkedDashboard(result);
      if (request['calendar'] && JSON.stringify(taxCalendarChoice(saved)) !== JSON.stringify(request['calendar'])) {
        throw new LedgerError('工作台未确认日历设置。请更新工作台后刷新核对。', 422);
      }
      this.data = saved;
      app.sessionViews.forget(app.scope, 'calendar');
      app.sessionViews.forget(app.scope, 'brief');
      app.sessionViews.forget(app.scope, 'taxSummary');
      this.taxCalendarEpoch++;
      if (action === 'configure') {
        this.completed = false;
        this.filter = '';
      }
      this.pinned = '';
      this.draft = {};
      this.editing = false;
      this.expanded = '';
      this.limit = 6;
      this.notice = action === 'calendar' ? (taxCalendarChoice(saved)['enabled'] === true ?
        '已更新全局日历和待办。' : '已从全局日历和待办隐藏，原提醒和所选类别已保留。') :
        '提醒已更新。实际申报及缴款请以税务机关回执为准。';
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

  private calendarKinds(): string[] {
    return stringList(objectRecord(this.draft['calendar'])['kinds']);
  }

  private updateCalendar(enabled: boolean, key: string = '', selected: boolean = false): void {
    if (!this.valid(this.generation) || this.busy || !this.editing || this.data['canConfigure'] !== true ||
        !this.draft['calendar']) {
      return;
    }
    let kinds = this.calendarKinds();
    if (key) {
      if (!enabled || objectRecord(this.draft['calendar'])['enabled'] !== true ||
          !TAX_CALENDAR_CHOICES.some((choice: TaxCalendarChoice): boolean => choice.key === key)) {
        return;
      }
      if (selected === kinds.includes(key)) {
        return;
      }
      if (selected) {
        kinds.push(key);
      } else {
        kinds.splice(kinds.indexOf(key), 1);
      }
    } else {
      this.calendarExpanded = enabled;
      if (enabled && !kinds.length) {
        kinds = TAX_CALENDAR_CHOICES.map((choice: TaxCalendarChoice): string => choice.key);
      }
    }
    const calendar: DataRecord = { 'enabled': enabled, 'kinds': kinds };
    const input: DataRecord = { 'calendar': calendar };
    this.update('calendar', taxCalendarChoice(input));
  }

  private selectCalendarGroup(): void {
    if (!this.valid(this.generation) || this.busy || !this.editing || this.data['canConfigure'] !== true ||
        objectRecord(this.draft['calendar'])['enabled'] !== true) {
      return;
    }
    const kinds: string[] = this.calendarKinds().length === TAX_CALENDAR_CHOICES.length ? [] :
      TAX_CALENDAR_CHOICES.map((choice: TaxCalendarChoice): string => choice.key);
    const calendar: DataRecord = { 'enabled': true, 'kinds': kinds };
    this.update('calendar', calendar);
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
    this.calendarExpanded = false;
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
  calendarSettings() {
    Column({ space: 8 }) {
      Row({ space: 12 }) {
        Text('加入全局日历和待办').fontSize(16).lineHeight(24).fontWeight(FontWeight.Medium)
          .layoutWeight(1).fontColor($r('app.color.text_primary'))
        Toggle({ type: ToggleType.Switch, isOn: objectRecord(this.draft['calendar'])['enabled'] === true })
          .selectedColor($r('app.color.contract_action')).accessibilityText('加入全局日历和待办')
          .onChange((enabled: boolean) => { this.updateCalendar(enabled); })
      }.width('100%').constraintSize({ minHeight: 44 })
      if (objectRecord(this.draft['calendar'])['enabled'] === true) {
        this.hint('有权限的成员可在日历查看适用事项。临近或已过参考日的未登记事项进入首页待办。')
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 8 }) {
            Text(this.calendarExpanded ? '收起范围' : '选择事项').fontSize(15).layoutWeight(1).textAlign(TextAlign.Start)
              .fontColor($r('app.color.text_primary'))
            Text('已选 ' + this.calendarKinds().length + ' 类').fontSize(14).fontColor($r('app.color.accent'))
            SymbolGlyph(this.calendarExpanded ? $r('sys.symbol.chevron_down') : $r('sys.symbol.chevron_right'))
              .fontSize(14).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
          }.width('100%')
        }.width('100%').constraintSize({ minHeight: 48 }).padding(0).backgroundColor(Color.Transparent)
          .accessibilityText((this.calendarExpanded ? '收起' : '展开') + '提醒类别，已选 ' + this.calendarKinds().length + ' 项')
          .onClick(() => { this.calendarExpanded = !this.calendarExpanded; })
        if (this.calendarExpanded) {
          Divider().color($r('app.color.contract_line'))
          ForEach(TAX_CALENDAR_CHOICES, (choice: TaxCalendarChoice) => {
            Row({ space: 12 }) {
              Text(choice.label).fontSize(15).lineHeight(22).layoutWeight(1).fontColor($r('app.color.text_primary'))
                .accessibilityLevel('no').onClick(() => {
                  this.updateCalendar(true, choice.key, !this.calendarKinds().includes(choice.key));
                })
              Checkbox({ name: choice.key }).select(this.calendarKinds().includes(choice.key))
                .selectedColor($r('app.color.contract_action')).accessibilityText(choice.label)
                .onChange((checked: boolean) => { this.updateCalendar(true, choice.key, checked); })
            }.width('100%').constraintSize({ minHeight: 44 })
          }, (choice: TaxCalendarChoice) => choice.key)
          Row({ space: 8 }) {
            Text('不公开到大屏，不占用档期。').fontSize(13).lineHeight(20)
              .fontColor($r('app.color.text_secondary')).layoutWeight(1)
            Button(this.calendarKinds().length === TAX_CALENDAR_CHOICES.length ? '清空选择' : '全部选择')
              .constraintSize({ minHeight: 44 }).fontSize(14).fontColor($r('app.color.accent'))
              .backgroundColor(Color.Transparent).onClick(() => { this.selectCalendarGroup(); })
          }.width('100%')
        }
        if (this.calendarKinds().length === 0) {
          this.hint('请至少选择一类事项，或关闭上方开关。')
        }
      } else {
        this.hint('关闭后，税务提醒仍可在这里查看。再次开启会保留上次选择。')
      }
    }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
  }

  @Builder
  settings() {
    if (this.data['canConfigure'] === true && this.draft['calendar']) {
      this.calendarSettings()
    }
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
  profileHeader() {
    Row({ space: 12 }) {
      Column({ space: 5 }) {
        Text(this.identityLabel()).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          .width('100%').maxLines(1).minFontSize('15vp').maxFontSize(22)
        Text(this.cycleLabel()).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        .accessibilityGroup(true).accessibilityText('当前纳税身份，' + this.identityLabel() + '，' + this.cycleLabel())
      if (this.data['canConfigure'] === true) {
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 5 }) {
            SymbolGlyph($r('sys.symbol.gearshape')).fontSize(17).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
            Text('提醒设置').fontColor($r('app.color.accent')).layoutWeight(1).maxLines(1).minFontSize('12vp').maxFontSize(15)
          }.width('100%')
        }.width(86).constraintSize({ minHeight: 44 }).padding(0).backgroundColor(Color.Transparent)
          .accessibilityText('提醒设置').onClick(() => { this.edit(true); })
      }
    }.width('100%').margin({ top: 4 })
  }

  @Builder
  sectionChoice(label: string, isSelected: () => boolean, choose: () => void) {
    Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      Column({ space: 9 }) {
        Text(label).maxLines(1).minFontSize('13vp').maxFontSize(16).width('100%').textAlign(TextAlign.Center)
          .fontWeight(isSelected() ? FontWeight.Medium : FontWeight.Regular)
          .fontColor(isSelected() ? $r('app.color.accent') : $r('app.color.text_secondary'))
        Row().width(24).height(3).borderRadius(2).backgroundColor(isSelected() ? $r('app.color.accent') : Color.Transparent)
          .accessibilityLevel('no')
      }.width('100%').alignItems(HorizontalAlign.Center)
    }.layoutWeight(1).constraintSize({ minHeight: 48 }).padding({ top: 10, bottom: 5, left: 0, right: 0 })
      .backgroundColor(Color.Transparent).accessibilityText(label).accessibilitySelected(isSelected()).onClick(choose)
  }

  @Builder
  sections() {
    Row() {
      ForEach(SECTIONS, (label: string, index: number) => {
        this.sectionChoice(label, (): boolean => this.section === index, () => { this.change(index); })
      }, (label: string) => label)
    }.width('100%')
  }

  @Builder
  eventCard(event: DataRecord) {
    Column() {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Row({ space: 10 }) {
          Column({ space: 7 }) {
            Text(text(event, 'title')).fontSize(18).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.text_primary')).width('100%')
            Flex({ wrap: FlexWrap.Wrap, alignItems: ItemAlign.Center }) {
              Text(text(event, 'dueDate')).fontSize(14).fontColor($r('app.color.text_secondary')).margin({ right: 12 })
              Text(taxStatus(event)).fontSize(14).fontWeight(FontWeight.Medium).fontColor(statusInk(this.eventTone(event)))
                .padding({ left: 9, right: 9, top: 4, bottom: 4 }).borderRadius(10)
                .backgroundColor(this.eventTone(event) === 'danger' ? $r('app.color.contract_danger_surface') :
                  this.eventTone(event) === 'warning' ? $r('app.color.warning_surface') : $r('app.color.input_surface'))
            }.width('100%')
            if (this.eventContext(event)) {
              Text(this.eventContext(event)).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
            }
          }.alignItems(HorizontalAlign.Start).layoutWeight(1)
          SymbolGlyph(this.expanded === text(event, 'id') ? $r('sys.symbol.chevron_down') : $r('sys.symbol.chevron_right'))
            .fontSize(15).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }.width('100%').padding({ top: 18, bottom: 18 })
      }.width('100%').constraintSize({ minHeight: 48 }).padding(0).backgroundColor(Color.Transparent)
        .accessibilityGroup(true).accessibilityText(this.eventLabel(event)).onClick(() => { this.toggleEvent(event); })
      if (this.expanded === text(event, 'id')) {
        Column({ space: 12 }) {
          if (event['calendarSelected'] === true) {
            this.hint('已加入全局日历')
          }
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
        }.width('100%').padding({ bottom: 16 })
      }
    }.width('100%')
  }

  @Builder
  deadlineCount(status: string, label: string, color: Resource) {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 4 }) {
        Text(String(this.countDue(status))).fontSize(25).fontWeight(FontWeight.Bold)
          .fontColor(this.countDue(status) ? color : $r('app.color.text_secondary'))
        Text(label).fontSize(14).fontColor($r('app.color.text_primary'))
      }.width('100%')
    }.padding({ top: 12, bottom: 12 }).layoutWeight(1).borderRadius(16)
      .backgroundColor(this.urgency === status ? $r('app.color.accent_container') : $r('app.color.surface'))
      .accessibilitySelected(this.urgency === status)
      .accessibilityText(label + '，' + String(this.countDue(status)) + ' 项，点按筛选')
      .onClick(() => { this.focusDue(status); })
  }

  @Builder
  timeline() {
    Column({ space: 8 }) {
      Row({ space: 12 }) {
        Text(this.groupLabel(this.completed)).fontWeight(FontWeight.Medium).layoutWeight(1)
          .fontColor($r('app.color.text_primary')).maxLines(1).minFontSize('14vp').maxFontSize(20)
        Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
          Row({ space: 5 }) {
            Text(this.groupLabel(!this.completed)).fontColor($r('app.color.accent')).textAlign(TextAlign.End)
              .layoutWeight(1).maxLines(1).minFontSize('12vp').maxFontSize(15)
            SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(13).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          }.width('100%')
        }.width('44%').constraintSize({ minHeight: 44 }).padding(0).backgroundColor(Color.Transparent)
          .accessibilityText('查看' + this.groupLabel(!this.completed) + '项').onClick(() => { this.switchGroup(); })
      }.width('100%')
      if (!this.completed) {
        Row({ space: 8 }) {
          this.deadlineCount('overdue', '已逾期', $r('app.color.contract_danger'))
          this.deadlineCount('today', '今天', $r('app.color.warning_text'))
          this.deadlineCount('soon', '临近', $r('app.color.accent'))
        }.width('100%')
        if (this.urgency) {
          Button('显示全部待办').constraintSize({ minHeight: 44 }).fontSize(14)
            .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).onClick(() => { this.focusDue(''); })
        }
      }
      Row({ space: 6 }) {
        SymbolGlyph($r('sys.symbol.calendar')).fontSize(15).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        Text('今天 ' + text(this.data, 'today')).fontSize(14).fontColor($r('app.color.text_secondary')).layoutWeight(1)
      }.width('100%')
      Text('请按电子税务局通知核实参考日。内部催票节点不代表法定期限。')
        .fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
    }.width('100%').alignItems(HorizontalAlign.Start)
    if (!this.events().length) {
      LedgerEmpty({ title: this.completed ? '暂无登记记录' : this.urgency ? '这一组没有待办' : '暂无提醒',
        subtitle: this.urgency ? '点「显示全部待办」查看其他日期。' : '请按核定情况核对纳税身份与周期。' })
    } else {
      Column({ space: 10 }) {
        ForEach(this.events().slice(0, this.limit), (event: DataRecord) => {
          Column() { this.eventCard(event) }.width('100%').padding({ left: 16, right: 16 }).borderRadius(18)
            .backgroundColor($r('app.color.surface'))
        }, (event: DataRecord, index: number) => index + '-' + JSON.stringify(event))
      }.width('100%')
      if (this.events().length > this.limit) {
        Button('更多日程').width('100%').constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
          .backgroundColor(Color.Transparent).onClick(() => { this.limit += 10; })
      }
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
          this.sectionChoice(key === '' ? '全部' : key === 'missing' ? '待补' : '待确认', (): boolean => this.filter === key,
            () => { this.filter = key; this.limit = 6; })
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

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => {
        if (!this.onBackPress()) {
          this.getUIContext().getRouter().back();
        }
      } })
      Text(this.editing ? '提醒设置' : '税务提醒').layoutWeight(1).maxLines(1).minFontSize(14).maxFontSize(20)
        .textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: 'tax' })
      if (!this.editing) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21)
            .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .accessibilityText('刷新').enabled(!this.busy)
          .onClick(() => { this.refresh(text(this.data, 'month')); })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (this.visible && !this.locked && this.scope) {
            Scroll(this.scroll) {
              Column({ space: 14 }) {
                if (this.editing) {
                  this.settings()
                } else if (this.data['profile']) {
                  this.profileHeader()
                  this.sections()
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
              }.width('100%').padding({ top: this.topInset + TITLE_BAR_HEIGHT + 12, bottom: 20 }).enabled(!this.busy)
            }.width('100%').layoutWeight(1).align(Alignment.Top)
            if (this.busy || this.notice) {
              Text(this.busy || this.notice).fontSize(14).lineHeight(22).width('100%').margin({ bottom: 12 })
                .fontColor(this.failed ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
            }
            if (this.editing) {
              this.primary('保存提醒设置', () => { this.submit(taxSettingsAction(this.data, this.draft)); })
            }
          }
        }.width('100%').height('100%').padding({ left: 20, right: 20, bottom: this.bottomInset + 16 })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .titleMode(HdsNavigationTitleMode.MINI).hideBackButton(true)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scroll])
        .backgroundColor(Color.Transparent)
    }.width('100%').height('100%')
      .padding({ left: this.leftInset, right: this.rightInset })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.30]] })
  }
}
