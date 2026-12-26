import { DataRecord, text } from '../core/LedgerCore';
import { PHASE_KEYS, PHASE_NAMES, named } from '../core/ProjectWorkspace';
import {
  CalendarDay, CalendarWeek, WEEKDAYS, calendarWeeks, chinaToday, datedTasks,
  initialScheduleMonth, isKeyMilestone, monthLabel, monthSelection, scheduleDayLabel,
  scheduleRange, scheduleStart, scheduleTone, shiftMonth, tasksOnDay
} from '../core/ProjectDisplay';

@Component
export struct ProjectSchedule {
  @Prop tasks: DataRecord[] = [];
  @Prop readOnly: boolean = false;
  @Prop pending: boolean = false;
  @State private month: string = '';
  @State private selectedDay: string = '';
  @State private listMode: boolean = false;
  @State private limit: number = 40;
  onTask: (row: DataRecord) => void = (_row: DataRecord): void => {};

  displayedMonth(): string {
    return this.month || initialScheduleMonth(this.tasks);
  }

  displayedDay(): string {
    return this.selectedDay || monthSelection(this.tasks, this.displayedMonth());
  }

  moveMonth(offset: number): void {
    this.month = shiftMonth(this.displayedMonth(), offset);
    this.selectedDay = monthSelection(this.tasks, this.month);
  }

  chooseDay(day: CalendarDay): void {
    if (!day.inMonth) return;
    this.selectedDay = day.date;
  }

  dayTasks(): DataRecord[] {
    return tasksOnDay(this.tasks, this.displayedDay());
  }

  unscheduled(): DataRecord[] {
    return this.tasks.filter((task: DataRecord) => task['archived'] !== true && !scheduleStart(task));
  }

  tone(key: string): ResourceColor {
    if (key === 'shoot') return $r('app.color.schedule_shoot');
    if (key === 'delivery') return $r('app.color.schedule_delivery');
    if (key === 'preparation') return $r('app.color.schedule_preparation');
    if (key === 'post') return $r('app.color.schedule_post');
    return $r('app.color.text_secondary');
  }

