# BIIN-006｜浏览器回归定位器与完整复验

- 3.6.0 主线状态为 Merged。详见 [BIIN-025](BIIN-025.md) 和[总控验收记录](https://github.com/baize2755/biin/blob/chore/biin-cloud-handoff/tasks/BIIN-006.md)。下文为立项时的范围与历史记录。
- 优先级：P0（BIIN-001 评审前置）
- 主责：06｜质量与安全
- 关联：[BIIN-001](BIIN-001.md) · [PR #1](https://github.com/baize2755/biin/pull/1)
- 基线：当前 GitHub `chore/biin-dev-foundation` 最新已核对提交；开始时记录准确 SHA；以任务分支独立工作。
- 范围：修复已证实的测试定位歧义，完整回归；不改业务逻辑、不改变发布版本、不登录或部署生产。

## 已有证据

云端 362 个自动化测试全部通过。浏览器脚本 `tests/receipt-browser.cjs` 的 31 与 35 行全局 `page.getByLabel('合作方',{exact:true})` 会匹配导航按钮和业务录入表单的 select。代码中导航和表单存在同名 aria-label，因此应缩窄测试定位范围，不弱化原断言。

## 验收

- [x] 定位只限 `page.getByRole('dialog',{name:'记一笔业务',exact:true}).getByRole('combobox',{name:'合作方',exact:true})` 或等价作用域。检查同类定位器两处，保留供应商选中值与新建合作方断言。不得使用 `.first()` 掩盖歧义。
- [x] `BROWSER_EXECUTABLE=/usr/bin/chromium npm run test:browser` 完成所有流程；真实记录每项失败或跳过及页面错误。如果后续发现其他定位器或真实产品问题，分别记录；业务代码变化另请总控确认，不自动放宽验收。
- [x] `npm run typecheck` 与 `npm test` 通过，保持 362 项基线测试计数或解释变化。
- [x] 记录分支、commit、差异、测试输出、不覆盖项，并提交供 PR #1 总控复核；不得合并 main、不得推送生产。

不使用真实客户、财务或账号凭据。真实联网、证书链、跨平台签名与安装属于独立任务，不得写成通过。
