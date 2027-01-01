import { PageGuide } from './PageGuide';
import { Attachment, CloudClient } from '../services/CloudClient';
import { appController as app } from '../services/AppController';
import { adoptDriveFile, canUseDrive, loadDrive } from '../services/DriveService';
import { DRIVE_LIMIT, DRIVE_VOUCHER_LIMIT, DriveFolder, DriveItem, DriveState, driveFileLabel, driveState, filterDrive,
  pickerAccepts, sameDriveItem } from '../core/Drive';
import { LedgerError } from '../core/LedgerCore';
import { LedgerEmpty } from './LedgerUI';

@Component
export struct DrivePicker {
  @Prop maxSelection: number = 1;
  @Prop voucherOnly: boolean = false;
  @Prop voucherLimit: number = DRIVE_VOUCHER_LIMIT;
  @Prop adoptFiles: boolean = true;
  @Prop publicOnly: boolean = false;
  onChoose: (files: Attachment[]) => void = (_files: Attachment[]): void => {};
  onClose: () => void = (): void => {};
  @StorageLink('locked') @Watch('privacyChanged') private locked: boolean = true;
  @StorageLink('appVisible') @Watch('privacyChanged') private visible: boolean = true;
  @State private state: DriveState = driveState();
  @State private selected: string[] = [];
  @State private missing: string = '';
  @State private progress: string = '';
  @State private ready: boolean = false;
  @State private query: string = '';
  @State private folderId: string = '';
  @State private projectId: string = '';
  @State private limit: number = 60;
  private scope: string = '';
  private generation: number = 0;
  private alive: boolean = false;
  private adopted: Map<string,Attachment> = new Map<string,Attachment>();

