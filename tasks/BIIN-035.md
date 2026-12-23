# BIIN-035 · 今日总览与金额开关

状态 Merged，2026-12-23。[BII-8](https://linear.app/biin/issue/BII-8) 与原生工作台 [BII-3](https://linear.app/biin/issue/BII-3)。00 总控，04 移动端，02 工作台，06 验收。已获柏泽授权完成测试后合入两个分支，未授权生产部署或正式发布。

## 版本与合并回读

- 从 `4f43f6fb7be67af2837dc77980505a3039cdda64` 创建 `feat/BIIN-035-overview`。功能头 `99db72f`。经 [PR #10](https://github.com/baize2755/biin/pull/10) 原生候选的 64 条路径对照后，保留原历史并在 `6b8e5b8` 汇合。原候选在 GitHub 已显示合并，无需单独重复处理。
- [PR #17](https://github.com/baize2755/biin/pull/17) 引入总览与原生候选，[PR #18](https://github.com/baize2755/biin/pull/18) 校正天气目录，[PR #19](https://github.com/baize2755/biin/pull/19) 合入 [main b8af8e3](https://github.com/baize2755/biin/commit/b8af8e3378c5d95a8eacbd79c53c6fadfc7a9936)。develop 已快进到相同提交。
- develop 第一次集成为 `3df0240`。随后由 `fix/BIIN-035-weather` 的 `703f4a4` 修正城市名称，第二次集成为 `548ad971aca6f4935f44e80a3550ca15b842fc05`。主线与 develop 均已回读为 `b8af8e3378c5d95a8eacbd79c53c6fadfc7a9936`，树 `0c9610faa76ba1d06bb399df13ca7ad0aa7387cf`，与最终候选一致。
- [主线任务记录](https://github.com/baize2755/biin/blob/b8af8e3378c5d95a8eacbd79c53c6fadfc7a9936/tasks/BIIN-035.md) · [移动端说明](https://github.com/baize2755/biin/blob/b8af8e3378c5d95a8eacbd79c53c6fadfc7a9936/mobile/README.md) · [API 契约](https://github.com/baize2755/biin/blob/b8af8e3378c5d95a8eacbd79c53c6fadfc7a9936/docs/API_CONTRACT.md) · [图解指南第 6、61 页](https://github.com/baize2755/biin/blob/b8af8e3378c5d95a8eacbd79c53c6fadfc7a9936/cloud/public/guide/manual.pdf)。

## 用户变化

按月展示客户实收和供应商实付，扣除相应退款。其余四项次级显示，长数字不折行。手机将「记线索」置于经营情况下方。小眼睛按工作台、账号和设备记住首页金额隐藏选择，打开详情仍按原权限显示。手机和网页按权限生成日程问候。已连接豆包的主账号可主动请求建议，模型只接收时段和各类事项数量。前台定位在设备端匹配支持城市，向工作台仅发送城市名，支持手选和关闭。无账套迁移、数据库格式或备份变更。

## 验收和未覆盖

- 任务分支通过工作台 548 项、核心浏览器 6 项、网页首页专项、企业服务与合伙等 14 项额外浏览器回归、移动 HTTPS 20 项和指南浏览器 2 项。包括 34 MiB 合成备份、整站搬家和重置。图解指南 62 页、60 篇、49 张图，243 个链接有效。
- 鸿蒙 0.4.3（403）逻辑 377 项、服务 25 项和 91 个文件 Record 检查通过。Android 0.3.1（301）生成调试 APK，签名与共享脚本回读一致，35 项界面、36 项地址、17 项日期和 Lint 通过，保留三条提示。iOS 0.3.1（4）地址 41 项、跨端数据 18 份、[Xcode 编译与模拟器 3 项](https://github.com/baize2755/biin/actions/runs/51329279475) 通过。
- 从最终主线独立工作树重装依赖，重建工作台并核对无差异，类型、指南检查和 548 项自动化、6 项核心、首页专项、2 项指南浏览器回归通过。鸿蒙源码 216 个文件和 iOS、Android 源码 79 个文件回读完全一致。
- 仅合成数据、模拟定位与模型，未访问真实公司数据。三端真机、系统定位提示、签名发行和线上验证待安排。缺少 DevEco 与打印厂商的 HAR，未生成 HAP。未发布 IPA、正式 APK、桌面包或 OTA，未部署、未同步 Gitee。
- 工作台仍为 3.6.0 字段。旧标签与 BIIN-034 升级单不包含本次更新。部署要重新确认目标实例和在用提交，保留数据及备份，分别更新工作台与客户端。仅服务升级不会更新已装手机应用。

[补充复验](https://github.com/baize2755/biin/actions/runs/51331648167) 沿用已验收的应用和桥接代码。模拟器构建以及同一套 3 项界面测试再次通过。该轮两张截图仍停在模拟器桌面，未收入交付。iPhone 交付采用上轮核实的浅色和超长金额截图，深色仅提供 Android 渲染图。截图与离线交互预览均使用演示数据。
