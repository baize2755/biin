import { LedgerMenuRow } from './LedgerUI';
import { InsightConversation } from './InsightConversation';
import { glassButtonMaterial } from './HarmonyChrome';
import { appController as app } from '../services/AppController';
import { DataRecord, LedgerError } from '../core/LedgerCore';
import { GUIDE_API, GuideTopic, GuideReply, pageTopic, readGuide, SIGN_IN_GUIDE } from '../core/PageGuide';

@Component
export struct PageGuide {
  @Prop glass: boolean = false;
  @Prop projectId: string = '';
  @Prop leadId: string = '';
  @Prop pitchId: string = '';
  @Prop audience: string = '';
  @Prop startSettings: boolean = false;
  @Prop @Watch('dismiss') topic: string = 'general';
  @Prop @Watch('dismiss') signIn: boolean = false;
  @StorageLink('locked') @Watch('dismiss') private locked: boolean = true;
  @StorageLink('appVisible') @Watch('dismiss') private visible: boolean = true;
  @State private opened: boolean = false;
  @State private answer: GuideReply | undefined = undefined;
  @State private expanded: boolean = false;
  @State private pending: boolean = false;
  @State private feedback: string = '';
  private generation: number = 0;
  private scope: string = '';

  private tips(): GuideTopic {
    if (this.signIn && this.topic === 'privacy') {
      return {
        key: 'privacy', title: '联系开发者',
        start: '点隐私联系邮箱旁的「复制」，在邮件中说明相关功能和需要处理的问题。',
        check: '请勿发送密码、验证码、完整证件或客户账目。'
      };
    }
    return this.signIn ? SIGN_IN_GUIDE : pageTopic(this.topic);
  }

  aboutToDisappear(): void {
    this.dismiss();
  }

  private dismiss(): void {
    this.generation++;
    this.opened = false;
    this.answer = undefined;
    this.expanded = false;
    this.feedback = '';
    this.pending = false;
    this.scope = '';
  }

  private showTips(): void {
    if (!this.visible || this.opened || (!this.signIn && (this.locked || !app.scope))) {
      return;
    }
    this.dismiss();
    this.opened = true;
    if (this.signIn) {
      return;
    }
    this.scope = app.scope;
    this.fetchAdvice(false);
  }

  private async fetchAdvice(generate: boolean): Promise<void> {
    if (!this.opened || this.pending || this.signIn || this.locked || !this.visible ||
      !this.scope || this.scope !== app.scope || (generate && !this.answer?.canAsk)) {
      return;
    }
    if (app.offline) {
      this.feedback = '当前离线，可先看本机提示。';
      return;
    }
    const generation = ++this.generation;
    const client = app.client;
    const topic = this.tips().key;
    const valid = (): boolean => generation === this.generation && this.opened && !this.locked && this.visible &&
      this.scope === app.scope && client === app.client && topic === this.tips().key;
    this.pending = true;
    this.feedback = '';
    try {
      const request: DataRecord = { topic: topic };
      const response = generate ? await client.workspacePost(GUIDE_API, request) :
        await client.workspaceGet(GUIDE_API + '?topic=' + encodeURIComponent(topic));
      if (!valid()) {
        return;
      }
      const next = readGuide(response);
      if (generate && !next.ai) {
        this.feedback = '暂未生成示例，可先参考本页提示。';
        return;
      }
      this.answer = next;
    } catch (error) {
      if (!valid()) {
        return;
      }
      const status = (error as LedgerError).status;
      if (status === 401) {
        this.dismiss();
        app.lock();
        return;
      }
      if (status === 403 || status === 404) {
        this.answer = undefined;
        this.feedback = '当前账号或工作台暂未提供在线指引。';
      } else {
        this.feedback = status === 429 ? '操作较频繁，请稍后再试。' : '暂时无法获取建议，可先参考本页提示。';
      }
    } finally {
      if (valid()) {
        this.pending = false;
      }
    }
  }

  @Builder
  note(label: string, body: string) {
    Column({ space: 6 }) {
      Text(label).fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent')).width('100%')
      Text(body).fontSize(16).lineHeight(26).fontColor($r('app.color.text_primary')).width('100%')
    }.width('100%')
  }

