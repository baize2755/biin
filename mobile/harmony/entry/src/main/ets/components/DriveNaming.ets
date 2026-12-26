import { appController as app } from '../services/AppController';
import { canUseDrive } from '../services/DriveService';
import { DriveFolder } from '../core/Drive';
import { recordArray } from '../core/ContractForms';
import { DataRecord, LedgerError, text } from '../core/LedgerCore';
import { LedgerEmpty, LedgerHeading, LedgerMenuRow, LedgerStatus } from './LedgerUI';

export function canUseDriveNaming(): boolean {
  if (!canUseDrive() || !app.client.session.isWorkspaceOwner) return false;
  try {
    const grants = JSON.parse(app.client.session.permissionKey) as string[][];
    return grants[1].includes('project.read') && grants[1].includes('finance.write');
  } catch (_) { return false; }
}

interface NamingScope { name: string; value: string; kind: string; }

@Component
export struct DriveNaming {
  @Prop folders: DriveFolder[] = [];
  @Prop projects: DriveFolder[] = [];
  @Prop initialJobId: string = '';
  onOpenFile: (id: string) => void = (_id: string): void => {};
  @StorageLink('locked') @Watch('privacyChanged') private locked: boolean = true;
  @StorageLink('appVisible') @Watch('privacyChanged') private visible: boolean = true;
  @State private reply: DataRecord = {};
  @State private error: string = '';
  @State private message: string = '';
  @State private busy: boolean = false;
  @State private ready: boolean = false;
  @State private useAI: boolean = false;
  @State private includePrivate: boolean = true;
  @State private includeAuto: boolean = false;
  @State private jobId: string = '';
  @State private targetName: string = '全部云盘';
  @State private expandedCount: number = 30;
  private scope: string = '';
  private generation: number = 0;
  private alive: boolean = false;
  private target: NamingScope = {name:'全部云盘',value:'',kind:'all'};