  aboutToAppear(): void { this.scope = app.scope; this.alive = true; this.refresh(); }
  aboutToDisappear(): void { this.alive = false; this.reset(); }
  private reset(): void {
    this.generation++; this.state = driveState(); this.selected = []; this.ready = false;
    this.missing = ''; this.progress = ''; this.query = ''; this.folderId = ''; this.projectId = '';
    this.limit = 60; this.adopted.clear();
  }
  privacyChanged(): void {
    this.reset();
    if (this.active()) this.refresh();
  }
  private active(): boolean {
    return this.alive && !this.locked && this.visible && this.scope === app.scope && canUseDrive();
  }
  private async run(title: string, task: (client: CloudClient, active: () => boolean) => Promise<void>): Promise<void> {
    if (!this.active() || this.progress) return;
    const generation = this.generation;
    const client = app.client;
    const active = (): boolean => this.active() && generation === this.generation && client === app.client;
    this.progress = title; this.missing = '';
    try { await task(client,active); }
    catch (error) {
      if (!active()) return;
      if ((error as LedgerError).status === 401) app.lock();
      else this.missing = (error as Error).message || '云盘操作未完成，请重试。';
    } finally { if (active()) this.progress = ''; }
  }
  private refresh(): void {
    this.run('读取工作云盘',async (client: CloudClient, active: () => boolean): Promise<void> => {
      const state = await loadDrive(client);
      if (!active()) return;
      this.state = state; this.ready = true;
    });
  }
  private entries(): DriveItem[] {
    return filterDrive(this.state,'all',this.folderId,this.projectId,this.query)
      .filter((item: DriveItem): boolean => this.accepts(item));
  }
  private accepts(item: DriveItem): boolean { return pickerAccepts(item,this.voucherOnly,this.adoptFiles,this.publicOnly,this.voucherLimit); }
  private cap(): number { return Math.max(1,Math.min(50,this.maxSelection)); }
  private toggle(item: DriveItem): void {
    if (!this.active() || this.progress || !this.accepts(item)) return;
    if (this.selected.includes(item.id)) this.selected = this.selected.filter((id: string) => id !== item.id);
    else if (this.cap() === 1) this.selected = [item.id];
    else if (this.selected.length < this.cap()) this.selected = this.selected.concat([item.id]);
  }
  private options(folders: DriveFolder[], all: string): SelectOption[] {
    const result: SelectOption[] = [{value:all}];
    for (const folder of folders) result.push({value:folder.name});
    return result;
  }
  private confirm(): void {
    if (!this.selected.length || this.selected.length > this.cap()) return;
    this.run('核对云盘原件',async (client: CloudClient, active: () => boolean): Promise<void> => {
      const selected = this.selected.slice();
      if (this.adoptFiles) await app.verifyWorkspaceSession();
      if (!active()) return;
      const newest = await loadDrive(client);
      if (!active()) return;
      const chosen: DriveItem[] = [];
      for (const id of selected) {
        const former = this.state.files.find((item: DriveItem): boolean => item.id === id);
        const file = newest.files.find((item: DriveItem): boolean => item.id === id);
        if (!former || !file || !sameDriveItem(former,file) || !this.accepts(file)) {
          this.state = newest; this.selected = []; this.adopted.clear();
          throw new LedgerError('所选资料已变更，请重新选择。');
        }
        chosen.push(file);
      }
      const result: Attachment[] = [];
      for (const file of chosen) {
        if (!active()) return;
        const existing = this.adopted.get(file.id);
        if (existing) { result.push(existing); continue; }
        let attachment: Attachment = {id:file.id,name:file.name,size:file.size};
        if (this.adoptFiles) attachment = await adoptDriveFile(client,file);
        if (!active()) return;
        if (this.adoptFiles) this.adopted.set(file.id,attachment);
        result.push(attachment);
      }
      if (active()) this.onChoose(result);
    });
  }
  @Builder
  fileRow(file: DriveItem) {
    Button() {
      Row({space:12}) {
        Column({space:4}) {
          Text(file.name).width('100%').fontSize(16).lineHeight(25).maxLines(2).textAlign(TextAlign.Start)
            .textOverflow({overflow:TextOverflow.Ellipsis}).fontColor($r('app.color.text_primary'))
          Text(driveFileLabel(file)).width('100%').fontSize(13).lineHeight(20).textAlign(TextAlign.Start)
            .fontColor($r('app.color.text_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Text(this.selected.includes(file.id) ? '已选' : '选择').fontSize(13).fontColor($r('app.color.accent'))
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:62}).padding(12).borderRadius(12)
      .backgroundColor(this.selected.includes(file.id) ? $r('app.color.accent_container') : $r('app.color.surface'))
      .enabled(!this.progress).accessibilityText(file.name + '，' + (this.selected.includes(file.id) ? '已选择' : '未选择'))
      .onClick((): void => { this.toggle(file); })
  }
  build() {
    Column({space:10}) {
      Row({space:12}) {
        Text('从工作云盘选择').fontSize(22).fontWeight(FontWeight.Medium).layoutWeight(1).fontColor($r('app.color.text_primary'))
        PageGuide({ topic: this.voucherOnly ? 'invoice' : 'drive' })
        Button('取消').height(44).fontSize(14).backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
          .enabled(!this.progress).onClick((): void => { this.onClose(); })
      }.width('100%')
      if (!this.active()) {
        LedgerEmpty({title:'工作云盘暂不可用',subtitle:'请使用本工作室的管理员账号在线登录。'})
      } else {
        if (this.voucherOnly) {
          Text('支持 PDF、JPG、PNG、WebP，单份不超过 ' + Math.min(DRIVE_LIMIT,this.voucherLimit) / (1024 * 1024) + ' MB。').fontSize(13).lineHeight(20)
            .fontColor($r('app.color.text_secondary')).width('100%')
        }
        if (this.progress) {
          Row({space:10}) {
            LoadingProgress().width(22).height(22).color($r('app.color.accent'))
            Text(this.progress).fontSize(14).fontColor($r('app.color.text_secondary'))
          }.width('100%')
        }
        if (this.missing) {
          Text(this.missing).fontSize(14).lineHeight(22).fontColor($r('app.color.contract_danger')).width('100%')
        }
        if (this.ready) {
          Search({value:this.query,placeholder:'搜索文件名'}).height(48).width('100%')
            .backgroundColor($r('app.color.input_surface')).borderRadius(12)
            .onChange((query: string): void => { this.query = query; this.limit = 60; })
          Row({space:8}) {
            Select(this.options(this.state.folders,'全部文件夹')).layoutWeight(1).height(44)
              .value(this.state.folders.find((value: DriveFolder): boolean => value.id === this.folderId)?.name || '全部文件夹')
              .onSelect((index: number): void => { this.folderId = index > 0 ? this.state.folders[index - 1].id : ''; this.limit = 60; })
            Select(this.options(this.state.projects,'全部项目')).layoutWeight(1).height(44)
              .value(this.state.projects.find((value: DriveFolder): boolean => value.id === this.projectId)?.name || '全部项目')
              .onSelect((index: number): void => { this.projectId = index > 0 ? this.state.projects[index - 1].id : ''; this.limit = 60; })
          }.width('100%')
          Scroll() {
            Column({space:8}) {
              if (!this.entries().length) {
                LedgerEmpty({title:'没有可选文件',subtitle:'可以切换文件夹、项目或搜索词。'})
              } else {
                ForEach(this.entries().slice(0,this.limit),(file: DriveItem): void => { this.fileRow(file); },(file: DriveItem): string => file.id)
                if (this.entries().length > this.limit) {
                  Button('显示更多').height(44).width('100%').onClick((): void => { this.limit += 60; })
                }
              }
            }.width('100%')
          }.layoutWeight(1).width('100%').align(Alignment.Top)
          Button('选用文件（' + this.selected.length + '）').height(50).width('100%')
            .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
            .enabled(!this.progress && this.selected.length > 0).onClick((): void => { this.confirm(); })
        } else if (!this.progress) {
          Button('重新读取').height(44).onClick((): void => { this.refresh(); })
        }
      }
    }.width('100%').constraintSize({maxWidth:760}).height('100%').padding(20).alignItems(HorizontalAlign.Start)
      .backgroundColor($r('app.color.canvas'))
  }
}
