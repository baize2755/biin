import { router } from '@kit.ArkUI';
import { util } from '@kit.ArkTS';
import { FormDate, FormField, FormNote } from '../components/FormFields';
import { LedgerEmpty, LedgerHeading, LedgerInfoRow, LedgerMenuRow, LedgerStatus } from '../components/LedgerUI';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';
import { formatMoney, LedgerError } from '../core/LedgerCore';
import {
  Lead, LeadClient, LeadConversion, LeadDraft, LeadHistory, LeadMaterial, LeadOverview, LeadPerson, LeadResult,
  leadBudgetCents, leadDate
} from '../core/Leads';
import { appController as app } from '../services/AppController';

const SOURCES: string[] = ['客户复购', '朋友转介绍', '代理公司', '微信', '小红书', '抖音', '活动现场', '主动开发', '官网', '其他'];
const STAGE_TITLES: string[] = ['需求简报', '提案', '报价', '谈判'];
const STAGES: string[] = ['brief', 'proposal', 'quote', 'negotiation'];

interface LeadFilter {
  key: string;
  title: string;
}
const FILTERS: LeadFilter[] = [
  { key: 'open', title: '跟进中' }, { key: 'due', title: '待联系' },
  { key: 'converted', title: '已转商机' }, { key: 'archived', title: '已归档' }
];

interface WorkbenchRoute {
  section: string;
}

@Entry
@Component
struct Leads {
  @StorageLink('locked') @Watch('onLockChanged') locked: boolean = true;
  @StorageLink('appVisible') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State private mode: string = 'list';
  @State private filter: string = 'open';
  @State private query: string = '';
  @State private rows: Lead[] = [];
  @State private clients: LeadClient[] = [];
  @State private people: LeadPerson[] = [];
  @State private selected: Lead | undefined = undefined;
  @State private loading: boolean = false;
  @State private saving: boolean = false;
  @State private allowWrite: boolean = false;
  @State private loaded: boolean = false;
  @State private notice: string = '';
  @State private fetchError: string = '';
  @State private conflict: boolean = false;
  @State private title: string = '';
  @State private company: string = '';
  @State private person: string = '';
  @State private contact: string = '';
  @State private source: string = '其他';
  @State private notes: string = '';
  @State private budget: string = '';
  @State private followUpDate: string = '';
  @State private clientId: string = '';
  @State private newCompany: boolean = false;
  @State private personId: string = '';
  @State private createPerson: boolean = false;
  @State private stage: string = 'brief';
  private workspaceScope: string = '';
  private revision: number = 0;
  private editRevision: number = 0;
  private requestId: string = '';
  private categoryId: string = '';
  private initialFields: string = '';
  private datePickerOpen: boolean = false;
  private active: boolean = false;
  private listScroller: Scroller = new Scroller();
  private scopeEpoch: number = 0;

  onPageShow(): void {
    this.active = true;
    if (!this.locked && app.scope) {
      if (this.workspaceScope && this.workspaceScope !== app.scope) this.clearWorkspace();
      this.workspaceScope = app.scope;
      this.refresh();
    }
  }

  onPageHide(): void {
    this.active = false;
  }

  onLockChanged(): void {
    if (!this.locked) return;
    this.clearWorkspace();
    if (this.active) router.back();
  }

  private clearWorkspace(): void {
    this.scopeEpoch += 1;
    try { this.listScroller.scrollEdge(Edge.Top); } catch (_) {}
    this.workspaceScope = '';
    this.rows = [];
    this.clients = [];
    this.people = [];
    this.selected = undefined;
    this.mode = 'list';
    this.loading = false;
    this.saving = false;
    this.loaded = false;
    this.allowWrite = false;
    this.query = '';
    this.notice = '';
    this.fetchError = '';
    this.initialFields = '';
    this.datePickerOpen = false;
    this.copyFields(undefined);
  }

  private sameScope(scope: string, epoch: number = this.scopeEpoch): boolean {
    return !this.locked && !!scope && epoch === this.scopeEpoch && scope === app.scope && scope === this.workspaceScope;
  }

