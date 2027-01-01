import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { iap } from '@kit.IAPKit';
import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { glassButtonMaterial, harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { LedgerBackButton, LedgerHeading, LedgerEmpty } from '../components/LedgerUI';
import { PageGuide } from '../components/PageGuide';
import { appController as app } from '../services/AppController';
import { buyProduct, pendingPurchase, finishProduct } from '../services/HuaweiEnrollment';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { objectRecord, amountText, recordList } from '../core/Collaboration';
import { canCancelDirect, cancelDirect } from '../core/NetworkEnrollment';
import { BILLING_API, checkedWallet, creditPlans, checkCreditOrder, rateLines, hasPaidService,
  billingDate, billState, invoiceInfo } from '../core/ServiceBilling';

@Entry
@Component
struct ServiceBilling {
  @StorageLink('locked') @Watch('lockChanged') locked: boolean = true;
  @StorageLink('appVisible') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State private wallet: DataRecord = {};
  @State private choice: string = '';
  @State private busy: boolean = false;
  @State private notice: string = '';
  @State private section: string = '订单';
  @State private page: number = 0;
  private scope: string = '';
  private body: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    this.refresh(0);
  }

  aboutToDisappear(): void {
    this.scope = '';
    this.wallet = {};
    this.notice = '';
    this.choice = '';
  }

  lockChanged(): void {
    if (this.locked) {
      this.aboutToDisappear();
    }
  }

  private active(): boolean {
    return !this.locked && !!this.scope && this.scope === app.scope && app.client.session.isWorkspaceOwner;
  }

  private selected(): DataRecord {
    return creditPlans(this.wallet).find((item: DataRecord) => item['id'] === this.choice) || {};
  }

  private pending(): DataRecord {
    return objectRecord(this.wallet['pending']);
  }

  private async execute(job: () => Promise<void>): Promise<void> {
    if (this.busy || !this.active()) {
      return;
    }
    this.busy = true;
    this.notice = '';
    try {
      await job();
    } catch (error) {
      if (this.active()) {
        const canceled = (error as BusinessError).code === 1001860000;
        this.notice = canceled ? '本次付款已取消。' : error instanceof LedgerError ? error.message :
          '请稍后刷新，若已付款请先核对订单，不要重复支付。';
      }
    } finally {
      if (this.active()) {
        this.busy = false;
        if (this.notice) {
          this.body.scrollEdge(Edge.Top);
        }
      }
    }
  }

  private async request(action: string, data: DataRecord): Promise<DataRecord> {
    if (!this.active() || app.offline) {
      throw new LedgerError('请联网后重新打开服务点与订单。');
    }
    if (action !== 'status') {
      data['expectedCode'] = text(this.wallet, 'code');
    }
    data['action'] = action;
    data['platform'] = 'harmony';
    const result = await app.client.workspacePost(BILLING_API, data);
    if (!this.active()) {
      throw new LedgerError('请返回原工作台。');
    }
    return result;
  }

  private async loadWallet(page: number): Promise<void> {
    this.wallet = {};
    this.wallet = checkedWallet(await this.request('status', { 'page': page }));
    this.page = page;
    this.choice = text(creditPlans(this.wallet)[0] || {}, 'id');
  }

  private refresh(page: number): void {
    this.execute(async (): Promise<void> => {
      await this.loadWallet(page);
    });
  }

  private async confirm(title: string, message: string, button: string): Promise<boolean> {
    try {
      const answer = await this.getUIContext().getPromptAction().showDialog({ title: title, message: message,
        buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: button, color: $r('app.color.accent') }] });
      return this.active() && this.visible && answer.index === 1;
    } catch (_) {
      return false;
    }
  }

  private accept(): void {
    this.execute(async (): Promise<void> => {
      if (await this.confirm('确认工作室计费标准？', '团队使用付费项目时按本页单价扣点。确认本身不会扣点。', '确认')) {
        this.wallet = checkedWallet(await this.request('accept', { 'confirmed': true, 'revision': this.wallet['revision'] }));
        this.page = 0;
        this.notice = '已确认计费标准。';
      }
    });
  }

  private cancelPending(): void {
    this.execute(async (): Promise<void> => {
      const order = this.pending();
      const code = text(this.wallet, 'code');
      if (!canCancelDirect(order) || !this.active() || app.offline) return;
      if (!await this.confirm('取消未付充值订单？', amountText(order['amountCents']) + ' · ' + text(order, 'id') +
        '。如已付款，服务点仍会到账。', '确认取消')) return;
      const body = cancelDirect(order);
      body['expectedCode'] = code;
      const result = await app.client.workspacePost(BILLING_API, body);
      if (!this.active()) return;
      await this.loadWallet(0);
      this.notice = result['paid'] === true ? '已付款，服务点已到账。' :
        result['closed'] === true ? '订单已取消。' : '尚未确认关闭，请稍后刷新，勿重复付款。';
    });
  }

  private settle(previous: DataRecord, restoring: boolean): void {
    this.execute(async (): Promise<void> => {
      const host = this.getUIContext().getHostContext() as common.UIAbilityContext;
      const mode = iap.ProductType.CONSUMABLE;
      let order = previous;
      if (!restoring) {
        const plan = this.selected();
        if (!plan['id'] || !await this.confirm('购买 ' + text(plan, 'points') + ' 服务点？',
          '柏应号 ' + text(this.wallet, 'code') + '  ·  ' + amountText(plan['amountCents']) +
          '。同时确认本页计费标准。服务点不过期，不能提现。', '确认购买')) {
          return;
        }
        const result = await this.request('order', { 'channel': 'huawei', 'revision': previous['id'] ? previous['revision'] : this.wallet['revision'],
          'planId': plan['id'], 'confirmed': true, 'requestId': util.generateRandomUUID() });
        order = objectRecord(result['order']);
        checkCreditOrder(order, plan, previous);
        this.wallet['pending'] = order;
        this.wallet = JSON.parse(JSON.stringify(this.wallet)) as DataRecord;
      }
      if (order['channel'] !== 'huawei' || order['platform'] !== 'harmony' || !this.active()) {
        throw new LedgerError('请在原渠道核对这笔订单。');
      }
      let proof = await pendingPurchase(host, order, (): boolean => this.active(), mode);
      if (!proof && restoring) {
        throw new LedgerError('当前华为账号没有匹配的待确认记录。若已扣款，请核对账号并联系柏应。');
      }
      if (!proof) {
        proof = await buyProduct(host, order, (): boolean => this.active() && this.visible, mode);
      }
      const verified = await this.request('verify', { 'orderId': order['id'], 'proof': proof });
      if (verified['paid'] !== true) {
        throw new LedgerError('中台尚未确认到账，请稍后核对，不要重复购买。');
      }
      let message = '订单已核验，服务点已到账。';
      try {
        await finishProduct(host, proof, mode);
      } catch (_) {
        message = '已到账，请在订单中点「补确认」完成同步，无需重新购买。';
      }
      await this.loadWallet(0);
      this.notice = message;
    });
  }

  @Builder
  note(label: string) {
    Text(label).width('100%').fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary'))
  }

  @Builder
  balanceBlock() {
    Column({ space: 12 }) {
      this.note('柏应号 ' + text(this.wallet, 'code') + '  ·  可用服务点')
      Text(text(this.wallet, 'balance')).width('100%').maxLines(1).minFontSize(16).maxFontSize(32)
        .fontWeight(FontWeight.Bold).fontColor($r('app.color.accent'))
      if (this.wallet['free'] === true) {
        this.note('本工作室已获免费授权，无需购买服务点。')
      } else {
        this.note('处理中预留 ' + text(this.wallet, 'held') + ' 点  ·  工作室共享')
        ForEach(rateLines(this.wallet), (line: string) => {
          Text(line).fontSize(15).width('100%').fontColor($r('app.color.text_primary'))
        }, (line: string) => line)
        if (hasPaidService(this.wallet)) {
          this.note('免费服务可直接使用。收费项目按成功调用扣点，一个任务可能调用多次。缓存与自有凭据不扣点。')
        }
        if (hasPaidService(this.wallet) && this.wallet['accepted'] !== true) {
          Button('确认计费标准').width('100%').constraintSize({ minHeight: 46 }).fontColor($r('app.color.accent'))
            .backgroundColor($r('app.color.accent_container')).onClick(() => { this.accept(); })
        }
      }
    }.padding(20).borderRadius(22).backgroundColor($r('app.color.surface')).width('100%')
  }

  @Builder
  purchaseBlock() {
    if (this.pending()['id']) {
      this.note('待确认订单  ' + text(this.pending(), 'id') + '  ·  ' + amountText(this.pending()['amountCents']))
      if (this.pending()['channel'] === 'huawei') {
        Button('已付款，核对订单').width('100%').constraintSize({ minHeight: 48 }).fontColor($r('app.color.accent'))
          .backgroundColor($r('app.color.accent_container')).onClick(() => { this.settle(this.pending(), true); })
      } else {
        this.note('请在原付款渠道核对订单，无需重复购买。')
        if (canCancelDirect(this.pending())) {
          Button('取消订单').width('100%').constraintSize({ minHeight: 48 }).fontColor($r('app.color.text_secondary'))
            .backgroundColor(Color.Transparent).enabled(!this.busy && !app.offline).onClick(() => { this.cancelPending(); })
        }
      }
    }
    if (creditPlans(this.wallet).length) {
      Column({ space: 12 }) {
        ForEach(creditPlans(this.wallet), (plan: DataRecord) => {
          Button({ type: ButtonType.Normal }) {
            Row({ space: 8 }) {
              Text(text(plan, 'points') + ' 点').layoutWeight(1).fontSize(16).fontColor($r('app.color.text_primary'))
              Text(amountText(plan['amountCents'])).maxLines(1).minFontSize(13).maxFontSize(18)
                .fontColor($r('app.color.accent')).constraintSize({ maxWidth: '55%' })
              if (this.choice === plan['id']) {
                SymbolGlyph($r('sys.symbol.checkmark')).fontSize(17).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
              }
            }.width('100%')
          }.padding(16).width('100%').constraintSize({ minHeight: 56 }).borderRadius(16)
            .backgroundColor(this.choice === plan['id'] ? $r('app.color.accent_container') : $r('app.color.surface'))
            .accessibilitySelected(this.choice === plan['id']).onClick(() => { this.choice = text(plan, 'id'); })
        }, (plan: DataRecord) => text(plan, 'id') + this.choice + text(this.wallet, 'revision'))
        Button((this.pending()['id'] ? '继续原订单  ' : '购买服务点  ') + amountText(this.selected()['amountCents']))
          .width('100%').constraintSize({ minHeight: 50 }).fontColor($r('app.color.contract_on_action'))
          .backgroundColor($r('app.color.contract_action')).onClick(() => { this.settle(this.pending(), false); })
      }.width('100%')
    } else if (hasPaidService(this.wallet) && !this.pending()['id']) {
      this.note('暂无可购买方案。')
    }
  }

  @Builder
  historyBlock() {
    Row({ space: 12 }) {
      ForEach(['订单', '点数明细'], (label: string) => {
        Button(label).layoutWeight(1).constraintSize({ minHeight: 46 }).accessibilitySelected(this.section === label)
          .fontColor(this.section === label ? $r('app.color.accent') : $r('app.color.text_secondary'))
          .backgroundColor(this.section === label ? $r('app.color.accent_container') : Color.Transparent)
          .onClick(() => { this.section = label; })
      }, (label: string) => label + this.section)
    }.width('100%')
    if (this.section === '订单') {
      if (!recordList(this.wallet['orders']).length) {
        this.note('本页暂无订单')
      }
      ForEach(recordList(this.wallet['orders']), (row: DataRecord) => {
        Column({ space: 8 }) {
          Text(text(row, 'title') + '  ·  ' + billState(row)).width('100%').fontWeight(FontWeight.Medium)
            .fontSize(16).fontColor($r('app.color.text_primary'))
          Text(amountText(row['amountCents'])).width('100%').fontSize(18).fontColor($r('app.color.accent'))
          this.note(billingDate(row))
          Text(text(row, 'id')).width('100%').fontSize(12).fontColor($r('app.color.text_secondary')).copyOption(CopyOptions.LocalDevice)
          if (invoiceInfo(row)) {
            this.note(invoiceInfo(row))
          }
          if (row['kind'] === 'credits' && row['channel'] === 'huawei' && row['status'] === 'paid') {
            Button('补确认').width('100%').height(44).fontColor($r('app.color.accent')).backgroundColor(Color.Transparent)
              .onClick(() => { this.settle(row, true); })
          }
        }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.surface'))
      }, (row: DataRecord) => JSON.stringify(row))
    } else {
      if (!recordList(this.wallet['ledger']).length) {
        this.note('本页暂无点数明细')
      }
      ForEach(recordList(this.wallet['ledger']), (row: DataRecord) => {
        Column({ space: 6 }) {
          Text(text(row, 'description')).width('100%').fontSize(15).fontColor($r('app.color.text_primary'))
          this.note(billingDate(row) + '  ·  ' + (Number(row['delta']) > 0 ? '+' : '') + text(row, 'delta') + ' 点')
        }.padding(16).borderRadius(16).backgroundColor($r('app.color.surface')).width('100%')
      }, (row: DataRecord) => text(row, 'id'))
    }
    if (this.page > 0 || this.wallet['hasMore'] === true) {
      Row({ space: 12 }) {
        Button('上一页').enabled(this.page > 0).layoutWeight(1).height(44).onClick(() => { this.refresh(this.page - 1); })
        Button('下一页').enabled(this.wallet['hasMore'] === true).layoutWeight(1).height(44).onClick(() => { this.refresh(this.page + 1); })
      }.width('100%')
    }
  }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ onBack: () => { this.getUIContext().getRouter().back(); } })
      Text('服务点与订单').layoutWeight(1).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        .maxLines(1).minFontSize(14).maxFontSize(20)
      PageGuide({ glass: true, topic: 'billing' })
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
      }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
        .enabled(!this.busy).onClick(() => { this.refresh(0); }).accessibilityText('刷新服务点与订单')
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Scroll(this.body) {
          Column({ space: 16 }) {
            if (!this.active() || !this.visible) {
              LedgerEmpty({ title: '工作台已锁定', subtitle: '请使用主账号重新进入。' })
            } else {
              if (this.notice) {
                Text(this.notice).width('100%').fontSize(14).lineHeight(22).fontColor($r('app.color.accent'))
              }
              if (this.busy) {
                LoadingProgress().width(28).height(28)
              }
              if (this.wallet['code']) {
                this.balanceBlock()
                this.purchaseBlock()
                this.historyBlock()
              } else if (!this.busy) {
                LedgerHeading({ title: '暂时无法查看', subtitle: '请确认已接入协作网络并升级工作台与中台，然后刷新。' })
              }
            }
          }.width('100%').constraintSize({ maxWidth: 540 }).enabled(!this.busy)
            .padding({ left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 12, bottom: this.safeBottom + 28 })
        }.width('100%').height('100%').align(Alignment.Top)
      }.width('100%').height('100%').mode(NavigationMode.Stack).hideBackButton(true)
        .titleMode(HdsNavigationTitleMode.MINI).titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.body]).backgroundColor(Color.Transparent)
    }.width('100%').height('100%').padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 165, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.36]] })
  }
}
