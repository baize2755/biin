import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { util } from '@kit.ArkTS';
import { harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerStatus } from '../components/LedgerUI';
import { PhaseChip } from '../components/PhaseChip';
import { PitchControl } from '../components/PitchControl';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';
import { appController as app } from '../services/AppController';
import { DataRecord, text } from '../core/LedgerCore';
import { recordArray } from '../core/ContractForms';
import { objectAt, amountText } from '../core/ProjectWorkspace';
import { pitchAccess, PITCHES, pitchFields, pitchPacket, splitLines, stageLabel } from '../core/Studio';

interface PitchRoute {
  audience?: string;
  leadId?: string;
  projectId?: string;
  pitchId?: string;
  timeline?: boolean;
}

const BOARD_STAGES: string[] = ['', 'brief', 'proposal', 'submitted', 'waiting', 'paused', 'won', 'lost', 'cancelled'];
const SECTIONS: string[] = ['overview', 'agreement', 'tasks', 'payments', 'timeline'];
const TAB_NAMES: string[] = ['投入概况', '共担约定', '服务任务', '收付核对', '推进时间线'];

@Entry
@Component
struct Pitches {
  @StorageLink('locked') @Watch('checkLock') private locked: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private audience: string = 'network';
  @State private leadId: string = '';
  @State private projectId: string = '';
  @State private pitchId: string = '';
  @State private picking: boolean = false;
  @State private search: string = '';
  @State private stage: string = '';
  @State private view: string = '';
  @State private through: string = '';
  @State private pageStart: number = 0;
  @State private tab: string = 'overview';
  @State private busy: boolean = false;
  @State private error: string = '';
  @State private reply: DataRecord = {};
  @State private action: DataRecord = {};
  @State private values: Record<string, string> = {};
  private scope: string = '';
  private generation: number = 0;
  private pageActive: boolean = false;
  private initialLead: string = '';
  private initialId: string = '';
  private actionId: number = 0;
  private signature: string = '';
  private unique: string = '';
  private scrollView: Scroller = new Scroller();

  aboutToAppear(): void {
    const route = this.getUIContext().getRouter().getParams() as PitchRoute;
    this.initialLead = route?.leadId || '';
    this.leadId = this.initialLead;
    this.initialId = route?.pitchId || '';
    this.pitchId = this.initialId;
    this.projectId = route?.projectId || '';
    this.tab = route?.timeline ? 'timeline' : 'overview';
    this.audience = route?.audience === 'local' ? 'local' : 'network';
    this.scope = app.scope;
  }

  onPageShow(): void {
    this.pageActive = true;
    if (!this.authorized()) {
      this.clear();
      this.error = '请使用获授权的管理账号查看线索协作。';
      return;
    }
    if (!this.editing()) this.refresh();
  }

  onPageHide(): void {
    this.pageActive = false;
    this.generation++;
    this.busy = false;
  }

  private authorized(): boolean {
    return this.pageActive && !this.locked && !!this.scope && this.scope === app.scope &&
      pitchAccess(app.client.session.permissionKey);
  }

  private clear(): void {
    this.generation++;
    this.reply = {};
    this.action = {};
    this.values = {};
    this.signature = '';
    this.unique = '';
    this.search = '';
    this.stage = '';
    this.view = '';
    this.through = '';
    this.error = '';
    this.busy = false;
    this.scope = '';
  }

  private checkLock(): void {
    if (this.locked) {
      this.clear();
      if (this.pageActive) this.getUIContext().getRouter().back();
    }
  }

  aboutToDisappear(): void { this.clear(); }

  private top(): void {
    try { this.scrollView.scrollEdge(Edge.Top); } catch (_) {}
  }

  private item(): DataRecord { return objectAt(this.reply, 'item'); }
  private display(): DataRecord { return objectAt(this.item(), 'display'); }
  private editing(): boolean { return !!text(this.action, 'kind'); }

