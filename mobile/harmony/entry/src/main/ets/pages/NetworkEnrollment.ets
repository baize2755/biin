import { common } from '@kit.AbilityKit';
import { BusinessError, pasteboard } from '@kit.BasicServicesKit';
import { router } from '@kit.ArkUI';
import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { glassButtonMaterial, harmonyTitleBar, TITLE_BAR_HEIGHT } from '../components/HarmonyChrome';
import { LedgerBackButton, LedgerHeading, LedgerEmpty, LedgerInfoRow } from '../components/LedgerUI';
import { PageGuide } from '../components/PageGuide';
import { FormField } from '../components/FormFields';
import { appController as app } from '../services/AppController';
import { chooseIdentity } from '../services/NetworkIdentity';
import { buyMembership, pendingPurchase, finishMembership } from '../services/HuaweiEnrollment';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { objectRecord, amountText } from '../core/Collaboration';
import { canCancelDirect, cancelDirect, ENROLL_API, identityLabel, enrollBody, checkOrder, validPlans, allowedPlan, activationReady,
  feedbackAddress, feishuAddress } from '../core/NetworkEnrollment';

interface EnrollmentRoute { support?: boolean; }

@Entry
@Component
struct NetworkEnrollment {
  @StorageLink('locked') @Watch('lockChanged') locked: boolean = true;
  @StorageLink('appVisible') visible: boolean = true;
  @StorageLink('safeTop') safeTop: number = 0;
  @StorageLink('safeBottom') safeBottom: number = 0;
  @StorageLink('safeLeft') safeLeft: number = 0;
  @StorageLink('safeRight') safeRight: number = 0;
  @State private supportOnly: boolean = false;
  @State private support: DataRecord = {};
  @State private catalog: DataRecord = {};
  @State private choice: string = '';
  @State private identity: string = 'personal';
  @State private legalName: string = '';
  @State private publicName: string = '';
  @State private city: string = '';
  @State private consent: boolean = false;
  @State private picked: boolean = false;
  @State private entering: boolean = false;
  @State private enrolled: string = '';
  @State private busy: string = '';
  @State private feedback: string = '';
  private photo: string = '';
  private scope: string = '';
  private body: Scroller = new Scroller();

  aboutToAppear(): void {
    this.scope = app.scope;
    this.supportOnly = (router.getParams() as EnrollmentRoute)?.support === true;
    this.loadCatalog();
  }

  aboutToDisappear(): void { this.clearPrivate(); }
  lockChanged(): void { if (this.locked) this.clearPrivate(); }

  private clearPhoto(): void {
    this.photo = '';
    this.picked = false;
    this.legalName = '';
    this.consent = false;
  }

  private clearPrivate(): void {
    this.scope = '';
    this.clearPhoto();
    this.publicName = '';
    this.city = '';
    this.catalog = {};
    this.support = {};
    this.enrolled = '';
    this.feedback = '';
    this.busy = '';
  }

  private active(): boolean { return !this.locked && !!this.scope && this.scope === app.scope; }
  private host(): common.UIAbilityContext { return this.getUIContext().getHostContext() as common.UIAbilityContext; }
  private applied(): DataRecord { return objectRecord(this.catalog['application']); }
  private stage(): string { return text(this.applied(), 'status'); }
  private pending(): DataRecord { return objectRecord(this.applied()['order']); }
  private chosen(): DataRecord { return validPlans(this.catalog).find((row: DataRecord) => row['id'] === this.choice) || {}; }
  private chargeable(): boolean { return allowedPlan(this.catalog, this.chosen()); }
  private startsPaid(): boolean { return this.catalog['mode'] === 'paid'; }
  private proofLabel(): string { return this.identity === 'company' ? '营业执照' : '身份证人像面'; }
  private toTop(): void { try { this.body.scrollEdge(Edge.Top); } catch (_) {} }

