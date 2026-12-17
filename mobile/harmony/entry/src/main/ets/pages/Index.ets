import { WorkspaceClient, WorkspaceError } from '../services/WorkspaceClient';
import { ProjectSchedule, ProjectSummary, ScheduleItem, WorkspaceIdentity } from '../model/Workspace';

const PHASE_LABELS: Record<string, string> = {
  creative: '创意脚本',
  preproduction: '前期筹备',
  shoot: '拍摄',
  edit: '剪辑',
  finish: '后期制作',
  delivery: '交付',
  custom: '自定义'
};

@Entry
@Component
struct Index {
  @State private address: string = '';
  @State private username: string = '';
  @State private password: string = '';
  @State private displayName: string = '';
  @State private authenticated: boolean = false;
  @State private signInBusy: boolean = false;
  @State private listBusy: boolean = false;
  @State private scheduleBusy: boolean = false;
  @State private loginNotice: string = '';
  @State private listError: string = '';
  @State private scheduleError: string = '';
  @State private query: string = '';
  @State private projects: ProjectSummary[] = [];
  @State private selected: ProjectSummary | undefined = undefined;
  @State private scheduleAvailable: boolean = false;
  @State private scheduleItems: ScheduleItem[] = [];
  private client: WorkspaceClient | undefined;
  private scheduleRequest: number = 0;

  private errorMessage(error: Object, fallback: string): string {
    return error instanceof WorkspaceError ? error.message : fallback;
  }

  private clearSession(): void {
    this.client = undefined;
    this.authenticated = false;
    this.displayName = '';
    this.password = '';
    this.projects = [];
    this.query = '';
    this.listError = '';
    this.listBusy = false;
    this.closeProject();
  }

  private closeProject(): void {
    this.scheduleRequest += 1;
    this.selected = undefined;
    this.scheduleItems = [];
    this.scheduleAvailable = false;
    this.scheduleError = '';
    this.scheduleBusy = false;
  }

  private endExpiredSession(): void {
    this.clearSession();
    this.loginNotice = '登录已过期，请重新登录。';
  }

  private async signIn(): Promise<void> {
    if (this.signInBusy) {
      return;
    }
    if (!this.address.trim() || !this.username.trim() || !this.password) {
      this.loginNotice = '请填写工作台地址、工作室账号和密码。';
      return;
    }
    this.signInBusy = true;
    this.loginNotice = '';
    try {
      const client: WorkspaceClient = new WorkspaceClient(this.address);
      const identity: WorkspaceIdentity = await client.login(this.username.trim(), this.password);
      this.client = client;
      this.password = '';
      this.displayName = identity.displayName;
      this.authenticated = true;
    } catch (error) {
      this.loginNotice = this.errorMessage(error as Object, '暂时无法登录工作台，请稍后重试。');
    } finally {
      this.signInBusy = false;
    }
    if (this.authenticated) {
      await this.refreshProjects();
    }
  }

  private async signOut(): Promise<void> {
    const client = this.client;
    if (!client || this.signInBusy) {
      return;
    }
    this.signInBusy = true;
    this.clearSession();
    this.loginNotice = '';
    try {
      await client.logout();
    } catch (_) {
      this.loginNotice = '当前设备已退出，服务器未确认注销。';
    } finally {
      this.signInBusy = false;
    }
  }

  private async refreshProjects(): Promise<void> {
    const client = this.client;
    if (!client || this.listBusy) {
      return;
    }
    this.listBusy = true;
    this.listError = '';
    try {
      const projects: ProjectSummary[] = await client.projects();
      if (this.client === client) {
        this.projects = projects;
      }
    } catch (error) {
      if (this.client === client) {
        if (error instanceof WorkspaceError && error.status === 401) {
          this.endExpiredSession();
        } else {
          this.projects = [];
          this.listError = this.errorMessage(error as Object, '暂时无法读取项目，请刷新重试。');
        }
      }
    } finally {
      if (this.client === client) {
        this.listBusy = false;
      }
    }
  }

  private async openProject(project: ProjectSummary): Promise<void> {
    const client = this.client;
    if (!client) {
      return;
    }
    const request: number = ++this.scheduleRequest;
    this.selected = project;
    this.scheduleBusy = true;
    this.scheduleAvailable = false;
    this.scheduleItems = [];
    this.scheduleError = '';
    try {
      const schedule: ProjectSchedule = await client.schedule(project.id);
      if (request === this.scheduleRequest) {
        this.scheduleAvailable = schedule.available;
        this.scheduleItems = schedule.tasks;
      }
    } catch (error) {
      if (request === this.scheduleRequest) {
        if (error instanceof WorkspaceError && error.status === 401) {
          this.endExpiredSession();
        } else {
          this.scheduleError = this.errorMessage(error as Object, '暂时无法读取排期，请稍后重试。');
        }
      }
    } finally {
      if (request === this.scheduleRequest) {
        this.scheduleBusy = false;
      }
    }
  }

  private filteredProjects(): ProjectSummary[] {
    const query = this.query.trim().toLowerCase();
    return this.projects.filter((project: ProjectSummary) =>
      project.name.toLowerCase().includes(query) || project.code.toLowerCase().includes(query));
  }

