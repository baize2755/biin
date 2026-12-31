import { util } from '@kit.ArkTS';
import { appController as app } from '../services/AppController';
import { amountPreferenceKey } from '../services/HomePreferences';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { recordArray } from '../core/ContractForms';
import { validDisplayDay } from '../core/ProjectDisplay';
import { ChatTurn, QUESTIONS, MODULE_KEYS, MODULE_TITLES, stringsOf } from '../core/Studio';

@Component
export struct InsightConversation {
  @Prop topic: string = '';
  @Prop projectId: string = '';
  @Prop leadId: string = '';
  @Prop pitchId: string = '';
  @Prop audience: string = '';
  @Prop startSettings: boolean = false;
  closePanel: () => void = (): void => {};
  @StorageLink('reducedMotion') private reduced: boolean = false;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('locked') private locked: boolean = true;
  @State private masking: boolean = true;
  @State private revealed: string[] = [];
  @State private focusedScope: boolean = true;
  @State private history: ChatTurn[] = [];
  @State private question: string = '';
  @State private warning: string = '';
  @State private running: string = '';
  @State private waiting: boolean = true;
  @State private editing: boolean = false;
  @State private policy: DataRecord = {};
  @State private access: boolean = false;
  @State private financial: boolean = false;
  @State private modules: string[] = [];
  @State private older: boolean = false;
  @State private glow: boolean = false;
  private ticket: number = 0;
  private scope: string = '';
  private expires: number = -1;

  aboutToAppear(): void {
    this.scope = app.scope;
    this.revealed = [];
    this.glow = true;
    this.resume();
  }

  aboutToDisappear(): void {
    this.stopChat();
    this.scope = '';
    this.revealed = [];
    this.history = [];
    this.policy = {};
    this.question = '';
    clearTimeout(this.expires);
  }

  private valid(ticket: number): boolean {
    return this.scope.length > 0 && this.scope === app.scope && !this.locked && this.visible && ticket === this.ticket;
  }

  private report(error: LedgerError, ticket: number): void {
    if (!this.valid(ticket)) {
      return;
    }
    if ([401, 403, 409].includes(error.status)) {
      this.history = [];
      app.insights.reset();
      this.editing = false;
    }
    if (error.status === 401) {
      app.lock();
      return;
    }
    this.warning = error.status === 404 ? '工作台暂未提供经营问答，可继续查看下方指引。' :
      error.message || '连接中断，请重新核对。';
  }

  private expire(): void {
    clearTimeout(this.expires);
    const oldest = this.history[this.history.length - 1];
    if (!oldest) {
      return;
    }
    this.expires = setTimeout((): void => {
      if (this.scope && this.scope === app.scope) {
        this.history = app.insights.getRecent(this.scope);
        this.expire();
      }
    }, Math.max(100, oldest.at + 596000 - Date.now()));
  }

  private async resume(): Promise<void> {
    const ticket = ++this.ticket;
    this.waiting = true;
    const client = app.client;
    try {
      const key = amountPreferenceKey(client.origin, client.session.accountId);
      const stored = await app.vault.read(key).catch((): string => 'hide');
      if (!this.valid(ticket)) {
        return;
      }
      this.masking = stored !== '' && stored !== 'show';
      const turns = app.insights.getRecent(this.scope);
      if (turns.length && !app.offline) {
        const query: DataRecord = { action: 'resume', ids: turns.map((t: ChatTurn): string => t.id) };
        const ok = await client.workspacePost(QUESTIONS, query);
        if (!this.valid(ticket)) {
          return;
        }
        if (ok['valid'] === true) {
          this.history = turns;
          this.expire();
        } else {
          app.insights.reset();
        }
      }
    } catch (e) {
      this.report(e as LedgerError, ticket);
    } finally {
      if (this.valid(ticket)) {
        this.waiting = false;
        if (this.startSettings) {
          this.settings(false);
        }
      }
    }
  }

  private sessionContext(selected: string): DataRecord {
    const ctx: DataRecord = { page: this.topic };
    if (selected || (this.focusedScope && this.projectId)) {
      ctx['projectId'] = selected || this.projectId;
    }
    if (this.focusedScope && this.leadId) {
      ctx['leadId'] = this.leadId;
    }
    if (this.focusedScope && this.pitchId) {
      const pitch: DataRecord = { id: this.pitchId, audience: this.audience };
      ctx['pitch'] = pitch;
    }
    return ctx;
  }

