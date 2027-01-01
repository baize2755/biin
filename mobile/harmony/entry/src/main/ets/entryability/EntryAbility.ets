import { UIAbility, Want, AbilityConstant, Configuration, ConfigurationConstant } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { webview } from '@kit.ArkWeb';
import { appController } from '../services/AppController';
import { leadInbox } from '../services/LeadShare';
import { WindowInsets } from '../services/WindowInsets';

export default class EntryAbility extends UIAbility {
  private backgroundAt: number = 0;
  private mainWindow: window.Window | undefined = undefined;
  private insets: WindowInsets = new WindowInsets();
  private async updateSystemBars(dark: boolean): Promise<void> {
    if (!this.mainWindow) return;
    const foreground: string = dark ? '#EFF3FE' : '#17243C';
    await this.mainWindow.setWindowSystemBarProperties({ statusBarColor: '#00000000', navigationBarColor: '#00000000',
      statusBarContentColor: foreground, navigationBarContentColor: foreground });
  }
  onCreate(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    // Initialize the shared web engine before workbench cookie preparation.
    try { webview.WebviewController.initializeWebEngine(); } catch (_) {}
    AppStorage.setOrCreate('locked', true); AppStorage.setOrCreate('appVisible', true);
    AppStorage.setOrCreate('dataEpoch', 0); AppStorage.setOrCreate('reducedMotion', false);
    AppStorage.setOrCreate('safeTop', 0); AppStorage.setOrCreate('safeBottom', 0);
    AppStorage.setOrCreate('safeLeft', 0); AppStorage.setOrCreate('safeRight', 0);
    leadInbox.receive(want);
    AppStorage.setOrCreate('quickEntryPending', want.parameters?.action === 'quickEntry');
  }
  onNewWant(want: Want, _launchParam: AbilityConstant.LaunchParam): void {
    leadInbox.receive(want);
    if (want.parameters?.action === 'quickEntry') AppStorage.setOrCreate('quickEntryPending', true);
  }
  onWindowStageCreate(stage: window.WindowStage): void {
    // Preserve the user-selected screenshot policy; incremental UI updates do not replace this file.
    stage.getMainWindow().then(async (main: window.Window): Promise<void> => {
      this.mainWindow = main;
      await main.setWindowPrivacyMode(false);
      await main.setWindowLayoutFullScreen(true);
      this.insets.attach(main);
      await this.updateSystemBars(this.context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK);
    }).catch(() => {}).finally(() => { stage.loadContent('pages/Index'); });
  }
  onConfigurationUpdate(configuration: Configuration): void {
    this.insets.refresh();
    this.updateSystemBars(configuration.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK).catch(() => {});
  }
  onWindowStageDestroy(): void { this.insets.dispose(); this.mainWindow = undefined; }
  onBackground(): void { this.backgroundAt = Date.now(); AppStorage.setOrCreate('appVisible', false); }
  onForeground(): void {
    this.insets.refresh();
    if (this.backgroundAt && Date.now() - this.backgroundAt >= 30000 && appController.policy.biometric) appController.lock();
    AppStorage.setOrCreate('appVisible', true);
  }
}
