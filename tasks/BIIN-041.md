# BIIN-041 · 鸿蒙工作台原生页面与导航

柏泽负责产品确认，Codex 负责鸿蒙开发、复核与本地交付。分支 `ui/BIIN-041-harmony`，基线 `b8d2734f1662abc008f9dc609698973b54fccb1b`，源码提交 `562376e8b0d00ecc6aefd55b244d870fb4438539`。仅交付鸿蒙源码，保留 0.4.4（404）。没有合并、远程发布、签名或部署授权。

- 目标为消除重复标题、固定白条、金额拥挤与筛选混淆。17 个注册页统一 HDS，嵌入商务区继承父导航。首页以外显示当前页名，使用原生图标、浮动底栏、双行收付款和新的税务提醒布局。验收路径见[界面核对](../mobile/harmony/UI_REVIEW.md)与[项目 Skill](../mobile/harmony/.agents/skills/biin-harmony-hds/SKILL.md)。
- 未改接口、数据、权限、费用、AI 提交、兼容版本或服务端。审查了只读、历史账月、隐私遮挡、返回与滚动、独立附件视口。仅鸿蒙变更。手机使用指南覆盖登录、项目、合同和小星星的步骤未变，插图是安卓原生样例，网页端税务文章不涉及鸿蒙日程行。鸿蒙使用变化已写入工程 README，未改网站指南、安卓图例和 PDF。
- Linux 与 Node 24.22.3。复用相同 lockfile 的本地依赖。`npm run typecheck` 通过，`node mobile/harmony/scripts/check-record-keys.cjs` 扫描 94 个文件通过，`node mobile/harmony/scripts/test-parity.mjs` 395 项和 `node --test mobile/harmony/tests/*.test.mjs` 26 项通过。初次测试中附件与外部报销控制器提取仍包含新增的界面构建器，更新测试切分边界后复验通过。OpenHarmony 解析器检查 59 个 ETS 文件，相对导入和资源检查无缺失。39 项图标名称与公开资源表核对一致。
- `BIIN-041-Harmony-0.4.4-source.zip` 由鸿蒙目录树直接归档，176 个文件逐字节回读一致，SHA-256 为 `52b0bfa505761f67c9ee272fd11c0427ddad91d5c276cad0c6030c53899e67f1`。商业 SDK、DevEco、厂商打印 HAR 和设备不在本环境，未做原生编译、真机、签名或全仓浏览器回归。交付范围限源码，视觉与可用性待实机验收。回退可恢复基线鸿蒙工程，无数据回迁。