  private async ask(raw: string, analyze: boolean = false, selected: string = ''): Promise<void> {
    const query = raw.trim();
    if (!query || this.waiting || this.running || !this.valid(this.ticket)) {
      return;
    }
    if (app.offline) {
      this.warning = '网络恢复后再核对实时记录。';
      return;
    }
    const ticket = ++this.ticket;
    const client = app.client;
    const request = util.generateRandomUUID(true);
    this.running = request;
    this.warning = '';
    const body: DataRecord = { action: 'ask', id: request, context: this.sessionContext(selected), text: query };
    if (analyze) {
      body['analyze'] = true;
    }
    if (this.focusedScope && this.history.length > 0) {
      body['previous'] = this.history[0].id;
    }
    try {
      const fact = await client.workspacePost(QUESTIONS, body);
      if (!this.valid(ticket) || text(fact, 'id') !== request) {
        return;
      }
      if (query === this.question.trim()) {
        this.question = '';
      }
      this.focusedScope = true;
      const turn = new ChatTurn(request, query, fact);
      this.history = [turn].concat(this.history.slice(0, 9));
      app.insights.keep(this.scope, this.history);
      this.expire();
      let running = fact['running'] === true;
      while (running && this.valid(ticket)) {
        const next: DataRecord = { action: 'read', id: request, offset: turn.analysis.length };
        const part = await client.workspacePost(QUESTIONS, next);
        if (!this.valid(ticket)) {
          return;
        }
        turn.appendReply(part);
        this.history = this.history.slice();
        running = part['done'] !== true;
      }
    } catch (e) {
      if (this.valid(ticket)) {
        this.report(e as LedgerError, ticket);
        client.workspacePost(QUESTIONS, { action: 'stop', id: request }).catch((): void => {});
      }
    } finally {
      if (this.valid(ticket)) {
        this.running = '';
      }
    }
  }

  private stopChat(): void {
    this.ticket++;
    if (this.running && app.scope && this.scope === app.scope) {
      app.client.workspacePost(QUESTIONS, { action: 'stop', id: this.running }).catch((): void => {});
      this.warning = '已停止。';
    }
    this.running = '';
    this.waiting = false;
  }

  private async clearChat(): Promise<void> {
    this.stopChat();
    const ticket = this.ticket;
    this.waiting = true;
    this.history = [];
    this.question = '';
    this.warning = '';
    this.older = false;
    app.insights.reset();
    try {
      await app.client.workspacePost(QUESTIONS, { action: 'forget' });
    } catch (e) {
      this.report(e as LedgerError, ticket);
    } finally {
      if (this.valid(ticket)) {
        this.waiting = false;
      }
    }
  }

  private async settings(save: boolean): Promise<void> {
    if (this.waiting || this.running || !this.valid(this.ticket)) {
      return;
    }
    this.waiting = true;
    this.warning = '';
    const ticket = ++this.ticket;
    const request: DataRecord = { action: save ? 'configure' : 'settings' };
    if (save) {
      request['enabled'] = this.access;
      request['financial'] = this.financial;
      request['modules'] = this.modules;
      request['revision'] = this.policy['revision'];
      request['origin'] = text(this.policy, 'origin');
    }
    try {
      const policy = await app.client.workspacePost(QUESTIONS, request);
      if (!this.valid(ticket)) {
        return;
      }
      this.policy = policy;
      this.access = policy['enabled'] === true;
      this.financial = policy['financial'] === true;
      this.modules = stringsOf(policy, 'modules');
      this.editing = !save;
      if (save) {
        app.insights.reset();
        this.history = [];
        this.warning = '问答设置已保存。';
      }
    } catch (e) {
      this.report(e as LedgerError, ticket);
    } finally {
      if (this.valid(ticket)) {
        this.waiting = false;
      }
    }
  }

  private allowLink(page: string): boolean {
    return !this.topic.toLowerCase().includes('form') &&
      ['tax', 'network', 'crm', 'calendar', 'projects', 'reports', 'entries', 'contracts'].includes(page);
  }