  private copyFields(lead: Lead | undefined): void {
    this.title = lead?.title ?? '';
    this.company = lead?.company ?? '';
    this.person = lead?.person ?? '';
    this.contact = lead?.contact ?? '';
    this.source = lead?.source || '其他';
    this.notes = lead?.notes ?? '';
    this.followUpDate = lead?.followUpDate ?? '';
    this.budget = lead?.expectedCents === null || lead?.expectedCents === undefined ? '' : String(lead.expectedCents / 100);
    this.categoryId = lead?.categoryId ?? '';
    this.clientId = '';
    this.personId = '';
    this.createPerson = false;
    this.newCompany = false;
    this.stage = 'brief';
    this.conflict = false;
  }

  private async refresh(): Promise<boolean> {
    if (this.loading) return false;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    if (!this.sameScope(scope, epoch)) return false;
    this.loading = true;
    this.fetchError = '';
    try {
      const overview: LeadOverview = await app.client.leads();
      if (!this.sameScope(scope, epoch)) return false;
      this.rows = overview.leads;
      this.clients = overview.clients;
      this.people = overview.people;
      this.allowWrite = overview.canWrite;
      this.revision = overview.revision;
      if (this.selected) {
        const id = this.selected.id;
        this.selected = this.rows.find((lead: Lead) => lead.id === id);
        if (!this.selected) this.mode = 'list';
      }
      this.loaded = true;
      return true;
    } catch (error) {
      if (!this.sameScope(scope, epoch)) return false;
      const reason = error as LedgerError;
      if (reason.status === 401) {
        app.lock();
      } else {
        this.fetchError = reason.message || '暂时无法读取线索。';
        if (reason.status === 403) {
          this.rows = [];
          this.clients = [];
          this.people = [];
          this.selected = undefined;
          this.allowWrite = false;
          this.loaded = false;
          this.mode = 'list';
          this.initialFields = '';
          this.copyFields(undefined);
        }
      }
      return false;
    } finally {
      if (this.sameScope(scope, epoch)) this.loading = false;
    }
  }

  private due(lead: Lead): boolean {
    return lead.status === 'open' && !!lead.followUpDate && lead.followUpDate <= leadDate();
  }

  private shown(): Lead[] {
    const query = this.query.trim().toLowerCase();
    return this.rows.filter((lead: Lead) => (this.filter === 'due' ? this.due(lead) : lead.status === this.filter) &&
      [lead.title, lead.company, lead.person, lead.contact, lead.notes, lead.source, lead.owner].join(' ')
        .toLowerCase().includes(query))
      .sort((a: Lead, b: Lead) => this.filter === 'open' || this.filter === 'due' ?
        (a.followUpDate || '9999').localeCompare(b.followUpDate || '9999') : 0);
  }

  private statusLabel(lead: Lead): string {
    if (lead.status === 'archived') return '已归档';
    if (lead.status === 'converted') return '已转商机';
    if (!lead.followUpDate) return '待安排';
    const today = leadDate();
    if (lead.followUpDate === today) return '今天联系';
    return lead.followUpDate < today ? '联系已到期' : '跟进中';
  }

  private leadSummary(lead: Lead): string {
    const summary: string[] = [];
    if (lead.company) summary.push(lead.company);
    if (lead.person) summary.push(lead.person);
    if (lead.source) summary.push(lead.source);
    return summary.join(' · ') || '客户信息待补充';
  }

  private budgetText(lead: Lead): string {
    return lead.expectedCents === null ? '预算待核对' : '¥' + formatMoney(lead.expectedCents);
  }

  private selects(values: string[]): SelectOption[] {
    return values.map((value: string): SelectOption => ({ value: value }));
  }

  private clientName(): string {
    return this.clients.find((client: LeadClient) => client.id === this.clientId)?.name || '请选择已建档客户';
  }

  private clientPeople(): LeadPerson[] {
    return this.people.filter((person: LeadPerson) => person.clientId === this.clientId);
  }

  private peopleOptions(): SelectOption[] {
    const list = this.clientPeople();
    const options: SelectOption[] = [{ value: '暂不关联联系人' }];
    for (const person of list) {
      options.push({ value: person.name + (person.phone ? ' · ' + person.phone : '') });
    }
    return options;
  }

  private formFields(): string {
    return JSON.stringify([this.title, this.company, this.person, this.contact, this.source, this.notes, this.budget,
      this.followUpDate, this.clientId, this.personId, this.createPerson, this.newCompany, this.stage]);
  }

