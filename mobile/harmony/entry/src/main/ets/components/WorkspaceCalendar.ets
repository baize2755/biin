import { glassButtonMaterial } from './HarmonyChrome';
import { PageGuide } from './PageGuide';
import { homeText } from '../core/Today';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { pickerDate, pickedValue } from '../core/DateFields';
import {
  CalendarDay, CalendarWeek, WEEKDAYS, chinaToday, monthLabel, scheduleDayLabel, scheduleTone,
  validDisplayDay, shiftMonth
} from '../core/ProjectDisplay';
import {
  PersonalScheduleForm, WorkspaceCalendarData, WORKSPACE_CALENDAR_KINDS, personalScheduleForm,
  personalScheduleCommand, workspaceCalendarConflict, workspaceCalendarData, workspaceCalendarDay, workspaceCalendarEvents,
  workspaceCalendarKind, workspaceCalendarMonth, workspaceCalendarMove, workspaceCalendarRange,
  workspaceCalendarSource, workspaceCalendarWeek, workspaceCalendarWeekday
} from '../core/WorkspaceCalendar';
import { FormDate, FormField, FormNote } from './FormFields';
import { LedgerHeading } from './LedgerUI';

@Component
export struct WorkspaceCalendar {
  @Prop masked: boolean = false;
  @Prop compact: boolean = false;
  @Prop @Watch('activeChanged') active: boolean = true;
  @Prop @Watch('receiveDay') requestedDay: string = '';
  @Prop @Watch('receiveDay') requestedEpoch: number = 0;
  @StorageLink('dataEpoch') @Watch('accountChanged') dataEpoch: number = 0;
  @StorageLink('taxCalendarEpoch') @Watch('taxCalendarChanged') private taxCalendarEpoch: number = 0;
  @StorageLink('locked') @Watch('accountChanged') locked: boolean = true;
  @State private selectedDate: string = chinaToday();
  @State private viewMode: string = 'month';
  @State private kindFilter: string = '';
  @State private rows: DataRecord[] = [];
  @State private people: DataRecord[] = [];
  @State private selectedMember: string = '';
  @State private hold: boolean = false;
  private taskRevision: number = -1;
  private viewedRevision: number = -1;
  @State private loaded: boolean = false;
  @State private loading: boolean = false;
  @State private cachedOnly: boolean = false;
  @State private saving: boolean = false;
  @State private error: string = '';
  @State private warning: string = '';
  @State private notice: string = '';
  @State private detail: DataRecord = {};
  @State private sheetOpen: boolean = false;
  @State private editing: boolean = false;
  @State private editorError: string = '';
  @State private draft: PersonalScheduleForm = personalScheduleForm(chinaToday());

  private live: boolean = false;
  private requestId: number = 0;
  private operationId: number = 0;
  private sheetId: number = 0;
  private sourceScope: string = '';
  private lastRequestedDay: string = '';
  private lastRequestedEpoch: number = -1;
  private personalVersion: number = -1;
  private cachedDetail: boolean = false;
  private viewedVersion: number = -1;
  private editedVersion: number = -1;
  private originalDraft: string = '';
  private dateOpen: boolean = false;

  onOpen: (day: string) => void = (_day: string): void => {};
  onProject?: (id: string) => void;
  onOrders?: () => void;
  onTax?: (eventId: string) => void;

  aboutToAppear(): void {
    this.live = true;
    this.receiveDay();
    this.accountChanged();
  }

  aboutToDisappear(): void {
    this.live = false;
    this.clear();
  }

  private clear(): void {
    this.requestId += 1;
    this.operationId += 1;
    this.sourceScope = '';
    this.loading = false;
    this.saving = false;
    this.notice = '';
    this.error = '';
    this.clearRows();
  }

  private accountChanged(): void {
    if (this.locked || this.sourceScope !== app.scope) {
      this.clear();
      this.selectedDate = chinaToday();
      this.viewMode = 'month';
      this.kindFilter = '';
      this.lastRequestedDay = '';
      this.lastRequestedEpoch = -1;
      if (this.locked) return;
      this.sourceScope = app.scope;
      this.receiveDay();
    }
    if (this.active && this.live) this.loadCalendar();
  }

  private async taxCalendarChanged(): Promise<void> {
    if (this.locked || !this.live || !app.scope || this.sourceScope !== app.scope) {
      return;
    }
    this.requestId++;
    this.loading = false;
    this.rows = this.rows.filter((row: DataRecord): boolean => text(row, 'kind') !== 'tax');
    if (text(this.detail, 'kind') === 'tax') {
      this.hideSheet();
    }
    if (this.active) {
      await this.loadCalendar();
    }
  }

  private activeChanged(): void {
    if (!this.active) {
      this.requestId += 1;
      this.loading = false;
      // The other tab can change or lose access to the same calendar.
      if (!this.editing && !this.saving) this.clearRows();
      return;
    }
    this.accountChanged();
  }