  @Builder
  helpBody() {
    Column({ space: 18 }) {
      Column({ space: 16 }) {
        this.note('怎么做', this.tips().start)
        this.note('留意一下', this.tips().check)
      }.width('100%').padding(18).borderRadius(20)
        .linearGradient({ angle: 145, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.home_lilac'), 0.55],
          [$r('app.color.home_mist'), 1]] })
      if (this.answer?.ai) {
        this.note('AI 示例 · 供参考', this.answer.summary)
      } else if (this.answer) {
        Column({ space: 6 }) {
          Button(this.expanded ? '收起工作台提示' : '查看更多工作台提示')
            .constraintSize({ minHeight: 44 }).fontSize(15).padding({ left: 0, right: 12 })
            .fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
            .onClick(() => { this.expanded = !this.expanded; })
          if (this.expanded) {
            Text(this.answer.summary).fontSize(15).lineHeight(24).fontColor($r('app.color.text_primary')).width('100%')
          }
        }.width('100%').alignItems(HorizontalAlign.Start)
      }
      if (this.pending && !this.answer) {
        Text('正在读取工作台提示…').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
      }
      if (this.feedback) {
        Text(this.feedback).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
      }
      if (this.answer?.canAsk) {
        Column({ space: 10 }) {
          Text('仅发送页面主题，不读取你填写的内容。生成可能消耗 AI 额度。')
            .width('100%').fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary'))
          Button(this.pending ? '正在生成…' : this.answer.ai ? '重新生成 AI 示例' : '生成 AI 示例')
            .constraintSize({ minHeight: 48 }).width('100%').fontSize(16)
            .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
            .enabled(!this.pending).onClick(() => { this.fetchAdvice(true); })
        }.width('100%')
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  panel() {
    if (this.opened && !this.signIn && !this.locked && this.visible && this.scope === app.scope) {
      InsightConversation({ topic: this.tips().key, pageTitle: this.tips().title, projectId: this.projectId,
        leadId: this.leadId, pitchId: this.pitchId, audience: this.audience, startSettings: this.startSettings,
        closePanel: (): void => { this.dismiss(); } }) {
        this.helpBody()
      }
    } else {
      Column() {
        Row({ space: 10 }) {
          SymbolGlyph($r('sys.symbol.star_fill')).fontSize(22).fontColor([$r('app.color.home_star')]).accessibilityLevel('no')
          Text(this.tips().title).fontSize(21).fontWeight(FontWeight.Medium).layoutWeight(1)
            .fontColor($r('app.color.text_primary'))
          Button('关闭').constraintSize({ minHeight: 44, minWidth: 56 }).backgroundColor(Color.Transparent)
            .fontColor($r('app.color.accent')).onClick(() => { this.dismiss(); })
        }.width('100%').padding({ left: 20, right: 10, top: 4, bottom: 10 })
        Scroll() {
          Column() {
            if (this.signIn) {
              this.helpBody()
            }
          }.width('100%').constraintSize({ maxWidth: 680 }).padding({ left: 20, right: 20, bottom: 32 })
        }.layoutWeight(1).width('100%').align(Alignment.Top).scrollBar(BarState.Auto)
      }.width('100%').height('100%').backgroundColor($r('app.color.canvas'))
    }
  }

  build() {
    if (this.startSettings) {
      Column() {
        LedgerMenuRow({ title: '经营问答', subtitle: '智能分析、可用数据与对话管理',
          leadingIcon: $r('sys.symbol.star_fill'), onChoose: () => { this.showTips(); } })
      }.width('100%')
        .bindSheet($$this.opened, this.panel, { height: SheetSize.LARGE, showClose: false, dragBar: true,
        keyboardAvoidMode: SheetKeyboardAvoidMode.RESIZE_ONLY,
          backgroundColor: $r('app.color.canvas'), onDisappear: () => { this.dismiss(); } })
    } else {
    Button({ type: ButtonType.Circle, buttonStyle: ButtonStyleMode.TEXTUAL }) {
      SymbolGlyph($r('sys.symbol.star_fill')).fontSize(21).fontColor([$r('app.color.home_star')]).accessibilityLevel('no')
    }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
      .systemMaterial(this.glass ? glassButtonMaterial() : undefined)
      .accessibilityText(this.tips().title + (this.signIn ? '，查看本页指引' : '，打开经营问答和本页指引'))
      .enabled(this.visible && (this.signIn || !this.locked))
      .onClick(() => { this.showTips(); })
      .bindSheet($$this.opened, this.panel, { height: SheetSize.LARGE, showClose: false, dragBar: true,
        keyboardAvoidMode: SheetKeyboardAvoidMode.RESIZE_ONLY,
        backgroundColor: $r('app.color.canvas'), onDisappear: () => { this.dismiss(); } })
    }
  }
}
