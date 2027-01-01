import { HdsNavigation, HdsNavigationTitleMode } from '@kit.UIDesignKit';
import { harmonyTitleBar, TITLE_BAR_HEIGHT, glassButtonMaterial } from '../components/HarmonyChrome';
import { PageGuide } from '../components/PageGuide';
import { router } from '@kit.ArkUI';
import { common } from '@kit.AbilityKit';
import { appController as app } from '../services/AppController';
import { CloudClient } from '../services/CloudClient';
import { canUseDrive, changeDrive, DriveAction, loadDrive, readDriveText, saveDriveFile, sharedDriveLink,
  uploadDriveFile } from '../services/DriveService';
import { shareText } from '../services/HarmonyServices';
import { DRIVE_LIMIT, DriveFolder, DriveItem, DriveShare, DriveState, activeDriveShares, driveExtension, driveFileLabel, driveState,
  filterDrive } from '../core/Drive';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { LedgerBackButton, LedgerEmpty, LedgerHeading, LedgerStatus } from '../components/LedgerUI';
import { FormField } from '../components/FormFields';
import { canUseDriveNaming, DriveNaming } from '../components/DriveNaming';

interface DrivePreviewParams { id: string; name: string; drive: boolean; }
interface DriveRouteParams { naming?: boolean; namingId?: string; }

@Entry
@Component
struct Drive {
  @StorageLink('locked') @Watch('privacyChanged') private locked: boolean = true;
  @StorageLink('appVisible') private visible: boolean = true;
  @StorageLink('safeTop') private safeTop: number = 0;
  @StorageLink('safeBottom') private safeBottom: number = 0;
  @StorageLink('safeLeft') private safeLeft: number = 0;
  @StorageLink('safeRight') private safeRight: number = 0;
  @State private state: DriveState = driveState();
  @State private ready: boolean = false;
  @State private progress: string = '';
  @State private message: string = '';
  @State private error: string = '';
  @State private filter: string = 'all';
  @State private folderId: string = '';
  @State private projectId: string = '';
  @State private query: string = '';
  @State private sheetOpen: boolean = false;
  @State private sheetKind: string = '';
  @State private uploadInternal: boolean = true;
  @State private filterFolderId: string = '';
  @State private filterProjectId: string = '';
  @State private limit: number = 60;
  @State private activeId: string = '';
  @State private form: string = '';
  @State private name: string = '';
  @State private targetFolderId: string = '';
  @State private targetProjectId: string = '';
  @State private days: number = 7;
  @State private originalText: string = '';
  @State private previewShown: boolean = false;
  @State private shareUrl: string = '';
  @State private shareId: string = '';
  @State private shareExpires: string = '';
  @State private naming: boolean = false;
  @State private namingId: string = '';
  private scope: string = '';
  private alive: boolean = false;
  private generation: number = 0;

