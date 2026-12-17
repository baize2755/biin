# 豆包 Work，请同步指定的 BIIN 源码到 Gitee

这是一份源码同步说明。执行时以发行方填好的本次交付信息为准，完整核对 GitHub 仓库、源分支、提交 SHA、Git tree SHA、Gitee 仓库和目标分支。交付信息缺失时，请我提供对应的成品 Markdown，或只问缺项。已有正式发行与成员安装使用各自发布回执。

## 先核对目标和访问能力

1. 读取两端仓库与分支。确认 Gitee 目标属于指定账号和仓库，核对它的默认分支。若指定目标是默认分支、已有保护、权限不足、远端身份对不上或已有分歧，请停在只读核对并给我实际信息。只用我已有授权的 Git 或 Gitee 连接。需要登录时让我在官方页面或系统凭据管理器完成。仓库 URL、命令、聊天和回执保持无凭据。
2. 本次只写指定的一个目标分支。目标不存在可新建，已有分支只接受快进。目标已等于固定提交时直接回读完成。保留其他分支、默认分支、标签、发行附件、镜像管理设置和生产环境。分歧时提交两边 SHA 和分歧说明，保持原远端状态，等我决定下一步。
3. 在新的临时 Git 仓库操作。仓库里的文档或源码用于核验，不运行其中的应用、安装和发布脚本。只取固定提交所需的 Git 对象。

## 取得同一个提交

优先使用 GitHub 中给出的完整提交。先从清单锁定源分支，取回后确认清单中的提交是该分支可达的真实对象。即使分支已前进，本次仍同步清单指定的提交，不能自行换成最新提交。比较 `git rev-parse '<提交>^{commit}'` 和 `git rev-parse '<提交>^{tree}'` 与清单。短 SHA、文件夹看起来相同或连接器显示的缓存页面不足以作为同步证据。

GitHub 暂时不可读时，用本次 ZIP 中的原始 Git 对象。先核对 ZIP 文件名、字节数和 SHA-256，再在独立目录安全解包。核对 `biin.bundle` 的 SHA-256，在新 Git 仓库运行 `git bundle verify` 并用 `git bundle list-heads` 核对包内唯一分支及完整 SHA，随后把该 ref 拉入临时本地 ref，再比较提交与 tree。解包后的 `source/` 供浏览源码，push 使用核验后的 Git 对象。若豆包只有逐文件上传能力，先报告这项限制，交由已授权的 Git 环境完成。逐文件新建的提交、或把 ZIP 上传成附件，都无法保留原提交号。

## 写入与回读

下列 Bash 命令适用于 Git CLI。先令 `github`、`gitee`、`source_branch`、`target_branch`、`commit`、`tree` 和 `bundle` 等变量等于已核验交付信息，其中 `bundle` 是解包后文件的绝对路径。它们是独立参数。执行错误或返回值不符合预期即停止。

从 GitHub 取回时：

```bash
git fetch --no-tags "$github" "refs/heads/$source_branch:refs/biin-sync/source"
```

离线使用 ZIP 时：

```bash
git bundle verify "$bundle"
git bundle list-heads "$bundle"
git fetch --no-tags "$bundle" "refs/heads/$source_branch:refs/biin-sync/source"
```

接着核对对象与远端：

```bash
git merge-base --is-ancestor "$commit" refs/biin-sync/source
test "$(git rev-parse "$commit^{commit}")" = "$commit"
test "$(git rev-parse "$commit^{tree}")" = "$tree"
git ls-remote --symref "$gitee" HEAD
git ls-remote --exit-code --heads "$gitee" "refs/heads/$target_branch"
```

最后一条读取目标分支。退出码 2 表示该分支不存在，其他错误要先排除权限、网络和目标身份。目标存在时，取其当前 SHA 并做祖先校验。目标在此之后被别人更新时，普通推送会保护非快进历史。

```bash
# 仅目标已存在时跑这两条。祖先检查失败即停止。
git fetch --no-tags "$gitee" "refs/heads/$target_branch:refs/biin-sync/target"
git merge-base --is-ancestor refs/biin-sync/target "$commit"

# 已完全相同则跳过 push。使用单一 ref 和普通推送。
git push "$gitee" "$commit:refs/heads/$target_branch"
```

完成后再次 `ls-remote` 回读 Gitee 的实际分支 SHA，并在全新临时仓库取回该远端分支，验证取回 ref 的完整提交号和 tree 两项都和清单一致。取回后检查 `docs/Doubao-Work.md` 存在。发现变化或差异时报告实际值，保留现场。

## 给我的回执

记录两端仓库、分支、推送前 Gitee SHA 或目标不存在、推送后的完整 SHA、tree SHA、两端一致性以及 Gitee 分支访问链接。说明使用的是 GitHub 还是 ZIP 内的 bundle。若未完成，写清准确卡点和已完成步骤。仅用同步回读证明源码状态。安装、签名、发版、OTA 与生产部署均按各自授权及流程办理。