  private async request(action: string, data: DataRecord = {}): Promise<DataRecord> {
    if (!this.active() || app.offline) throw new LedgerError('请联网后再操作。');
    const reply = await app.client.workspacePost(ENROLL_API, enrollBody(action, data));
    if (!this.active()) throw new LedgerError('请重新进入原工作台。');
    return reply;
  }

  private async run(label: string, task: () => Promise<void>): Promise<void> {
    if (!this.active() || this.busy) return;
    this.busy = label;
    this.feedback = '';
    try { await task(); }
    catch (error) {
      if (!this.active()) return;
      const canceled = (error as BusinessError).code === 1001860000;
      this.feedback = canceled ? '已取消支付。' : error instanceof LedgerError ?
        error.message : '这一步未完成，请稍后重试。若已付款，请恢复购买，请勿重复付款。';
      this.toTop();
    } finally { if (this.active()) this.busy = ''; }
  }

  private async confirm(title: string, message: string, action: string): Promise<boolean> {
    if (!this.active() || !this.visible) return false;
    const result = await this.getUIContext().getPromptAction().showDialog({ title: title, message: message,
      buttons: [{ text: '取消', color: $r('app.color.text_secondary') }, { text: action, color: $r('app.color.accent') }] });
    return this.active() && this.visible && result.index === 1;
  }

  private acceptCatalog(data: DataRecord): void {
    if (data['connected'] === true) {
      this.enrolled = text(objectRecord(data['me']), 'code') || '已连接';
      this.clearPhoto();
      return;
    }
    if (!['paid', 'free', 'invite'].includes(text(data, 'mode'))) throw new LedgerError('暂未取得入网方案，请刷新。');
    this.catalog = data;
    this.support = objectRecord(data['support']);
    const plans = validPlans(data);
    this.choice = text(this.pending(), 'planId') || (plans.some((row: DataRecord) => row['id'] === this.choice) ?
      this.choice : text(plans.find((row: DataRecord) => allowedPlan(data, row)) || plans[0] || {}, 'id'));
    if (this.stage() && this.stage() !== 'rejected') {
      this.entering = false;
      this.clearPhoto();
      this.publicName = text(this.applied(), 'name');
      this.city = text(this.applied(), 'city');
    }
  }

  private loadCatalog(): void {
    this.run('正在更新…', async (): Promise<void> => {
      this.catalog = {};
      if (this.supportOnly) {
        this.support = await this.request('support');
        return;
      }
      const state = await app.client.workspaceGet('/ledger/api/opc/state');
      if (!this.active()) return;
      if (state['connected'] === true) { this.acceptCatalog(state); return; }
      if (state['connected'] !== false || state['revoked'] === true || text(objectRecord(state['previous']), 'code')) {
        throw new LedgerError('请返回协作网络核对原有连接。已有柏应号可恢复，不用重新购买。');
      }
      this.acceptCatalog(await this.request('catalog'));
    });
  }

  private choosePhoto(): void {
    this.run('正在处理照片…', async (): Promise<void> => {
      const source = await chooseIdentity((): boolean => this.active());
      if (!source || !this.active()) return;
      this.consent = false;
      this.photo = source;
      this.picked = true;
      this.legalName = '';
    });
  }

  private async recognize(): Promise<void> {
    if (this.catalog['ocr'] !== true || !this.picked || !this.active()) return;
    this.busy = '正在识别证件…';
    try {
      const data = await this.request('recognize', { 'identityType': this.identity, 'image': this.photo, 'consent': true });
      this.legalName = text(data, 'name').trim();
      if (this.legalName) {
        this.feedback = '已识别，请对照证件核对名称。';
        return;
      }
    } catch (_) {}
    if (this.active()) this.feedback = '未能自动识别，请按证件填写真实姓名或企业全称。';
  }

