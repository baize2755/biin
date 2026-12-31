import { glassButtonMaterial } from './HarmonyChrome';
import { appController as app } from '../services/AppController';
import { COMPANY_SCENES } from '../core/EnterpriseChecks';
import { LedgerMenuRow } from './LedgerUI';

export interface EnterpriseRoute {
  contactId: string;
  keyword: string;
  lookupText: string;
  creditCode: string;
  scene: string;
}

@Component
export struct EnterpriseEntry {
  @Prop contactId: string = '';
  @Prop compact: boolean = false;
  @Prop keyword: string = '';
  @Prop lookupText: string = '';
  @Prop creditCode: string = '';
  @Prop scene: string = 'search';
  @State private error: string = '';

  private async enter(): Promise<void> {
    if (!app.scope || !app.client.session.isWorkspaceOwner) return;
    const params: EnterpriseRoute = { contactId: this.contactId, keyword: this.keyword, lookupText: this.lookupText,
      creditCode: this.creditCode, scene: this.scene };
    try {
      await this.getUIContext().getRouter().pushUrl({ url: 'pages/EnterpriseChecks', params: params });
    } catch (_) {
      this.error = '暂时无法打开，请稍后重试。';
      if (this.compact) {
        this.getUIContext().getPromptAction().showToast({ message: this.error });
      }
    }
  }

  build() {
    if (app.client.session.isWorkspaceOwner && this.compact) {
      Button({ type: ButtonType.Circle }) {
        SymbolGlyph(this.scene === 'report' ? $r('sys.symbol.doc_text') : $r('sys.symbol.magnifyingglass')).fontSize(21)
          .fontColor([$r('sys.color.font_primary')]).accessibilityLevel('no')
      }.width(44).height(44).padding(0).backgroundColor(Color.Transparent)
        .systemMaterial(glassButtonMaterial()).accessibilityText(COMPANY_SCENES[this.scene] || '综合调查报告')
        .accessibilityDescription('查看已存报告。在线查询和生成报告前分别确认费用')
        .onClick(() => { this.enter(); })
    } else if (app.client.session.isWorkspaceOwner) {
      Column() {
        LedgerMenuRow({ title: COMPANY_SCENES[this.scene] || '企业服务与授权',
          subtitle: this.scene === 'settings' ? '豆包、企查查与网络额度' : '本地搜索免费，在线查询前确认费用',
          onChoose: () => { this.enter(); } })
        if (this.error) {
          Text(this.error).fontSize(14).fontColor($r('app.color.contract_danger')).width('100%')
        }
      }.width('100%')
    }
  }
}