  private scheduleCaption(task: ScheduleItem): string {
    let date: string = task.startDate || task.endDate || '日期待定';
    if (task.startDate && task.endDate && task.startDate !== task.endDate) {
      date = task.startDate + ' 至 ' + task.endDate;
    }
    const phase = PHASE_LABELS[task.phase];
    return typeof phase === 'string' ? phase + ' · ' + date : date;
  }

  private projectMeta(project: ProjectSummary): string {
    if (project.code && project.status) {
      return project.code + ' · ' + project.status;
    }
    return project.code || project.status;
  }

  onBackPress(): boolean {
    if (this.selected) {
      this.closeProject();
      return true;
    }
    return false;
  }

  @Builder
  LoginScreen() {
    Scroll() {
      Column({ space: 24 }) {
        Column({ space: 12 }) {
          Text('柏')
            .fontSize(30)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.on_action'))
            .textAlign(TextAlign.Center)
            .width(60)
            .height(60)
            .backgroundColor($r('app.color.action'))
            .borderRadius(18)
          Text('柏应工作台')
            .fontSize(30)
            .fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary'))
          Text('登录你的工作室，查看项目和制作排期。')
            .fontSize(16)
            .fontColor($r('app.color.text_secondary'))
            .width('100%')
        }
        .alignItems(HorizontalAlign.Start)
        .width('100%')

        Column({ space: 18 }) {
          Column({ space: 8 }) {
            Text('工作台地址').fontSize(14).fontColor($r('app.color.text_primary'))
            TextInput({ text: this.address, placeholder: 'https://工作室域名' })
              .onChange((value: string) => { this.address = value; })
              .accessibilityText('工作台地址')
              .constraintSize({ minHeight: 52 }).fontSize(16).maxLength(512)
              .fontColor($r('app.color.text_primary')).placeholderColor($r('app.color.text_secondary'))
              .backgroundColor($r('app.color.input_surface')).borderRadius(12)
          }.alignItems(HorizontalAlign.Start).width('100%')
          Column({ space: 8 }) {
            Text('工作室账号').fontSize(14).fontColor($r('app.color.text_primary'))
            TextInput({ text: this.username, placeholder: '输入工作室账号' })
              .onChange((value: string) => { this.username = value; })
              .accessibilityText('工作室账号')
              .constraintSize({ minHeight: 52 }).fontSize(16).maxLength(128)
              .fontColor($r('app.color.text_primary')).placeholderColor($r('app.color.text_secondary'))
              .backgroundColor($r('app.color.input_surface')).borderRadius(12)
          }.alignItems(HorizontalAlign.Start).width('100%')
          Column({ space: 8 }) {
            Text('密码').fontSize(14).fontColor($r('app.color.text_primary'))
            TextInput({ text: this.password, placeholder: '输入密码' })
              .type(InputType.Password)
              .onChange((value: string) => { this.password = value; })
              .accessibilityText('密码')
              .constraintSize({ minHeight: 52 }).fontSize(16).maxLength(128)
              .fontColor($r('app.color.text_primary')).placeholderColor($r('app.color.text_secondary'))
              .backgroundColor($r('app.color.input_surface')).borderRadius(12)
          }.alignItems(HorizontalAlign.Start).width('100%')
          if (this.loginNotice) {
            this.Notice(this.loginNotice)
          }
          Button(this.signInBusy ? '请稍候…' : '登录工作台')
            .width('100%').constraintSize({ minHeight: 50 })
            .fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.on_action'))
            .backgroundColor($r('app.color.action'))
            .onClick(() => { this.signIn(); })
        }
        .enabled(!this.signInBusy)
        .width('100%')
        .padding(20)
        .borderRadius(20)
        .backgroundColor($r('app.color.surface'))
      }
      .width('100%')
      .constraintSize({ maxWidth: 520 })
      .padding({ left: 20, right: 20, top: 44, bottom: 28 })
    }
    .width('100%')
    .height('100%')
    .align(Alignment.Top)
    .scrollBar(BarState.Off)
  }

  @Builder
  Notice(message: string) {
    Text(message)
      .fontSize(14)
      .fontColor($r('app.color.warning_text'))
      .padding(12)
      .borderRadius(12)
      .width('100%')
      .backgroundColor($r('app.color.warning_surface'))
  }

  @Builder
  EmptyState(message: string) {
    Text(message)
      .fontSize(16)
      .fontColor($r('app.color.text_secondary'))
      .width('100%')
      .padding(20)
      .backgroundColor($r('app.color.surface'))
      .borderRadius(20)
  }