  private openDetail(lead: Lead): void {
    this.selected = lead;
    this.notice = '';
    this.mode = 'detail';
  }

  private startForm(mode: string): void {
    if (!this.allowWrite || this.loading || this.saving) return;
    if (mode === 'new') this.selected = undefined;
    const selected = mode === 'new' ? undefined : this.selected;
    if (mode !== 'new' && selected?.status !== 'open') return;
    this.copyFields(selected);
    if (mode === 'touch') this.notes = '';
    if (mode === 'convert' && selected?.company) {
      const matches = this.clients.filter((client: LeadClient) => client.name === selected.company);
      if (matches.length === 1) this.clientId = matches[0].id;
    }
    this.editRevision = this.revision;
    this.requestId = util.generateRandomUUID();
    this.initialFields = this.formFields();
    this.mode = mode;
    this.notice = '';
  }

  private openWorkbench(section: string): void {
    if (this.loading || this.saving || !this.sameScope(this.workspaceScope)) return;
    const params: WorkbenchRoute = { section: section };
    router.pushUrl({ url: 'pages/Workbench', params: params }).catch(() => {
      this.notice = '页面暂未打开，请重试。';
    });
  }

  private closeMode(): void {
    if (this.mode === 'list') {
      router.back();
      return;
    }
    this.mode = this.mode === 'detail' || !this.selected ? 'list' : 'detail';
    this.notice = '';
    this.conflict = false;
  }

  private async goBack(): Promise<void> {
    if (this.saving) return;
    if (this.mode !== 'list' && this.mode !== 'detail' && this.formFields() !== this.initialFields) {
      try {
        const scope = this.workspaceScope;
        const epoch = this.scopeEpoch;
        const result = await this.getUIContext().getPromptAction().showDialog({
          title: '放弃未保存的修改？',
          buttons: [{ text: '继续填写', color: $r('app.color.accent') }, { text: '放弃', color: $r('app.color.text_secondary') }]
        });
        if (!this.sameScope(scope, epoch) || result.index !== 1) return;
      } catch (_) { return; }
    }
    this.closeMode();
  }

  onBackPress(): boolean {
    this.goBack();
    return true;
  }

  private pickDate(): void {
    if (this.saving || this.datePickerOpen || !this.sameScope(this.workspaceScope)) return;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    const form = this.mode;
    this.datePickerOpen = true;
    try {
      this.getUIContext().showDatePickerDialog({
        start: calendarStart(), end: calendarEnd(), selected: pickerDate(this.followUpDate),
        lunar: false, showTime: false, mode: DatePickerMode.DATE,
        onDateAccept: (date: Date) => {
          if (this.sameScope(scope, epoch) && this.mode === form) this.followUpDate = pickedValue(date);
        },
        onDidDisappear: () => { if (epoch === this.scopeEpoch) this.datePickerOpen = false; }
      });
    } catch (_) {
      this.datePickerOpen = false;
      this.notice = '日期选择器未打开，请重试。';
    }
  }

  private async submit(): Promise<void> {
    if (this.saving || this.loading || !this.allowWrite || this.conflict || !this.sameScope(this.workspaceScope)) return;
    const lead = this.selected;
    if (this.mode !== 'new' && !lead) return;
    if (this.mode !== 'touch' && !this.title.trim()) {
      this.notice = '请填写需求简述。';
      return;
    }
    if (this.mode === 'touch' && !this.notes.trim()) {
      this.notice = '请填写沟通记录。';
      return;
    }
    if (this.mode === 'convert' && (this.newCompany ? !this.company.trim() : !this.clientId)) {
      this.notice = this.newCompany ? '请填写新客户全称。' : '请选择现有客户，或选择新建客户。';
      return;
    }
    const id = lead?.id ?? '';
    const revision = this.editRevision;
    const date = this.followUpDate;
    if (this.mode === 'touch') {
      await this.commit(() => app.client.touchLead(revision, id, this.notes.trim(), date), id, '已记录跟进。');
    } else if (this.mode === 'convert') {
      const request: LeadConversion = { id: id, title: this.title.trim(), categoryId: this.categoryId,
        company: this.newCompany ? this.company.trim() : '', clientId: this.newCompany ? '' : this.clientId,
        personId: this.newCompany ? '' : this.personId, createPerson: this.createPerson && !this.personId,
        stage: this.stage, followUpDate: date };
      await this.commit(() => app.client.convertLead(revision, request), id, '已转为商机。');
    } else {
      let cents: number | null;
      try { cents = leadBudgetCents(this.budget); }
      catch (_) { this.notice = '请填写有效预算，最多两位小数。'; return; }
      const draft: LeadDraft = { title: this.title.trim(), company: this.company.trim(), categoryId: this.categoryId,
        person: this.person.trim(), contact: this.contact.trim(), notes: this.notes.trim(), source: this.source,
        followUpDate: date, expectedCents: cents };
      await this.commit(() => app.client.saveLead(revision, draft, this.requestId, this.mode === 'new' ? '' : id),
        this.mode === 'new' ? '' : id, '线索已保存。');
    }
  }

