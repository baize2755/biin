// Static layout contracts supplement the controller suite. No device rendering here.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const main = path.join(__dirname, '../entry/src/main');
const read = name => fs.readFileSync(path.join(main, 'ets', name + '.ets'), 'utf8').replaceAll('\r\n', '\n');
const index = read('pages/Index');
const chrome = read('components/HarmonyChrome');
const today = require(path.join(process.env.CORE_BUILD_DIR, 'Today.js'));
const part = (first, next) => {
  const i = index.indexOf('  ' + first + '(');
  const j = index.indexOf('  ' + next + '(', i + 1);
  assert.ok(i >= 0 && j > i, first);
  return index.slice(i, j);
};

test('全部注册页面共用原生顶栏。独立滚动内容绑定控制器，网页和文件预览保留自身滚动', () => {
  const routes = JSON.parse(fs.readFileSync(path.join(main, 'resources/base/profile/main_pages.json'), 'utf8')).src;
  assert.equal(new Set(routes).size, 24);
  assert.ok(routes.includes('pages/AnswerDay'));
  assert.ok(routes.includes('pages/IncomingReview'));
  assert.ok(routes.includes('pages/Pitches'));
  assert.ok(routes.includes('pages/ProductInfo'));
  assert.match(chrome, /enableScrollEffect: true[\s\S]+HdsScrollEffectType\.GRADIENT_BLUR/);
  assert.match(chrome, /blurEffectiveStartOffset: LengthMetrics\.vp\(0\)[\s\S]*blurEffectiveEndOffset: LengthMetrics\.vp\(32\)/);
  assert.match(chrome, /uiMaterial\.ImmersiveStyle\.ULTRA_THIN/);
  assert.match(chrome, /lightEffect: reduced \? null/);
  for (const name of routes) {
    const page = read(name);
    assert.match(page, /\.ignoreLayoutSafeArea\(\[LayoutSafeAreaType\.SYSTEM\], \[LayoutSafeAreaEdge\.TOP, LayoutSafeAreaEdge\.BOTTOM\]\)/, name);
    assert.match(page, /HdsNavigation\(/, name);
    assert.match(page, /\.titleBar\(harmonyTitleBar\(/, name);
    assert.match(page, /PageGuide\(\{ glass: true,/, name);
    assert.match(page, /\.linearGradient\(/, name);
    assert.doesNotMatch(page, /SymbolGlyph\([^\n;}]*\.maxLines\(/, name);
    if (['pages/Workbench', 'pages/AttachmentPreview', 'pages/SetupGuide'].includes(name)) {
      assert.match(page, /this\.harmonyHeader\(\), true\)/, name);
    } else {
      assert.match(page, /\.bindToScrollable\(/, name);
    }
  }
  assert.match(read('pages/Leads'), /contentScroller: this\.commerceScroller/);
  assert.match(read('pages/CommerceWorkspace'), /Scroll\(this\.contentScroller\)/);
});

test('顶栏只呈现当前页和操作，五个底栏入口保留双态系统符号及安全区', () => {
  const bar = part('workspaceToolbar', 'build');
  assert.match(bar, /Text\(this\.workspaceTitle\(\)\)/);
  assert.doesNotMatch(bar, /updatedAt|云端账套 ·|app_icon|本机加密缓存/);
  assert.match(bar, /ButtonType\.Circle[\s\S]*systemMaterial\(glassButtonMaterial\(\)\)/);
  assert.match(index, /HdsTabs\(\{ index: this\.tab \}\)/);
  assert.equal((index.match(/\.tabBar\(this\.navStyle\(\$r\('sys\.symbol\.\w+'\), \$r\('sys\.symbol\.\w+_fill'\)/g) || []).length, 5);
  assert.match(index, /barOverlap\(true\)[\s\S]+barFloatingStyle\([\s\S]+MaterialType\.IMMERSIVE/);
  assert.match(index, /bottom: this\.safeBottom/);
  assert.match(index, /Scroll\(this\.tabScroller\(index\)\)/);
  assert.match(index, /bindToScrollable\(\[this\.tabScroller\(this\.tab\)\]\)/);
  assert.doesNotMatch(read('components/WorkspaceCalendar'), /'工作日历'/);
  assert.doesNotMatch(part('entriesView', 'meShortcut'), /Text\('流水'\)/);
});

test('总览先待处理再税务提醒，金额标签与数字始终分行且左对齐', () => {
  const overview = part('overview', 'homeStatusRow');
  const marks = ['this.homeFinancePanel()', "Text('记线索')", 'WorkspaceCalendar(', 'this.todoCard()', 'TaxSummary(', "this.overviewHeading('进行中的项目'"];
  let last = -1;
  for (const key of marks) {
    const order = overview.indexOf(key);
    assert.ok(order > last, key);
    last = order;
  }
  assert.match(overview, /this\.todoCard\(\)\s*if \(this\.canReadFinance\(\)\) \{\s*TaxSummary\([\s\S]*?masked: this\.maskHome\(\)/);
  assert.match(part('cashRow', 'metric'), /Column\(\{ space: 8 \}\) \{\s*this\.cashLabel\([^\n]*\)\s*this\.moneyLine\(key, true\)\s*\}\.width\('100%'\)\.alignItems\(HorizontalAlign\.Start\)/);
  assert.doesNotMatch(index, /stackCash|stackHomeCash/);
  const amount = part('moneyLine', 'cashLabel');
  assert.match(amount, /ScrollDirection\.Horizontal/);
  assert.match(amount, /TextAlign\.Start/);
  assert.doesNotMatch(amount, /Ellipsis|TextAlign\.End/);
  assert.equal((amount.match(/\.maxLines\(1\)/g) || []).length, 2);
});

test('两笔金额按较长值选同一字号，大字或长金额需要时四个次级指标统一退到一列', () => {
  const small = '¥ 0.00', large = '¥ -90,071,992,547,409.91';
  const cells = ['¥ 261,890.00', '¥ 151,745.29', '¥ -1,000.00', '¥ 18,734.81'];
  for (const width of [240, 276, 280, 320, 650]) {
    for (const scale of [1, 1.3, 1.6, 2]) {
      const a = today.homeCashSize(width, scale, small, large);
      assert.equal(a, today.homeCashSize(width, scale, large, small));
      assert.ok(a >= 20 && a <= 30);
      if (a > 20) assert.ok(today.homeMoneyWidth(large, a * scale) <= width);
      if (!today.stackHomeMetrics(width, scale, cells)) {
        for (const value of cells) assert.ok(today.homeMoneyWidth(value, 15) * scale <= (width - 20) / 2);
      }
    }
  }
  assert.equal(today.stackHomeMetrics(280, 1, cells), false);
  assert.equal(today.stackHomeMetrics(280, 1.6, cells), true);
  assert.equal(today.stackHomeMetrics(280, 1, [...cells, large]), true);
});

test('项目搜索与四个状态分层，保留筛选值、翻页重置与新建权限', () => {
  const projects = part('projectsView', 'flowFilterSheet');
  assert.doesNotMatch(projects, /从拍摄到交付|this\.title\(|accent_container/);
  assert.match(projects, /Search\([\s\S]*app\.color\.surface[\s\S]*contract_line[\s\S]*bottom: 16[\s\S]*'全部项目', '进行中', '已完工', '已归档'/);
  assert.match(projects, /width\(24\)\.height\(3\)[\s\S]*accessibilitySelected\(this\.projectStatusFilter === value\)/);
  assert.match(projects, /this\.projectStatusFilter = value; this\.projectLimit = 60/);
  assert.match(projects, /this\.projectQuery = value; this\.projectLimit = 60/);
  assert.match(index, /index === 1 && this\.canWriteProject\(\)[\s\S]+accessibilityText\(index === 1 \? '新建项目' : index === 3 \? '记一笔'/);
});

test('滚动层延伸至系统栏，操作保留避让，项目操作条浮在详情上方', () => {
  assert.match(chrome, /avoidLayoutSafeArea: true/);
  assert.match(index, /top: this\.safeTop \+ TITLE_BAR_HEIGHT \+ 12/);
  assert.match(index, /barBottomMargin: [^\n]*this\.safeBottom/);
  assert.match(index, /onDidScroll\(\(\) => \{ this\.followDetailScroll\(\)/);
  assert.match(part('recordEditActions', 'recordHeader'), /systemMaterial\(this\.navigationMaterial\(\)\)[\s\S]+bottom: this\.safeBottom/);
  const summary = read('components/FinanceSummary');
  assert.doesNotMatch(summary, /WordBreak\.BREAK_ALL/);
  assert.equal((summary.match(/this\.figure\('/g) || []).length, 4);
  assert.match(summary, /ScrollDirection\.Horizontal/);
});

test('综合报告由所有者从往来方独立图标或详情顶栏进入，待同步对象不查询', () => {
  const header = part('recordHeader', 'recordScrollContent');
  assert.match(header, /this\.detailKind === 'contact'[\s\S]*session\.isWorkspaceOwner[\s\S]*scene: 'report', compact: true/);
  assert.equal((index.match(/scene: 'report'/g) || []).length, 2);
  assert.match(index, /session\.isWorkspaceOwner && !this\.isPending\(text\(record, 'id'\)\)[\s\S]*scene: 'report', compact: true, contactId: text\(record, 'id'\)/);
  const entry = read('components/EnterpriseEntry');
  assert.match(entry, /!app\.client\.session\.isWorkspaceOwner\) return/);
  assert.match(entry, /sys\.symbol\.magnifyingglass[\s\S]*\.width\(44\)\.height\(44\)[\s\S]*accessibilityText\([\s\S]*this\.enter\(\)/);
  assert.doesNotMatch(entry, /workspacePost|fetch\(/);
});

test('工作台设置分三组，企业授权和计费限主账号，问答设置单独可见', () => {
  const settings = part('workspaceSettings', 'financeSettings');
  assert.equal((settings.match(/Column\(\)/g) || []).length, 3);
  assert.match(settings, /工作室与成员[\s\S]*公司资料[\s\S]*账号与权限[\s\S]*智能服务与费用[\s\S]*startSettings: true[\s\S]*canUseCollaboration\(\) && app\.client\.session\.isWorkspaceOwner[\s\S]*scene: 'settings'[\s\S]*服务点与订单[\s\S]*设备与版本[\s\S]*版本与升级[\s\S]*borderRadius\(20\)\.clip\(true\)/);
});

test('项目详情用总览同款 HDS 原生悬浮栏承载操作，按钮不切换页面或复制正文', () => {
  const destination = part('recordDestination', 'scenePicker');
  const project = destination.slice(destination.indexOf("this.detailKind === 'project'"), destination.indexOf('Stack({'));
  assert.match(destination, /this\.locked \|\| !this\.visible[\s\S]*!text\(this\.currentRecord\(\), 'id'\)[\s\S]*HdsTabs\(/);
  assert.equal((project.match(/TabContent\(/g) || []).length, 1);
  assert.match(project, /TabContent\(\)\s*\{\s*this\.recordScrollContent\(\)\s*\}\.tabBar\(this\.recordActions\(\)\)/);
  assert.match(project, /barPosition\(BarPosition\.End\)\.vertical\(false\)\.scrollable\(false\)[\s\S]*barOverlap\(true\)[\s\S]*barFloatingStyle\(/);
  assert.match(project, /barBottomMargin: this\.safeBottom \+ 12/);
  assert.match(project, /materialType: hdsMaterial\.MaterialType\.IMMERSIVE, materialLevel: hdsMaterial\.MaterialLevel\.ADAPTIVE/);
  for (const size of ['smallWidth', 'mediumWidth', 'largeWidth']) assert.ok(project.includes(size + ': this.projectBarWidth()'));
  assert.doesNotMatch(project, /onChange\(|onTabBarClick\(|this\.tab\b|backgroundBlurStyle|borderRadius|shadow\(/);
  assert.match(destination, /this\.recordEditActions\(\)[\s\S]*bindToScrollable\(\[this\.detailScroller\]\)/);
  assert.match(part('recordScrollContent', 'recordDestination'), /Scroll\(this\.detailScroller\)[\s\S]*bottom: this\.safeBottom \+ 106/);
});

test('项目栏只包含原生操作及菜单，收拢时保留记业务和两侧读屏说明', () => {
  const buttons = part('recordActions', 'recordEditActions');
  assert.match(buttons, /canReadFinance\(\)[\s\S]*'查看本项目合同'[\s\S]*openProjectAction\('contracts'\)/);
  assert.match(buttons, /canWriteProject\(\)[\s\S]*Text\('记业务'\)[\s\S]*openProjectAction\('entry'\)[\s\S]*Text\('只读'\)/);
  assert.match(buttons, /sys\.symbol\.more[\s\S]*Text\('更多'\)[\s\S]*bindMenu\(this\.recordMenu\)[\s\S]*accessibilityText\('更多项目操作'\)/);
  assert.equal((buttons.match(/if \(this\.showProjectActionLabels\(\)\)/g) || []).length, 2);
  assert.match(buttons, /enabled\(!this\.busy\)/);
  assert.doesNotMatch(buttons, /systemMaterial\(|backgroundBlurStyle\(|borderRadius\(|shadow\(|linearGradient\(|Canvas\(/);
});