  @Builder
  ProjectCard(project: ProjectSummary) {
    Button({ type: ButtonType.Normal }) {
      Column({ space: 8 }) {
        Text(project.name)
          .width('100%')
          .fontSize(18)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary'))
          .maxLines(2)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        if (project.code || project.status) {
          Text(this.projectMeta(project))
            .width('100%')
            .fontSize(14)
            .fontColor($r('app.color.accent'))
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .padding(20)
    .borderRadius(20)
    .backgroundColor($r('app.color.surface'))
    .onClick(() => { this.openProject(project); })
  }

  @Builder
  ProjectList() {
    Column({ space: 18 }) {
      Column({ space: 6 }) {
        Row({ space: 12 }) {
          Text('项目').fontSize(28).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
            .layoutWeight(1)
          Button('退出登录', { buttonStyle: ButtonStyleMode.TEXTUAL })
            .constraintSize({ minHeight: 44 })
            .fontSize(14)
            .fontColor($r('app.color.accent'))
            .onClick(() => { this.signOut(); })
        }.width('100%')
        if (this.displayName) {
          Text(this.displayName).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        }
      }.width('100%')
      Row({ space: 12 }) {
        TextInput({ text: this.query, placeholder: '搜索项目名称或编号' })
          .onChange((value: string) => { this.query = value; })
          .accessibilityText('搜索项目名称或编号')
          .layoutWeight(1)
          .constraintSize({ minHeight: 48 })
          .fontSize(16)
          .fontColor($r('app.color.text_primary'))
          .placeholderColor($r('app.color.text_secondary'))
          .backgroundColor($r('app.color.input_surface')).borderRadius(14)
        Button('刷新', { buttonStyle: ButtonStyleMode.TEXTUAL })
          .constraintSize({ minWidth: 44, minHeight: 48 }).fontColor($r('app.color.accent'))
          .enabled(!this.listBusy)
          .onClick(() => { this.refreshProjects(); })
      }.width('100%')
      if (this.listBusy) {
        this.EmptyState('正在读取项目…')
      } else if (this.listError) {
        this.Notice(this.listError)
      } else if (this.projects.length === 0) {
        this.EmptyState('当前账号暂无可查看的项目。')
      } else if (this.filteredProjects().length === 0) {
        this.EmptyState('没有匹配的项目。')
        Button('清除搜索', { buttonStyle: ButtonStyleMode.TEXTUAL })
          .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
          .onClick(() => { this.query = ''; })
      } else {
        ForEach(this.filteredProjects(), (project: ProjectSummary) => {
          this.ProjectCard(project)
        }, (project: ProjectSummary) => JSON.stringify([project.id, project.code, project.name, project.status]))
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  ScheduleCard(task: ScheduleItem) {
    Column({ space: 6 }) {
      Text(task.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      Text(this.scheduleCaption(task)).fontSize(14).fontColor($r('app.color.text_secondary'))
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .padding(18)
    .borderRadius(20)
    .backgroundColor($r('app.color.surface'))
  }

  @Builder
  ProjectDetail(project: ProjectSummary) {
    Column({ space: 18 }) {
      Button('返回项目', { buttonStyle: ButtonStyleMode.TEXTUAL })
        .constraintSize({ minHeight: 44 })
        .fontColor($r('app.color.accent'))
        .onClick(() => { this.closeProject(); })
      Column({ space: 8 }) {
        Text(project.name)
          .fontSize(26).fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.text_primary'))
        if (project.code || project.status) {
          Text(this.projectMeta(project))
            .fontSize(14).fontColor($r('app.color.accent'))
        }
      }
      .alignItems(HorizontalAlign.Start)
      .width('100%')
      .padding(20)
      .backgroundColor($r('app.color.surface'))
      .borderRadius(20)
      Text('制作排期').fontSize(19).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
      if (this.scheduleBusy) {
        this.EmptyState('正在读取制作排期…')
      } else if (this.scheduleError) {
        this.Notice(this.scheduleError)
        Button('重试', { buttonStyle: ButtonStyleMode.TEXTUAL })
          .constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
          .onClick(() => { this.openProject(project); })
      } else if (!this.scheduleAvailable) {
        this.EmptyState('当前账号无法查看这个项目的排期。')
      } else if (!this.scheduleItems.length) {
        this.EmptyState('该项目暂无制作排期。')
      } else {
        ForEach(this.scheduleItems, (task: ScheduleItem) => {
          this.ScheduleCard(task)
        }, (task: ScheduleItem) => task.id)
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    Stack({ alignContent: Alignment.Top }) {
      if (this.authenticated) {
        Stack({ alignContent: Alignment.Top }) {
          Scroll() {
            Column() {
              this.ProjectList()
            }
            .width('100%')
            .constraintSize({ maxWidth: 760 })
            .padding({ left: 20, right: 20, top: 20, bottom: 28 })
          }
          .width('100%')
          .height('100%')
          .align(Alignment.Top)
          .visibility(this.selected ? Visibility.Hidden : Visibility.Visible)
          if (this.selected) {
            Scroll() {
              Column() {
                this.ProjectDetail(this.selected)
              }
              .width('100%')
              .constraintSize({ maxWidth: 760 })
              .padding({ left: 20, right: 20, top: 20, bottom: 28 })
            }
            .width('100%')
            .height('100%')
            .align(Alignment.Top)
          }
        }
        .width('100%')
        .height('100%')
      } else {
        this.LoginScreen()
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.canvas'))
  }
}