  private openSource(source: DataRecord): void {
    const page = text(source, 'page');
    if (!this.allowLink(page) || !this.valid(this.ticket)) {
      return;
    }
    const pitch = source['pitch'] === true && (page === 'network' || page === 'crm');
    const id = text(source, 'id');
    const screen = page === 'calendar' && validDisplayDay(id) ? 'pages/AnswerDay' :
      page === 'projects' && id ? 'pages/ProjectLifecycle' : pitch ? 'pages/Pitches' : page === 'tax' ? 'pages/TaxReminders' : page === 'crm' ? 'pages/Leads' :
      page === 'network' ? 'pages/Pitches' : 'pages/Workbench';
    const params: DataRecord = { section: page === 'crm' ? 'leads' : page };
    if (page === 'calendar') params['day'] = id;
    if (page === 'projects' && id) params['projectId'] = id;
    if (page === 'entries' || page === 'reports') {
      params['month'] = text(source, 'month');
      if (page === 'entries' && id) params['projectId'] = id;
    }
    if (page === 'crm' && !pitch) {
      if (id === 'opportunities') params['section'] = 'opportunities';
      else if (source['timeline'] === true && id) {
        params['leadId'] = id;
        params['timeline'] = true;
      }
    }
    if (page === 'network' || pitch) {
      params['audience'] = page === 'network' ? 'network' : 'local';
      params['pitchId'] = text(source, 'id');
    }
    if (page === 'tax') {
      params['eventId'] = text(source, 'id');
      params['month'] = text(source, 'month');
    }
    this.getUIContext().getRouter().pushUrl({ url: screen, params: params }).then((): void => {
      this.closePanel();
    }).catch((): void => {
      this.warning = '请从工作台打开对应模块。';
    });
  }

  private defaults(): string[] {
    if (this.history.length) {
      return stringsOf(this.history[0].result, 'prompts');
    }
    if (this.focusedScope && (this.pitchId || this.leadId)) {
      return ['我方承担多少？', '已垫付多少？'];
    }
    if (this.focusedScope && this.projectId) {
      return ['这个项目进度怎么样？', '这单还剩多少应收？'];
    }
    if (this.topic === 'tax') {
      return ['本月税务还有什么？', '哪些凭证要补？'];
    }
    return ['明天我有活吗？', '本周需要跟进哪些线索？', '本月回款多少？'];
  }

  @Builder
  smallAction(caption: string, tap: () => void) {
    Button(caption, { buttonStyle: ButtonStyleMode.TEXTUAL })
      .constraintSize({ minHeight: 44, minWidth: 44 }).fontSize(13).fontColor($r('app.color.accent'))
      .padding({ left: 4, right: 8 }).enabled(!this.waiting && !this.running).onClick(tap)
  }

  @Builder
  policyToggle(title: string, active: boolean, ready: boolean, change: (value: boolean) => void) {
    Row({ space: 8 }) {
      Text(title).fontSize(15).fontColor($r('app.color.text_primary')).layoutWeight(1)
      Toggle({ type: ToggleType.Switch, isOn: active }).selectedColor($r('app.color.contract_action'))
        .accessibilityText(title).enabled(ready && !this.waiting).onChange(change)
    }.width('100%').constraintSize({ minHeight: 46 })
  }

  @Builder
  policyPanel() {
    Column({ space: 10 }) {
      if (this.policy['canManage'] === true) {
        Text(text(this.policy, 'source')).width('100%').fontSize(16).fontColor($r('app.color.text_primary'))
        Text(text(this.policy, 'model') + ' · ' + text(this.policy, 'charge'))
          .width('100%').fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary'))
        if (this.policy['ready'] !== true || this.policy['changed'] === true) {
          Text(this.policy['ready'] !== true ? '请先在工作台中连接豆包。' : '服务来源已更改，请核对后再开启。')
            .width('100%').fontSize(14).fontColor($r('app.color.warning_text'))
        }
        this.policyToggle('开启智能分析', this.access, this.policy['ready'] === true || this.access,
          (on: boolean): void => { this.access = on; })
        Text('查数在工作台内完成。分析时只发送所选模块的统计摘要，原问题、客户名和单据留在工作台。')
          .width('100%').fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary'))
        if (this.access) {
          this.policyToggle('允许财税及投入摘要', this.financial, true, (on: boolean): void => {
            this.financial = on;
            if (!on) {
              this.modules = this.modules.filter((v: string): boolean => MODULE_KEYS.indexOf(v) < 3);
            }
          })
          ForEach(MODULE_KEYS, (key: string, index: number) => {
            if (index < 3 || this.financial) {
              this.policyToggle(MODULE_TITLES[index], this.modules.includes(key), true, (on: boolean): void => {
                this.modules = this.modules.filter((v: string): boolean => v !== key);
                if (on) {
                  this.modules = this.modules.concat([key]);
                }
              })
            }
          }, (key: string): string => key)
        }
        Button('保存问答设置').width('100%').constraintSize({ minHeight: 48 })
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .enabled(!this.waiting && (!this.access || (this.modules.length > 0 && this.policy['ready'] === true)))
          .onClick(() => { this.settings(true); })
      } else {
        Text('可以按权限查看记录。智能分析请由工作室主账号管理。')
          .width('100%').fontSize(15).fontColor($r('app.color.text_secondary'))
      }
    }.padding(18).width('100%').borderRadius(20).backgroundColor($r('app.color.surface'))
  }