  aboutToAppear(): void { this.scope = app.scope; this.alive = true; this.jobId = this.initialJobId; this.read(); }
  aboutToDisappear(): void { this.alive = false; this.privacyChanged(); }
  privacyChanged(): void {
    this.generation++; this.reply = {}; this.error = ''; this.message = ''; this.busy = false; this.ready = false;
    this.useAI = false; this.includeAuto = false; this.includePrivate = true;
    if (this.active()) this.read();
  }
  private active(): boolean { return this.alive && this.visible && !this.locked && this.scope === app.scope && canUseDriveNaming(); }
  private read(): void { this.request(); }
  private async request(action: DataRecord = {}): Promise<void> {
    if (!this.active() || this.busy) return;
    const client = app.client;
    const generation = this.generation;
    const changed = !!text(action,'action');
    const active = (): boolean => this.active() && this.generation === generation && client === app.client;
    this.busy = true; this.error = ''; if (changed) this.message = '';
    try {
      if (changed) await app.verifyWorkspaceSession();
      if (!active()) return;
      const response = changed ? await client.workspacePost('/ledger/api/drive/naming',action) :
        await client.workspaceGet('/ledger/api/drive/naming');
      if (!active()) return;
      this.reply = response; this.ready = true;
      const jobs = recordArray(response,'jobs');
      if (text(action,'action') === 'start') {
        const queued = Number(response['queued']) > 0;
        if (queued) { this.jobId = jobs.length ? text(jobs[0],'id') : ''; this.expandedCount = 30; }
        this.message = text(response,'message') || (queued ? '已提交整理，请刷新查看进度。' :
          '未新增任务。旧版会跳过仅内部、业务附件和已命名的文件。');
        this.useAI = false; this.includeAuto = false;
      }
      if (!jobs.some((job: DataRecord): boolean => text(job,'id') === this.jobId)) this.jobId = jobs.length ? text(jobs[0],'id') : '';
    } catch (error) {
      if (!active()) return;
      if ((error as LedgerError).status === 401) app.lock();
      else this.error = (error as Error).message || '暂时无法读取整理任务。';
    } finally { if (active()) this.busy = false; }
  }
  private targets(): NamingScope[] {
    const options: NamingScope[] = [{name:'全部云盘',value:'',kind:'all'}];
    for (const target of this.projects) options.push({name:'项目 · ' + target.name,value:target.id,kind:'projectId'});
    for (const target of this.folders) options.push({name:'文件夹 · ' + target.name,value:target.id,kind:'folderId'});
    return options;
  }
  private options(): SelectOption[] {
    return this.targets().map((scope: NamingScope): SelectOption => ({value:scope.name}));
  }
  private word(job: DataRecord): string {
    const status = text(job,'status');
    if (status === 'queued') return '排队中';
    if (status === 'running') return '整理中';
    if (status === 'done') return '已完成';
    if (status === 'failed') return '待处理';
    if (status === 'cancelled') return '已停止';
    return status;
  }
  private running(job: DataRecord): boolean { return ['queued','running'].includes(text(job,'status')); }
  private resultSummary(item: DataRecord): string {
    const prior = text(item,'before');
    const next = text(item,'after');
    const note = text(item,'note');
    if (!prior || prior === next) return note;
    return note ? prior + ' · ' + note : prior;
  }
  private async confirm(title: string, message: string, label: string): Promise<boolean> {
    try {
      const result = await this.getUIContext().getPromptAction().showDialog({title:title,message:message,
        buttons:[{text:'取消',color:$r('app.color.text_secondary')},{text:label,color:$r('app.color.accent')}]});
      return result.index === 1 && this.active();
    } catch (_) { return false; }
  }
  private async start(): Promise<void> {
    const target = this.target;
    const modern = this.reply['localFirst'] === true;
    const input: DataRecord = {'action':'start'};
    if (modern) {
      input['mode'] = this.useAI ? 'ai' : 'local';
      input['includePrivate'] = !this.useAI && this.includePrivate;
      input['includeAuto'] = this.includeAuto;
    }
    const notice = modern ? this.useAI ? '本次允许豆包参考可分享文件的名称、项目、目录、阶段、标签和文档摘录。' :
      this.includePrivate ? '本地整理，包含仅内部普通文件。内部文件只用名称和目录等信息。' : '本地整理，跳过仅内部文件。' :
      '工作台仍为旧版，已连接豆包时会发送允许的名称、目录和文档摘录。';
    if (!await this.confirm('整理「' + target.name + '」？',notice +
      (modern && this.includeAuto ? '已自动命名的文件会重新整理。' : '') + '保留原件，可在文件详情恢复原名。','开始整理')) return;
    if (target.kind === 'all') input['all'] = true;
    else input[target.kind] = target.value;
    this.request(input);
  }
  private async toggleAuto(): Promise<void> {
    const enable = this.reply['enabled'] !== true;
    if (!await this.confirm(enable ? '开启上传后自动整理？' : '关闭上传后自动整理？',
        enable ? this.reply['localFirst'] === true ? '在工作台本地整理你之后上传的可分享文件，跳过仅内部和受保护资料。' :
          '工作台仍为旧版，豆包已连接时会发送允许的名称、目录和文档摘录。' :
          '关闭后停止自动整理队列，已整理结果会保留。',enable ? '开启' : '关闭')) return;
    this.request({'action':'settings','enabled':enable});
  }
  private async jobAction(job: DataRecord): Promise<void> {
    const running = this.running(job);
    if (!await this.confirm(running ? '停止整理任务？' : '移除整理记录？','已保存的名称和标签会保留。',running ? '停止' : '移除')) return;
    this.request({'action':running ? 'cancel' : 'remove','id':text(job,'id')});
  }
  @Builder
  namingOptionRow(title: string, on: boolean, change: (value: boolean) => void) {
    Row({space:12}) {
      Text(title).fontSize(15).lineHeight(23).layoutWeight(1).fontColor($r('app.color.text_primary'))
      Toggle({type:ToggleType.Switch,isOn:on}).selectedColor($r('app.color.accent'))
        .accessibilityText(title).enabled(!this.busy).onChange(change)
    }.width('100%').constraintSize({minHeight:48})
  }
  @Builder
  option(label: string, run: () => void) {
    Button(label).constraintSize({minHeight:46}).width('100%').fontSize(15).backgroundColor($r('app.color.surface'))
      .fontColor($r('app.color.accent')).enabled(!this.busy).onClick(run)
  }
  @Builder
  task(job: DataRecord) {
    LedgerMenuRow({title:text(job,'title'),subtitle:this.word(job) + ' · ' + text(job,'processed') + ' / ' + text(job,'total') +
      ' · 改名 ' + text(job,'renamed') + ' · 标签 ' + (text(job,'tagged') || '0'),onChoose:() => {
      this.jobId = this.jobId === text(job,'id') ? '' : text(job,'id'); this.expandedCount = 30;
    }})
    if (this.jobId === text(job,'id')) {
      Column({space:8}) {
        LedgerStatus({label:this.word(job)})
        Text('跳过 ' + text(job,'skipped') + ' 份 · 失败 ' + text(job,'failed') + ' 份').fontSize(14).lineHeight(22)
          .width('100%').fontColor($r('app.color.text_secondary'))
        this.option(this.running(job) ? '停止任务' : '移除记录',() => { this.jobAction(job); })
        ForEach(recordArray(job,'items').slice(0,this.expandedCount),(item: DataRecord): void => {
          LedgerMenuRow({title:text(item,'after') || text(item,'before') || '云盘资料',
            subtitle:this.resultSummary(item),
            onChoose:() => { this.onOpenFile(text(item,'id')); }})
        },(item: DataRecord): string => text(item,'id'))
        if (recordArray(job,'items').length > this.expandedCount) {
          this.option('显示更多结果',() => { this.expandedCount += 30; })
        }
      }.width('100%').alignItems(HorizontalAlign.Start).padding(12).backgroundColor($r('app.color.surface')).borderRadius(12)
    }
  }
  build() {
    Column({space:9}) {
      if (!this.active()) {
        LedgerEmpty({title:'智能整理暂不可用',subtitle:'请使用本工作室主账号在线登录。'})
      } else {
        if (this.error) { Text(this.error).fontSize(14).lineHeight(23).width('100%').fontColor($r('app.color.contract_danger')) }
        if (this.busy) { Text('正在核对整理进度…').fontSize(14).width('100%').fontColor($r('app.color.text_secondary')) }
        if (this.ready) {
          Column({space:8}) {
            Text('整理已有文件').fontSize(18).lineHeight(27).fontWeight(FontWeight.Medium)
              .fontColor($r('app.color.text_primary')).width('100%')
            Select(this.options()).width('100%').constraintSize({minHeight:48}).value(this.targetName).enabled(!this.busy)
              .onSelect((index: number): void => {
                this.target = this.targets()[index]; this.targetName = this.target.name;
                this.useAI = false; this.includeAuto = false; this.message = '';
              })
            if (this.reply['localFirst'] === true) {
              if (!this.useAI) {
                this.namingOptionRow('包含仅内部的普通文件',this.includePrivate,(value: boolean): void => { this.includePrivate = value; })
              }
              this.namingOptionRow('重新整理已自动命名的文件',this.includeAuto,(value: boolean): void => { this.includeAuto = value; })
              this.namingOptionRow('本次使用豆包',this.useAI,(value: boolean): void => { this.useAI = value; })
              Text(this.useAI ? '跳过仅内部文件。只发送允许的名称、项目、目录、阶段、标签和最多 520 字的文档摘录，豆包不可用时改用本地规则。' :
                '工作台本地整理，不调用豆包。仅内部文件、图片、视频和超过 8 MB 的文件只看名称、类型和目录等信息。')
                .fontSize(13).lineHeight(21).width('100%').fontColor($r('app.color.text_secondary'))
            } else {
              Text('当前工作台仍使用旧版整理。升级工作台后可选择本地规则。')
                .fontSize(13).lineHeight(21).width('100%').fontColor($r('app.color.text_secondary'))
            }
            Text('手动名称、业务原件和敏感资料保持不变。').fontSize(13).lineHeight(21).width('100%')
              .fontColor($r('app.color.text_secondary'))
            Button('开始整理所选范围').constraintSize({minHeight:50}).width('100%').fontSize(16).fontWeight(FontWeight.Medium)
              .backgroundColor($r('app.color.contract_action')).fontColor($r('app.color.contract_on_action'))
              .enabled(!this.busy).onClick(() => { this.start(); })
            if (this.message) { Text(this.message).fontSize(14).lineHeight(23).width('100%').fontColor($r('app.color.accent')) }
          }.width('100%').padding(20).backgroundColor($r('app.color.surface')).borderRadius(20)
          LedgerMenuRow({title:'自动整理新上传的文件',value:this.reply['enabled'] === true ? '已开启' : '已关闭',
            subtitle:this.reply['localFirst'] === true ? '仅在本地整理之后上传的可分享文件' : '仅处理之后上传的可分享文件',
            onChoose:() => { if (!this.busy) this.toggleAuto(); }})
          LedgerHeading({title:'整理记录'})
          this.option('刷新整理进度',() => { this.read(); })
          if (!recordArray(this.reply,'jobs').length) { LedgerEmpty({title:'暂无整理记录'}) }
          ForEach(recordArray(this.reply,'jobs'),(job: DataRecord): void => { this.task(job); },
            (job: DataRecord): string => text(job,'id') + text(job,'status') + text(job,'processed'))
        } else if (!this.busy) {
          this.option('重新读取',() => { this.read(); })
        }
      }
    }.width('100%')
  }
}