  private receiveDay(): void {
    if (this.compact || this.locked || !validDisplayDay(this.requestedDay) ||
        (this.lastRequestedDay === this.requestedDay && this.lastRequestedEpoch === this.requestedEpoch)) return;
    this.lastRequestedDay = this.requestedDay;
    this.lastRequestedEpoch = this.requestedEpoch;
    this.selectedDate = this.requestedDay;
  }

  private clearRows(): void {
    this.rows = [];
    this.people = [];
    this.taskRevision = -1;
    this.loaded = false;
    this.cachedOnly = false;
    this.personalVersion = -1;
    this.warning = '';
    this.hideSheet();
  }

  private showCalendar(data: WorkspaceCalendarData, cached: boolean): void {
    this.rows = data.events;
    this.warning = data.warning;
    this.personalVersion = data.personalVersion;
    this.loaded = true;
    this.cachedOnly = cached;
    // A displayed detail is read-only until a live response confirms it.
    // Keep in-progress drafts and their original CAS version untouched.
    if (!cached && this.sheetOpen && !this.editing && !this.saving) {
      const id = text(this.detail, 'id');
      const event = data.events.find((row: DataRecord) => text(row, 'id') === id);
      if (!event) this.hideSheet();
      else if (this.cachedDetail) this.openEvent(event);
    }
  }

  private async loadCalendar(): Promise<void> {
    if (!this.active || !this.live || this.locked || !app.scope) return;
    const request = ++this.requestId;
    const scope = app.scope;
    const client = app.client;
    const key = 'calendar';
    const ticket = app.sessionViews.begin(scope, key);
    const current = (): boolean => this.live && this.active && !this.locked && app.scope === scope &&
      app.client === client && request === this.requestId;
    this.loading = true;
    this.error = '';
    try {
      if (!this.loaded) {
        const previous = app.sessionViews.read(scope, key);
        if (previous && previous['taxEpoch'] === this.taxCalendarEpoch) {
          this.showCalendar(workspaceCalendarData(previous), true);
        }
      }
      const reply = await client.workspaceGet('/ledger/api/calendar/state');
      if (!current() || !app.sessionViews.current(scope, key, ticket)) return;
      const data: WorkspaceCalendarData = workspaceCalendarData(reply);
      // Share only the validated schedule. The raw response also contains
      // private display aliases and server-side sharing configuration.
      const safe: DataRecord = { 'events':data.events, 'personalVersion':data.personalVersion, 'warning':data.warning,
        'taxEpoch':this.taxCalendarEpoch };
      app.sessionViews.save(scope, key, ticket, safe);
      // Names and assignment controls are kept only for the active live view.
      this.people = Array.isArray(reply['participants']) ? reply['participants'] as DataRecord[] : [];
      this.taskRevision = typeof reply['revision'] === 'number' && Array.isArray(reply['participants']) ?
        Number(reply['revision']) : -1;
      this.showCalendar(data, false);
    } catch (failure) {
      if (!app.sessionViews.current(scope, key, ticket)) return;
      const err = failure as LedgerError;
      const denied = [401, 403, 404].includes(err.status);
      if (denied) app.sessionViews.forget(scope, key);
      if (!current()) return;
      if (denied) this.clearRows();
      if (err.status === 401) app.lock();
      else {
        this.error = err.status === 403 ? '当前账号无权查看工作室日历，可在项目内查看已授权排期。' :
          err.status === 404 ? '当前工作台尚未提供全局日历，请核对服务版本。' :
          this.loaded ? '暂未同步，当前显示上次的日程。' : err.message;
      }
    } finally {
      if (request === this.requestId) this.loading = false;
    }
  }

  private mayWrite(): boolean {
    if (this.locked || !this.loaded || this.cachedOnly || app.offline) return false;
    try {
      const grants = JSON.parse(app.client.session.permissionKey) as string[][];
      return grants[1].includes('project.write');
    } catch (_) { return false; }
  }

  private mode(): string { return this.compact ? 'week' : this.viewMode; }

  private currentEvents(): DataRecord[] {
    return this.kindFilter ? this.rows.filter((event: DataRecord) => text(event, 'kind') === this.kindFilter) : this.rows;
  }

  private dayEvents(date: string): DataRecord[] {
    return workspaceCalendarEvents(this.currentEvents(), date);
  }

  private monthEvents(): DataRecord[] {
    const month = this.selectedDate.slice(0, 7);
    const next = shiftMonth(month, 1);
    const end = next === month ? month + '-31' : workspaceCalendarDay(next + '-01', -1);
    return workspaceCalendarEvents(this.currentEvents(), month + '-01', end);
  }

  private agendaEvents(): DataRecord[] {
    if (this.mode() === 'list') return this.monthEvents();
    const rows = this.dayEvents(this.selectedDate);
    return this.compact ? rows.slice(0, 3) : rows;
  }

