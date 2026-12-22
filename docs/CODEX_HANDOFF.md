# BIIN · 从 GitHub 恢复研发

先阅读 [项目状态](PROJECT_STATUS.md)、[分支流程](DEV_WORKFLOW.md) 和对应工单。合并提交、历次设备验收和运维回执见[总控记录](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/docs/PROJECT_STATUS.md)。遇到旧文档里的候选状态，先对照工单日期、远端提交和版本标签。

1. 运行 `git status --short --branch` 和 `git rev-parse HEAD`，保留其他任务的工作。用 `git fetch origin` 更新远端引用，核对 `origin/main`、`origin/develop`、当前任务分支和最近的源码标签。
2. `main` 保存已验收的稳定源码。新任务从 `origin/develop` 的已核实提交创建独立分支和工作树。继续旧工单先查原工作树和提交。合并前另查两个分支的差异。
3. 完成任务时把范围、版本、测试、遗留事项写入工单和项目状态。任务先进入 `develop`。整体验收并获产品负责人同意后，经 PR 合入 `main`，保留提交历史并为该版本创建固定标签。以交接分支记录最终 SHA 和回读结果。
4. 上线前核对具体实例、已安装版本和授权。服务器升级、Gitee 镜像、桌面与移动安装包、OTA 分别留存执行回执。工作室的实际数据只由该实例管理。

[3.6.0 合并与恢复说明](../tasks/BIIN-025.md) · [多端发布规则](RELEASE_PROCESS.md) · [标准云端部署](../deploy/cloud/STANDARD.md)