  @Builder
  metricCard(row: DataRecord, first: boolean) {
    Column({ space: 5 }) {
      Text(text(row, 'label')).width('100%').fontSize(14).fontWeight(FontWeight.Medium)
        .fontColor(row['tone'] === 'attention' ? $r('app.color.contract_danger') : $r('app.color.accent'))
      Text(text(row, 'value')).width('100%').fontSize(first ? 25 : 20).fontWeight(FontWeight.Bold)
        .fontColor(row['tone'] === 'attention' ? $r('app.color.contract_danger') : $r('app.color.text_primary'))
      if (text(row, 'detail')) {
        Text(text(row, 'detail')).width('100%').fontSize(13).lineHeight(20).fontColor($r('app.color.text_secondary'))
      }
    }.padding(first ? 18 : 14).width('100%').borderRadius(16)
      .linearGradient({ angle: 138, colors: [[first ? $r('app.color.home_sky') : $r('app.color.surface'), 0],
        [first ? $r('app.color.home_lilac') : $r('app.color.surface'), 1]] })
  }

  private concealed(turn: ChatTurn): boolean {
    return this.masking && turn.sensitive() && !this.revealed.includes(turn.id);
  }

  @Builder
  response(turn: ChatTurn, latest: boolean) {
    Column({ space: 10 }) {
      if (this.concealed(turn)) {
        this.smallAction('仅显示这条金额', (): void => {
          this.revealed = [turn.id].concat(this.revealed.slice(0, 9));
        })
      } else {
        Text(turn.query).fontSize(16).lineHeight(24).fontColor($r('app.color.accent'))
          .fontWeight(FontWeight.Medium).width('100%')
        Text([text(turn.result, 'scope'), text(turn.result, 'period')].filter((s: string): boolean => !!s).join(' · '))
          .fontSize(13).fontColor($r('app.color.text_secondary')).width('100%')
        if (turn.showCards()) {
          ForEach(recordArray(turn.result, 'cards'), (row: DataRecord, index: number) => {
            this.metricCard(row, index === 0)
          }, (row: DataRecord): string => text(row, 'label') + text(row, 'value'))
        } else {
          Text(text(turn.result, 'summary')).fontSize(17).lineHeight(26).width('100%')
            .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        }
        ForEach(turn.details(), (line: string) => {
          Text(line).fontSize(15).lineHeight(23).width('100%').fontColor($r('app.color.text_primary'))
        }, (line: string, i: number): string => i + line)
        if (recordArray(turn.result, 'cards').length) {
          Button(turn.plain ? '查看卡片' : '查看原文', { buttonStyle: ButtonStyleMode.TEXTUAL })
            .constraintSize({ minHeight: 44 }).padding({ left: 2, right: 12 })
            .fontSize(12).fontColor($r('app.color.accent')).onClick(() => {
              turn.plain = !turn.plain;
              this.history = this.history.slice();
            })
        }
        if (this.masking && turn.sensitive()) {
          this.smallAction('隐藏这条金额', (): void => {
            this.revealed = this.revealed.filter((id: string): boolean => id !== turn.id);
          })
        }
        if (text(turn.result, 'notice')) {
          Text(text(turn.result, 'notice')).fontSize(13).lineHeight(20).width('100%')
            .fontColor($r('app.color.text_secondary'))
        }
        if (turn.analysis) {
          Column({ space: 6 }) {
            Text('豆包建议 · 供参考').width('100%').fontSize(14).fontColor($r('app.color.home_star'))
            Text(turn.analysis).width('100%').fontSize(15).lineHeight(24).fontColor($r('app.color.text_primary'))
          }.width('100%').padding(16).backgroundColor($r('app.color.surface')).borderRadius(16)
        }
        if (turn.warning) {
          Text(turn.warning).fontSize(14).width('100%').fontColor($r('app.color.warning_text'))
        }
        if (latest) {
          ForEach(recordArray(turn.result, 'choices'), (choice: DataRecord) => {
            this.smallAction(text(choice, 'label'), (): void => {
              this.ask(text(choice, 'text'), false, text(choice, 'projectId'));
            })
          }, (choice: DataRecord): string => text(choice, 'label') + text(choice, 'projectId'))
          ForEach(recordArray(turn.result, 'sources'), (source: DataRecord) => {
            if (this.allowLink(text(source, 'page'))) {
              this.smallAction(text(source, 'label') + ' ›', (): void => { this.openSource(source); })
            } else {
              Text('来源 · ' + text(source, 'label')).width('100%').fontSize(13).fontColor($r('app.color.text_secondary'))
            }
          }, (source: DataRecord): string => text(source, 'label'))
          Text(text(turn.result, 'used')).fontSize(13).lineHeight(20).width('100%')
            .fontColor($r('app.color.text_secondary'))
          if (turn.result['shared']) {
            Text(stringsOf(turn.result, 'shared').join('，')).fontSize(13).lineHeight(20).width('100%')
              .fontColor($r('app.color.text_secondary'))
          } else if (turn.result['canAnalyze'] === true) {
            this.smallAction('进一步分析', (): void => { this.ask(turn.query, true); })
          }
        }
      }
    }.alignItems(HorizontalAlign.Start).width('100%')
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        Circle().width(30).height(30)
          .linearGradient({ angle: 145, colors: [['#A2E8FF', 0], ['#6E92F2', 0.45], ['#9D72E8', 1]] })
          .scale({ x: this.glow ? 1 : 0.92, y: this.glow ? 1 : 0.92 })
          .animation({ duration: this.reduced ? 0 : 1900, iterations: this.reduced ? 1 : -1, playMode: PlayMode.Alternate })
          .accessibilityLevel('no')
        Text(this.editing ? '问答设置' : '经营问答').fontWeight(FontWeight.Medium).fontSize(18)
          .fontColor($r('app.color.text_primary')).layoutWeight(1)
        if (!this.editing && this.history.length) {
          this.smallAction('清空', (): void => { this.clearChat(); })
        }
        this.smallAction(this.editing ? '返回' : '设置', (): void => {
          if (this.editing) {
            this.editing = false;
          } else {
            this.settings(false);
          }
        })
      }.width('100%')
      if (this.warning || this.waiting || this.running) {
        Text(this.warning || (this.running ? '正在核对记录和建议…' : '正在核对本次会话…'))
          .fontSize(14).lineHeight(22).width('100%').fontColor($r('app.color.text_secondary'))
      }
      if (this.editing) {
        this.policyPanel()
      } else {
        if (this.leadId || this.pitchId || this.projectId || this.history.length) {
          this.policyToggle(this.pitchId || this.leadId ? '关联当前线索' :
            this.projectId ? '关联当前项目' : '沿用上次提问范围', this.focusedScope, !this.running,
          (value: boolean): void => { this.focusedScope = value; })
        }
        Row({ space: 8 }) {
          TextInput({ text: this.question, placeholder: '问问工作台' }).maxLength(600).height(50)
            .fontColor($r('app.color.text_primary')).fontSize(16).backgroundColor($r('app.color.surface'))
            .layoutWeight(1).enabled(!this.running && !this.waiting).enterKeyType(EnterKeyType.Send)
            .onChange((v: string): void => { this.question = v; }).onSubmit(() => { this.ask(this.question); })
          Button(this.running ? '停止' : '发送').constraintSize({ minHeight: 46, minWidth: 68 })
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .enabled(!this.waiting && (!!this.running || !!this.question.trim()))
            .onClick(() => {
              if (this.running) {
                this.stopChat();
              } else {
                this.ask(this.question);
              }
            })
        }.width('100%')
        if (!this.history.length) {
          Text('查数在工作台完成。问答临时保留，可在设置中选择是否启用智能分析。')
            .fontSize(13).width('100%').lineHeight(20).fontColor($r('app.color.text_secondary'))
        }
        ForEach(this.history.slice(0, 1), (turn: ChatTurn) => {
          this.response(turn, true)
        }, (turn: ChatTurn): string => turn.id + ':' + turn.plain + ':' + this.concealed(turn) + ':' + turn.analysis.length + ':' + turn.warning)
        if (!this.running && (!this.history.length || !this.concealed(this.history[0]))) {
          Scroll() {
            Row({ space: 10 }) {
              ForEach(this.defaults(), (q: string) => {
                Button(q).fontSize(14).constraintSize({ minHeight: 44 }).enabled(!this.waiting)
                  .backgroundColor($r('app.color.accent_container')).fontColor($r('app.color.accent'))
                  .onClick(() => { this.ask(q); })
              }, (q: string): string => q)
            }
          }.scrollable(ScrollDirection.Horizontal).width('100%').scrollBar(BarState.Off)
        }
        if (this.history.length > 1) {
          this.smallAction(this.older ? '收起更早对话' : '更早的对话 · ' + (this.history.length - 1),
            (): void => { this.older = !this.older; })
          if (this.older) {
            ForEach(this.history.slice(1), (turn: ChatTurn) => {
              Divider()
              this.response(turn, false)
            }, (turn: ChatTurn): string => turn.id + ':' + turn.plain + ':' + this.concealed(turn))
          }
        }
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