  private async refresh(): Promise<void> {
    if (this.busy || this.editing() || !this.authorized()) return;
    const seq = ++this.generation;
    this.busy = true;
    this.error = '';
    this.reply = {};
    try {
      const query: DataRecord = { 'kind': this.picking ? 'sources' : this.pitchId ? 'detail' : 'list',
        'audience': this.audience, 'offset': this.pageStart };
      if (this.picking) query['search'] = this.search.trim();
      else if (this.pitchId) query['id'] = this.pitchId;
      else if (this.leadId) query['leadId'] = this.leadId;
      else if (this.projectId) query['projectId'] = this.projectId;
      else {
        const board: DataRecord = { 'stage': this.stage, 'view': this.view, 'through': this.through };
        query['board'] = board;
      }
      const data = await app.client.workspacePost(PITCHES, query);
      if (!this.authorized() || this.generation !== seq) return;
      const rows = recordArray(data, 'items');
      if (!this.picking && !this.pitchId && (this.leadId || this.projectId) && rows.length === 1) {
        const id = text(rows[0], 'id');
        const detail = await app.client.workspacePost(PITCHES, { 'kind': 'detail', 'id': id, 'audience': this.audience });
        if (!this.authorized() || this.generation !== seq) return;
        this.reply = detail;
        this.pitchId = id;
      } else {
        this.reply = data;
      }
      this.top();
    } catch (error) {
      if (this.authorized() && this.generation === seq) this.error = (error as Error).message || '读取失败，请刷新。';
    } finally {
      if (this.generation === seq) this.busy = false;
    }
  }

  private changeAudience(value: string): void {
    if (!this.authorized() || this.busy || this.editing() || this.audience === value) return;
    this.audience = value;
    this.pitchId = '';
    this.pageStart = 0;
    this.tab = 'overview';
    this.refresh();
  }

  private openRecord(id: string, timeline: boolean): void {
    if (this.busy || !this.authorized()) return;
    if (this.picking) {
      this.picking = false;
      this.leadId = id;
      this.pageStart = 0;
    } else {
      this.pitchId = id;
    }
    this.tab = timeline ? 'timeline' : 'overview';
    this.refresh();
  }

  private edit(row: DataRecord): void {
    this.actionId++;
    this.values = pitchFields(row);
    this.error = '';
    this.action = row;
    this.signature = '';
    this.unique = '';
    this.top();
  }

  private updateValue(key: string, value: string): void {
    if (!this.editing() || this.busy || !this.authorized()) return;
    const next: Record<string, string> = {};
    for (const k of Object.keys(this.values)) next[k] = this.values[k];
    if (key !== 'confirmed' && next['confirmed'] === 'true') next['confirmed'] = 'false';
    next[key] = value;
    this.values = next;
  }

  private async submit(): Promise<void> {
    if (!this.editing() || this.busy || !this.authorized()) return;
    const seq = ++this.generation;
    this.error = '';
    this.busy = true;
    try {
      const packet = pitchPacket(this.action, this.reply, this.audience, this.leadId, this.values, '');
      const stamp = JSON.stringify(packet);
      if (stamp !== this.signature) {
        this.signature = stamp;
        this.unique = util.generateRandomUUID();
      }
      packet['requestId'] = this.unique;
      const result = await app.client.workspacePost(PITCHES, packet);
      if (!this.authorized() || this.generation !== seq) return;
      const item = objectAt(result, 'item');
      if (!text(item, 'id')) {
        this.error = '暂未获得确认，请返回刷新核对。';
        return;
      }
      this.reply = result;
      this.pitchId = text(item, 'id');
      if (text(this.action, 'kind') === 'create') this.tab = 'agreement';
      this.action = {};
      this.values = {};
      this.signature = '';
      this.top();
    } catch (error) {
      if (this.authorized() && this.generation === seq) this.error = (error as Error).message || '请先刷新核对是否成功。';
    } finally {
      if (this.generation === seq) this.busy = false;
    }
  }

  private async back(): Promise<void> {
    if (this.editing()) {
      if (this.busy) return;
      const seq = this.generation;
      try {
        const result = await this.getUIContext().getPromptAction().showDialog({
          title: '放弃本次填写？',
          buttons: [{ text: '继续填写', color: $r('app.color.accent') }, { text: '放弃', color: $r('app.color.text_secondary') }]
        });
        if (!this.authorized() || seq !== this.generation || result.index !== 1) return;
      } catch (_) { return; }
      this.action = {};
      this.values = {};
      this.signature = '';
      this.error = '';
      this.top();
    } else if (!this.initialId && !this.projectId && !this.initialLead && (this.picking || this.leadId || this.pitchId)) {
      this.generation++;
      this.busy = false;
      if (this.picking) this.pageStart = 0;
      this.picking = false;
      this.leadId = '';
      this.pitchId = '';
      this.refresh();
    } else this.getUIContext().getRouter().back();
  }