  private submitApplication(): void {
    this.run('核对申请…', async (): Promise<void> => {
      if (!this.readyToApply()) return;
      if (!await this.confirm('提交入网审核？', '将提交' + this.proofLabel() + '、核验名称及公开资料。本次申请不扣费。', '提交申请')) return;
      this.busy = '正在提交…';
      this.acceptCatalog(await this.request('apply', { 'identityType': this.identity, 'name': this.publicName.trim(),
        'city': this.city.trim(), 'legalName': this.legalName.trim(), 'image': this.photo, 'consent': true }));
      this.clearPhoto();
      this.entering = false;
      this.toTop();
    });
  }

  private readyToApply(): boolean {
    return this.consent && !!this.photo && !!this.publicName.trim() && !!this.legalName.trim() &&
      (!this.stage() || this.stage() === 'rejected') && (this.catalog['mode'] === 'free' || this.chargeable());
  }

  private withdraw(): void {
    this.run('核对申请…', async (): Promise<void> => {
      if (!await this.confirm('撤回申请？', '撤回后需重新提交资料。', '撤回')) return;
      this.acceptCatalog(await this.request('withdraw'));
      this.entering = false;
      this.clearPhoto();
      this.toTop();
    });
  }

  private async activate(proof?: DataRecord): Promise<void> {
    this.busy = '正在领取柏应号…';
    const data = await this.request('activate');
    const code = text(objectRecord(data['me']), 'code');
    if (data['connected'] !== true || !/^[1-9][0-9]{5}$/.test(code)) {
      throw new LedgerError('尚未核对到柏应号。请刷新开通状态，勿重复支付。');
    }
    this.enrolled = code;
    this.clearPhoto();
    this.toTop();
    if (proof) {
      try { await finishMembership(this.host(), proof); }
      catch (_) { if (this.active()) this.feedback = '已接入协作网络，华为订单确认待同步。无需再次付款。'; }
    }
  }

  private cancelPending(): void {
    this.run('核对订单…', async (): Promise<void> => {
      const order = this.pending();
      if (!canCancelDirect(order) || app.offline || !this.active()) return;
      if (!await this.confirm('取消未付入网订单？', amountText(order['amountCents']) + ' · ' + text(order, 'id') +
        '。保留审核结果，已付款将继续开通。', '确认取消')) return;
      const result = await app.client.workspacePost(ENROLL_API, cancelDirect(order));
      if (!this.active()) return;
      if (result['paid'] === true) { await this.activate(); return; }
      this.acceptCatalog(await this.request('catalog'));
      this.feedback = result['closed'] === true ? '订单已取消，可重新选择服务。' : '尚未确认关闭，请稍后刷新，勿重复付款。';
      this.toTop();
    });
  }

  private payOrRestore(restore: boolean): void {
    this.run('正在核对订单…', async (): Promise<void> => {
      const plan = this.chosen();
      let order = this.pending();
      const status = this.stage();
      if (!['approved', 'ordered', 'paid'].includes(status)) return;
      if (!restore) {
        if (status === 'paid' || !this.chargeable()) return;
        if (!await this.confirm('确认购买协作服务？', text(plan, 'title') + ' · ' + text(plan, 'months') +
          ' 个月，合计 ' + amountText(plan['amountCents']) + '。到期不自动续费。', '继续')) return;
        const response = await this.request('order', { 'planId': plan['id'], 'revision': this.catalog['revision'], 'channel': 'huawei' });
        order = objectRecord(response['order']);
        checkOrder(order, plan);
        const prior = this.pending();
        if (prior['id'] && prior['id'] !== order['id']) throw new LedgerError('订单状态已变，请刷新后重试。');
        const application = this.applied();
        application['order'] = order;
        application['status'] = 'ordered';
        this.catalog = JSON.parse(JSON.stringify(this.catalog)) as DataRecord;
      }
      if (order['channel'] !== 'huawei' || !order['id'] || !order['productId']) {
        throw new LedgerError('请在原付款渠道完成核对，勿重复支付。');
      }
      this.busy = '正在查询待确认订单…';
      const host = this.host();
      let proof = await pendingPurchase(host, order, (): boolean => this.active());
      if (!this.active()) return;
      if (!proof && restore) throw new LedgerError('当前华为账号没有匹配的待确认订单。若已扣款，请核对账号或联系柏应。');
      if (!proof) {
        this.busy = '等待确认购买…';
        proof = await buyMembership(host, order, (): boolean => this.active() && this.visible);
      }
      this.busy = '正在由柏应中台核验购买…';
      const result = await this.request('verify', { 'orderId': order['id'], 'proof': proof });
      if (result['paid'] !== true) throw new LedgerError('中台尚未确认到账，请稍后恢复购买。');
      this.applied()['status'] = 'paid';
      this.catalog = JSON.parse(JSON.stringify(this.catalog)) as DataRecord;
      await this.activate(proof);
    });
  }