  @Builder
  taskContent(task: DataRecord) {
      Row({ space:12 }) {
        Column() {}.width(4).height(38).borderRadius(2).backgroundColor(this.tone(scheduleTone(task)))
        Column({ space:5 }) {
          Text(text(task, 'title')).fontSize(16).lineHeight(23).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary')).width('100%')
          Text(scheduleRange(task) + (text(task,'location') ? ' · ' + text(task,'location') : ''))
            .fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary')).width('100%')
          Text(named(PHASE_KEYS, PHASE_NAMES, text(task,'phase')) + (isKeyMilestone(task) ? ' · 重点' : '') +
            (task['done'] === true ? ' · 已完成' : ''))
            .fontSize(12).lineHeight(18).fontColor(this.tone(scheduleTone(task))).width('100%')
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (!this.readOnly) {
          SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        }
      }.width('100%')
  }

  @Builder
  taskRow(task: DataRecord) {
    if (this.readOnly) {
      Column() { this.taskContent(task) }
        .width('100%').padding(15).borderRadius(15).backgroundColor($r('app.color.surface'))
    } else {
      Button({ type:ButtonType.Normal }) { this.taskContent(task) }
        .width('100%').padding(15).borderRadius(15).backgroundColor($r('app.color.surface'))
        .accessibilityText(text(task, 'title') + '，' + scheduleRange(task))
        .onClick(() => { this.onTask(task); })
    }
  }

  @Builder
  calendarCell(day: CalendarDay) {
    Button({ type: ButtonType.Normal }) {
      Column({ space:4 }) {
        Text(String(day.number)).fontSize(14).fontWeight(day.date === chinaToday() ? FontWeight.Bold : FontWeight.Medium)
          .fontColor(day.inMonth ? $r('app.color.text_primary') : $r('app.color.text_secondary'))
        Row({ space:3 }) {
          ForEach(day.tasks.slice(0, 3), (task: DataRecord) => {
            Circle().width(5).height(5).fill(this.tone(scheduleTone(task)))
          }, (task: DataRecord) => text(task,'id'))
          if (day.tasks.length > 3) {
            Text('+' + (day.tasks.length - 3)).fontSize(9).fontColor($r('app.color.text_secondary'))
          }
        }.height(10)
      }.width('100%').justifyContent(FlexAlign.Center)
    }.layoutWeight(1).height(45).padding(0).borderRadius(9)
      .backgroundColor(day.date === this.displayedDay() ? $r('app.color.accent_container') : $r('app.color.surface'))
      .opacity(day.inMonth ? 1 : 0.45)
      .accessibilityText(scheduleDayLabel(day.date, true) + '，' + day.tasks.length + '个节点')
      .enabled(day.inMonth)
      .onClick(() => { this.chooseDay(day); })
  }

  @Builder
  legend(key: string, title: string) {
    Row({ space:5 }) {
      Circle().width(6).height(6).fill(this.tone(key))
      Text(title).fontSize(11).fontColor($r('app.color.text_secondary'))
    }
  }

  build() {
    Column({ space:12 }) {
      Row() {
        Text('制片排期').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button(this.listMode ? '月历' : '列表').height(44).enabled(!this.pending).fontSize(14)
          .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
          .onClick(() => { this.listMode = !this.listMode; this.limit = 40; })
      }.width('100%')
      if (!this.listMode) {
        Column({ space:5 }) {
          Row() {
            Button() { SymbolGlyph($r('sys.symbol.chevron_left')).fontSize(18).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no') }.width(44).height(44).padding(0)
              .backgroundColor(Color.Transparent).accessibilityText('上个月').onClick(() => { this.moveMonth(-1); })
            Text(monthLabel(this.displayedMonth())).fontSize(17).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.text_primary')).textAlign(TextAlign.Center).layoutWeight(1)
            Button() { SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(18).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no') }.width(44).height(44).padding(0)
              .backgroundColor(Color.Transparent).accessibilityText('下个月').onClick(() => { this.moveMonth(1); })
          }.width('100%')
          Row({ space:2 }) {
            ForEach(WEEKDAYS, (day: string) => {
              Text(day).fontSize(12).fontColor($r('app.color.text_secondary')).textAlign(TextAlign.Center)
                .height(26).layoutWeight(1)
            }, (day: string) => day)
          }.width('100%')
          ForEach(calendarWeeks(this.tasks, this.displayedMonth()), (week: CalendarWeek) => {
            Row({ space:2 }) {
              ForEach(week.days, (day: CalendarDay) => { this.calendarCell(day); },
                (day: CalendarDay) => day.date + '|' + JSON.stringify(day.tasks))
            }.width('100%')
          }, (week: CalendarWeek) => week.key + '|' + this.displayedMonth() + '|' + JSON.stringify(week.days))
          Row({ space:10 }) {
            this.legend('preparation', '筹备')
            this.legend('shoot', '拍摄')
            this.legend('post', '后期')
            this.legend('delivery', '交付')
          }.width('100%').padding({top:7,bottom:5})
        }.width('100%').padding(10).borderRadius(18).backgroundColor($r('app.color.surface'))
        Text(this.pending ? '正在同步排期…' : scheduleDayLabel(this.displayedDay()) + ' · ' + this.dayTasks().length + ' 个节点')
          .fontSize(15).lineHeight(23).fontColor($r('app.color.text_primary')).width('100%')
        ForEach(this.dayTasks(), (task: DataRecord) => { this.taskRow(task); }, (task: DataRecord) => JSON.stringify(task))
        if (!this.pending && this.dayTasks().length === 0) {
          Text('当天没有排期').fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
        }
      } else {
        ForEach(datedTasks(this.tasks).slice(0, this.limit), (task: DataRecord) => { this.taskRow(task); },
          (task: DataRecord) => JSON.stringify(task))
        if (datedTasks(this.tasks).length > this.limit) {
          Button('加载更多节点').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
            .onClick(() => { this.limit += 40; })
        }
      }
      if (this.unscheduled().length > 0) {
        Text('日期待定').fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
        ForEach(this.unscheduled(), (task: DataRecord) => { this.taskRow(task); }, (task: DataRecord) => JSON.stringify(task))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