  onBackPress(): boolean { this.back(); return true; }

  @Builder
  hint(message: string) {
    Text(message).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  primary(title: string, run: () => void) {
    Button(title).width('100%').constraintSize({ minHeight: 50 }).fontSize(16)
      .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
      .enabled(!this.busy).onClick(run)
  }

  @Builder
  filterButton(value: string, selected: boolean, run: () => void) {
    Button(value).fontSize(15).constraintSize({ minHeight: 44 }).padding({ left: 14, right: 14 })
      .fontWeight(FontWeight.Medium).enabled(!this.busy)
      .backgroundColor(selected ? $r('app.color.accent_container') : $r('app.color.surface'))
      .fontColor(selected ? $r('app.color.accent') : $r('app.color.text_secondary')).onClick(run)
  }

  @Builder
  editor() {
    Column({ space: 12 }) {
      LedgerHeading({ title: text(this.action, 'label'), subtitle: text(this.item(), 'title') })
      if (text(this.action, 'hint')) {
        this.hint(text(this.action, 'hint'))
      }
      ForEach(recordArray(this.action, 'fields'), (field: DataRecord) => {
        PitchControl({ field: field, value: this.values[text(field, 'key')] || '',
          budget: this.values['budgetCents'] || '', selfCode: text(this.reply, 'code'), solo: this.values['loss'] === 'owner',
          change: (v: string): void => { this.updateValue(text(field, 'key'), v); } })
      }, (field: DataRecord): string => String(this.actionId) + text(field, 'key'))
      this.primary('确认 · ' + text(this.action, 'label'), () => { this.submit(); })
    }.width('100%').padding(18).borderRadius(20).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.surface')).enabled(!this.busy)
  }


  @Builder
  actions(section: string, subject: string) {
    ForEach(recordArray(this.item(), 'forms').filter((row: DataRecord): boolean =>
      text(row, 'section') === section && text(row, 'subject') === subject),
      (row: DataRecord, index: number) => {
        if (index === 0) {
          this.primary(text(row, 'label'), () => { this.edit(row); })
        } else {
          Button(text(row, 'label')).fontSize(16).fontColor($r('app.color.accent'))
            .width('100%').constraintSize({ minHeight: 46 }).backgroundColor($r('app.color.accent_container'))
            .onClick(() => { this.edit(row); })
        }
      }, (row: DataRecord): string => JSON.stringify(row))
  }

  @Builder
  records(rows: DataRecord[], section: string) {
    ForEach(rows, (row: DataRecord) => {
      Row({ space: 10 }) {
        if (section === 'log') {
          Circle().width(10).height(10).fill($r('app.color.home_star')).margin({ top: 22 })
        }
        Column({ space: 10 }) {
          Text(text(row, 'title')).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          Text(text(row, 'text')).fontSize(15).lineHeight(24).fontColor($r('app.color.text_secondary'))
          if (section === 'task' || section === 'payment') {
            this.actions(section, text(row, 'id'))
          }
        }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding(16).borderRadius(18)
          .backgroundColor($r('app.color.surface'))
      }.width('100%').alignItems(VerticalAlign.Top)
    }, (row: DataRecord, i: number): string => String(i) + JSON.stringify(row))
  }

  @Builder
  metric(label: string, value: string, featured: boolean) {
    Column({ space: 5 }) {
      Text(label).fontSize(14).fontColor($r('app.color.text_secondary'))
      Text(value).maxLines(1).minFontSize(13).maxFontSize(featured ? 23 : 18).fontWeight(FontWeight.Bold)
        .fontColor(featured ? $r('app.color.accent') : $r('app.color.text_primary')).width('100%')
    }.layoutWeight(1).alignItems(HorizontalAlign.Start)
  }

  @Builder
  overview(item: DataRecord) {
    if (text(item, 'inviteState') === 'pending' && text(item, 'agreement') === 'pending') {
      this.primary('查看并确认共担约定', () => { this.tab = 'agreement'; this.top(); })
    }
    if (item['partner'] === true) {
      Column({ space: 16 }) {
        Row({ space: 10 }) {
          this.metric('已确认投入', amountText(item, 'spent'), true)
          this.metric('我方承担', amountText(objectAt(item, 'mine'), 'share'), true)
        }.width('100%')
        Divider().color($r('app.color.contract_line'))
        Row({ space: 10 }) {
          this.metric('已承诺', amountText(item, 'reserved'), false)
          this.metric('本轮可用', amountText(item, 'remaining'), false)
        }.width('100%')
        Row({ space: 10 }) {
          this.metric('已付（含预付）', amountText(item, 'paid'), false)
          this.metric('验收后待付', amountText(item, 'outstanding'), false)
        }.width('100%')
        this.hint('工时估值 ' + amountText(item, 'estimated') + '，不计现金分担。服务费与合伙承担分开核对。')
      }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.surface'))
    }
    if (Number(objectAt(item, 'mine')['service']) > 0) {
      Column({ space: 10 }) {
        Row({ space: 12 }) {
          this.metric('我方服务应收', amountText(objectAt(item, 'mine'), 'service'), true)
          this.metric('服务已收', amountText(objectAt(item, 'mine'), 'collected'), false)
        }.width('100%')
        this.hint('服务收入单列，不抵扣我方合伙份额。')
      }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.surface'))
    }
    if (text(item, 'linkedProject') || text(item, 'project')) {
      this.hint('已关联正式项目，前期投入单列，不会重复写入流水。')
    } else if (text(item, 'stage') === 'won' && text(item, 'owner') === text(item, 'code')) {
      this.hint('本地线索转商机，批准报价并赢单立项后可关联原项目。')
    }
    this.actions('overview', '')
    if (recordArray(this.display(), 'events').length) {
      LedgerHeading({ title: '最近进展' })
      this.records(recordArray(this.display(), 'events').slice(0, 2), 'log')
    }
  }

  @Builder
  details(item: DataRecord) {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        PhaseChip({ stage: text(item, 'stage'), label: text(item, 'stageText'),
          onOpen: () => { this.tab = 'timeline'; this.top(); } })
        if (text(item, 'todo')) {
          Button(text(item, 'todo')).fontSize(14).constraintSize({ minHeight: 44 }).fontColor($r('app.color.warning_text'))
            .backgroundColor($r('app.color.warning_surface')).onClick(() => {
              const todo = text(item, 'todo');
              this.tab = todo === '确认收付' ? 'payments' : todo.includes('约定') || todo.includes('异议') ? 'agreement' : 'tasks';
            })
        }
      }.width('100%').justifyContent(FlexAlign.SpaceBetween)
      Text(text(item, 'title')).fontSize(24).fontWeight(FontWeight.Bold).fontColor($r('app.color.text_primary'))
      this.hint([text(item, 'due'), text(item, 'next'), text(item, 'assignee') === 'local' ? '' : text(item, 'assignee')]
        .filter((s: string): boolean => !!s).join(' · ') || '暂无下一步安排')
      if (text(objectAt(item, 'issue'), 'note')) {
        Text('异议核对中 · ' + text(objectAt(item, 'issue'), 'note')).fontSize(15).fontColor($r('app.color.warning_text'))
      }
    }.width('100%').padding(18).alignItems(HorizontalAlign.Start).borderRadius(22)
      .linearGradient({ angle: 136, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.home_lilac'), 1]] })
    Scroll() {
      Row({ space: 8 }) {
        ForEach(SECTIONS, (section: string, i: number) => {
          if (section !== 'agreement' || recordArray(item, 'rounds').length) {
            Button(TAB_NAMES[i]).fontSize(15).constraintSize({ minHeight: 44 }).padding({ left: 14, right: 14 })
              .fontColor(this.tab === section ? $r('app.color.accent') : $r('app.color.text_secondary'))
              .backgroundColor(this.tab === section ? $r('app.color.accent_container') : Color.Transparent)
              .onClick(() => { this.tab = section; })
          }
        }, (section: string): string => section)
      }
    }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
    if (this.tab === 'overview') {
      this.overview(item)
    } else if (this.tab === 'agreement') {
      this.records(recordArray(this.display(), 'headings'), '')
      this.hint('接受前请核对各方比例、预算和未中选规则。补充约定只适用于后续支出。')
      this.actions('agreement', '')
      if (splitLines(item).length) {
        LedgerHeading({ title: '逐笔分担' })
        this.records(splitLines(item), '')
      }
    } else if (this.tab === 'tasks') {
      this.actions('tasks', '')
      if (!recordArray(this.display(), 'tasks').length) {
        LedgerEmpty({ title: '尚无任务', subtitle: '可登记提案、设计、打样等投入。' })
      }
      this.records(recordArray(this.display(), 'tasks'), 'task')
    } else if (this.tab === 'payments') {
      this.hint('仅用于协作对账。垫付、补款和服务费分别核对，不会自动付款或入账。')
      this.records(recordArray(this.display(), 'statement'), '')
      this.actions('payments', '')
      LedgerHeading({ title: '收付记录' })
      if (!recordArray(this.display(), 'entries').length) {
        this.hint('暂无收付记录')
      }
      this.records(recordArray(this.display(), 'entries'), 'payment')
    } else {
      this.actions('timeline', '')
      this.records(recordArray(this.display(), 'events'), 'log')
    }
  }

  @Builder
  card(row: DataRecord) {
    Row({ space: 8 }) {
      Button({ type: ButtonType.Normal }) {
        Column({ space: 6 }) {
          Text(text(row, 'title')).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
          Text(this.picking ? text(row, 'owner') + ' · ' + (text(row, 'followUpDate') || '未排期') :
            [text(row, 'due'), text(row, 'todo') || text(row, 'next')].filter((v: string): boolean => !!v).join(' · ') || '查看投入详情')
            .fontSize(14).fontColor(text(row, 'todo') ? $r('app.color.warning_text') : $r('app.color.text_secondary'))
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
        }.width('100%').alignItems(HorizontalAlign.Start)
      }.layoutWeight(1).padding({ left: 16, top: 16, bottom: 16 }).backgroundColor(Color.Transparent)
        .onClick(() => { this.openRecord(text(row, 'id'), false); })
      if (this.picking) {
        LedgerStatus({ label: stageLabel(text(row, 'stage')), tone: 'neutral' })
      } else {
        PhaseChip({ stage: text(row, 'stage'), label: text(row, 'stageText'),
          onOpen: () => { this.openRecord(text(row, 'id'), true); } })
      }
    }.width('100%').padding({ right: 12 }).borderRadius(18).backgroundColor($r('app.color.surface'))
  }

  private filter(view: string, stage: string, through: string): void {
    if (this.busy || this.editing() || !this.authorized()) return;
    this.pageStart = 0;
    this.view = view;
    this.stage = stage;
    this.through = through;
    this.refresh();
  }

  private chooseThrough(): void {
    this.getUIContext().showDatePickerDialog({
      start: calendarStart(), end: calendarEnd(), selected: pickerDate(this.through),
      lunar: false, showTime: false, mode: DatePickerMode.DATE,
      onDateAccept: (date: Date): void => { this.filter(this.view, this.stage, pickedValue(date)); }
    });
  }

  private stageOptions(): SelectOption[] {
    return BOARD_STAGES.map((s: string): SelectOption => {
      const option: SelectOption = { value: s ? stageLabel(s) : '全部阶段' };
      return option;
    });
  }

  @Builder
  boardFilters() {
    Scroll() {
      Row({ space: 8 }) {
        this.filterButton('全部协作', !this.view, () => { this.filter('', this.stage, this.through); })
        this.filterButton('待我处理', this.view === 'todo', () => { this.filter('todo', this.stage, this.through); })
        this.filterButton('我方负责', this.view === 'mine', () => { this.filter('mine', this.stage, this.through); })
        this.filterButton('我发起的', this.view === 'owner', () => { this.filter('owner', this.stage, this.through); })
      }
    }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
    Row({ space: 8 }) {
      Select(this.stageOptions()).value(this.stage ? stageLabel(this.stage) : '全部阶段')
        .font({ size: 15 }).constraintSize({ minHeight: 44 }).enabled(!this.busy)
        .onSelect((i: number): void => { this.filter(this.view, BOARD_STAGES[i] || '', this.through); })
      this.filterButton(this.through ? '截至 ' + this.through : '截止日期', !!this.through, () => { this.chooseThrough(); })
    }.width('100%')
    if (this.view || this.stage || this.through) {
      Button('清除筛选', { buttonStyle: ButtonStyleMode.TEXTUAL }).fontColor($r('app.color.accent'))
        .fontSize(15).constraintSize({ minHeight: 44 }).onClick(() => { this.filter('', '', ''); })
    }
  }

  @Builder
  collection() {
    if (this.picking) {
      Search({ value: this.search, placeholder: '搜索工作室线索' }).height(48).width('100%')
        .onChange((v: string) => { this.search = v; })
        .onSubmit(() => { this.pageStart = 0; this.refresh(); })
      this.hint('选择原线索后填写对外名称，内部客户与跟进不会同步。')
    } else if (this.leadId || this.projectId) {
      LedgerHeading({ title: text(objectAt(this.reply, 'lead'), 'title') || '前期投入',
        subtitle: !text(objectAt(this.reply, 'lead'), 'id') ? '此项目没有关联已立项的原线索。' :
          this.audience === 'local' ? '仅本工作室可见。可登记内部工时、酬劳和对外采购。' : '与伙伴分担提案或打样成本。确认前不产生共担义务。' })
      ForEach(recordArray(this.reply, 'forms'), (form: DataRecord) => {
        this.primary(text(form, 'label'), () => { this.edit(form); })
      }, (form: DataRecord): string => JSON.stringify(form))
    } else {
      this.primary('从线索发起协作', () => { this.picking = true; this.pageStart = 0; this.refresh(); })
      this.boardFilters()
    }
    ForEach(recordArray(this.reply, 'items'), (row: DataRecord) => {
      this.card(row)
    }, (row: DataRecord): string => JSON.stringify(row))
    if (!recordArray(this.reply, 'items').length && !this.leadId && !this.projectId) {
      LedgerEmpty({ title: this.picking ? '暂无可选线索' : this.view || this.stage || this.through ? '暂无符合条件的协作线索' : '暂无协作线索' })
    }
    if (this.pageStart > 0 || this.reply['more'] === true) {
      Row({ space: 8 }) {
        if (this.pageStart > 0) {
          this.filterButton('上一页', false, () => { this.pageStart = Math.max(0, this.pageStart - (this.picking ? 30 : 40)); this.refresh(); })
        }
        if (this.reply['more'] === true) {
          this.filterButton('下一页', false, () => { this.pageStart += this.picking ? 30 : 40; this.refresh(); })
        }
      }.width('100%').justifyContent(FlexAlign.Center)
    }
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.back(); } })
      Text(this.picking ? '选择线索' : this.audience === 'local' ? '前期投入' : '线索协作')
        .maxLines(1).minFontSize(14).maxFontSize(20).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.text_primary')).layoutWeight(1)
      PageGuide({ glass: true, topic: 'network', leadId: this.leadId, pitchId: this.pitchId, audience: this.audience })
      if (!this.editing()) {
        Button('刷新').fontSize(15).backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
          .constraintSize({ minHeight: 44 }).enabled(!this.busy).onClick(() => { this.refresh(); })
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          Scroll(this.scrollView) {
            Column({ space: 14 }) {
              if (!this.locked && !this.editing() && (this.leadId || this.projectId) && !this.initialId) {
                Row({ space: 8 }) {
                  this.filterButton('工作室内部', this.audience === 'local', () => { this.changeAudience('local'); })
                  this.filterButton('协作网络', this.audience === 'network', () => { this.changeAudience('network'); })
                }.width('100%')
              }
              if (!this.locked && this.editing()) {
                this.editor()
              } else if (this.busy) {
                LedgerEmpty({ title: '正在读取线索' })
              } else if (!this.locked && !this.error) {
                if (text(this.item(), 'id')) {
                  this.details(this.item())
                } else {
                  this.collection()
                }
              }
              if (this.error) {
                Text(this.error).fontSize(15).lineHeight(23).fontColor($r('app.color.warning_text'))
                  .width('100%').padding(14).borderRadius(16).backgroundColor($r('app.color.warning_surface'))
              }
            }.width('100%').padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: this.safeBottom + 24 })
          }.layoutWeight(1).width('100%').align(Alignment.Top)
        }.width('100%').height('100%')
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.scrollView])
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
  }
}