  aboutToAppear(): void {
    const params = router.getParams() as DriveRouteParams;
    this.naming = !!params && params.naming === true;
    this.namingId = params && typeof params.namingId === 'string' ? params.namingId : '';
    this.scope = app.scope; this.alive = true; this.refresh();
  }
  aboutToDisappear(): void { this.alive = false; this.privacyChanged(); }
  onBackPress(): boolean { this.back(); return true; }
  privacyChanged(): void {
    if (this.current()) return;
    this.generation++;
    this.state = driveState(); this.ready = false; this.progress = ''; this.message = ''; this.error = ''; this.name = '';
    this.sheetOpen = false; this.sheetKind = ''; this.uploadInternal = true;
    this.folderId = ''; this.filterFolderId = ''; this.projectId = ''; this.filterProjectId = ''; this.query = ''; this.limit = 60;
    this.naming = false; this.namingId = ''; this.leaveDetail();
  }
  private current(): boolean { return this.alive && !this.locked && this.scope === app.scope && canUseDrive(); }
  private leaveDetail(): void {
    this.activeId = ''; this.form = ''; this.originalText = ''; this.previewShown = false; this.clearShare();
  }
  private clearShare(): void { this.shareUrl = ''; this.shareId = ''; this.shareExpires = ''; }
  private back(): void {
    if (this.progress) return;
    if (this.sheetOpen) { this.closeSheet(); return; }
    if (this.form) { this.form = ''; return; }
    if (this.activeId) { this.leaveDetail(); return; }
    if (this.naming) { this.naming = false; this.namingId = ''; this.refresh(); return; }
    router.back();
  }
  private async run(title: string, work: (client: CloudClient, active: () => boolean) => Promise<void>): Promise<void> {
    if (!this.current() || !this.visible || this.progress) return;
    const client = app.client;
    const generation = this.generation;
    const active = (): boolean => this.current() && client === app.client && generation === this.generation;
    this.progress = title; this.error = ''; this.message = '';
    try { await work(client,active); }
    catch (error) {
      if (!active()) return;
      if ((error as LedgerError).status === 401) app.lock();
      else this.error = (error as Error).message || '云盘操作未完成，请重试。';
    } finally { if (active()) this.progress = ''; }
  }
  private install(state: DriveState): void {
    this.state = state; this.ready = true;
    if (!state.folders.some((item: DriveFolder): boolean => item.id === this.folderId)) this.folderId = '';
    if (!state.projects.some((item: DriveFolder): boolean => item.id === this.projectId)) this.projectId = '';
    if (this.activeId && !state.files.some((item: DriveItem): boolean => item.id === this.activeId)) this.leaveDetail();
  }
  private refresh(): void {
    this.run('读取工作云盘',async (client: CloudClient, active: () => boolean): Promise<void> => {
      const next = await loadDrive(client);
      if (active()) this.install(next);
    });
  }
  private async refreshAfterChange(client: CloudClient, active: () => boolean, done: string): Promise<void> {
    if (!active()) return;
    this.message = done;
    try {
      const next = await loadDrive(client);
      if (active()) this.install(next);
    } catch (error) {
      if (!active()) return;
      if ((error as LedgerError).status === 401) app.lock();
      else this.error = '云盘列表暂未刷新，请通过「更多」刷新查看。';
    }
  }
  private upload(internal: boolean): void {
    const context = getContext(this) as common.UIAbilityContext;
    this.run('选择并上传资料',async (client: CloudClient, active: () => boolean): Promise<void> => {
      await app.verifyWorkspaceSession();
      if (!active()) return;
      const saved = await uploadDriveFile(context,client,this.folderId,this.projectId,internal,active);
      if (saved) await this.refreshAfterChange(client,active,'资料已上传。');
    });
  }
  private update(action: DriveAction, data: DataRecord, done: string): void {
    this.run('保存云盘变更',async (client: CloudClient, active: () => boolean): Promise<void> => {
      await app.verifyWorkspaceSession();
      if (!active() || !this.visible) return;
      await changeDrive(client,action,data);
      if (!active()) return;
      this.form = '';
      if (action === 'folder' || action === 'rename-folder') this.closeSheet();
      if (action === 'trash' || action === 'restore') this.leaveDetail();
      if (action === 'private' || (action === 'revoke' && this.shareId === text(data,'id'))) this.clearShare();
      await this.refreshAfterChange(client,active,done);
    });
  }
  private async confirm(title: string, message: string, button: string, action: DriveAction, data: DataRecord, done: string): Promise<void> {
    const client = app.client;
    const generation = this.generation;
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({title:title,message:message,
        buttons:[{text:'取消',color:$r('app.color.text_secondary')},{text:button,color:$r('app.color.accent')}]});
      if (result.index === 1 && this.current() && this.visible && client === app.client && generation === this.generation) {
        this.update(action,data,done);
      }
    } catch (_) {}
  }
  private postFolder(): void {
    const name = this.name.trim();
    if (!name) return;
    if (this.sheetKind === 'folder-new') this.update('folder',{'name':name},'文件夹已创建。');
    else if (this.sheetKind === 'folder-rename' && this.folderId) this.update('rename-folder',{'id':this.folderId,'name':name},'文件夹已重命名。');
  }
  private move(file: DriveItem): void {
    const name = this.name.trim();
    if (name) this.update('move',{'id':file.id,'name':name,'folderId':this.targetFolderId,'projectId':this.targetProjectId},'文件位置已保存。');
  }
  private openShare(file: DriveItem): void {
    this.form = 'share'; this.days = 7; this.clearShare();
  }
  private createShare(file: DriveItem): void {
    const days = this.days;
    this.run('生成分享链接',async (client: CloudClient,active: () => boolean): Promise<void> => {
      await app.verifyWorkspaceSession();
      if (!active() || !this.visible) return;
      if (this.state.origin !== client.origin) throw new LedgerError('分享地址与当前工作室不一致。请核对工作台地址。');
      const result = await changeDrive(client,'share',{'id':file.id,'days':days});
      if (!active()) return;
      this.shareUrl = sharedDriveLink(result,client.origin);
      this.shareId = text(result,'id'); this.shareExpires = text(result,'expiresAt'); this.form = '';
      await this.refreshAfterChange(client,active,'分享链接已生成。');
    });
  }
  private sendShare(): void {
    const context = getContext(this) as common.UIAbilityContext;
    this.run('打开系统分享',async (_client: CloudClient): Promise<void> => {
      if (this.shareUrl) await shareText(context,this.shareUrl,'柏应工作云盘 · 文件分享');
    });
  }
  private save(file: DriveItem): void {
    const context = getContext(this) as common.UIAbilityContext;
    this.run('保存原件到手机',async (client: CloudClient, active: () => boolean): Promise<void> => {
      if (await saveDriveFile(context,client,file,active) && active()) this.message = '原件已保存。';
    });
  }
  private preview(file: DriveItem): void {
    this.run('读取正文',async (client: CloudClient, active: () => boolean): Promise<void> => {
      const reply = await readDriveText(client,file);
      if (!active() || this.activeId !== file.id) return;
      this.originalText = text(reply,'text') + (reply['truncated'] === true ? '\n\n正文超出预览长度，请保存原件查阅。' : '');
      this.previewShown = true;
    });
  }
  private previewOriginal(file: DriveItem): void {
    if (!this.current() || !this.visible || file.trash || file.size > DRIVE_LIMIT) return;
    const params: DrivePreviewParams = {id:file.id,name:file.name,drive:true};
    router.pushUrl({url:'pages/AttachmentPreview',params:params});
  }
  private selectedFolder(): string { return this.folderName(this.state.folders,this.folderId,'全部文件夹'); }
  private folderName(folders: DriveFolder[], id: string, fallback: string): string {
    return folders.find((folder: DriveFolder): boolean => id === folder.id)?.name || fallback;
  }
  private options(folders: DriveFolder[], first: string): SelectOption[] {
    const options: SelectOption[] = [{value:first}];
    for (const folder of folders) options.push({value:folder.name});
    return options;
  }
  private openFilters(): void {
    this.filterFolderId = this.folderId;
    this.filterProjectId = this.projectId;
    this.sheetKind = 'filters';
    this.sheetOpen = true;
  }
  private applyFilters(): void {
    this.folderId = this.filterFolderId;
    this.projectId = this.filterProjectId;
    this.limit = 60;
    this.closeSheet();
  }
  private clearFilters(): void {
    this.folderId = '';
    this.projectId = '';
    this.query = '';
    this.limit = 60;
  }
  private filterSummary(): string {
    const folder = this.folderName(this.state.folders,this.folderId,'');
    const project = this.folderName(this.state.projects,this.projectId,'');
    return folder && project ? folder + ' · ' + project : folder || project;
  }
  private openUpload(): void {
    this.uploadInternal = true;
    this.sheetKind = 'upload';
    this.sheetOpen = true;
  }
  private openFolderForm(rename: boolean): void {
    this.name = rename ? this.selectedFolder() : '';
    this.error = '';
    this.sheetKind = rename ? 'folder-rename' : 'folder-new';
    this.sheetOpen = true;
  }
  private closeSheet(): void { this.sheetOpen = false; this.sheetKind = ''; }
  private selectUploadFile(): void {
    const internal = this.uploadInternal;
    this.closeSheet();
    this.upload(internal);
  }
  private hasFilters(): boolean { return !!(this.query.trim() || this.folderId || this.projectId); }
  private emptyTitle(): string {
    if (this.hasFilters()) return '没有符合条件的文件';
    if (this.filter === 'trash') return '回收站没有文件';
    if (this.filter === 'internal') return '暂无仅内部资料';
    if (this.filter === 'shared') return '暂无正在分享的文件';
    return '工作云盘还没有资料';
  }
  private entries(): DriveItem[] { return filterDrive(this.state,this.filter,this.folderId,this.projectId,this.query); }
  private shares(file: DriveItem): DriveShare[] {
    return activeDriveShares(this.state.shares,Date.now()).filter((share: DriveShare): boolean => share.fileId === file.id);
  }
  private async openNamingFile(id: string): Promise<void> {
    this.run('核对原件',async (client: CloudClient, active: () => boolean): Promise<void> => {
      const next = await loadDrive(client);
      if (!active()) return;
      this.install(next);
      const file = next.files.find((row: DriveItem): boolean => row.id === id);
      if (!file) throw new LedgerError('原件已移除。');
      this.naming = false; this.activeId = file.id;
    });
  }
  @Builder
  action(label: string, operation: () => void) {
    Button(label).constraintSize({minHeight:44}).width('100%').fontSize(15).backgroundColor($r('app.color.surface'))
      .fontColor($r('app.color.accent')).enabled(!this.progress).onClick(operation)
  }
  @Builder
  primary(label: string, operation: () => void) {
    Button(label).constraintSize({minHeight:50}).width('100%').fontSize(16).fontWeight(FontWeight.Medium)
      .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
      .enabled(!this.progress).onClick(operation)
  }
  @Builder
  choice(id: string, label: string) {
    Button(label).constraintSize({minHeight:44}).padding({left:12,right:12}).margin({right:6,bottom:4}).fontSize(14)
      .fontColor(this.filter === id ? $r('app.color.accent') : $r('app.color.text_secondary'))
      .backgroundColor(this.filter === id ? $r('app.color.accent_container') : Color.Transparent)
      .enabled(!this.progress).accessibilityText(this.filter === id ? label + '，已选中' : label)
      .onClick((): void => { this.filter = id; this.limit = 60; this.form = ''; })
  }
  @Builder
  filters() {
    Row({space:8}) {
      Search({value:this.query,placeholder:'搜索文件名'}).height(48).layoutWeight(1)
        .backgroundColor($r('app.color.input_surface')).borderRadius(12)
        .onChange((query: string): void => { this.query = query; this.limit = 60; })
      Button('筛选').constraintSize({minHeight:48,minWidth:56}).padding({left:10,right:10}).fontSize(14)
        .fontColor(this.folderId || this.projectId ? $r('app.color.accent') : $r('app.color.text_secondary'))
        .backgroundColor(this.folderId || this.projectId ? $r('app.color.accent_container') : $r('app.color.surface'))
        .enabled(!this.progress).accessibilityText('按文件夹和项目筛选').onClick(() => { this.openFilters(); })
    }.width('100%')
    Flex({wrap:FlexWrap.Wrap}) {
      this.choice('all','全部')
      this.choice('internal','仅内部')
      this.choice('shared','已分享')
      this.choice('trash','回收站')
    }.width('100%')
    if (this.folderId || this.projectId) {
      Text(this.filterSummary()).fontSize(13).lineHeight(21).width('100%').maxLines(2)
        .textOverflow({overflow:TextOverflow.Ellipsis}).fontColor($r('app.color.text_secondary'))
    }
  }
  @Builder
  cloudMenu() {
    Menu() {
      MenuItem({content:'刷新云盘'}).enabled(!this.progress).onClick(() => { this.refresh(); })
      if (!this.activeId && this.ready && canUseDriveNaming()) {
        MenuItem({content:'智能整理'}).enabled(!this.progress).onClick(() => { this.naming = true; this.namingId = ''; })
      }
      if (!this.activeId && this.ready && this.filter !== 'trash') {
        MenuItem({content:'新建文件夹'}).enabled(!this.progress).onClick(() => { this.openFolderForm(false); })
        if (this.folderId) {
          MenuItem({content:'重命名当前文件夹'}).enabled(!this.progress).onClick(() => { this.openFolderForm(true); })
          MenuItem({content:'移除当前文件夹'}).enabled(!this.progress).onClick(() => {
            this.confirm('移除「' + this.selectedFolder() + '」？','其中的资料将移至云盘根目录。','移除',
              'remove-folder',{'id':this.folderId},'文件夹已移除。');
          })
        }
      }
    }
  }
  @Builder
  uploadChoice(internal: boolean, title: string, hint: string) {
    Button() {
      Row({space:12}) {
        Column({space:4}) {
          Text(title).fontSize(16).fontWeight(FontWeight.Medium).lineHeight(24).width('100%')
            .textAlign(TextAlign.Start).fontColor($r('app.color.text_primary'))
          Text(hint).fontSize(13).lineHeight(20).width('100%').textAlign(TextAlign.Start)
            .fontColor($r('app.color.text_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        if (this.uploadInternal === internal) {
          SymbolGlyph($r('sys.symbol.checkmark')).fontSize(20).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
        }
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:64}).padding(14).borderRadius(14)
      .backgroundColor(this.uploadInternal === internal ? $r('app.color.accent_container') : $r('app.color.surface'))
      .accessibilityText(title + '，' + hint + (this.uploadInternal === internal ? '，已选中' : ''))
      .onClick(() => { this.uploadInternal = internal; })
  }
  @Builder
  sheetContent() {
    Scroll() {
      Column({space:12}) {
        Row() {
          PageGuide({ topic: 'drive' })
        }.width('100%').padding({ right: 44 }).justifyContent(FlexAlign.End)
        if (this.sheetKind === 'upload') {
          LedgerHeading({title:'上传资料',subtitle:'从手机选择文件，单份不超过 24 MB。'})
          this.uploadChoice(true,'仅内部资料','仅限工作室内使用，无法生成外部链接。')
          this.uploadChoice(false,'可分享资料','上传后仍需单独确认，才会生成外部链接。')
          this.primary('选择文件',() => { this.selectUploadFile(); })
        } else if (this.sheetKind === 'filters') {
          LedgerHeading({title:'筛选文件'})
          Text('文件夹').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
          Select(this.options(this.state.folders,'全部文件夹')).width('100%').constraintSize({minHeight:44})
            .value(this.folderName(this.state.folders,this.filterFolderId,'全部文件夹'))
            .onSelect((index: number): void => { this.filterFolderId = this.state.folders[index - 1]?.id || ''; })
          Text('项目').fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
          Select(this.options(this.state.projects,'全部项目')).width('100%').constraintSize({minHeight:44})
            .value(this.folderName(this.state.projects,this.filterProjectId,'全部项目'))
            .onSelect((index: number): void => { this.filterProjectId = this.state.projects[index - 1]?.id || ''; })
          this.primary('应用筛选',() => { this.applyFilters(); })
        } else if (this.sheetKind === 'folder-new' || this.sheetKind === 'folder-rename') {
          LedgerHeading({title:this.sheetKind === 'folder-new' ? '新建文件夹' : '重命名文件夹'})
          FormField({label:'文件夹名称',value:this.name,onValueChange:(name: string) => { this.name = name.slice(0,64); }})
          if (this.error || this.progress) {
            Text(this.error || this.progress).width('100%').fontSize(14).lineHeight(22)
              .fontColor(this.error ? $r('app.color.contract_danger') : $r('app.color.text_secondary'))
          }
          Button('保存文件夹').constraintSize({minHeight:50}).width('100%').fontSize(16)
            .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
            .enabled(!this.progress && !!this.name.trim()).onClick(() => { this.postFolder(); })
        }
      }.width('100%').constraintSize({maxWidth:760}).alignItems(HorizontalAlign.Start)
        .padding({left:this.safeLeft + 20,right:this.safeRight + 20,bottom:this.safeBottom + 20})
    }.width('100%').align(Alignment.Top)
  }
  @Builder
  fileRow(file: DriveItem) {
    Button() {
      Row({space:12}) {
        SymbolGlyph($r('sys.symbol.doc_text')).fontSize(20).fontColor([$r('app.color.accent')]).accessibilityLevel('no')
        Column({space:3}) {
          Text(file.name).width('100%').fontSize(16).lineHeight(25).maxLines(2).textAlign(TextAlign.Start)
            .textOverflow({overflow:TextOverflow.Ellipsis}).fontColor($r('app.color.text_primary'))
          Text(driveFileLabel(file)).width('100%').fontSize(13).lineHeight(20).textAlign(TextAlign.Start)
            .fontColor($r('app.color.text_secondary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        SymbolGlyph($r('sys.symbol.chevron_right')).fontSize(16).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
      }.width('100%')
    }.type(ButtonType.Normal).width('100%').constraintSize({minHeight:62}).padding(12).borderRadius(14)
      .backgroundColor($r('app.color.surface')).enabled(!this.progress)
      .onClick(() => {
        this.form = ''; this.clearShare(); this.originalText = ''; this.previewShown = false; this.activeId = file.id;
      })
  }
  @Builder
  list() {
    this.filters()
    if (!this.entries().length) {
      LedgerEmpty({title:this.emptyTitle()})
      if (this.hasFilters()) { this.action('清除筛选',() => { this.clearFilters(); }) }
    }
    ForEach(this.entries().slice(0,this.limit),(file: DriveItem): void => { this.fileRow(file); },
      (file: DriveItem): string => file.id + ':' + file.name + ':' + driveFileLabel(file))
    if (this.entries().length > this.limit) { this.action('显示更多',() => { this.limit += 60; }) }
  }
  @Builder
  moveForm(file: DriveItem) {
    FormField({label:'文件名称',value:this.name,onValueChange:(name: string) => { this.name = name.slice(0,180); }})
    Select(this.options(this.state.folders,'云盘根目录')).height(44).width('100%')
      .value(this.folderName(this.state.folders,this.targetFolderId,'云盘根目录'))
      .onSelect((index: number): void => { this.targetFolderId = index > 0 ? this.state.folders[index - 1].id : ''; })
    Select(this.options(this.state.projects,'不关联项目')).height(44).width('100%')
      .value(this.folderName(this.state.projects,this.targetProjectId,'不关联项目'))
      .onSelect((index: number): void => { this.targetProjectId = index > 0 ? this.state.projects[index - 1].id : ''; })
    this.action('保存名称和位置',() => { this.move(file); })
    this.action('取消编辑',() => { this.form = ''; })
  }
  @Builder
  sharePanel(file: DriveItem) {
    if (this.form === 'share') {
      Text('持有生成的访问链接即可下载原件。请核对文件后选择有效期。').fontSize(14).lineHeight(22)
        .width('100%').fontColor($r('app.color.text_secondary'))
      Select([{value:'1 天'},{value:'7 天'},{value:'30 天'}]).height(44).width('100%').value(this.days + ' 天')
        .onSelect((index: number): void => { this.days = [1,7,30][index]; })
      this.action('确认生成分享链接',() => { this.createShare(file); })
      this.action('取消分享',() => { this.form = ''; })
    }
    if (this.shareUrl) {
      Text('分享有效至 ' + this.shareExpires.slice(0,10)).fontSize(14).width('100%').fontColor($r('app.color.text_secondary'))
      Text(this.shareUrl).width('100%').fontSize(14).lineHeight(22).copyOption(CopyOptions.LocalDevice).fontColor($r('app.color.accent'))
      this.action('分享链接',() => { this.sendShare(); })
    }
    ForEach(this.shares(file),(share: DriveShare): void => {
      this.action('撤销 ' + share.id.slice(0,6) + ' · 有效至 ' + share.expiresAt.slice(0,10),() => {
        this.confirm('撤销外部访问？','此链接持有者将无法再下载原件。','撤销','revoke',{'id':share.id},'分享已撤销。');
      })
    },(share: DriveShare): string => share.id)
  }
  @Builder
  detail(file: DriveItem) {
    LedgerHeading({title:file.name,subtitle:driveFileLabel(file)})
    if (file.trash) {
      LedgerStatus({label:'回收站',tone:'warning'})
      this.action('恢复文件',() => { this.update('restore',{'id':file.id},'文件已恢复为仅内部资料。'); })
    } else {
      if (file.size <= 8 * 1024 * 1024 && ['txt','md','csv','srt','docx'].includes(driveExtension(file.name))) {
        this.action('预览正文',() => { this.preview(file); })
      }
      if (file.size <= DRIVE_LIMIT && ['pdf','png','jpg','jpeg','webp'].includes(driveExtension(file.name))) {
        this.action('预览原件',() => { this.previewOriginal(file); })
      }
      this.action('保存原件到手机',() => { this.save(file); })
      if (this.previewShown) {
        Text(this.originalText || '正文为空。').fontSize(15).lineHeight(24).width('100%').padding(14)
          .backgroundColor($r('app.color.surface')).fontColor($r('app.color.text_primary')).copyOption(CopyOptions.LocalDevice)
      }
      if (!file.legacy) {
        this.action('重命名或移动',() => {
          this.name = file.name; this.targetFolderId = file.folderId; this.targetProjectId = file.projectId; this.form = 'move';
        })
        if (this.form === 'move') { this.moveForm(file) }
        if (file.originalName && file.originalName !== file.name && canUseDriveNaming()) {
          this.action('恢复原名',() => {
            this.confirm('恢复原名？','将恢复为「' + file.originalName + '」，同名时自动加序号。','恢复',
              'restore-name',{'id':file.id},'已恢复原名。');
          })
        }
        if (!file.internal) {
          this.action('生成分享链接',() => { this.openShare(file); })
          this.sharePanel(file)
          this.action('永久设为仅内部',() => {
            this.confirm('设为仅内部资料？','现有分享链接将失效，文件的内部属性会保留。','仅内部',
              'private',{'id':file.id},'文件已设为仅内部。');
          })
        }
        this.action('移入回收站',() => {
          this.confirm('移入回收站？','会撤销现有分享。存在正式业务引用时，工作台会保留资料。','移入',
            'trash',{'id':file.id},'资料已移入回收站。');
        })
      }
    }
  }
  private chromeScroll: Scroller = new Scroller();

  @Builder
  harmonyHeader() {
    Row({ space: 8 }) {
      LedgerBackButton({ tapEnabled: !this.progress, onBack: () => { this.back(); } })
      Text(this.activeId ? '文件详情' : this.naming ? '智能整理' : '工作云盘').maxLines(1).minFontSize(14).maxFontSize(20).textOverflow({ overflow: TextOverflow.Ellipsis }).fontWeight(FontWeight.Medium).layoutWeight(1)
        .fontColor($r('app.color.text_primary'))
      PageGuide({ glass: true, topic: 'drive' })
      if (this.current() && this.visible && !this.naming) {
        Button({ type: ButtonType.Circle }) {
          SymbolGlyph($r('sys.symbol.more')).fontSize(22).fontColor([$r('app.color.text_primary')]).accessibilityLevel('no')
        }.height(44).width(44).padding(0).backgroundColor(Color.Transparent).systemMaterial(glassButtonMaterial()).enabled(!this.progress)
          .bindMenu(this.cloudMenu).accessibilityText('更多云盘操作')
      }
    }.width('100%').height(TITLE_BAR_HEIGHT).padding({ left: 12, right: 16 })
  }

  build() {
    Column() {
      HdsNavigation() {
        Column() {
          if (!this.current() || !this.visible) {
            LedgerEmpty({title:'工作云盘暂不可用',subtitle:'请使用本工作室的管理员账号在线登录。'}).margin({ top: this.safeTop + TITLE_BAR_HEIGHT + 16 })
          } else {
            Scroll(this.chromeScroll) {
              Column({space:10}) {
                if (this.progress) {
                  Row({space:8}) {
                    LoadingProgress().width(20).height(20).color($r('app.color.accent'))
                    Text(this.progress).fontSize(14).fontColor($r('app.color.text_secondary'))
                  }.width('100%')
                }
                if (this.message) {
                  Text(this.message).fontSize(14).lineHeight(22).width('100%').fontColor($r('app.color.accent'))
                }
                if (this.error) {
                  Text(this.error).fontSize(14).lineHeight(22).width('100%').padding(12).borderRadius(12)
                    .backgroundColor($r('app.color.contract_danger_surface')).fontColor($r('app.color.contract_danger'))
                }
                if (this.naming) {
                  DriveNaming({folders:this.state.folders,projects:this.state.projects,initialJobId:this.namingId,
                    onOpenFile:(id: string): void => { this.openNamingFile(id); }})
                } else if (this.ready) {
                  if (this.activeId) {
                    ForEach(this.state.files.filter((file: DriveItem): boolean => file.id === this.activeId),
                      (file: DriveItem): void => { this.detail(file); },(file: DriveItem): string => file.id + file.name + file.internal)
                  } else { this.list() }
                } else if (!this.progress) { this.action('重新读取云盘',() => { this.refresh(); }) }
              }.width('100%').constraintSize({maxWidth:760}).padding({left: 20, right: 20, top: this.safeTop + TITLE_BAR_HEIGHT + 16, bottom: 24})
                .alignItems(HorizontalAlign.Start)
            }.layoutWeight(1).width('100%').align(Alignment.Top)
            if (this.ready && !this.naming && !this.activeId && this.filter !== 'trash') {
              Column() {
                this.primary('上传资料',() => { this.openUpload(); })
              }.width('100%').constraintSize({maxWidth:760}).padding({left:20,right:20,top:8,bottom:12})
            }
          }
        }.width('100%').height('100%').padding({ bottom: this.safeBottom })
      }.width('100%').height('100%').mode(NavigationMode.Stack)
        .hideBackButton(true).titleMode(HdsNavigationTitleMode.MINI).backgroundColor(Color.Transparent)
        .titleBar(harmonyTitleBar((): void => this.harmonyHeader()))
        .bindToScrollable([this.chromeScroll])
    }.width('100%').height('100%')
      .padding({ left: this.safeLeft, right: this.safeRight })
      .ignoreLayoutSafeArea([LayoutSafeAreaType.SYSTEM], [LayoutSafeAreaEdge.TOP, LayoutSafeAreaEdge.BOTTOM])
      .linearGradient({ angle: 158, colors: [[$r('app.color.home_sky'), 0], [$r('app.color.canvas'), 0.32]] })
      .bindSheet($$this.sheetOpen,this.sheetContent,{height:SheetSize.MEDIUM,showClose:true,dragBar:true,
        backgroundColor:$r('app.color.canvas'),onWillDismiss:(action: DismissSheetAction) => {
          if (!this.progress) { this.closeSheet(); action.dismiss(); }
        }})
  }
}
