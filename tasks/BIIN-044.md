# BIIN-044 · 鸿蒙协作页 ArkUI 命名冲突与原版中文核对

总控负责，04 鸿蒙及 06 验证。独立工作树分支 `fix/BIIN-044-harmony-direction`，起点为已核对的 `origin/develop` 与 `origin/main` 的 `fd509a48a01814f5948d3159c7c9ac7c6737d932`。未合并 BIIN-043 工作台候选改动。

## 范围及验收标准

DevEco 反馈协作页的方向选项构建函数与 ArkUI 内置 direction 属性同名。本地重建过约 193 行中文的文件未随反馈提供。以 BIIN-042 私有工程和 Git 中都存在的原始文件为准，完整保留 Unicode 文案。只重命名构建函数及收发两个调用，回读验证每个字节，增加自动回归。

不改布局、页面入口、操作步骤、协议、权限、账务、包名、版本、签名或打印 SDK。原文案和读者操作不变，无需改图解指南或 PDF。本轮不发布、不合并外部仓库、不操作两台服务器。

## 修改与证据

- `mobile/harmony/entry/src/main/ets/pages/OpcNetwork.ets` 在 Git 基线与上次交付的 BIIN-042 私有鸿蒙 ZIP 中逐字节相同。原 SHA-256 为 `30691bec7af7fa408a27fdcde568a6ff6ea09fb4c531cd8137fab5e764af4ddb`。不从已转码的文件推测缺失文案。
- 改为 `directionTab`，差异位于第 1153、1199、1200 行，一处定义，两处调用。变更后 94,632 字节、1,746 行，UTF-8，SHA-256 为 `db8ef74c44389657252705b6ea63fc6feb15cd98127af227b4ab28cebb841e77`。将三处标识符还原后，和原版全部字节一致。交付 ZIP 以本工单所属提交为准。
- 306 行含汉字的代码全部相同。独立审阅了 FILTERS、NAVIGATION、52 处 this.note、23 处 FormField、14 处 Button 及 8 处 accessibilityText。无替换字符或明显截断。确认「待处理」「履约中」「结算中」等标签完整。没有本机重建版，不能断言该版本具体哪些字曾被改动。
- 在现有 API 26 回归文件加入两项检查。先在未改页面上运行，均失败，其中一项定位到第 1153 行。修复后 Node 24.22.3 下运行 `node mobile/harmony/scripts/test-parity.mjs` 417 项全通过，`node --test mobile/harmony/tests/*.test.mjs` 26 项全通过。`node mobile/harmony/scripts/check-record-keys.cjs` 检查了 95 份源文件。设计 Skill 的可选 check_ui.py 未能读取，另核对本页 14 个颜色引用，浅色和深色均有定义。
- DevEco 反馈的 Pura 80 Pro 启动通过对应其自行修复版。本地没有 DevEco、API 26 SDK 和设备，未对本次交付文件完成 Hvigor 编译、签名和真机复测。请备份本机改动、只替换目标文件、构建并核实协作单的收发切换、筛选、表单与读屏。需回退时可恢复本机备份，Git 原版仍有旧的命名冲突。
