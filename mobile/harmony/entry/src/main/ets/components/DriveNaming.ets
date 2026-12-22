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
    this.busy = true; this.error = ''; this.message = '';
    try {
      if (changed) await app.verifyWorkspaceSession();
      if (!active()) return;
      const response = changed ? await client.workspacePost('/ledger/api/drive/naming',action) :
        await client.workspaceGet('/ledger/api/drive/naming');
      if (!active()) return;
      this.reply = response; this.ready = true;
      const jobs = recordArray(response,'jobs');
      if (text(action,'action') === 'start') {
        if (Number(response['queued']) > 0) { this.jobId = jobs.length ? text(jobs[0],'id') : ''; this.message = '已提交整理，请刷新查看进度。'; }
        else this.message = '当前范围没有可整理的文件。';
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
    if (!await this.confirm('整理「' + target.name + '」？','工作台会为适用文件生成名称和标签，保留原件及现有引用。','开始整理')) return;
    const input: DataRecord = {'action':'start'};
    if (target.kind === 'all') input['all'] = true;
    else input[target.kind] = target.value;
    this.request(input);
  }
  private async toggleAuto(): Promise<void> {
    const enable = this.reply['enabled'] !== true;
    if (!await this.confirm(enable ? '开启上传后自动整理？' : '关闭上传后自动整理？',
        enable ? '工作台会为符合规则的新文件整理名称和标签。仅内部和受保护文件会跳过。' :
          '关闭后停止自动整理队列，已整理结果会保留。',enable ? '开启' : '关闭')) return;
    this.request({'action':'settings','enabled':enable});
  }
  private async jobAction(job: DataRecord): Promise<void> {
    const running = this.running(job);
    if (!await this.confirm(running ? '停止整理任务？' : '移除整理记录？','已保存的名称和标签会保留。',running ? '停止' : '移除')) return;
    this.request({'action':running ? 'cancel' : 'remove','id':text(job,'id')});
  }
  @Builder
  option(label: string, run: () => void) {
    Button(label).height(46).width('100%').fontSize(15).backgroundColor($r('app.color.surface'))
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
        LedgerHeading({title:'智能整理',subtitle:'为可整理的文件统一名称和检索标签。'})
        if (this.busy) { Text('正在处理整理任务…').fontSize(14).width('100%').fontColor($r('app.color.text_secondary')) }
        if (this.error) { Text(this.error).fontSize(14).lineHeight(23).width('100%').fontColor($r('app.color.contract_danger')) }
        if (this.message) { Text(this.message).fontSize(14).lineHeight(23).width('100%').fontColor($r('app.color.accent')) }
        this.option('刷新整理进度',() => { this.read(); })
        if (this.ready) {
          this.option(this.reply['enabled'] === true ? '关闭上传后自动整理' : '开启上传后自动整理',() => { this.toggleAuto(); })
          Select(this.options()).width('100%').height(44).value(this.targetName)
            .onSelect((index: number): void => { this.target = this.targets()[index]; this.targetName = this.target.name; })
          this.option('开始整理所选范围',() => { this.start(); })
          LedgerHeading({title:'整理记录'})
          if (!recordArray(this.reply,'jobs').length) { LedgerEmpty({title:'暂无整理记录'}) }
          ForEach(recordArray(this.reply,'jobs'),(job: DataRecord): void => { this.task(job); },
            (job: DataRecord): string => text(job,'id') + text(job,'status') + text(job,'processed'))
        }
      }
    }.width('100%')
  }
}