  private pendingEvents(): DataRecord[] {
    return this.currentEvents().filter((event: DataRecord) => !text(event, 'start') && event['editable'] === true);
  }

  private move(offset: number): void {
    this.selectedDate = workspaceCalendarMove(this.selectedDate, this.mode(), offset);
  }

  private select(date: string): void {
    if (validDisplayDay(date)) this.selectedDate = date;
  }

  private pickDate(target: string): void {
    if (!this.live || this.locked || this.dateOpen || this.saving) return;
    const scope = app.scope;
    const editor = this.sheetId;
    const selected = target === 'start' ? this.draft.start : target === 'end' ? this.draft.end : this.selectedDate;
    this.dateOpen = true;
    try {
      this.getUIContext().showDatePickerDialog({
        start: new Date(2000, 0, 1, 12), end: new Date(2099, 11, 31, 12), selected: pickerDate(selected),
        lunar: false, showTime: false, mode: DatePickerMode.DATE,
        onDateAccept: (date: Date) => {
          if (!this.live || this.locked || app.scope !== scope || editor !== this.sheetId) return;
          const value = pickedValue(date);
          if (!validDisplayDay(value)) return;
          if (target === 'start') {
            if (this.draft.end < value) this.draft.end = value;
            this.draft.start = value;
          } else if (target === 'end') this.draft.end = value;
          else this.select(value);
        },
        onDidDisappear: () => { this.dateOpen = false; }
      });
    } catch (_) {
      this.dateOpen = false;
    }
  }

  private openEvent(event: DataRecord): void {
    if (this.locked || !this.loaded) return;
    this.cachedDetail = this.cachedOnly;
    this.sheetId += 1;
    this.detail = event;
    this.viewedRevision = this.taskRevision;
    this.selectedMember = text(event, 'assigneeId');
    this.hold = event['tentative'] === true;
    this.viewedVersion = this.personalVersion;
    this.editorError = '';
    this.editing = false;
    this.sheetOpen = true;
  }

  private editPersonal(event: DataRecord = {}): void {
    if (!this.mayWrite() || this.saving) return;
    this.sheetId += 1;
    this.detail = event;
    this.draft = personalScheduleForm(this.selectedDate, event);
    this.originalDraft = JSON.stringify(this.draft);
    this.editedVersion = this.draft.id ? this.viewedVersion : this.personalVersion;
    this.editorError = '';
    this.editing = true;
    this.sheetOpen = true;
  }

  private hideSheet(): void {
    this.sheetId += 1;
    this.sheetOpen = false;
    this.editing = false;
    this.detail = {};
    this.draft = personalScheduleForm(chinaToday());
    this.originalDraft = '';
    this.viewedVersion = -1;
    this.viewedRevision = -1;
    this.selectedMember = '';
    this.hold = false;
    this.editedVersion = -1;
    this.editorError = '';
  }

  private async closeSheet(action?: DismissSheetAction): Promise<void> {
    if (this.saving) return;
    const id = this.sheetId;
    if ((this.editing && this.originalDraft !== JSON.stringify(this.draft)) || this.assignmentChanged()) {
      try {
        const answer = await this.getUIContext().getPromptAction().showDialog({
          title: '放弃日程修改？',
          buttons: [{ text:'继续编辑', color:$r('app.color.text_secondary') },
            { text:'放弃', color:$r('app.color.contract_danger') }]
        });
        if (answer.index !== 1) return;
      } catch (_) { return; }
    }
    if (id !== this.sheetId) return;
    if (action) action.dismiss();
    this.hideSheet();
  }

  private async removePersonal(): Promise<void> {
    if (!this.mayWrite() || this.saving || text(this.detail, 'kind') !== 'personal') return;
    const row = this.detail;
    const version = this.viewedVersion;
    const sheet = this.sheetId;
    try {
      const answer = await this.getUIContext().getPromptAction().showDialog({
        title: '删除个人日程？', message:'删除后将从工作室日历移除。',
        buttons: [{ text:'取消', color:$r('app.color.text_secondary') },
          { text:'删除', color:$r('app.color.contract_danger') }]
      });
      if (answer.index !== 1 || sheet !== this.sheetId) return;
      await this.commitPersonal(personalScheduleCommand(personalScheduleForm(this.selectedDate, row), version, true), true);
    } catch (failure) {
      if (sheet === this.sheetId) this.editorError = (failure as Error).message;
    }
  }

  private async savePersonal(): Promise<void> {
    if (!this.mayWrite() || this.saving || !this.editing) return;
    try {
      await this.commitPersonal(personalScheduleCommand(this.draft, this.editedVersion), false);
    } catch (failure) {
      this.editorError = (failure as Error).message;
    }
  }