  private async archive(lead: Lead): Promise<void> {
    if (!this.allowWrite || this.saving || this.loading || lead.status === 'converted') return;
    try {
      const scope = this.workspaceScope;
      const epoch = this.scopeEpoch;
      const revision = this.revision;
      const archived = lead.status !== 'archived';
      const action = archived ? '归档' : '恢复';
      const result = await this.getUIContext().getPromptAction().showDialog({
        title: action + '这条线索？',
        message: archived ? '归档后，记录仍可在「已归档」查看。' : '恢复后，这条线索将回到跟进中。',
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: action, color: $r('app.color.accent') }]
      });
      if (result.index === 1 && this.sameScope(scope, epoch)) {
        await this.commit(() => app.client.archiveLead(revision, lead.id, archived), lead.id, '线索已' + action + '。');
      }
    } catch (_) {}
  }

  private async commit(run: () => Promise<LeadResult>, leadId: string, confirmation: string): Promise<void> {
    if (this.saving || this.loading || !this.allowWrite) return;
    const scope = this.workspaceScope;
    const epoch = this.scopeEpoch;
    if (!this.sameScope(scope, epoch)) return;
    this.saving = true;
    this.notice = '';
    try {
      const result: LeadResult = await run();
      if (!this.sameScope(scope, epoch)) return;
      this.mode = 'list';
      this.initialFields = '';
      this.copyFields(undefined);
      const updated = await this.refresh();
      if (!this.sameScope(scope, epoch)) return;
      if (updated) {
        this.selected = this.rows.find((lead: Lead) => lead.id === (leadId || result.id));
        if (this.selected) this.mode = 'detail';
      }
      this.notice = updated ? confirmation : confirmation + ' 刷新未完成，请稍后重试。';
    } catch (error) {
      if (!this.sameScope(scope, epoch)) return;
      const reason = error as LedgerError;
      if (reason.status === 401) {
        app.lock();
      } else if (reason.status === 409 || !reason.status) {
        const conflictingForm = this.mode !== 'detail';
        const updated = await this.refresh();
        if (!this.sameScope(scope, epoch)) return;
        this.conflict = conflictingForm;
        this.notice = reason.status === 409 ?
          conflictingForm ? '数据已经变化，请核对最新线索后重新操作。' : '数据已经变化，请核对后重试。' :
          updated ? '提交结果未确认。请核对最新线索和跟进记录，再决定是否重试。' :
            '提交结果未确认，暂时无法刷新，请在网络恢复后核对。';
      } else {
        this.notice = reason.message || '未能保存，请稍后重试。';
      }
    } finally {
      if (this.sameScope(scope, epoch)) this.saving = false;
    }
  }

  @Builder
  SectionButton(label: string, section: string) {
    Button(label, { buttonStyle: ButtonStyleMode.TEXTUAL })
      .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
      .enabled(!this.loading && !this.saving)
      .onClick(() => { this.openWorkbench(section); })
  }

  @Builder
  LeadCard(lead: Lead) {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 8 }) {
        Text(lead.title).fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
          .width('100%').maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis })
        Text(this.leadSummary(lead)).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Row({ space: 12 }) {
          Text(this.budgetText(lead)).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
            .layoutWeight(1)
          LedgerStatus({ label: this.statusLabel(lead), tone: this.due(lead) ? 'warning' : 'neutral' })
        }.width('100%')
      }.alignItems(HorizontalAlign.Start).width('100%')
    }.width('100%').padding(18).backgroundColor($r('app.color.surface')).borderRadius(20)
      .onClick(() => { this.openDetail(lead); })
  }

  @Builder
  ListContent() {
    Column({ space: 14 }) {
      Search({ value: this.query, placeholder: '搜索需求、客户或联系方式' })
        .height(48).textFont({ size: 16 }).backgroundColor($r('app.color.input_surface')).borderRadius(14)
        .onChange((value: string) => { this.query = value; }).width('100%')
      Scroll() {
        Row({ space: 6 }) {
          ForEach(FILTERS, (filter: LeadFilter) => {
            Button(filter.title)
              .constraintSize({ minHeight: 44 }).fontSize(14).padding({ left: 12, right: 12 })
              .fontColor(this.filter === filter.key ? $r('app.color.accent') : $r('app.color.text_secondary'))
              .backgroundColor(this.filter === filter.key ? $r('app.color.accent_container') : Color.Transparent)
              .onClick(() => { this.filter = filter.key; })
          }, (filter: LeadFilter) => filter.key)
        }
      }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
      if (this.loading && !this.loaded) {
        LedgerEmpty({ title: '正在读取线索' })
      } else if (this.loaded && this.shown().length === 0) {
        LedgerEmpty({ title: this.query ? '没有匹配的线索' : '暂无此状态的线索' })
        if (this.query) {
          Button('清除搜索', { buttonStyle: ButtonStyleMode.TEXTUAL })
            .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
            .onClick(() => { this.query = ''; })
        }
      } else {
        ForEach(this.shown(), (lead: Lead) => { this.LeadCard(lead) },
          (lead: Lead) => lead.id + ':' + JSON.stringify(lead))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  DetailContent(lead: Lead) {
    Column({ space: 18 }) {
      Column({ space: 10 }) {
        Text(lead.title).fontSize(26).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        LedgerStatus({ label: this.statusLabel(lead), tone: this.due(lead) ? 'warning' : 'neutral' })
        Text(this.budgetText(lead)).fontSize(21).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
      }.width('100%').alignItems(HorizontalAlign.Start).padding(20).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      Column() {
        LedgerInfoRow({ label: '客户 / 品牌', value: lead.company })
        LedgerInfoRow({ label: '联系人', value: lead.person })
        LedgerInfoRow({ label: '联系方式', value: lead.contact })
        LedgerInfoRow({ label: '下次联系', value: lead.followUpDate || '待安排' })
        if (lead.owner) { LedgerInfoRow({ label: '跟进人', value: lead.owner }) }
        if (lead.notes) { LedgerInfoRow({ label: '需求备注', value: lead.notes }) }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(20).borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      if (lead.materials.length > 0) {
        Column({ space: 8 }) {
          LedgerHeading({ title: '客户材料' })
          ForEach(lead.materials, (material: LeadMaterial) => {
            Text(material.name).fontSize(16).fontColor($r('app.color.text_primary')).width('100%')
          }, (material: LeadMaterial) => material.id)
          this.SectionButton('打开材料与识别', 'leads')
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
      LedgerHeading({ title: '沟通记录' })
      if (lead.history.length === 0) {
        Text('暂无跟进记录').fontSize(14).fontColor($r('app.color.text_secondary'))
      }
      ForEach(lead.history, (record: LeadHistory) => {
        Column({ space: 6 }) {
          Text(record.date + ' · ' + record.actorName).fontSize(14).fontColor($r('app.color.text_secondary'))
          Text(record.note).fontSize(16).fontColor($r('app.color.text_primary'))
          if (record.followUpDate) {
            Text('下次联系 ' + record.followUpDate).fontSize(14).fontColor($r('app.color.text_secondary'))
          }
        }.width('100%').alignItems(HorizontalAlign.Start).padding(16).borderRadius(16)
          .backgroundColor($r('app.color.surface'))
      }, (record: LeadHistory) => record.id)
      if (this.allowWrite && lead.status === 'open') {
        Column() {
          LedgerMenuRow({ title: '编辑线索', onChoose: () => { this.startForm('edit'); } })
          Divider().color($r('app.color.contract_line'))
          LedgerMenuRow({ title: '转为商机', onChoose: () => { this.startForm('convert'); } })
          Divider().color($r('app.color.contract_line'))
          LedgerMenuRow({ title: '归档线索', onChoose: () => { this.archive(lead); } })
        }.width('100%').borderRadius(20).clip(true)
      } else if (lead.status === 'converted' && lead.opportunityId) {
        this.SectionButton('打开商机模块', 'crm')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  FieldSelector(label: string, value: string, choices: SelectOption[], onSelect: (index: number) => void) {
    Column({ space: 8 }) {
      Text(label).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      Select(choices).value(value).font({ size: 16 }).constraintSize({ minHeight: 48 }).width('100%')
        .onSelect((index: number) => { onSelect(index); })
    }.width('100%').margin({ bottom: 20 })
  }

  @Builder
  ConvertContent() {
    FormField({ label: '商机名称', value: this.title, placeholder: '填写商机名称',
      onValueChange: (value: string) => { this.title = value; } })
    Row({ space: 12 }) {
      Button('选择已有客户', { buttonStyle: ButtonStyleMode.TEXTUAL })
        .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent')).onClick(() => { this.newCompany = false; })
      Button('新建客户', { buttonStyle: ButtonStyleMode.TEXTUAL })
        .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent')).onClick(() => {
          this.newCompany = true; this.personId = ''; this.createPerson = false;
        })
    }.width('100%').margin({ bottom: 12 })
    if (this.newCompany) {
      FormField({ label: '新客户全称', value: this.company, placeholder: '填写正式客户名称',
        onValueChange: (value: string) => { this.company = value; } })
    } else {
      this.FieldSelector('关联客户', this.clientName(), this.selects(this.clients.map((client: LeadClient) => client.name)),
        (index: number) => {
          this.clientId = this.clients[index].id;
          this.personId = '';
          this.createPerson = false;
        })
      if (this.clientPeople().length > 0) {
        this.FieldSelector('已有联系人', this.clientPeople().find((person: LeadPerson) => person.id === this.personId)?.name ||
          '暂不关联联系人', this.peopleOptions(), (index: number) => {
          this.personId = index > 0 ? this.clientPeople()[index - 1].id : '';
          this.createPerson = false;
        })
      }
    }
    if (!this.personId && this.selected?.person) {
      Row({ space: 8 }) {
        Text('新建联系人 · ' + this.selected.person).layoutWeight(1).fontSize(14).fontColor($r('app.color.text_primary'))
        Toggle({ type: ToggleType.Switch, isOn: this.createPerson }).selectedColor($r('app.color.accent'))
          .onChange((on: boolean) => { this.createPerson = on; }).accessibilityText('新建联系人')
      }.width('100%').margin({ bottom: 16 })
    }
    this.FieldSelector('商机阶段', STAGE_TITLES[STAGES.indexOf(this.stage)], this.selects(STAGE_TITLES),
      (index: number) => { this.stage = STAGES[index]; })
  }

  @Builder
  FormContent() {
    Column() {
      if (this.mode === 'touch') {
        FormNote({ label: '沟通记录', value: this.notes, maxLength: 2200, placeholder: '记下本次沟通和下一步',
          onValueChange: (value: string) => { this.notes = value; } })
      } else if (this.mode === 'convert') {
        this.ConvertContent()
      } else {
        FormField({ label: '需求简述', value: this.title, placeholder: '填写这次需求',
          onValueChange: (value: string) => { this.title = value; } })
        FormField({ label: '客户 / 品牌', value: this.company, placeholder: '选填',
          onValueChange: (value: string) => { this.company = value; } })
        FormField({ label: '联系人', value: this.person, placeholder: '选填',
          onValueChange: (value: string) => { this.person = value; } })
        FormField({ label: '联系方式', value: this.contact, placeholder: '手机号、微信或邮箱',
          onValueChange: (value: string) => { this.contact = value; } })
        FormField({ label: '预算（元）', value: this.budget, placeholder: '待核对可留空',
          onValueChange: (value: string) => { this.budget = value; } })
        this.FieldSelector('线索来源', this.source, this.selects(SOURCES), (index: number) => { this.source = SOURCES[index]; })
        FormNote({ label: '需求备注', value: this.notes, maxLength: 2000, placeholder: '范围、数量、时间和待确认事项',
          onValueChange: (value: string) => { this.notes = value; } })
      }
      FormDate({ label: '下次联系', value: this.followUpDate, optional: true,
        onPick: () => { this.pickDate(); }, onClear: () => { this.followUpDate = ''; } })
    }.width('100%').padding(20).borderRadius(20).backgroundColor($r('app.color.surface'))
      .enabled(!this.saving)
  }

  private pageTitle(): string {
    if (this.mode === 'list') return '线索';
    if (this.mode === 'detail') return '线索详情';
    if (this.mode === 'touch') return '记录跟进';
    if (this.mode === 'convert') return '转为商机';
    return this.mode === 'new' ? '新建线索' : '编辑线索';
  }

  @Builder
  Feedback() {
    if (this.notice || this.fetchError) {
      Text(this.notice || this.fetchError).fontSize(14).lineHeight(22)
        .fontColor($r('app.color.warning_text')).width('100%').padding(12).borderRadius(12)
        .backgroundColor($r('app.color.warning_surface'))
    }
  }

  @Builder
  PrimaryAction() {
    if (this.mode === 'list' && this.allowWrite) {
      Button('新建线索').width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(!this.loading).onClick(() => { this.startForm('new'); })
    } else if (this.mode === 'detail' && this.allowWrite && this.selected && this.selected.status !== 'converted') {
      Button(this.selected.status === 'archived' ? '恢复线索' : '记录跟进')
        .width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(!this.saving && !this.loading).onClick(() => {
          if (this.selected?.status === 'archived') this.archive(this.selected);
          else this.startForm('touch');
        })
    } else if (this.mode !== 'list' && this.mode !== 'detail') {
      Button(this.saving ? '正在提交…' : this.mode === 'convert' ? '确认转商机' : '保存')
        .width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(this.allowWrite && !this.loading && !this.saving && !this.conflict)
        .onClick(() => { this.submit(); })
    }
  }

  build() {
    if (this.locked || !this.visible) {
      Column().width('100%').height('100%').backgroundColor($r('app.color.canvas'))
    } else {
      Column() {
        Row({ space: 8 }) {
          Button('返回', { buttonStyle: ButtonStyleMode.TEXTUAL })
            .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
            .enabled(!this.saving).onClick(() => { this.goBack(); })
          Text(this.pageTitle()).fontSize(24).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
            .layoutWeight(1)
          if (this.mode === 'list') {
            Button(this.loading ? '读取中' : '刷新', { buttonStyle: ButtonStyleMode.TEXTUAL })
              .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
              .enabled(!this.loading && !this.saving).onClick(() => { this.refresh(); })
          }
        }.width('100%').constraintSize({ maxWidth: 760 }).padding({ left: 12, right: 12, top: 6, bottom: 6 })
        Stack({ alignContent: Alignment.Top }) {
          Scroll(this.listScroller) {
            Column({ space: 12 }) {
              if (this.mode === 'list') {
                this.Feedback()
              }
              if (this.loaded) {
                this.SectionButton('材料与豆包识别', 'leads')
              }
              this.ListContent()
            }.width('100%').constraintSize({ maxWidth: 760 })
              .padding({ left: 20, right: 20, top: 10, bottom: 20 }).alignItems(HorizontalAlign.Start)
          }.width('100%').height('100%').align(Alignment.Top)
            .visibility(this.mode === 'list' ? Visibility.Visible : Visibility.Hidden)
          if (this.mode !== 'list') {
            Scroll() {
              Column({ space: 12 }) {
                this.Feedback()
                if (this.mode === 'detail' && this.selected) {
                  this.DetailContent(this.selected)
                } else {
                  this.FormContent()
                }
              }.width('100%').constraintSize({ maxWidth: 760 })
                .padding({ left: 20, right: 20, top: 10, bottom: 20 }).alignItems(HorizontalAlign.Start)
            }.width('100%').height('100%').align(Alignment.Top)
          }
        }.width('100%').layoutWeight(1)
        Column() {
          this.PrimaryAction()
        }.width('100%').constraintSize({ maxWidth: 760 }).padding({ left: 20, right: 20, bottom: 12 })
      }.width('100%').height('100%')
        .padding({ top: this.safeTop, bottom: this.safeBottom, left: this.safeLeft, right: this.safeRight })
        .backgroundColor($r('app.color.canvas'))
    }
  }
}
