import { appController as app } from '../services/AppController';
import { COMPANY_SCENES } from '../core/EnterpriseChecks';
import { LedgerMenuRow } from './LedgerUI';

export interface EnterpriseRoute {
  keyword: string;
  lookupText: string;
  creditCode: string;
  scene: string;
}

@Component
export struct EnterpriseEntry {
  @Prop keyword: string = '';
  @Prop lookupText: string = '';
  @Prop creditCode: string = '';
  @Prop scene: string = 'search';
  @State private error: string = '';

  private async enter(): Promise<void> {
    if (!app.scope || !app.client.session.isWorkspaceOwner) return;
    const params: EnterpriseRoute = { keyword: this.keyword, lookupText: this.lookupText, creditCode: this.creditCode, scene: this.scene };
    try {
      await this.getUIContext().getRouter().pushUrl({ url: 'pages/EnterpriseChecks', params: params });
    } catch (_) {
      this.error = '暂时无法打开，请稍后重试。';
    }
  }

  build() {
    if (app.client.session.isWorkspaceOwner) {
      Column() {
        LedgerMenuRow({ title: COMPANY_SCENES[this.scene] || '企业服务与授权',
          subtitle: this.scene === 'settings' ? '豆包、企查查与网络额度' : '本地搜索免费，外查须确认企业全称',
          onChoose: () => { this.enter(); } })
        if (this.error) {
          Text(this.error).fontSize(14).fontColor($r('app.color.contract_danger')).width('100%')
        }
      }.width('100%')
    }
  }
}