  private async commitPersonal(command: DataRecord, remove: boolean): Promise<void> {
    if (!this.live || this.locked || this.saving || !this.mayWrite()) return;
    const scope = app.scope;
    const client = app.client;
    const mutation = ++this.operationId;
    this.saving = true;
    this.editorError = '';
    try {
      const reply = await client.workspacePost('/ledger/api/calendar/personal', command);
      if (reply['ok'] !== true) throw new LedgerError('尚未取得保存确认，请刷新日历核对。', 422);
      if (app.client !== client || app.scope !== scope) return;
      app.sessionViews.forget(scope, 'calendar');
      app.sessionViews.forget(scope, 'brief');
      if (!this.live || this.locked || mutation !== this.operationId) return;
      this.clearRows();
      if (!remove) this.select(text(command, 'start'));
      this.notice = remove ? '日程已删除' : '日程已保存';
      await this.loadCalendar();
    } catch (failure) {
      if (!this.live || this.locked || app.client !== client || app.scope !== scope || mutation !== this.operationId) return;
      const err = failure as LedgerError;
      if (err.status === 401) app.lock();
      else this.editorError = err.status === 409 ? '云端日程已更新。请关闭后刷新日历，再核对并重试。' : err.message;
    } finally {
      if (mutation === this.operationId) this.saving = false;
    }
  }

  private canAssign(): boolean {
    return this.mayWrite() && !this.cachedDetail && this.viewedRevision >= 0 && this.detail['editable'] === true &&
      text(this.detail, 'kind') === 'task' && !!text(this.detail, 'start') && this.people.length > 0;
  }

  private assignmentChanged(): boolean {
    return this.canAssign() && (this.selectedMember !== text(this.detail, 'assigneeId') ||
      this.hold !== (this.detail['tentative'] === true));
  }

  private personLabel(id: string): string {
    if (!id) return '未指派';
    const member = this.people.find((row: DataRecord): boolean => text(row, 'id') === id);
    return member ? text(member, 'name') : '请核对负责人';
  }

  private memberOptions(): SelectOption[] {
    const list: SelectOption[] = [{ value: '未指派' }];
    for (const person of this.people) list.push({ value: text(person, 'name') });
    return list;
  }

  private async updateAssignment(): Promise<void> {
    if (this.saving || !this.live || !this.assignmentChanged()) return;
    const scope = app.scope;
    const client = app.client;
    const mutation = ++this.operationId;
    const command: DataRecord = { 'projectId': text(this.detail, 'projectId'), 'id': text(this.detail, 'ref'),
      'revision': this.viewedRevision, 'start': text(this.detail, 'start'), 'end': text(this.detail, 'end'),
      'scope': 'one', 'assigneeId': this.selectedMember, 'tentative': this.hold };
    this.saving = true;
    this.editorError = '';
    try {
      const reply = await client.workspacePost('/ledger/api/calendar/task', command);
      if (reply['ok'] !== true) throw new LedgerError('请刷新后核对排期。');
      if (app.client !== client || app.scope !== scope) return;
      app.sessionViews.forget(scope, 'calendar');
      app.sessionViews.forget(scope, 'brief');
      if (!this.live || this.locked || mutation !== this.operationId) return;
      this.clearRows();
      this.notice = '已更新负责人和档期状态';
      await this.loadCalendar();
    } catch (failure) {
      if (!this.live || this.locked || app.client !== client || app.scope !== scope || mutation !== this.operationId) return;
      const err = failure as LedgerError;
      if (err.status === 401) app.lock();
      else this.editorError = err.status === 409 ? '排期已变化，请关闭并刷新日历。' : err.message;
    } finally {
      if (mutation === this.operationId) this.saving = false;
    }
  }

  private eventColor(event: DataRecord): ResourceColor {
    const kind = text(event, 'kind');
    if (kind === 'tax') {
      return $r('app.color.warning_text');
    }
    if (kind === 'milestone') return $r('app.color.schedule_delivery');
    if (kind === 'order') return $r('app.color.schedule_shoot');
    if (kind === 'follow') return $r('app.color.schedule_preparation');
    if (kind === 'task') {
      const tone = scheduleTone(event);
      if (tone === 'shoot') return $r('app.color.schedule_shoot');
      if (tone === 'preparation') return $r('app.color.schedule_preparation');
      if (tone === 'post') return $r('app.color.schedule_post');
      if (tone === 'delivery') return $r('app.color.schedule_delivery');
    }
    return $r('app.color.accent');
  }

  private rowContext(event: DataRecord): string {
    return [workspaceCalendarSource(event), text(event, 'projectName') || text(event, 'partner'),
      event['done'] === true ? '已完成' : event['tentative'] === true ? '暂占' : event['pending'] === true ? '待确认' : '',
      text(event, 'kind') === 'task' && this.people.length > 0 ? this.personLabel(text(event, 'assigneeId')) : '']
      .filter((part: string) => Boolean(part)).join(' · ');
  }