  private activateGranted(): void {
    this.run('核对开通资格…', async (): Promise<void> => {
      if (!activationReady(this.catalog)) return;
      let proof: DataRecord | undefined = undefined;
      if (['paid', 'joined'].includes(this.stage()) && this.pending()['channel'] === 'huawei') {
        try { proof = await pendingPurchase(this.host(), this.pending(), (): boolean => this.active()); } catch (_) {}
      }
      await this.activate(proof);
    });
  }

  private async contact(address: string, copy: boolean): Promise<void> {
    if (!address || !this.active() || !this.visible) return;
    try {
      if (copy) {
        await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, address));
        this.getUIContext().getPromptAction().showToast({ message: '已复制联系方式' });
      } else {
        const uri = address === feedbackAddress(this.support) ? 'mailto:' + address : feishuAddress(this.support);
        if (uri) await this.host().startAbility({ action: 'ohos.want.action.viewData', uri: uri });
      }
    } catch (_) { this.feedback = '未能打开，请复制后使用。'; }
  }

  @Builder
  smallNote(message: string) {
    Text(message).fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary')).width('100%')
  }

  @Builder
  contactRow(label: string, address: string) {
    Row({ space: 6 }) {
      Button({ type: ButtonType.Normal, buttonStyle: ButtonStyleMode.TEXTUAL }) {
        Column({ space: 4 }) {
          Text(label).width('100%').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
          Text(address).width('100%').fontSize(13).fontColor($r('app.color.text_secondary')).maxLines(2)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
      }.layoutWeight(1).constraintSize({ minHeight: 62 }).padding(0).onClick(() => { this.contact(address, false); })
      Button('复制').height(44).fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface'))
        .accessibilityText('复制' + label).onClick(() => { this.contact(address, true); })
    }.width('100%')
  }

  @Builder
  help() {
    Column({ space: 12 }) {
      Text('联系柏应').width('100%').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      if (feedbackAddress(this.support)) { this.contactRow('发送邮件', feedbackAddress(this.support)) }
      if (feishuAddress(this.support)) { this.contactRow('飞书咨询', feishuAddress(this.support)) }
      if (!feedbackAddress(this.support) && !feishuAddress(this.support)) {
        this.smallNote('暂时没有可用的联系方式，请联系工作台管理员。')
      } else {
        this.smallNote('可反馈问题、咨询开通或洽谈合作。请勿发送密码、证件照片和付款凭据。')
      }
    }.width('100%').padding(18).borderRadius(20).backgroundColor($r('app.color.surface'))
  }

  @Builder
  identityButton(value: string) {
    Button(identityLabel(value)).layoutWeight(1).fontSize(15).constraintSize({ minHeight: 48 })
      .fontColor(this.identity === value ? $r('app.color.contract_on_action') : $r('app.color.text_secondary'))
      .backgroundColor(this.identity === value ? $r('app.color.contract_action') : $r('app.color.input_surface'))
      .accessibilitySelected(this.identity === value)
      .onClick(() => {
        if (this.identity !== value) { this.identity = value; this.clearPhoto(); this.feedback = ''; }
      })
  }

  @Builder
  identityPage() {
    Column({ space: 14 }) {
      Text('选择入网身份').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).width('100%')
      Row({ space: 10 }) {
        this.identityButton('personal')
        this.identityButton('company')
      }.width('100%')
      this.smallNote('证件和真实名称经你的工作台提交给柏应中台审核，不在名片上公开。可手动填写，自动识别需另行同意。')
      Button((this.picked ? '已选择 · 更换' : '从相册选择') + this.proofLabel()).width('100%').constraintSize({ minHeight: 48 })
        .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
        .onClick(() => { this.choosePhoto(); })
      if (this.picked) {
        Row({ space: 10 }) {
          Button('移除照片').layoutWeight(1).height(44).fontSize(14).fontColor($r('app.color.text_secondary'))
            .backgroundColor(Color.Transparent).onClick(() => { this.clearPhoto(); this.feedback = ''; })
          if (this.catalog['ocr'] === true) {
            Button('自动识别名称').layoutWeight(1).height(44).fontSize(14).fontColor($r('app.color.accent'))
            .backgroundColor($r('app.color.input_surface')).onClick(() => {
              this.run('准备识别…', async (): Promise<void> => {
                if (await this.confirm('使用豆包识别名称？', '本次证件照片将经工作台传给柏应中台，由豆包识别名称并回填。可取消并手填。', '同意并识别')) {
                  await this.recognize();
                }
              });
            })
          }
        }.width('100%')
      }
      FormField({ label: this.identity === 'company' ? '企业全称（仅核验）' : '真实姓名（仅核验）',
        value: this.legalName, placeholder: '与证件保持一致', onValueChange: (value: string) => { this.legalName = value; } })
    }.width('100%').padding({ left: 18, right: 18, top: 18 }).borderRadius(20).backgroundColor($r('app.color.surface'))
    Column() {
      FormField({ label: '公开名称', value: this.publicName, placeholder: '艺名、工作室或品牌名',
        onValueChange: (value: string) => { this.publicName = value; } })
      FormField({ label: '城市（选填）', value: this.city, placeholder: '方便伙伴按地区找你',
        onValueChange: (value: string) => { this.city = value; } })
    }.width('100%').padding({ left: 18, right: 18, top: 18 }).borderRadius(20).backgroundColor($r('app.color.surface'))
    Row({ space: 10 }) {
      Checkbox().select(this.consent).selectedColor($r('app.color.accent')).accessibilityText('同意提交身份资料审核')
        .onChange((value: boolean) => { this.consent = value; })
      Text('我有权提交上述资料，同意柏应中台为入网审核处理证件和核验名称，并向协作伙伴展示身份类型、公开名称和城市。')
        .layoutWeight(1).fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary'))
        .onClick(() => { this.consent = !this.consent; })
    }.width('100%').constraintSize({ minHeight: 48 })
    Button('提交审核 · 此步不扣费').width('100%').constraintSize({ minHeight: 50 }).fontSize(16)
      .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
      .enabled(this.readyToApply()).onClick(() => { this.submitApplication(); })
  }

  @Builder
  plans() {
    ForEach(validPlans(this.catalog), (plan: DataRecord) => {
      Button({ type: ButtonType.Normal }) {
        Row({ space: 10 }) {
          Column({ space: 6 }) {
            Text(text(plan, 'title')).fontSize(17).fontWeight(FontWeight.Medium).width('100%')
              .fontColor($r('app.color.text_primary'))
            Text(text(plan, 'months') + ' 个月' + (allowedPlan(this.catalog, plan) ? '' : ' · 暂不可用'))
              .width('100%').fontSize(13).fontColor($r('app.color.text_secondary'))
          }.layoutWeight(1)
          Column({ space: 4 }) {
            Text(amountText(plan['amountCents'])).fontSize(20).fontWeight(FontWeight.Bold).fontColor($r('app.color.accent'))
              .maxLines(1).minFontSize(13).maxFontSize(20)
            if (Number(plan['priceCents']) > Number(plan['amountCents'])) {
              Text(amountText(plan['priceCents'])).fontSize(13).fontColor($r('app.color.text_secondary'))
                .decoration({ type: TextDecorationType.LineThrough })
            }
          }.alignItems(HorizontalAlign.End).constraintSize({ maxWidth: '49%' })
          if (this.choice === plan['id']) {
            SymbolGlyph($r('sys.symbol.checkmark')).fontSize(17).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
          }
        }.width('100%')
      }.width('100%').constraintSize({ minHeight: 76 }).padding(16).borderRadius(18)
        .backgroundColor($r('app.color.surface')).border({ width: this.choice === plan['id'] ? 1.5 : 0, color: $r('app.color.accent') })
        .accessibilitySelected(this.choice === plan['id']).enabled(allowedPlan(this.catalog, plan) && this.stage() !== 'ordered')
        .onClick(() => { this.choice = text(plan, 'id'); })
    }, (row: DataRecord) => text(row, 'id') + '-' + text(this.catalog, 'revision') + '-' + this.choice)
    if (this.chargeable()) {
      this.smallNote('按所选期限一次付清，到期不自动续费。')
    } else {
      this.smallNote('协作服务暂不可购买。你的工作台仍可正常使用。')
    }
  }

  @Builder
  nextStep() {
    if (this.stage() === 'review') {
      LedgerHeading({ title: '资料审核中', subtitle: '审核通过后回来刷新进度。此时没有扣费。' })
      Button('撤回申请').constraintSize({ minHeight: 46 }).width('100%').fontColor($r('app.color.accent'))
        .backgroundColor($r('app.color.accent_container')).onClick(() => { this.withdraw(); })
    } else if (activationReady(this.catalog)) {
      LedgerHeading({ title: this.stage() === 'joined' ? '已开通，待同步' : this.stage() === 'paid' ? '付款已确认' : '身份审核通过',
        subtitle: this.stage() === 'joined' ? '同步中台已发放的柏应号，无需重新付费。' : '开通后，柏应中台将自动分配柏应号。' })
      Button(this.stage() === 'joined' ? '同步柏应号' : '领取柏应号').constraintSize({ minHeight: 50 }).width('100%').fontColor($r('app.color.contract_on_action'))
        .backgroundColor($r('app.color.contract_action')).onClick(() => { this.activateGranted(); })
    } else if (this.stage() === 'ordered' && this.pending()['channel'] !== 'huawei') {
      this.smallNote('已有待确认订单。请核对原订单，付款后刷新即可，无需重复购买。')
      if (canCancelDirect(this.pending())) {
        LedgerInfoRow({ label: '订单金额', value: amountText(this.pending()['amountCents']) })
        Button('取消订单').width('100%').constraintSize({ minHeight: 48 }).fontColor($r('app.color.text_secondary'))
          .backgroundColor(Color.Transparent).enabled(!this.busy && !app.offline).onClick(() => { this.cancelPending(); })
      }
    } else if (this.catalog['mode'] === 'invite' && this.stage() !== 'ordered') {
      LedgerHeading({ title: '当前仅限邀请加入', subtitle: '返回协作网络，使用运营方签发的完整邀请链接即可加入。' })
      Button('返回协作网络').width('100%').height(48).onClick(() => { router.back(); })
    } else if (this.entering) {
      this.identityPage()
    } else if (this.stage() === 'approved' || this.stage() === 'ordered') {
      LedgerHeading({ title: '开通协作服务', subtitle: text(this.applied(), 'name') + ' · 身份审核通过' })
      this.plans()
      if (this.chargeable()) {
        Button('支付 ' + amountText(this.chosen()['amountCents']) + ' 并开通').width('100%').constraintSize({ minHeight: 50 })
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .onClick(() => { this.payOrRestore(false); })
      }
      if (this.stage() === 'ordered') {
        LedgerInfoRow({ label: '待确认订单金额', value: amountText(this.pending()['amountCents']) })
        Button('恢复购买').width('100%').height(46).fontColor($r('app.color.accent')).backgroundColor($r('app.color.input_surface'))
          .onClick(() => { this.payOrRestore(true); })
      } else if (this.stage() === 'approved') {
        Button('撤回申请').width('100%').height(44).fontColor($r('app.color.text_secondary'))
          .backgroundColor(Color.Transparent).onClick(() => { this.withdraw(); })
      }
    } else if (!this.stage() || this.stage() === 'rejected') {
      if (this.stage() === 'rejected') {
        LedgerHeading({ title: '请补充资料', subtitle: text(this.applied(), 'reason') || '请检查证件与核验名称。' })
      }
      if (this.startsPaid()) {
        LedgerHeading({ title: '选择协作期限', subtitle: '入网审核通过后再付款。个人和企业都可申请。' })
        this.plans()
      } else {
        LedgerHeading({ title: '免费加入协作网络', subtitle: '提交身份资料，审核通过即可领取柏应号。' })
      }
      Button('下一步 · 核对身份').width('100%').constraintSize({ minHeight: 50 })
        .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
        .enabled(this.catalog['mode'] === 'free' || this.chargeable())
        .onClick(() => { this.entering = true; this.feedback = ''; this.toTop(); })
    } else {
      this.smallNote('请先刷新核对入网状态。')
    }
  }

  private goBack(): void {
    if (this.busy) return;
    if (this.entering) {
      this.clearPhoto();
      this.entering = false;
      this.feedback = '';
      this.toTop();
    } else router.back();
  }

  onBackPress(): boolean { this.goBack(); return true; }

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ tapEnabled: !this.busy, onBack: () => { this.goBack(); } })
      Text(this.supportOnly ? '帮助与反馈' : this.entering ? '核对身份' : '加入协作网络').layoutWeight(1)
        .fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).maxLines(1).minFontSize(14).maxFontSize(20)
      PageGuide({ glass: true, topic: 'network' })
      if (!this.entering && !this.enrolled) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.arrow_clockwise')).fontSize(21).fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
        }.width(44).height(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial())
          .enabled(!this.busy).onClick(() => { this.loadCatalog(); }).accessibilityText('刷新进度')
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Scroll(this.body) {
          Column({ space: 14 }) {
            if (!this.active() || !this.visible) {
              LedgerEmpty({ title: '工作台已锁定', subtitle: '请返回主页面解锁。' })
            } else {
              if (this.feedback) {
                Text(this.feedback).width('100%').fontSize(14).lineHeight(22).padding(14).borderRadius(14)
                  .fontColor($r('app.color.warning_text')).backgroundColor($r('app.color.warning_surface'))
              }
              if (this.busy) {
                Row({ space: 10 }) {
                  LoadingProgress().width(24).height(24)
                  Text(this.busy).layoutWeight(1).fontSize(14).fontColor($r('app.color.text_secondary'))
                }.width('100%')
              }
              if (this.supportOnly) {
                if (!this.busy) { this.help() }
                Button('自建部署教程').width('100%').height(46).fontColor($r('app.color.accent'))
                  .backgroundColor(Color.Transparent).onClick(() => { router.pushUrl({ url: 'pages/SetupGuide' }); })
              } else if (this.enrolled) {
                Image($r('app.media.biin_links')).width(118).height(118).objectFit(ImageFit.Contain).accessibilityLevel('no')
                LedgerHeading({ title: this.enrolled === '已连接' ? '已加入协作网络' : '柏应号  ' + this.enrolled,
                  subtitle: '到「我的主页」填写服务、报价和作品，打开可接单。也可以去「找伙伴」选人发出委托。' })
                Button('进入协作网络').width('100%').constraintSize({ minHeight: 50 }).fontColor($r('app.color.contract_on_action'))
                  .backgroundColor($r('app.color.contract_action')).onClick(() => { router.back(); })
              } else if (this.catalog['mode']) {
                this.nextStep()
                if (!this.entering && (feedbackAddress(this.support) || feishuAddress(this.support))) { this.help() }
              } else if (!this.busy) {
                this.smallNote('自助入网需要工作台与中台均支持公众版。已有邀请或需要恢复原号，请返回协作网络操作。')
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