  @Builder
  eventCard(event: DataRecord) {
    Button({ type:ButtonType.Normal }) {
      Row({ space:10 }) {
        Column() {}.width(4).height(32).borderRadius(2).backgroundColor(this.eventColor(event))
        Column({ space:4 }) {
          Text(homeText(text(event, 'title'), this.masked)).fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).width('100%')
          Text(homeText(this.rowContext(event), this.masked)).fontSize(12).fontColor($r('app.color.text_secondary')).width('100%')
          if (!this.compact || text(event, 'fromTime')) {
            Text(workspaceCalendarRange(event)).fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
      }.width('100%')
    }.width('100%').constraintSize({ minHeight:44 }).padding({ left:this.compact ? 2 : 12, right:12, top:10, bottom:10 })
      .backgroundColor(Color.Transparent)
      .accessibilityText(homeText(text(event, 'title') + '，' + this.rowContext(event) + '，' + workspaceCalendarRange(event), this.masked))
      .onClick(() => { this.openEvent(event); })
  }

  @Builder
  calendarCell(date: string, inMonth: boolean, week: boolean) {
    Button({ type:ButtonType.Normal }) {
      Column({ space:3 }) {
        if (week) {
          Text(workspaceCalendarWeekday(date)).fontSize(10).fontColor($r('app.color.text_secondary'))
        }
        Text(String(Number(date.slice(8)))).fontSize(14)
          .fontWeight(date === chinaToday() ? FontWeight.Bold : FontWeight.Medium)
          .fontColor(date === this.selectedDate ? $r('app.color.accent') : $r('app.color.text_primary'))
        Row({ space:3 }) {
          ForEach(this.dayEvents(date).slice(0, 3), (event: DataRecord) => {
            Circle().width(4).height(4).fill(this.eventColor(event))
          }, (event: DataRecord) => JSON.stringify(event))
          if (this.dayEvents(date).length > 3) {
            SymbolGlyph($r('sys.symbol.plus')).fontSize(9).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
          }
        }.constraintSize({ minHeight:8 })
      }.width('100%').justifyContent(FlexAlign.Center)
    }.layoutWeight(1).constraintSize({ minHeight:week ? 56 : 44 }).padding({ top:5, bottom:5 })
      .borderRadius(9).backgroundColor(date === this.selectedDate ? $r('app.color.accent_container') : Color.Transparent)
      .opacity(inMonth ? 1 : 0.5).enabled(validDisplayDay(date))
      .accessibilityText(scheduleDayLabel(date, true) + '，' + this.dayEvents(date).length + '项日程' +
        (date === this.selectedDate ? '，当前选择' : '') + (date === chinaToday() ? '，今天' : ''))
      .onClick(() => { this.select(date); })
  }

  @Builder
  dateBar() {
    Row() {
      Button({ type: ButtonType.Normal }) {
        Text(monthLabel(this.selectedDate.slice(0, 7))).width('100%').textAlign(TextAlign.Start)
          .fontSize(this.compact ? 15 : 18).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary'))
      }.layoutWeight(1).constraintSize({ minHeight:44 }).padding({ left:6, right:2, top:4, bottom:4 })
        .backgroundColor(Color.Transparent)
        .accessibilityText('跳转日期，当前' + scheduleDayLabel(this.selectedDate, true))
        .onClick(() => { this.pickDate('calendar'); })
      Button('今天', { type: ButtonType.Normal }).constraintSize({ minHeight:44, minWidth:44 })
        .padding({ left:6, right:6, top:4, bottom:4 }).fontSize(14)
        .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
        .onClick(() => { this.select(chinaToday()); })
      Button({ type: ButtonType.Normal }) {
        SymbolGlyph($r('sys.symbol.chevron_left')).fontSize(18).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')
      }.width(44).constraintSize({ minHeight:44 }).padding(0).backgroundColor(Color.Transparent)
        .accessibilityText(this.mode() === 'week' ? '上一周' : '上个月')
        .onClick(() => { this.move(-1); })
      Button({ type: ButtonType.Normal }) {
        SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(18).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')
      }.width(44).constraintSize({ minHeight:44 }).padding(0).backgroundColor(Color.Transparent)
        .accessibilityText(this.mode() === 'week' ? '下一周' : '下个月')
        .onClick(() => { this.move(1); })
    }.width('100%')
  }

  @Builder
  dateGrid() {
    if (this.mode() === 'week') {
      Row({ space:1 }) {
        ForEach(workspaceCalendarWeek(this.selectedDate), (date: string) => {
          this.calendarCell(date, true, true)
        }, (date: string) => date)
      }.width('100%')
    } else if (this.mode() === 'month') {
      Column({ space:2 }) {
        Row({ space:1 }) {
          ForEach(WEEKDAYS, (weekday: string) => {
            Text(weekday).layoutWeight(1).textAlign(TextAlign.Center).fontSize(12)
              .fontColor($r('app.color.text_secondary'))
          }, (weekday: string) => weekday)
        }.padding({ top:4, bottom:5 }).width('100%')
        ForEach(workspaceCalendarMonth(this.selectedDate), (week: CalendarWeek) => {
          Row({ space:1 }) {
            ForEach(week.days, (day: CalendarDay) => {
              this.calendarCell(day.date, day.inMonth, false)
            }, (day: CalendarDay) => day.date)
          }.width('100%')
        }, (week: CalendarWeek) => week.key + '|' + this.selectedDate.slice(0, 7))
      }.width('100%')
    }
  }

  @Builder
  viewChooser() {
    Column() {
      Row() {
        ForEach(['month','week','list'], (mode: string) => {
          Button({ type: ButtonType.Normal }) {
            Column() {
              Text(mode === 'month' ? '月' : mode === 'week' ? '周' : '列表').maxLines(1).minFontSize('13vp').maxFontSize(16)
                .fontWeight(mode === this.viewMode ? FontWeight.Medium : FontWeight.Normal)
                .fontColor(mode === this.viewMode ? $r('app.color.accent') : $r('app.color.text_secondary'))
                .textAlign(TextAlign.Center).width('100%')
                .padding({ top:10, bottom:8 })
              Divider().width(24).strokeWidth(3)
                .color(mode === this.viewMode ? $r('app.color.accent') : Color.Transparent)
            }.width('100%')
          }.layoutWeight(1).constraintSize({ minHeight:44 }).padding(0).backgroundColor(Color.Transparent)
            .accessibilityText((mode === 'month' ? '月视图' : mode === 'week' ? '周视图' : '列表视图') +
              (mode === this.viewMode ? '，当前视图' : ''))
            .onClick(() => { this.viewMode = mode; })
        }, (mode: string) => mode)
      }.width('100%')
      Divider().color($r('app.color.contract_line'))
    }.width('100%')
  }

  @Builder
  categoryMenu() {
    Menu() {
      ForEach(WORKSPACE_CALENDAR_KINDS, (kind: string) => {
        MenuItem({ content: kind ? workspaceCalendarKind(kind) : '全部类别' })
          .selected(kind === this.kindFilter)
          .onClick(() => { this.kindFilter = kind; })
      }, (kind: string) => kind)
    }
  }

  @Builder
  calendarMenu() {
    Menu() {
      MenuItem({ content: '刷新日历' }).enabled(!this.loading && !this.saving)
        .onClick(() => { this.notice = ''; this.loadCalendar(); })
    }
  }

  @Builder
  agendaHeading() {
    Row({ space:8 }) {
      Column({ space:3 }) {
        Text(this.mode() === 'list' ? '本月日程' : scheduleDayLabel(this.selectedDate)).fontSize(19)
          .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
        Text((this.mode() === 'list' ? this.monthEvents().length : this.dayEvents(this.selectedDate).length) + ' 项日程')
          .fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      if (!this.compact) {
        Button({ type: ButtonType.Normal }) {
          Row({ space:6 }) {
            SymbolGlyph($r('sys.symbol.funnel')).fontSize(18).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
            Text(workspaceCalendarKind(this.kindFilter)).fontSize(14)
              .fontColor(this.kindFilter ? $r('app.color.accent') : $r('app.color.text_secondary'))
          }
        }.constraintSize({ minHeight:44 }).padding({ left:10, right:10, top:4, bottom:4 }).borderRadius(10)
          .backgroundColor(this.kindFilter ? $r('app.color.accent_container') : Color.Transparent)
          .accessibilityText('筛选日程类别，当前' + workspaceCalendarKind(this.kindFilter))
          .bindMenu(this.categoryMenu)
      }
    }.width('100%')
  }

  @Builder
  calendarRows() {
    if (this.compact) {
      Text(scheduleDayLabel(this.selectedDate) + ' · ' + this.dayEvents(this.selectedDate).length + ' 项日程')
        .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%').margin({ top: 4 })
    } else {
      this.agendaHeading()
    }
    if (this.mode() !== 'list' && workspaceCalendarConflict(this.dayEvents(this.selectedDate))) {
      Text('同期有多项工作').fontSize(13).fontColor($r('app.color.warning_text'))
        .padding(8).borderRadius(8).backgroundColor($r('app.color.warning_surface'))
    }
    if (this.agendaEvents().length) {
      Column({ space: this.compact ? 6 : 0 }) {
        ForEach(this.agendaEvents(), (event: DataRecord, index: number) => {
          if (!this.compact && index > 0) {
            Divider().color($r('app.color.contract_line')).margin({ left:24, right:12 })
          }
          this.eventCard(event)
        }, (event: DataRecord, index: number) => index + '|' + JSON.stringify(event))
      }.width('100%').borderRadius(16).clip(true)
        .backgroundColor(this.compact ? Color.Transparent : $r('app.color.surface'))
    } else {
      Text((this.mode() === 'list' ? '本月' : '当天') + (this.kindFilter ? '没有该类别的日程' : '没有日程'))
        .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      if (this.kindFilter) {
        Button('清除筛选', { type: ButtonType.Normal }).constraintSize({ minHeight:44 }).fontSize(14)
          .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).padding({ left:0, right:10 })
          .onClick(() => { this.kindFilter = ''; })
      }
    }
    if (this.compact && this.dayEvents(this.selectedDate).length > 3) {
      Button('查看当天全部日程').constraintSize({ minHeight:44 }).fontSize(13)
        .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
        .onClick(() => { this.onOpen(this.selectedDate); })
    }
    if (!this.compact && this.pendingEvents().length) {
      LedgerHeading({ title:'日期待定' })
      Column() {
        ForEach(this.pendingEvents(), (event: DataRecord, index: number) => {
          if (index > 0) {
            Divider().color($r('app.color.contract_line')).margin({ left:24, right:12 })
          }
          this.eventCard(event)
        }, (event: DataRecord, index: number) => index + '|' + JSON.stringify(event))
      }.width('100%').borderRadius(16).clip(true).backgroundColor($r('app.color.surface'))
    }
  }

  @Builder
  personalFields() {
    FormField({ label:'日程标题', value:this.draft.title, placeholder:'填写日程名称',
      onValueChange:(value: string) => { this.draft.title = value; } })
    FormDate({ label:'开始日期', value:this.draft.start, onPick:() => { this.pickDate('start'); } })
    FormDate({ label:'结束日期', value:this.draft.end, onPick:() => { this.pickDate('end'); } })
    FormField({ label:'开始时刻（选填）', value:this.draft.fromTime, placeholder:'例如 09:00',
      onValueChange:(value: string) => { this.draft.fromTime = value; } })
    FormField({ label:'结束时刻（选填）', value:this.draft.toTime, placeholder:'例如 17:00',
      onValueChange:(value: string) => { this.draft.toTime = value; } })
    FormNote({ label:'备注', value:this.draft.note, maxLength:360,
      onValueChange:(value: string) => { this.draft.note = value; } })
    Row() {
      Text('占用档期').layoutWeight(1).fontSize(15).fontColor($r('app.color.text_primary'))
      Toggle({ type:ToggleType.Switch, isOn:this.draft.busy }).selectedColor($r('app.color.accent'))
        .onChange((value: boolean) => { this.draft.busy = value; }).accessibilityText('占用档期')
    }.width('100%').constraintSize({ minHeight:44 })
    Row() {
      Text('已完成').layoutWeight(1).fontSize(15).fontColor($r('app.color.text_primary'))
      Toggle({ type:ToggleType.Switch, isOn:this.draft.done }).selectedColor($r('app.color.accent'))
        .onChange((value: boolean) => { this.draft.done = value; }).accessibilityText('标记日程已完成')
    }.width('100%').constraintSize({ minHeight:44 })
  }

  @Builder
  eventDetail() {
    LedgerHeading({ title:text(this.detail, 'title'), subtitle:this.rowContext(this.detail) })
    Text(workspaceCalendarRange(this.detail)).fontSize(16)
      .fontColor($r('app.color.text_primary')).width('100%')
    if (this.canAssign()) {
      Text('节点负责人').fontColor($r('app.color.text_secondary')).fontSize(14).width('100%')
      Select(this.memberOptions()).value(this.personLabel(this.selectedMember)).constraintSize({ minHeight: 48 })
        .font({ size: 16 }).width('100%').enabled(!this.saving).onSelect((i: number) => {
          this.selectedMember = i > 0 ? text(this.people[i - 1], 'id') : '';
        })
      Row() {
        Text(this.hold ? '暂占档期' : '已确认档期').fontSize(16).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Toggle({ type: ToggleType.Switch, isOn: this.hold }).selectedColor($r('app.color.accent'))
          .enabled(!this.saving).onChange((value: boolean) => { this.hold = value; }).accessibilityText('暂占档期')
      }.width('100%').constraintSize({ minHeight: 48 })
      if (this.assignmentChanged()) {
        Button('保存排期设置').width('100%').constraintSize({ minHeight: 48 }).enabled(!this.saving)
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .onClick(() => { this.updateAssignment(); })
      }
    }
    if (text(this.detail, 'detail')) {
      Text(text(this.detail, 'detail')).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
    }
    if (text(this.detail, 'note')) {
      Text(text(this.detail, 'note')).fontSize(15).fontColor($r('app.color.text_primary')).width('100%')
        .copyOption(CopyOptions.LocalDevice)
    }
    if (text(this.detail, 'kind') === 'personal') {
      Text(this.detail['reserve'] === true ? '占用档期' : '不占用档期')
        .fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
    }
  }

  @Builder
  detailsSheet() {
    Column() {
      Row() {
        Text(this.editing ? (this.draft.id ? '编辑个人日程' : '新增个人日程') : '日程详情')
          .fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        PageGuide({ topic: this.editing ? 'eventForm' : 'calendar' })
        Button('关闭').height(44).enabled(!this.saving).fontColor($r('app.color.accent'))
          .backgroundColor(Color.Transparent).onClick(() => { this.closeSheet(); })
      }.width('100%').padding({ left:20, right:12, top:8 })
      Scroll() {
        Column({ space:10 }) {
          if (this.editing) { this.personalFields() }
          else { this.eventDetail() }
          if (this.editorError) {
            Text(this.editorError).fontSize(14).fontColor($r('app.color.contract_danger')).width('100%')
          }
        }.width('100%').padding({ left:20, right:20, top:8, bottom:20 }).alignItems(HorizontalAlign.Start)
      }.width('100%').layoutWeight(1).align(Alignment.Top)
      Column({ space:4 }) {
        if (this.editing) {
          Button(this.saving ? '保存中…' : '保存日程').width('100%').constraintSize({ minHeight:48 })
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .enabled(!this.saving).onClick(() => { this.savePersonal(); })
        } else if (text(this.detail, 'kind') === 'personal' && this.detail['editable'] === true && this.mayWrite()) {
          Button('编辑日程').width('100%').constraintSize({ minHeight:48 })
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .enabled(!this.saving).onClick(() => { this.editPersonal(this.detail); })
          Button('删除日程').constraintSize({ minHeight:44 }).fontColor($r('app.color.contract_danger'))
            .backgroundColor(Color.Transparent).enabled(!this.saving).onClick(() => { this.removePersonal(); })
        } else if (text(this.detail, 'kind') === 'tax' && this.onTax) {
          Button('查看税务提醒').width('100%').constraintSize({ minHeight: 48 })
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .onClick(() => {
              const eventId = text(this.detail, 'ref');
              this.hideSheet();
              this.onTax?.(eventId);
            })
        } else if (text(this.detail, 'projectId') && this.onProject) {
          Button('查看关联项目').width('100%').constraintSize({ minHeight:48 }).enabled(!this.saving && !this.assignmentChanged())
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .onClick(() => { const id = text(this.detail, 'projectId'); this.hideSheet(); this.onProject?.(id); })
        } else if (text(this.detail, 'kind') === 'order' && this.onOrders) {
          Button('查看协作委托').width('100%').constraintSize({ minHeight:48 })
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .onClick(() => { this.hideSheet(); this.onOrders?.(); })
        }
      }.padding({ left:20, right:20, top:8, bottom:20 }).width('100%')
    }.width('100%').height('100%')
  }

  build() {
    Column({ space:12 }) {
      Row({ space:8 }) {
        if (this.compact) {
          Text('工作排期').fontSize(19).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).layoutWeight(1)
          Button('全部排期').constraintSize({ minHeight:44 }).fontSize(14)
            .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
            .onClick(() => { this.onOpen(this.selectedDate); })
        } else {
          Column() {
            this.viewChooser()
          }.layoutWeight(1)
          if (this.mayWrite()) {
            Button({ type: ButtonType.Circle }) {
              SymbolGlyph($r('sys.symbol.plus')).fontSize(21).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
            }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
              .accessibilityText('新增日程').enabled(!this.saving && !this.loading).onClick(() => { this.editPersonal(); })
          }
          Button({ type: ButtonType.Circle }) {
            SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')
          }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
            .accessibilityText('更多日历操作').bindMenu(this.calendarMenu)
        }
      }.width('100%')
      if (this.notice) {
        Text(this.notice + (this.error ? '，刷新失败' : '')).fontSize(14).fontColor($r('app.color.accent'))
      }
      if (this.error || this.warning) {
        Text(this.error || this.warning).fontSize(13).fontColor($r('app.color.warning_text'))
          .width('100%').padding(10).borderRadius(10).backgroundColor($r('app.color.warning_surface'))
      }
      if (this.error) {
        Button('重试', { type: ButtonType.Normal }).constraintSize({ minHeight:44 }).fontSize(14)
          .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent).enabled(!this.loading)
          .padding({ left:0, right:10 }).onClick(() => { this.loadCalendar(); })
      }
      Column({ space:4 }) {
        this.dateBar()
        this.dateGrid()
      }.width('100%').padding(this.compact ? 0 : 8).borderRadius(16)
        .backgroundColor(this.compact ? Color.Transparent : $r('app.color.surface'))
      if (this.loaded) {
        this.calendarRows()
      } else if (this.loading) {
        Text('正在同步日程…').fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
      }
      if (this.compact) {
        Divider().color($r('app.color.contract_line'))
      }
    }.width('100%').alignItems(HorizontalAlign.Start).margin({ bottom: this.compact ? 16 : 0 })
      .bindSheet($$this.sheetOpen, this.detailsSheet, { height:SheetSize.LARGE, showClose:false, dragBar:true,
        backgroundColor:$r('app.color.canvas'), onWillDismiss:(action: DismissSheetAction) => { this.closeSheet(action); } })
  }
}
